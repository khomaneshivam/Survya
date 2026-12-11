/**
 * Source Policy & Data Governance Service
 * Enforces provider licensing restrictions (Google Maps Platform Terms / Places API Policies)
 * across temporary discovery display, permanent storage, AI processing, publication, and exports.
 */
import crypto from "node:crypto";
import { db } from "../../../shared/index.js";

export const SOURCE_TYPES = Object.freeze({
  GOOGLE_PLACES: "GOOGLE_PLACES",
  WEBSITE: "WEBSITE",
  XLSX: "XLSX",
  CSV: "CSV",
  MANUAL: "MANUAL",
  TEMPLATE: "TEMPLATE"
});

export const POLICY_CLASSES = Object.freeze({
  RESTRICTED_DISPLAY_ONLY: "RESTRICTED_DISPLAY_ONLY",
  TTL_COORDS_30D: "TTL_COORDS_30D",
  MERCHANT_PERMITTED: "MERCHANT_PERMITTED",
  DERIVED_AI_DRAFT: "DERIVED_AI_DRAFT"
});

const GOOGLE_STRICTLY_FORBIDDEN_FIELDS = new Set([
  "reviews",
  "review",
  "userRatingCount",
  "user_rating_count",
  "rating",
  "photos",
  "photoReferences",
  "photo_references",
  "editorialSummary",
  "editorial_summary",
  "generativeSummary",
  "reviewSummary",
  "priceLevel",
  "rawPlacePayload"
]);

const GOOGLE_DISPLAY_ONLY_UNVERIFIED_FIELDS = new Set([
  "displayName",
  "name",
  "formattedAddress",
  "address",
  "shortFormattedAddress",
  "websiteUri",
  "website",
  "nationalPhoneNumber",
  "internationalPhoneNumber",
  "phone",
  "regularOpeningHours",
  "openingHours",
  "businessStatus",
  "types",
  "primaryType",
  "googleMapsUri"
]);

/**
 * Classifies source usage rights before persistence, AI execution, or customer publication.
 */
export function evaluateSourceFieldPolicy(sourceType, fieldName = "") {
  const src = String(sourceType || "MANUAL").toUpperCase();
  const cleanField = String(fieldName || "").trim();

  if (src === SOURCE_TYPES.GOOGLE_PLACES) {
    if (cleanField === "place_id" || cleanField === "placeId" || cleanField === "selected_place_id") {
      return {
        policyClass: POLICY_CLASSES.RESTRICTED_DISPLAY_ONLY,
        displayTemporarily: true,
        permanentStorage: true,
        ttlDays: null,
        aiAllowed: false,
        publishAllowed: false,
        exportAllowed: false,
        auditAllowed: true,
        requiresIndependentConfirmation: false,
        reason: "Google Place ID may be stored indefinitely strictly to reference fresh live lookups."
      };
    }

    if (cleanField === "latitude" || cleanField === "longitude" || cleanField === "lat" || cleanField === "lng" || cleanField === "location") {
      return {
        policyClass: POLICY_CLASSES.TTL_COORDS_30D,
        displayTemporarily: true,
        permanentStorage: false,
        ttlDays: 30,
        aiAllowed: false,
        publishAllowed: false,
        exportAllowed: false,
        auditAllowed: false,
        requiresIndependentConfirmation: true,
        reason: "Google coordinates are restricted to at most 30 calendar days unless independently supplied by the merchant."
      };
    }

    if (GOOGLE_STRICTLY_FORBIDDEN_FIELDS.has(cleanField)) {
      return {
        policyClass: POLICY_CLASSES.RESTRICTED_DISPLAY_ONLY,
        displayTemporarily: true,
        permanentStorage: false,
        ttlDays: 0,
        aiAllowed: false,
        publishAllowed: false,
        exportAllowed: false,
        auditAllowed: false,
        requiresIndependentConfirmation: false,
        prohibited: true,
        reason: "Google photos, reviews, ratings, and summaries cannot be permanently copied or processed by AI without explicit rights."
      };
    }

    return {
      policyClass: POLICY_CLASSES.RESTRICTED_DISPLAY_ONLY,
      displayTemporarily: true,
      permanentStorage: false,
      ttlDays: 1,
      aiAllowed: false,
      publishAllowed: false,
      exportAllowed: false,
      auditAllowed: false,
      requiresIndependentConfirmation: true,
      reason: "Google Places attributes are display/discovery hints only; permanent storage or publication requires merchant-authorized confirmation from Website, Excel/CSV, or verified manual entry."
    };
  }

  if (src === SOURCE_TYPES.TEMPLATE) {
    return {
      policyClass: POLICY_CLASSES.DERIVED_AI_DRAFT,
      displayTemporarily: true,
      permanentStorage: true,
      ttlDays: null,
      aiAllowed: true,
      publishAllowed: true,
      exportAllowed: true,
      auditAllowed: true,
      requiresIndependentConfirmation: true
    };
  }

  // WEBSITE, XLSX, CSV, MANUAL -> Merchant-authorized or admin-entered content
  return {
    policyClass: POLICY_CLASSES.MERCHANT_PERMITTED,
    displayTemporarily: true,
    permanentStorage: true,
    ttlDays: null,
    aiAllowed: true,
    publishAllowed: true,
    exportAllowed: true,
    auditAllowed: true,
    requiresIndependentConfirmation: false
  };
}

