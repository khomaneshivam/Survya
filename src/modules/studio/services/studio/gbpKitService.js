import { db } from "../../../../shared/index.js";
import {
  reviewBoosterSettingsService,
  validateNoShorteners,
  validateWaMePhoneInput,
  normalizePhoneToE164Digits,
  validateGbpActionUrl,
  validateGoogleReviewUrl
} from "../../../auth-tenants/index.js";

const DEFAULT_CHECKLIST = {
  step_whatsapp_chat: false,
  step_booking_action: false,
  step_website: false,
  step_review_link: false
};

function resolvePublicOrigin(overrideOrigin = null) {
  const configured = process.env.PUBLIC_APP_URL || process.env.APP_URL || "";
  if (configured && /^https?:\/\//i.test(configured.trim())) {
    return configured.trim().replace(/\/+$/, "");
  }
  if (overrideOrigin && /^https:\/\//i.test(String(overrideOrigin).trim())) {
    return String(overrideOrigin).trim().replace(/\/+$/, "");
  }
  return "https://survya.flex-us.in";
}

function resolveTenantExperiences(tenantId) {
  try {
    return db.prepare(`
      SELECT id, slug, name, domain_type, status, active_status, business_entity_id
      FROM inapp_experiences
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
      ORDER BY
        CASE WHEN status = 'PUBLISHED' AND active_status = 1 THEN 0 ELSE 1 END,
        updated_at DESC,
        id ASC
    `).all(Number(tenantId) || 1);
  } catch (_) {
    return [];
  }
}

function resolveTenantWhatsappPhone(tenantId) {
  const numericTenantId = Number(tenantId) || 1;
  const customPhone = String(
    reviewBoosterSettingsService.getTenantSettingValue(numericTenantId, "gbp_whatsapp_phone", "") || ""
  ).trim();
  if (customPhone) {
    return { rawPhone: customPhone, source: "CUSTOM_GBP" };
  }

  try {
    const waba = db.prepare(`
      SELECT phone_number
      FROM waba_phone_numbers
      WHERE tenant_id = ? AND COALESCE(is_active, 1) = 1 AND COALESCE(status, '') != 'DEREGISTERED'
        AND phone_number IS NOT NULL AND TRIM(phone_number) != ''
      ORDER BY CASE WHEN status IN ('CONNECTED', 'VERIFIED') THEN 0 ELSE 1 END, is_default DESC, created_at ASC
      LIMIT 1
    `).get(numericTenantId);
    if (waba?.phone_number) {
      return { rawPhone: String(waba.phone_number).trim(), source: "WABA_LINE" };
    }
  } catch (_) {}

  try {
    const store = db.prepare(`
      SELECT support_phone FROM ecom_stores
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
        AND support_phone IS NOT NULL AND TRIM(support_phone) != ''
      ORDER BY id ASC LIMIT 1
    `).get(numericTenantId);
    if (store?.support_phone) {
      return { rawPhone: String(store.support_phone).trim(), source: "ECOM_STORE" };
    }
  } catch (_) {}

  try {
    const prop = db.prepare(`
      SELECT phone FROM properties
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
        AND phone IS NOT NULL AND TRIM(phone) != ''
      ORDER BY CASE WHEN publication_status = 'PUBLISHED' THEN 0 ELSE 1 END, id ASC LIMIT 1
    `).get(numericTenantId);
    if (prop?.phone) {
      return { rawPhone: String(prop.phone).trim(), source: "PROPERTY" };
    }
  } catch (_) {}

  try {
    const owner = db.prepare(`
      SELECT phone FROM users
      WHERE tenant_id = ? AND phone IS NOT NULL AND TRIM(phone) != ''
      ORDER BY CASE WHEN UPPER(role) IN ('OWNER','ADMIN','TENANT_ADMIN') THEN 0 ELSE 1 END, id ASC LIMIT 1
    `).get(numericTenantId);
    if (owner?.phone) {
      return { rawPhone: String(owner.phone).trim(), source: "WORKSPACE_OWNER" };
    }
  } catch (_) {}

  return { rawPhone: "", source: null };
}

