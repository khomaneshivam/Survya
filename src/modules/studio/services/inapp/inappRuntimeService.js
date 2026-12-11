import crypto from "node:crypto";
import { db, masterDataService, internalEventBus } from "../../../../shared/index.js";
import { ecomStoreService } from "../../../ecommerce/index.js";
import { metaWhatsAppService, broadcastEngine } from "../../../whatsapp/index.js";
import { hospitalityAvailabilityService } from "../../../hospitality/index.js";
import unifiedCatalogService from "../universal/unifiedCatalogService.js";
import businessGoalService, { resolveIdentityFromState } from "../studio/businessGoalService.js";
import inappValidator from "./inappValidator.js";
import { expressionEvaluator } from "../../../workflows/index.js";
import { crmPipelineService } from "../../../crm-inbox/index.js";
import continuationTokenService from "../studio/continuationTokenService.js";
import { mapLegacyScreenToComponent,
  validateComponentTurnInput,
  sanitizePayloadValue,
  sanitizeText } from "../studio/conversationalComponentRegistry.js";
import { buildTranscriptFromScreen,
  appendConversationTurn } from "../studio/transcriptHelper.js";
import inappSseManager from "./inappSseManager.js";
import { cleanPhoneNumber, upsertContact, enquiryService, contactCrmService } from "../../../crm-inbox/index.js";

function extractAttribution(src = {}, fallback = {}) {
  const obj = src && typeof src === "object" ? src : {};
  const nested = obj.attribution && typeof obj.attribution === "object" ? obj.attribution : {};
  const fb = fallback && typeof fallback === "object" ? fallback : {};
  const clean = (v) => {
    const s = String(v ?? "").trim();
    return s ? s.slice(0, 128) : null;
  };
  return {
    utm_source: clean(nested.utm_source || nested.utmSource || obj.utm_source || obj.utmSource || fb.utm_source),
    utm_medium: clean(nested.utm_medium || nested.utmMedium || obj.utm_medium || obj.utmMedium || fb.utm_medium),
    utm_campaign: clean(nested.utm_campaign || nested.utmCampaign || obj.utm_campaign || obj.utmCampaign || fb.utm_campaign),
    utm_content: clean(nested.utm_content || nested.utmContent || obj.utm_content || obj.utmContent || fb.utm_content)
  };
}
// businessGoalService imported above

/**
 * Persists an In-App session start or step interaction into customer_replies (source = 'IN_APP')
 * so every live /x/:slug session appears in Conversations -> In-App and broadcasts live via SSE.
 */
function syncInappTurnToInbox({
  tenantId = 1,
  experience = {},
  sessionId,
  contactPhone = null,
  contactName = null,
  messageBody = "",
  messageType = "text",
  waMessageId,
  replyStatus = null,
  demoMode = false
} = {}) {
  if (demoMode || !sessionId || !messageBody) return;
  const numericTenantId = Number(tenantId) || 1;
  const cleanedPhone = contactPhone ? cleanPhoneNumber(contactPhone) : "";
  const inboxPhone = cleanedPhone || `inapp_${sessionId}`;
  const displayName = contactName ? String(contactName).trim() : (experience?.name ? `${experience.name} Guest` : "In-App Visitor");
  const sessionLinkId = String(sessionId);

  try {
    // If real phone was just captured on a later step, unify earlier anonymous session messages
    if (cleanedPhone) {
      db.prepare(`
        UPDATE customer_replies
        SET from_phone = ?,
            customer_name = COALESCE(NULLIF(?, ''), customer_name)
        WHERE tenant_id = ? AND link_id = ? AND source = 'IN_APP' AND from_phone LIKE 'inapp_%'
      `).run(cleanedPhone, displayName, numericTenantId, sessionLinkId);
    }

    if (waMessageId) {
      const exists = db.prepare("SELECT id FROM customer_replies WHERE wa_message_id = ? LIMIT 1").get(waMessageId);
      if (exists) return;
    }

    const nowIso = new Date().toISOString().replace("T", " ").substring(0, 19);
    const ins = db.prepare(`
      INSERT INTO customer_replies (
        tenant_id, wa_message_id, from_phone, customer_name, message_type,
        message_body, reply_text, reply_sent_at, reply_status,
        link_id, source, is_read, received_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IN_APP', ?, ?)
    `).run(
      numericTenantId,
      waMessageId || `inapp_${sessionId}_${Date.now()}`,
      inboxPhone,
      displayName,
      messageType,
      String(messageBody),
      messageType === "outbound" ? String(messageBody) : null,
      messageType === "outbound" ? nowIso : null,
      replyStatus,
      sessionLinkId,
      messageType === "outbound" ? 1 : 0,
      nowIso
    );

    inappSseManager.notifyStaff("inapp:session_activity", {
      replyId: ins.lastInsertRowid,
      tenantId: numericTenantId,
      from_phone: inboxPhone,
      customer_name: displayName,
      message_body: String(messageBody),
      experienceSlug: experience?.slug || null,
      sessionId
    });
  } catch (err) {
    console.warn("[inappRuntimeService] syncInappTurnToInbox warning:", err.message);
  }
}

/**
 * Dynamic Public Multi-Screen Runtime Service
 * Powers customer-facing mobile-first experiences at /x/:slug
 */

/**
 * Load a published in-app experience by slug with screens, fields, and catalog bounds
 */
function getPublicExperience(slug, { versionId = null } = {}) {
  if (!slug || typeof slug !== "string") {
    const err = new Error("Experience slug is required");
    err.statusCode = 400;
    throw err;
  }

  let exp = db.prepare(`
    SELECT * FROM inapp_experiences
    WHERE slug = ? AND delete_status = 0
  `).get(slug.trim());

  if (!exp) {
    // Auto-heal / resolve retail storefront from ecom_stores (handles exact slug or legacy "-shop" links)
    try {
      const cleanSlug = slug.trim();
      const baseCandidate = cleanSlug.endsWith("-shop") ? cleanSlug.slice(0, -5) : cleanSlug;
      const storeRow = db.prepare(`
        SELECT * FROM ecom_stores
        WHERE (store_slug = ? OR store_slug = ?)
          AND COALESCE(delete_status, 0) = 0
        LIMIT 1
      `).get(cleanSlug, baseCandidate);
      if (storeRow && String(storeRow.onboarding_status || "").toUpperCase() !== "DRAFT") {
        // ecomStoreService imported at module top
        const synced = ecomStoreService.syncStorefrontExperience(storeRow.tenant_id, storeRow, "system");
        if (synced?.id) {
          exp = db.prepare("SELECT * FROM inapp_experiences WHERE id = ? AND delete_status = 0").get(synced.id);
        }
      }
    } catch (_) {}
  }

  if (!exp) {
    const err = new Error("Experience not found");
    err.statusCode = 404;
    throw err;
  }

  if (exp.status !== "PUBLISHED" || exp.active_status !== 1) {
    const err = new Error("This experience is currently paused or inactive");
    err.statusCode = 410;
    err.status = exp.status;
    throw err;
  }

  // Prefer immutable published version snapshot (pinned session version or active published_version_id)
  const effectiveVersionId = versionId || exp.published_version_id || null;
  if (effectiveVersionId) {
    try {
      const verRow = db.prepare(`
        SELECT * FROM experience_versions
        WHERE id = ? AND experience_id = ?
      `).get(effectiveVersionId, exp.id);
      if (verRow?.snapshot_json) {
        const snap = JSON.parse(verRow.snapshot_json);
        const snapScreens = (snap.screens || []).map((s, idx) => {
          const base = {
            id: s.id,
            screenKey: s.screenKey,
            title: sanitizeText(s.title),
            subtitle: sanitizeText(s.subtitle),
            screenType: s.screenType,
            config: sanitizePayloadValue(s.config || {}),
            navigationRules: s.navigationRules || {},
            sortOrder: s.displayOrder ?? idx,
            displayOrder: s.displayOrder ?? idx
          };
          base.component = mapLegacyScreenToComponent(base, s.fields || []);
          return base;
        });
        const snapFields = {};
        for (const s of (snap.screens || [])) {
          snapFields[s.id] = Array.isArray(s.fields) ? s.fields : [];
        }
        const catalogMeta = getExperienceCatalogMeta(exp);
        const linkedProperty = getLinkedPropertyPayload(exp);
        const snapExp = snap.experience || {};
        const liveTheme = JSON.parse(exp.theme_json || "{}");
        const liveFeatures = JSON.parse(exp.features_json || "{}");
        const isRetailDomain = ["RETAIL_ECOM", "B2B_WHOLESALE", "RETAIL", "ECOMMERCE"].includes(String(exp.domain_type || "").toUpperCase());
        const resolvedTheme = isRetailDomain
          ? { ...(snapExp.theme || {}), ...liveTheme }
          : { ...(snapExp.theme || liveTheme) };
        if (linkedProperty) {
          if (!resolvedTheme.logoUrl && linkedProperty.logoUrl) resolvedTheme.logoUrl = linkedProperty.logoUrl;
          if (!resolvedTheme.coverImageUrl && linkedProperty.coverImageUrl) resolvedTheme.coverImageUrl = linkedProperty.coverImageUrl;
        }
        return enrichPublicExperienceExtras(exp, {
          experience: {
            id: exp.id,
            tenantId: exp.tenant_id,
            slug: exp.slug,
            name: isRetailDomain ? (exp.name || snapExp.name) : (snapExp.name || exp.name),
            domainType: snapExp.domainType || exp.domain_type,
            businessEntityId: exp.business_entity_id,
            crmPipelineId: exp.crm_pipeline_id,
            assignedPhoneNumberId: exp.assigned_phone_number_id,
            entryScreenKey: snapExp.entryScreenKey || exp.entry_screen_key || snapScreens[0]?.screenKey || "welcome",
            theme: resolvedTheme,
            features: isRetailDomain ? { ...(snapExp.features || {}), ...liveFeatures } : (snapExp.features || liveFeatures),
            businessHours: snapExp.businessHours || JSON.parse(exp.business_hours_json || "{}"),
            status: exp.status,
            publishedVersionId: verRow.id,
            publishedVersionNumber: verRow.version_number
          },
          screens: snapScreens,
          formFieldsByScreen: snapFields,
          catalogMeta,
          linkedProperty
        });
      }
    } catch (_) {}
  }

  // Fetch active screens in sort order
  const rawScreens = db.prepare(`
    SELECT * FROM inapp_screens
    WHERE experience_id = ? AND delete_status = 0 AND active_status = 1
    ORDER BY display_order ASC, id ASC
  `).all(exp.id);

  const screens = rawScreens.map(s => {
    const parsedConfig = JSON.parse(s.config_json || "{}");
    const parsedNav = JSON.parse(s.navigation_rules_json || "{}");
    return {
      id: s.id,
      screenKey: s.screen_key,
      title: sanitizeText(s.title),
      subtitle: sanitizeText(s.subtitle),
      screenType: s.screen_type,
      config: sanitizePayloadValue(parsedConfig),
      navigationRules: parsedNav,
      sortOrder: s.display_order,
      displayOrder: s.display_order
    };
  });

  // Fetch all active form fields for these screens
  const screenIds = screens.map(s => s.id);
  const formFieldsByScreen = {};

  if (screenIds.length > 0) {
    const placeholders = screenIds.map(() => "?").join(",");
    const fields = db.prepare(`
      SELECT * FROM inapp_form_fields
      WHERE screen_id IN (${placeholders}) AND delete_status = 0 AND active_status = 1
      ORDER BY display_order ASC, id ASC
    `).all(...screenIds);

    for (const f of fields) {
      if (!formFieldsByScreen[f.screen_id]) {
        formFieldsByScreen[f.screen_id] = [];
      }

      let parsedOptions = [];
      try {
        if (f.options_json) {
          const rawOpts = typeof f.options_json === "string" ? JSON.parse(f.options_json) : f.options_json;
          if (Array.isArray(rawOpts)) {
            parsedOptions = rawOpts;
          } else if (rawOpts && typeof rawOpts === "object" && (rawOpts.source || rawOpts.masterType || rawOpts.master_type)) {
            const masterSource = rawOpts.source || rawOpts.masterType || rawOpts.master_type;
            // masterDataService imported at module top
            const resolved = masterDataService.resolveDynamicMasterOptions(exp.tenant_id || 1, masterSource, rawOpts.criteria || rawOpts.filters || {});
            parsedOptions = resolved.options.map(o => ({ value: o.value, label: o.label, metadata: o.metadata }));
          }
        }
      } catch (optErr) {
        parsedOptions = [];
      }

      formFieldsByScreen[f.screen_id].push({
        id: f.id,
        screenId: f.screen_id,
        fieldKey: f.field_key,
        label: f.label,
        inputType: f.input_type,
        placeholder: f.placeholder,
        options: parsedOptions,
        validationRules: JSON.parse(f.validation_rules_json || "{}"),
        crmFieldMapping: f.crm_field_mapping,
        crmAttributeMapping: f.crm_field_mapping,
        sortOrder: f.display_order,
        displayOrder: f.display_order
      });
    }
  }

  // Enrich each screen with its authoritative Conversational Component definition
  for (const scr of screens) {
    scr.component = mapLegacyScreenToComponent(scr, formFieldsByScreen[scr.id] || []);
  }

  // Calculate catalog metadata (minPrice, maxPrice, categories, totalItems) & linked hospitality property
  const catalogMeta = getExperienceCatalogMeta(exp);
  const linkedProperty = getLinkedPropertyPayload(exp);
  const resolvedTheme = JSON.parse(exp.theme_json || "{}");
  if (linkedProperty) {
    if (!resolvedTheme.logoUrl && linkedProperty.logoUrl) resolvedTheme.logoUrl = linkedProperty.logoUrl;
    if (!resolvedTheme.coverImageUrl && linkedProperty.coverImageUrl) resolvedTheme.coverImageUrl = linkedProperty.coverImageUrl;
  }

  const hasEntryScreen = screens.some(s => s.screenKey === exp.entry_screen_key);
  const entryScreenKey = hasEntryScreen ? exp.entry_screen_key : (screens[0]?.screenKey || exp.entry_screen_key || "welcome");

  return enrichPublicExperienceExtras(exp, {
    experience: {
      id: exp.id,
      tenantId: exp.tenant_id,
      slug: exp.slug,
      name: exp.name,
      domainType: exp.domain_type,
      businessEntityId: exp.business_entity_id,
      crmPipelineId: exp.crm_pipeline_id,
      assignedPhoneNumberId: exp.assigned_phone_number_id,
      entryScreenKey,
      theme: resolvedTheme,
      features: JSON.parse(exp.features_json || "{}"),
      businessHours: JSON.parse(exp.business_hours_json || "{}"),
      status: exp.status
    },
    screens,
    formFieldsByScreen,
    catalogMeta,
    linkedProperty
  });
}

/**
 * Builds a live, deduplicated unified media gallery feed for an experience across
 * property/business gallery, room/catalog offering photos, and theme cover image.
 * Always queries live tables so #inventory/#catalog photo edits appear immediately without republishing.
 */