/**
 * Removes all provider-restricted or non-AI-eligible fields from any context payload
 * prior to sending text to Gemini / OpenAI or generating FAQ suggestions.
 */
export function filterForAiProcessing(sourcesOrFields = []) {
  if (!Array.isArray(sourcesOrFields)) return [];
  const safeItems = [];
  for (const entry of sourcesOrFields) {
    if (!entry || typeof entry !== "object") continue;
    const srcType = String(entry.sourceType || entry.source_type || "").toUpperCase();
    if (srcType === SOURCE_TYPES.GOOGLE_PLACES) {
      // Strictly exclude Google Places fields, reviews, ratings, and photos from AI prompts
      continue;
    }
    const fieldName = String(entry.field || entry.fieldName || entry.key || "");
    const policy = evaluateSourceFieldPolicy(srcType, fieldName);
    if (!policy.aiAllowed) continue;
    safeItems.push(entry);
  }
  return safeItems;
}

/**
 * Filters proposed configuration fields before committing permanent operational records.
 * Blocks any field whose provenance remains unverified GOOGLE_PLACES data.
 */
export function filterForPermanentPersistence(fieldEntries = []) {
  const permitted = [];
  const blocked = [];
  for (const entry of Array.isArray(fieldEntries) ? fieldEntries : []) {
    const srcType = String(entry?.sourceType || entry?.source_type || SOURCE_TYPES.MANUAL).toUpperCase();
    const fieldName = String(entry?.field || entry?.fieldName || "");
    const policy = evaluateSourceFieldPolicy(srcType, fieldName);

    if (srcType === SOURCE_TYPES.GOOGLE_PLACES && !policy.permanentStorage) {
      blocked.push({
        field: fieldName,
        sourceType: srcType,
        reason: policy.reason || "Restricted provider field excluded from permanent business storage."
      });
      continue;
    }
    if (policy.prohibited) {
      blocked.push({
        field: fieldName,
        sourceType: srcType,
        reason: policy.reason
      });
      continue;
    }
    permitted.push(entry);
  }
  return { permitted, blocked };
}

/**
 * Strips restricted Google fields, tokens, passwords, and secrets before persisting audit/log rows.
 */
export function sanitizeForAuditLog(payload) {
  if (!payload || typeof payload !== "object") return payload;
  if (Array.isArray(payload)) return payload.map(sanitizeForAuditLog);
  const SECRET_KEY_RE = /api_?key|secret|token|password|authorization|cookie|credential/i;
  const srcType = String(payload.sourceType || payload.source_type || "").toUpperCase();
  const out = {};
  for (const [k, v] of Object.entries(payload)) {
    if (SECRET_KEY_RE.test(k)) continue;
    if (GOOGLE_STRICTLY_FORBIDDEN_FIELDS.has(k)) continue;
    if (srcType === SOURCE_TYPES.GOOGLE_PLACES && GOOGLE_DISPLAY_ONLY_UNVERIFIED_FIELDS.has(k)) {
      continue;
    }
    out[k] = typeof v === "object" && v !== null ? sanitizeForAuditLog(v) : v;
  }
  return out;
}

