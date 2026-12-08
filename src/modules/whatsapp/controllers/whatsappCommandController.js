import { db } from "../../../shared/index.js";
import whatsappCommandService from "../services/whatsappCommandService.js";

function getAuthorizedStaffSummary(tenantId) {
  const numericTenantId = Number(tenantId) || 1;
  const byPhone = new Map();

  try {
    const members = db.prepare(`
      SELECT id, name, role, phone, email, can_approve_rates, can_manage_inventory
      FROM team_members
      WHERE tenant_id = ? AND is_active = 1 AND COALESCE(delete_status, 0) = 0
      ORDER BY id ASC
    `).all(numericTenantId);
    for (const m of members) {
      const digits = String(m.phone || "").replace(/\D/g, "");
      if (digits.length >= 8) {
        byPhone.set(digits.slice(-10), {
          id: m.id,
          name: m.name,
          role: m.role || "STAFF",
          phone: m.phone,
          email: m.email || null
        });
      }
    }
  } catch (_) {}

  try {
    const users = db.prepare(`
      SELECT u.id, u.name, u.email, u.phone, COALESCE(tum.role, u.role) as role
      FROM users u
      LEFT JOIN tenant_user_memberships tum ON tum.user_id = u.id AND tum.tenant_id = ?
      WHERE (u.tenant_id = ? OR tum.tenant_id = ?)
        AND COALESCE(UPPER(u.status), 'ACTIVE') NOT IN ('INACTIVE', 'DISABLED', 'SUSPENDED', 'DELETED')
        AND u.phone IS NOT NULL AND TRIM(u.phone) != ''
    `).all(numericTenantId, numericTenantId, numericTenantId);
    for (const u of users) {
      const digits = String(u.phone || "").replace(/\D/g, "");
      const key = digits.slice(-10);
      if (digits.length >= 8 && !byPhone.has(key)) {
        const normRole = String(u.role || "OWNER").toUpperCase();
        byPhone.set(key, {
          id: u.id,
          name: u.name || u.email || "Workspace Owner",
          role: normRole === "ADMIN" && byPhone.size === 0 ? "OWNER" : normRole,
          phone: u.phone,
          email: u.email || null
        });
      }
    }
  } catch (err) {
    console.warn("[whatsappCommandController] users staff phone lookup fallback:", err.message);
  }

  return Array.from(byPhone.values());
}

async function listCommands(req, res) {
  try {
    const tenantId = req.tenantId || req.user?.tenant_id || 1;
    const includeInactive = req.query.includeInactive === "true" || req.query.includeInactive === "1";
    const commands = whatsappCommandService.listCommands(tenantId, { includeInactive });
    const authorizedStaff = getAuthorizedStaffSummary(tenantId);
    return res.status(200).json({ success: true, commands, authorizedStaff });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function createOrUpdateCommand(req, res) {
  try {
    const tenantId = req.tenantId || req.user?.tenant_id || 1;
    const userId = req.user?.id || "admin";
    const payload = { ...req.body, ...(req.params.id ? { id: req.params.id } : {}) };
    const command = whatsappCommandService.upsertCommand(tenantId, payload, userId);
    return res.status(req.params.id ? 200 : 201).json({ success: true, command });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function bulkSaveCommands(req, res) {
  try {
    const tenantId = req.tenantId || req.user?.tenant_id || 1;
    const userId = req.user?.id || "admin";
    const list = Array.isArray(req.body?.commands) ? req.body.commands : [];
    const saved = [];
    for (const item of list) {
      if (!item?.keyword) continue;
      saved.push(whatsappCommandService.upsertCommand(tenantId, item, userId));
    }
    const commands = whatsappCommandService.listCommands(tenantId, { includeInactive: true });
    const authorizedStaff = getAuthorizedStaffSummary(tenantId);
    return res.status(200).json({ success: true, commands, authorizedStaff, savedCount: saved.length });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function deleteCommand(req, res) {
  try {
    const tenantId = req.tenantId || req.user?.tenant_id || 1;
    const userId = req.user?.id || "admin";
    const result = whatsappCommandService.deleteCommand(tenantId, req.params.id, userId);
    return res.status(200).json(result);
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

export {
  listCommands,
  createOrUpdateCommand,
  bulkSaveCommands,
  deleteCommand
};

export default {
  listCommands,
  createOrUpdateCommand,
  bulkSaveCommands,
  deleteCommand
};