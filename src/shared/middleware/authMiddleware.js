import jwt from "jsonwebtoken";
import { config } from "../config/env.js";
import { db } from "../db/database.js";
import {
  resolvePermissionsForUser,
  resolvePlatformPermissionsForUser
} from "./rbacMiddleware.js";

/**
 * Extracts authentication token from Authorization header, custom auth headers,
 * cookies, or query parameters.
 */
function extractRequestToken(req) {
  if (!req) return null;

  // 1. Standard Authorization: Bearer <token>
  const authHeader = req.headers?.["authorization"] || req.headers?.["Authorization"];
  if (authHeader && typeof authHeader === "string") {
    if (authHeader.startsWith("Bearer ")) {
      const tok = authHeader.substring(7).trim();
      if (tok) return tok;
    } else if (authHeader.trim()) {
      return authHeader.trim();
    }
  }

  // 2. Custom headers (x-auth-token or x-access-token)
  const altHeader = req.headers?.["x-auth-token"] || req.headers?.["x-access-token"];
  if (altHeader && typeof altHeader === "string" && altHeader.trim()) {
    return altHeader.trim();
  }

  // 3. Cookies: parse token or auth_token cookie
  if (req.cookies && (req.cookies.token || req.cookies.auth_token)) {
    return String(req.cookies.token || req.cookies.auth_token).trim();
  }
  if (req.headers?.cookie) {
    const match = req.headers.cookie.match(/(?:^|;\s*)(?:token|auth_token)=([^;]+)/);
    if (match && match[1]) {
      return decodeURIComponent(match[1]).trim();
    }
  }

  return null;
}

function isPlatformAdmin(user) {
  if (!user) return false;
  if (user.role === "SUPER_ADMIN") return true;
  if (user.role === "ADMIN") {
    const homeTenantId = Number(user.original_tenant_id || user.tenant_id || 1);
    return homeTenantId === 1;
  }
  return false;
}

function isWorkspaceAdmin(user) {
  if (!user) return false;
  if (isPlatformAdmin(user)) return true;
  const wsRole = String(user.workspace_role || "").toUpperCase();
  if (["OWNER", "ADMIN", "TENANT_ADMIN", "AGENCY_ADMIN"].includes(wsRole)) return true;
  if (user.role === "ADMIN" && Number(user.tenant_id || 1) === Number(user.original_tenant_id || user.tenant_id || 1)) {
    return true;
  }
  return false;
}

