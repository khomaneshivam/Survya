/**
 * Resolve the receiving WhatsApp Business line from the trusted account registry.
 * Unknown and duplicate IDs are rejected rather than defaulting to tenant 1.
 */
import { db as defaultDb } from "../../../../shared/index.js";

function resolveWhatsAppContext(phoneNumberId, { simulation = false, database = null } = {}) {
  const id = String(phoneNumberId || '').trim();
  if (!id) {
    return simulation ? { tenantId: 1, propertyId: 1, channelAccountId: null } : null;
  }

  const db = database || defaultDb;
  const accounts = db.prepare(`
    SELECT id, tenant_id, phone_number_id, status FROM waba_phone_numbers
    WHERE phone_number_id = ?
      AND COALESCE(delete_status, 0) = 0
      AND deleted_at IS NULL
      AND COALESCE(is_active, 1) = 1
      AND COALESCE(active_status, 1) = 1
      AND UPPER(COALESCE(status, '')) IN ('VERIFIED', 'ACTIVE', 'CONNECTED', 'REGISTERED')
    ORDER BY is_default DESC, id ASC
    LIMIT 5
  `).all(id);
  if (!accounts || accounts.length === 0) {
    try {
      const rawRows = db.prepare(`
        SELECT id, tenant_id, status, is_active, active_status, delete_status, deleted_at
        FROM waba_phone_numbers
        WHERE phone_number_id = ?
        LIMIT 5
      `).all(id);
      if (rawRows && rawRows.length > 0) {
        const diag = rawRows.map((r) => `id=${r.id} tenant=${r.tenant_id} status=${r.status} is_active=${r.is_active} delete_status=${r.delete_status}`).join("; ");
        console.warn(`[Webhook Context] Phone number ID '${id}' rejected because matching registry row(s) are not active: [${diag}]`);
      } else {
        console.warn(`[Webhook Context] Phone number ID '${id}' not found in waba_phone_numbers.`);
      }
    } catch (_) {}
    return null;
  }

  // Reject genuine cross-tenant conflicts while allowing redundant legacy rows belonging to ONE tenant
  const distinctTenants = [...new Set(
    accounts.map(a => Number(a.tenant_id)).filter(t => Number.isSafeInteger(t) && t > 0)
  )];
  if (distinctTenants.length !== 1) return null;
  const tenantId = distinctTenants[0];

  const flow = db.prepare(`
    SELECT property_id FROM conversation_flows
    WHERE tenant_id = ? AND phone_number_id = ? AND status = 'PUBLISHED'
      AND property_id IS NOT NULL
    ORDER BY is_default DESC, priority DESC, id ASC LIMIT 1
  `).get(tenantId, id);
  const property = flow?.property_id ? null
    : db.prepare('SELECT id FROM properties WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id ASC LIMIT 1').get(tenantId);
  return {
    tenantId,
    propertyId: flow?.property_id || property?.id || null,
    channelAccountId: id
  };
}

export {
  resolveWhatsAppContext
};

export default {
  resolveWhatsAppContext
};