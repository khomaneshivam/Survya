import { db, setSetting } from "../../../shared/index.js";
import { getAsyncPool } from "../../../shared/index.js";
import { cryptoUtil } from "../../../shared/index.js";
import metaWhatsAppService from "./metaWhatsAppService.js";
import { isPlatformAdmin, isWorkspaceAdmin } from "../../../shared/index.js";
import { runtimeCache } from "../../workflows/index.js";

function isLineStatusActive(row) {
  if (!row) return false;
  if (Number(row.delete_status || 0) === 1 || row.deleted_at) return false;
  if (row.is_active !== undefined && row.is_active !== null && Number(row.is_active) === 0) return false;
  if (row.active_status !== undefined && row.active_status !== null && Number(row.active_status) === 0) return false;
  const st = String(row.status || "").toUpperCase();
  return !["DISCONNECTED", "REMOVED", "INACTIVE"].includes(st);
}

function sanitizeLineRecord(row) {
  if (!row) return null;
  const resolvedToken = metaWhatsAppService.resolveLineAccessToken(row, { tenantId: row.tenant_id }) || null;
  const { access_token, access_token_enc, ...safe } = row;
  return {
    ...safe,
    is_active: isLineStatusActive(row) ? 1 : 0,
    has_token: Boolean(resolvedToken && resolvedToken.trim()),
    access_token_preview: resolvedToken && resolvedToken.length >= 12
      ? `${resolvedToken.substring(0, 8)}••••••••${resolvedToken.slice(-6)}`
      : (resolvedToken ? "••••••••" : null),
    token_type: row.token_type || "PERMANENT"
  };
}

function logLifecycleAudit({
  actorUser,
  tenantId,
  action,
  lineId,
  oldPhoneNumberId = null,
  newPhoneNumberId = null,
  reason = null,
  extra = {}
}) {
  try {
    db.prepare(`
      INSERT INTO audit_logs (tenant_id, user_id, action, target_id, details, created_at)
      VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())
    `).run(
      Number(tenantId) || 1,
      actorUser?.id || null,
      action,
      String(lineId || ""),
      JSON.stringify({
        actor_user_id: actorUser?.id || null,
        actor_email: actorUser?.email || null,
        actor_role: isPlatformAdmin(actorUser) ? "SUPER_ADMIN" : (actorUser?.workspace_role || actorUser?.role || "ADMIN"),
        tenant_id: Number(tenantId) || 1,
        line_id: String(lineId || ""),
        old_phone_number_id: oldPhoneNumberId,
        new_phone_number_id: newPhoneNumberId,
        reason: reason ? String(reason).trim() : null,
        timestamp: new Date().toISOString(),
        ...extra
      })
    );
  } catch (e) {
    console.warn("[whatsappLineLifecycle] audit log note:", e.message);
  }
}

function invalidateCachesForLine(tenantId, phoneNumberId = null) {
  try {
    if (typeof metaWhatsAppService.invalidateLineCache === "function") {
      metaWhatsAppService.invalidateLineCache(tenantId, phoneNumberId);
    } else if (typeof metaWhatsAppService.clearTemplateCache === "function") {
      metaWhatsAppService.clearTemplateCache();
    }
  } catch (_) {}
  try {
    // runtimeCache imported at module top
    if (typeof runtimeCache.invalidateTriggers === "function") {
      runtimeCache.invalidateTriggers(tenantId);
    }
  } catch (_) {}
}

function syncTenant1DefaultSetting(tenantId) {
  if (Number(tenantId) !== 1) return;
  try {
    const activeDefault = db.prepare(`
      SELECT phone_number_id FROM waba_phone_numbers
      WHERE COALESCE(tenant_id, 1) = 1
        AND COALESCE(delete_status, 0) = 0
        AND deleted_at IS NULL
        AND COALESCE(is_active, 1) = 1
        AND UPPER(COALESCE(status, '')) NOT IN ('DISCONNECTED', 'REMOVED', 'INACTIVE')
      ORDER BY is_default DESC, created_at DESC LIMIT 1
    `).get();
    setSetting("WHATSAPP_PHONE_NUMBER_ID", activeDefault?.phone_number_id || null);
  } catch (_) {}
}

