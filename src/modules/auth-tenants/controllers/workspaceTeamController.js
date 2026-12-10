import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { db, isPlatformAdmin, resolvePermissionsForUser, normalizeAbacRole, normalizeSubjectAttributes, writeAuditLog } from "../../../shared/index.js";

const ALLOWED_WORKSPACE_ROLES = [
  "TENANT_ADMIN",
  "MANAGER",
  "AGENT",
  "VIEWER",
  "OWNER",
  "ADMIN",
  "USER",
  "STORE_MANAGER",
  "INVENTORY_MANAGER",
  "PURCHASING_MANAGER",
  "SALES_AGENT",
  "FULFILLMENT_OPERATOR",
  "CUSTOMER_SUPPORT",
  "ACCOUNTANT",
  "READ_ONLY_VIEWER"
];

const CUSTOMIZABLE_FLAG_KEYS = [
  "manage_team",
  "manage_forms",
  "manage_workflows",
  "manage_enquiries",
  "view_audit_logs",
  "send_broadcasts"
];

function parsePermissionOverrides(raw) {
  if (!raw) return null;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (Array.isArray(parsed) || (parsed && typeof parsed === "object")) return parsed;
  } catch (_) {}
  return null;
}

function sanitizePermissionFlagsInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const clean = {};
  let hasAny = false;
  for (const key of CUSTOMIZABLE_FLAG_KEYS) {
    if (input[key] !== undefined) {
      clean[key] = Boolean(input[key]);
      hasAny = true;
    }
  }
  return hasAny ? clean : null;
}

function formatWorkspaceMember(row) {
  if (!row) return null;
  const wsRole = String(row.workspace_role || (row.role === "ADMIN" ? "OWNER" : "USER")).toUpperCase();
  const permissionOverrides = parsePermissionOverrides(row.role_permissions_json);
  const attributes = normalizeSubjectAttributes(row, row.attributes_json);
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    workspaceRole: wsRole,
    workspace_role: wsRole,
    canonicalRole: normalizeAbacRole(wsRole, { role: row.role, workspace_role: wsRole, has_membership: true }),
    attributes,
    permissionFlags: permissionOverrides && !Array.isArray(permissionOverrides) ? permissionOverrides : {},
    permissions: resolvePermissionsForUser({
      role: row.role,
      workspace_role: wsRole
    }, permissionOverrides),
    status: row.status,
    assigned_phone_id: row.assigned_phone_id,
    tenant_id: Number(row.tenant_id || 1),
    created_at: row.created_at,
    last_login_at: row.last_login_at
  };
}

/**
 * List members belonging strictly to the caller's active workspace tenant.
 */
