/**
 * Production Attribute-Based Access Control (ABAC) Policy Decision Point (PDP)
 *
 * Precedence:
 *  1. Hard Tenant Invariant (non-SUPER_ADMIN cannot cross tenant boundaries -> immediate 403 DENY)
 *  2. Explicit DENY policies override any ALLOW
 *  3. Explicit ALLOW policies
 *  4. Default DENY (fail-closed)
 */
import { db } from "../db/database.js";
import { writeAuditLog } from "../utils/auditLogger.js";
import { isPlatformAdmin } from "../middleware/authMiddleware.js";
import { resolvePermissionsForUser } from "../middleware/rbacMiddleware.js";
import { CANONICAL_ROLES, getSystemDefaultPolicies } from "./abacDefaults.js";

export { CANONICAL_ROLES, getSystemDefaultPolicies };

const SENSITIVE_AUDIT_RESOURCES = new Set([
  "abac_policy",
  "team",
  "export",
  "broadcast",
  "discount",
  "billing",
  "secret",
  "settings",
  "tenant",
  "impersonation"
]);

const SENSITIVE_AUDIT_ACTIONS = new Set([
  "approve_discount",
  "export",
  "broadcast",
  "manage",
  "delete",
  "refund",
  "impersonate"
]);

export function parseJsonSafe(raw, fallback = null) {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Normalizes legacy RBAC / workspace role strings into the 5 canonical ABAC roles.
 */
export function normalizeAbacRole(rawRole, user = {}) {
  if (user?.is_platform_admin || String(user?.role || "").toUpperCase() === "SUPER_ADMIN") {
    return "SUPER_ADMIN";
  }
  const r = String(rawRole || user?.workspace_role || user?.role || "").trim().toUpperCase();
  if (r === "SUPER_ADMIN") return "SUPER_ADMIN";
  if (["TENANT_ADMIN", "OWNER", "ADMIN", "AGENCY_ADMIN"].includes(r)) return "TENANT_ADMIN";
  if (["MANAGER", "STORE_MANAGER", "INVENTORY_MANAGER", "PURCHASING_MANAGER", "ACCOUNTANT"].includes(r)) {
    return "MANAGER";
  }
  if (["READ_ONLY_VIEWER", "VIEWER"].includes(r)) return "VIEWER";
  if (["AGENT", "SALES_AGENT", "FULFILLMENT_OPERATOR", "CUSTOMER_SUPPORT"].includes(r)) return "AGENT";
  if (r === "USER") return "LEGACY_STANDALONE";
  return "AGENT";
}

export function normalizeSubjectAttributes(user = {}, rawAttrs = null) {
  const parsed = rawAttrs && typeof rawAttrs === "object"
    ? rawAttrs
    : parseJsonSafe(rawAttrs ?? user?.attributes_json ?? user?.attributes, {});
  const obj = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  const assignedIds = Array.isArray(obj.assigned_entity_ids)
    ? obj.assigned_entity_ids.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0)
    : [];

  return {
    department: obj.department ? String(obj.department).trim() : "",
    assigned_entity_ids: assignedIds,
    has_assigned_entities: assignedIds.length > 0,
    max_discount_pct: obj.max_discount_pct !== undefined && obj.max_discount_pct !== null && obj.max_discount_pct !== ""
      ? Number(obj.max_discount_pct)
      : 0,
    max_refund_amount: obj.max_refund_amount !== undefined && obj.max_refund_amount !== null && obj.max_refund_amount !== ""
      ? Number(obj.max_refund_amount)
      : 0,
    can_export_data: Boolean(obj.can_export_data),
    can_send_broadcast: Boolean(obj.can_send_broadcast),
    ...obj,
    assigned_entity_ids: assignedIds,
    has_assigned_entities: assignedIds.length > 0
  };
}

/**
 * Resolves a complete ABAC subject profile from an authenticated user object and live DB membership.
 */