function findLineByIdOrPhone(lineIdOrPhoneId, tenantId = null, { includeRemoved = false } = {}) {
  const key = String(lineIdOrPhoneId || "").trim();
  if (!key) return null;
  let sql = `
    SELECT * FROM waba_phone_numbers
    WHERE (id = ? OR phone_number_id = ?)
  `;
  const params = [key, key];
  if (tenantId !== null && tenantId !== undefined) {
    sql += " AND COALESCE(tenant_id, 1) = ?";
    params.push(Number(tenantId));
  }
  if (!includeRemoved) {
    sql += " AND COALESCE(delete_status, 0) = 0 AND deleted_at IS NULL AND UPPER(COALESCE(status, '')) <> 'REMOVED'";
  }
  sql += " ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, COALESCE(delete_status, 0) ASC LIMIT 1";
  params.push(key);
  return db.prepare(sql).get(...params) || null;
}

function assertLineAccess(lineIdOrPhoneId, actorUser, { targetTenantId = null } = {}) {
  if (!actorUser || (!isPlatformAdmin(actorUser) && !isWorkspaceAdmin(actorUser))) {
    const err = new Error("Forbidden: Workspace Owner or Admin privileges are required.");
    err.statusCode = 403;
    throw err;
  }

  const callerTenantId = Number(actorUser.tenant_id || 1);
  const requestedTenantId = targetTenantId !== null && targetTenantId !== undefined ? Number(targetTenantId) : null;
  if (requestedTenantId !== null && !isPlatformAdmin(actorUser) && requestedTenantId !== callerTenantId) {
    const err = new Error("Forbidden: Cannot manage another tenant workspace's WhatsApp lines.");
    err.statusCode = 403;
    throw err;
  }

  const line = findLineByIdOrPhone(lineIdOrPhoneId, null, { includeRemoved: false });
  if (!line) {
    const err = new Error("WhatsApp line not found.");
    err.statusCode = 404;
    throw err;
  }

  const ownerTenantId = Number(line.tenant_id || 1);
  if (!isPlatformAdmin(actorUser) && ownerTenantId !== callerTenantId) {
    const err = new Error("Forbidden: WhatsApp line belongs to another workspace.");
    err.statusCode = 403;
    throw err;
  }
  if (requestedTenantId !== null && ownerTenantId !== requestedTenantId) {
    const err = new Error("WhatsApp line does not belong to the specified workspace.");
    err.statusCode = 404;
    throw err;
  }

  return { line, tenantId: ownerTenantId };
}

function listLines(tenantId) {
  const numericTenantId = Number(tenantId) || 1;
  const rows = db.prepare(`
    SELECT
      p.*,
      u.name as registered_by_name,
      (SELECT COUNT(*) FROM users u2 WHERE u2.assigned_phone_id = p.id AND COALESCE(u2.delete_status, 0) = 0) as assigned_users_count,
      (SELECT COUNT(*) FROM campaigns c WHERE (c.phone_number_id = p.phone_number_id OR c.phone_number_id = p.id) AND c.tenant_id = p.tenant_id AND COALESCE(c.delete_status, 0) = 0) as campaigns_count,
      (SELECT COUNT(*) FROM conversation_flows f WHERE (f.phone_number_id = p.phone_number_id OR f.phone_number_id = p.id) AND f.tenant_id = p.tenant_id AND COALESCE(f.delete_status, 0) = 0) as flows_count,
      (SELECT COUNT(*) FROM inapp_experiences ie WHERE (ie.assigned_phone_number_id = p.phone_number_id OR ie.assigned_phone_number_id = p.id) AND ie.tenant_id = p.tenant_id AND COALESCE(ie.delete_status, 0) = 0) as experiences_count
    FROM waba_phone_numbers p
    LEFT JOIN users u ON p.registered_by = u.id
    WHERE COALESCE(p.tenant_id, 1) = ?
      AND COALESCE(p.delete_status, 0) = 0
      AND p.deleted_at IS NULL
      AND UPPER(COALESCE(p.status, '')) <> 'REMOVED'
    ORDER BY p.is_default DESC, COALESCE(p.is_active, 1) DESC, p.created_at DESC
  `).all(numericTenantId);

  return rows.map(sanitizeLineRecord);
}

