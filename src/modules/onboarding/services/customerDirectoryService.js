/**
 * Platform-Admin Customer Directory & Account Creation Service
 * Strictly scoped for Survya platform administrators via requireAdmin + platform.customers.* checks.
 */
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import {
  db,
  entitlementService,
  writeAuditLog
} from "../../../shared/index.js";
import { domainProfileService } from "../../auth-tenants/index.js";
import { crmPipelineService } from "../../crm-inbox/index.js";
import { sanitizeForAuditLog } from "./sourcePolicyService.js";

function slugifyTenant(text) {
  const base = String(text || "customer")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return base || "customer-workspace";
}

function generateUniqueTenantSlug(baseName) {
  const base = slugifyTenant(baseName);
  let candidate = base;
  let counter = 1;
  while (db.prepare("SELECT id FROM tenants WHERE slug = ?").get(candidate)) {
    candidate = `${base}-${counter++}`;
  }
  return candidate;
}

/**
 * Computes honest WhatsApp configuration readiness status for a tenant,
 * strictly separating public phone numbers from verified WABA lines.
 */
export function getWhatsAppConfigStatus(tenantId) {
  const tid = Number(tenantId);
  const lines = db.prepare(`
    SELECT id, display_name, phone_number, phone_number_id, waba_id, status, quality_rating,
           is_default, last_verified_at,
           CASE WHEN COALESCE(access_token_enc, access_token) IS NOT NULL AND COALESCE(access_token_enc, access_token) != '' THEN 1 ELSE 0 END as has_token
    FROM waba_phone_numbers
    WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
    ORDER BY is_default DESC, created_at ASC
  `).all(tid);

  if (!lines || lines.length === 0) {
    const storePhone = db.prepare(`
      SELECT support_phone FROM ecom_stores WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1
    `).get(tid)?.support_phone || null;
    const propPhone = db.prepare(`
      SELECT phone FROM properties WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1
    `).get(tid)?.phone || null;

    return {
      status: storePhone || propPhone ? "CONFIGURATION_REQUIRED" : "NOT_CONFIGURED",
      label: storePhone || propPhone ? "Configuration required (Public phone is not a WABA line)" : "Not configured",
      publicContactPhone: storePhone || propPhone || null,
      connectedLinesCount: 0,
      hasVerifiedWaba: false,
      lines: []
    };
  }

  const activeLine = lines.find((l) => ["VERIFIED", "CONNECTED", "REGISTERED"].includes(String(l.status || "").toUpperCase()));
  const pendingLine = lines.find((l) => String(l.status || "").toUpperCase() === "PENDING");
  const failedLine = lines.find((l) => ["DISCONNECTED", "FAILED", "ERROR"].includes(String(l.status || "").toUpperCase()));

  let status = "VERIFICATION_REQUIRED";
  let label = "Verification required";
  if (activeLine && activeLine.has_token && activeLine.phone_number_id) {
    status = "CONNECTED";
    label = "Connected";
  } else if (activeLine) {
    status = "READY_FOR_TEST";
    label = "Ready for authorized testing";
  } else if (pendingLine) {
    status = "CONNECTION_PENDING";
    label = "Connection pending";
  } else if (failedLine) {
    status = "CONNECTION_FAILED";
    label = "Connection failed";
  }

  return {
    status,
    label,
    connectedLinesCount: lines.length,
    hasVerifiedWaba: Boolean(activeLine && activeLine.has_token && activeLine.phone_number_id),
    lines: lines.map((l) => ({
      id: l.id,
      displayName: l.display_name,
      phoneNumber: l.phone_number,
      phoneNumberId: l.phone_number_id,
      status: l.status,
      isDefault: Boolean(l.is_default),
      hasToken: Boolean(l.has_token)
    }))
  };
}

/**
 * Lists all customer workspaces (excluding soft-deleted tenants) for Platform Admins.
 */