function resolveWorkspaceAccess(user, req) {
  if (!user) return user;
  user.tenant_id = user.tenant_id ? Number(user.tenant_id) : 1;
  user.original_tenant_id = user.tenant_id;
  user.is_platform_admin = isPlatformAdmin(user);

  let permOverrides = null;
  let memberAttributes = null;
  let hasMembership = false;
  const parseAttrJson = (raw) => {
    if (!raw) return null;
    if (typeof raw === "object") return raw;
    try { return JSON.parse(raw); } catch { return null; }
  };
  const loadMembership = (uId, tId) => {
    try {
      return db.prepare(`
        SELECT role, role_permissions_json, attributes_json FROM tenant_user_memberships
        WHERE user_id = ? AND tenant_id = ?
      `).get(uId, tId);
    } catch (_) {
      try {
        return db.prepare(`
          SELECT role, role_permissions_json FROM tenant_user_memberships
          WHERE user_id = ? AND tenant_id = ?
        `).get(uId, tId);
      } catch (__) {
        return db.prepare(`
          SELECT role FROM tenant_user_memberships
          WHERE user_id = ? AND tenant_id = ?
        `).get(uId, tId);
      }
    }
  };

  let homeMemberAttributes = null;
  try {
    const homeMembership = loadMembership(user.id, user.tenant_id);
    if (homeMembership?.role) {
      hasMembership = true;
      user.workspace_role = String(homeMembership.role).toUpperCase();
      permOverrides = parseAttrJson(homeMembership.role_permissions_json);
      memberAttributes = parseAttrJson(homeMembership.attributes_json);
      homeMemberAttributes = memberAttributes;
    } else if (user.is_platform_admin || user.role === "ADMIN") {
      user.workspace_role = "OWNER";
    } else {
      user.workspace_role = "USER";
    }
  } catch (e) {
    user.workspace_role = user.is_platform_admin || user.role === "ADMIN" ? "OWNER" : "USER";
  }

  const requestedWorkspaceId = req.headers?.["x-workspace-id"] || req.headers?.["x-tenant-id"];
  if (requestedWorkspaceId && String(requestedWorkspaceId).trim()) {
    const targetTid = parseInt(String(requestedWorkspaceId).trim(), 10);
    if (!isNaN(targetTid) && targetTid > 0) {
      if (targetTid === user.tenant_id) {
        // Same workspace
      } else if (user.is_platform_admin) {
        const targetTenant = db.prepare("SELECT id, status, delete_status FROM tenants WHERE id = ?").get(targetTid);
        if (targetTenant && targetTenant.delete_status === 0) {
          user.tenant_id = targetTid;
          user.workspace_role = "OWNER";
          user.is_switched_workspace = true;
          permOverrides = null;
          memberAttributes = null;
        }
      } else {
        const membership = loadMembership(user.id, targetTid);

        if (membership) {
          hasMembership = true;
          user.tenant_id = targetTid;
          user.workspace_role = String(membership.role).toUpperCase();
          user.is_switched_workspace = true;
          permOverrides = parseAttrJson(membership.role_permissions_json);
          memberAttributes = parseAttrJson(membership.attributes_json);
        } else {
          const childTenant = db.prepare(`
            SELECT t.id, t.parent_agency_tenant_id
            FROM tenants t
            WHERE t.id = ? AND t.delete_status = 0
          `).get(targetTid);

          if (childTenant && childTenant.parent_agency_tenant_id) {
            const agencyMembership = loadMembership(user.id, childTenant.parent_agency_tenant_id);

            if (agencyMembership && ["OWNER", "ADMIN", "TENANT_ADMIN", "AGENCY_ADMIN"].includes(String(agencyMembership.role).toUpperCase())) {
              hasMembership = true;
              user.tenant_id = targetTid;
              user.workspace_role = "AGENCY_ADMIN";
              user.is_switched_workspace = true;
              permOverrides = null;
              memberAttributes = parseAttrJson(agencyMembership.attributes_json);
            }
          }
        }
      }
    }
  }

  user.has_membership = hasMembership;
  user.attributes = memberAttributes || {};
  user.is_workspace_admin = isWorkspaceAdmin(user);
  user.permissions = resolvePermissionsForUser(user, permOverrides);
  user.platform_permissions = resolvePlatformPermissionsForUser({
    ...user,
    attributes: homeMemberAttributes || user.attributes
  });
  return user;
}

function hasExplicitTokenHeader(req) {
  const authHeader = req.headers?.["authorization"] || req.headers?.["Authorization"];
  const altHeader = req.headers?.["x-auth-token"] || req.headers?.["x-access-token"];
  return Boolean((authHeader && String(authHeader).trim()) || (altHeader && String(altHeader).trim()));
}

