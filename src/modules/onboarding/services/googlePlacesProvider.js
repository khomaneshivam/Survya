/**
 * Google Maps / Business Discovery & Places API (New) Adapter
 * Enforces allowlisted Google link parsing, safe short-link resolution via SafeUrlResolver,
 * minimal FieldMask cost-optimized API usage, monthly budget guardrails,
 * candidate disambiguation, and strict SourcePolicy governance (no reviews/photos stored).
 */
import crypto from "node:crypto";
import { db, config, getSetting, safeFetch, assertUrlSafeSync, writeAuditLog } from "../../../shared/index.js";
import { assertSessionOwnership, transitionSetupState, SETUP_STATES } from "./setupSessionService.js";
import { registerImportSource, sanitizeForAuditLog, SOURCE_TYPES } from "./sourcePolicyService.js";

const ALLOWED_GOOGLE_HOSTS = [
  "google.com",
  "maps.google.com",
  "maps.app.goo.gl",
  "goo.gl",
  "g.page",
  "share.google"
];

const ESSENTIALS_PLACE_FIELD_MASK = [
  "id",
  "displayName",
  "formattedAddress",
  "location",
  "types",
  "primaryType",
  "businessStatus",
  "websiteUri",
  "nationalPhoneNumber",
  "internationalPhoneNumber",
  "regularOpeningHours"
].join(",");

const TEXT_SEARCH_FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.types",
  "places.primaryType",
  "places.businessStatus",
  "places.websiteUri",
  "places.nationalPhoneNumber",
  "places.regularOpeningHours"
].join(",");

const COST_ESTIMATES_USD = Object.freeze({
  TEXT_SEARCH_PRO: 0.032,
  PLACE_DETAILS_ESSENTIALS: 0.005,
  PLACE_DETAILS_ENTERPRISE: 0.02
});

function isAllowedGoogleUrl(urlStr) {
  const parsed = assertUrlSafeSync(urlStr, { allowHttp: false });
  const host = parsed.hostname.toLowerCase();
  const isGoogle = ALLOWED_GOOGLE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  if (!isGoogle) {
    const err = new Error(`Host '${host}' is not a valid Google Maps or Google Business Profile domain.`);
    err.statusCode = 400;
    err.code = "INVALID_GOOGLE_LINK";
    throw err;
  }
  return parsed;
}

function getMonthlyGoogleSpendUsd() {
  const row = db.prepare(`
    SELECT COALESCE(SUM(estimated_cost_usd), 0) as total
    FROM business_import_jobs
    WHERE job_kind = 'DISCOVER'
      AND created_at >= DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-01 00:00:00')
  `).get();
  return Number(row?.total || 0);
}

/**
 * Extracts placeId, coordinates, or search hints cleanly from resolved canonical Google Maps URLs.
 */
export function parseCanonicalGoogleMapsUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  const fullStr = decodeURIComponent(parsed.toString());

  let placeId = parsed.searchParams.get("query_place_id") || parsed.searchParams.get("place_id") || null;
  if (!placeId) {
    const chij = fullStr.match(/\b(ChIJ[a-zA-Z0-9_-]{15,})\b/);
    if (chij) placeId = chij[1];
  }

  let latitude = null;
  let longitude = null;
  const coordMatch = fullStr.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (coordMatch) {
    latitude = Number(coordMatch[1]);
    longitude = Number(coordMatch[2]);
  }

  let extractedQuery = parsed.searchParams.get("q") || parsed.searchParams.get("query") || null;
  if (!extractedQuery) {
    const placeSegment = parsed.pathname.match(/\/maps\/place\/([^/]+)/i);
    if (placeSegment && placeSegment[1]) {
      extractedQuery = decodeURIComponent(placeSegment[1]).replace(/\+/g, " ").trim();
    }
  }

  return {
    canonicalUrl: parsed.toString(),
    placeId,
    latitude,
    longitude,
    extractedQuery
  };
}