function getLineImpact(lineIdOrPhoneId, actorUser, { targetTenantId = null } = {}) {
  const { line, tenantId } = assertLineAccess(lineIdOrPhoneId, actorUser, { targetTenantId });
  const pid = String(line.phone_number_id);
  const lid = String(line.id);

  let flowsCount = 0;
  try {
    const cf = Number(db.prepare(`
      SELECT COUNT(*) as c FROM conversation_flows
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 AND phone_number_id IN (?, ?)
    `).get(tenantId, pid, lid)?.c || 0);
    const wt = Number(db.prepare(`
      SELECT COUNT(*) as c FROM workflow_triggers
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 AND phone_number_id IN (?, ?)
    `).get(tenantId, pid, lid)?.c || 0);
    flowsCount = cf + wt;
  } catch (_) {}

  let experiencesCount = 0;
  try {
    experiencesCount = Number(db.prepare(`
      SELECT COUNT(*) as c FROM inapp_experiences
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 AND assigned_phone_number_id IN (?, ?)
    `).get(tenantId, pid, lid)?.c || 0);
  } catch (_) {}

  let campaignsCount = 0;
  try {
    campaignsCount = Number(db.prepare(`
      SELECT COUNT(*) as c FROM campaigns
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
        AND UPPER(COALESCE(status, 'DRAFT')) IN ('DRAFT', 'SCHEDULED', 'QUEUED', 'RUNNING', 'PENDING')
        AND phone_number_id IN (?, ?)
    `).get(tenantId, pid, lid)?.c || 0);
  } catch (_) {}

  let chatLinksCount = 0;
  try {
    chatLinksCount = Number(db.prepare(`
      SELECT COUNT(*) as c FROM chat_links
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 AND phone_number_id IN (?, ?)
    `).get(tenantId, pid, lid)?.c || 0);
  } catch (_) {}

  let assignedUsersCount = 0;
  try {
    assignedUsersCount = Number(db.prepare(`
      SELECT COUNT(*) as c FROM users
      WHERE COALESCE(tenant_id, 1) = ? AND COALESCE(delete_status, 0) = 0 AND assigned_phone_id = ?
    `).get(tenantId, lid)?.c || 0);
  } catch (_) {}

  const activeSiblings = listLines(tenantId)
    .filter((s) => s.id !== lid && Number(s.is_active) === 1);

  return {
    line: sanitizeLineRecord(line),
    impacts: {
      flowsCount,
      experiencesCount,
      campaignsCount,
      chatLinksCount,
      assignedUsersCount,
      isDefault: Boolean(line.is_default),
      isLastActiveLine: activeSiblings.length === 0
    },
    activeSiblings
  };
}