export function listCustomers({ search = "", domain = "ALL", onboardingStatus = "ALL", status = "ALL" } = {}) {
  let sql = `
    SELECT t.*
    FROM tenants t
    WHERE COALESCE(t.delete_status, 0) = 0
  `;
  const params = [];

  if (domain && domain !== "ALL") {
    sql += " AND UPPER(COALESCE(t.primary_domain, 'HOSPITALITY')) = ?";
    params.push(String(domain).toUpperCase());
  }
  if (onboardingStatus && onboardingStatus !== "ALL") {
    sql += " AND UPPER(COALESCE(t.onboarding_status, 'NOT_STARTED')) = ?";
    params.push(String(onboardingStatus).toUpperCase());
  }
  if (status && status !== "ALL") {
    sql += " AND UPPER(COALESCE(t.status, 'ACTIVE')) = ?";
    params.push(String(status).toUpperCase());
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim().toLowerCase()}%`;
    sql += ` AND (LOWER(t.name) LIKE ? OR LOWER(t.slug) LIKE ? OR LOWER(COALESCE(t.primary_contact_email, '')) LIKE ? OR COALESCE(t.primary_contact_phone, '') LIKE ?)`;
    params.push(q, q, q, q);
  }
  sql += " ORDER BY t.id DESC";

  const rows = db.prepare(sql).all(...params);
  return rows.map((t) => {
    const owner = db.prepare(`
      SELECT u.id, u.name, u.email, u.phone, u.status, m.role as membership_role
      FROM tenant_user_memberships m
      JOIN users u ON u.id = m.user_id
      WHERE m.tenant_id = ? AND COALESCE(u.delete_status, 0) = 0
      ORDER BY CASE WHEN UPPER(m.role) IN ('OWNER','TENANT_ADMIN','ADMIN') THEN 0 ELSE 1 END, m.id ASC
      LIMIT 1
    `).get(t.id) || db.prepare(`
      SELECT id, name, email, phone, status, 'OWNER' as membership_role
      FROM users WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY created_at ASC LIMIT 1
    `).get(t.id);

    const activeSetup = db.prepare(`
      SELECT id, status, readiness_state, readiness_score, business_domain, updated_at, published_at
      FROM customer_setup_sessions
      WHERE tenant_id = ?
      ORDER BY id DESC LIMIT 1
    `).get(t.id);

    const waStatus = getWhatsAppConfigStatus(t.id);
    const domainAccess = domainProfileService.getTenantDomainAccess(t, { isPlatformAdmin: true });

    return {
      tenantId: Number(t.id),
      customerId: Number(t.id),
      businessName: t.name,
      slug: t.slug,
      status: t.status || "ACTIVE",
      planCode: t.plan_code || "TRIAL",
      subscriptionStatus: t.subscription_status || "TRIALING",
      primaryDomain: domainAccess.primaryDomain,
      allowedDomains: domainAccess.allowedDomains,
      onboardingStatus: t.onboarding_status || "NOT_STARTED",
      onboardingUpdatedAt: t.onboarding_updated_at || t.updated_at,
      owner: owner || null,
      whatsappStatus: waStatus.status,
      whatsappLabel: waStatus.label,
      connectedLinesCount: waStatus.connectedLinesCount,
      activeSetup: activeSetup || null,
      createdAt: t.created_at
    };
  });
}

/**
 * Returns comprehensive Customer Account Details + Business Setup context for one customer tenant.
 */
export function getCustomerDetail(customerId) {
  const tid = Number(customerId);
  if (!Number.isInteger(tid) || tid <= 0) {
    const err = new Error("Invalid customerId.");
    err.statusCode = 400;
    throw err;
  }

  const tenant = db.prepare(`
    SELECT * FROM tenants WHERE id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1
  `).get(tid);
  if (!tenant) {
    const err = new Error(`Customer #${tid} not found.`);
    err.statusCode = 404;
    throw err;
  }

  const owner = db.prepare(`
    SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.last_login_at, m.role as workspace_role
    FROM users u
    LEFT JOIN tenant_user_memberships m ON m.user_id = u.id AND m.tenant_id = ?
    WHERE (u.tenant_id = ? OR m.tenant_id = ?) AND COALESCE(u.delete_status, 0) = 0
    ORDER BY CASE WHEN UPPER(COALESCE(m.role, '')) IN ('OWNER','TENANT_ADMIN','ADMIN') THEN 0 ELSE 1 END, u.created_at ASC
    LIMIT 1
  `).get(tid, tid, tid);

  const entitlements = entitlementService.getTenantEntitlements(tid, { isPlatformAdmin: false });
  const domainAccess = domainProfileService.getTenantDomainAccess(tenant, { isPlatformAdmin: false });
  const whatsappStatus = getWhatsAppConfigStatus(tid);

  const ecomStore = db.prepare(`
    SELECT id, store_slug, store_name, currency, state_code, state_name, onboarding_status, is_active, updated_at
    FROM ecom_stores WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id ASC LIMIT 1
  `).get(tid);

  const hospProperty = db.prepare(`
    SELECT id, name, city, state, country, property_type, publication_status, updated_at
    FROM properties WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id ASC LIMIT 1
  `).get(tid);

  const productCount = Number(db.prepare("SELECT COUNT(*) as c FROM catalog_items WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(tid)?.c || 0);
  const variantCount = Number(db.prepare("SELECT COUNT(*) as c FROM ecom_product_variants WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(tid)?.c || 0);
  const roomTypeCount = Number(db.prepare("SELECT COUNT(*) as c FROM room_types WHERE tenant_id = ? AND COALESCE(active, 1) = 1").get(tid)?.c || 0);
  const flowCount = Number(db.prepare("SELECT COUNT(*) as c FROM conversation_flows WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(tid)?.c || 0);
  const publishedFlowCount = Number(db.prepare("SELECT COUNT(*) as c FROM conversation_flows WHERE tenant_id = ? AND status = 'PUBLISHED' AND COALESCE(delete_status, 0) = 0").get(tid)?.c || 0);
  const expCount = Number(db.prepare("SELECT COUNT(*) as c FROM inapp_experiences WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(tid)?.c || 0);
  const publishedExpCount = Number(db.prepare("SELECT COUNT(*) as c FROM inapp_experiences WHERE tenant_id = ? AND status = 'PUBLISHED' AND COALESCE(delete_status, 0) = 0").get(tid)?.c || 0);

  const setupSessions = db.prepare(`
    SELECT * FROM customer_setup_sessions WHERE tenant_id = ? ORDER BY id DESC LIMIT 10
  `).all(tid);

  const activeSetup = setupSessions[0] || null;
  const setupHistory = db.prepare(`
    SELECT id, job_kind, operation_mode, import_mode, status, progress_current, progress_total,
           estimated_cost_usd, duration_ms, error_code, error_message, committed_at, created_by, created_at
    FROM business_import_jobs
    WHERE tenant_id = ?
    ORDER BY id DESC LIMIT 20
  `).all(tid);

  return {
    customerId: tid,
    tenantId: tid,
    businessName: tenant.name,
    slug: tenant.slug,
    status: tenant.status || "ACTIVE",
    planCode: tenant.plan_code || "TRIAL",
    subscriptionStatus: tenant.subscription_status || "TRIALING",
    trialEndsAt: tenant.trial_ends_at || null,
    primaryDomain: domainAccess.primaryDomain,
    allowedDomains: domainAccess.allowedDomains,
    enabledModules: entitlements.modules,
    onboardingStatus: tenant.onboarding_status || "NOT_STARTED",
    lastConfigurationUpdate: tenant.onboarding_updated_at || activeSetup?.updated_at || tenant.updated_at,
    primaryActionLabel: activeSetup || ecomStore || hospProperty ? "Manage business setup" : "Setup business",
    location: hospProperty
      ? [hospProperty.city, hospProperty.state].filter(Boolean).join(", ")
      : (ecomStore?.state_name || "India"),
    owner: owner || {
      name: tenant.name,
      email: tenant.primary_contact_email || null,
      phone: tenant.primary_contact_phone || null
    },
    whatsappStatus,
    businessSummary: {
      ecomStore: ecomStore || null,
      hospProperty: hospProperty || null,
      productCount,
      variantCount,
      roomTypeCount,
      flowCount,
      publishedFlowCount,
      experienceCount: expCount,
      publishedExperienceCount: publishedExpCount
    },
    activeSetup,
    setupSessions,
    setupHistory
  };
}

/**
 * Platform-Admin Customer & Isolated Tenant Creation
 * Creates a clean tenant + OWNER user + membership WITHOUT fabricating sample catalogs or publishing anything.
 */
export async function createCustomerAccount({
  businessName,
  ownerName,
  ownerEmail,
  ownerPhone = null,
  password,
  domain = "RETAIL_ECOM",
  secondaryDomains = [],
  planCode = "STARTER",
  timezone = "Asia/Kolkata"
} = {}, adminUser = null, ipAddress = null) {
  const cleanBizName = String(businessName || ownerName || "").trim();
  const cleanOwnerName = String(ownerName || businessName || "").trim();
  const cleanEmail = String(ownerEmail || "").trim().toLowerCase();
  const cleanPhone = ownerPhone ? String(ownerPhone).trim() : null;

  if (!cleanBizName || !cleanOwnerName || !cleanEmail || !password) {
    const err = new Error("businessName, ownerName, ownerEmail, and password are required.");
    err.statusCode = 400;
    throw err;
  }

  const normalizedDomain = domainProfileService.normalizeDomainCode(domain, null);
  if (!normalizedDomain) {
    const err = new Error(`Unsupported business domain '${domain}'.`);
    err.statusCode = 400;
    throw err;
  }

  const existingUser = db.prepare("SELECT id, delete_status FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1").get(cleanEmail);
  if (existingUser) {
    const err = new Error(
      existingUser.delete_status === 1
        ? "An account with this email is in the Recycle Bin."
        : "Email is already registered to an existing user."
    );
    err.statusCode = 409;
    throw err;
  }

  const allowedList = [
    normalizedDomain,
    ...(Array.isArray(secondaryDomains) ? secondaryDomains.map((d) => domainProfileService.normalizeDomainCode(d, null)).filter(Boolean) : [])
  ];
  const uniqueAllowed = [...new Set(allowedList)];
  const safePlan = ["TRIAL", "STARTER", "GROWTH", "ENTERPRISE"].includes(String(planCode).toUpperCase())
    ? String(planCode).toUpperCase()
    : "STARTER";

  const userId = crypto.randomUUID();
  const passwordHash = await bcrypt.hash(String(password), 10);
  const tenantSlug = generateUniqueTenantSlug(cleanBizName);

  let tenantId;
  db.exec("BEGIN;");
  try {
    const tIns = db.prepare(`
      INSERT INTO tenants (
        name, slug, status, plan_code, primary_domain, allowed_domains_json,
        subscription_status, onboarding_status, primary_contact_phone, primary_contact_email,
        timezone, active_status, delete_status, created_at, updated_at
      ) VALUES (?, ?, 'ACTIVE', ?, ?, ?, 'ACTIVE', 'NOT_STARTED', ?, ?, ?, 1, 0, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `).run(
      cleanBizName,
      tenantSlug,
      safePlan,
      normalizedDomain,
      JSON.stringify(uniqueAllowed),
      cleanPhone,
      cleanEmail,
      timezone || "Asia/Kolkata"
    );
    tenantId = Number(tIns.lastInsertRowid);

    db.prepare(`
      INSERT INTO users (
        id, name, email, phone, password_hash, role, status, tenant_id, active_status, delete_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'USER', 'ACTIVE', ?, 1, 0, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `).run(userId, cleanOwnerName, cleanEmail, cleanPhone, passwordHash, tenantId);

    db.prepare(`
      INSERT INTO tenant_user_memberships (user_id, tenant_id, role)
      VALUES (?, ?, 'OWNER')
    `).run(userId, tenantId);

    db.exec("COMMIT;");
  } catch (err) {
    try { db.exec("ROLLBACK;"); } catch (_) {}
    throw err;
  }

  try {
    crmPipelineService.ensureDefaultPipelines(tenantId);
  } catch (_) {}

  writeAuditLog(db, {
    tenantId,
    actorUserId: adminUser?.id || null,
    action: "PLATFORM_CREATE_CUSTOMER",
    entityType: "TENANT",
    entityId: tenantId,
    metadata: sanitizeForAuditLog({
      businessName: cleanBizName,
      domain: normalizedDomain,
      planCode: safePlan,
      ownerEmail: cleanEmail
    }),
    ipAddress
  });

  return getCustomerDetail(tenantId);
}

export default {
  listCustomers,
  getCustomerDetail,
  createCustomerAccount,
  getWhatsAppConfigStatus
};