function inferDomainFromPlaceTypes(types = [], primaryType = "") {
  const all = [primaryType, ...(Array.isArray(types) ? types : [])].map((t) => String(t || "").toLowerCase());
  if (all.some((t) => /hotel|resort|lodging|guest_house|motel|villa|bed_and_breakfast/.test(t))) return "HOSPITALITY";
  if (all.some((t) => /restaurant|cafe|bakery|meal_takeaway|food|bar/.test(t))) return "RESTAURANT_FOOD";
  if (all.some((t) => /beauty_salon|hair_salon|spa|wellness/.test(t))) return "SALON_WELLNESS";
  if (all.some((t) => /hospital|clinic|doctor|dentist|pharmacy|medical/.test(t))) return "CLINIC_HEALTH";
  if (all.some((t) => /real_estate_agency/.test(t))) return "REAL_ESTATE";
  if (all.some((t) => /school|university|coaching/.test(t))) return "EDUCATION_COACHING";
  return "RETAIL_ECOM";
}

function mapPlaceCandidate(place = {}) {
  const name = place.displayName?.text || place.displayName || null;
  return {
    placeId: place.id || null,
    displayName: name,
    formattedAddress: place.formattedAddress || null,
    latitude: place.location?.latitude ?? null,
    longitude: place.location?.longitude ?? null,
    primaryType: place.primaryType || null,
    types: Array.isArray(place.types) ? place.types : [],
    suggestedDomain: inferDomainFromPlaceTypes(place.types, place.primaryType),
    businessStatus: place.businessStatus || "OPERATIONAL",
    websiteUri: place.websiteUri || null,
    phone: place.internationalPhoneNumber || place.nationalPhoneNumber || null,
    openingHours: Array.isArray(place.regularOpeningHours?.weekdayDescriptions)
      ? place.regularOpeningHours.weekdayDescriptions
      : [],
    sourceType: SOURCE_TYPES.GOOGLE_PLACES,
    attribution: {
      text: "Data powered by Google Places API (New)",
      placeId: place.id || null
    }
  };
}

/**
 * Discovers Google Business Place candidates cleanly inside customer's setup session.
 * Never consumes reviews/photos or writes unconfirmed Google data permanently to business tables.
 */