export function buildAbacSubject(user, tenantIdOverride = null) {
  if (!user) return null;
  const tenantId = Number(tenantIdOverride || user.tenant_id || 1);
  let dbMembership = null;
  try {
    dbMembership = db.prepare(`
      SELECT role, role_permissions_json, attributes_json
      FROM tenant_user_memberships
      WHERE user_id = ? AND tenant_id = ?
      LIMIT 1
    `).get(user.id, tenantId);
  } catch {
    try {
      dbMembership = db.prepare(`
        SELECT role, role_permissions_json
        FROM tenant_user_memberships
        WHERE user_id = ? AND tenant_id = ?
        LIMIT 1
      `).get(user.id, tenantId);
    } catch {
      dbMembership = null;
    }
  }

  const effectiveUser = {
    ...user,
    tenant_id: tenantId,
    is_platform_admin: isPlatformAdmin(user),
    has_membership: user.has_membership !== undefined ? Boolean(user.has_membership) : Boolean(dbMembership),
    workspace_role: String(
      user.workspace_role ||
      dbMembership?.role ||
      (isPlatformAdmin(user) || user.role === "ADMIN" ? "OWNER" : "USER")
    ).toUpperCase()
  };

  const permOverrides = parseJsonSafe(dbMembership?.role_permissions_json, null);
  const permissions = Array.isArray(user.permissions)
    ? user.permissions
    : resolvePermissionsForUser(effectiveUser, permOverrides);
  const canonicalRole = normalizeAbacRole(effectiveUser.workspace_role, effectiveUser);
  const attrs = normalizeSubjectAttributes(effectiveUser, dbMembership?.attributes_json || user.attributes);

  if (canonicalRole === "TENANT_ADMIN" || canonicalRole === "SUPER_ADMIN") {
    attrs.can_export_data = true;
    attrs.can_send_broadcast = true;
    if (!attrs.max_discount_pct) attrs.max_discount_pct = 100;
  }

  return {
    user_id: String(effectiveUser.id || ""),
    id: String(effectiveUser.id || ""),
    name: effectiveUser.name || "",
    email: effectiveUser.email || "",
    tenant_id: tenantId,
    role: canonicalRole,
    raw_role: effectiveUser.workspace_role,
    is_platform_admin: Boolean(effectiveUser.is_platform_admin),
    permissions,
    ...attrs,
    attributes: attrs
  };
}

function resolvePath(obj, dotPath) {
  if (!dotPath || typeof dotPath !== "string") return undefined;
  const parts = dotPath.split(".");
  let cur = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[part];
  }
  return cur;
}

function valuesEqual(a, b) {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) return false;
  if (typeof a === "number" || typeof b === "number") {
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na === nb;
  }
  return String(a) === String(b);
}

function evaluateSinglePredicate(pred, ctx) {
  if (!pred || typeof pred !== "object") return true;
  const op = String(pred.op || "eq").toLowerCase();
  const actual = resolvePath(ctx, pred.path);
  const expected = pred.valueFrom !== undefined ? resolvePath(ctx, pred.valueFrom) : pred.value;

  switch (op) {
    case "exists": {
      const hasVal = actual !== undefined && actual !== null && actual !== "";
      return expected === false ? !hasVal : hasVal;
    }
    case "eq":
      return valuesEqual(actual, expected);
    case "neq":
      return !valuesEqual(actual, expected);
    case "in": {
      if (Array.isArray(expected)) {
        return expected.some((item) => valuesEqual(actual, item));
      }
      if (Array.isArray(actual)) {
        return actual.some((item) => valuesEqual(item, expected));
      }
      return false;
    }
    case "not_in": {
      if (Array.isArray(expected)) {
        return !expected.some((item) => valuesEqual(actual, item));
      }
      if (Array.isArray(actual)) {
        return !actual.some((item) => valuesEqual(item, expected));
      }
      return true;
    }
    case "contains": {
      if (Array.isArray(actual)) {
        return actual.some((item) => valuesEqual(item, expected));
      }
      if (typeof actual === "string" && expected != null) {
        return actual.toLowerCase().includes(String(expected).toLowerCase());
      }
      return false;
    }
    case "lte": {
      const aNum = Number(actual);
      const eNum = Number(expected);
      if (Number.isNaN(aNum) || Number.isNaN(eNum)) return false;
      return aNum <= eNum;
    }
    case "gte": {
      const aNum = Number(actual);
      const eNum = Number(expected);
      if (Number.isNaN(aNum) || Number.isNaN(eNum)) return false;
      return aNum >= eNum;
    }
    default:
      return false;
  }
}

export function evaluateConditionTree(node, ctx) {
  if (!node || (typeof node === "object" && Object.keys(node).length === 0)) {
    return true;
  }
  if (Array.isArray(node.all)) {
    return node.all.every((child) => evaluateConditionTree(child, ctx));
  }
  if (Array.isArray(node.any)) {
    return node.any.some((child) => evaluateConditionTree(child, ctx));
  }
  if (node.path && node.op) {
    return evaluateSinglePredicate(node, ctx);
  }
  return false;
}