function buildExperienceGalleryPhotos(exp, linkedProperty = null, resolvedTheme = null) {
  const tenantId = Number(exp?.tenant_id || exp?.tenantId || 1);
  const domainUpper = String(exp?.domain_type || exp?.domainType || "").toUpperCase();
  const photos = [];
  const seenUrls = new Set();

  const pushPhoto = (entry, prepend = false) => {
    const cleanUrl = typeof entry?.url === "string" ? entry.url.trim() : "";
    if (!cleanUrl || seenUrls.has(cleanUrl)) return;
    seenUrls.add(cleanUrl);
    const normalized = {
      id: String(entry.id || `gal_${photos.length + 1}`),
      url: cleanUrl,
      caption: entry.caption || "",
      alt: entry.alt || entry.caption || "Gallery photo",
      group: entry.group || "Property & Surroundings",
      category: entry.category || entry.group || "Property & Surroundings",
      type: entry.type || "PROPERTY",
      offeringId: entry.offeringId !== undefined && entry.offeringId !== null ? entry.offeringId : null,
      isPrimary: Boolean(entry.isPrimary),
      displayOrder: Number(entry.displayOrder ?? photos.length)
    };
    if (prepend) {
      photos.unshift(normalized);
    } else {
      photos.push(normalized);
    }
  };

  let propRow = null;
  if (domainUpper === "HOSPITALITY") {
    try {
      propRow = resolveLinkedPropertyForExperience(tenantId, exp.business_entity_id || exp.businessEntityId);
    } catch (_) {
      propRow = null;
    }

    if (propRow) {
      let propGallery = [];
      try {
        propGallery = Array.isArray(propRow.gallery)
          ? propRow.gallery
          : JSON.parse(propRow.gallery_json || "[]");
      } catch (_) {
        propGallery = [];
      }
      if (Array.isArray(propGallery)) {
        propGallery.forEach((img, idx) => {
          const url = typeof img === "string" ? img : (img?.image_url || img?.url);
          pushPhoto({
            id: img?.id || `prop_img_${idx}`,
            url,
            caption: img?.caption || propRow.name || exp.name || "Property & Surroundings",
            alt: img?.alt_text || img?.caption || propRow.name || "Property photo",
            group: "Property & Surroundings",
            category: img?.category || "Resort & Amenities",
            type: "PROPERTY",
            offeringId: null,
            isPrimary: Boolean(img?.is_primary),
            displayOrder: img?.display_order ?? idx
          });
        });
      }
    }
  }

  // Room / Offering images
  let addedRoomPhotos = false;
  if (domainUpper === "HOSPITALITY" && propRow?.id) {
    try {
      const roomTypes = db.prepare(`
        SELECT id, name, primary_image_url
        FROM room_types
        WHERE tenant_id = ? AND property_id = ? AND COALESCE(active, 1) = 1 AND COALESCE(status, 'ACTIVE') != 'ARCHIVED'
        ORDER BY id ASC
      `).all(tenantId, propRow.id);

      const roomImgStmt = db.prepare(`
        SELECT id, image_url, caption, alt_text, is_primary, display_order
        FROM hospitality_room_images
        WHERE room_type_id = ? AND tenant_id = ?
        ORDER BY is_primary DESC, display_order ASC, id ASC
      `);

      for (const rc of roomTypes) {
        let rawImages = [];
        try {
          rawImages = roomImgStmt.all(rc.id, tenantId) || [];
        } catch (_) {
          rawImages = [];
        }

        for (const img of rawImages) {
          pushPhoto({
            id: `room_${rc.id}_img_${img.id || photos.length + 1}`,
            url: img.image_url,
            caption: img.caption || rc.name,
            alt: img.alt_text || img.caption || rc.name,
            group: rc.name,
            category: rc.name,
            type: "OFFERING",
            offeringId: Number(rc.id),
            isPrimary: Number(img.is_primary) === 1,
            displayOrder: img.display_order ?? photos.length
          });
          addedRoomPhotos = true;
        }

        if (rc.primary_image_url) {
          pushPhoto({
            id: `room_${rc.id}_primary`,
            url: rc.primary_image_url,
            caption: rc.name,
            alt: rc.name,
            group: rc.name,
            category: rc.name,
            type: "OFFERING",
            offeringId: Number(rc.id),
            isPrimary: true,
            displayOrder: photos.length
          });
          addedRoomPhotos = true;
        }
      }
    } catch (_) {}
  }

  // Standard / multi-industry catalog_items + catalog_item_media (all domains or fallback when no hospitality rooms)
  if (domainUpper !== "HOSPITALITY" || !addedRoomPhotos) {
    try {
      let sql = `
        SELECT id, title, image_url, gallery_json
        FROM catalog_items
        WHERE tenant_id = ? AND COALESCE(is_active, 1) = 1 AND COALESCE(delete_status, 0) = 0
      `;
      const params = [tenantId];
      if (exp.business_entity_id) {
        sql += " AND entity_id = ?";
        params.push(exp.business_entity_id);
      }
      sql += " ORDER BY sort_order ASC, id ASC";
      const catalogRows = db.prepare(sql).all(...params) || [];

      const mediaStmt = db.prepare(`
        SELECT id, media_url, caption, is_primary, sort_order
        FROM catalog_item_media
        WHERE catalog_item_id = ? AND COALESCE(delete_status, 0) = 0
        ORDER BY is_primary DESC, sort_order ASC, id ASC
      `);

      for (const item of catalogRows) {
        const itemTitle = item.title || `Item ${item.id}`;
        let dbMedia = [];
        try {
          dbMedia = mediaStmt.all(item.id) || [];
        } catch (_) {
          dbMedia = [];
        }

        for (const m of dbMedia) {
          pushPhoto({
            id: `cat_${item.id}_media_${m.id || photos.length + 1}`,
            url: m.media_url,
            caption: m.caption || itemTitle,
            alt: m.caption || itemTitle,
            group: itemTitle,
            category: itemTitle,
            type: "OFFERING",
            offeringId: Number(item.id),
            isPrimary: Number(m.is_primary) === 1,
            displayOrder: m.sort_order ?? photos.length
          });
        }

        let itemGallery = [];
        try {
          itemGallery = JSON.parse(item.gallery_json || "[]");
        } catch (_) {
          itemGallery = [];
        }
        if (Array.isArray(itemGallery)) {
          itemGallery.forEach((entry, idx) => {
            const url = typeof entry === "string" ? entry : (entry?.url || entry?.image_url);
            pushPhoto({
              id: `cat_${item.id}_gal_${idx}`,
              url,
              caption: (typeof entry === "object" && entry?.caption) || itemTitle,
              alt: itemTitle,
              group: itemTitle,
              category: itemTitle,
              type: "OFFERING",
              offeringId: Number(item.id),
              isPrimary: false,
              displayOrder: photos.length
            });
          });
        }

        if (item.image_url) {
          pushPhoto({
            id: `cat_${item.id}_primary`,
            url: item.image_url,
            caption: itemTitle,
            alt: itemTitle,
            group: itemTitle,
            category: itemTitle,
            type: "OFFERING",
            offeringId: Number(item.id),
            isPrimary: true,
            displayOrder: photos.length
          });
        }
      }
    } catch (_) {}
  }

  // Fallback: experience.theme.coverImageUrl & property cover images ONLY if not already present
  const coverCandidates = [
    resolvedTheme?.coverImageUrl,
    linkedProperty?.coverImageUrl,
    propRow?.cover_image_url,
    propRow?.primary_image_url
  ];
  for (let i = 0; i < coverCandidates.length; i += 1) {
    const cov = coverCandidates[i];
    if (cov && typeof cov === "string" && cov.trim()) {
      pushPhoto({
        id: `cover_${i + 1}`,
        url: cov.trim(),
        caption: exp.name || linkedProperty?.name || propRow?.name || "Featured View",
        alt: exp.name || linkedProperty?.name || "Featured View",
        group: "Property & Surroundings",
        category: "Property & Surroundings",
        type: "PROPERTY",
        offeringId: null,
        isPrimary: i === 0,
        displayOrder: 0
      }, i === 0);
    }
  }

  return photos;
}

/**
 * Dedicated live gallery feed endpoint helper for /api/v1/public/x/:slug/gallery.
 */
function getPublicGallery(slug) {
  if (!slug || typeof slug !== "string") {
    const err = new Error("Experience slug is required");
    err.statusCode = 400;
    throw err;
  }

  let exp = db.prepare(`
    SELECT * FROM inapp_experiences
    WHERE slug = ? AND delete_status = 0
  `).get(slug.trim());

  if (!exp) {
    // Auto-heal / resolve retail storefront from ecom_stores (handles exact slug or legacy "-shop" links)
    try {
      const cleanSlug = slug.trim();
      const baseCandidate = cleanSlug.endsWith("-shop") ? cleanSlug.slice(0, -5) : cleanSlug;
      const storeRow = db.prepare(`
        SELECT * FROM ecom_stores
        WHERE (store_slug = ? OR store_slug = ?)
          AND COALESCE(delete_status, 0) = 0
        LIMIT 1
      `).get(cleanSlug, baseCandidate);
      if (storeRow && String(storeRow.onboarding_status || "").toUpperCase() !== "DRAFT") {
        // ecomStoreService imported at module top
        const synced = ecomStoreService.syncStorefrontExperience(storeRow.tenant_id, storeRow, "system");
        if (synced?.id) {
          exp = db.prepare("SELECT * FROM inapp_experiences WHERE id = ? AND delete_status = 0").get(synced.id);
        }
      }
    } catch (_) {}
  }

  if (!exp) {
    const err = new Error("Experience not found");
    err.statusCode = 404;
    throw err;
  }

  if (exp.status !== "PUBLISHED" || exp.active_status !== 1) {
    const err = new Error("This experience is currently paused or inactive");
    err.statusCode = 410;
    throw err;
  }

  const linkedProperty = getLinkedPropertyPayload(exp);
  let resolvedTheme = {};
  try {
    resolvedTheme = JSON.parse(exp.theme_json || "{}");
  } catch (_) {}
  if (linkedProperty && !resolvedTheme.coverImageUrl && linkedProperty.coverImageUrl) {
    resolvedTheme.coverImageUrl = linkedProperty.coverImageUrl;
  }

  const galleryPhotos = buildExperienceGalleryPhotos(exp, linkedProperty, resolvedTheme);
  const groups = [];
  const seenGroups = new Set();
  for (const p of galleryPhotos) {
    if (p.group && !seenGroups.has(p.group)) {
      seenGroups.add(p.group);
      groups.push(p.group);
    }
  }

  return {
    galleryPhotos,
    photos: galleryPhotos,
    groups,
    count: galleryPhotos.length
  };
}

/**
 * Enriches public experience payload with tenant rate plans, add-ons, FAQs, pricing mode, galleryPhotos, and map URL.
 */
function enrichPublicExperienceExtras(exp, payload) {
  const tenantId = Number(exp.tenant_id || 1);
  const domainUpper = String(exp.domain_type || "").toUpperCase();
  const linkedProperty = payload.linkedProperty || null;

  let ratePlans = [];
  let addOns = [];
  let faqs = [];

  try {
    if (domainUpper === "HOSPITALITY" && linkedProperty?.id) {
      const rawPlans = db.prepare(`
        SELECT id, name, code, meal_plan, description, cancellation_policy, is_refundable
        FROM hospitality_rate_plans
        WHERE property_id = ? AND tenant_id = ? AND is_active = 1
        ORDER BY id ASC
      `).all(linkedProperty.id, tenantId);
      const MEAL_PCT = { EP: 0, CP: 15, MAP: 35, AP: 50 };
      ratePlans = rawPlans.map((rp) => {
        const key = String(rp.code || rp.meal_plan || "EP").toUpperCase();
        return {
          ...rp,
          surcharge_pct: MEAL_PCT[key] ?? 0
        };
      });
    }
  } catch (_) {}

  try {
    const addonRows = db.prepare(`
      SELECT a.id, a.group_id, a.name, a.description, a.image_url, a.price, a.price_mode, a.gst_percent, a.max_quantity,
             g.name as group_name, g.title as group_title
      FROM catalog_addons a
      JOIN catalog_addon_groups g ON g.id = a.group_id
      WHERE a.tenant_id = ? AND COALESCE(a.delete_status, 0) = 0 AND COALESCE(g.delete_status, 0) = 0
        AND a.is_available = 1
      ORDER BY a.display_order ASC, a.id ASC
      LIMIT 30
    `).all(tenantId);
    addOns = addonRows.map((r) => ({
      id: r.id,
      groupId: r.group_id,
      groupName: r.group_title || r.group_name || "Add-Ons",
      name: r.name,
      description: r.description || "",
      imageUrl: r.image_url || null,
      price: Number(r.price || 0),
      priceMode: r.price_mode || "FIXED",
      gstPercent: Number(r.gst_percent || 0),
      maxQuantity: Number(r.max_quantity || 10)
    }));
  } catch (_) {}

  try {
    if (domainUpper === "HOSPITALITY" && linkedProperty?.id) {
      faqs = db.prepare(`
        SELECT id, category, question, answer
        FROM hospitality_faqs
        WHERE property_id = ? AND tenant_id = ? AND is_active = 1
        ORDER BY display_order ASC, id ASC
        LIMIT 12
      `).all(linkedProperty.id, tenantId);
    }
    if (faqs.length === 0) {
      const kbRows = db.prepare(`
        SELECT id, title as question, content_text as answer, source_type as category
        FROM ai_knowledge_sources
        WHERE tenant_id = ? AND COALESCE(active_status, 1) = 1 AND COALESCE(delete_status, 0) = 0
        ORDER BY id ASC
        LIMIT 8
      `).all(tenantId);
      faqs = kbRows;
    }
  } catch (_) {}

  let pricingMode = domainUpper === "HOSPITALITY"
    ? "PER_NIGHT"
    : (domainUpper === "CLASSES" ? "PER_SEAT" : (domainUpper === "APPOINTMENTS" ? "PER_SLOT" : "PER_UNIT_MOQ"));
  try {
    const firstItem = db.prepare(`
      SELECT pricing_mode FROM catalog_items
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 AND COALESCE(active_status, 1) = 1
      ORDER BY id ASC LIMIT 1
    `).get(tenantId);
    if (firstItem?.pricing_mode && domainUpper !== "HOSPITALITY") {
      pricingMode = firstItem.pricing_mode;
    }
  } catch (_) {}

  const galleryPhotos = buildExperienceGalleryPhotos(
    exp,
    linkedProperty,
    payload?.experience?.theme || null
  );

  let storeConfig = null;
  if (["RETAIL_ECOM", "B2B_WHOLESALE", "RETAIL", "ECOMMERCE"].includes(domainUpper)) {
    try {
      const cleanExpSlug = String(exp.slug || "").trim().toLowerCase();
      const baseExpSlug = cleanExpSlug.endsWith("-shop") ? cleanExpSlug.slice(0, -5) : cleanExpSlug;
      const storeRow = (exp.business_entity_id
        ? db.prepare(`
            SELECT * FROM ecom_stores
            WHERE tenant_id = ? AND entity_id = ?
              AND COALESCE(delete_status, 0) = 0
            ORDER BY id ASC LIMIT 1
          `).get(tenantId, exp.business_entity_id)
        : null)
        || db.prepare(`
          SELECT * FROM ecom_stores
          WHERE tenant_id = ? AND LOWER(store_slug) IN (?, ?)
            AND COALESCE(delete_status, 0) = 0
          ORDER BY id ASC LIMIT 1
        `).get(tenantId, cleanExpSlug, baseExpSlug);

      if (storeRow) {
        let storeTheme = {};
        try { storeTheme = storeRow.storefront_theme_json ? JSON.parse(storeRow.storefront_theme_json) : {}; } catch (_) {}
        const expTheme = payload?.experience?.theme || {};
        const resolvedBrandColor = expTheme.primaryColor || storeRow.brand_color || storeTheme.primaryColor || "#0F766E";
        const resolvedLogoUrl = expTheme.logoUrl || storeRow.logo_url || storeTheme.logoUrl || null;
        const resolvedBannerUrl = expTheme.coverImageUrl || storeRow.banner_url || storeTheme.coverImageUrl || null;

        storeConfig = {
          id: storeRow.id,
          storeSlug: storeRow.store_slug,
          storeName: storeRow.store_name,
          legalName: storeRow.legal_name,
          gstin: storeRow.gstin || null,
          stateCode: storeRow.state_code || "MH",
          stateName: storeRow.state_name || "Maharashtra",
          currency: storeRow.currency || "INR",
          taxInclusiveDefault: Number(storeRow.tax_inclusive_default || 0) === 1,
          allowCod: Number(storeRow.allow_cod ?? 1) === 1,
          codFee: Number(storeRow.cod_fee || 0),
          codMaxAmount: storeRow.cod_max_amount !== null && storeRow.cod_max_amount !== undefined ? Number(storeRow.cod_max_amount) : null,
          allowStorePickup: Number(storeRow.allow_store_pickup ?? 1) === 1,
          flatShippingFee: Number(storeRow.flat_shipping_fee || 0),
          freeShippingThreshold: storeRow.free_shipping_threshold !== null && storeRow.free_shipping_threshold !== undefined ? Number(storeRow.free_shipping_threshold) : null,
          returnWindowDays: Number(storeRow.return_window_days || 7),
          supportPhone: storeRow.support_phone || null,
          supportEmail: storeRow.support_email || null,
          logoUrl: resolvedLogoUrl,
          bannerUrl: resolvedBannerUrl,
          brandColor: resolvedBrandColor
        };

        if (payload?.experience) {
          const curName = String(payload.experience.name || "").trim();
          if (!curName || /^online store$/i.test(curName)) {
            payload.experience.name = storeRow.store_name || payload.experience.name;
          }
          payload.experience.theme = {
            ...expTheme,
            primaryColor: resolvedBrandColor,
            ...(resolvedLogoUrl ? { logoUrl: resolvedLogoUrl } : {}),
            ...(resolvedBannerUrl ? { coverImageUrl: resolvedBannerUrl } : {})
          };
        }
      }
    } catch (_) {}
  }

  return {
    ...payload,
    experience: {
      ...payload.experience,
      pricingMode,
      faqs
    },
    storeConfig,
    ratePlans,
    addOns,
    faqs,
    galleryPhotos
  };
}