/**
 * Records a source intake entry under strict tenant scoping with explicit retention metadata.
 */
export function registerImportSource({
  tenantId,
  setupSessionId,
  sourceType,
  sourceRef = null,
  fileSha256 = null,
  fileSizeBytes = 0,
  mimeType = null,
  ephemeralPayload = null,
  ttlDays = null,
  actorUserId = "system"
}) {
  const src = String(sourceType || SOURCE_TYPES.MANUAL).toUpperCase();
  const isGoogle = src === SOURCE_TYPES.GOOGLE_PLACES;
  const effectiveTtlDays = isGoogle ? Math.min(30, Number(ttlDays || 1)) : (ttlDays || null);

  let policyClass = POLICY_CLASSES.MERCHANT_PERMITTED;
  if (isGoogle) {
    policyClass = effectiveTtlDays === 30 ? POLICY_CLASSES.TTL_COORDS_30D : POLICY_CLASSES.RESTRICTED_DISPLAY_ONLY;
  } else if (src === SOURCE_TYPES.TEMPLATE) {
    policyClass = POLICY_CLASSES.DERIVED_AI_DRAFT;
  }

  const sanitizedEphemeral = ephemeralPayload
    ? JSON.stringify(
        isGoogle
          ? {
              placeId: ephemeralPayload.placeId || ephemeralPayload.place_id || null,
              attribution: ephemeralPayload.attribution || null,
              hasLocation: Boolean(ephemeralPayload.latitude && ephemeralPayload.longitude),
              expiresNote: `Retained in ephemeral preview cache for at most ${effectiveTtlDays} day(s)`
            }
          : ephemeralPayload
      )
    : null;

  const ins = db.prepare(`
    INSERT INTO business_import_sources (
      tenant_id, setup_session_id, source_type, source_ref, file_sha256, file_size_bytes,
      mime_type, policy_classification, eligible_for_permanent_save, eligible_for_ai,
      eligible_for_publish, retention_expires_at, ephemeral_payload_json, status, created_by
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ${effectiveTtlDays ? `DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${Number(effectiveTtlDays)} DAY)` : "NULL"}, ?, 'ACTIVE', ?
    )
  `).run(
    Number(tenantId),
    Number(setupSessionId),
    src,
    sourceRef ? String(sourceRef).slice(0, 500) : null,
    fileSha256 || (sanitizedEphemeral ? crypto.createHash("sha256").update(sanitizedEphemeral).digest("hex") : null),
    Number(fileSizeBytes || 0),
    mimeType || null,
    policyClass,
    isGoogle ? 0 : 1,
    isGoogle ? 0 : 1,
    isGoogle ? 0 : 1,
    sanitizedEphemeral,
    String(actorUserId || "system")
  );

  return db.prepare("SELECT * FROM business_import_sources WHERE id = ?").get(ins.lastInsertRowid);
}

/**
 * Purges expired temporary source payloads (e.g., >30d Google discovery caches).
 */
export function purgeExpiredImportSources() {
  try {
    const res = db.prepare(`
      UPDATE business_import_sources
      SET ephemeral_payload_json = NULL, status = 'EXPIRED_PURGED', updated_at = UTC_TIMESTAMP()
      WHERE retention_expires_at IS NOT NULL
        AND retention_expires_at <= UTC_TIMESTAMP()
        AND status = 'ACTIVE'
    `).run();
    return { purgedCount: Number(res?.changes || 0) };
  } catch (err) {
    return { purgedCount: 0, error: err.message };
  }
}

export default {
  SOURCE_TYPES,
  POLICY_CLASSES,
  evaluateSourceFieldPolicy,
  filterForAiProcessing,
  filterForPermanentPersistence,
  sanitizeForAuditLog,
  registerImportSource,
  purgeExpiredImportSources
};
