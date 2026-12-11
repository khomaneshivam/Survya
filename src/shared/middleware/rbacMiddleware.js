/**
 * Fine-grained Permission & Role-Based Access Control (RBAC) Middleware.
 * Covers all 9 E-Commerce + Workspace roles while preserving backward compatibility
 * with existing ADMIN / AGENCY_ADMIN / USER / AGENT workspace memberships.
 */

const PERMISSIONS = Object.freeze({
  STORE_READ: "ecom.store.read",
  STORE_WRITE: "ecom.store.write",
  CATALOG_READ: "ecom.catalog.read",
  CATALOG_WRITE: "ecom.catalog.write",
  INVENTORY_READ: "ecom.inventory.read",
  INVENTORY_WRITE: "ecom.inventory.write",
  PROCUREMENT_READ: "ecom.procurement.read",
  PROCUREMENT_WRITE: "ecom.procurement.write",
  ORDERS_READ: "ecom.orders.read",
  ORDERS_WRITE: "ecom.orders.write",
  ORDERS_FULFILL: "ecom.orders.fulfill",
  RETURNS_READ: "ecom.returns.read",
  RETURNS_WRITE: "ecom.returns.write",
  RETURNS_REFUND: "ecom.returns.refund",
  PROMOTIONS_WRITE: "ecom.promotions.write",
  FINANCE_READ: "ecom.finance.read",
  FINANCE_WRITE: "ecom.finance.write",
  REPORTS_READ: "ecom.reports.read",
  PAYMENTS_MANAGE: "ecom.payments.manage",
  TEAM_MANAGE: "workspace.team.manage",
  MANAGE_TEAM: "manage_team",
  MANAGE_FORMS: "manage_forms",
  MANAGE_WORKFLOWS: "manage_workflows",
  MANAGE_ENQUIRIES: "manage_enquiries",
  VIEW_AUDIT_LOGS: "view_audit_logs",
  SEND_BROADCASTS: "send_broadcasts"
});

const PLATFORM_PERMISSIONS = Object.freeze({
  CUSTOMERS_READ: "platform.customers.read",
  CUSTOMERS_SETUP: "platform.customers.setup",
  CUSTOMERS_IMPORT: "platform.customers.import",
  CUSTOMERS_IMPORT_APPLY: "platform.customers.import.apply",
  CUSTOMERS_SETUP_PUBLISH: "platform.customers.setup.publish",
  CUSTOMERS_SETUP_ROLLBACK: "platform.customers.setup.rollback",
  CUSTOMERS_SETUP_AUDIT: "platform.customers.setup.audit"
});

const ALL_PLATFORM_PERMS = Object.values(PLATFORM_PERMISSIONS);

const ALL_PERMS = Object.values(PERMISSIONS);

const TENANT_ADMIN_PERMS = ALL_PERMS;

const MANAGER_PERMS = [
  PERMISSIONS.STORE_READ,
  PERMISSIONS.STORE_WRITE,
  PERMISSIONS.CATALOG_READ,
  PERMISSIONS.CATALOG_WRITE,
  PERMISSIONS.INVENTORY_READ,
  PERMISSIONS.INVENTORY_WRITE,
  PERMISSIONS.PROCUREMENT_READ,
  PERMISSIONS.PROCUREMENT_WRITE,
  PERMISSIONS.ORDERS_READ,
  PERMISSIONS.ORDERS_WRITE,
  PERMISSIONS.ORDERS_FULFILL,
  PERMISSIONS.RETURNS_READ,
  PERMISSIONS.RETURNS_WRITE,
  PERMISSIONS.PROMOTIONS_WRITE,
  PERMISSIONS.FINANCE_READ,
  PERMISSIONS.REPORTS_READ,
  PERMISSIONS.MANAGE_FORMS,
  PERMISSIONS.MANAGE_WORKFLOWS,
  PERMISSIONS.MANAGE_ENQUIRIES,
  PERMISSIONS.SEND_BROADCASTS
];

const AGENT_PERMS = [
  PERMISSIONS.STORE_READ,
  PERMISSIONS.CATALOG_READ,
  PERMISSIONS.INVENTORY_READ,
  PERMISSIONS.ORDERS_READ,
  PERMISSIONS.ORDERS_WRITE,
  PERMISSIONS.RETURNS_READ,
  PERMISSIONS.REPORTS_READ,
  PERMISSIONS.MANAGE_ENQUIRIES
];