function passesCookieCsrfCheck(req) {
  const method = String(req.method || "GET").toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return true;
  if (hasExplicitTokenHeader(req)) return true;

  const fetchSite = String(req.headers?.["sec-fetch-site"] || "").toLowerCase();
  if (fetchSite === "cross-site") return false;

  const origin = req.headers?.origin || req.headers?.referer;
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(String(origin)).origin.toLowerCase();
    const host = String(req.headers?.["x-forwarded-host"] || req.headers?.host || "").trim().toLowerCase();
    const proto = String(req.headers?.["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim().toLowerCase();
    if (host && (parsedOrigin === `${proto}://${host}` || parsedOrigin === `http://${host}` || parsedOrigin === `https://${host}`)) {
      return true;
    }
    const configured = String(config.PUBLIC_APP_URL || config.CORS_ORIGIN || "")
      .split(",")
      .map(s => s.trim().replace(/\/+$/, "").toLowerCase())
      .filter(Boolean);
    if (configured.includes(parsedOrigin)) return true;
    return false;
  } catch (_) {
    return false;
  }
}

/**
 * Authenticates incoming request using JWT Bearer token in Authorization header,
 * cookie, or session context.
 * Fails closed with 401 if token is missing, malformed, expired, or user is not found/active.
 */
function authenticateToken(req, res, next) {
  if (!passesCookieCsrfCheck(req)) {
    return res.status(403).json({
      success: false,
      message: "Forbidden: Cross-site cookie mutation rejected."
    });
  }
  const token = extractRequestToken(req);
  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Access denied. Authentication Bearer token required in Authorization header."
    });
  }

  try {
    const decoded = jwt.verify(token, config.JWT_SECRET);
    const uId = decoded?.userId || decoded?.id;
    if (!uId) {
      return res.status(401).json({
        success: false,
        message: "Invalid token payload."
      });
    }

    // Always verify current user status and soft-delete flags against active database record
    const user = db.prepare(`
      SELECT id, name, email, phone, role, status, active_status, delete_status, assigned_phone_id, tenant_id, created_at
      FROM users
      WHERE id = ?
    `).get(uId);

    if (!user || Number(user.delete_status || 0) === 1 || Number(user.active_status ?? 1) === 0) {
      return res.status(401).json({
        success: false,
        message: "User account not found or deactivated."
      });
    }

    if (user.status !== "ACTIVE") {
      return res.status(403).json({
        success: false,
        message: "Account is inactive or suspended. Please contact administrator."
      });
    }

    req.user = resolveWorkspaceAccess(user, req);
    return next();
  } catch (err) {
    const isExpired = err.name === "TokenExpiredError";
    return res.status(401).json({
      success: false,
      message: isExpired ? "Session expired. Please log in again." : "Invalid authentication token."
    });
  }
}

/**
 * Dedicated authentication middleware for Server-Sent Events (SSE) connections.
 * Accepts short-lived stream token or Bearer header, validates DB user and fails closed.
 */
function authenticateStreamToken(req, res, next) {
  let token = null;
  let fromQuery = false;
  const authHeader = req.headers["authorization"] || req.headers["Authorization"];
  if (authHeader && typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    token = authHeader.substring(7).trim();
  } else if (req.query && (req.query.streamToken || req.query.stream_token || req.query.token)) {
    token = String(req.query.streamToken || req.query.stream_token || req.query.token).trim();
    fromQuery = true;
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Authentication required for live stream connection."
    });
  }

  try {
    const decoded = jwt.verify(token, config.JWT_SECRET);
    if (fromQuery && decoded?.purpose !== "sse_stream") {
      return res.status(401).json({ success: false, message: "Invalid stream token purpose. Acquire a dedicated /broadcast/stream-token." });
    }
    const uId = decoded?.userId || decoded?.id;
    if (!uId) {
      return res.status(401).json({ success: false, message: "Invalid stream token." });
    }

    const user = db.prepare("SELECT id, name, email, phone, role, status, active_status, delete_status, tenant_id FROM users WHERE id = ?").get(uId);
    if (!user || user.status !== "ACTIVE" || Number(user.delete_status || 0) === 1 || Number(user.active_status ?? 1) === 0) {
      return res.status(403).json({ success: false, message: "Unauthorized or suspended account." });
    }

    req.user = resolveWorkspaceAccess(user, req);
    return next();
  } catch (err) {
    return res.status(401).json({ success: false, message: "Invalid or expired stream token." });
  }
}

/**
 * Strictly ensures authenticated user has Platform Master Administrator privileges.
 * Fails closed with 401 if unauthenticated and 403 if not a platform super-admin.
 */