/**
 * Resolves the authoritative Hospitality Property linked to an experience via business_entity_id
 * (supports business_entities.settings_json.property_id, name match, or active tenant fallback).
 */
function resolveLinkedPropertyForExperience(tenantId, businessEntityId = null) {
  const numericTenantId = Number(tenantId) || 1;
  const hasActiveRooms = (propId) => {
    try {
      return Number(db.prepare("SELECT COUNT(*) as c FROM room_types WHERE property_id = ? AND tenant_id = ? AND COALESCE(active, 1) = 1").get(propId, numericTenantId)?.c || 0) > 0;
    } catch (_) {
      return true;
    }
  };

  let fallbackPropFromEntity = null;
  if (businessEntityId) {
    const ent = db.prepare("SELECT id, name, settings_json FROM business_entities WHERE id = ? AND tenant_id = ? LIMIT 1").get(businessEntityId, numericTenantId);
    if (ent) {
      let settingsPropId = null;
      try {
        const parsed = ent.settings_json ? JSON.parse(ent.settings_json) : {};
        if (parsed?.property_id) settingsPropId = Number(parsed.property_id);
      } catch (_) {}
      if (settingsPropId) {
        const bySetting = db.prepare("SELECT * FROM properties WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1").get(settingsPropId, numericTenantId);
        if (bySetting) {
          if (hasActiveRooms(bySetting.id)) return bySetting;
          fallbackPropFromEntity = bySetting;
        }
      }
      if (ent.name) {
        const byName = db.prepare("SELECT * FROM properties WHERE tenant_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) AND COALESCE(delete_status, 0) = 0 LIMIT 1").get(numericTenantId, ent.name);
        if (byName) {
          if (hasActiveRooms(byName.id)) return byName;
          if (!fallbackPropFromEntity) fallbackPropFromEntity = byName;
        }
        const cleanEnt = String(ent.name).trim();
        if (cleanEnt.length >= 3) {
          const byLike = db.prepare("SELECT * FROM properties WHERE tenant_id = ? AND LOWER(name) LIKE LOWER(?) AND COALESCE(delete_status, 0) = 0 ORDER BY CASE WHEN publication_status = 'PUBLISHED' THEN 0 ELSE 1 END, id DESC LIMIT 1").get(numericTenantId, `%${cleanEnt}%`);
          if (byLike) {
            if (hasActiveRooms(byLike.id)) return byLike;
            if (!fallbackPropFromEntity) fallbackPropFromEntity = byLike;
          }
        }
      }
    }
    const directProp = db.prepare("SELECT * FROM properties WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1").get(businessEntityId, numericTenantId);
    if (directProp) {
      if (hasActiveRooms(directProp.id)) return directProp;
      if (!fallbackPropFromEntity) fallbackPropFromEntity = directProp;
    }
  }

  // Prefer active PUBLISHED hospitality property that actually owns the tenant's active room categories (e.g., Dapoli over stale seeded Alibaug)
  try {
    const byRooms = db.prepare(`
      SELECT p.* FROM properties p
      JOIN room_types rt ON rt.property_id = p.id AND rt.tenant_id = p.tenant_id AND COALESCE(rt.active, 1) = 1
      WHERE p.tenant_id = ? AND COALESCE(p.delete_status, 0) = 0
      ORDER BY CASE WHEN p.publication_status = 'PUBLISHED' THEN 0 ELSE 1 END, p.updated_at DESC, p.id DESC
      LIMIT 1
    `).get(numericTenantId);
    if (byRooms) return byRooms;
  } catch (_) {}

  if (fallbackPropFromEntity) return fallbackPropFromEntity;

  return db.prepare(`
    SELECT * FROM properties
    WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
    ORDER BY CASE WHEN publication_status = 'PUBLISHED' THEN 0 ELSE 1 END, id DESC
    LIMIT 1
  `).get(numericTenantId) || null;
}

function formatPropertyLocationLabel(prop) {
  if (!prop) return null;
  const rawCity = String(prop.city || prop.district || "").trim();
  const rawState = String(prop.state || "").trim();
  if (!rawCity && !rawState) return String(prop.address || "").trim() || null;
  if (rawCity && rawState && rawCity.toLowerCase().includes(rawState.toLowerCase())) {
    return rawCity;
  }
  return [rawCity, rawState].filter(Boolean).join(", ") || null;
}

function getLinkedPropertyPayload(exp) {
  if (!exp || String(exp.domain_type || "").toUpperCase() !== "HOSPITALITY") return null;
  const prop = resolveLinkedPropertyForExperience(exp.tenant_id, exp.business_entity_id);
  if (!prop) return null;

  let policies = [];
  let facilities = [];
  try {
    policies = db.prepare("SELECT policy_type, title, content FROM hospitality_policies WHERE property_id = ? AND tenant_id = ? ORDER BY policy_type ASC").all(prop.id, exp.tenant_id);
  } catch (_) {}
  try {
    facilities = db.prepare("SELECT name, category, icon FROM hospitality_facilities WHERE property_id = ? AND tenant_id = ? AND is_active = 1 ORDER BY category ASC, name ASC").all(prop.id, exp.tenant_id);
  } catch (_) {}

  const locationLabel = formatPropertyLocationLabel(prop);

  return {
    id: prop.id,
    name: prop.name,
    description: prop.description || null,
    address: prop.address || null,
    city: prop.city || prop.district || null,
    state: prop.state || null,
    locationLabel,
    country: prop.country || "India",
    latitude: prop.latitude || null,
    longitude: prop.longitude || null,
    directionsUrl: (prop.latitude && prop.longitude)
      ? `https://www.google.com/maps?q=${prop.latitude},${prop.longitude}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([prop.name, prop.address, prop.city, prop.state].filter(Boolean).join(", "))}`,
    phone: prop.phone || null,
    email: prop.email || null,
    checkInTime: prop.check_in_time || "14:00",
    checkOutTime: prop.check_out_time || "11:00",
    logoUrl: prop.logo_url || null,
    coverImageUrl: prop.cover_image_url || prop.primary_image_url || null,
    currency: prop.currency || "INR",
    policies,
    facilities
  };
}

/**
 * Calculates price bounds and categories for an experience dynamically
 */
function getExperienceCatalogMeta(exp) {
  let minPrice = 0;
  let maxPrice = 100000;
  let totalItems = 0;
  let categories = [];

  try {
    if (exp.domain_type === "HOSPITALITY") {
      // Match property strictly inside exp.tenant_id using linked business_entity_id
      const prop = resolveLinkedPropertyForExperience(exp.tenant_id, exp.business_entity_id);

      if (prop?.id) {
        const roomTypes = db.prepare(`
          SELECT id, name, base_rate FROM room_types
          WHERE tenant_id = ? AND property_id = ? AND active = 1
        `).all(exp.tenant_id, prop.id);

        if (roomTypes.length > 0) {
          totalItems = roomTypes.length;
          const rates = roomTypes.map(r => Number(r.base_rate) || 0);
          minPrice = Math.min(...rates);
          maxPrice = Math.max(...rates);
          categories = [{ id: "rooms", name: "Rooms & Villas", slug: "rooms" }];
          return { minPrice, maxPrice, totalItems, categories };
        }
      }
    }

    // Standard Catalog Items lookup
    const entityId = exp.business_entity_id;
    let itemsQuery = "SELECT id, base_price, category_id FROM catalog_items WHERE tenant_id = ? AND is_active = 1";
    const params = [exp.tenant_id];

    if (entityId) {
      itemsQuery += " AND entity_id = ?";
      params.push(entityId);
    }

    const items = db.prepare(itemsQuery).all(...params);
    if (items.length > 0) {
      totalItems = items.length;
      const prices = items.map(i => Number(i.base_price) || 0);
      minPrice = Math.min(...prices);
      maxPrice = Math.max(...prices);

      let catQuery = "SELECT id, name, slug FROM catalog_categories WHERE tenant_id = ? AND is_active = 1";
      const catParams = [exp.tenant_id];
      if (entityId) {
        catQuery += " AND entity_id = ?";
        catParams.push(entityId);
      }
      categories = db.prepare(catQuery).all(...catParams);
    }
  } catch (err) {
    console.warn("[inappRuntimeService] getExperienceCatalogMeta warning:", err.message);
  }

  return { minPrice, maxPrice, totalItems, categories };
}

/**
 * Starts or resumes a visitor session
 */