export function loadActivePoliciesForTenant(tenantId) {
  const sysDefaults = getSystemDefaultPolicies();
  try {
    const allRows = db.prepare(`
      SELECT * FROM abac_policies
      WHERE COALESCE(is_active, 1) = 1
      ORDER BY priority ASC, id ASC
    `).all();
    const tid = Number(tenantId || 1);
    const tenantRows = [];
    const dbDefaultKeys = new Set();
    for (const row of allRows) {
      if (row.tenant_id === null || row.tenant_id === undefined) {
        if (row.policy_key) dbDefaultKeys.add(row.policy_key);
        tenantRows.push(row);
      } else if (Number(row.tenant_id) === tid) {
        tenantRows.push(row);
      }
    }
    // Always preserve code-level fallback policies not overridden in DB so fail-closed invariants hold
    for (const defPol of sysDefaults) {
      if (!dbDefaultKeys.has(defPol.policy_key)) {
        tenantRows.push(defPol);
      }
    }
    return tenantRows.sort((a, b) => Number(a.priority || 100) - Number(b.priority || 100));
  } catch {
    return sysDefaults;
  }
}

/**
 * Pure deterministic PDP evaluation engine.
 */
export function evaluateAbac({
  subject,
  action,
  resource,
  resourceData = {},
  environment = {},
  policies = null
}) {
  const cleanAction = String(action || "read").trim().toLowerCase();
  const cleanResource = String(resource || "").trim().toLowerCase();

  if (!subject) {
    return {
      allowed: false,
      decision: "DENY",
      statusCode: 401,
      code: "UNAUTHENTICATED",
      reason: "Authentication required.",
      matchedPolicy: null,
      trace: []
    };
  }

  const resCtx = {
    ...(resourceData && typeof resourceData === "object" ? resourceData : {}),
    type: cleanResource
  };

  // Hard Tenant Invariant: non-SUPER_ADMIN cannot cross tenant boundary under any policy
  if (
    subject.role !== "SUPER_ADMIN" &&
    !subject.is_platform_admin &&
    resCtx.tenant_id !== undefined &&
    resCtx.tenant_id !== null &&
    String(resCtx.tenant_id).trim() !== ""
  ) {
    const resTid = Number(resCtx.tenant_id);
    if (!Number.isNaN(resTid) && resTid > 0 && resTid !== Number(subject.tenant_id)) {
      return {
        allowed: false,
        decision: "DENY",
        statusCode: 403,
        code: "TENANT_ACCESS_DENIED",
        reason: "Forbidden: Cross-tenant access violates tenant isolation invariant.",
        matchedPolicy: null,
        trace: [{
          policyId: null,
          name: "Hard Tenant Isolation Invariant",
          effect: "DENY",
          matched: true,
          reason: `subject.tenant_id (${subject.tenant_id}) !== resource.tenant_id (${resTid})`
        }]
      };
    }
  }

  const envCtx = {
    action: cleanAction,
    resource: cleanResource,
    method: String(environment.method || "GET").toUpperCase(),
    path: String(environment.path || ""),
    ip: environment.ip || "",
    hour_utc: environment.hour_utc !== undefined ? environment.hour_utc : new Date().getUTCHours(),
    ...environment
  };

  const evalCtx = { subject, resource: resCtx, environment: envCtx };
  const candidatePolicies = Array.isArray(policies)
    ? policies
    : loadActivePoliciesForTenant(subject.tenant_id);

  const applicable = candidatePolicies.filter((p) => {
    if (Number(p.is_active ?? 1) === 0) return false;
    const pRes = String(p.resource || "*").trim().toLowerCase();
    const pAct = String(p.action || "*").trim().toLowerCase();
    const resMatch = pRes === "*" || pRes === cleanResource;
    const actMatch = pAct === "*" || pAct === cleanAction;
    return resMatch && actMatch;
  });

  const trace = [];
  let firstAllow = null;

  for (const pol of applicable) {
    const condTree = parseJsonSafe(pol.conditions_json, {});
    const matched = evaluateConditionTree(condTree, evalCtx);
    const effect = String(pol.effect || "ALLOW").toUpperCase();
    trace.push({
      policyId: pol.id ?? null,
      policyKey: pol.policy_key || null,
      name: pol.name,
      priority: Number(pol.priority || 100),
      effect,
      matched
    });

    if (!matched) continue;
    if (effect === "DENY") {
      return {
        allowed: false,
        decision: "DENY",
        statusCode: 403,
        code: "ABAC_DENIED",
        reason: `Denied by policy: ${pol.name}`,
        matchedPolicy: pol,
        trace
      };
    }
    if (effect === "ALLOW" && !firstAllow) {
      firstAllow = pol;
    }
  }

  if (firstAllow) {
    return {
      allowed: true,
      decision: "ALLOW",
      statusCode: 200,
      code: "ABAC_ALLOWED",
      reason: `Allowed by policy: ${firstAllow.name}`,
      matchedPolicy: firstAllow,
      trace
    };
  }

  return {
    allowed: false,
    decision: "DENY",
    statusCode: 403,
    code: "ABAC_DENIED",
    reason: `Default DENY: No matching policy allows '${cleanAction}' on '${cleanResource}'.`,
    matchedPolicy: null,
    trace
  };
}

