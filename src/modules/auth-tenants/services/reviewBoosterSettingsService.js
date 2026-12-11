import { db } from "../../../shared/index.js";

const SHORTENER_DOMAINS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "ow.ly",
  "rb.gy",
  "is.gd",
  "cutt.ly",
  "rebrand.ly",
  "shorturl.at",
  "tiny.cc",
  "buff.ly",
  "lnkd.in",
  "surl.li"
]);

function makeValidationError(message, code = "GBP_VALIDATION_ERROR") {
  const err = new Error(message);
  err.statusCode = 400;
  err.code = code;
  return err;
}

/**
 * Blocks third-party URL shorteners that fail Google Business Profile crawler policy checks.
 */
function validateNoShorteners(rawUrl, { allowGoogleReviewDomains = false } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch (_) {
    throw makeValidationError("URL must be a valid https:// address.", "INVALID_URL");
  }

  const host = String(parsed.hostname || "").toLowerCase();
  if (allowGoogleReviewDomains && (host === "g.page" || host === "maps.app.goo.gl" || host.endsWith(".google.com"))) {
    return parsed.toString();
  }

  for (const shortHost of SHORTENER_DOMAINS) {
    if (host === shortHost || host.endsWith(`.${shortHost}`)) {
      throw makeValidationError(
        `Link shorteners (${shortHost}) are rejected by Google Business Profile. Use a canonical direct URL instead.`,
        "SHORTENER_PROHIBITED"
      );
    }
  }
  return parsed.toString();
}

/**
 * Strictly validates user-supplied WhatsApp E.164 phone input for GBP wa.me URLs:
 * must contain digits only with country code (11-15 digits), no '+' sign, and no spaces.
 */
function validateWaMePhoneInput(rawPhone) {
  const value = String(rawPhone ?? "");
  if (!value.trim()) {
    throw makeValidationError(
      "WhatsApp phone number is required for the GBP Chat link.",
      "INVALID_WHATSAPP_PHONE"
    );
  }
  if (/\+/.test(value)) {
    throw makeValidationError(
      "Remove the '+' sign from the WhatsApp number. wa.me links require digits only with country code (e.g., 919307382030).",
      "INVALID_WHATSAPP_PHONE"
    );
  }
  if (/\s|-/.test(value)) {
    throw makeValidationError(
      "Remove spaces or hyphens from the WhatsApp number. Use digits only with country code (e.g., 919307382030).",
      "INVALID_WHATSAPP_PHONE"
    );
  }
  if (!/^\d+$/.test(value)) {
    throw makeValidationError(
      "WhatsApp number must contain digits only with country code.",
      "INVALID_WHATSAPP_PHONE"
    );
  }
  if (value.startsWith("0") || value.length < 11 || value.length > 15) {
    throw makeValidationError(
      "Include your country code (11-15 digits total, e.g., 919307382030; do not start with 0 or omit country code).",
      "INVALID_WHATSAPP_PHONE"
    );
  }
  return value;
}

/**
 * Normalizes a stored workspace/WABA phone into E.164 digits without '+' (best effort for display/links).
 */