const ROLE_PERMISSION_MATRIX = Object.freeze({
  OWNER: TENANT_ADMIN_PERMS,
  ADMIN: TENANT_ADMIN_PERMS,
  TENANT_ADMIN: TENANT_ADMIN_PERMS,
  AGENCY_ADMIN: TENANT_ADMIN_PERMS,
  MANAGER: MANAGER_PERMS,
  STORE_MANAGER: ALL_PERMS.filter((p) =>
    p !== PERMISSIONS.PAYMENTS_MANAGE &&
    p !== PERMISSIONS.TEAM_MANAGE &&
    p !== PERMISSIONS.MANAGE_TEAM &&
    p !== PERMISSIONS.VIEW_AUDIT_LOGS
  ),
  INVENTORY_MANAGER: [
    PERMISSIONS.STORE_READ,
    PERMISSIONS.CATALOG_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_WRITE,
    PERMISSIONS.PROCUREMENT_READ,
    PERMISSIONS.PROCUREMENT_WRITE,
    PERMISSIONS.ORDERS_READ,
    PERMISSIONS.RETURNS_READ,
    PERMISSIONS.REPORTS_READ
  ],
  PURCHASING_MANAGER: [
    PERMISSIONS.STORE_READ,
    PERMISSIONS.CATALOG_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.PROCUREMENT_READ,
    PERMISSIONS.PROCUREMENT_WRITE,
    PERMISSIONS.FINANCE_READ,
    PERMISSIONS.REPORTS_READ
  ],
  SALES_AGENT: AGENT_PERMS,
  USER: AGENT_PERMS,
  AGENT: AGENT_PERMS,
  FULFILLMENT_OPERATOR: [
    PERMISSIONS.STORE_READ,
    PERMISSIONS.CATALOG_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_WRITE,
    PERMISSIONS.ORDERS_READ,
    PERMISSIONS.ORDERS_FULFILL,
    PERMISSIONS.RETURNS_READ,
    PERMISSIONS.RETURNS_WRITE
  ],
  CUSTOMER_SUPPORT: [
    PERMISSIONS.STORE_READ,
    PERMISSIONS.CATALOG_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.ORDERS_READ,
    PERMISSIONS.RETURNS_READ,
    PERMISSIONS.RETURNS_WRITE,
    PERMISSIONS.MANAGE_ENQUIRIES
  ],
  ACCOUNTANT: [
    PERMISSIONS.STORE_READ,
    PERMISSIONS.CATALOG_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.PROCUREMENT_READ,
    PERMISSIONS.ORDERS_READ,
    PERMISSIONS.RETURNS_READ,
    PERMISSIONS.FINANCE_READ,
    PERMISSIONS.FINANCE_WRITE,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.VIEW_AUDIT_LOGS
  ],
  READ_ONLY_VIEWER: [
    PERMISSIONS.STORE_READ,
    PERMISSIONS.CATALOG_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.PROCUREMENT_READ,
    PERMISSIONS.ORDERS_READ,
    PERMISSIONS.RETURNS_READ,
    PERMISSIONS.FINANCE_READ,
    PERMISSIONS.REPORTS_READ
  ]
});

function resolvePermissionsForUser(user, overrides = null) {
  if (!user) return [];
  if (user.is_platform_admin || user.role === "SUPER_ADMIN") {
    return [...ALL_PERMS];
  }
  const wsRole = String(user.workspace_role || (user.role === "ADMIN" ? "OWNER" : "USER")).toUpperCase();
  const base = new Set(ROLE_PERMISSION_MATRIX[wsRole] || ROLE_PERMISSION_MATRIX.USER);

  if (overrides && typeof overrides === "object") {
    if (Array.isArray(overrides.grant)) {
      for (const p of overrides.grant) base.add(String(p));
    }
    if (Array.isArray(overrides.revoke)) {
      for (const p of overrides.revoke) base.delete(String(p));
    }
    // Also support boolean flag maps like { manage_forms: true, send_broadcasts: false }
    for (const [key, val] of Object.entries(overrides)) {
      if (key === "grant" || key === "revoke") continue;
      if (val === true) base.add(String(key));
      else if (val === false) base.delete(String(key));
    }
  }
  if (base.has(PERMISSIONS.MANAGE_TEAM)) base.add(PERMISSIONS.TEAM_MANAGE);
  if (base.has(PERMISSIONS.TEAM_MANAGE)) base.add(PERMISSIONS.MANAGE_TEAM);
  return Array.from(base);
}

function userHasPermission(user, requiredPerm) {
  if (!user) return false;
  if (user.is_platform_admin || user.role === "SUPER_ADMIN") return true;
  const perms = Array.isArray(user.permissions) ? user.permissions : resolvePermissionsForUser(user);
  if (perms.includes(requiredPerm)) return true;
  if (requiredPerm === PERMISSIONS.TEAM_MANAGE && perms.includes(PERMISSIONS.MANAGE_TEAM)) return true;
  if (requiredPerm === PERMISSIONS.MANAGE_TEAM && perms.includes(PERMISSIONS.TEAM_MANAGE)) return true;
  return false;
}

/**
 * Express middleware enforcing a single permission or any-of array of permissions.
 */
