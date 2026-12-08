import { listLines,
  getLineImpact,
  changeOrReplaceLine,
  disconnectLine,
  reconnectLine,
  removeLineSafely } from "../services/whatsappLineLifecycleService.js";
import { isPlatformAdmin, isWorkspaceAdmin } from "../../../shared/index.js";

function requireWorkspaceAdminOrPlatform(req, res) {
  if (!req.user || (!isPlatformAdmin(req.user) && !isWorkspaceAdmin(req.user))) {
    res.status(403).json({
      success: false,
      message: "Forbidden: Workspace Owner or Admin privileges are required."
    });
    return false;
  }
  return true;
}

function requireSuperAdmin(req, res) {
  if (!req.user || !isPlatformAdmin(req.user)) {
    res.status(403).json({
      success: false,
      message: "Forbidden: Super Admin privileges are required."
    });
    return false;
  }
  return true;
}

function handleError(res, err, fallbackMessage) {
  const status = err?.statusCode || 500;
  return res.status(status).json({
    success: false,
    code: err?.code,
    message: err?.message || fallbackMessage
  });
}

// ==================== WORKSPACE OWNER / ADMIN ====================

async function listWorkspaceLines(req, res) {
  if (!requireWorkspaceAdminOrPlatform(req, res)) return;
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const lines = listLines(tenantId);
    const activeLinesCount = lines.filter((l) => Number(l.is_active) === 1).length;
    res.json({
      success: true,
      tenantId,
      lines,
      activeLinesCount,
      totalLinesCount: lines.length
    });
  } catch (err) {
    handleError(res, err, "Failed to list workspace WhatsApp lines.");
  }
}

async function getWorkspaceLineImpact(req, res) {
  if (!requireWorkspaceAdminOrPlatform(req, res)) return;
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const result = getLineImpact(req.params.id, req.user, { targetTenantId: tenantId });
    res.json({ success: true, ...result });
  } catch (err) {
    handleError(res, err, "Failed to inspect WhatsApp line dependencies.");
  }
}

async function changeWorkspaceLine(req, res) {
  if (!requireWorkspaceAdminOrPlatform(req, res)) return;
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const line = await changeOrReplaceLine(req.params.id, req.body || {}, req.user, { targetTenantId: tenantId });
    res.json({
      success: true,
      message: "WhatsApp Business line updated successfully.",
      line
    });
  } catch (err) {
    handleError(res, err, "Failed to update WhatsApp Business line.");
  }
}

async function disconnectWorkspaceLine(req, res) {
  if (!requireWorkspaceAdminOrPlatform(req, res)) return;
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const reason = req.body?.reason || null;
    const line = await disconnectLine(req.params.id, req.user, { targetTenantId: tenantId, reason });
    res.json({
      success: true,
      message: "WhatsApp Business line disconnected. Historical conversations and bookings remain preserved.",
      line
    });
  } catch (err) {
    handleError(res, err, "Failed to disconnect WhatsApp Business line.");
  }
}

async function reconnectWorkspaceLine(req, res) {
  if (!requireWorkspaceAdminOrPlatform(req, res)) return;
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const token = req.body?.token || req.body?.accessToken || req.body?.access_token || null;
    const reason = req.body?.reason || null;
    const line = await reconnectLine(req.params.id, req.user, { targetTenantId: tenantId, token, reason });
    res.json({
      success: true,
      message: "WhatsApp Business line reconnected and active.",
      line
    });
  } catch (err) {
    handleError(res, err, "Failed to reconnect WhatsApp Business line.");
  }
}

async function removeWorkspaceLine(req, res) {
  if (!requireWorkspaceAdminOrPlatform(req, res)) return;
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const replacementLineId = req.body?.replacementLineId || req.body?.replacement_line_id || null;
    const reason = req.body?.reason || null;
    const result = await removeLineSafely(req.params.id, req.user, {
      targetTenantId: tenantId,
      replacementLineId,
      reason
    });
    res.json({
      ...result,
      message: "WhatsApp Business line safely unbound and removed. Historical messages, contacts, and bookings remain preserved."
    });
  } catch (err) {
    handleError(res, err, "Failed to remove WhatsApp Business line.");
  }
}

// ==================== PLATFORM SUPER ADMIN ====================

function parseAdminTenantId(req, res) {
  const tenantId = Number(req.params.tenantId);
  if (!Number.isSafeInteger(tenantId) || tenantId < 1) {
    res.status(400).json({ success: false, message: "Invalid tenantId parameter." });
    return null;
  }
  return tenantId;
}