async function changeOrReplaceLine(lineIdOrPhoneId, payload = {}, actorUser, { targetTenantId = null } = {}) {
  const { line, tenantId } = assertLineAccess(lineIdOrPhoneId, actorUser, { targetTenantId });

  const oldPhoneId = String(line.phone_number_id);
  const nextPhoneId = String(payload.phone_number_id || payload.phoneNumberId || oldPhoneId).trim();
  const nextWabaId = payload.waba_id !== undefined || payload.wabaId !== undefined
    ? (String(payload.waba_id ?? payload.wabaId ?? "").trim() || null)
    : line.waba_id;
  let nextDisplayPhone = String(payload.display_phone_number || payload.phone_number || payload.phoneNumber || line.phone_number || "").trim();
  let nextVerifiedName = String(payload.verified_name || payload.display_name || payload.displayName || line.display_name || "").trim();
  const rawTokenInput = payload.access_token ?? payload.accessToken ?? payload.token;
  const cleanToken = (rawTokenInput && typeof rawTokenInput === "string" && !rawTokenInput.includes("••••") && !rawTokenInput.startsWith("EAAX_") && !/placeholder/i.test(rawTokenInput))
    ? rawTokenInput.trim()
    : null;
  const reason = payload.reason || null;
  const verifyWithMeta = Boolean(payload.verifyWithMeta || payload.verify_with_meta);
  const makeDefault = payload.is_default !== undefined || payload.isDefault !== undefined
    ? Boolean(payload.is_default ?? payload.isDefault)
    : Boolean(line.is_default);

  if (!nextPhoneId) {
    const err = new Error("Phone Number ID cannot be empty.");
    err.statusCode = 400;
    throw err;
  }

  // Prevent colliding with another active line across tenants
  const dup = db.prepare(`
    SELECT id, tenant_id FROM waba_phone_numbers
    WHERE phone_number_id = ? AND id <> ? AND COALESCE(delete_status, 0) = 0 AND deleted_at IS NULL
    LIMIT 1
  `).get(nextPhoneId, line.id);
  if (dup) {
    const err = new Error(`Phone Number ID '${nextPhoneId}' is already connected to another active line.`);
    err.statusCode = 409;
    throw err;
  }

  let qualityRating = line.quality_rating || "GREEN";
  const currentStatusUpper = String(line.status || "").toUpperCase();
  let metaStatus = (cleanToken || currentStatusUpper === "EXPIRED" || !isLineStatusActive(line))
    ? "ACTIVE"
    : (line.status || "ACTIVE");

  if (verifyWithMeta) {
    const tokenForCheck = cleanToken || metaWhatsAppService.resolveLineAccessToken(line, { tenantId });
    if (!tokenForCheck) {
      const err = new Error("Cannot verify with Meta: no access token configured or supplied.");
      err.statusCode = 400;
      throw err;
    }
    const resp = await fetch(`${metaWhatsAppService.getMetaBaseUrl()}/${nextPhoneId}?fields=id,verified_name,display_phone_number,quality_rating,code_verification_status,status`, {
      headers: { Authorization: `Bearer ${tokenForCheck}` },
      signal: AbortSignal.timeout(12000)
    });
    const metaData = await resp.json();
    if (!resp.ok || metaData.error) {
      const err = new Error(metaData.error?.message || "Meta Graph API rejected the updated line credentials.");
      err.statusCode = resp.status || 400;
      throw err;
    }
    qualityRating = metaData.quality_rating || qualityRating;
    const rawMetaState = String(metaData.status || "").toUpperCase();
    // Ignore stale code_verification_status === 'EXPIRED' when Meta returns 200 OK
    metaStatus = ["RESTRICTED", "FLAGGED", "BANNED"].includes(rawMetaState) ? rawMetaState : "ACTIVE";
    if (!payload.verified_name && !payload.display_name && !payload.displayName && metaData.verified_name) {
      nextVerifiedName = metaData.verified_name;
    }
    if (!payload.display_phone_number && !payload.phone_number && !payload.phoneNumber && metaData.display_phone_number) {
      nextDisplayPhone = metaData.display_phone_number;
    }
  }

  if (!nextDisplayPhone || !nextVerifiedName) {
    const err = new Error("Display phone number and verified/label name are required.");
    err.statusCode = 400;
    throw err;
  }

  const encryptedToken = cleanToken ? cryptoUtil.encrypt(cleanToken) : null;
  const pool = getAsyncPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    if (makeDefault) {
      await conn.query("UPDATE waba_phone_numbers SET is_default = 0 WHERE COALESCE(tenant_id, 1) = ? AND id <> ?", [tenantId, line.id]);
    }

    await conn.query(
      `UPDATE waba_phone_numbers
       SET phone_number_id = ?,
           waba_id = ?,
           phone_number = ?,
           display_name = ?,
           quality_rating = ?,
           status = ?,
           is_active = 1,
           active_status = 1,
           is_default = ?,
           disconnected_at = NULL,
           disconnect_reason = NULL,
           token_expired_at = NULL,
           last_error = NULL,
           access_token = CASE WHEN ? IS NOT NULL THEN NULL ELSE access_token END,
           access_token_enc = COALESCE(?, access_token_enc),
           last_verified_at = CASE WHEN ? = 1 THEN UTC_TIMESTAMP() ELSE last_verified_at END,
           updated_at = UTC_TIMESTAMP()
       WHERE id = ? AND COALESCE(tenant_id, 1) = ?`,
      [
        nextPhoneId,
        nextWabaId,
        nextDisplayPhone,
        nextVerifiedName,
        qualityRating,
        metaStatus,
        makeDefault ? 1 : 0,
        cleanToken,
        encryptedToken,
        verifyWithMeta ? 1 : 0,
        line.id,
        tenantId
      ]
    );

    if (oldPhoneId !== nextPhoneId) {
      await conn.query(
        "UPDATE inapp_experiences SET assigned_phone_number_id = ? WHERE tenant_id = ? AND assigned_phone_number_id = ?",
        [nextPhoneId, tenantId, oldPhoneId]
      );
      await conn.query(
        "UPDATE conversation_flows SET phone_number_id = ? WHERE tenant_id = ? AND phone_number_id = ?",
        [nextPhoneId, tenantId, oldPhoneId]
      );
      await conn.query(
        "UPDATE workflow_triggers SET phone_number_id = ? WHERE tenant_id = ? AND phone_number_id = ?",
        [nextPhoneId, tenantId, oldPhoneId]
      );
      await conn.query(
        "UPDATE chat_links SET phone_number_id = ?, phone_number = ? WHERE tenant_id = ? AND phone_number_id = ?",
        [nextPhoneId, nextDisplayPhone, tenantId, oldPhoneId]
      );
      await conn.query(
        "UPDATE campaigns SET phone_number_id = ? WHERE tenant_id = ? AND phone_number_id = ? AND COALESCE(delete_status, 0) = 0",
        [nextPhoneId, tenantId, oldPhoneId]
      );
    }

    await conn.commit();
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    throw err;
  } finally {
    conn.release();
  }

  if (makeDefault || oldPhoneId !== nextPhoneId) {
    syncTenant1DefaultSetting(tenantId);
  }
  invalidateCachesForLine(tenantId, nextPhoneId);
  logLifecycleAudit({
    actorUser,
    tenantId,
    action: "LINE_CHANGED",
    lineId: line.id,
    oldPhoneNumberId: oldPhoneId,
    newPhoneNumberId: nextPhoneId,
    reason,
    extra: {
      waba_id: nextWabaId,
      token_updated: Boolean(cleanToken),
      verified_with_meta: verifyWithMeta
    }
  });

  const updated = findLineByIdOrPhone(line.id, tenantId, { includeRemoved: false });
  return sanitizeLineRecord(updated);
}