function startOrResumeSession(slug, { sessionToken, contactPhone, contactName, initialData, attribution, demoMode = false } = {}) {
  const { experience, screens } = getPublicExperience(slug);
  const entryScreenKey = experience.entryScreenKey || screens[0]?.screenKey || "welcome";
  const attr = extractAttribution(attribution || initialData || {});

  if (sessionToken && typeof sessionToken === "string") {
    // Resume existing session if not expired (checked against UTC)
    const session = db.prepare(`
      SELECT * FROM inapp_sessions
      WHERE session_token = ? AND experience_id = ? AND delete_status = 0
    `).get(sessionToken.trim(), experience.id);

    if (session) {
      // Check if session has not expired
      const isExpired = db.prepare(`
        SELECT (expires_at < UTC_TIMESTAMP()) as is_expired
        FROM inapp_sessions WHERE id = ?
      `).get(session.id)?.is_expired === 1;

      if (!isExpired) {
        // Touch session & preserve first-touch UTM if not yet set
        db.prepare(`
          UPDATE inapp_sessions
          SET last_activity_at = UTC_TIMESTAMP(),
              expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 24 HOUR),
              utm_source = COALESCE(NULLIF(utm_source, ''), ?),
              utm_medium = COALESCE(NULLIF(utm_medium, ''), ?),
              utm_campaign = COALESCE(NULLIF(utm_campaign, ''), ?),
              utm_content = COALESCE(NULLIF(utm_content, ''), ?),
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(attr.utm_source, attr.utm_medium, attr.utm_campaign, attr.utm_content, session.id);

        let transcript = [];
        try {
          transcript = JSON.parse(session.transcript_json || "[]");
        } catch (_) {}
        if (transcript.length === 0) {
          transcript = buildTranscriptFromScreen(experience.id, session.current_screen_key || entryScreenKey);
        }

        return {
          sessionToken: session.session_token,
          currentScreenKey: session.current_screen_key || entryScreenKey,
          navigationStack: JSON.parse(session.navigation_stack_json || "[]"),
          stateData: JSON.parse(session.state_data_json || "{}"),
          transcript,
          channelOwner: session.channel_owner || "SURVYA",
          optimisticLockVersion: Number(session.optimistic_lock_version || 1),
          demoMode: Boolean(session.demo_mode)
        };
      }
    }
  }

  // Create brand new session pinned to currently published version snapshot (if published via governance)
  const newToken = `exp_${crypto.randomBytes(16).toString("hex")}`;
  const navigationStack = [entryScreenKey];
  const stateData = sanitizePayloadValue({
    ...(initialData && typeof initialData === "object" ? initialData : {}),
    ...(attr.utm_source ? { utm_source: attr.utm_source } : {}),
    ...(attr.utm_medium ? { utm_medium: attr.utm_medium } : {}),
    ...(attr.utm_campaign ? { utm_campaign: attr.utm_campaign } : {}),
    ...(attr.utm_content ? { utm_content: attr.utm_content } : {})
  });
  const initialTranscript = buildTranscriptFromScreen(experience.id, entryScreenKey);

  const sessIns = db.prepare(`
    INSERT INTO inapp_sessions (
      tenant_id, experience_id, session_token, visitor_phone, visitor_name,
      current_screen_key, navigation_stack_json, state_data_json, transcript_json,
      channel_owner, optimistic_lock_version, demo_mode,
      experience_version_id, experience_version_number,
      utm_source, utm_medium, utm_campaign, utm_content,
      expires_at, last_activity_at, status, active_status, delete_status,
      created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      'SURVYA', 1, ?,
      ?, ?,
      ?, ?, ?, ?,
      DATE_ADD(UTC_TIMESTAMP(), INTERVAL 24 HOUR), UTC_TIMESTAMP(), 'ACTIVE', 1, 0,
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
  `).run(
    experience.tenantId || experience.tenant_id || 1,
    experience.id,
    newToken,
    contactPhone || null,
    contactName || null,
    entryScreenKey,
    JSON.stringify(navigationStack),
    JSON.stringify(stateData),
    JSON.stringify(initialTranscript),
    demoMode ? 1 : 0,
    experience.publishedVersionId || null,
    experience.publishedVersionNumber || null,
    attr.utm_source,
    attr.utm_medium,
    attr.utm_campaign,
    attr.utm_content
  );

  if (!demoMode) {
    syncInappTurnToInbox({
      tenantId: experience.tenantId || experience.tenant_id || 1,
      experience,
      sessionId: Number(sessIns.lastInsertRowid),
      contactPhone: contactPhone || null,
      contactName: contactName || null,
      messageBody: `Started In-App Experience: ${experience.name || experience.slug}`,
      messageType: "text",
      waMessageId: `inapp_start_${sessIns.lastInsertRowid}`,
      demoMode: false
    });
  }

  return {
    sessionToken: newToken,
    currentScreenKey: entryScreenKey,
    navigationStack,
    stateData,
    transcript: initialTranscript,
    channelOwner: "SURVYA",
    optimisticLockVersion: 1,
    demoMode: Boolean(demoMode)
  };
}

/**
 * Filter and query live items by price range, category, search, and sort
 */
function getCatalogItems(slug, query = {}) {
  const { experience, catalogMeta } = getPublicExperience(slug);
  const minPrice = query.minPrice !== undefined && query.minPrice !== "" ? Number(query.minPrice) : null;
  const maxPrice = query.maxPrice !== undefined && query.maxPrice !== "" ? Number(query.maxPrice) : null;
  const categoryId = query.categoryId || null;
  const search = query.search ? String(query.search).trim() : null;
  const sort = query.sort || "sort_order";

  let items = [];

  const expTenantId = experience.tenantId || experience.tenant_id;
  if (experience.domainType === "HOSPITALITY" && expTenantId) {
    // unifiedCatalogService imported at module top
    const prop = resolveLinkedPropertyForExperience(expTenantId, experience.businessEntityId);
    const propId = prop?.id || null;
    const unified = unifiedCatalogService.getUnifiedOfferings(expTenantId, {
      propertyId: propId,
      entityId: experience.businessEntityId || null,
      checkIn: query.checkIn || null,
      checkOut: query.checkOut || null,
      guests: query.guests || null,
      minPrice,
      maxPrice,
      search,
      sort
    });

    items = unified.offerings.map((o) => ({
      ...o,
      allowRateDiscussion: Boolean(o.allowRateDiscussion ?? o.allow_rate_discussion),
      allowRateNegotiation: Boolean(o.allowRateDiscussion ?? o.allow_rate_discussion)
    }));

    return {
      success: true,
      count: items.length,
      items,
      minPrice: catalogMeta.minPrice,
      maxPrice: catalogMeta.maxPrice
    };
  }

  // Standard Catalog Items query
  let sql = `
    SELECT i.*, c.name as category_name, mts.tax_rate as master_tax_rate
    FROM catalog_items i
    LEFT JOIN catalog_categories c ON i.category_id = c.id
    LEFT JOIN master_tax_slabs mts ON mts.id = i.master_tax_slab_id
    WHERE i.tenant_id = ?
      AND COALESCE(i.is_active, 1) = 1
      AND COALESCE(i.active_status, 1) = 1
      AND COALESCE(i.delete_status, 0) = 0
  `;
  const params = [expTenantId];

  if (experience.businessEntityId) {
    sql += " AND i.entity_id = ?";
    params.push(experience.businessEntityId);
  }

  if (minPrice !== null && !isNaN(minPrice)) {
    sql += " AND i.base_price >= ?";
    params.push(minPrice);
  }
  if (maxPrice !== null && !isNaN(maxPrice)) {
    sql += " AND i.base_price <= ?";
    params.push(maxPrice);
  }
  if (categoryId) {
    sql += " AND (i.category_id = ? OR c.slug = ?)";
    params.push(categoryId, categoryId);
  }
  if (search) {
    sql += " AND (i.title LIKE ? OR i.short_description LIKE ? OR i.sku LIKE ?)";
    const term = `%${search}%`;
    params.push(term, term, term);
  }

  if (sort === "price_asc") {
    sql += " ORDER BY i.base_price ASC";
  } else if (sort === "price_desc") {
    sql += " ORDER BY i.base_price DESC";
  } else if (sort === "newest") {
    sql += " ORDER BY i.created_at DESC, i.id DESC";
  } else {
    sql += " ORDER BY i.sort_order ASC, i.id ASC";
  }

  const rows = db.prepare(sql).all(...params);

  // Variant retrieval
  const getVariantsStmt = db.prepare("SELECT * FROM catalog_item_variants WHERE item_id = ? AND is_active = 1");

  items = rows.map(item => {
    const images = [];

    if (item.image_url) {
      images.push({
        url: item.image_url,
        caption: item.title,
        isPrimary: true
      });
    }

    let gallery = [];
    try {
      gallery = JSON.parse(item.gallery_json || "[]");
    } catch (_) {}

    if (Array.isArray(gallery)) {
      for (const entry of gallery) {
        const url = typeof entry === "string" ? entry : entry.url;
        if (url && !images.some(ex => ex.url === url)) {
          images.push({
            url,
            caption: typeof entry === "object" ? entry.caption : item.title,
            isPrimary: false
          });
        }
      }
    }

    // Also include media from catalog_item_media if available
    try {
      const dbMedia = db.prepare(`
        SELECT COALESCE(media_url, image_url) as media_url, caption, is_primary FROM catalog_item_media
        WHERE catalog_item_id = ? AND COALESCE(delete_status, 0) = 0
        ORDER BY is_primary DESC, sort_order ASC, id ASC
      `).all(item.id);
      for (const m of dbMedia) {
        if (m.media_url && !images.some(ex => ex.url === m.media_url)) {
          images.push({
            url: m.media_url,
            caption: m.caption || item.title,
            isPrimary: m.is_primary === 1
          });
        }
      }
    } catch (_) {}

    const legacyVariants = getVariantsStmt.all(item.id);
    let ecomVariants = [];
    try {
      const rawEcomVars = db.prepare(`
        SELECT v.*, COALESCE(SUM(b.available_qty), 0) AS available_qty
        FROM ecom_product_variants v
        LEFT JOIN ecom_inventory_balances b ON b.variant_id = v.id AND b.tenant_id = v.tenant_id
        WHERE v.catalog_item_id = ? AND v.tenant_id = ?
          AND COALESCE(v.delete_status, 0) = 0 AND v.status = 'ACTIVE'
        GROUP BY v.id
        ORDER BY v.is_default DESC, v.id ASC
      `).all(item.id, expTenantId);
      ecomVariants = rawEcomVars.map((v) => {
        let options = {};
        try { options = v.option_values_json ? JSON.parse(v.option_values_json) : {}; } catch (_) {}
        return {
          id: v.id,
          variantId: v.id,
          sku: v.sku,
          title: v.title,
          name: v.title,
          price: Number(v.selling_price ?? item.base_price ?? 0),
          sellingPrice: Number(v.selling_price ?? item.base_price ?? 0),
          compareAtPrice: v.compare_at_price !== null && v.compare_at_price !== undefined ? Number(v.compare_at_price) : null,
          options,
          optionValues: options,
          stockOnHand: Number(v.available_qty || 0),
          availableQty: Number(v.available_qty || 0),
          trackInventory: Number(v.track_inventory ?? 1) === 1,
          allowBackorder: Number(v.allow_backorder || 0) === 1,
          imageUrl: v.image_url || null,
          isDefault: Number(v.is_default || 0) === 1
        };
      });
    } catch (_) {}

    const variants = ecomVariants.length > 0 ? ecomVariants : legacyVariants;
    const stockQty = ecomVariants.length > 0
      ? ecomVariants.reduce((sum, v) => sum + Number(v.availableQty || 0), 0)
      : Number(item.stock_qty ?? item.stock_quantity ?? 0);
    const resolvedTaxRate = Number(item.gst_percent) > 0
      ? Number(item.gst_percent)
      : (Number(item.tax_rate) > 0
        ? Number(item.tax_rate)
        : (Number(item.master_tax_rate) > 0 ? Number(item.master_tax_rate) : 0));

    return {
      id: item.id,
      title: item.title,
      name: item.title,
      itemType: item.item_type,
      sku: item.sku,
      brand: item.brand || null,
      shortDescription: item.short_description,
      description: item.description,
      price: Number(item.base_price) || 0,
      basePrice: Number(item.base_price) || 0,
      mrpPrice: item.mrp_price !== undefined && item.mrp_price !== null ? Number(item.mrp_price) : null,
      taxRate: resolvedTaxRate,
      gstPercent: resolvedTaxRate,
      hsnSacCode: item.hsn_sac_code || null,
      isTaxInclusive: Number(item.is_tax_inclusive || 0) === 1,
      categoryId: item.category_id,
      categoryName: item.category_name,
      images,
      primaryImageUrl: images[0]?.url || item.image_url || null,
      variants,
      stockQty,
      inventoryTracking: Number(item.inventory_tracking ?? item.track_inventory ?? 1) === 1,
      isSoldOutToday: Number(item.is_sold_out_today) || 0,
      allowRateDiscussion: Number(item.allow_rate_discussion) === 1,
      allowRateNegotiation: Number(item.allow_rate_discussion) === 1,
      minFloorPrice: item.min_floor_price !== undefined && item.min_floor_price !== null ? Number(item.min_floor_price) : null,
      maxAutoDiscountPct: item.max_auto_discount_pct !== undefined && item.max_auto_discount_pct !== null ? Number(item.max_auto_discount_pct) : 15
    };
  });

  return {
    success: true,
    count: items.length,
    items,
    minPrice: catalogMeta.minPrice,
    maxPrice: catalogMeta.maxPrice
  };
}

/**
 * Handle navigation stack transitions (NEXT, BACK, JUMP), form validation, and actions
 */
async function navigateSession(slug, {
  sessionToken,
  fromScreenKey,
  action = "NEXT",
  targetScreenKey,
  formValues,
  selectedItemId,
  expectedLockVersion
} = {}) {
  if (!sessionToken) {
    const err = new Error("sessionToken is required");
    err.statusCode = 400;
    throw err;
  }

  // Peek session to resolve pinned immutable experience_version_id before loading snapshot
  const preSession = db.prepare(`
    SELECT s.* FROM inapp_sessions s
    JOIN inapp_experiences e ON e.id = s.experience_id
    WHERE s.session_token = ? AND e.slug = ? AND s.delete_status = 0 AND e.delete_status = 0
  `).get(sessionToken.trim(), String(slug || "").trim());

  const { experience, screens, formFieldsByScreen } = getPublicExperience(slug, {
    versionId: preSession?.experience_version_id || null
  });

  // Load session validated against experience
  const session = preSession && preSession.experience_id === experience.id
    ? preSession
    : db.prepare(`
      SELECT * FROM inapp_sessions
      WHERE session_token = ? AND experience_id = ? AND delete_status = 0
    `).get(sessionToken.trim(), experience.id);

  if (!session) {
    const err = new Error("Session expired or invalid. Please refresh.");
    err.statusCode = 401;
    throw err;
  }

  // Optimistic concurrency lock check
  const currentLockVersion = Number(session.optimistic_lock_version || 1);
  if (expectedLockVersion !== undefined && expectedLockVersion !== null && Number(expectedLockVersion) !== currentLockVersion) {
    const err = new Error("Session state changed concurrently in another tab or channel. Refreshing latest state.");
    err.statusCode = 409;
    err.code = "CONCURRENT_SESSION_UPDATE";
    throw err;
  }

  // Check expiry
  const isExpired = db.prepare(`
    SELECT (expires_at < UTC_TIMESTAMP()) as is_expired
    FROM inapp_sessions WHERE id = ?
  `).get(session.id)?.is_expired === 1;

  if (isExpired) {
    const err = new Error("Session expired. Please restart your session.");
    err.statusCode = 401;
    throw err;
  }

  let navigationStack = JSON.parse(session.navigation_stack_json || "[]");
  let stateData = JSON.parse(session.state_data_json || "{}");
  let transcript = [];
  try {
    transcript = JSON.parse(session.transcript_json || "[]");
  } catch (_) {}

  // Handle BACK action: pop navigation stack while preserving stateData
  if (action === "BACK") {
    if (navigationStack.length > 1) {
      navigationStack.pop();
    }
    const currentScreenKey = navigationStack[navigationStack.length - 1] || experience.entryScreenKey || screens[0]?.screenKey;

    const backUpdate = db.prepare(`
      UPDATE inapp_sessions
      SET current_screen_key = ?,
          navigation_stack_json = ?,
          optimistic_lock_version = optimistic_lock_version + 1,
          last_activity_at = UTC_TIMESTAMP(),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND optimistic_lock_version = ?
    `).run(currentScreenKey, JSON.stringify(navigationStack), session.id, currentLockVersion);

    if (!backUpdate || backUpdate.changes === 0) {
      const err = new Error("Concurrent session update detected while navigating back.");
      err.statusCode = 409;
      err.code = "CONCURRENT_SESSION_UPDATE";
      throw err;
    }

    return {
      success: true,
      currentScreenKey,
      navigationStack,
      stateData,
      transcript,
      channelOwner: session.channel_owner || "SURVYA",
      optimisticLockVersion: currentLockVersion + 1
    };
  }

  // Find fromScreen
  const activeFromKey = fromScreenKey || session.current_screen_key;
  const fromScreen = screens.find(s => s.screenKey === activeFromKey);
  const safeFormValues = sanitizePayloadValue(formValues && typeof formValues === "object" ? formValues : {});
  const isCheckoutDirectComplete = action === "COMPLETE" && Boolean(safeFormValues.checkout_complete);

  // Validate dynamic form if fromScreen is DYNAMIC_FORM or FORM (skip during direct Mobile App Shell checkout completion)
  if (!isCheckoutDirectComplete && fromScreen && (fromScreen.screenType === "DYNAMIC_FORM" || fromScreen.screenType === "FORM")) {
    const fields = formFieldsByScreen[fromScreen.id] || [];
    if (fields.length > 0) {
      const validation = inappValidator.validateFormSubmission(fields, safeFormValues);

      if (!validation.valid) {
        const err = new Error("Form validation failed");
        err.statusCode = 422;
        err.fieldErrors = validation.errors;
        throw err;
      }
    }
  } else if (!isCheckoutDirectComplete && fromScreen?.component?.componentType && Object.keys(safeFormValues).length > 0) {
    const compValidation = validateComponentTurnInput(
      fromScreen.component.componentType,
      safeFormValues,
      fromScreen.config || {}
    );
    if (!compValidation.valid) {
      const err = new Error("Step input validation failed");
      err.statusCode = 422;
      err.fieldErrors = compValidation.fieldErrors;
      throw err;
    }
  }

  // Merge form values into stateData
  if (Object.keys(safeFormValues).length > 0) {
    stateData = { ...stateData, ...safeFormValues };
  }

  // Merge selected item into stateData
  if (selectedItemId) {
    stateData.selectedItemId = selectedItemId;
    try {
      const catalogRes = getCatalogItems(slug, {});
      const matched = catalogRes.items?.find(i => String(i.id) === String(selectedItemId));
      if (matched) {
        stateData.selectedItem = matched;
        stateData.selectedItemTitle = matched.title;
        stateData.selectedItemPrice = matched.price;
      }
    } catch (_) {}
  }

  // Determine next screen
  let nextScreenKey = targetScreenKey || null;

  if (action === "JUMP" && targetScreenKey) {
    nextScreenKey = targetScreenKey;
  } else if (fromScreen) {
    const navRules = fromScreen.navigationRules || {};

    // 1. Evaluate conditional jump rules if defined
    let conditionMatched = false;
    const rulesList = Array.isArray(navRules.rules) ? navRules.rules : [];

    for (const rule of rulesList) {
      const conditionRules = rule.conditionGroup?.rules || rule.rules || [];
      const matchMode = rule.conditionGroup?.matchMode || rule.matchMode || "ALL";

      if (conditionRules.length > 0) {
        const passes = expressionEvaluator.evaluateRules(conditionRules, matchMode, stateData);
        if (passes && rule.targetScreenKey) {
          nextScreenKey = rule.targetScreenKey;
          conditionMatched = true;
          break;
        }
      }
    }

    // 2. Default next screen if condition did not match
    if (!conditionMatched && !nextScreenKey) {
      if (navRules.defaultNext) {
        nextScreenKey = navRules.defaultNext;
      } else if (navRules.nextScreenKey) {
        nextScreenKey = navRules.nextScreenKey;
      } else {
        // Fallback: look up next screen in sortOrder
        const currentIdx = screens.findIndex(s => s.screenKey === fromScreen.screenKey);
        if (currentIdx >= 0 && currentIdx < screens.length - 1) {
          nextScreenKey = screens[currentIdx + 1].screenKey;
        } else {
          nextScreenKey = fromScreen.screenKey;
        }
      }
    }
  }

  if (!nextScreenKey) {
    nextScreenKey = fromScreen?.screenKey || experience.entryScreenKey || "welcome";
  }

  // Push nextScreenKey to navigationStack if different from top
  if (navigationStack[navigationStack.length - 1] !== nextScreenKey) {
    navigationStack.push(nextScreenKey);
  }

  // Execute configured backend actions (e.g. CRM_UPSERT)
  const allScreenFields = Object.values(formFieldsByScreen || {}).flat();
  const resolvedIdentity = resolveIdentityFromState(stateData, session, allScreenFields);
  let contactPhone = resolvedIdentity.phone ? cleanPhoneNumber(resolvedIdentity.phone) : session.visitor_phone;
  let contactName = resolvedIdentity.name || session.visitor_name;
  let contactEmail = resolvedIdentity.email || session.visitor_email;

  if (contactPhone && !stateData.phone) stateData.phone = contactPhone;
  if (contactName && !stateData.name) stateData.name = contactName;
  if (contactEmail && !stateData.email) stateData.email = contactEmail;

  // Upsert Contact as soon as phone identity is captured on any live step
  if (!session.demo_mode && contactPhone) {
    try {
      upsertContact(experience.tenantId || experience.tenant_id || 1, contactPhone, contactName || "In-App Visitor", contactEmail || null, "IN_APP");
    } catch (_) {}
  }

  let crmRecordId = session.crm_record_id || null;

  // If CRM pipeline is linked (or resolve tenant's default active pipeline for standalone experiences) and we have a contact phone, upsert CRM record
  const tenantIdForCrm = experience.tenantId || experience.tenant_id || 1;
  let targetPipelineId = experience.crmPipelineId || null;
  if (!targetPipelineId && contactPhone && !session.demo_mode) {
    try {
      crmPipelineService.ensureDefaultPipelines(tenantIdForCrm);
      const preferredIndustry =
        String(experience.domainType || "").toUpperCase() === "HOSPITALITY"
          ? "BOOKING"
          : (String(experience.domainType || "").toUpperCase() === "B2B_SALES" ? "B2B_SALES" : "LEAD_GEN");
      const matchedPipe =
        db.prepare("SELECT id FROM crm_pipelines WHERE tenant_id = ? AND industry_type = ? AND delete_status = 0 ORDER BY id ASC LIMIT 1").get(tenantIdForCrm, preferredIndustry) ||
        db.prepare("SELECT id FROM crm_pipelines WHERE tenant_id = ? AND delete_status = 0 ORDER BY id ASC LIMIT 1").get(tenantIdForCrm);
      if (matchedPipe?.id) targetPipelineId = matchedPipe.id;
    } catch (_) {}
  }

  if (targetPipelineId && contactPhone && !session.demo_mode) {
    try {
      const crmRecord = crmPipelineService.upsertRecord(tenantIdForCrm, {
        tenantId: tenantIdForCrm,
        pipelineId: targetPipelineId,
        contactPhone,
        contactName: contactName || "In-App Visitor",
        contactEmail: contactEmail || null,
        stageKey: "NEW_LEAD",
        dealValue: Number(stateData.grandTotal || stateData.negotiatedPrice || stateData.approvedFinalPrice || stateData.budget || stateData.quote_total || stateData.total_price || stateData.deal_value || stateData.selectedItemPrice || 0),
        tags: ["INAPP_EXPERIENCE", experience.slug, experience.domainType],
        customAttributes: {
          experience_slug: experience.slug,
          experience_name: experience.name,
          source_screen: activeFromKey,
          target_screen: nextScreenKey,
          ...stateData
        },
        sourceSessionId: session.id
      });

      if (crmRecord?.id) {
        crmRecordId = crmRecord.id;
        stateData.crmRecordId = crmRecord.id;
        stateData.crm_record_id = crmRecord.id;
      }
    } catch (crmErr) {
      console.warn("[inappRuntimeService] CRM record upsert warning:", crmErr.message);
    }
  }

  // Append conversational turn into transcript (strictly scoped to current screen's fields when declared)
  const nextScreen = screens.find(s => s.screenKey === nextScreenKey) || null;
  const fromScreenFields = fromScreen ? (formFieldsByScreen[fromScreen.id] || []) : [];
  const allowedFieldKeys = fromScreenFields.length > 0
    ? new Set(fromScreenFields.map(f => f.fieldKey).filter(Boolean))
    : null;
  const scopedUserData = allowedFieldKeys
    ? Object.fromEntries(Object.entries(safeFormValues).filter(([k]) => allowedFieldKeys.has(k)))
    : safeFormValues;
  const orderedKeys = fromScreenFields.map(f => f.fieldKey).filter(Boolean);
  const effectiveEntries = allowedFieldKeys
    ? orderedKeys
        .filter((k) => scopedUserData[k] !== null && scopedUserData[k] !== undefined && String(scopedUserData[k]).trim() !== "" && typeof scopedUserData[k] !== "object")
        .map((k) => [k, scopedUserData[k]])
    : Object.entries(scopedUserData).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "" && typeof v !== "object");
  const submittedSummary = effectiveEntries.length > 0
    ? effectiveEntries
        .map(([k, v]) => (typeof v === "boolean" ? (k === "summary_confirmed" ? "Confirmed summary" : k) : String(v)))
        .slice(0, 6)
        .join(", ")
    : "";
  const userSummary = submittedSummary || (allowedFieldKeys ? "Submitted details" : (stateData.selectedItemTitle || action));
  transcript = appendConversationTurn(transcript, {
    userSummary,
    userData: scopedUserData,
    fromScreenKey: activeFromKey,
    nextScreen,
    nextFields: nextScreen ? (formFieldsByScreen[nextScreen.id] || []) : [],
    channelOwner: session.channel_owner || "SURVYA"
  });

  // If linked to a flow session and reaching terminal or checkout confirmation screen
  const nextCompType = String(nextScreen?.config?.componentType || nextScreen?.config?.component_type || nextScreen?.component?.componentType || "").toLowerCase();
  const nextScrType = String(nextScreen?.screenType || "").toUpperCase();
  const isCompletionScreen =
    nextScreenKey === "confirmation" ||
    nextScreenKey === "thank_you" ||
    nextScreenKey === "success_receipt" ||
    nextScrType === "CONFIRMATION" ||
    nextScrType === "THANK_YOU" ||
    nextScrType === "END" ||
    nextScrType === "TERMINAL" ||
    nextCompType === "success_receipt" ||
    Boolean(nextScreen?.config?.isTerminal) ||
    action === "COMPLETE" ||
    action === "PROCEED" ||
    action === "SUBMIT_ORDER" ||
    Boolean(safeFormValues && (safeFormValues.checkout_complete || safeFormValues.confirmed));
  const nextChannelOwner = isCompletionScreen ? "WHATSAPP" : (session.channel_owner || "SURVYA");
  const nextGoalStatus = isCompletionScreen ? "COMPLETED" : (session.goal_status || "PENDING");

  // Atomically reserve unified inventory before completing booking/order goals (supports multi-room & single-item)
  if (isCompletionScreen && !session.demo_mode && !stateData.unified_inventory_reserved) {
    const mergedForReserve = { ...stateData, ...safeFormValues };
    const multiItems = Array.isArray(mergedForReserve.selectedItems) && mergedForReserve.selectedItems.length > 0
      ? mergedForReserve.selectedItems
      : null;
    const reserveTargetId = Number(mergedForReserve.selectedItemId || mergedForReserve.catalog_item_id || selectedItemId || 0);
    if (multiItems || reserveTargetId > 0) {
      // unifiedCatalogService imported at module top
      const rawExpRow = db.prepare("SELECT * FROM inapp_experiences WHERE id = ?").get(experience.id);
      const expTenantId = Number(rawExpRow?.tenant_id || experience.tenantId || experience.tenant_id || session.tenant_id || 1);
      const linkedProp = resolveLinkedPropertyForExperience(expTenantId, rawExpRow?.business_entity_id || experience.businessEntityId);
      const checkInVal = mergedForReserve.check_in_date || mergedForReserve.check_in || mergedForReserve.date_range?.start || mergedForReserve.date_range?.checkIn || null;
      const checkOutVal = mergedForReserve.check_out_date || mergedForReserve.check_out || mergedForReserve.date_range?.end || mergedForReserve.date_range?.checkOut || null;
      const isHosp = String(rawExpRow?.domain_type || experience.domainType || "").toUpperCase() === "HOSPITALITY";

      const reserveResult = await unifiedCatalogService.reserveUnifiedInventory(expTenantId, {
        slug: experience.slug,
        domainType: rawExpRow?.domain_type || experience.domainType || null,
        entityId: rawExpRow?.business_entity_id || experience.businessEntityId || null,
        propertyId: linkedProp?.id || mergedForReserve.propertyId || null,
        roomTypeId: isHosp ? (mergedForReserve.selectedItem?.room_type_id || reserveTargetId || multiItems?.[0]?.roomTypeId) : null,
        itemId: reserveTargetId || multiItems?.[0]?.id || multiItems?.[0]?.offeringId || null,
        items: multiItems || undefined,
        checkIn: checkInVal,
        checkOut: checkOutVal,
        nights: mergedForReserve.nights || 1,
        quantity: Math.max(1, Number(mergedForReserve.quantity || mergedForReserve.rooms || 1)),
        userId: "inapp_studio"
      });
      stateData.unified_inventory_reserved = true;
      stateData.reservation_details = reserveResult;
    }
  }

  // Persist updated session with optimistic CAS lock
  const navUpdate = db.prepare(`
    UPDATE inapp_sessions
    SET current_screen_key = ?,
        navigation_stack_json = ?,
        state_data_json = ?,
        transcript_json = ?,
        visitor_phone = COALESCE(?, visitor_phone),
        visitor_name = COALESCE(?, visitor_name),
        visitor_email = COALESCE(?, visitor_email),
        crm_record_id = COALESCE(?, crm_record_id),
        channel_owner = ?,
        goal_status = ?,
        optimistic_lock_version = optimistic_lock_version + 1,
        last_activity_at = UTC_TIMESTAMP(),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND optimistic_lock_version = ?
  `).run(
    nextScreenKey,
    JSON.stringify(navigationStack),
    JSON.stringify(stateData),
    JSON.stringify(transcript),
    contactPhone || null,
    contactName || null,
    contactEmail || null,
    crmRecordId || null,
    nextChannelOwner,
    nextGoalStatus,
    session.id,
    currentLockVersion
  );

  if (!navUpdate || navUpdate.changes === 0) {
    const err = new Error("Concurrent session update detected. Please retry.");
    err.statusCode = 409;
    err.code = "CONCURRENT_SESSION_UPDATE";
    throw err;
  }

  // Sync this step's customer Q&A into Conversations -> In-App
  if (!session.demo_mode) {
    const stepLabel = fromScreen?.title || activeFromKey || "Step";
    syncInappTurnToInbox({
      tenantId: experience.tenantId || experience.tenant_id || session.tenant_id || 1,
      experience,
      sessionId: session.id,
      contactPhone: contactPhone || session.visitor_phone,
      contactName: contactName || session.visitor_name,
      messageBody: `${stepLabel}: ${userSummary}`,
      messageType: "text",
      waMessageId: `inapp_nav_${session.id}_${currentLockVersion}`,
      demoMode: false
    });
  }

  // Evaluate & persist Business Goal Outcome + Email Notification idempotently on completion
  let goalOutcome = null;
  if (isCompletionScreen) {
    try {
      // businessGoalService imported at module top
      const rawExpRow = db.prepare("SELECT * FROM inapp_experiences WHERE id = ?").get(experience.id);
      if (rawExpRow) {
        goalOutcome = businessGoalService.recordGoalCompletion({
          tenantId: rawExpRow.tenant_id || 1,
          experience: rawExpRow,
          session: { ...session, visitor_phone: contactPhone || session.visitor_phone, visitor_name: contactName || session.visitor_name, visitor_email: contactEmail || session.visitor_email },
          stateData: { ...stateData, ...safeFormValues, _formFields: allScreenFields }
        });
        if (goalOutcome?.referenceCode && !stateData.referenceCode) {
          stateData.referenceCode = goalOutcome.referenceCode;
          db.prepare("UPDATE inapp_sessions SET state_data_json = ? WHERE id = ?")
            .run(JSON.stringify(stateData), session.id);
        }
      }
    } catch (goalErr) {
      console.warn("[inappRuntimeService] Business goal trigger warning:", goalErr.message);
    }
  }

  let syncResult = null;
  if (isCompletionScreen && (session.flow_session_id || stateData.flow_session_id)) {
    try {
      syncResult = syncInappCompletionToFlowSession(session.session_token, {
        ...stateData,
        ...safeFormValues,
        referenceCode: goalOutcome?.referenceCode || stateData.referenceCode || null,
        targetScreenKey: nextScreenKey
      });
      if (syncResult?.confirmationText) {
        stateData.whatsapp_confirmation_preview = syncResult.confirmationText;
        db.prepare("UPDATE inapp_sessions SET state_data_json = ? WHERE id = ?")
          .run(JSON.stringify(stateData), session.id);
      }
    } catch (syncErr) {
      console.warn("[inappRuntimeService] Auto-sync to flow session warning:", syncErr.message);
    }
  }

  return {
    success: true,
    currentScreenKey: nextScreenKey,
    navigationStack,
    stateData,
    transcript,
    channelOwner: nextChannelOwner,
    goalStatus: nextGoalStatus,
    goalOutcome,
    syncResult,
    optimisticLockVersion: currentLockVersion + 1
  };
}

/**
 * Creates a linked In-App session from a WhatsApp flow session (Step 1 Bidirectional Bridge)
 * Pre-populates customer identity and carried session variables so the customer never re-enters info.
 */
function createLinkedSession({
  tenantId = 1,
  experienceId = null,
  slug = null,
  flowSessionId = null,
  customerPhone = null,
  customerName = null,
  carrySessionVars = [],
  initialData = {},
  entryScreenKey = null
} = {}) {
  const numericTenantId = Number(tenantId) || 1;

  // 1. Resolve experience
  let exp = null;
  if (slug) {
    exp = db.prepare(`
      SELECT * FROM inapp_experiences
      WHERE tenant_id = ? AND slug = ? AND delete_status = 0
    `).get(numericTenantId, String(slug).trim());
  } else if (experienceId) {
    exp = db.prepare(`
      SELECT * FROM inapp_experiences
      WHERE tenant_id = ? AND id = ? AND delete_status = 0
    `).get(numericTenantId, experienceId);
  }

  if (!exp) {
    exp = db.prepare(`
      SELECT * FROM inapp_experiences
      WHERE tenant_id = ? AND delete_status = 0
      ORDER BY (status = 'PUBLISHED') DESC, updated_at DESC, id ASC
      LIMIT 1
    `).get(numericTenantId);
  }

  if (!exp) {
    // If no experience exists for this tenant, create a default published experience
    const newSlug = `experience-${numericTenantId}-${crypto.randomBytes(3).toString("hex")}`;
    const insertExp = db.prepare(`
      INSERT INTO inapp_experiences (
        tenant_id, name, slug, domain_type, status, entry_screen_key,
        active_status, delete_status, created_at, updated_at
      ) VALUES (
        ?, 'Interactive Catalog & Order Experience', ?, 'RETAIL', 'PUBLISHED', 'welcome',
        1, 0, UTC_TIMESTAMP(), UTC_TIMESTAMP()
      )
    `).run(numericTenantId, newSlug);

    exp = db.prepare(`SELECT * FROM inapp_experiences WHERE id = ?`).get(insertExp.lastInsertRowid);
  }

  // 2. Prepare stateData carrying variables from flow session
  const stateData = {
    ...initialData,
    flow_session_id: flowSessionId,
    conversation_id: initialData.conversationId || initialData.conversation_id || null,
    source_channel: "WHATSAPP",
    wa_id: customerPhone || null,
    visitor_phone: customerPhone,
    visitor_name: customerName,
    phone: customerPhone,
    whatsapp_phone: customerPhone,
    name: customerName,
    full_name: customerName,
    guest_name: customerName
  };

  if (Array.isArray(carrySessionVars)) {
    for (const key of carrySessionVars) {
      if (initialData[key] !== undefined) {
        stateData[key] = initialData[key];
      }
    }
  }

  // 3. Generate session row + opaque short-lived continuation token
  const sessionToken = `isess_${crypto.randomBytes(16).toString("hex")}`;
  const targetEntryScreen = entryScreenKey || exp.entry_screen_key || "welcome";
  const navigationStack = [targetEntryScreen];
  const initialTranscript = buildTranscriptFromScreen(exp.id, targetEntryScreen);

  const res = db.prepare(`
    INSERT INTO inapp_sessions (
      tenant_id, experience_id, flow_session_id, session_token,
      visitor_phone, visitor_name, visitor_email, current_screen_key,
      navigation_stack_json, state_data_json, transcript_json,
      channel_owner, optimistic_lock_version, status,
      last_activity_at, expires_at, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?,
      'SURVYA', 1, 'ACTIVE',
      UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL 24 HOUR),
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
  `).run(
    numericTenantId,
    exp.id,
    flowSessionId || null,
    sessionToken,
    customerPhone || null,
    customerName || null,
    initialData.email || null,
    targetEntryScreen,
    JSON.stringify(navigationStack),
    JSON.stringify(stateData),
    JSON.stringify(initialTranscript)
  );

  const ctResult = continuationTokenService.issueContinuationToken({
    tenantId: numericTenantId,
    experienceId: exp.id,
    flowSessionId: flowSessionId || null,
    inappSessionId: res.lastInsertRowid,
    contactPhone: customerPhone || null,
    channelSource: "WHATSAPP",
    ttlMinutes: 30,
    isSingleUse: false
  });

  const baseUrl = String(process.env.PUBLIC_APP_URL || "https://app.survya.com").trim().replace(/\/+$/, "");
  const inappUrl = `${baseUrl}/x/${exp.slug}?token=${ctResult.continuationToken}`;
  const linkedProp = resolveLinkedPropertyForExperience(numericTenantId, exp.business_entity_id);
  let expTheme = {};
  try { expTheme = JSON.parse(exp.theme_json || "{}"); } catch (_) {}
  const coverImageUrl = expTheme.coverImageUrl || linkedProp?.cover_image_url || linkedProp?.primary_image_url || "";

  return {
    success: true,
    sessionId: res.lastInsertRowid,
    sessionToken,
    continuationToken: ctResult.continuationToken,
    continuationTokenPrefix: ctResult.tokenPrefix,
    inappUrl,
    experience: exp,
    experienceName: exp.name,
    coverImageUrl,
    linkedProperty: linkedProp,
    entryScreenKey: targetEntryScreen,
    stateData,
    transcript: initialTranscript
  };
}

/**
 * Syncs in-app completion back to the linked WhatsApp flow session
 */
function syncInappCompletionToFlowSession(sessionToken, payload = {}) {
  if (!sessionToken) {
    return { success: false, reason: "sessionToken is required" };
  }

  const inappSession = db.prepare(`
    SELECT * FROM inapp_sessions
    WHERE session_token = ? AND delete_status = 0
  `).get(sessionToken.trim());

  if (!inappSession) {
    return { success: false, reason: "In-app session not found" };
  }

  const flowSessionId = inappSession.flow_session_id || JSON.parse(inappSession.state_data_json || "{}").flow_session_id;
  if (!flowSessionId) {
    return { success: false, reason: "No linked flow session found" };
  }

  const flowSession = db.prepare(`
    SELECT * FROM conversation_flow_sessions
    WHERE id = ?
  `).get(flowSessionId);

  if (!flowSession) {
    return { success: false, reason: `Flow session #${flowSessionId} not found` };
  }

  let existingCollected = {};
  try {
    existingCollected = JSON.parse(flowSession.collected_data_json || "{}");
  } catch (_) {}

  // Merge payload and in-app state into flow session collected data
  const inappState = JSON.parse(inappSession.state_data_json || "{}");
  const mergedCollected = {
    ...existingCollected,
    ...inappState,
    ...payload,
    inapp_completed: true,
    inapp_session_token: sessionToken,
    catalog_item_id: payload.catalogItemId || payload.selectedItemId || inappState.selectedItemId || existingCollected.catalog_item_id || null,
    selected_item_id: payload.selectedItemId || payload.catalogItemId || inappState.selectedItemId || existingCollected.selected_item_id || null,
    selected_addons: payload.addons || inappState.selectedAddons || existingCollected.selected_addons || [],
    transaction_id: payload.transactionId || payload.transaction_id || existingCollected.transaction_id || null,
    transaction_ref: payload.referenceCode || payload.reference_code || payload.transaction_ref || payload.transactionRef || existingCollected.transaction_ref || null,
    negotiation_id: payload.negotiationId || payload.negotiation_id || inappState.negotiationId || null
  };

  // Find linked flow's next node & confirmation message template
  let advancedNodeId = flowSession.current_node_id;
  const flow = db.prepare(`SELECT * FROM conversation_flows WHERE id = ?`).get(flowSession.flow_id);
  let transitions = [];
  let flowNodes = [];
  const versionId = flowSession.flow_version_id || flow?.published_version_id || flow?.current_draft_version_id;
  if (versionId) {
    const ver = db.prepare(`SELECT * FROM conversation_flow_versions WHERE id = ?`).get(versionId);
    if (ver?.transitions_json) {
      try {
        transitions = typeof ver.transitions_json === "string" ? JSON.parse(ver.transitions_json) : (ver.transitions_json || []);
      } catch (_) {}
    }
    if (ver?.nodes_json) {
      try {
        flowNodes = typeof ver.nodes_json === "string" ? JSON.parse(ver.nodes_json) : (ver.nodes_json || []);
      } catch (_) {}
    }
  }
  if (transitions.length === 0 && flow?.definition_json) {
    try {
      const def = typeof flow.definition_json === "string" ? JSON.parse(flow.definition_json) : (flow.definition_json || {});
      transitions = def.transitions || [];
      if (flowNodes.length === 0) flowNodes = def.nodes || [];
    } catch (_) {}
  }

  if (transitions.length > 0) {
    const compTrans = transitions.find(t =>
      (t.sourceNodeId === flowSession.current_node_id || t.source === flowSession.current_node_id) &&
      (t.sourceHandle === "completed" || t.handle === "completed")
    ) || transitions.find(t =>
      (t.sourceNodeId === flowSession.current_node_id || t.source === flowSession.current_node_id)
    );
    if (compTrans?.targetNodeId || compTrans?.target) {
      advancedNodeId = compTrans.targetNodeId || compTrans.target;
    }
  }

  let confirmationText = null;
  let shouldMarkCompleted = false;
  if (advancedNodeId && advancedNodeId !== flowSession.current_node_id && flowNodes.length > 0) {
    const confirmNode = flowNodes.find((n) => String(n.id) === String(advancedNodeId));
    const confirmCfg = { ...(confirmNode?.data || {}), ...(confirmNode?.config || {}) };
    const rawTemplate = confirmCfg.text || confirmCfg.message || confirmCfg.farewellMessage || "";
    if (rawTemplate) {
      confirmationText = expressionEvaluator.interpolateTemplate(rawTemplate, mergedCollected);
    }
    const nextFromConfirm = transitions.filter((t) => (t.sourceNodeId || t.source) === advancedNodeId);
    if (nextFromConfirm.length === 0 || ["END", "SEND_MESSAGE"].includes(confirmNode?.type)) {
      shouldMarkCompleted = true;
    }
  }

  db.prepare(`
    UPDATE conversation_flow_sessions
    SET current_node_id = ?,
        session_status = CASE WHEN ? = 1 THEN 'COMPLETED' ELSE session_status END,
        collected_data_json = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    advancedNodeId,
    shouldMarkCompleted ? 1 : 0,
    JSON.stringify(mergedCollected),
    flowSession.id
  );

  return {
    success: true,
    synced: true,
    flowSessionId: flowSession.id,
    previousNodeId: flowSession.current_node_id,
    currentNodeId: advancedNodeId,
    nextNodeId: advancedNodeId,
    flowAdvanced: advancedNodeId !== flowSession.current_node_id,
    confirmationText,
    collectedData: mergedCollected
  };
}

/**
 * Dispatches (or records in test/simulation mode) a confirmation message back to
 * the customer's WhatsApp thread once a Survya experience completes.
 */
async function dispatchWhatsappConfirmation(sessionToken, navResult = {}, opts = {}) {
  if (!sessionToken) {
    return { success: false, skipped: true, reason: "sessionToken is required" };
  }

  const session = db.prepare(`
    SELECT s.*, e.name as experience_name, e.slug as experience_slug, e.tenant_id as exp_tenant_id
    FROM inapp_sessions s
    JOIN inapp_experiences e ON e.id = s.experience_id
    WHERE s.session_token = ? AND s.delete_status = 0
  `).get(String(sessionToken).trim());

  if (!session) {
    return { success: false, skipped: true, reason: "session_not_found" };
  }

  let stateData = {};
  try {
    stateData = JSON.parse(session.state_data_json || "{}");
  } catch (_) {}

  if (stateData.whatsapp_confirmation_sent) {
    return {
      success: true,
      alreadySent: true,
      messageId: stateData.whatsapp_confirmation_message_id || null,
      body: stateData.whatsapp_confirmation_text || null
    };
  }

  const rawPhone = session.visitor_phone || stateData.phone || stateData.visitor_phone || "";
  const cleanPhone = String(rawPhone).replace(/\D/g, "");
  if (cleanPhone.length < 7) {
    return { success: false, skipped: true, reason: "no_customer_phone" };
  }

  const tenantId = Number(session.exp_tenant_id || session.tenant_id || 1);
  const refCode = navResult?.goalOutcome?.referenceCode || stateData.referenceCode || stateData.transaction_ref || "CONFIRMED";
  const selectedItemTitle = stateData.selectedItemTitle || stateData.selected_option || "";
  const customerName = session.visitor_name || stateData.name || stateData.guest_name || "Customer";

  const basePublicUrl = String(process.env.PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  const receiptUrl = (refCode && refCode !== "CONFIRMED")
    ? `${basePublicUrl}/api/v1/public/receipt/${encodeURIComponent(refCode)}`
    : "";

  let bodyText = navResult?.syncResult?.confirmationText || stateData.whatsapp_confirmation_preview || "";
  if (!bodyText) {
    const itemLine = selectedItemTitle ? `\nSelection: *${selectedItemTitle}*` : "";
    const receiptLine = receiptUrl ? `\n\n🧾 View Receipt: ${receiptUrl}` : "";
    bodyText = `✅ *${session.experience_name || "Request"} Confirmed!*\n\nHi ${customerName}, your submission is complete.\nReference: *${refCode}*${itemLine}${receiptLine}\n\nThank you — our team will assist you right here on WhatsApp.`;
  } else if (receiptUrl && !bodyText.includes(refCode)) {
    bodyText = `${bodyText}\n\nReference: *${refCode}*\n🧾 View Receipt: ${receiptUrl}`;
  } else if (receiptUrl && !bodyText.includes("/public/receipt/")) {
    bodyText = `${bodyText}\n\n🧾 View Receipt: ${receiptUrl}`;
  }

  let phoneNumberId = null;
  if (session.flow_session_id) {
    try {
      const flowPhoneRow = db.prepare(`
        SELECT cf.phone_number_id
        FROM conversation_flow_sessions cfs
        JOIN conversation_flows cf ON cf.id = cfs.flow_id
        WHERE cfs.id = ?
      `).get(session.flow_session_id);
      if (flowPhoneRow?.phone_number_id) {
        phoneNumberId = flowPhoneRow.phone_number_id;
      }
    } catch (_) {}
  }

  if (!phoneNumberId) {
    try {
      const activeLine = db.prepare(`
        SELECT phone_number_id
        FROM waba_phone_numbers
        WHERE tenant_id = ? AND status IN ('ACTIVE', 'VERIFIED', 'CONNECTED', 'REGISTERED')
          AND COALESCE(is_active, 1) = 1 AND COALESCE(delete_status, 0) = 0
        ORDER BY is_default DESC, id ASC
        LIMIT 1
      `).get(tenantId);
      if (activeLine?.phone_number_id) {
        phoneNumberId = activeLine.phone_number_id;
      }
    } catch (_) {}
  }

  const isSimulated = Boolean(
    opts.isSimulation ||
    process.env.NODE_ENV === "test" ||
    String(sessionToken).startsWith("sim_") ||
    String(session.experience_slug || "").startsWith("demo_") ||
    /^(91999990|91000000|15550000)/.test(cleanPhone)
  );

  let sentLive = false;
  let sentMessageId = `survya_wa_conf_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  let sendError = null;

  if (!isSimulated) {
    try {
      // metaWhatsAppService imported at module top
      const creds = metaWhatsAppService.resolveCredentials({ tenantId, phoneNumberId }, tenantId);
      const sendRes = await metaWhatsAppService.sendTextMessage({
        to: cleanPhone,
        body: bodyText,
        customCredentials: { ...creds, tenantId }
      });
      if (sendRes?.messageId) {
        sentMessageId = sendRes.messageId;
      }
      sentLive = true;
    } catch (err) {
      sendError = err.message;
      console.warn(`[inappRuntimeService] WhatsApp confirmation send note (tenant ${tenantId}):`, err.message);
    }
  }

  try {
    const nowIso = new Date().toISOString().replace("T", " ").substring(0, 19);
    db.prepare(`
      INSERT INTO customer_replies (
        wa_message_id, tenant_id, from_phone, customer_name, message_type,
        message_body, reply_text, reply_sent_at, reply_status,
        link_id, source, is_read, user_id, received_at
      ) VALUES (?, ?, ?, ?, 'outbound', ?, ?, ?, 'AUTO_REPLIED', ?, 'SURVYA_INAPP_CONFIRMATION', 1, 'bot', ?)
    `).run(
      sentMessageId,
      tenantId,
      cleanPhone,
      customerName,
      bodyText,
      bodyText,
      nowIso,
      String(session.id),
      nowIso
    );
  } catch (logErr) {
    console.warn("[inappRuntimeService] Could not record confirmation row in customer_replies:", logErr.message);
  }

  try {
    // broadcastEngine imported at module top
    broadcastEngine.emit("webhook:reply", {
      wa_message_id: sentMessageId,
      tenant_id: tenantId,
      from_phone: cleanPhone,
      customer_name: customerName,
      message_type: "outbound",
      message_body: bodyText,
      reply_text: bodyText,
      source: "SURVYA_INAPP_CONFIRMATION"
    });
  } catch (_) {}

  stateData.whatsapp_confirmation_sent = true;
  stateData.whatsapp_confirmation_mode = sentLive ? "LIVE_WHATSAPP" : (isSimulated ? "SIMULATED" : "LOGGED_ONLY");
  stateData.whatsapp_confirmation_message_id = sentMessageId;
  stateData.whatsapp_confirmation_text = bodyText;
  if (sendError) stateData.whatsapp_confirmation_error = sendError;

  db.prepare(`
    UPDATE inapp_sessions
    SET state_data_json = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(JSON.stringify(stateData), session.id);

  return {
    success: true,
    sent: sentLive,
    simulated: isSimulated,
    messageId: sentMessageId,
    phone: cleanPhone,
    body: bodyText,
    error: sendError
  };
}

function redeemContinuation(slug, continuationToken) {
  return continuationTokenService.redeemContinuationToken(slug, continuationToken);
}

/**
 * Coordinates channel handoff between SURVYA interactive chat, WHATSAPP, and HUMAN assistance.
 */
function switchChannelOwner(slug, { sessionToken, targetChannel = "WHATSAPP", note = "" } = {}) {
  const { experience } = getPublicExperience(slug);
  if (!sessionToken) {
    const err = new Error("sessionToken is required");
    err.statusCode = 400;
    throw err;
  }

  const normalizedChannel = String(targetChannel || "WHATSAPP").toUpperCase();
  if (!["WHATSAPP", "SURVYA", "HUMAN"].includes(normalizedChannel)) {
    const err = new Error("Invalid targetChannel. Allowed: WHATSAPP, SURVYA, HUMAN");
    err.statusCode = 400;
    throw err;
  }

  const session = db.prepare(`
    SELECT * FROM inapp_sessions
    WHERE session_token = ? AND experience_id = ? AND delete_status = 0
  `).get(sessionToken.trim(), experience.id);

  if (!session) {
    const err = new Error("Session expired or invalid");
    err.statusCode = 401;
    throw err;
  }

  const stateData = JSON.parse(session.state_data_json || "{}");
  stateData.last_channel_switch = {
    from: session.channel_owner || "SURVYA",
    to: normalizedChannel,
    note: sanitizeText(note),
    at: new Date().toISOString()
  };

  db.prepare(`
    UPDATE inapp_sessions
    SET channel_owner = ?,
        state_data_json = ?,
        optimistic_lock_version = optimistic_lock_version + 1,
        last_activity_at = UTC_TIMESTAMP(),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(normalizedChannel, JSON.stringify(stateData), session.id);

  // Sync ownership back to WhatsApp flow session if linked
  if (session.flow_session_id) {
    try {
      const flowSess = db.prepare("SELECT id, collected_data_json FROM conversation_flow_sessions WHERE id = ?").get(session.flow_session_id);
      if (flowSess) {
        const collected = JSON.parse(flowSess.collected_data_json || "{}");
        collected.active_channel = normalizedChannel;
        collected.waiting_for_inapp = normalizedChannel === "SURVYA";
        db.prepare(`
          UPDATE conversation_flow_sessions
          SET collected_data_json = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(JSON.stringify(collected), flowSess.id);
      }
    } catch (_) {}
  }

  let whatsappReturnUrl = null;
  try {
    const bizLine = db.prepare(`
      SELECT phone_number
      FROM waba_phone_numbers
      WHERE tenant_id = ? AND status IN ('ACTIVE', 'VERIFIED', 'CONNECTED', 'REGISTERED')
        AND COALESCE(is_active, 1) = 1 AND COALESCE(delete_status, 0) = 0
      ORDER BY is_default DESC, id ASC
      LIMIT 1
    `).get(experience.tenantId || experience.tenant_id || 1);
    const digits = String(bizLine?.phone_number || "").replace(/\D/g, "");
    if (digits.length >= 10) {
      whatsappReturnUrl = `https://wa.me/${digits}`;
    }
  } catch (_) {}

  return {
    success: true,
    channelOwner: normalizedChannel,
    whatsappReturnUrl,
    optimisticLockVersion: Number(session.optimistic_lock_version || 1) + 1,
    stateData
  };
}

/**
 * Live Visual Calendar Availability (supports Hospitality PER_NIGHT & Universal PER_SEAT / PER_SLOT)
 */
function getPublicAvailability(slug, query = {}) {
  const { experience, linkedProperty } = getPublicExperience(slug);
  const tenantId = Number(experience.tenantId || experience.tenant_id || 1);
  const qty = Math.max(1, Number(query.quantity || query.rooms || 1));

  const today = new Date();
  const defaultStart = today.toISOString().slice(0, 10);
  const defaultEndDate = new Date(today.getTime() + 45 * 86400000).toISOString().slice(0, 10);
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(query.startDate || "")) ? String(query.startDate) : defaultStart;
  const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(query.endDate || "")) ? String(query.endDate) : defaultEndDate;

  // hospitalityAvailabilityService imported at module top
  const datesList = hospitalityAvailabilityService.getDatesInRange(startDate, endDate, true);
  const domainUpper = String(experience.domainType || "").toUpperCase();

  if (domainUpper === "HOSPITALITY" && linkedProperty?.id) {
    const gridData = hospitalityAvailabilityService.getInventoryGrid(linkedProperty.id, startDate, endDate, tenantId);
    const targetRoomId = query.roomTypeId ? Number(query.roomTypeId) : (query.offeringId ? Number(query.offeringId) : null);

    const days = datesList.map((dateStr) => {
      const matchingRows = targetRoomId
        ? gridData.grid.filter((r) => Number(r.room_type_id) === targetRoomId)
        : gridData.grid;

      let maxSellable = 0;
      let minRate = null;
      let anyBlocked = false;

      for (const row of matchingRows) {
        const cell = row.dates?.[dateStr];
        if (!cell) continue;
        const sellable = Number(cell.is_closed ? 0 : (cell.sellable ?? 0));
        if (sellable > maxSellable) maxSellable = sellable;
        if (Number(cell.blocked || 0) > 0 || Number(cell.is_closed || 0) === 1) anyBlocked = true;
        const rate = Number(cell.rate || row.base_rate || 0);
        if (rate > 0 && (minRate === null || rate < minRate)) minRate = rate;
      }

      const available = matchingRows.length === 0 ? true : maxSellable >= qty;
      return {
        date: dateStr,
        available,
        soldOut: !available,
        blocked: anyBlocked && !available,
        sellableUnits: maxSellable,
        minRate
      };
    });

    return {
      success: true,
      mode: "PER_NIGHT",
      propertyId: linkedProperty.id,
      startDate,
      endDate,
      quantity: qty,
      days
    };
  }

  // PER_SEAT / PER_SLOT catalog availability
  let slotRows = [];
  try {
    const itemFilterId = Number(query.offeringId || 0) || null;
    slotRows = db.prepare(`
      SELECT slot_date, total_capacity, booked_capacity, held_capacity, is_blocked
      FROM catalog_availability_slots
      WHERE tenant_id = ?
        AND slot_date >= ? AND slot_date <= ?
        AND COALESCE(is_active, 1) = 1 AND COALESCE(delete_status, 0) = 0
        ${itemFilterId ? "AND catalog_item_id = ?" : ""}
    `).all(...(itemFilterId ? [tenantId, startDate, endDate, itemFilterId] : [tenantId, startDate, endDate]));
  } catch (_) {}

  const slotsByDate = new Map();
  for (const s of slotRows) {
    const dStr = s.slot_date instanceof Date ? s.slot_date.toISOString().slice(0, 10) : String(s.slot_date || "").slice(0, 10);
    if (!slotsByDate.has(dStr)) slotsByDate.set(dStr, { openCapacity: 0, blockedCount: 0, slotCount: 0 });
    const entry = slotsByDate.get(dStr);
    entry.slotCount += 1;
    if (Number(s.is_blocked) === 1) {
      entry.blockedCount += 1;
    } else {
      entry.openCapacity += Math.max(0, Number(s.total_capacity || 0) - Number(s.booked_capacity || 0) - Number(s.held_capacity || 0));
    }
  }

  const days = datesList.map((dateStr) => {
    const info = slotsByDate.get(dateStr);
    if (!info) {
      return { date: dateStr, available: true, soldOut: false, blocked: false, sellableUnits: 10 };
    }
    const available = info.openCapacity >= qty;
    return {
      date: dateStr,
      available,
      soldOut: !available,
      blocked: info.blockedCount > 0 && !available,
      sellableUnits: info.openCapacity
    };
  });

  return {
    success: true,
    mode: experience.pricingMode || "PER_SLOT",
    startDate,
    endDate,
    quantity: qty,
    days
  };
}

/**
 * Computes authoritative live quote including meal plans, catalog add-ons, approved negotiated rates, and GST.
 */
function calculatePublicQuote(slug, payload = {}) {
  const { experience, linkedProperty } = getPublicExperience(slug);
  const tenantId = Number(experience.tenantId || experience.tenant_id || 1);
  // unifiedCatalogService imported at module top

  const resolvedPayload = {
    ...payload,
    domainType: payload.domainType || experience.domainType || undefined,
    propertyId: payload.propertyId || linkedProperty?.id || undefined
  };

  const baseQuote = unifiedCatalogService.calculateUnifiedQuote(tenantId, resolvedPayload);
  const baseItemsSubtotal = Number(baseQuote.itemsSubtotal ?? baseQuote.netSubtotal ?? 0);

  // Honor approved/locked rate negotiation when enabled for this experience & valid
  const negotiationId = payload.negotiationId ? Number(payload.negotiationId) : null;
  if (negotiationId && experience.features?.enableRateDiscussion) {
    try {
      const neg = db.prepare(`
        SELECT * FROM inapp_rate_negotiations
        WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
        LIMIT 1
      `).get(negotiationId, tenantId);
      const isApproved = neg && ["AUTO_APPROVED", "APPROVED", "ACCEPTED"].includes(String(neg.status || "").toUpperCase());
      const notExpired = !neg?.valid_until || new Date(neg.valid_until).getTime() > Date.now();
      const lockedPerNight = Number(neg?.approved_final_price || 0);
      if (isApproved && notExpired && lockedPerNight > 0) {
        const nights = Math.max(1, Number(baseQuote.nights || payload.nights || 1));
        const qty = Math.max(1, Number(baseQuote.totalQuantity || payload.quantity || 1));
        const negotiatedItemsSub = Math.round(lockedPerNight * nights * qty * 100) / 100;
        const addonsSub = Number(baseQuote.addonsSubtotal || 0);
        const netSubtotal = Math.round((negotiatedItemsSub + addonsSub) * 100) / 100;
        const taxPct = Number(baseQuote.gstPercent ?? baseQuote.taxPercent ?? 12);
        const totalGst = Math.round(((netSubtotal * taxPct) / 100) * 100) / 100;
        const grandTotal = Math.round((netSubtotal + totalGst) * 100) / 100;
        const savings = Math.max(0, Math.round((baseItemsSubtotal - negotiatedItemsSub) * 100) / 100);
        return {
          ...baseQuote,
          listItemsSubtotal: baseItemsSubtotal,
          itemsSubtotal: negotiatedItemsSub,
          netSubtotal,
          totalGst,
          grandTotal,
          negotiatedSavings: savings,
          negotiationId: neg.id,
          approvedFinalPrice: lockedPerNight
        };
      }
    } catch (_) {}
  }

  return {
    ...baseQuote,
    listItemsSubtotal: baseItemsSubtotal,
    negotiatedSavings: 0
  };
}

/**
 * Returning-Guest Tracker: merges bookings, enquiries, and negotiations for My Activity.
 */
function getVisitorActivity(slug, { sessionToken = null, phone = null } = {}) {
  const { experience, linkedProperty } = getPublicExperience(slug);
  const tenantId = Number(experience.tenantId || experience.tenant_id || 1);

  let session = null;
  if (sessionToken) {
    session = db.prepare(`
      SELECT * FROM inapp_sessions
      WHERE session_token = ? AND experience_id = ? AND delete_status = 0
      LIMIT 1
    `).get(String(sessionToken).trim(), experience.id);
  }

  const cleanPhoneDigits = String(phone || session?.visitor_phone || "").replace(/\D/g, "");
  const tail10 = cleanPhoneDigits.length >= 10 ? cleanPhoneDigits.slice(-10) : cleanPhoneDigits;

  if (!session && (!tail10 || tail10.length < 8)) {
    return { success: true, items: [], phoneMatched: null };
  }

  let txns = [];
  try {
    if (session && tail10) {
      txns = db.prepare(`
        SELECT * FROM universal_transactions
        WHERE tenant_id = ? AND delete_status = 0
          AND (inapp_session_id = ? OR customer_phone LIKE ?)
        ORDER BY id DESC LIMIT 20
      `).all(tenantId, String(session.id), `%${tail10}%`);
    } else if (session) {
      txns = db.prepare(`
        SELECT * FROM universal_transactions
        WHERE tenant_id = ? AND delete_status = 0 AND inapp_session_id = ?
        ORDER BY id DESC LIMIT 20
      `).all(tenantId, String(session.id));
    } else if (tail10) {
      txns = db.prepare(`
        SELECT * FROM universal_transactions
        WHERE tenant_id = ? AND delete_status = 0 AND customer_phone LIKE ?
        ORDER BY id DESC LIMIT 20
      `).all(tenantId, `%${tail10}%`);
    }
  } catch (_) {}

  const expDomain = String(experience.domainType || experience.domain_type || "").toUpperCase();
  const isStorefrontExp = ["RETAIL_ECOM", "B2B_WHOLESALE", "RETAIL", "ECOMMERCE"].includes(expDomain);

  const items = txns.map((t) => {
    const meta = (() => {
      try {
        return typeof t.metadata_json === "string" ? JSON.parse(t.metadata_json || "{}") : (t.metadata_json || {});
      } catch (_) {
        return {};
      }
    })();

    const fStatus = String(t.fulfillment_status || "NEW").toUpperCase();
    const fStage = String(t.fulfillment_stage || fStatus || "PLACED").toUpperCase();
    const isStoreOrder = isStorefrontExp || t.store_id !== null && t.store_id !== undefined || String(t.transaction_type || "").toUpperCase() === "ORDER";

    let timeline;
    let fulfillmentLabel = fStatus;
    let receiptUrl = `/api/v1/public/receipt/${encodeURIComponent(t.reference_code)}`;
    let trackingInfo = null;

    if (isStoreOrder) {
      const stageUpper = fStage;
      const isPacked = ["PACKED", "PARTIALLY_SHIPPED", "SHIPPED", "DELIVERED", "COMPLETED"].includes(stageUpper);
      const isShipped = ["PARTIALLY_SHIPPED", "SHIPPED", "DELIVERED", "COMPLETED"].includes(stageUpper);
      const isDelivered = ["DELIVERED", "COMPLETED"].includes(stageUpper);
      fulfillmentLabel = stageUpper === "NEW" ? "PLACED" : stageUpper;
      timeline = [
        { key: "PLACED", label: "Placed", done: true },
        { key: "PACKED", label: "Packed", done: isPacked },
        { key: "SHIPPED", label: "Shipped", done: isShipped },
        { key: "DELIVERED", label: "Delivered", done: isDelivered }
      ];
      receiptUrl = `/api/v1/public/x/${encodeURIComponent(slug)}/orders/${encodeURIComponent(t.reference_code)}/invoice`;
      try {
        const sh = db.prepare(`
          SELECT shipment_number, courier_name, awb_number, tracking_url, status
          FROM ecom_shipments
          WHERE transaction_id = ? AND tenant_id = ?
          ORDER BY id DESC LIMIT 1
        `).get(t.id, tenantId);
        if (sh) {
          trackingInfo = {
            shipmentNumber: sh.shipment_number,
            courierName: sh.courier_name,
            awbNumber: sh.awb_number,
            trackingUrl: sh.tracking_url || null,
            status: sh.status
          };
        }
      } catch (_) {}
    } else {
      const isConfirmed = ["CONFIRMED", "CHECKED_IN", "COMPLETED"].includes(fStatus);
      const hasRateLocked = Boolean(t.payment_status === "PAID" || isConfirmed);
      timeline = [
        { key: "REQUEST_LOGGED", label: "Request Logged", done: true },
        { key: "RATE_LOCKED", label: "Rate Locked", done: hasRateLocked },
        { key: "CONFIRMED", label: "Confirmed / Check-In", done: isConfirmed }
      ];
    }

    return {
      id: t.id,
      referenceCode: t.reference_code,
      title: meta.selectedItemTitle || meta.experienceName || t.transaction_type || (isStoreOrder ? "Store Order" : "Reservation"),
      customerName: t.customer_name || session?.visitor_name || "Customer",
      customerPhone: t.customer_phone,
      checkIn: t.service_date || null,
      checkOut: t.service_end_date || null,
      subtotal: Number(t.subtotal_amount || 0),
      addonsAmount: Number(t.addons_amount || 0),
      discountAmount: Number(t.discount_amount || 0),
      shippingFee: Number(t.shipping_fee || 0),
      taxAmount: Number(t.tax_amount || 0),
      grandTotal: Number(t.grand_total || 0),
      currency: t.currency || "INR",
      paymentStatus: t.payment_status || "UNPAID",
      fulfillmentStatus: fulfillmentLabel,
      isStoreOrder,
      receiptUrl,
      trackingInfo,
      directionsUrl: isStoreOrder ? null : (linkedProperty?.directionsUrl || null),
      businessPhone: linkedProperty?.phone || null,
      createdAt: t.created_at,
      timeline
    };
  });

  return {
    success: true,
    phoneMatched: cleanPhoneDigits || null,
    items
  };
}

/**
 * Atomic 1-Tap Checkout Completion from the Mobile App Shell CheckoutBottomSheet.
 */
async function completePublicBooking(slug, payload = {}) {
  const { experience, screens, linkedProperty } = getPublicExperience(slug);
  const tenantId = Number(experience.tenantId || experience.tenant_id || 1);

  const guestName = String(payload.guestName || payload.name || "").trim();
  const guestPhoneRaw = String(payload.guestPhone || payload.phone || "").trim();
  const cleanPhone = guestPhoneRaw.replace(/\D/g, "");
  if (!guestName) {
    const err = new Error("Guest name is required to confirm your request.");
    err.statusCode = 400;
    throw err;
  }
  if (cleanPhone.length < 8) {
    const err = new Error("Valid WhatsApp phone number is required.");
    err.statusCode = 400;
    throw err;
  }

  const todayIst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const rawCheckIn = payload.checkIn ? String(payload.checkIn).slice(0, 10) : "";
  const rawCheckOut = payload.checkOut ? String(payload.checkOut).slice(0, 10) : "";
  if ((rawCheckIn && /^\d{4}-\d{2}-\d{2}$/.test(rawCheckIn) && rawCheckIn < todayIst) ||
      (rawCheckOut && /^\d{4}-\d{2}-\d{2}$/.test(rawCheckOut) && rawCheckOut < todayIst)) {
    const err = new Error("Past dates cannot be selected for booking.");
    err.statusCode = 400;
    throw err;
  }
  if (rawCheckIn && rawCheckOut && rawCheckOut < rawCheckIn) {
    const err = new Error("Check-out date cannot be before check-in date.");
    err.statusCode = 400;
    throw err;
  }

  // Optional WhatsApp continuation / wa_token linkage
  let resolvedSessionToken = payload.sessionToken || null;
  const rawWaToken = payload.wa_token || payload.waToken || payload.continuationToken || null;
  if (rawWaToken && !resolvedSessionToken) {
    try {
      const redeemed = continuationTokenService.redeemContinuationToken(slug, rawWaToken);
      if (redeemed?.sessionToken) {
        resolvedSessionToken = redeemed.sessionToken;
      }
    } catch (_) {}
  }

  // Resolve requested offering(s) via unifiedCatalogService so prefixed IDs ("room_2") and pooled Hospitality categories work identically
  // unifiedCatalogService imported at module top
  const lookupOpts = {
    propertyId: linkedProperty?.id || null,
    entityId: experience.businessEntityId || experience.business_entity_id || null
  };
  let normalizedPayload = { ...payload };
  if (Array.isArray(payload.items) && payload.items.length > 0) {
    const resolvedItemsList = [];
    for (const entry of payload.items) {
      const receivedId = entry.offeringId || entry.roomTypeId || entry.room_type_id || entry.roomCategoryId || entry.resourceId || entry.itemId || null;
      const unifiedItem = receivedId ? unifiedCatalogService.getUnifiedOfferingById(tenantId, receivedId, lookupOpts) : null;
      if (receivedId && !unifiedItem) {
        console.error("[inappRuntimeService] /book offering resolution failed:", {
          slug,
          tenantId,
          domainType: experience.domainType,
          receivedItemId: receivedId,
          businessEntityId: experience.businessEntityId || null
        });
        const err = new Error("Selected offering or room category was not found.");
        err.statusCode = 404;
        throw err;
      }
      resolvedItemsList.push({
        ...entry,
        offeringId: unifiedItem?.id ?? entry.offeringId,
        roomTypeId: unifiedItem?.room_type_id ?? entry.roomTypeId ?? entry.room_type_id ?? undefined,
        propertyId: unifiedItem?.property_id ?? linkedProperty?.id ?? undefined
      });
    }
    normalizedPayload.items = resolvedItemsList;
    if (resolvedItemsList[0]) {
      normalizedPayload.offeringId = resolvedItemsList[0].offeringId ?? normalizedPayload.offeringId;
      normalizedPayload.roomTypeId = resolvedItemsList[0].roomTypeId ?? normalizedPayload.roomTypeId;
    }
  } else {
    const singleRef = payload.offeringId || payload.roomTypeId || payload.room_type_id || payload.roomCategoryId || payload.resourceId || payload.itemId || null;
    if (singleRef) {
      const unifiedItem = unifiedCatalogService.getUnifiedOfferingById(tenantId, singleRef, lookupOpts);
      if (!unifiedItem) {
        console.error("[inappRuntimeService] /book offering resolution failed:", {
          slug,
          tenantId,
          domainType: experience.domainType,
          receivedItemId: singleRef,
          businessEntityId: experience.businessEntityId || null
        });
        const err = new Error("Selected offering or room category was not found.");
        err.statusCode = 404;
        throw err;
      }
      normalizedPayload.offeringId = unifiedItem.id ?? singleRef;
      if (unifiedItem.room_type_id) {
        normalizedPayload.roomTypeId = unifiedItem.room_type_id;
      }
      if (unifiedItem.property_id) {
        normalizedPayload.propertyId = unifiedItem.property_id;
      }
    }
  }

  // Ensure an active visitor session exists
  const sessRes = startOrResumeSession(slug, {
    sessionToken: resolvedSessionToken,
    contactPhone: cleanPhone,
    contactName: guestName,
    demoMode: Boolean(payload.demoMode),
    initialData: {
      full_name: guestName,
      whatsapp_phone: cleanPhone,
      email: payload.guestEmail || payload.email || null
    }
  });
  const activeSessionToken = sessRes.sessionToken;

  const quote = calculatePublicQuote(slug, normalizedPayload);
  const terminalScreen =
    screens.find((s) => s.screenKey === "confirmation" || s.screenType === "CONFIRMATION" || s.config?.isTerminal) ||
    screens[screens.length - 1] ||
    null;

  const quoteItems = Array.isArray(quote.items) && quote.items.length > 0 ? quote.items : [];
  const totalQty = quote.totalQuantity || quoteItems.reduce((sum, it) => sum + Math.max(1, Number(it.quantity || 1)), 0) || Math.max(1, Number(payload.quantity || payload.rooms || 1));
  const summaryTitle = quoteItems.length > 1
    ? quoteItems.map((it) => `${Math.max(1, Number(it.quantity || 1))}x ${it.title}`).join(", ")
    : (quoteItems[0]?.title
        ? (Number(quoteItems[0].quantity || 1) > 1 ? `${quoteItems[0].quantity}x ${quoteItems[0].title}` : quoteItems[0].title)
        : (payload.offeringTitle || "Selection"));

  const attr = extractAttribution(payload);
  const bookingValues = {
    full_name: guestName,
    whatsapp_phone: cleanPhone,
    email: payload.guestEmail || payload.email || undefined,
    notes: payload.notes || undefined,
    check_in_date: payload.checkIn || quote.checkIn || undefined,
    check_out_date: payload.checkOut || quote.checkOut || undefined,
    nights: quote.nights || payload.nights || 1,
    quantity: totalQty,
    adults: Math.max(1, Number(payload.adults || payload.guests || 2)),
    selectedItemId: quote.roomTypeId || payload.offeringId || payload.roomTypeId || quoteItems[0]?.id || undefined,
    selectedItemTitle: summaryTitle,
    selectedItems: quoteItems,
    ratePlanId: payload.ratePlanId || undefined,
    mealPlan: payload.mealPlan || undefined,
    addOns: Array.isArray(payload.addOns) ? payload.addOns : [],
    addonsSubtotal: quote.addonsSubtotal || 0,
    subtotal: quote.netSubtotal || quote.itemsSubtotal || 0,
    taxAmount: quote.totalGst || 0,
    grandTotal: quote.grandTotal || 0,
    attribution: attr,
    utm_source: attr.utm_source || undefined,
    utm_medium: attr.utm_medium || undefined,
    utm_campaign: attr.utm_campaign || undefined,
    utm_content: attr.utm_content || undefined,
    checkout_complete: true
  };

  const navRes = await navigateSession(slug, {
    sessionToken: activeSessionToken,
    fromScreenKey: sessRes.currentScreenKey || "welcome",
    action: "COMPLETE",
    targetScreenKey: terminalScreen?.screenKey || "confirmation",
    formValues: bookingValues,
    selectedItemId: bookingValues.selectedItemId
  });

  // Patch discount/addons onto universal_transactions row when present
  const refCode = navRes.goalOutcome?.referenceCode || navRes.stateData?.referenceCode || null;
  if (refCode && quote.addonsSubtotal > 0) {
    try {
      db.prepare(`
        UPDATE universal_transactions
        SET addons_amount = ?
        WHERE tenant_id = ? AND reference_code = ?
      `).run(quote.addonsSubtotal || 0, tenantId, refCode);
    } catch (_) {}
  }

  // Send back WhatsApp confirmation when launched from WhatsApp / phone available
  let waConfirmation = null;
  try {
    waConfirmation = await dispatchWhatsappConfirmation(activeSessionToken, navRes, {
      isSimulation: Boolean(payload.isSimulation)
    });
  } catch (_) {}

  try {
    // internalEventBus imported at module top
    internalEventBus.emitDomainEvent("booking.confirmed", { tenantId,
      referenceCode: refCode,
      customerPhone: cleanPhone,
      customerName: guestName,
      grandTotal: quote.grandTotal,
      experienceSlug: slug,
      isSimulation: Boolean(payload.isSimulation)
    });
  } catch (_) {}

  return {
    success: true,
    sessionToken: activeSessionToken,
    referenceCode: refCode,
    receiptUrl: refCode ? `/api/v1/public/receipt/${encodeURIComponent(refCode)}` : null,
    quote,
    goalOutcome: navRes.goalOutcome,
    reservationDetails: navRes.stateData?.reservation_details || null,
    directionsUrl: linkedProperty?.directionsUrl || null,
    whatsappConfirmation: waConfirmation
  };
}

/**
 * Records a deduplicated public visit (GBP/UTM deep-link arrival) on /x/:slug.
 */
function recordPublicVisit(slug, payload = {}) {
  const { experience, storeConfig } = getPublicExperience(slug);
  const tenantId = Number(experience.tenantId || experience.tenant_id || 1);
  const attr = extractAttribution(payload);
  const visitorKey = payload.visitorKey ? String(payload.visitorKey).slice(0, 64) : null;
  const itemRef = payload.itemRef || payload.item ? String(payload.itemRef || payload.item).slice(0, 128) : null;

  if (visitorKey && attr.utm_source) {
    try {
      const existing = db.prepare(`
        SELECT id FROM inapp_visit_events
        WHERE tenant_id = ? AND experience_id = ? AND visitor_key = ? AND utm_source = ?
          AND created_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 MINUTE)
        LIMIT 1
      `).get(tenantId, experience.id, visitorKey, attr.utm_source);
      if (existing) {
        return { recorded: false, deduplicated: true, visitId: existing.id };
      }
    } catch (_) {}
  }

  const ins = db.prepare(`
    INSERT INTO inapp_visit_events (
      tenant_id, experience_id, store_id, slug, session_token,
      utm_source, utm_medium, utm_campaign, utm_content, item_ref, visitor_key, referrer_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    tenantId,
    experience.id,
    storeConfig?.id || null,
    experience.slug,
    payload.sessionToken ? String(payload.sessionToken).slice(0, 128) : null,
    attr.utm_source,
    attr.utm_medium,
    attr.utm_campaign,
    attr.utm_content,
    itemRef,
    visitorKey,
    payload.referrerUrl ? String(payload.referrerUrl).slice(0, 512) : null
  );

  return {
    recorded: true,
    visitId: Number(ins.lastInsertRowid),
    utm_source: attr.utm_source,
    utm_medium: attr.utm_medium
  };
}

/**
 * Captures a direct attributed public enquiry on /x/:slug/enquiry (works for Hospitality & Retail/General).
 */
function submitPublicEnquiry(slug, payload = {}) {
  const { experience, linkedProperty } = getPublicExperience(slug);
  const tenantId = Number(experience.tenantId || experience.tenant_id || 1);
  const guestName = String(payload.name || payload.guestName || payload.fullName || "").trim();
  const cleanPhone = cleanPhoneNumber(payload.phone || payload.guestPhone || "");
  if (!guestName) {
    const err = new Error("Name is required.");
    err.statusCode = 400;
    throw err;
  }
  if (!cleanPhone || cleanPhone.length < 8) {
    const err = new Error("Valid phone number is required.");
    err.statusCode = 400;
    throw err;
  }

  const attr = extractAttribution(payload);
  const email = payload.email ? String(payload.email).trim() : null;
  const contact = contactCrmService.upsertAndEnrichContact(tenantId, {
    phone: cleanPhone,
    name: guestName,
    email,
    source: attr.utm_source === "google_maps" ? "GOOGLE_MAPS" : "IN_APP",
    attribution: attr
  });

  const today = new Date().toISOString().slice(0, 10);
  const checkIn = payload.checkIn || payload.check_in || today;
  const checkOut = payload.checkOut || payload.check_out || checkIn;

  const enquiry = enquiryService.createEnquiry(tenantId, {
    property_id: linkedProperty?.id || null,
    phone: cleanPhone,
    guest_name: guestName,
    email,
    check_in: checkIn,
    check_out: checkOut,
    adults: Math.max(1, Number(payload.adults || payload.guests || 2)),
    rooms_requested: Math.max(1, Number(payload.quantity || payload.rooms || 1)),
    room_preference: payload.itemTitle || payload.roomPreference || payload.item || null,
    notes: payload.notes || payload.message || `Enquiry from ${experience.name}`,
    utm_source: attr.utm_source,
    utm_medium: attr.utm_medium,
    utm_campaign: attr.utm_campaign,
    utm_content: attr.utm_content,
    referrer_url: payload.referrerUrl || null,
    source_channel: attr.utm_source === "google_maps" ? "GOOGLE_MAPS" : "INAPP_ENQUIRY"
  }, "public_enquiry");

  return {
    success: true,
    contactId: contact?.id || null,
    enquiryId: enquiry?.id || null,
    enquiry
  };
}

/**
 * Generates dynamic per-tenant W3C PWA Web App Manifest JSON.
 */
function getExperienceManifest(slug) {
  const { experience, linkedProperty } = getPublicExperience(slug);
  const fullName = String(experience.name || "Survya Concierge").trim();
  const shortName = fullName.length > 16 ? `${fullName.slice(0, 15).trim()}…` : fullName;
  const primaryColor = /^#[0-9A-Fa-f]{3,8}$/.test(String(experience.theme?.primaryColor || ""))
    ? experience.theme.primaryColor
    : "#2F5219";
  const logoUrl = experience.theme?.logoUrl || linkedProperty?.logoUrl || null;

  const icons = logoUrl
    ? [
        { src: logoUrl, sizes: "192x192", purpose: "any" },
        { src: logoUrl, sizes: "512x512", purpose: "any maskable" }
      ]
    : [
        { src: "/favicon.ico", sizes: "64x64 32x32 24x24 16x16", type: "image/x-icon" }
      ];

  return {
    id: `/x/${experience.slug}`,
    name: fullName,
    short_name: shortName,
    description: linkedProperty?.description || `${fullName} Mobile Concierge & Direct Booking App`,
    start_url: `/x/${experience.slug}`,
    scope: `/x/${experience.slug}`,
    display: "standalone",
    orientation: "portrait",
    theme_color: primaryColor,
    background_color: "#FFFFFF",
    icons
  };
}

export { calculatePublicQuote, resolveLinkedPropertyForExperience };
export default {
  getPublicExperience,
  getPublicGallery,
  buildExperienceGalleryPhotos,
  resolveLinkedPropertyForExperience,
  getLinkedPropertyPayload,
  startOrResumeSession,
  getCatalogItems,
  getPublicAvailability,
  calculatePublicQuote,
  getVisitorActivity,
  completePublicBooking,
  recordPublicVisit,
  submitPublicEnquiry,
  getExperienceManifest,
  navigateSession,
  createLinkedSession,
  syncInappCompletionToFlowSession,
  dispatchWhatsappConfirmation,
  redeemContinuation,
  switchChannelOwner,
  startVisitorSession: (slugOrOpts, opts = {}) => {
    if (typeof slugOrOpts === "object" && slugOrOpts !== null) {
      return startOrResumeSession(slugOrOpts.slug, slugOrOpts);
    }
    return startOrResumeSession(slugOrOpts, opts);
  },
  submitScreenForm: async (slugOrOpts, opts = {}) => {
    const params = (typeof slugOrOpts === "object" && slugOrOpts !== null) ? slugOrOpts : { slug: slugOrOpts, ...opts };
    return navigateSession(params.slug, {
      sessionToken: params.sessionToken,
      fromScreenKey: params.screenKey || params.fromScreenKey,
      action: "NEXT",
      formValues: params.formData || params.formValues
    });
  }
};
