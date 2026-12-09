/**
 * Shared Immutable Audit Logger
 * Safely records tenant-scoped audit trail entries across legacy and v2 audit_logs columns.
 */
export function writeAuditLog(db, {
  tenantId = 1,
  actorUserId = null,
  action,
  entityType = null,
  entityId = null,
  targetId = null,
  metadata = null,
  details = null,
  ipAddress = null
} = {}) {
  if (!db || !action) return null;
  const resolvedTarget = targetId != null ? String(targetId) : (entityId != null ? String(entityId) : null);
  const metaObj = metadata && typeof metadata === "object" ? metadata : null;
  const detailsStr = details != null
    ? (typeof details === "string" ? details : JSON.stringify(details))
    : (metaObj ? JSON.stringify(metaObj) : null);
  const metadataJson = metaObj ? JSON.stringify(metaObj) : (detailsStr ? JSON.stringify({ details: detailsStr }) : null);

  try {
    const res = db.prepare(`
      INSERT INTO audit_logs (
        tenant_id, user_id, action, target_id, details, entity_type, entity_id, metadata_json, ip_address
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      Number(tenantId) || 1,
      actorUserId != null ? String(actorUserId) : null,
      String(action),
      resolvedTarget,
      detailsStr,
      entityType ? String(entityType) : null,
      entityId != null ? String(entityId) : resolvedTarget,
      metadataJson,
      ipAddress ? String(ipAddress) : null
    );
    return Number(res.lastInsertRowid || 0);
  } catch (_) {
    try {
      const res = db.prepare(`
        INSERT INTO audit_logs (tenant_id, user_id, action, target_id, details, ip_address)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        Number(tenantId) || 1,
        actorUserId != null ? String(actorUserId) : null,
        String(action),
        resolvedTarget,
        detailsStr,
        ipAddress ? String(ipAddress) : null
      );
      return Number(res.lastInsertRowid || 0);
    } catch (__) {
      return null;
    }
  }
}

export default { writeAuditLog };