async function listWorkspaceUsers(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    let rows = [];
    try {
      rows = db.prepare(`
        SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.assigned_phone_id, u.tenant_id, u.created_at, u.last_login_at,
               COALESCE(m.role, CASE WHEN u.role = 'ADMIN' THEN 'OWNER' ELSE 'USER' END) AS workspace_role,
               m.role_permissions_json,
               m.attributes_json
        FROM users u
        LEFT JOIN tenant_user_memberships m ON m.user_id = u.id AND m.tenant_id = ?
        WHERE COALESCE(u.delete_status, 0) = 0
          AND (u.tenant_id = ? OR m.tenant_id = ?)
        ORDER BY u.created_at ASC
      `).all(tenantId, tenantId, tenantId);
    } catch (_) {
      rows = db.prepare(`
        SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.assigned_phone_id, u.tenant_id, u.created_at, u.last_login_at,
               COALESCE(m.role, CASE WHEN u.role = 'ADMIN' THEN 'OWNER' ELSE 'USER' END) AS workspace_role,
               m.role_permissions_json
        FROM users u
        LEFT JOIN tenant_user_memberships m ON m.user_id = u.id AND m.tenant_id = ?
        WHERE COALESCE(u.delete_status, 0) = 0
          AND (u.tenant_id = ? OR m.tenant_id = ?)
        ORDER BY u.created_at ASC
      `).all(tenantId, tenantId, tenantId);
    }

    return res.status(200).json({
      success: true,
      data: rows.map(formatWorkspaceMember)
    });
  } catch (err) {
    console.error("[WorkspaceTeam] listWorkspaceUsers error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Create/invite an employee or workspace admin strictly inside caller's workspace tenant.
 * Never grants platform-wide users.role='ADMIN'.
 */
async function createWorkspaceUser(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const { name, email, phone, password, workspaceRole = "AGENT", role, assigned_phone_id, permissionFlags } = req.body || {};

    if (!name || !String(name).trim() || !email || !String(email).trim() || !password || String(password).length < 8) {
      return res.status(400).json({
        success: false,
        message: "Name, valid email, and password (minimum 8 characters) are required."
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const existing = db.prepare("SELECT id, delete_status FROM users WHERE LOWER(email) = LOWER(?)").get(cleanEmail);
    if (existing) {
      return res.status(409).json({
        success: false,
        message: existing.delete_status === 1
          ? "A user with this email exists in the archive."
          : "An account with this email already exists."
      });
    }

    const requestedWsRole = String(workspaceRole || role || "AGENT").toUpperCase();
    const safeWsRole = ALLOWED_WORKSPACE_ROLES.includes(requestedWsRole) ? requestedWsRole : "AGENT";
    const safePermFlags = sanitizePermissionFlagsInput(permissionFlags);

    let verifiedPhoneId = null;
    if (assigned_phone_id) {
      const phoneRow = db.prepare(`
        SELECT id FROM waba_phone_numbers
        WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
      `).get(assigned_phone_id, tenantId);
      if (!phoneRow) {
        return res.status(403).json({
          success: false,
          message: "Assigned phone number does not belong to your workspace."
        });
      }
      verifiedPhoneId = phoneRow.id;
    }

    const newUserId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(String(password), 10);

    db.exec("BEGIN IMMEDIATE TRANSACTION;");
    try {
      // Never promote workspace staff to global ADMIN in users table
      db.prepare(`
        INSERT INTO users (
          id, name, email, phone, role, status, password_hash, assigned_phone_id,
          tenant_id, active_status, delete_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'USER', 'ACTIVE', ?, ?, ?, 1, 0, UTC_TIMESTAMP(), UTC_TIMESTAMP())
      `).run(newUserId, String(name).trim(), cleanEmail, phone ? String(phone).trim() : null, passwordHash, verifiedPhoneId, tenantId);

      db.prepare(`
        INSERT INTO tenant_user_memberships (user_id, tenant_id, role, role_permissions_json)
        VALUES (?, ?, ?, ?)
      `).run(newUserId, tenantId, safeWsRole, safePermFlags ? JSON.stringify(safePermFlags) : null);

      if (phone && String(phone).replace(/\D/g, "").length >= 8) {
        const cleanStaffPhone = String(phone).replace(/\D/g, "");
        db.prepare(`
          INSERT INTO team_members (tenant_id, user_id, name, role, phone, email, can_approve_rates, can_manage_inventory, is_active)
          VALUES (?, ?, ?, ?, ?, ?, 1, 1, 1)
          ON DUPLICATE KEY UPDATE
            user_id = VALUES(user_id),
            name = VALUES(name),
            role = VALUES(role),
            email = VALUES(email),
            is_active = 1
        `).run(tenantId, newUserId, String(name).trim(), safeWsRole, cleanStaffPhone, cleanEmail);
      }

      writeAuditLog(db, {
        tenantId,
        actorUserId: req.user.id,
        action: "WORKSPACE_CREATE_USER",
        entityType: "USER",
        entityId: newUserId,
        metadata: { email: cleanEmail, workspaceRole: safeWsRole, permissionFlags: safePermFlags },
        ipAddress: req.ip || null
      });

      db.exec("COMMIT;");
    } catch (txErr) {
      db.exec("ROLLBACK;");
      throw txErr;
    }

    const created = db.prepare(`
      SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.assigned_phone_id, u.tenant_id, u.created_at,
             m.role AS workspace_role, m.role_permissions_json
      FROM users u
      LEFT JOIN tenant_user_memberships m ON m.user_id = u.id AND m.tenant_id = ?
      WHERE u.id = ?
    `).get(tenantId, newUserId);

    return res.status(201).json({
      success: true,
      message: `Team member '${name}' added to workspace.`,
      data: formatWorkspaceMember(created)
    });
  } catch (err) {
    console.error("[WorkspaceTeam] createWorkspaceUser error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Update workspace team member's workspace role, permission flags, or status within caller's tenant.
 */
async function updateWorkspaceUser(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const { userId } = req.params;
    const { name, phone, status, workspaceRole, role, assigned_phone_id, permissionFlags } = req.body || {};

    const target = db.prepare(`
      SELECT u.*, m.role AS membership_role
      FROM users u
      LEFT JOIN tenant_user_memberships m ON m.user_id = u.id AND m.tenant_id = ?
      WHERE u.id = ? AND COALESCE(u.delete_status, 0) = 0
    `).get(tenantId, userId);

    if (!target || (Number(target.tenant_id || 1) !== tenantId && !target.membership_role)) {
      return res.status(404).json({ success: false, message: "Workspace team member not found." });
    }

    if (isPlatformAdmin(target) && !isPlatformAdmin(req.user)) {
      return res.status(403).json({ success: false, message: "Cannot modify a Platform Super-Admin account." });
    }

    if (req.user.id === userId && status === "SUSPENDED") {
      return res.status(400).json({ success: false, message: "You cannot suspend your own account." });
    }

    if (status && !["ACTIVE", "SUSPENDED"].includes(String(status).toUpperCase())) {
      return res.status(400).json({ success: false, message: "Status must be 'ACTIVE' or 'SUSPENDED'." });
    }

    const reqWsRole = workspaceRole || role;
    let nextWsRole = null;
    if (reqWsRole) {
      const upper = String(reqWsRole).toUpperCase();
      if (!ALLOWED_WORKSPACE_ROLES.includes(upper)) {
        return res.status(400).json({
          success: false,
          message: `Invalid workspace role. Allowed: ${ALLOWED_WORKSPACE_ROLES.join(", ")}`
        });
      }
      if (String(target.membership_role || "").toUpperCase() === "OWNER" && upper !== "OWNER") {
        const ownerCount = db.prepare(`
          SELECT COUNT(*) as cnt FROM tenant_user_memberships WHERE tenant_id = ? AND UPPER(role) = 'OWNER'
        `).get(tenantId)?.cnt || 0;
        if (ownerCount <= 1) {
          return res.status(400).json({ success: false, message: "Cannot demote the sole workspace owner." });
        }
      }
      nextWsRole = upper;
    }

    let nextPhoneId = target.assigned_phone_id;
    if (assigned_phone_id !== undefined) {
      if (!assigned_phone_id) {
        nextPhoneId = null;
      } else {
        const phoneRow = db.prepare(`
          SELECT id FROM waba_phone_numbers
          WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
        `).get(assigned_phone_id, tenantId);
        if (!phoneRow) {
          return res.status(403).json({ success: false, message: "Assigned phone number does not belong to your workspace." });
        }
        nextPhoneId = phoneRow.id;
      }
    }

    db.prepare(`
      UPDATE users
      SET name = COALESCE(?, name),
          phone = ?,
          status = COALESCE(?, status),
          assigned_phone_id = ?,
          updated_at = UTC_TIMESTAMP()
      WHERE id = ?
    `).run(
      name ? String(name).trim() : null,
      phone !== undefined ? (phone ? String(phone).trim() : null) : target.phone,
      status ? String(status).toUpperCase() : null,
      nextPhoneId,
      userId
    );

    const hasPermOverrideUpdate = permissionFlags !== undefined;
    const nextPermFlags = permissionFlags === null ? null : sanitizePermissionFlagsInput(permissionFlags);

    if (nextWsRole || hasPermOverrideUpdate) {
      db.prepare(`
        INSERT INTO tenant_user_memberships (user_id, tenant_id, role, role_permissions_json)
        VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          role = COALESCE(?, role),
          role_permissions_json = CASE WHEN ? = 1 THEN ? ELSE role_permissions_json END,
          updated_at = CURRENT_TIMESTAMP
      `).run(
        userId,
        tenantId,
        nextWsRole || target.membership_role || "AGENT",
        nextPermFlags ? JSON.stringify(nextPermFlags) : null,
        nextWsRole,
        hasPermOverrideUpdate ? 1 : 0,
        nextPermFlags ? JSON.stringify(nextPermFlags) : null
      );
    }

    writeAuditLog(db, {
      tenantId,
      actorUserId: req.user.id,
      action: "WORKSPACE_UPDATE_USER",
      entityType: "USER",
      entityId: userId,
      metadata: {
        previousRole: target.membership_role,
        nextRole: nextWsRole || target.membership_role,
        status: status ? String(status).toUpperCase() : target.status,
        permissionFlags: hasPermOverrideUpdate ? nextPermFlags : undefined
      },
      ipAddress: req.ip || null
    });

    const updated = db.prepare(`
      SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.assigned_phone_id, u.tenant_id, u.created_at, u.last_login_at,
             COALESCE(m.role, CASE WHEN u.role = 'ADMIN' THEN 'OWNER' ELSE 'USER' END) AS workspace_role,
             m.role_permissions_json
      FROM users u
      LEFT JOIN tenant_user_memberships m ON m.user_id = u.id AND m.tenant_id = ?
      WHERE u.id = ?
    `).get(tenantId, userId);

    return res.status(200).json({
      success: true,
      message: "Team member updated successfully.",
      data: formatWorkspaceMember(updated)
    });
  } catch (err) {
    console.error("[WorkspaceTeam] updateWorkspaceUser error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * Remove / soft-delete a workspace member strictly within caller's tenant.
 */
async function deleteWorkspaceUser(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const { userId } = req.params;

    if (req.user.id === userId) {
      return res.status(400).json({ success: false, message: "You cannot delete your own account." });
    }

    const target = db.prepare(`
      SELECT u.*, m.role AS membership_role
      FROM users u
      LEFT JOIN tenant_user_memberships m ON m.user_id = u.id AND m.tenant_id = ?
      WHERE u.id = ? AND COALESCE(u.delete_status, 0) = 0
    `).get(tenantId, userId);

    if (!target || (Number(target.tenant_id || 1) !== tenantId && !target.membership_role)) {
      return res.status(404).json({ success: false, message: "Workspace team member not found." });
    }

    if (isPlatformAdmin(target) || String(target.membership_role || "").toUpperCase() === "OWNER") {
      return res.status(403).json({ success: false, message: "Cannot delete workspace owner or platform administrator." });
    }

    db.prepare("DELETE FROM tenant_user_memberships WHERE user_id = ? AND tenant_id = ?").run(userId, tenantId);

    const otherMemberships = db.prepare("SELECT COUNT(*) as c FROM tenant_user_memberships WHERE user_id = ?").get(userId)?.c || 0;
    if (Number(target.tenant_id || 1) === tenantId && Number(otherMemberships) === 0) {
      db.prepare(`
        UPDATE users
        SET active_status = 0,
            delete_status = 1,
            deleted_at = UTC_TIMESTAMP(),
            deleted_by = ?,
            updated_at = UTC_TIMESTAMP()
        WHERE id = ?
      `).run(req.user.id, userId);
    }

    writeAuditLog(db, {
      tenantId,
      actorUserId: req.user.id,
      action: "WORKSPACE_DELETE_USER",
      entityType: "TEAM",
      entityId: userId,
      resource: "team",
      resourceId: userId,
      decision: "ALLOW",
      reason: `Removed user ${target.email || userId} from workspace`,
      metadata: { email: target.email, name: target.name, multiWorkspacePreserved: Number(otherMemberships) > 0 },
      ipAddress: req.ip || null
    });

    return res.status(200).json({
      success: true,
      message: `Team member '${target.name}' removed from workspace.`
    });
  } catch (err) {
    console.error("[WorkspaceTeam] deleteWorkspaceUser error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function listTeamDirectory(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const rows = db.prepare(`
      SELECT u.id, u.name, u.email, u.status,
             COALESCE(m.role, CASE WHEN u.role = 'ADMIN' THEN 'OWNER' ELSE 'AGENT' END) AS workspace_role
      FROM users u
      LEFT JOIN tenant_user_memberships m ON m.user_id = u.id AND m.tenant_id = ?
      WHERE COALESCE(u.delete_status, 0) = 0
        AND COALESCE(u.active_status, 1) = 1
        AND u.status = 'ACTIVE'
        AND (u.tenant_id = ? OR m.tenant_id = ?)
      ORDER BY u.name ASC
    `).all(tenantId, tenantId, tenantId);

    return res.status(200).json({
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        workspaceRole: String(r.workspace_role || "AGENT").toUpperCase(),
        status: r.status
      }))
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function getWorkspaceAuditLogs(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit || "50", 10) || 50, 1), 200);
    const offset = Math.max(parseInt(req.query.offset || "0", 10) || 0, 0);
    const action = req.query.action ? String(req.query.action).trim() : "";
    const userId = req.query.userId ? String(req.query.userId).trim() : "";
    const entityType = req.query.entityType ? String(req.query.entityType).trim() : "";
    const dateFrom = req.query.dateFrom ? String(req.query.dateFrom).trim() : "";
    const dateTo = req.query.dateTo ? String(req.query.dateTo).trim() : "";
    const search = req.query.search ? String(req.query.search).trim() : "";

    const where = ["a.tenant_id = ?"];
    const params = [tenantId];
    if (action) {
      where.push("a.action = ?");
      params.push(action);
    }
    if (userId) {
      where.push("a.user_id = ?");
      params.push(userId);
    }
    if (entityType) {
      where.push("a.entity_type = ?");
      params.push(entityType);
    }
    if (dateFrom) {
      where.push("a.created_at >= ?");
      params.push(`${dateFrom} 00:00:00`);
    }
    if (dateTo) {
      where.push("a.created_at <= ?");
      params.push(`${dateTo} 23:59:59`);
    }
    if (search) {
      where.push("(a.action LIKE ? OR a.entity_id LIKE ? OR a.target_id LIKE ? OR a.details LIKE ? OR u.name LIKE ? OR u.email LIKE ?)");
      const like = `%${search}%`;
      params.push(like, like, like, like, like, like);
    }

    const whereSql = where.join(" AND ");
    const logs = db.prepare(`
      SELECT a.*, u.name AS user_name, u.email AS user_email
      FROM audit_logs a
      LEFT JOIN users u ON a.user_id = u.id
      WHERE ${whereSql}
      ORDER BY a.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset);

    const total = db.prepare(`
      SELECT COUNT(*) AS count
      FROM audit_logs a
      LEFT JOIN users u ON a.user_id = u.id
      WHERE ${whereSql}
    `).get(...params)?.count || 0;

    return res.status(200).json({
      success: true,
      data: logs,
      total,
      limit,
      offset
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function getWorkspaceSandboxMode(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const row = db.prepare("SELECT id, name, slug, is_sandbox FROM tenants WHERE id = ? LIMIT 1").get(tenantId);
    if (!row) {
      return res.status(404).json({ success: false, message: "Workspace tenant not found." });
    }
    return res.json({
      success: true,
      tenantId: Number(row.id),
      isSandbox: Boolean(Number(row.is_sandbox) === 1),
      mode: Number(row.is_sandbox) === 1 ? "SANDBOX" : "LIVE"
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function updateWorkspaceSandboxMode(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const desiredSandbox = Boolean(req.body?.isSandbox ?? req.body?.is_sandbox ?? (String(req.body?.mode || "").toUpperCase() === "SANDBOX"));

    if (desiredSandbox && !isPlatformAdmin(req.user)) {
      if (tenantId === 1) {
        return res.status(403).json({
          success: false,
          code: "SANDBOX_PRODUCTION_GUARD",
          message: "Primary live workspace cannot be switched into Sandbox mode by non-platform users. Provision a dedicated Sandbox workspace instead."
        });
      }
      const paidTx = db.prepare("SELECT COUNT(*) as c FROM universal_transactions WHERE tenant_id = ? AND payment_status IN ('PAID', 'SETTLED') AND COALESCE(delete_status, 0) = 0").get(tenantId)?.c || 0;
      const paidOrders = db.prepare("SELECT COUNT(*) as c FROM unified_orders WHERE tenant_id = ? AND payment_status IN ('PAID', 'SETTLED')").get(tenantId)?.c || 0;
      if ((Number(paidTx) + Number(paidOrders)) > 0) {
        return res.status(409).json({
          success: false,
          code: "SANDBOX_LIVE_TRANSACTIONS_EXIST",
          message: "Cannot convert a workspace with settled live payments into Sandbox mode. Create a dedicated Sandbox workspace instead."
        });
      }
    }

    db.prepare("UPDATE tenants SET is_sandbox = ? WHERE id = ?").run(desiredSandbox ? 1 : 0, tenantId);
    writeAuditLog(db, {
      tenantId,
      actorUserId: req.user?.id || "system",
      action: "WORKSPACE_SANDBOX_MODE",
      entityType: "TENANT",
      entityId: String(tenantId),
      metadata: { isSandbox: desiredSandbox, mode: desiredSandbox ? "SANDBOX" : "LIVE" },
      ipAddress: req.ip || "127.0.0.1"
    });
    return res.json({
      success: true,
      tenantId,
      isSandbox: desiredSandbox,
      mode: desiredSandbox ? "SANDBOX" : "LIVE"
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

export {
  listWorkspaceUsers,
  createWorkspaceUser,
  updateWorkspaceUser,
  deleteWorkspaceUser,
  listTeamDirectory,
  getWorkspaceAuditLogs,
  getWorkspaceSandboxMode,
  updateWorkspaceSandboxMode
};

export default {
  listWorkspaceUsers,
  createWorkspaceUser,
  updateWorkspaceUser,
  deleteWorkspaceUser,
  listTeamDirectory,
  getWorkspaceAuditLogs,
  getWorkspaceSandboxMode,
  updateWorkspaceSandboxMode
};