async function disconnectLine(lineIdOrPhoneId, actorUser, { targetTenantId = null, reason = null } = {}) {
  const { line, tenantId } = assertLineAccess(lineIdOrPhoneId, actorUser, { targetTenantId });
  const pool = getAsyncPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `UPDATE waba_phone_numbers
       SET status = 'DISCONNECTED',
           is_active = 0,
           active_status = 0,
           is_default = 0,
           disconnected_at = UTC_TIMESTAMP(),
           disconnect_reason = ?,
           updated_at = UTC_TIMESTAMP()
       WHERE id = ? AND COALESCE(tenant_id, 1) = ?`,
      [reason ? String(reason).trim() : null, line.id, tenantId]
    );
    await conn.commit();
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    throw err;
  } finally {
    conn.release();
  }

  syncTenant1DefaultSetting(tenantId);
  invalidateCachesForLine(tenantId, line.phone_number_id);
  logLifecycleAudit({
    actorUser,
    tenantId,
    action: "LINE_DISCONNECTED",
    lineId: line.id,
    oldPhoneNumberId: line.phone_number_id,
    newPhoneNumberId: line.phone_number_id,
    reason
  });

  const updated = findLineByIdOrPhone(line.id, tenantId, { includeRemoved: false });
  return sanitizeLineRecord(updated);
}