async function listTenantLinesAdmin(req, res) {
  if (!requireSuperAdmin(req, res)) return;
  const tenantId = parseAdminTenantId(req, res);
  if (!tenantId) return;
  try {
    const lines = listLines(tenantId);
    const activeLinesCount = lines.filter((l) => Number(l.is_active) === 1).length;
    res.json({
      success: true,
      tenantId,
      lines,
      activeLinesCount,
      totalLinesCount: lines.length
    });
  } catch (err) {
    handleError(res, err, "Failed to list tenant WhatsApp lines.");
  }
}

async function getTenantLineImpactAdmin(req, res) {
  if (!requireSuperAdmin(req, res)) return;
  const tenantId = parseAdminTenantId(req, res);
  if (!tenantId) return;
  try {
    const result = getLineImpact(req.params.id, req.user, { targetTenantId: tenantId });
    res.json({ success: true, tenantId, ...result });
  } catch (err) {
    handleError(res, err, "Failed to inspect tenant WhatsApp line dependencies.");
  }
}

async function changeTenantLineAdmin(req, res) {
  if (!requireSuperAdmin(req, res)) return;
  const tenantId = parseAdminTenantId(req, res);
  if (!tenantId) return;
  try {
    const line = await changeOrReplaceLine(req.params.id, req.body || {}, req.user, { targetTenantId: tenantId });
    res.json({
      success: true,
      tenantId,
      message: "Tenant WhatsApp Business line updated by Super Admin.",
      line
    });
  } catch (err) {
    handleError(res, err, "Failed to update tenant WhatsApp Business line.");
  }
}

async function disconnectTenantLineAdmin(req, res) {
  if (!requireSuperAdmin(req, res)) return;
  const tenantId = parseAdminTenantId(req, res);
  if (!tenantId) return;
  try {
    const reason = req.body?.reason || "Force disconnected by Super Admin";
    const line = await disconnectLine(req.params.id, req.user, { targetTenantId: tenantId, reason });
    res.json({
      success: true,
      tenantId,
      message: "Tenant WhatsApp Business line force-disconnected by Super Admin.",
      line
    });
  } catch (err) {
    handleError(res, err, "Failed to disconnect tenant WhatsApp Business line.");
  }
}

async function reconnectTenantLineAdmin(req, res) {
  if (!requireSuperAdmin(req, res)) return;
  const tenantId = parseAdminTenantId(req, res);
  if (!tenantId) return;
  try {
    const token = req.body?.token || req.body?.accessToken || req.body?.access_token || null;
    const reason = req.body?.reason || "Reconnected by Super Admin";
    const line = await reconnectLine(req.params.id, req.user, { targetTenantId: tenantId, token, reason });
    res.json({
      success: true,
      tenantId,
      message: "Tenant WhatsApp Business line reconnected by Super Admin.",
      line
    });
  } catch (err) {
    handleError(res, err, "Failed to reconnect tenant WhatsApp Business line.");
  }
}

async function removeTenantLineAdmin(req, res) {
  if (!requireSuperAdmin(req, res)) return;
  const tenantId = parseAdminTenantId(req, res);
  if (!tenantId) return;
  try {
    const replacementLineId = req.body?.replacementLineId || req.body?.replacement_line_id || null;
    const reason = req.body?.reason || "Removed by Super Admin";
    const result = await removeLineSafely(req.params.id, req.user, {
      targetTenantId: tenantId,
      replacementLineId,
      reason
    });
    res.json({
      ...result,
      tenantId,
      message: "Tenant WhatsApp Business line safely unbound and removed by Super Admin."
    });
  } catch (err) {
    handleError(res, err, "Failed to remove tenant WhatsApp Business line.");
  }
}

export {
  listWorkspaceLines,
  getWorkspaceLineImpact,
  changeWorkspaceLine,
  disconnectWorkspaceLine,
  reconnectWorkspaceLine,
  removeWorkspaceLine,
  listTenantLinesAdmin,
  getTenantLineImpactAdmin,
  changeTenantLineAdmin,
  disconnectTenantLineAdmin,
  reconnectTenantLineAdmin,
  removeTenantLineAdmin
};

export default {
  listWorkspaceLines,
  getWorkspaceLineImpact,
  changeWorkspaceLine,
  disconnectWorkspaceLine,
  reconnectWorkspaceLine,
  removeWorkspaceLine,
  listTenantLinesAdmin,
  getTenantLineImpactAdmin,
  changeTenantLineAdmin,
  disconnectTenantLineAdmin,
  reconnectTenantLineAdmin,
  removeTenantLineAdmin
};