function readChecklist(tenantId, reviewSettings) {
  let stored = {};
  try {
    const raw = reviewBoosterSettingsService.getTenantSettingValue(tenantId, "gbp_setup_checklist_json", "");
    if (raw) stored = JSON.parse(raw);
  } catch (_) {}

  return {
    step_whatsapp_chat: Boolean(stored.step_whatsapp_chat),
    step_booking_action: Boolean(stored.step_booking_action),
    step_website: Boolean(stored.step_website),
    step_review_link: stored.step_review_link !== undefined
      ? Boolean(stored.step_review_link)
      : Boolean(reviewSettings?.google_review_url)
  };
}

function buildProductDeepLink({ origin = null, slug, itemRef, medium = "gbp_product" } = {}) {
  const cleanOrigin = resolvePublicOrigin(origin);
  const cleanSlug = encodeURIComponent(String(slug || "").trim());
  const params = new URLSearchParams();
  if (itemRef !== undefined && itemRef !== null && String(itemRef).trim() !== "") {
    params.set("item", String(itemRef).trim());
  }
  params.set("utm_source", "google_maps");
  params.set("utm_medium", medium);
  return `${cleanOrigin}/x/${cleanSlug}?${params.toString()}`;
}

function getGbpKit(tenantId, { experienceId = null, origin = null } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const publicOrigin = resolvePublicOrigin(origin);
  const experiences = resolveTenantExperiences(numericTenantId);

  const selectedExp = (experienceId && experiences.find((e) => Number(e.id) === Number(experienceId)))
    || experiences.find((e) => e.status === "PUBLISHED" && Number(e.active_status) === 1)
    || experiences[0]
    || null;

  const slug = selectedExp?.slug || "";
  const isRetail = ["RETAIL_ECOM", "B2B_WHOLESALE", "RETAIL", "ECOMMERCE"].includes(
    String(selectedExp?.domain_type || "").toUpperCase()
  );

  const phoneInfo = resolveTenantWhatsappPhone(numericTenantId);
  let customDigits = null;
  let phoneError = null;
  if (phoneInfo.source === "CUSTOM_GBP" && phoneInfo.rawPhone) {
    try {
      customDigits = validateWaMePhoneInput(phoneInfo.rawPhone);
    } catch (e) {
      phoneError = e.message;
    }
  } else if (phoneInfo.rawPhone) {
    customDigits = normalizePhoneToE164Digits(phoneInfo.rawPhone);
    if (!customDigits) {
      phoneError = "Configured phone is missing country code or valid 11-15 digits for wa.me link.";
    }
  } else {
    phoneError = "No WhatsApp Business phone configured yet. Enter digits with country code (e.g. 919307382030).";
  }

  const chatUrl = customDigits ? `https://wa.me/${customDigits}` : "";
  const prefilledChatUrl = customDigits
    ? `https://wa.me/${customDigits}?text=${encodeURIComponent("Hi! Found you on Google Maps")}`
    : "";

  const websiteUrl = slug ? `${publicOrigin}/x/${encodeURIComponent(slug)}?utm_source=google_maps&utm_medium=gbp_website` : "";
  const actionUrl = slug ? `${publicOrigin}/x/${encodeURIComponent(slug)}?utm_source=google_maps&utm_medium=gbp_action` : "";

  const reviewBooster = reviewBoosterSettingsService.getReviewBoosterSettings(numericTenantId);
  const checklist = readChecklist(numericTenantId, reviewBooster);
  const completedSteps = Object.values(checklist).filter(Boolean).length;

  return {
    publicOrigin,
    selectedExperience: selectedExp
      ? {
          id: selectedExp.id,
          slug: selectedExp.slug,
          name: selectedExp.name,
          domainType: selectedExp.domain_type,
          status: selectedExp.status
        }
      : null,
    experiences: experiences.map((e) => ({
      id: e.id,
      slug: e.slug,
      name: e.name,
      domainType: e.domain_type,
      status: e.status
    })),
    whatsapp: {
      rawPhone: phoneInfo.rawPhone,
      source: phoneInfo.source,
      digitsOnly: customDigits || "",
      isValid: Boolean(customDigits),
      validationError: phoneError
    },
    links: {
      chatWhatsapp: {
        label: "GBP Chat (WhatsApp) Link",
        url: chatUrl,
        prefilledUrl: prefilledChatUrl,
        policyWarning: "In GBP → Contact → Chat, add WhatsApp ONLY (if SMS is also added, Google hides WhatsApp)."
      },
      website: {
        label: "GBP Website Link",
        url: websiteUrl
      },
      action: {
        label: isRetail ? "GBP Order Online Link" : "GBP Book Online Link",
        url: actionUrl,
        policyNote: "Google rejects messaging links (wa.me) & shorteners in Booking/Order fields. Always use this direct storefront link."
      },
      sampleProductUrl: slug ? buildProductDeepLink({ origin: publicOrigin, slug, itemRef: "<ITEM_OR_SKU>" }) : ""
    },
    checklist,
    progress: {
      completed: completedSteps,
      total: 4
    },
    reviewBooster
  };
}