async function reconnectLine(lineIdOrPhoneId, actorUser, { targetTenantId = null, token = null, reason = null } = {}) {
  const { line, tenantId } = assertLineAccess(lineIdOrPhoneId, actorUser, { targetTenantId });
  const cleanToken = (token && typeof token === "string" && !token.includes("••••") && !token.startsWith("EAAX_")) ? token.trim() : null;
  const encToken = cleanToken ? cryptoUtil.encrypt(cleanToken) : null;

  const activeSiblings = listLines(tenantId).filter((s) => s.id !== line.id && Number(s.is_active) === 1);
  const shouldSetDefault = activeSiblings.length === 0 ? 1 : Number(line.is_default || 0);

  const pool = getAsyncPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `UPDATE waba_phone_numbers
       SET status = 'ACTIVE',
           is_active = 1,
           active_status = 1,
           is_default = ?,
           disconnected_at = NULL,
           disconnect_reason = NULL,
           token_expired_at = NULL,
           last_error = NULL,
           access_token = CASE WHEN ? IS NOT NULL THEN NULL ELSE access_token END,
           access_token_enc = COALESCE(?, access_token_enc),
           updated_at = UTC_TIMESTAMP()
       WHERE id = ? AND COALESCE(tenant_id, 1) = ?`,
      [shouldSetDefault, cleanToken, encToken, line.id, tenantId]
    );
    await conn.commit();
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    throw err;
  } finally {
    conn.release();
  }

  syncTenant1DefaultSetting(tenantId);
  invalidateCachesForLine(tenantId, line.phone_number_id);
  logLifecycleAudit({
    actorUser,
    tenantId,
    action: "LINE_RECONNECTED",
    lineId: line.id,
    oldPhoneNumberId: line.phone_number_id,
    newPhoneNumberId: line.phone_number_id,
    reason
  });

  const updated = findLineByIdOrPhone(line.id, tenantId, { includeRemoved: false });
  return sanitizeLineRecord(updated);
}