export async function discoverGoogleBusiness({
  customerId,
  setupId,
  googleMapsUrl = "",
  query = "",
  city = "",
  websiteUrl = "",
  adminUser = null,
  ipAddress = null,
  fetchFn = null,
  dnsLookupFn = undefined
} = {}) {
  if (!config.BUSINESS_IMPORT_GOOGLE_ENABLED) {
    const err = new Error("Google Business discovery is disabled by platform configuration.");
    err.statusCode = 403;
    throw err;
  }

  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;
  const actorId = String(adminUser?.id || "admin");

  const correlationId = `disc_${crypto.randomBytes(6).toString("hex")}`;
  const jobIns = db.prepare(`
    INSERT INTO business_import_jobs (
      tenant_id, setup_session_id, correlation_id, job_kind, operation_mode,
      status, progress_current, progress_total, stage_label, started_at, created_by
    ) VALUES (?, ?, ?, 'DISCOVER', 'DISCOVER', 'DISCOVERING', 10, 100, 'Resolving discovery input', UTC_TIMESTAMP(), ?)
  `).run(tid, sid, correlationId, actorId);
  const jobId = Number(jobIns.lastInsertRowid);

  let parsedUrlInfo = null;
  let linkResolutionFailed = false;
  let linkErrorReason = null;

  if (googleMapsUrl && String(googleMapsUrl).trim()) {
    isAllowedGoogleUrl(googleMapsUrl.trim());
    try {
      const host = new URL(googleMapsUrl.trim()).hostname.toLowerCase();
      if (host === "maps.app.goo.gl" || host === "goo.gl" || host === "g.page" || host === "share.google") {
        const res = await safeFetch(googleMapsUrl.trim(), {
          method: "GET",
          allowHttp: false,
          maxRedirects: 5,
          timeoutMs: Number(config.BUSINESS_IMPORT_TIMEOUT_MS || 10000),
          allowedRedirectHosts: ALLOWED_GOOGLE_HOSTS,
          fetchImpl: fetchFn,
          dnsLookupFn
        });
        parsedUrlInfo = parseCanonicalGoogleMapsUrl(res.finalUrl || googleMapsUrl.trim());
      } else {
        parsedUrlInfo = parseCanonicalGoogleMapsUrl(googleMapsUrl.trim());
      }
    } catch (err) {
      linkResolutionFailed = true;
      linkErrorReason = err.message;
    }
  }

  const resolvedQuery = String(query || parsedUrlInfo?.extractedQuery || "").trim();
  const fullSearchText = [resolvedQuery, String(city || "").trim()].filter(Boolean).join(" ").trim();
  const apiKey = getSetting("GOOGLE_MAPS_API_KEY") || process.env.GOOGLE_MAPS_API_KEY || config.GOOGLE_MAPS_API_KEY || "";

  let providerRequests = 0;
  let costUsd = 0;
  let candidates = [];
  let degraded = false;
  let degradedCode = null;
  let message = null;

  const monthlyBudget = Number(config.BUSINESS_IMPORT_GOOGLE_MONTHLY_BUDGET_USD || 50);
  const currentSpend = getMonthlyGoogleSpendUsd();

  if (linkResolutionFailed) {
    degraded = true;
    degradedCode = "GOOGLE_LINK_UNRESOLVED";
    message = `Could not resolve Google short link cleanly (${linkErrorReason}). Use manual query/city or enter website directly.`;
  } else if (!apiKey) {
    degraded = true;
    degradedCode = "NO_PROVIDER_KEY";
    message = "Google Places API key is not configured on the platform. You can still configure manually, import spreadsheets, or extract your website.";
  } else if (currentSpend >= monthlyBudget) {
    degraded = true;
    degradedCode = "BUDGET_EXCEEDED";
    message = `Monthly Google Places onboarding budget ($${monthlyBudget}) reached ($${currentSpend.toFixed(2)} used).`;
  } else {
    try {
      const doFetch = fetchFn || globalThis.fetch;
      if (parsedUrlInfo?.placeId) {
        providerRequests += 1;
        costUsd += COST_ESTIMATES_USD.PLACE_DETAILS_ESSENTIALS;
        const resp = await doFetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(parsedUrlInfo.placeId)}`, {
          method: "GET",
          headers: {
            "X-Goog-Api-Key": apiKey,
            "X-Goog-FieldMask": ESSENTIALS_PLACE_FIELD_MASK
          }
        });
        if (!resp.ok) {
          throw new Error(`Places Details API HTTP ${resp.status}`);
        }
        const json = await resp.json();
        if (json?.id) candidates = [mapPlaceCandidate(json)];
      } else if (fullSearchText) {
        providerRequests += 1;
        costUsd += COST_ESTIMATES_USD.TEXT_SEARCH_PRO;
        const bodyPayload = {
          textQuery: fullSearchText,
          maxResultCount: 5,
          ...(parsedUrlInfo?.latitude && parsedUrlInfo?.longitude
            ? {
                locationBias: {
                  circle: {
                    center: { latitude: parsedUrlInfo.latitude, longitude: parsedUrlInfo.longitude },
                    radius: 5000.0
                  }
                }
              }
            : {})
        };
        const resp = await doFetch("https://places.googleapis.com/v1/places:searchText", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": apiKey,
            "X-Goog-FieldMask": TEXT_SEARCH_FIELD_MASK
          },
          body: JSON.stringify(bodyPayload)
        });
        if (!resp.ok) {
          const errStatus = Number(resp.status || 500);
          const e = new Error(`Google Places Search API returned HTTP ${errStatus}`);
          e.statusCode = errStatus;
          throw e;
        }
        const json = await resp.json();
        candidates = (Array.isArray(json?.places) ? json.places : []).map(mapPlaceCandidate);
      }
    } catch (apiErr) {
      degraded = true;
      degradedCode = apiErr?.statusCode === 429 ? "PROVIDER_QUOTA_EXCEEDED" : "PROVIDER_UNAVAILABLE";
      message = `Google Places lookup unavailable (${apiErr.message}). Website and spreadsheet fallback remain active.`;
    }
  }

  db.prepare(`
    UPDATE business_import_jobs
    SET status = 'REVIEW_REQUIRED',
        progress_current = 100,
        provider_requests_count = ?,
        estimated_cost_usd = ?,
        stage_label = ?,
        result_summary_json = ?,
        completed_at = UTC_TIMESTAMP()
    WHERE id = ? AND tenant_id = ?
  `).run(
    providerRequests,
    costUsd,
    degraded ? `Discovery degraded (${degradedCode})` : `Found ${candidates.length} candidate(s)`,
    JSON.stringify({ candidateCount: candidates.length, degraded, degradedCode, resolvedPlaceId: parsedUrlInfo?.placeId || null }),
    jobId,
    tid
  );

  // Ephemeral preview registration obeying 1-day short retention until operator confirms
  if (candidates.length > 0 || parsedUrlInfo?.placeId) {
    registerImportSource({
      tenantId: tid,
      setupSessionId: sid,
      sourceType: SOURCE_TYPES.GOOGLE_PLACES,
      sourceRef: parsedUrlInfo?.canonicalUrl || fullSearchText || "google-places-query",
      ephemeralPayload: {
        placeId: candidates[0]?.placeId || parsedUrlInfo?.placeId || null,
        attribution: candidates[0]?.attribution || { text: "Data powered by Google Places API (New)" }
      },
      ttlDays: 1,
      actorUserId: actorId
    });
  }

  transitionSetupState(tid, sid, SETUP_STATES.REVIEW_REQUIRED, {
    websiteUrl: websiteUrl ? String(websiteUrl).trim() : (candidates[0]?.websiteUri || undefined),
    actorUserId: actorId,
    ipAddress,
    auditAction: "ONBOARDING_GOOGLE_DISCOVERED",
    auditMeta: sanitizeForAuditLog({
      jobId,
      candidateCount: candidates.length,
      degraded,
      degradedCode,
      costUsd
    })
  });

  return {
    jobId,
    requiresConfirmation: true,
    degraded,
    degradedCode,
    message,
    parsedUrlInfo,
    candidates,
    detectedWebsiteUrl: websiteUrl || candidates[0]?.websiteUri || null,
    costEstimateUsd: costUsd,
    attribution: {
      requiredDisplayText: "Powered by Google Places",
      governanceNote: "Google reviews, photos, ratings, and unverified provider copy are excluded from AI prompts and permanent business tables."
    }
  };
}

/**
 * Explicitly confirms administrator's selected Google place_id (only place_id is stored permanently on session;
 * optional confirmed coordinates use <= 30-day TTL or require merchant-confirmed address).
 */
export function confirmSelectedPlace({
  customerId,
  setupId,
  placeId = null,
  websiteUrl = null,
  confirmCoordinates = false,
  latitude = null,
  longitude = null,
  confirmedIdentity = null,
  adminUser = null,
  ipAddress = null
} = {}) {
  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;
  const actorId = String(adminUser?.id || "admin");

  if (placeId) {
    db.prepare(`
      UPDATE customer_setup_sessions
      SET selected_place_id = ?,
          website_url = COALESCE(?, website_url),
          version = version + 1,
          updated_at = UTC_TIMESTAMP()
      WHERE id = ? AND tenant_id = ?
    `).run(String(placeId).trim(), websiteUrl ? String(websiteUrl).trim() : null, sid, tid);

    registerImportSource({
      tenantId: tid,
      setupSessionId: sid,
      sourceType: SOURCE_TYPES.GOOGLE_PLACES,
      sourceRef: `confirmed-place:${placeId}`,
      ephemeralPayload: {
        placeId: String(placeId).trim(),
        ...(confirmCoordinates && latitude !== null && longitude !== null ? { latitude, longitude } : {}),
        attribution: { text: "Data powered by Google Places API (New)", placeId: String(placeId).trim() }
      },
      ttlDays: confirmCoordinates ? 30 : 1,
      actorUserId: actorId
    });
  }

  if (confirmedIdentity && typeof confirmedIdentity === "object") {
    registerImportSource({
      tenantId: tid,
      setupSessionId: sid,
      sourceType: SOURCE_TYPES.MANUAL,
      sourceRef: "admin-confirmed-discovery-identity",
      ephemeralPayload: confirmedIdentity,
      actorUserId: actorId
    });
  }

  writeAuditLog(db, {
    tenantId: tid,
    actorUserId: actorId,
    action: "ONBOARDING_PLACE_CONFIRMED",
    entityType: "SETUP_SESSION",
    entityId: sid,
    metadata: sanitizeForAuditLog({ placeId, websiteUrl, confirmCoordinates }),
    ipAddress
  });

  return {
    setupSessionId: sid,
    selectedPlaceId: placeId,
    websiteUrl: websiteUrl || session.website_url || null,
    governanceEnforced: true
  };
}

export default {
  ALLOWED_GOOGLE_HOSTS,
  parseCanonicalGoogleMapsUrl,
  discoverGoogleBusiness,
  confirmSelectedPlace
};
