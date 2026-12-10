/**
 * Shared Immutable Audit Logger
 * Records tenant-scoped audit trail and ABAC decision telemetry across all audit_logs schema versions.
 */
export function writeAuditLog(db, {
  tenantId = 1,
  actorUserId = null,
  action,
  entityType = null,
  entityId = null,
  targetId = null,
  resource = null,
  resourceId = null,
  decision = null,
  matchedPolicyId = null,
  reason = null,
  metadata = null,
  details = null,
  ipAddress = null
} = {}) {
  if (!db || !action) return null;
  const resolvedResource = resource || (entityType ? String(entityType).toLowerCase() : null);
  const resolvedResourceId = resourceId != null
    ? String(resourceId)
    : (entityId != null ? String(entityId) : (targetId != null ? String(targetId) : null));
  const resolvedTarget = targetId != null ? String(targetId) : resolvedResourceId;
  const metaObj = metadata && typeof metadata === "object" ? metadata : null;
  const detailsStr = details != null
    ? (typeof details === "string" ? details : JSON.stringify(details))
    : (metaObj ? JSON.stringify(metaObj) : (reason ? String(reason) : null));
  const metadataJson = metaObj
    ? JSON.stringify(metaObj)
    : (detailsStr ? JSON.stringify({ details: detailsStr }) : null);

  try {
    const res = db.prepare(`
      INSERT INTO audit_logs (
        tenant_id, user_id, action, target_id, details, entity_type, entity_id,
        resource, resource_id, decision, matched_policy_id, reason, metadata_json, ip_address
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      Number(tenantId) || 1,
      actorUserId != null ? String(actorUserId) : null,
      String(action),
      resolvedTarget,
      detailsStr,
      entityType ? String(entityType) : (resolvedResource ? String(resolvedResource).toUpperCase() : null),
      entityId != null ? String(entityId) : resolvedResourceId,
      resolvedResource,
      resolvedResourceId,
      decision ? String(decision).toUpperCase() : null,
      matchedPolicyId != null ? Number(matchedPolicyId) : null,
      reason ? String(reason).slice(0, 250) : null,
      metadataJson,
      ipAddress ? String(ipAddress) : null
    );
    return Number(res.lastInsertRowid || 0);
  } catch (_) {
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
        entityType ? String(entityType) : (resolvedResource ? String(resolvedResource).toUpperCase() : null),
        entityId != null ? String(entityId) : resolvedResourceId,
        metadataJson,
        ipAddress ? String(ipAddress) : null
      );
      return Number(res.lastInsertRowid || 0);
    } catch (__) {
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
      } catch (___) {
        return null;
      }
    }
  }
}

export default { writeAuditLog };