async function removeLineSafely(lineIdOrPhoneId, actorUser, { targetTenantId = null, replacementLineId = null, reason = null } = {}) {
  const { line, tenantId } = assertLineAccess(lineIdOrPhoneId, actorUser, { targetTenantId });
  const impactBefore = getLineImpact(line.id, actorUser, { targetTenantId: tenantId });

  let replacementLine = null;
  if (replacementLineId) {
    replacementLine = findLineByIdOrPhone(replacementLineId, tenantId, { includeRemoved: false });
    if (!replacementLine || replacementLine.id === line.id || !isLineStatusActive(replacementLine)) {
      const err = new Error("Selected replacement line is invalid or inactive for this workspace.");
      err.statusCode = 400;
      throw err;
    }
  }
  const replacementPhoneId = replacementLine ? String(replacementLine.phone_number_id) : null;
  const replacementId = replacementLine ? String(replacementLine.id) : null;
  const oldPhoneId = String(line.phone_number_id);
  const oldId = String(line.id);

  const pool = getAsyncPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Unbind or swap Studio experiences, flows, triggers, chat links, team assignments, and pending campaigns
    await conn.query(
      "UPDATE inapp_experiences SET assigned_phone_number_id = ? WHERE tenant_id = ? AND assigned_phone_number_id IN (?, ?)",
      [replacementPhoneId, tenantId, oldPhoneId, oldId]
    );
    await conn.query(
      "UPDATE conversation_flows SET phone_number_id = ? WHERE tenant_id = ? AND phone_number_id IN (?, ?)",
      [replacementPhoneId, tenantId, oldPhoneId, oldId]
    );
    await conn.query(
      "UPDATE workflow_triggers SET phone_number_id = ? WHERE tenant_id = ? AND phone_number_id IN (?, ?)",
      [replacementPhoneId, tenantId, oldPhoneId, oldId]
    );
    await conn.query(
      "UPDATE chat_links SET phone_number_id = ? WHERE tenant_id = ? AND phone_number_id IN (?, ?)",
      [replacementPhoneId, tenantId, oldPhoneId, oldId]
    );
    await conn.query(
      "UPDATE users SET assigned_phone_id = ? WHERE COALESCE(tenant_id, 1) = ? AND assigned_phone_id = ?",
      [replacementId, tenantId, oldId]
    );
    await conn.query(
      `UPDATE campaigns
       SET phone_number_id = ?,
           status = CASE
             WHEN ? IS NULL AND UPPER(COALESCE(status, 'DRAFT')) IN ('SCHEDULED', 'QUEUED', 'RUNNING')
             THEN 'PAUSED'
             ELSE status
           END
       WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 AND phone_number_id IN (?, ?)`,
      [replacementPhoneId, replacementPhoneId, tenantId, oldPhoneId, oldId]
    );

    if (replacementId) {
      await conn.query("UPDATE waba_phone_numbers SET is_default = 0 WHERE COALESCE(tenant_id, 1) = ?", [tenantId]);
      await conn.query("UPDATE waba_phone_numbers SET is_default = 1, updated_at = UTC_TIMESTAMP() WHERE id = ? AND COALESCE(tenant_id, 1) = ?", [replacementId, tenantId]);
    }

    // Soft-delete line and wipe credentials while preserving historical logs/messages/bookings
    await conn.query(
      `UPDATE waba_phone_numbers
       SET delete_status = 1,
           active_status = 0,
           is_active = 0,
           is_default = 0,
           status = 'REMOVED',
           deleted_at = UTC_TIMESTAMP(),
           deleted_by = ?,
           disconnect_reason = COALESCE(?, disconnect_reason),
           access_token = NULL,
           access_token_enc = NULL,
           updated_at = UTC_TIMESTAMP()
       WHERE id = ? AND COALESCE(tenant_id, 1) = ?`,
      [String(actorUser?.id || actorUser?.email || "admin"), reason ? String(reason).trim() : null, oldId, tenantId]
    );

    await conn.commit();
  } catch (err) {
    try { await conn.rollback(); } catch (_) {}
    throw err;
  } finally {
    conn.release();
  }

  syncTenant1DefaultSetting(tenantId);
  invalidateCachesForLine(tenantId, oldPhoneId);
  logLifecycleAudit({
    actorUser,
    tenantId,
    action: "LINE_REMOVED",
    lineId: oldId,
    oldPhoneNumberId: oldPhoneId,
    newPhoneNumberId: replacementPhoneId,
    reason,
    extra: {
      unassigned_impacts: impactBefore.impacts
    }
  });

  const remainingLines = listLines(tenantId);
  const activeCount = remainingLines.filter((l) => Number(l.is_active) === 1).length;
  return {
    success: true,
    removedLineId: oldId,
    removedPhoneNumberId: oldPhoneId,
    replacementPhoneNumberId: replacementPhoneId,
    impactsCleared: impactBefore.impacts,
    remainingLinesCount: remainingLines.length,
    activeLinesCount: activeCount
  };
}

export {
  isLineStatusActive,
  sanitizeLineRecord,
  findLineByIdOrPhone,
  assertLineAccess,
  listLines,
  getLineImpact,
  changeOrReplaceLine,
  disconnectLine,
  reconnectLine,
  removeLineSafely
};

export default {
  isLineStatusActive,
  sanitizeLineRecord,
  findLineByIdOrPhone,
  assertLineAccess,
  listLines,
  getLineImpact,
  changeOrReplaceLine,
  disconnectLine,
  reconnectLine,
  removeLineSafely
};