function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: "Authentication required."
    });
  }

  if (!isPlatformAdmin(req.user)) {
    return res.status(403).json({
      success: false,
      message: "Forbidden. Master Administrator privileges required."
    });
  }

  return next();
}

/**
 * Ensures authenticated user has administrative authority within their own active workspace
 * (Workspace OWNER/ADMIN/AGENCY_ADMIN or Platform Master Admin). Rejects employees/regular USERs with 403.
 */
function requireWorkspaceAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: "Authentication required."
    });
  }

  if (!isWorkspaceAdmin(req.user)) {
    return res.status(403).json({
      success: false,
      message: "Forbidden. Workspace Administrator privileges required."
    });
  }

  return next();
}

/**
 * Optional authentication middleware (attaches verified user if present, sets null if absent).
 * Never attaches fallback admin identity.
 */
function optionalAuth(req, res, next) {
  const authHeader = req.headers["authorization"] || req.headers["Authorization"];
  req.user = null;

  if (!authHeader || typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
    return next();
  }

  const token = authHeader.substring(7).trim();
  if (!token) {
    return next();
  }

  try {
    const decoded = jwt.verify(token, config.JWT_SECRET);
    const uId = decoded?.userId || decoded?.id;
    if (uId) {
      const user = db.prepare(`
        SELECT id, name, email, phone, role, status, active_status, delete_status, assigned_phone_id, tenant_id
        FROM users
        WHERE id = ?
      `).get(uId);
      if (user && user.status === "ACTIVE" && Number(user.delete_status || 0) === 0 && Number(user.active_status ?? 1) === 1) {
        req.user = resolveWorkspaceAccess(user, req);
      }
    }
  } catch (e) {
    // Proceed unauthenticated
  }

  return next();
}

/**
 * Enforces strict tenant isolation (prevents cross-tenant BOLA / IDOR via params, query, body, or headers)
 * and attaches `req.tenantId = Number(req.user.tenant_id || 1)`.
 */
function requireTenantAccess(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: "Authentication required."
    });
  }
  const activeTenantId = Number(req.user.tenant_id || 1);
  const candidates = [
    req.headers?.["x-workspace-id"],
    req.headers?.["x-tenant-id"],
    req.params?.tenantId,
    req.query?.tenantId,
    req.query?.tenant_id,
    req.body?.tenantId,
    req.body?.tenant_id
  ];

  if (!isPlatformAdmin(req.user)) {
    for (const raw of candidates) {
      if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
        const requestedId = Number(raw);
        if (!Number.isNaN(requestedId) && requestedId > 0 && requestedId !== activeTenantId) {
          return res.status(403).json({
            success: false,
            code: "TENANT_ACCESS_DENIED",
            message: "Forbidden: Cross-tenant access is not permitted."
          });
        }
      }
    }
  }

  req.tenantId = activeTenantId;
  return next();
}

/**
 * Determines target User ID filter based on caller role:
 * - Admin can inspect any target user if specified or null (all users).
 * - Regular user is strictly restricted to their own user ID, ignoring client override attempts.
 */
function getScopedUserId(req) {
  if (!req.user) return null;
  if (isPlatformAdmin(req.user)) {
    const requested = req.query?.userId || req.body?.userId || req.headers["x-target-user-id"];
    return requested ? String(requested).trim() : null; // null means all users for platform admin
  }
  return req.user.id;
}

export {
  authenticateToken,
  authenticateStreamToken,
  requireAdmin,
  requireWorkspaceAdmin,
  requireTenantAccess,
  isPlatformAdmin,
  isWorkspaceAdmin,
  optionalAuth,
  getScopedUserId
};
export default {
  authenticateToken,
  authenticateStreamToken,
  requireAdmin,
  requireWorkspaceAdmin,
  requireTenantAccess,
  isPlatformAdmin,
  isWorkspaceAdmin,
  optionalAuth,
  getScopedUserId
};

