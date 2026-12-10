import {
  db,
  buildAbacSubject,
  loadActivePoliciesForTenant,
  evaluateAbac,
  normalizeAbacRole,
  normalizeSubjectAttributes,
  parseJsonSafe,
  writeAuditLog,
  entitlementService
} from "../../../shared/index.js";

const ALLOWED_EFFECTS = new Set(["ALLOW", "DENY"]);

function formatPolicyRow(row) {
  if (!row) return null;
  let conditions = {};
  if (row.conditions_json) {
    conditions = typeof row.conditions_json === "string"
      ? (parseJsonSafe(row.conditions_json, {}) || {})
      : row.conditions_json;
  }
  return {
    id: row.id,
    tenant_id: row.tenant_id !== undefined && row.tenant_id !== null ? Number(row.tenant_id) : null,
    policy_key: row.policy_key || null,
    name: row.name,
    description: row.description || "",
    priority: Number(row.priority || 100),
    effect: String(row.effect || "ALLOW").toUpperCase(),
    resource: String(row.resource || "*"),
    action: String(row.action || "*"),
    conditions_json: conditions,
    is_active: Number(row.is_active ?? 1) === 1,
    is_system_default: row.tenant_id === null || row.tenant_id === undefined,
    created_by: row.created_by || null,
    updated_by: row.updated_by || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

/**
 * GET /api/v1/auth/permissions
 * Returns caller's resolved role, permissions, ABAC attributes, module entitlements, and active policies.
 */
async function getCallerPermissions(req, res) {
  try {
    if (!req.user) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }
    const tenantId = Number(req.user.tenant_id || 1);
    const subject = buildAbacSubject(req.user, tenantId);
    const policies = loadActivePoliciesForTenant(tenantId).map(formatPolicyRow);

    let entitlements = null;
    try {
      entitlements = entitlementService.getTenantEntitlements(tenantId, {
        isPlatformAdmin: Boolean(subject.is_platform_admin)
      });
    } catch (_) {}

    return res.status(200).json({
      success: true,
      data: {
        userId: subject.user_id,
        tenantId: subject.tenant_id,
        role: subject.role,
        rawRole: subject.raw_role,
        isPlatformAdmin: subject.is_platform_admin,
        isWorkspaceAdmin: Boolean(req.user.is_workspace_admin),
        permissions: subject.permissions,
        attributes: subject.attributes,
        entitlements,
        policies
      }
    });
  } catch (err) {
    console.error("[ABACController] getCallerPermissions error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * GET /api/v1/abac/policies
 */
async function listPolicies(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const rows = loadActivePoliciesForTenant(tenantId);
    // Include inactive tenant-specific rules as well when viewing policy manager
    let allTenantRows = [];
    try {
      allTenantRows = db.prepare(`
        SELECT * FROM abac_policies
        WHERE tenant_id = ?
        ORDER BY priority ASC, id ASC
      `).all(tenantId);
    } catch (_) {}

    const byKeyOrId = new Map();
    for (const r of [...rows, ...allTenantRows]) {
      const k = r.id > 0 ? `id_${r.id}` : `key_${r.policy_key}`;
      byKeyOrId.set(k, formatPolicyRow(r));
    }

    const data = Array.from(byKeyOrId.values()).sort((a, b) => a.priority - b.priority);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    console.error("[ABACController] listPolicies error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * POST /api/v1/abac/policies
 */
async function createPolicy(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const {
      name,
      description = "",
      priority = 45,
      effect = "ALLOW",
      resource = "*",
      action = "*",
      conditions_json = {},
      is_active = true
    } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: "Policy name is required." });
    }
    const cleanEffect = String(effect).trim().toUpperCase();
    if (!ALLOWED_EFFECTS.has(cleanEffect)) {
      return res.status(400).json({ success: false, message: "Effect must be ALLOW or DENY." });
    }

    const parsedConds = typeof conditions_json === "string"
      ? (parseJsonSafe(conditions_json, null) ?? {})
      : (conditions_json || {});
    const cleanRes = String(resource || "*").trim().toLowerCase();
    const cleanAct = String(action || "*").trim().toLowerCase();
    const cleanPriority = Number.isFinite(Number(priority)) ? Number(priority) : 45;
    const policyKey = `tenant_${tenantId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const ins = db.prepare(`
      INSERT INTO abac_policies (
        tenant_id, policy_key, name, description, priority, effect, resource, action, conditions_json, is_active, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      tenantId,
      policyKey,
      String(name).trim(),
      description ? String(description).trim() : null,
      cleanPriority,
      cleanEffect,
      cleanRes,
      cleanAct,
      JSON.stringify(parsedConds),
      is_active ? 1 : 0,
      req.user.id,
      req.user.id
    );

    const created = db.prepare("SELECT * FROM abac_policies WHERE id = ?").get(ins.lastInsertRowid);
    writeAuditLog(db, {
      tenantId,
      actorUserId: req.user.id,
      action: "ABAC_POLICY_CREATED",
      entityType: "ABAC_POLICY",
      entityId: created?.id,
      resource: "abac_policy",
      resourceId: created?.id,
      decision: "ALLOW",
      reason: `Created ${cleanEffect} policy '${String(name).trim()}'`,
      metadata: { name, effect: cleanEffect, resource: cleanRes, action: cleanAct, priority: cleanPriority },
      ipAddress: req.ip || null
    });

    return res.status(201).json({
      success: true,
      message: "ABAC policy created.",
      data: formatPolicyRow(created)
    });
  } catch (err) {
    console.error("[ABACController] createPolicy error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * PUT /api/v1/abac/policies/:id
 */
async function updatePolicy(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const id = Number(req.params.id);
    const existing = db.prepare("SELECT * FROM abac_policies WHERE id = ?").get(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Policy not found." });
    }
    if (existing.tenant_id === null && !req.user?.is_platform_admin) {
      return res.status(403).json({
        success: false,
        code: "SYSTEM_POLICY_READONLY",
        message: "System default policies cannot be modified directly. Create a higher-priority workspace override instead."
      });
    }
    if (existing.tenant_id !== null && Number(existing.tenant_id) !== tenantId && !req.user?.is_platform_admin) {
      return res.status(403).json({ success: false, code: "TENANT_ACCESS_DENIED", message: "Cross-tenant policy edit denied." });
    }

    const {
      name = existing.name,
      description = existing.description,
      priority = existing.priority,
      effect = existing.effect,
      resource = existing.resource,
      action = existing.action,
      conditions_json,
      is_active
    } = req.body || {};

    const cleanEffect = String(effect).trim().toUpperCase();
    if (!ALLOWED_EFFECTS.has(cleanEffect)) {
      return res.status(400).json({ success: false, message: "Effect must be ALLOW or DENY." });
    }

    const finalConds = conditions_json !== undefined
      ? (typeof conditions_json === "string" ? (parseJsonSafe(conditions_json, {}) || {}) : conditions_json)
      : (parseJsonSafe(existing.conditions_json, {}) || {});

    db.prepare(`
      UPDATE abac_policies
      SET name = ?,
          description = ?,
          priority = ?,
          effect = ?,
          resource = ?,
          action = ?,
          conditions_json = ?,
          is_active = ?,
          updated_by = ?,
          updated_at = UTC_TIMESTAMP()
      WHERE id = ?
    `).run(
      String(name).trim(),
      description ? String(description).trim() : null,
      Number.isFinite(Number(priority)) ? Number(priority) : Number(existing.priority),
      cleanEffect,
      String(resource || "*").trim().toLowerCase(),
      String(action || "*").trim().toLowerCase(),
      JSON.stringify(finalConds),
      is_active !== undefined ? (is_active ? 1 : 0) : Number(existing.is_active ?? 1),
      req.user.id,
      id
    );

    const updated = db.prepare("SELECT * FROM abac_policies WHERE id = ?").get(id);
    writeAuditLog(db, {
      tenantId,
      actorUserId: req.user.id,
      action: "ABAC_POLICY_UPDATED",
      entityType: "ABAC_POLICY",
      entityId: id,
      resource: "abac_policy",
      resourceId: id,
      decision: "ALLOW",
      reason: `Updated policy '${updated?.name}'`,
      metadata: { id, effect: cleanEffect, resource, action, is_active },
      ipAddress: req.ip || null
    });

    return res.status(200).json({
      success: true,
      message: "ABAC policy updated.",
      data: formatPolicyRow(updated)
    });
  } catch (err) {
    console.error("[ABACController] updatePolicy error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * DELETE /api/v1/abac/policies/:id
 */
async function deletePolicy(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const id = Number(req.params.id);
    const existing = db.prepare("SELECT * FROM abac_policies WHERE id = ?").get(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Policy not found." });
    }
    if (existing.tenant_id === null && !req.user?.is_platform_admin) {
      return res.status(403).json({ success: false, message: "System default policies cannot be deleted." });
    }
    if (existing.tenant_id !== null && Number(existing.tenant_id) !== tenantId && !req.user?.is_platform_admin) {
      return res.status(403).json({ success: false, code: "TENANT_ACCESS_DENIED", message: "Cross-tenant policy delete denied." });
    }

    db.prepare("DELETE FROM abac_policies WHERE id = ?").run(id);
    writeAuditLog(db, {
      tenantId,
      actorUserId: req.user.id,
      action: "ABAC_POLICY_DELETED",
      entityType: "ABAC_POLICY",
      entityId: id,
      resource: "abac_policy",
      resourceId: id,
      decision: "ALLOW",
      reason: `Deleted policy '${existing.name}'`,
      metadata: { id, name: existing.name },
      ipAddress: req.ip || null
    });

    return res.status(200).json({ success: true, message: "ABAC policy deleted." });
  } catch (err) {
    console.error("[ABACController] deletePolicy error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * PUT /api/v1/team/:userId/attributes
 * Updates workspace membership role and ABAC subject attributes cleanly.
 */
async function updateMemberAttributes(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const { userId } = req.params;
    const target = db.prepare(`
      SELECT u.*, m.id AS membership_id, m.role AS membership_role, m.attributes_json
      FROM users u
      LEFT JOIN tenant_user_memberships m ON m.user_id = u.id AND m.tenant_id = ?
      WHERE u.id = ? AND COALESCE(u.delete_status, 0) = 0
    `).get(tenantId, userId);

    if (!target || (Number(target.tenant_id || 1) !== tenantId && !target.membership_id)) {
      return res.status(404).json({ success: false, message: "Team member not found in active workspace." });
    }

    const { role, attributes = {}, permissionFlags } = req.body || {};
    const nextRole = role ? String(role).trim().toUpperCase() : String(target.membership_role || "AGENT").toUpperCase();

    if (String(target.role || "").toUpperCase() === "SUPER_ADMIN" && !req.user?.is_platform_admin) {
      return res.status(403).json({ success: false, message: "Cannot alter Platform Super-Admin attributes." });
    }

    const existingAttrs = parseJsonSafe(target.attributes_json, {}) || {};
    const mergedAttrs = normalizeSubjectAttributes(target, {
      ...existingAttrs,
      ...(attributes && typeof attributes === "object" ? attributes : {})
    });
    // Strip derived helper keys before storing clean JSON
    const storableAttrs = { ...mergedAttrs };
    delete storableAttrs.has_assigned_entities;

    const flagsJson = permissionFlags && typeof permissionFlags === "object" ? JSON.stringify(permissionFlags) : null;

    if (target.membership_id) {
      db.prepare(`
        UPDATE tenant_user_memberships
        SET role = ?,
            attributes_json = ?,
            role_permissions_json = COALESCE(?, role_permissions_json),
            updated_at = UTC_TIMESTAMP()
        WHERE id = ?
      `).run(nextRole, JSON.stringify(storableAttrs), flagsJson, target.membership_id);
    } else {
      db.prepare(`
        INSERT INTO tenant_user_memberships (user_id, tenant_id, role, role_permissions_json, attributes_json)
        VALUES (?, ?, ?, ?, ?)
      `).run(userId, tenantId, nextRole, flagsJson, JSON.stringify(storableAttrs));
    }

    writeAuditLog(db, {
      tenantId,
      actorUserId: req.user.id,
      action: "TEAM_ATTRIBUTES_UPDATED",
      entityType: "TEAM",
      entityId: userId,
      resource: "team",
      resourceId: userId,
      decision: "ALLOW",
      reason: `Updated ABAC attributes & role (${nextRole}) for user ${target.email || userId}`,
      metadata: { role: nextRole, canonicalRole: normalizeAbacRole(nextRole, { has_membership: true }), attributes: storableAttrs },
      ipAddress: req.ip || null
    });

    return res.status(200).json({
      success: true,
      message: "Team member attributes updated.",
      data: {
        userId,
        tenantId,
        workspace_role: nextRole,
        canonical_role: normalizeAbacRole(nextRole, { has_membership: true }),
        attributes: storableAttrs
      }
    });
  } catch (err) {
    console.error("[ABACController] updateMemberAttributes error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * POST /api/v1/abac/simulate
 * Side-effect-free PDP simulation trace.
 */
async function simulatePolicyDecision(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const {
      subjectUserId,
      subjectRole,
      subjectAttributes = {},
      action = "read",
      resource = "enquiry",
      resourceData = {},
      environment = {}
    } = req.body || {};

    let subject = null;
    if (subjectUserId) {
      const targetUser = db.prepare(`
        SELECT id, name, email, role, tenant_id, status
        FROM users WHERE id = ? AND COALESCE(delete_status, 0) = 0
      `).get(subjectUserId);
      if (!targetUser) {
        return res.status(404).json({ success: false, message: "Simulation subject user not found." });
      }
      if (!req.user?.is_platform_admin && Number(targetUser.tenant_id || 1) !== tenantId) {
        const mem = db.prepare("SELECT id FROM tenant_user_memberships WHERE user_id = ? AND tenant_id = ?").get(subjectUserId, tenantId);
        if (!mem) {
          return res.status(403).json({ success: false, code: "TENANT_ACCESS_DENIED", message: "Cannot simulate user from another tenant." });
        }
      }
      subject = buildAbacSubject({ ...targetUser, tenant_id: tenantId }, tenantId);
      if (subjectAttributes && typeof subjectAttributes === "object" && Object.keys(subjectAttributes).length > 0) {
        const merged = normalizeSubjectAttributes(subject, { ...subject.attributes, ...subjectAttributes });
        subject = { ...subject, ...merged, attributes: merged };
      }
    } else {
      const role = subjectRole ? normalizeAbacRole(subjectRole, { has_membership: true }) : "AGENT";
      const attrs = normalizeSubjectAttributes({}, subjectAttributes);
      if (role === "TENANT_ADMIN" || role === "SUPER_ADMIN") {
        attrs.can_export_data = true;
        attrs.can_send_broadcast = true;
        if (!attrs.max_discount_pct) attrs.max_discount_pct = 100;
      }
      subject = {
        user_id: String(req.user?.id || "simulated_user"),
        id: String(req.user?.id || "simulated_user"),
        tenant_id: tenantId,
        role,
        raw_role: String(subjectRole || role),
        is_platform_admin: role === "SUPER_ADMIN",
        permissions: [],
        ...attrs,
        attributes: attrs
      };
    }

    const decision = evaluateAbac({
      subject,
      action,
      resource,
      resourceData: resourceData || {},
      environment: {
        method: environment?.method || (action === "read" ? "GET" : "POST"),
        path: environment?.path || `/api/v1/${resource}`,
        ip: environment?.ip || req.ip || "127.0.0.1",
        ...environment
      }
    });

    return res.status(200).json({
      success: true,
      data: {
        allowed: decision.allowed,
        decision: decision.decision,
        code: decision.code,
        reason: decision.reason,
        matchedPolicy: decision.matchedPolicy ? formatPolicyRow(decision.matchedPolicy) : null,
        trace: decision.trace,
        evaluatedSubject: subject
      }
    });
  } catch (err) {
    console.error("[ABACController] simulatePolicyDecision error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

export default {
  getCallerPermissions,
  listPolicies,
  createPolicy,
  updatePolicy,
  deletePolicy,
  updateMemberAttributes,
  simulatePolicyDecision
};
