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
  TEAM_MANAGE: "workspace.team.manage"
});

const ALL_PERMS = Object.values(PERMISSIONS);

const ROLE_PERMISSION_MATRIX = Object.freeze({
  OWNER: ALL_PERMS,
  ADMIN: ALL_PERMS,
  AGENCY_ADMIN: ALL_PERMS,
  STORE_MANAGER: ALL_PERMS.filter((p) => p !== PERMISSIONS.PAYMENTS_MANAGE && p !== PERMISSIONS.TEAM_MANAGE),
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
  SALES_AGENT: [
    PERMISSIONS.STORE_READ,
    PERMISSIONS.CATALOG_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.ORDERS_READ,
    PERMISSIONS.ORDERS_WRITE,
    PERMISSIONS.RETURNS_READ,
    PERMISSIONS.REPORTS_READ
  ],
  USER: [
    PERMISSIONS.STORE_READ,
    PERMISSIONS.CATALOG_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.ORDERS_READ,
    PERMISSIONS.ORDERS_WRITE,
    PERMISSIONS.RETURNS_READ,
    PERMISSIONS.REPORTS_READ
  ],
  AGENT: [
    PERMISSIONS.STORE_READ,
    PERMISSIONS.CATALOG_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.ORDERS_READ,
    PERMISSIONS.ORDERS_WRITE,
    PERMISSIONS.RETURNS_READ
  ],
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
    PERMISSIONS.RETURNS_WRITE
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
    PERMISSIONS.REPORTS_READ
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
  }
  return Array.from(base);
}

function userHasPermission(user, requiredPerm) {
  if (!user) return false;
  if (user.is_platform_admin || user.role === "SUPER_ADMIN") return true;
  const perms = Array.isArray(user.permissions) ? user.permissions : resolvePermissionsForUser(user);
  return perms.includes(requiredPerm);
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

export {
  PERMISSIONS,
  ROLE_PERMISSION_MATRIX,
  resolvePermissionsForUser,
  userHasPermission,
  requirePermission
};
export default {
  PERMISSIONS,
  ROLE_PERMISSION_MATRIX,
  resolvePermissionsForUser,
  userHasPermission,
  requirePermission
};