function saveGbpKit(tenantId, payload = {}, actorUserId = "owner", { origin = null } = {}) {
  const numericTenantId = Number(tenantId) || 1;

  if (payload.customWhatsappPhone !== undefined) {
    const cleanCustom = String(payload.customWhatsappPhone ?? "").trim();
    if (cleanCustom) {
      const validated = validateWaMePhoneInput(cleanCustom);
      reviewBoosterSettingsService.setTenantSettingValue(numericTenantId, "gbp_whatsapp_phone", validated);
    } else {
      reviewBoosterSettingsService.setTenantSettingValue(numericTenantId, "gbp_whatsapp_phone", "");
    }
  }

  if (payload.checklist && typeof payload.checklist === "object") {
    const existing = readChecklist(numericTenantId, null);
    const nextChecklist = {
      step_whatsapp_chat: payload.checklist.step_whatsapp_chat !== undefined ? Boolean(payload.checklist.step_whatsapp_chat) : existing.step_whatsapp_chat,
      step_booking_action: payload.checklist.step_booking_action !== undefined ? Boolean(payload.checklist.step_booking_action) : existing.step_booking_action,
      step_website: payload.checklist.step_website !== undefined ? Boolean(payload.checklist.step_website) : existing.step_website,
      step_review_link: payload.checklist.step_review_link !== undefined ? Boolean(payload.checklist.step_review_link) : existing.step_review_link
    };
    reviewBoosterSettingsService.setTenantSettingValue(
      numericTenantId,
      "gbp_setup_checklist_json",
      JSON.stringify(nextChecklist)
    );
  }

  if (
    payload.google_review_url !== undefined ||
    payload.review_booster_enabled !== undefined ||
    payload.review_delay_hours !== undefined ||
    payload.review_template_name !== undefined
  ) {
    reviewBoosterSettingsService.updateReviewBoosterSettings(numericTenantId, payload, actorUserId);
  }

  try {
    db.prepare(`
      INSERT INTO audit_logs (tenant_id, user_id, action, entity_type, entity_id, details, metadata_json)
      VALUES (?, ?, 'GBP_KIT_UPDATED', 'gbp_kit', ?, 'Updated Google Business Profile Growth Kit setup', ?)
    `).run(numericTenantId, String(actorUserId || "owner"), String(numericTenantId), JSON.stringify({
      hasChecklist: Boolean(payload.checklist),
      hasCustomPhone: payload.customWhatsappPhone !== undefined
    }));
  } catch (_) {}

  return getGbpKit(numericTenantId, {
    experienceId: payload.experienceId || null,
    origin
  });
}

export {
  validateNoShorteners,
  validateWaMePhoneInput,
  normalizePhoneToE164Digits,
  validateGbpActionUrl,
  validateGoogleReviewUrl,
  buildProductDeepLink,
  getGbpKit,
  saveGbpKit
};

export default {
  validateNoShorteners,
  validateWaMePhoneInput,
  normalizePhoneToE164Digits,
  validateGbpActionUrl,
  validateGoogleReviewUrl,
  buildProductDeepLink,
  getGbpKit,
  saveGbpKit
};