function requirePermission(required) {
  const requiredList = Array.isArray(required) ? required : [required];
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required."
      });
    }
    const allowed = requiredList.some((perm) => userHasPermission(req.user, perm));
    if (!allowed) {
      return res.status(403).json({
        success: false,
        code: "FORBIDDEN_PERMISSION",
        message: `Insufficient role permission. Required: ${requiredList.join(" or ")}`
      });
    }
    return next();
  };
}

/**
 * Express middleware enforcing workspace or platform role membership.
 * Treats TENANT_ADMIN, OWNER, ADMIN, and AGENCY_ADMIN as equivalent tenant admin roles.
 */
function requireRole(...roles) {
  const flatRoles = roles.flat().map((r) => String(r || "").toUpperCase()).filter(Boolean);
  const adminAliases = new Set(["TENANT_ADMIN", "OWNER", "ADMIN", "AGENCY_ADMIN"]);
  const expandsAdmin = flatRoles.some((r) => adminAliases.has(r));
  const accepted = new Set(flatRoles);
  if (expandsAdmin) {
    for (const a of adminAliases) accepted.add(a);
  }
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required."
      });
    }
    if (req.user.is_platform_admin || req.user.role === "SUPER_ADMIN") {
      return next();
    }
    const wsRole = String(req.user.workspace_role || (req.user.role === "ADMIN" ? "OWNER" : "USER")).toUpperCase();
    if (accepted.has(wsRole)) {
      return next();
    }
    return res.status(403).json({
      success: false,
      code: "FORBIDDEN_ROLE",
      message: `Insufficient workspace role. Required: ${flatRoles.join(" or ")}`
    });
  };
}

/**
 * Resolves strict platform-admin-only permissions (`platform.customers.*`).
 * Ordinary users and tenant administrators NEVER inherit platform permissions.
 */
function resolvePlatformPermissionsForUser(user) {
  if (!user) return [];
  const isPlat = Boolean(user.is_platform_admin) || user.role === "SUPER_ADMIN" ||
    (user.role === "ADMIN" && Number(user.original_tenant_id || user.tenant_id || 1) === 1);
  if (!isPlat) return [];

  let base = new Set(ALL_PLATFORM_PERMS);
  const attrs = user.attributes && typeof user.attributes === "object" ? user.attributes : null;
  if (attrs && Array.isArray(attrs.platform_permissions)) {
    base = new Set(attrs.platform_permissions.map(String).filter((p) => ALL_PLATFORM_PERMS.includes(p)));
  }
  const revoked = attrs?.revoked_platform_permissions || user.revoked_platform_permissions;
  if (Array.isArray(revoked)) {
    for (const r of revoked) base.delete(String(r));
  }
  return Array.from(base);
}

function userHasPlatformPermission(user, requiredPerm) {
  if (!user) return false;
  const platPerms = Array.isArray(user.platform_permissions)
    ? user.platform_permissions
    : resolvePlatformPermissionsForUser(user);
  return platPerms.includes(requiredPerm);
}

/**
 * Express middleware enforcing BOTH platform-admin identity AND fine-grained platform permission.
 */
function requirePlatformPermission(required) {
  const requiredList = Array.isArray(required) ? required : [required];
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required."
      });
    }
    const isPlat = Boolean(req.user.is_platform_admin) || req.user.role === "SUPER_ADMIN" ||
      (req.user.role === "ADMIN" && Number(req.user.original_tenant_id || req.user.tenant_id || 1) === 1);
    if (!isPlat) {
      return res.status(403).json({
        success: false,
        code: "FORBIDDEN_PLATFORM_ADMIN_ONLY",
        message: "Forbidden. Platform administrator privileges are required for customer onboarding."
      });
    }
    const platPerms = resolvePlatformPermissionsForUser(req.user);
    const allowed = requiredList.some((perm) => platPerms.includes(perm));
    if (!allowed) {
      return res.status(403).json({
        success: false,
        code: "FORBIDDEN_PLATFORM_PERMISSION",
        message: `Insufficient platform permission. Required: ${requiredList.join(" or ")}`
      });
    }
    return next();
  };
}

export {
  PERMISSIONS,
  PLATFORM_PERMISSIONS,
  ALL_PLATFORM_PERMS,
  ROLE_PERMISSION_MATRIX,
  resolvePermissionsForUser,
  resolvePlatformPermissionsForUser,
  userHasPermission,
  userHasPlatformPermission,
  requirePermission,
  requirePlatformPermission,
  requireRole
};
export default {
  PERMISSIONS,
  PLATFORM_PERMISSIONS,
  ALL_PLATFORM_PERMS,
  ROLE_PERMISSION_MATRIX,
  resolvePermissionsForUser,
  resolvePlatformPermissionsForUser,
  userHasPermission,
  userHasPlatformPermission,
  requirePermission,
  requirePlatformPermission,
  requireRole
};