function normalizePhoneToE164Digits(rawPhone, { defaultCountryCode = "91" } = {}) {
  const digits = String(rawPhone || "").replace(/\D/g, "").replace(/^0+/, "");
  if (!digits) return null;
  if (digits.length === 10 && defaultCountryCode) {
    return `${defaultCountryCode}${digits}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return digits;
  }
  return null;
}

/**
 * Validates a GBP Website or Book Online / Order link:
 * HTTPS canonical URL, never wa.me/messaging URLs, never link shorteners.
 */
function validateGbpActionUrl(rawUrl) {
  const normalized = validateNoShorteners(rawUrl);
  const parsed = new URL(normalized);
  if (parsed.protocol !== "https:") {
    throw makeValidationError("GBP Booking/Website URLs must use HTTPS.", "INVALID_GBP_ACTION_URL");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "wa.me" ||
    host === "api.whatsapp.com" ||
    host.endsWith(".whatsapp.com") ||
    host === "t.me"
  ) {
    throw makeValidationError(
      "Google Business Profile policy rejects messaging links (wa.me) in Website or Booking/Order fields. Use your /x/:slug storefront URL.",
      "INVALID_GBP_ACTION_URL"
    );
  }
  return parsed.toString();
}

/**
 * Validates a Google Review Booster URL saved in tenant settings.
 */
function validateGoogleReviewUrl(rawUrl) {
  const clean = String(rawUrl || "").trim();
  if (!clean) {
    throw makeValidationError("Google Review URL is required when Review Booster is enabled.", "INVALID_GOOGLE_REVIEW_URL");
  }
  const normalized = validateNoShorteners(clean, { allowGoogleReviewDomains: true });
  const parsed = new URL(normalized);
  if (parsed.protocol !== "https:") {
    throw makeValidationError("Google Review URL must start with https://.", "INVALID_GOOGLE_REVIEW_URL");
  }
  return parsed.toString();
}

function getTenantSettingValue(tenantId, key, defaultValue = null) {
  try {
    const row = db.prepare(`
      SELECT setting_value FROM tenant_settings
      WHERE tenant_id = ? AND setting_key = ?
      LIMIT 1
    `).get(Number(tenantId) || 1, key);
    return row ? row.setting_value : defaultValue;
  } catch (_) {
    return defaultValue;
  }
}

function setTenantSettingValue(tenantId, key, value) {
  const numericTenantId = Number(tenantId) || 1;
  db.prepare(`
    INSERT INTO tenant_settings (tenant_id, setting_key, setting_value)
    VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE
      setting_value = VALUES(setting_value),
      updated_at = CURRENT_TIMESTAMP
  `).run(numericTenantId, key, value === null || value === undefined ? "" : String(value));
}

function getReviewBoosterSettings(tenantId) {
  const numericTenantId = Number(tenantId) || 1;
  const googleReviewUrl = String(getTenantSettingValue(numericTenantId, "google_review_url", "") || "").trim();
  const enabledRaw = String(getTenantSettingValue(numericTenantId, "review_booster_enabled", "0") || "0").trim();
  const delayRaw = Number(getTenantSettingValue(numericTenantId, "review_delay_hours", "24") || 24);
  const templateName = String(getTenantSettingValue(numericTenantId, "review_template_name", "") || "").trim();

  return {
    google_review_url: googleReviewUrl,
    review_booster_enabled: enabledRaw === "1" || enabledRaw.toLowerCase() === "true",
    review_delay_hours: Number.isFinite(delayRaw) && delayRaw >= 1 && delayRaw <= 720 ? Math.round(delayRaw) : 24,
    review_template_name: templateName || null
  };
}

function updateReviewBoosterSettings(tenantId, payload = {}, actorUserId = "owner") {
  const numericTenantId = Number(tenantId) || 1;
  const current = getReviewBoosterSettings(numericTenantId);

  const enabled = payload.review_booster_enabled !== undefined
    ? Boolean(payload.review_booster_enabled === true || payload.review_booster_enabled === 1 || payload.review_booster_enabled === "1" || payload.review_booster_enabled === "true")
    : current.review_booster_enabled;

  const rawUrl = payload.google_review_url !== undefined
    ? String(payload.google_review_url || "").trim()
    : current.google_review_url;

  if (enabled || rawUrl) {
    if (rawUrl) {
      validateGoogleReviewUrl(rawUrl);
    } else if (enabled) {
      throw makeValidationError("Google Review URL is required before enabling Automated Review Booster.", "INVALID_GOOGLE_REVIEW_URL");
    }
  }

  let delayHours = current.review_delay_hours;
  if (payload.review_delay_hours !== undefined && payload.review_delay_hours !== null && payload.review_delay_hours !== "") {
    const parsedDelay = Number(payload.review_delay_hours);
    if (!Number.isFinite(parsedDelay) || parsedDelay < 1 || parsedDelay > 720) {
      throw makeValidationError("Review delay hours must be between 1 and 720 hours.", "INVALID_REVIEW_DELAY");
    }
    delayHours = Math.round(parsedDelay);
  }

  const templateName = payload.review_template_name !== undefined
    ? String(payload.review_template_name || "").trim()
    : (current.review_template_name || "");

  setTenantSettingValue(numericTenantId, "google_review_url", rawUrl);
  setTenantSettingValue(numericTenantId, "review_booster_enabled", enabled ? "1" : "0");
  setTenantSettingValue(numericTenantId, "review_delay_hours", String(delayHours));
  setTenantSettingValue(numericTenantId, "review_template_name", templateName);

  try {
    db.prepare(`
      INSERT INTO audit_logs (tenant_id, user_id, action, entity_type, entity_id, details, metadata_json)
      VALUES (?, ?, 'REVIEW_BOOSTER_SETTINGS_UPDATED', 'tenant_settings', ?, ?, ?)
    `).run(
      numericTenantId,
      String(actorUserId || "owner"),
      String(numericTenantId),
      `Updated Google Review Booster (${enabled ? "ENABLED" : "DISABLED"}, delay ${delayHours}h)`,
      JSON.stringify({ review_booster_enabled: enabled, review_delay_hours: delayHours, has_url: Boolean(rawUrl) })
    );
  } catch (_) {}

  return getReviewBoosterSettings(numericTenantId);
}

export {
  SHORTENER_DOMAINS,
  validateNoShorteners,
  validateWaMePhoneInput,
  normalizePhoneToE164Digits,
  validateGbpActionUrl,
  validateGoogleReviewUrl,
  getTenantSettingValue,
  setTenantSettingValue,
  getReviewBoosterSettings,
  updateReviewBoosterSettings
};

export default {
  SHORTENER_DOMAINS,
  validateNoShorteners,
  validateWaMePhoneInput,
  normalizePhoneToE164Digits,
  validateGbpActionUrl,
  validateGoogleReviewUrl,
  getTenantSettingValue,
  setTenantSettingValue,
  getReviewBoosterSettings,
  updateReviewBoosterSettings
};
