import { db } from "../db/database.js";
import { getBusinessTypeProfile, normalizeBusinessTypeCode } from "./businessTypeRegistry.js";

const PLAN_MODULE_DEFAULTS = Object.freeze({
  TRIAL: {
    ecom_store: { enabled: true, quota: 1 },
    ecom_catalog_variants: { enabled: true, quota: 100 },
    ecom_inventory: { enabled: true, quota: 1 }, // max 1 warehouse on trial
    ecom_procurement: { enabled: true, quota: 25 },
    ecom_orders_shipments: { enabled: true, quota: 200 },
    ecom_returns_refunds: { enabled: true, quota: null },
    ecom_promotions: { enabled: true, quota: 10 },
    ecom_finance_bi: { enabled: true, quota: null },
    ecom_workflows: { enabled: true, quota: 5 }
  },
  STARTER: {
    ecom_store: { enabled: true, quota: 1 },
    ecom_catalog_variants: { enabled: true, quota: 500 },
    ecom_inventory: { enabled: true, quota: 2 },
    ecom_procurement: { enabled: true, quota: 100 },
    ecom_orders_shipments: { enabled: true, quota: 2000 },
    ecom_returns_refunds: { enabled: true, quota: null },
    ecom_promotions: { enabled: true, quota: 25 },
    ecom_finance_bi: { enabled: true, quota: null },
    ecom_workflows: { enabled: true, quota: 15 }
  },
  GROWTH: {
    ecom_store: { enabled: true, quota: 5 },
    ecom_catalog_variants: { enabled: true, quota: 5000 },
    ecom_inventory: { enabled: true, quota: 10 },
    ecom_procurement: { enabled: true, quota: null },
    ecom_orders_shipments: { enabled: true, quota: null },
    ecom_returns_refunds: { enabled: true, quota: null },
    ecom_promotions: { enabled: true, quota: null },
    ecom_finance_bi: { enabled: true, quota: null },
    ecom_workflows: { enabled: true, quota: null }
  },
  ENTERPRISE: {
    ecom_store: { enabled: true, quota: null },
    ecom_catalog_variants: { enabled: true, quota: null },
    ecom_inventory: { enabled: true, quota: null },
    ecom_procurement: { enabled: true, quota: null },
    ecom_orders_shipments: { enabled: true, quota: null },
    ecom_returns_refunds: { enabled: true, quota: null },
    ecom_promotions: { enabled: true, quota: null },
    ecom_finance_bi: { enabled: true, quota: null },
    ecom_workflows: { enabled: true, quota: null }
  }
});

function parseJsonSafe(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw;
  try { return JSON.parse(raw); } catch (_) { return fallback; }
}

/**
 * Resolves effective module entitlements for a tenant, merging plan defaults
 * with DB overrides in `tenant_module_entitlements` and tenant domain capabilities.
 */
function getTenantEntitlements(tenantId = 1, { isPlatformAdmin = false } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  let tenantRow = null;
  try {
    tenantRow = db.prepare(`
      SELECT id, name, plan_code, subscription_status, primary_domain, allowed_domains_json
      FROM tenants
      WHERE id = ? AND COALESCE(delete_status, 0) = 0
    `).get(numericTenantId);
  } catch (_) {}

  const planCode = isPlatformAdmin
    ? "ENTERPRISE"
    : String(tenantRow?.plan_code || "STARTER").toUpperCase();
  const basePlan = PLAN_MODULE_DEFAULTS[planCode] || PLAN_MODULE_DEFAULTS.STARTER;

  const primaryDomain = normalizeBusinessTypeCode(tenantRow?.primary_domain || "HOSPITALITY");
  let allowedDomains = parseJsonSafe(tenantRow?.allowed_domains_json, null);
  if (!Array.isArray(allowedDomains) || allowedDomains.length === 0) {
    allowedDomains = [primaryDomain];
  } else {
    allowedDomains = allowedDomains.map(normalizeBusinessTypeCode);
  }

  const modules = {};
  for (const [modCode, spec] of Object.entries(basePlan)) {
    modules[modCode] = {
      enabled: Boolean(spec.enabled),
      quotaLimit: spec.quota,
      source: `PLAN:${planCode}`
    };
  }

  // Apply explicit DB overrides (can enable OR disable per tenant)
  try {
    const overrides = db.prepare(`
      SELECT module_code, is_enabled, quota_limit, config_json
      FROM tenant_module_entitlements
      WHERE tenant_id = ?
    `).all(numericTenantId);
    for (const row of overrides) {
      modules[row.module_code] = {
        enabled: isPlatformAdmin ? true : Number(row.is_enabled) === 1,
        quotaLimit: row.quota_limit !== null && row.quota_limit !== undefined ? Number(row.quota_limit) : null,
        config: parseJsonSafe(row.config_json, {}),
        source: "OVERRIDE"
      };
    }
  } catch (_) {}

  return {
    tenantId: numericTenantId,
    planCode,
    primaryDomain,
    allowedDomains,
    activeCapabilities: getBusinessTypeProfile(primaryDomain),
    modules
  };
}

function setTenantModuleEntitlement(tenantId, moduleCode, { isEnabled = true, quotaLimit = null, config = null, updatedBy = "system" } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const cleanCode = String(moduleCode || "").trim();
  if (!cleanCode) throw new Error("moduleCode is required");

  db.prepare(`
    INSERT INTO tenant_module_entitlements (tenant_id, module_code, is_enabled, quota_limit, config_json, updated_by)
    VALUES (?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      is_enabled = VALUES(is_enabled),
      quota_limit = VALUES(quota_limit),
      config_json = VALUES(config_json),
      updated_by = VALUES(updated_by)
  `).run(
    numericTenantId,
    cleanCode,
    isEnabled ? 1 : 0,
    quotaLimit !== null && quotaLimit !== undefined ? Number(quotaLimit) : null,
    config ? JSON.stringify(config) : null,
    String(updatedBy || "system")
  );

  return getTenantEntitlements(numericTenantId);
}

function assertModuleEntitled(tenantId, moduleCode, options = {}) {
  const snapshot = getTenantEntitlements(tenantId, options);
  if (options?.isPlatformAdmin) return snapshot;
  const cleanCode = String(moduleCode || "").trim();
  const entry = snapshot.modules[cleanCode];
  if (!entry || !entry.enabled) {
    const err = new Error(`Module '${cleanCode || "unknown"}' is not enabled for your current workspace plan (${snapshot.planCode}).`);
    err.statusCode = 403;
    err.code = "MODULE_NOT_ENTITLED";
    throw err;
  }
  return snapshot;
}

/**
 * Express middleware enforcing tenant module entitlement.
 */
function requireModuleEntitlement(moduleCode) {
  return (req, res, next) => {
    try {
      const tenantId = Number(req.user?.tenant_id || 1);
      const isPlatformAdmin = Boolean(req.user?.is_platform_admin);
      req.tenantEntitlements = assertModuleEntitled(tenantId, moduleCode, { isPlatformAdmin });
      return next();
    } catch (err) {
      return res.status(err.statusCode || 403).json({
        success: false,
        code: err.code || "MODULE_NOT_ENTITLED",
        message: err.message
      });
    }
  };
}

export {
  PLAN_MODULE_DEFAULTS,
  getTenantEntitlements,
  setTenantModuleEntitlement,
  assertModuleEntitled,
  requireModuleEntitlement
};
export default {
  PLAN_MODULE_DEFAULTS,
  getTenantEntitlements,
  setTenantModuleEntitlement,
  assertModuleEntitled,
  requireModuleEntitlement
};