/**
 * Extracts explicit cross-tenant probes from headers, params, query, and body.
 */
function extractRequestedTenantId(req) {
  const candidates = [
    req.headers?.["x-workspace-id"],
    req.headers?.["x-tenant-id"],
    req.params?.tenantId,
    req.query?.tenantId,
    req.query?.tenant_id,
    req.body?.tenantId,
    req.body?.tenant_id
  ];
  for (const raw of candidates) {
    if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
      const n = Number(raw);
      if (!Number.isNaN(n) && n > 0) return n;
    }
  }
  return null;
}

/**
 * Express PDP authorization middleware enforcing tenant isolation, ABAC policies,
 * and immutable decision audit logging.
 */
export function authorize(action, resource, loadResourceContextFn = null, options = {}) {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          code: "UNAUTHENTICATED",
          message: "Authentication required."
        });
      }

      const subject = buildAbacSubject(req.user);
      const requestedTid = extractRequestedTenantId(req);

      let resourceData = {};
      if (typeof loadResourceContextFn === "function") {
        const loaded = await Promise.resolve(loadResourceContextFn(req));
        if (loaded && loaded.__notFound) {
          return res.status(404).json({
            success: false,
            code: "RESOURCE_NOT_FOUND",
            message: loaded.message || "Requested resource was not found."
          });
        }
        if (loaded && typeof loaded === "object") {
          resourceData = { ...loaded };
        }
      }

      // If caller explicitly passed a foreign tenant parameter/header, verify against hard invariant
      if (requestedTid !== null && resourceData.tenant_id === undefined) {
        if (!subject.is_platform_admin && requestedTid !== Number(subject.tenant_id)) {
          resourceData.tenant_id = requestedTid;
        }
      }
      if (resourceData.entity_id === undefined && (req.params?.entityId || req.body?.entity_id || req.body?.entityId || req.query?.entityId)) {
        const eid = Number(req.params?.entityId || req.body?.entity_id || req.body?.entityId || req.query?.entityId);
        if (!Number.isNaN(eid) && eid > 0) resourceData.entity_id = eid;
      }
      if (resourceData.discount_pct === undefined && (req.body?.discount_pct !== undefined || req.body?.discountPct !== undefined)) {
        resourceData.discount_pct = Number(req.body?.discount_pct ?? req.body?.discountPct);
      }

      const result = evaluateAbac({
        subject,
        action,
        resource,
        resourceData,
        environment: {
          method: req.method,
          path: req.originalUrl || req.path,
          ip: req.ip || ""
        }
      });

      req.abacSubject = subject;
      req.abacDecision = result;

      const cleanRes = String(resource || "").toLowerCase();
      const cleanAct = String(action || "").toLowerCase();
      const isMutation = !["GET", "HEAD", "OPTIONS"].includes(String(req.method || "GET").toUpperCase());
      const shouldAudit = !result.allowed ||
        options.audit === true ||
        (isMutation && (SENSITIVE_AUDIT_RESOURCES.has(cleanRes) || SENSITIVE_AUDIT_ACTIONS.has(cleanAct)));

      if (shouldAudit) {
        const resId = resourceData.id ?? req.params?.id ?? req.params?.userId ?? null;
        writeAuditLog(db, {
          tenantId: subject.tenant_id,
          actorUserId: subject.user_id,
          action: result.allowed ? `ABAC_ALLOW_${cleanAct.toUpperCase()}` : `ABAC_DENY_${cleanAct.toUpperCase()}`,
          entityType: cleanRes.toUpperCase(),
          entityId: resId,
          resource: cleanRes,
          resourceId: resId,
          decision: result.decision,
          matchedPolicyId: result.matchedPolicy?.id && result.matchedPolicy.id > 0 ? result.matchedPolicy.id : null,
          reason: result.reason,
          metadata: {
            method: req.method,
            path: req.originalUrl || req.path,
            role: subject.role,
            rawRole: subject.raw_role,
            policyKey: result.matchedPolicy?.policy_key || null
          },
          ipAddress: req.ip || null
        });
      }

      if (!result.allowed) {
        return res.status(result.statusCode || 403).json({
          success: false,
          code: result.code || "ABAC_DENIED",
          message: result.reason || "Access denied by security policy."
        });
      }

      return next();
    } catch (err) {
      console.error("[ABAC PDP] Authorization evaluation error:", err);
      return res.status(500).json({
        success: false,
        code: "ABAC_ENGINE_ERROR",
        message: "Authorization evaluation failed."
      });
    }
  };
}

export default {
  CANONICAL_ROLES,
  normalizeAbacRole,
  normalizeSubjectAttributes,
  buildAbacSubject,
  getSystemDefaultPolicies,
  evaluateConditionTree,
  loadActivePoliciesForTenant,
  evaluateAbac,
  authorize
};
