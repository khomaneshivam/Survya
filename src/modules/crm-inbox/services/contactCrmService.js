import { db, writeAuditLog } from "../../../shared/index.js";
import { cleanPhoneNumber } from "./enquiryService.js";

function safeParseJson(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function normalizeTagList(tags) {
  if (!tags) return [];
  const arr = Array.isArray(tags) ? tags : String(tags).split(",");
  const seen = new Set();
  const out = [];
  for (const t of arr) {
    const clean = String(t || "").trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      out.push(clean);
    }
  }
  return out;
}

function hydrateContact(row) {
  if (!row) return null;
  const tags = normalizeTagList(safeParseJson(row.tags_json, []));
  const customAttributes = safeParseJson(row.custom_attributes, {});
  const firstTouch = safeParseJson(row.first_touch_json, null);
  const lastTouch = safeParseJson(row.last_touch_json, null);
  return {
    id: Number(row.id),
    tenant_id: Number(row.tenant_id || 1),
    phone_e164: row.phone_e164,
    name: row.name,
    email: row.email,
    source: row.source,
    tags,
    custom_attributes: customAttributes && typeof customAttributes === "object" ? customAttributes : {},
    utm_source: row.utm_source || null,
    utm_medium: row.utm_medium || null,
    utm_campaign: row.utm_campaign || null,
    utm_content: row.utm_content || null,
    cta_id: row.cta_id || null,
    referrer_url: row.referrer_url || null,
    first_touch: firstTouch,
    last_touch: lastTouch,
    opt_out_status: (Number(row.opt_out_status) === 1 || String(row.opt_out_status || "").toUpperCase() === "OPTED_OUT")
      ? "OPTED_OUT"
      : "ACTIVE",
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function extractAttribution(input = {}) {
  const attr = input?.attribution && typeof input.attribution === "object" ? input.attribution : {};
  const utm_source = input.utm_source ?? input.utmSource ?? attr.utm_source ?? attr.utmSource ?? null;
  const utm_medium = input.utm_medium ?? input.utmMedium ?? attr.utm_medium ?? attr.utmMedium ?? null;
  const utm_campaign = input.utm_campaign ?? input.utmCampaign ?? attr.utm_campaign ?? attr.utmCampaign ?? null;
  const utm_content = input.utm_content ?? input.utmContent ?? attr.utm_content ?? attr.utmContent ?? null;
  const cta_id = input.cta_id ?? input.ctaId ?? input.cta ?? attr.cta_id ?? attr.ctaId ?? null;
  const referrer_url = input.referrer_url ?? input.referrerUrl ?? input.referrer ?? attr.referrer_url ?? attr.referrerUrl ?? null;

  const hasAny = Boolean(utm_source || utm_medium || utm_campaign || utm_content || cta_id || referrer_url);
  return {
    hasAny,
    utm_source: utm_source ? String(utm_source).trim().slice(0, 128) : null,
    utm_medium: utm_medium ? String(utm_medium).trim().slice(0, 128) : null,
    utm_campaign: utm_campaign ? String(utm_campaign).trim().slice(0, 128) : null,
    utm_content: utm_content ? String(utm_content).trim().slice(0, 128) : null,
    cta_id: cta_id ? String(cta_id).trim().slice(0, 128) : null,
    referrer_url: referrer_url ? String(referrer_url).trim().slice(0, 512) : null
  };
}

/**
 * Find or create a contact within tenant_id, deduplicating by E.164 phone OR email.
 * Preserves first-touch attribution and updates last-touch attribution, tags, and custom attributes.
 */
function upsertAndEnrichContact(tenantId = 1, payload = {}) {
  const resolvedTenantId = Number(tenantId || 1);
  const rawPhone = payload.phone || payload.phone_e164 || "";
  const cleanPhone = rawPhone ? cleanPhoneNumber(rawPhone) : "";
  const cleanEmail = payload.email ? String(payload.email).trim().toLowerCase() : null;
  const cleanName = payload.name ? String(payload.name).trim() : null;
  const source = payload.source ? String(payload.source).trim().toUpperCase() : "WHATSAPP";

  if (!cleanPhone && !cleanEmail) {
    throw new Error("Either phone number or email is required for contact lookup/creation.");
  }

  let existing = null;
  if (cleanPhone) {
    const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
    existing = db.prepare(`
      SELECT * FROM contacts
      WHERE tenant_id = ? AND (phone_e164 = ? OR RIGHT(phone_e164, 10) = ?)
      ORDER BY CASE WHEN phone_e164 = ? THEN 0 ELSE 1 END, id ASC
      LIMIT 1
    `).get(resolvedTenantId, cleanPhone, last10, cleanPhone);
  }
  if (!existing && cleanEmail) {
    existing = db.prepare(`
      SELECT * FROM contacts
      WHERE tenant_id = ? AND LOWER(email) = ?
      ORDER BY id ASC
      LIMIT 1
    `).get(resolvedTenantId, cleanEmail);
  }

  const incomingTags = normalizeTagList(payload.tags);
  const incomingAttrs = payload.custom_attributes && typeof payload.custom_attributes === "object"
    ? payload.custom_attributes
    : (payload.customAttributes && typeof payload.customAttributes === "object" ? payload.customAttributes : {});
  const attr = extractAttribution(payload);
  const touchSnapshot = attr.hasAny ? {
    utm_source: attr.utm_source,
    utm_medium: attr.utm_medium,
    utm_campaign: attr.utm_campaign,
    utm_content: attr.utm_content,
    cta_id: attr.cta_id,
    referrer_url: attr.referrer_url,
    captured_at: new Date().toISOString()
  } : null;

  if (existing) {
    const mergedTags = normalizeTagList([...normalizeTagList(safeParseJson(existing.tags_json, [])), ...incomingTags]);
    const existingAttrs = safeParseJson(existing.custom_attributes, {});
    const mergedAttrs = {
      ...(existingAttrs && typeof existingAttrs === "object" ? existingAttrs : {}),
      ...incomingAttrs
    };

    const existingFirstTouch = safeParseJson(existing.first_touch_json, null);
    const nextFirstTouch = existingFirstTouch || touchSnapshot;
    const nextLastTouch = touchSnapshot || safeParseJson(existing.last_touch_json, null);

    const nextUtmSource = existing.utm_source || attr.utm_source;
    const nextUtmMedium = existing.utm_medium || attr.utm_medium;
    const nextUtmCampaign = existing.utm_campaign || attr.utm_campaign;
    const nextUtmContent = existing.utm_content || attr.utm_content;
    const nextCtaId = existing.cta_id || attr.cta_id;
    const nextReferrer = existing.referrer_url || attr.referrer_url;

    const nextPhone = existing.phone_e164 || cleanPhone || "";
    const nextName = cleanName || existing.name;
    const nextEmail = cleanEmail || existing.email;

    db.prepare(`
      UPDATE contacts
      SET phone_e164 = ?,
          name = ?,
          email = ?,
          tags_json = ?,
          custom_attributes = ?,
          utm_source = ?,
          utm_medium = ?,
          utm_campaign = ?,
          utm_content = ?,
          cta_id = ?,
          referrer_url = ?,
          first_touch_json = ?,
          last_touch_json = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND tenant_id = ?
    `).run(
      nextPhone,
      nextName,
      nextEmail,
      JSON.stringify(mergedTags),
      JSON.stringify(mergedAttrs),
      nextUtmSource,
      nextUtmMedium,
      nextUtmCampaign,
      nextUtmContent,
      nextCtaId,
      nextReferrer,
      nextFirstTouch ? JSON.stringify(nextFirstTouch) : null,
      nextLastTouch ? JSON.stringify(nextLastTouch) : null,
      existing.id,
      resolvedTenantId
    );

    const updated = db.prepare("SELECT * FROM contacts WHERE id = ? AND tenant_id = ?").get(existing.id, resolvedTenantId);
    return { contact: hydrateContact(updated), created: false };
  }

  const res = db.prepare(`
    INSERT INTO contacts (
      tenant_id, phone_e164, name, email, source,
      tags_json, custom_attributes,
      utm_source, utm_medium, utm_campaign, utm_content, cta_id, referrer_url,
      first_touch_json, last_touch_json, opt_out_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `).run(
    resolvedTenantId,
    cleanPhone || `email_${Date.now()}`,
    cleanName || (cleanEmail ? cleanEmail.split("@")[0] : "Contact"),
    cleanEmail,
    source,
    JSON.stringify(incomingTags),
    JSON.stringify(incomingAttrs),
    attr.utm_source,
    attr.utm_medium,
    attr.utm_campaign,
    attr.utm_content,
    attr.cta_id,
    attr.referrer_url,
    touchSnapshot ? JSON.stringify(touchSnapshot) : null,
    touchSnapshot ? JSON.stringify(touchSnapshot) : null
  );

  const createdRow = db.prepare("SELECT * FROM contacts WHERE id = ?").get(res.lastInsertRowid);
  return { contact: hydrateContact(createdRow), created: true };
}

function listContacts(tenantId = 1, { search = "", tag = "", optOutStatus = "", utmSource = "", limit = 100, offset = 0 } = {}) {
  const resolvedTenantId = Number(tenantId || 1);
  const where = ["tenant_id = ?"];
  const params = [resolvedTenantId];

  if (search) {
    where.push("(name LIKE ? OR phone_e164 LIKE ? OR email LIKE ?)");
    const like = `%${String(search).trim()}%`;
    params.push(like, like, like);
  }
  if (tag) {
    where.push("tags_json LIKE ?");
    params.push(`%${String(tag).trim()}%`);
  }
  if (optOutStatus) {
    const isOut = String(optOutStatus).trim().toUpperCase() === "OPTED_OUT" || optOutStatus === "1" || optOutStatus === 1;
    where.push("COALESCE(opt_out_status, 0) = ?");
    params.push(isOut ? 1 : 0);
  }
  if (utmSource) {
    where.push("utm_source = ?");
    params.push(String(utmSource).trim());
  }

  const lim = Math.min(Math.max(Number(limit) || 100, 1), 250);
  const off = Math.max(Number(offset) || 0, 0);
  const whereSql = where.join(" AND ");

  const rows = db.prepare(`
    SELECT * FROM contacts
    WHERE ${whereSql}
    ORDER BY updated_at DESC, id DESC
    LIMIT ? OFFSET ?
  `).all(...params, lim, off);

  const total = db.prepare(`SELECT COUNT(*) AS count FROM contacts WHERE ${whereSql}`).get(...params)?.count || 0;
  return {
    contacts: rows.map(hydrateContact),
    total,
    limit: lim,
    offset: off
  };
}

function getContactById(tenantId = 1, contactId) {
  const resolvedTenantId = Number(tenantId || 1);
  const row = db.prepare("SELECT * FROM contacts WHERE id = ? AND tenant_id = ?").get(contactId, resolvedTenantId);
  if (!row) return null;
  const contact = hydrateContact(row);
  contact.consents = listConsentEvents(resolvedTenantId, { contactId: contact.id, phone: contact.phone_e164, limit: 50 });
  return contact;
}

function getContactByPhone(tenantId = 1, phone) {
  const resolvedTenantId = Number(tenantId || 1);
  const cleanPhone = cleanPhoneNumber(phone);
  if (!cleanPhone) return null;
  const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
  const row = db.prepare(`
    SELECT * FROM contacts
    WHERE tenant_id = ? AND (phone_e164 = ? OR RIGHT(phone_e164, 10) = ?)
    ORDER BY CASE WHEN phone_e164 = ? THEN 0 ELSE 1 END, id ASC
    LIMIT 1
  `).get(resolvedTenantId, cleanPhone, last10, cleanPhone);
  if (!row) return null;
  const contact = hydrateContact(row);
  contact.consents = listConsentEvents(resolvedTenantId, { contactId: contact.id, phone: contact.phone_e164, limit: 50 });
  return contact;
}

function updateContact(tenantId = 1, contactId, updates = {}, actorUserId = null, ipAddress = null) {
  const resolvedTenantId = Number(tenantId || 1);
  const existing = db.prepare("SELECT * FROM contacts WHERE id = ? AND tenant_id = ?").get(contactId, resolvedTenantId);
  if (!existing) throw new Error("Contact not found.");

  const nextName = updates.name !== undefined ? String(updates.name || "").trim() : existing.name;
  const nextEmail = updates.email !== undefined ? (updates.email ? String(updates.email).trim().toLowerCase() : null) : existing.email;

  let nextTags = safeParseJson(existing.tags_json, []);
  if (updates.tags !== undefined) {
    nextTags = normalizeTagList(updates.tags);
  }
  if (updates.addTag) {
    nextTags = normalizeTagList([...nextTags, updates.addTag]);
  }
  if (updates.removeTag) {
    const rem = String(updates.removeTag).trim().toLowerCase();
    nextTags = nextTags.filter((t) => t.toLowerCase() !== rem);
  }

  let nextAttrs = safeParseJson(existing.custom_attributes, {});
  if (updates.custom_attributes !== undefined || updates.customAttributes !== undefined) {
    const incoming = updates.custom_attributes ?? updates.customAttributes;
    if (updates.replaceAttributes) {
      nextAttrs = incoming && typeof incoming === "object" ? incoming : {};
    } else {
      nextAttrs = {
        ...(nextAttrs && typeof nextAttrs === "object" ? nextAttrs : {}),
        ...(incoming && typeof incoming === "object" ? incoming : {})
      };
    }
  }

  db.prepare(`
    UPDATE contacts
    SET name = ?, email = ?, tags_json = ?, custom_attributes = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND tenant_id = ?
  `).run(nextName, nextEmail, JSON.stringify(nextTags), JSON.stringify(nextAttrs), contactId, resolvedTenantId);

  if (actorUserId) {
    writeAuditLog(db, {
      tenantId: resolvedTenantId,
      actorUserId,
      action: "CONTACT_UPDATED",
      entityType: "CONTACT",
      entityId: String(contactId),
      metadata: { tags: nextTags, customAttributesKeys: Object.keys(nextAttrs || {}) },
      ipAddress
    });
  }

  return getContactById(resolvedTenantId, contactId);
}

/**
 * Append an immutable row in `consent_events` and synchronize contact opt-out state.
 */
function recordConsentEvent(tenantId = 1, {
  contactId = null,
  phone = null,
  channel = "WHATSAPP",
  status = "OPTED_IN",
  source = "FORM",
  ipOrWamid = null,
  notes = null
} = {}) {
  const resolvedTenantId = Number(tenantId || 1);
  const cleanPhone = phone ? cleanPhoneNumber(phone) : null;
  let resolvedContactId = contactId ? Number(contactId) : null;

  if (!resolvedContactId && cleanPhone) {
    const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
    const found = db.prepare(`
      SELECT id, phone_e164 FROM contacts
      WHERE tenant_id = ? AND (phone_e164 = ? OR RIGHT(phone_e164, 10) = ?)
      LIMIT 1
    `).get(resolvedTenantId, cleanPhone, last10);
    if (found) resolvedContactId = Number(found.id);
  }

  const normalizedChannel = ["WHATSAPP", "EMAIL", "FORM"].includes(String(channel).toUpperCase())
    ? String(channel).toUpperCase()
    : "WHATSAPP";
  const normalizedStatus = String(status).toUpperCase() === "OPTED_OUT" ? "OPTED_OUT" : "OPTED_IN";

  const res = db.prepare(`
    INSERT INTO consent_events (
      tenant_id, contact_id, phone_e164, channel, status, source, ip_or_wamid, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
  `).run(
    resolvedTenantId,
    resolvedContactId || 0,
    cleanPhone || null,
    normalizedChannel,
    normalizedStatus,
    String(source || "SYSTEM").slice(0, 64),
    ipOrWamid ? String(ipOrWamid).slice(0, 128) : null,
    notes || null
  );

  if (resolvedContactId) {
    db.prepare(`
      UPDATE contacts
      SET opt_out_status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND tenant_id = ?
    `).run(normalizedStatus === "OPTED_OUT" ? 1 : 0, resolvedContactId, resolvedTenantId);
  }

  return db.prepare("SELECT * FROM consent_events WHERE id = ?").get(res.lastInsertRowid);
}

function listConsentEvents(tenantId = 1, { contactId = null, phone = null, limit = 50 } = {}) {
  const resolvedTenantId = Number(tenantId || 1);
  const cleanPhone = phone ? cleanPhoneNumber(phone) : null;
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);

  if (contactId && cleanPhone) {
    const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
    return db.prepare(`
      SELECT * FROM consent_events
      WHERE tenant_id = ? AND (contact_id = ? OR phone_e164 = ? OR RIGHT(phone_e164, 10) = ?)
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `).all(resolvedTenantId, Number(contactId), cleanPhone, last10, lim);
  }
  if (contactId) {
    return db.prepare(`
      SELECT * FROM consent_events
      WHERE tenant_id = ? AND contact_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `).all(resolvedTenantId, Number(contactId), lim);
  }
  if (cleanPhone) {
    const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
    return db.prepare(`
      SELECT * FROM consent_events
      WHERE tenant_id = ? AND (phone_e164 = ? OR RIGHT(phone_e164, 10) = ?)
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `).all(resolvedTenantId, cleanPhone, last10, lim);
  }
  return db.prepare(`
    SELECT * FROM consent_events
    WHERE tenant_id = ?
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `).all(resolvedTenantId, lim);
}

function isContactOptedOut(tenantId = 1, { contactId = null, phone = null, channel = "WHATSAPP" } = {}) {
  const resolvedTenantId = Number(tenantId || 1);
  const cleanPhone = phone ? cleanPhoneNumber(phone) : null;

  if (cleanPhone) {
    const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
    const suppressed = db.prepare(`
      SELECT id FROM contact_suppressions
      WHERE (tenant_id = ? OR tenant_id IS NULL)
        AND (clean_phone = ? OR clean_phone = ? OR RIGHT(clean_phone, 10) = ?)
      LIMIT 1
    `).get(resolvedTenantId, cleanPhone, `+${cleanPhone}`, last10);
    if (suppressed) return true;

    const latestConsent = db.prepare(`
      SELECT status FROM consent_events
      WHERE tenant_id = ? AND channel = ?
        AND (phone_e164 = ? OR RIGHT(phone_e164, 10) = ?)
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    `).get(resolvedTenantId, String(channel).toUpperCase(), cleanPhone, last10);
    if (latestConsent?.status === "OPTED_OUT") return true;
  }

  if (contactId) {
    const c = db.prepare("SELECT opt_out_status FROM contacts WHERE id = ? AND tenant_id = ?").get(contactId, resolvedTenantId);
    if (Number(c?.opt_out_status) === 1 || String(c?.opt_out_status || "").toUpperCase() === "OPTED_OUT") return true;
  }
  return false;
}

// =========================================================================
// CRM TASKS
// =========================================================================
function listTasks(tenantId = 1, { contactId = null, enquiryId = null, assignedTo = null, status = "", limit = 100 } = {}) {
  const resolvedTenantId = Number(tenantId || 1);
  const where = ["t.tenant_id = ?"];
  const params = [resolvedTenantId];
  if (contactId) {
    where.push("t.contact_id = ?");
    params.push(Number(contactId));
  }
  if (enquiryId) {
    where.push("t.enquiry_id = ?");
    params.push(Number(enquiryId));
  }
  if (assignedTo) {
    where.push("t.assigned_to = ?");
    params.push(String(assignedTo));
  }
  if (status) {
    where.push("UPPER(t.status) = ?");
    params.push(String(status).toUpperCase());
  }
  return db.prepare(`
    SELECT t.*, u.name AS assigned_to_name, c.name AS contact_name, c.phone_e164 AS contact_phone
    FROM crm_tasks t
    LEFT JOIN users u ON u.id = t.assigned_to
    LEFT JOIN contacts c ON c.id = t.contact_id
    WHERE ${where.join(" AND ")}
    ORDER BY t.created_at DESC, t.id DESC
    LIMIT ?
  `).all(...params, Math.min(Math.max(Number(limit) || 100, 1), 250));
}

function createTask(tenantId = 1, payload = {}, actorUserId = "system") {
  const resolvedTenantId = Number(tenantId || 1);
  const title = String(payload.title || "").trim();
  if (!title) throw new Error("Task title is required.");
  const res = db.prepare(`
    INSERT INTO crm_tasks (
      tenant_id, title, description, contact_id, enquiry_id, assigned_to,
      status, priority, due_at, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `).run(
    resolvedTenantId,
    title,
    payload.description || null,
    payload.contact_id ? Number(payload.contact_id) : (payload.contactId ? Number(payload.contactId) : null),
    payload.enquiry_id ? Number(payload.enquiry_id) : (payload.enquiryId ? Number(payload.enquiryId) : null),
    payload.assigned_to || payload.assignedTo || null,
    String(payload.status || "OPEN").toUpperCase(),
    String(payload.priority || "NORMAL").toUpperCase(),
    payload.due_at || payload.dueAt || null,
    String(actorUserId || "system")
  );
  return db.prepare("SELECT * FROM crm_tasks WHERE id = ?").get(res.lastInsertRowid);
}

function updateTask(tenantId = 1, taskId, updates = {}) {
  const resolvedTenantId = Number(tenantId || 1);
  const existing = db.prepare("SELECT * FROM crm_tasks WHERE id = ? AND tenant_id = ?").get(taskId, resolvedTenantId);
  if (!existing) throw new Error("Task not found.");
  const nextStatus = updates.status ? String(updates.status).toUpperCase() : existing.status;
  db.prepare(`
    UPDATE crm_tasks
    SET title = COALESCE(?, title),
        description = COALESCE(?, description),
        assigned_to = ?,
        status = ?,
        priority = COALESCE(?, priority),
        due_at = COALESCE(?, due_at),
        completed_at = CASE WHEN ? = 'DONE' AND completed_at IS NULL THEN UTC_TIMESTAMP() ELSE completed_at END,
        updated_at = UTC_TIMESTAMP()
    WHERE id = ? AND tenant_id = ?
  `).run(
    updates.title ? String(updates.title).trim() : null,
    updates.description !== undefined ? updates.description : null,
    updates.assigned_to !== undefined ? updates.assigned_to : (updates.assignedTo !== undefined ? updates.assignedTo : existing.assigned_to),
    nextStatus,
    updates.priority ? String(updates.priority).toUpperCase() : null,
    updates.due_at !== undefined ? updates.due_at : null,
    nextStatus,
    taskId,
    resolvedTenantId
  );
  return db.prepare("SELECT * FROM crm_tasks WHERE id = ? AND tenant_id = ?").get(taskId, resolvedTenantId);
}

// =========================================================================
// TEAM NOTIFICATIONS
// =========================================================================
function createNotification(tenantId = 1, { userId = null, title, message = "", channel = "IN_APP", entityType = null, entityId = null } = {}) {
  const resolvedTenantId = Number(tenantId || 1);
  if (!title) throw new Error("Notification title is required.");
  const res = db.prepare(`
    INSERT INTO team_notifications (
      tenant_id, user_id, title, message, channel, entity_type, entity_id, is_read, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, UTC_TIMESTAMP())
  `).run(
    resolvedTenantId,
    userId ? String(userId) : null,
    String(title).slice(0, 255),
    String(message || ""),
    String(channel || "IN_APP").toUpperCase(),
    entityType ? String(entityType).slice(0, 64) : null,
    entityId !== null && entityId !== undefined ? String(entityId).slice(0, 128) : null
  );
  return db.prepare("SELECT * FROM team_notifications WHERE id = ?").get(res.lastInsertRowid);
}

function listNotifications(tenantId = 1, { userId = null, unreadOnly = false, limit = 50 } = {}) {
  const resolvedTenantId = Number(tenantId || 1);
  const where = ["tenant_id = ?"];
  const params = [resolvedTenantId];
  if (userId) {
    where.push("(user_id = ? OR user_id IS NULL)");
    params.push(String(userId));
  }
  if (unreadOnly) {
    where.push("is_read = 0");
  }
  return db.prepare(`
    SELECT * FROM team_notifications
    WHERE ${where.join(" AND ")}
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `).all(...params, Math.min(Math.max(Number(limit) || 50, 1), 200));
}

function markNotificationRead(tenantId = 1, notificationId, userId = null) {
  const resolvedTenantId = Number(tenantId || 1);
  if (notificationId === "all") {
    if (userId) {
      db.prepare("UPDATE team_notifications SET is_read = 1 WHERE tenant_id = ? AND (user_id = ? OR user_id IS NULL)").run(resolvedTenantId, String(userId));
    } else {
      db.prepare("UPDATE team_notifications SET is_read = 1 WHERE tenant_id = ?").run(resolvedTenantId);
    }
    return { updated: true };
  }
  db.prepare("UPDATE team_notifications SET is_read = 1 WHERE id = ? AND tenant_id = ?").run(Number(notificationId), resolvedTenantId);
  return db.prepare("SELECT * FROM team_notifications WHERE id = ? AND tenant_id = ?").get(Number(notificationId), resolvedTenantId);
}

// =========================================================================
// UNIFIED CUSTOMER ACTIVITY TIMELINE
// =========================================================================
function getContactActivityTimeline(tenantId = 1, { contactId = null, phone = null, enquiryId = null, limit = 100 } = {}) {
  const resolvedTenantId = Number(tenantId || 1);
  let resolvedContact = null;
  if (contactId) {
    resolvedContact = getContactById(resolvedTenantId, contactId);
  }
  const cleanPhone = cleanPhoneNumber(phone || resolvedContact?.phone_e164 || "");
  if (!resolvedContact && cleanPhone) {
    resolvedContact = getContactByPhone(resolvedTenantId, cleanPhone);
  }
  const cId = resolvedContact?.id || (contactId ? Number(contactId) : null);
  const last10 = cleanPhone && cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;

  const events = [];

  // 1. Form submissions
  try {
    if (cId) {
      const subs = db.prepare(`
        SELECT fs.*, f.name AS form_name, f.slug AS form_slug
        FROM form_submissions fs
        LEFT JOIN forms f ON f.id = fs.form_id
        WHERE fs.tenant_id = ? AND fs.contact_id = ?
        ORDER BY fs.created_at DESC
        LIMIT 30
      `).all(resolvedTenantId, cId);
      for (const s of subs) {
        events.push({
          id: `form_sub_${s.id}`,
          type: "FORM_SUBMITTED",
          title: `Submitted form: ${s.form_name || `Form #${s.form_id}`}`,
          timestamp: s.created_at,
          actor: resolvedContact?.name || "Visitor",
          channel: "FORM",
          metadata: {
            formId: s.form_id,
            formSlug: s.form_slug,
            answers: safeParseJson(s.answers_json, {}),
            utm_source: s.utm_source,
            utm_medium: s.utm_medium,
            utm_campaign: s.utm_campaign,
            cta_id: s.cta_id,
            enquiryId: s.enquiry_id
          }
        });
      }
    }
  } catch (_) {}

  // 2. Customer replies & inbox messages (WhatsApp + In-App)
  try {
    if (cleanPhone) {
      const msgs = db.prepare(`
        SELECT id, wa_message_id, from_phone, customer_name, message_type, message_body,
               received_at, reply_text, reply_sent_at, reply_status, error_code, error_reason, source
        FROM customer_replies
        WHERE tenant_id = ? AND (from_phone = ? OR from_phone = ? OR RIGHT(from_phone, 10) = ?)
        ORDER BY received_at DESC
        LIMIT 40
      `).all(resolvedTenantId, cleanPhone, `+${cleanPhone}`, last10);
      for (const m of msgs) {
        events.push({
          id: `msg_in_${m.id}`,
          type: "MESSAGE_RECEIVED",
          title: `Inbound ${m.source || "WHATSAPP"} message`,
          description: m.message_body,
          timestamp: m.received_at,
          actor: m.customer_name || cleanPhone,
          channel: m.source || "WHATSAPP",
          metadata: { messageType: m.message_type, wamid: m.wa_message_id }
        });
        if (m.reply_text || m.reply_sent_at) {
          events.push({
            id: `msg_out_${m.id}`,
            type: "MESSAGE_SENT",
            title: `Reply sent (${m.reply_status || "SENT"})`,
            description: m.reply_text,
            timestamp: m.reply_sent_at || m.received_at,
            actor: "Team / Automation",
            channel: m.source || "WHATSAPP",
            metadata: { status: m.reply_status, errorCode: m.error_code, errorReason: m.error_reason }
          });
        }
      }
    }
  } catch (_) {}

  // 3. Outbound broadcast/template whatsapp_messages
  try {
    if (cleanPhone) {
      const waLogs = db.prepare(`
        SELECT id, template_name, template_category, message_body, status, error_code, error_message, created_at
        FROM whatsapp_messages
        WHERE tenant_id = ? AND (recipient_phone = ? OR RIGHT(recipient_phone, 10) = ?)
        ORDER BY created_at DESC
        LIMIT 25
      `).all(resolvedTenantId, cleanPhone, last10);
      for (const w of waLogs) {
        events.push({
          id: `wa_msg_${w.id}`,
          type: "WHATSAPP_TEMPLATE_SENT",
          title: `WhatsApp ${w.template_category || "MESSAGE"}: ${w.template_name || "Outbound"} (${w.status})`,
          description: w.message_body,
          timestamp: w.created_at,
          actor: "WhatsApp Cloud API",
          channel: "WHATSAPP",
          metadata: { status: w.status, errorCode: w.error_code, errorMessage: w.error_message }
        });
      }
    }
  } catch (_) {}

  // 4. Booking enquiries + notes + quotes
  try {
    const enqWhere = enquiryId
      ? "tenant_id = ? AND id = ?"
      : (cId && cleanPhone
        ? "tenant_id = ? AND (contact_id = ? OR RIGHT(phone_e164, 10) = ?)"
        : (cId ? "tenant_id = ? AND contact_id = ?" : "tenant_id = ? AND RIGHT(phone_e164, 10) = ?"));
    const enqParams = enquiryId
      ? [resolvedTenantId, Number(enquiryId)]
      : (cId && cleanPhone ? [resolvedTenantId, cId, last10] : [resolvedTenantId, cId || last10]);

    if (enquiryId || cId || cleanPhone) {
      const enqs = db.prepare(`
        SELECT be.*, u.name AS assigned_to_name
        FROM booking_enquiries be
        LEFT JOIN users u ON u.id = be.assigned_to
        WHERE ${enqWhere.replace(/\btenant_id\b/g, "be.tenant_id").replace(/\bid\b/g, "be.id").replace(/\bcontact_id\b/g, "be.contact_id").replace(/\bphone_e164\b/g, "be.phone_e164")}
        ORDER BY be.created_at DESC
        LIMIT 20
      `).all(...enqParams);

      const enqIds = [];
      for (const e of enqs) {
        enqIds.push(e.id);
        events.push({
          id: `enq_${e.id}`,
          type: "ENQUIRY_CREATED",
          title: `Enquiry #${e.id} (${e.status})`,
          description: e.check_in && e.check_out ? `Stay ${e.check_in} → ${e.check_out} · ${e.adults}A/${e.children}C` : (e.notes || ""),
          timestamp: e.created_at,
          actor: e.assigned_to_name || "Pipeline",
          channel: e.source_channel || "SYSTEM",
          metadata: { status: e.status, assignedTo: e.assigned_to, assignedToName: e.assigned_to_name, utm_source: e.utm_source }
        });
      }

      if (enqIds.length > 0) {
        const ph = enqIds.map(() => "?").join(",");
        const notes = db.prepare(`
          SELECT * FROM enquiry_notes
          WHERE tenant_id = ? AND enquiry_id IN (${ph})
          ORDER BY created_at DESC
          LIMIT 30
        `).all(resolvedTenantId, ...enqIds);
        for (const n of notes) {
          events.push({
            id: `note_${n.id}`,
            type: "STAFF_NOTE",
            title: `Note on Enquiry #${n.enquiry_id}`,
            description: n.note_text,
            timestamp: n.created_at,
            actor: n.author_name || n.author_user_id || "Staff",
            channel: "INTERNAL",
            metadata: { enquiryId: n.enquiry_id }
          });
        }

        const qRows = db.prepare(`
          SELECT * FROM quotes
          WHERE tenant_id = ? AND enquiry_id IN (${ph})
          ORDER BY created_at DESC
          LIMIT 25
        `).all(resolvedTenantId, ...enqIds);
        for (const q of qRows) {
          events.push({
            id: `quote_${q.id}`,
            type: "QUOTATION",
            title: `Quotation ${q.quote_number} v${q.version_number || 1} (${q.status})`,
            description: `Total ${q.currency || "INR"} ${Number(q.total || 0).toLocaleString("en-IN")}`,
            timestamp: q.sent_at || q.created_at,
            actor: q.created_by || "Staff",
            channel: "QUOTES",
            metadata: { quoteId: q.id, status: q.status, total: q.total, version: q.version_number || 1 }
          });
        }
      }
    }
  } catch (_) {}

  // 5. CRM Tasks
  try {
    if (cId || enquiryId) {
      const tasks = listTasks(resolvedTenantId, { contactId: cId, enquiryId, limit: 25 });
      for (const t of tasks) {
        events.push({
          id: `task_${t.id}`,
          type: "TASK",
          title: `Task (${t.status}): ${t.title}`,
          description: t.description,
          timestamp: t.created_at,
          actor: t.assigned_to_name || t.created_by || "Team",
          channel: "CRM",
          metadata: { taskId: t.id, status: t.status, priority: t.priority, dueAt: t.due_at }
        });
      }
    }
  } catch (_) {}

  // 6. Consent events
  try {
    const consents = listConsentEvents(resolvedTenantId, { contactId: cId, phone: cleanPhone, limit: 25 });
    for (const c of consents) {
      events.push({
        id: `consent_${c.id}`,
        type: "CONSENT_EVENT",
        title: `${c.channel} consent: ${c.status}`,
        description: `Source: ${c.source}${c.notes ? ` · ${c.notes}` : ""}`,
        timestamp: c.created_at,
        actor: "Customer",
        channel: c.channel,
        metadata: { status: c.status, source: c.source, ref: c.ip_or_wamid }
      });
    }
  } catch (_) {}

  // 7. Universal transactions (Bookings / Orders)
  try {
    if (cleanPhone) {
      const txns = db.prepare(`
        SELECT id, reference_code, transaction_type, source_channel, grand_total, payment_status, fulfillment_status, created_at
        FROM universal_transactions
        WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
          AND (customer_phone = ? OR RIGHT(customer_phone, 10) = ?)
        ORDER BY created_at DESC
        LIMIT 20
      `).all(resolvedTenantId, cleanPhone, last10);
      for (const tx of txns) {
        events.push({
          id: `txn_${tx.id}`,
          type: "TRANSACTION",
          title: `${tx.transaction_type} ${tx.reference_code} (${tx.fulfillment_status})`,
          description: `INR ${Number(tx.grand_total || 0).toLocaleString("en-IN")} · Payment: ${tx.payment_status}`,
          timestamp: tx.created_at,
          actor: tx.source_channel || "SYSTEM",
          channel: tx.source_channel || "COMMERCE",
          metadata: { referenceCode: tx.reference_code, paymentStatus: tx.payment_status, fulfillmentStatus: tx.fulfillment_status }
        });
      }
    }
  } catch (_) {}

  // 8. Relevant audit logs
  try {
    if (enquiryId || cId) {
      const idsToMatch = [enquiryId ? String(enquiryId) : null, cId ? String(cId) : null].filter(Boolean);
      const ph = idsToMatch.map(() => "?").join(",");
      const logs = db.prepare(`
        SELECT a.*, u.name AS user_name
        FROM audit_logs a
        LEFT JOIN users u ON u.id = a.user_id
        WHERE a.tenant_id = ? AND (a.entity_id IN (${ph}) OR a.target_id IN (${ph}))
        ORDER BY a.created_at DESC
        LIMIT 20
      `).all(resolvedTenantId, ...idsToMatch, ...idsToMatch);
      for (const l of logs) {
        events.push({
          id: `audit_${l.id}`,
          type: "AUDIT_EVENT",
          title: l.action,
          description: l.details,
          timestamp: l.created_at,
          actor: l.user_name || l.user_id || "System",
          channel: "AUDIT",
          metadata: { entityType: l.entity_type, entityId: l.entity_id }
        });
      }
    }
  } catch (_) {}

  events.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());

  return {
    contact: resolvedContact,
    timeline: events.slice(0, Math.min(Math.max(Number(limit) || 100, 1), 250))
  };
}

export {
  hydrateContact,
  extractAttribution,
  upsertAndEnrichContact,
  listContacts,
  getContactById,
  getContactByPhone,
  updateContact,
  recordConsentEvent,
  listConsentEvents,
  isContactOptedOut,
  listTasks,
  createTask,
  updateTask,
  createNotification,
  listNotifications,
  markNotificationRead,
  getContactActivityTimeline
};

export default {
  hydrateContact,
  extractAttribution,
  upsertAndEnrichContact,
  listContacts,
  getContactById,
  getContactByPhone,
  updateContact,
  recordConsentEvent,
  listConsentEvents,
  isContactOptedOut,
  listTasks,
  createTask,
  updateTask,
  createNotification,
  listNotifications,
  markNotificationRead,
  getContactActivityTimeline
};
