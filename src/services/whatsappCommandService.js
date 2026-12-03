const { db } = require("../config/database");
const { sendTextMessage } = require("./metaWhatsAppService");
const broadcastEngine = require("./broadcastEngine");
const unifiedCatalogService = require("./universal/unifiedCatalogService");
const hospitalityConfigService = require("./hospitalityConfigService");

const processedCommandWmids = new Map();
const CMD_DEDUP_TTL_MS = 10 * 60 * 1000;

function normalizePhone(phone) {
  return String(phone || "").replace(/\D/g, "");
}

function phoneLast10(phone) {
  const digits = normalizePhone(phone);
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function resolvePublicBaseUrl() {
  return String(process.env.PUBLIC_APP_URL || "https://app.sarvya.com").replace(/\/+$/, "");
}

function resolveReceiptUrl(referenceCode) {
  return `${resolvePublicBaseUrl()}/api/v1/public/receipt/${encodeURIComponent(referenceCode)}`;
}

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

const DEFAULT_COMMANDS = [
  { keyword: "MENU", aliases: ["START", "BOOK"], audience: "CUSTOMER", action_type: "LAUNCH_ROOT_FLOW", response_template: "Opening main booking & catalog menu..." },
  { keyword: "STATUS", aliases: ["MY BOOKINGS"], audience: "CUSTOMER", action_type: "BOOKING_STATUS", response_template: "Checking your latest bookings and status..." },
  { keyword: "OFFER", aliases: [], audience: "CUSTOMER", action_type: "SUBMIT_OFFER", response_template: "Submitting your rate offer..." },
  { keyword: "AGENT", aliases: ["SUPPORT"], audience: "CUSTOMER", action_type: "AGENT_HANDOFF", response_template: "Connecting you to our team right away. Someone will reply shortly!" },
  { keyword: "/approve", aliases: [], audience: "STAFF", action_type: "STAFF_APPROVE", response_template: null },
  { keyword: "/counter", aliases: [], audience: "STAFF", action_type: "STAFF_COUNTER", response_template: null },
  { keyword: "/block", aliases: [], audience: "STAFF", action_type: "STAFF_BLOCK", response_template: null },
  { keyword: "/unblock", aliases: [], audience: "STAFF", action_type: "STAFF_UNBLOCK", response_template: null },
  { keyword: "/price", aliases: [], audience: "STAFF", action_type: "STAFF_PRICE", response_template: null },
  { keyword: "/today", aliases: [], audience: "STAFF", action_type: "STAFF_TODAY", response_template: null }
];

function ensureDefaultCommandsForTenant(tenantId = 1) {
  const numericTenantId = Number(tenantId) || 1;
  try {
    const existingCount = Number(db.prepare(`
      SELECT COUNT(*) as cnt FROM tenant_commands WHERE tenant_id = ? AND delete_status = 0
    `).get(numericTenantId)?.cnt || 0);
    if (existingCount === 0) {
      const ins = db.prepare(`
        INSERT IGNORE INTO tenant_commands (
          tenant_id, keyword, aliases_json, audience, action_type, target_flow_id, response_template, is_active, created_by
        ) VALUES (?, ?, ?, ?, ?, NULL, ?, 1, 'system')
      `);
      for (const cmd of DEFAULT_COMMANDS) {
        ins.run(
          numericTenantId,
          cmd.keyword,
          JSON.stringify(cmd.aliases || []),
          cmd.audience,
          cmd.action_type,
          cmd.response_template || null
        );
      }
    }
  } catch (_) {}
}

function listCommands(tenantId = 1, { includeInactive = false } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  ensureDefaultCommandsForTenant(numericTenantId);
  let sql = `
    SELECT * FROM tenant_commands
    WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
  `;
  if (!includeInactive) {
    sql += " AND is_active = 1";
  }
  sql += " ORDER BY audience ASC, id ASC";
  const rows = db.prepare(sql).all(numericTenantId);
  return rows.map((r) => ({
    ...r,
    aliases: safeJsonParse(r.aliases_json, [])
  }));
}

function upsertCommand(tenantId = 1, data = {}, userId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const keyword = String(data.keyword || "").trim();
  if (!keyword) throw new Error("Command keyword is required.");
  const normalizedKeyword = keyword.startsWith("/") ? keyword.toLowerCase() : keyword.toUpperCase();
  const audience = String(data.audience || (normalizedKeyword.startsWith("/") ? "STAFF" : "CUSTOMER")).toUpperCase();
  const actionType = String(data.action_type || (audience === "STAFF" ? "STAFF_CUSTOM" : "STATIC_REPLY")).toUpperCase();
  const aliasesJson = JSON.stringify(Array.isArray(data.aliases) ? data.aliases : safeJsonParse(data.aliases_json, []));
  const targetFlowId = data.target_flow_id ? Number(data.target_flow_id) : null;
  const responseTemplate = data.response_template ?? null;
  const isActive = data.is_active !== undefined ? (data.is_active ? 1 : 0) : 1;

  if (data.id) {
    db.prepare(`
      UPDATE tenant_commands
      SET keyword = ?, aliases_json = ?, audience = ?, action_type = ?, target_flow_id = ?,
          response_template = ?, is_active = ?, updated_by = ?, updated_at = UTC_TIMESTAMP()
      WHERE id = ? AND tenant_id = ?
    `).run(normalizedKeyword, aliasesJson, audience, actionType, targetFlowId, responseTemplate, isActive, String(userId), Number(data.id), numericTenantId);
    return db.prepare("SELECT * FROM tenant_commands WHERE id = ? AND tenant_id = ?").get(Number(data.id), numericTenantId);
  }

  db.prepare(`
    INSERT INTO tenant_commands (
      tenant_id, keyword, aliases_json, audience, action_type, target_flow_id,
      response_template, is_active, created_by, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      aliases_json = VALUES(aliases_json),
      audience = VALUES(audience),
      action_type = VALUES(action_type),
      target_flow_id = VALUES(target_flow_id),
      response_template = VALUES(response_template),
      is_active = VALUES(is_active),
      delete_status = 0,
      active_status = 1,
      updated_by = VALUES(updated_by),
      updated_at = UTC_TIMESTAMP()
  `).run(numericTenantId, normalizedKeyword, aliasesJson, audience, actionType, targetFlowId, responseTemplate, isActive, String(userId), String(userId));

  const saved = db.prepare("SELECT * FROM tenant_commands WHERE tenant_id = ? AND keyword = ?").get(numericTenantId, normalizedKeyword);
  return saved ? { ...saved, aliases: safeJsonParse(saved.aliases_json, []) } : null;
}

function deleteCommand(tenantId = 1, commandId, userId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  db.prepare(`
    UPDATE tenant_commands
    SET delete_status = 1, active_status = 0, is_active = 0, updated_by = ?, updated_at = UTC_TIMESTAMP()
    WHERE id = ? AND tenant_id = ?
  `).run(String(userId), Number(commandId), numericTenantId);
  return { success: true, id: Number(commandId) };
}

/**
 * Verifies whether an inbound sender phone belongs to an authorized team member of the tenant.
 */
function isAuthorizedStaffPhone(tenantId = 1, senderPhone = "") {
  const numericTenantId = Number(tenantId) || 1;
  const fullDigits = normalizePhone(senderPhone);
  const last10 = phoneLast10(senderPhone);
  if (!fullDigits || last10.length < 8) {
    return { authorized: false, member: null };
  }

  try {
    const members = db.prepare(`
      SELECT * FROM team_members
      WHERE tenant_id = ? AND is_active = 1 AND COALESCE(delete_status, 0) = 0
    `).all(numericTenantId);

    for (const m of members) {
      const mDigits = normalizePhone(m.phone);
      if (mDigits && (mDigits === fullDigits || phoneLast10(mDigits) === last10)) {
        return { authorized: true, member: m };
      }
    }
  } catch (_) {}

  try {
    const users = db.prepare(`
      SELECT u.id, u.name, u.email, u.phone, COALESCE(tum.role, u.role) as role
      FROM users u
      LEFT JOIN tenant_user_memberships tum ON tum.user_id = u.id AND tum.tenant_id = ?
      WHERE (u.tenant_id = ? OR tum.tenant_id = ?) AND COALESCE(u.active_status, 1) = 1 AND u.phone IS NOT NULL
    `).all(numericTenantId, numericTenantId, numericTenantId);

    for (const u of users) {
      const uDigits = normalizePhone(u.phone);
      if (uDigits && (uDigits === fullDigits || phoneLast10(uDigits) === last10)) {
        return {
          authorized: true,
          member: {
            id: u.id,
            user_id: u.id,
            name: u.name || u.email || "Admin",
            role: u.role || "OWNER",
            phone: u.phone,
            can_approve_rates: 1,
            can_manage_inventory: 1
          }
        };
      }
    }
  } catch (_) {}

  return { authorized: false, member: null };
}

function logStaffAudit(tenantId, staffMember, action, targetRef, details = {}) {
  try {
    db.prepare(`
      INSERT INTO audit_logs (tenant_id, user_id, action, entity_type, entity_id, details_json, created_at)
      VALUES (?, ?, ?, 'WHATSAPP_STAFF_COMMAND', ?, ?, UTC_TIMESTAMP())
    `).run(
      Number(tenantId) || 1,
      String(staffMember?.user_id || staffMember?.phone || "staff"),
      action,
      String(targetRef || ""),
      JSON.stringify(details || {})
    );
  } catch (_) {
    try {
      db.prepare(`
        INSERT INTO studio_audit_logs (tenant_id, actor_id, action, details_json, created_at)
        VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
      `).run(Number(tenantId) || 1, String(staffMember?.phone || "staff"), action, JSON.stringify({ targetRef, ...details }));
    } catch (_) {}
  }
}

async function dispatchAndLogReply({ tenantId, incomingPhoneId, cleanPhone, customerName, replyRecord, messageBody, customCredentials, sendTextFn }) {
  const sender = typeof sendTextFn === "function" ? sendTextFn : sendTextMessage;
  let sentRes = null;
  try {
    sentRes = await sender({
      to: cleanPhone,
      body: messageBody,
      customCredentials
    });
  } catch (err) {
    console.warn("[WhatsApp Command] Outbound reply warning:", err.message);
  }

  const nowIso = new Date().toISOString().replace("T", " ").substring(0, 19);
  const botReplyId = sentRes?.messageId || `bot_cmd_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const channelId = replyRecord?.channel_account_id || incomingPhoneId || customCredentials?.phoneNumberId || null;

  try {
    db.prepare(`
      INSERT INTO customer_replies (
        wa_message_id, from_phone, customer_name, message_type,
        message_body, reply_text, reply_sent_at, reply_status,
        link_id, source, is_read, user_id, received_at, tenant_id, channel_account_id
      ) VALUES (?, ?, ?, 'outbound', ?, ?, ?, 'AUTO_REPLIED', ?, 'WHATSAPP_COMMAND', 1, 'bot', ?, ?, ?)
    `).run(
      botReplyId,
      cleanPhone,
      customerName || replyRecord?.customer_name || "Guest",
      messageBody,
      messageBody,
      nowIso,
      replyRecord?.link_id || null,
      nowIso,
      Number(tenantId) || 1,
      channelId
    );
  } catch (_) {}

  if (replyRecord?.id) {
    try {
      db.prepare(`
        UPDATE customer_replies SET reply_text = ?, reply_sent_at = ?, reply_status = 'AUTO_REPLIED' WHERE id = ?
      `).run(messageBody, nowIso, replyRecord.id);
    } catch (_) {}
    broadcastEngine.emit("webhook:reply_updated", {
      ...replyRecord,
      reply_text: messageBody,
      reply_sent_at: nowIso,
      reply_status: "AUTO_REPLIED"
    });
  }

  return {
    handled: true,
    messageId: sentRes?.messageId || botReplyId,
    replyText: messageBody
  };
}

function findOfferingByCodeOrName(tenantId, codeToken) {
  const cleanCode = String(codeToken || "").trim().toLowerCase();
  if (!cleanCode) return null;
  const unified = unifiedCatalogService.getUnifiedOfferings(tenantId, { readOnlySync: true });
  const list = unified.offerings || [];
  return (
    list.find(o => String(o.code || "").toLowerCase() === cleanCode) ||
    list.find(o => String(o.sku || "").toLowerCase() === cleanCode) ||
    list.find(o => String(o.id) === cleanCode) ||
    list.find(o => String(o.name || o.title || "").toLowerCase().includes(cleanCode)) ||
    null
  );
}

function findNegotiationByRef(tenantId, refToken) {
  const numericTenantId = Number(tenantId) || 1;
  const cleanRef = String(refToken || "").trim();
  const numId = Number(cleanRef.replace(/^#/, ""));

  if (!Number.isNaN(numId) && numId > 0) {
    const byId = db.prepare(`
      SELECT * FROM inapp_rate_negotiations
      WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
      LIMIT 1
    `).get(numId, numericTenantId);
    if (byId) return byId;
  }

  if (cleanRef) {
    const byRef = db.prepare(`
      SELECT * FROM inapp_rate_negotiations
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
        AND (LOWER(COALESCE(reference_code, '')) = LOWER(?) OR CAST(id AS CHAR) = ?)
      ORDER BY id DESC LIMIT 1
    `).get(numericTenantId, cleanRef, cleanRef);
    if (byRef) return byRef;
  }

  return null;
}

/**
 * Resolves and executes Customer or Authorized Staff WhatsApp commands.
 * Never suppressed by "Once Per Customer" auto-reply rules; deduplicated strictly by Meta wamid.
 */
async function tryHandleInboundCommand({
  tenantId = 1,
  phoneNumberId = "",
  senderPhone = "",
  messageText = "",
  waMessageId = "",
  customerName = "Guest",
  customCredentials = {},
  replyRecord = null,
  pauseBotFn = null,
  resumeBotFn = null,
  sendTextFn = null
} = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const rawText = String(messageText || "").trim();
  if (!rawText) return { handled: false };

  // Strict Meta wamid deduplication
  if (waMessageId) {
    const now = Date.now();
    for (const [k, ts] of processedCommandWmids.entries()) {
      if (now - ts > CMD_DEDUP_TTL_MS) processedCommandWmids.delete(k);
    }
    const dedupKey = `${numericTenantId}:${waMessageId}`;
    if (processedCommandWmids.has(dedupKey)) {
      return { handled: true, duplicate: true };
    }
    processedCommandWmids.set(dedupKey, now);
  }

  const cleanPhone = normalizePhone(senderPhone);
  const last10 = phoneLast10(senderPhone);
  const tokens = rawText.split(/\s+/).filter(Boolean);
  const firstWord = tokens[0] || "";
  const upperFull = rawText.toUpperCase();
  const upperFirst = firstWord.toUpperCase();
  const lowerFirst = firstWord.toLowerCase();

  // -------------------------------------------------------------------------
  // A. STAFF SLASH COMMANDS (Phone-Number Authorized Against team_members)
  // -------------------------------------------------------------------------
  if (rawText.startsWith("/")) {
    const auth = isAuthorizedStaffPhone(numericTenantId, senderPhone);
    if (!auth.authorized) {
      logStaffAudit(numericTenantId, { phone: cleanPhone }, "UNAUTHORIZED_STAFF_COMMAND_ATTEMPT", rawText, {
        senderPhone: cleanPhone
      });
      return { handled: true, authorized: false, ignored: true };
    }

    const staffMember = auth.member;

    // 1. /approve <ref>
    if (lowerFirst === "/approve") {
      const refToken = tokens[1];
      if (!refToken) {
        return await dispatchAndLogReply({
          tenantId: numericTenantId,
          incomingPhoneId: phoneNumberId,
          cleanPhone,
          customerName: staffMember.name,
          replyRecord,
          messageBody: "Usage: /approve <offer_id_or_ref>",
          customCredentials,
          sendTextFn
        });
      }

      const neg = findNegotiationByRef(numericTenantId, refToken);
      if (!neg) {
        return await dispatchAndLogReply({
          tenantId: numericTenantId,
          incomingPhoneId: phoneNumberId,
          cleanPhone,
          customerName: staffMember.name,
          replyRecord,
          messageBody: `⚠️ Rate offer '${refToken}' was not found for your workspace.`,
          customCredentials,
          sendTextFn
        });
      }

      const inappNegotiationService = require("./inapp/inappNegotiationService");
      inappNegotiationService.agentAction(numericTenantId, neg.id, {
        action: "APPROVE",
        userId: `wa_staff:${staffMember.phone}`,
        agentNote: `Approved via WhatsApp by ${staffMember.name}`
      });

      const approvedPrice = Number(neg.customer_offer_price || neg.base_unit_price || 0);
      logStaffAudit(numericTenantId, staffMember, "STAFF_CMD_APPROVE", neg.reference_code || neg.id, { approvedPrice });

      // Notify customer if customer phone is available (either neg.phone or linked inapp_sessions)
      let targetCustomerPhone = neg.phone || null;
      if (!targetCustomerPhone && neg.session_id) {
        const sess = db.prepare("SELECT customer_phone FROM inapp_sessions WHERE id = ? LIMIT 1").get(neg.session_id);
        targetCustomerPhone = sess?.customer_phone || null;
      }
      if (targetCustomerPhone && normalizePhone(targetCustomerPhone) !== cleanPhone) {
        const sender = typeof sendTextFn === "function" ? sendTextFn : sendTextMessage;
        try {
          await sender({
            to: normalizePhone(targetCustomerPhone),
            body: `✅ Great news! Your offer of *₹${approvedPrice.toLocaleString("en-IN")}* for *${neg.item_title}* (Ref: #${neg.reference_code || neg.id}) has been *approved*! Your special rate is held for 30 minutes.`,
            customCredentials
          });
        } catch (_) {}
      }

      return await dispatchAndLogReply({
        tenantId: numericTenantId,
        incomingPhoneId: phoneNumberId,
        cleanPhone,
        customerName: staffMember.name,
        replyRecord,
        messageBody: `✅ Approved offer #${neg.reference_code || neg.id} (${neg.item_title}) at ₹${approvedPrice.toLocaleString("en-IN")}. Hold active for 30 mins & customer notified.`,
        customCredentials,
        sendTextFn
      });
    }

    // 2. /counter <ref> <amount>
    if (lowerFirst === "/counter") {
      const refToken = tokens[1];
      const counterAmt = Number(String(tokens[2] || "").replace(/[^0-9.]/g, ""));
      if (!refToken || Number.isNaN(counterAmt) || counterAmt <= 0) {
        return await dispatchAndLogReply({
          tenantId: numericTenantId,
          incomingPhoneId: phoneNumberId,
          cleanPhone,
          customerName: staffMember.name,
          replyRecord,
          messageBody: "Usage: /counter <offer_id_or_ref> <amount>",
          customCredentials,
          sendTextFn
        });
      }

      const neg = findNegotiationByRef(numericTenantId, refToken);
      if (!neg) {
        return await dispatchAndLogReply({
          tenantId: numericTenantId,
          incomingPhoneId: phoneNumberId,
          cleanPhone,
          customerName: staffMember.name,
          replyRecord,
          messageBody: `⚠️ Offer '${refToken}' not found.`,
          customCredentials,
          sendTextFn
        });
      }

      const inappNegotiationService = require("./inapp/inappNegotiationService");
      inappNegotiationService.agentAction(numericTenantId, neg.id, {
        action: "COUNTER",
        counterPrice: counterAmt,
        userId: `wa_staff:${staffMember.phone}`,
        agentNote: `Counter offer via WhatsApp by ${staffMember.name}`
      });

      logStaffAudit(numericTenantId, staffMember, "STAFF_CMD_COUNTER", neg.reference_code || neg.id, { counterAmt });

      let targetCustomerPhone = neg.phone || null;
      if (!targetCustomerPhone && neg.session_id) {
        const sess = db.prepare("SELECT customer_phone FROM inapp_sessions WHERE id = ? LIMIT 1").get(neg.session_id);
        targetCustomerPhone = sess?.customer_phone || null;
      }
      if (targetCustomerPhone && normalizePhone(targetCustomerPhone) !== cleanPhone) {
        const sender = typeof sendTextFn === "function" ? sendTextFn : sendTextMessage;
        try {
          await sender({
            to: normalizePhone(targetCustomerPhone),
            body: `💬 *Counter Offer Received* for *${neg.item_title}* (#${neg.reference_code || neg.id}): Our team can offer *₹${counterAmt.toLocaleString("en-IN")}*. Reply *OFFER ${counterAmt}* or confirm in chat!`,
            customCredentials
          });
        } catch (_) {}
      }

      return await dispatchAndLogReply({
        tenantId: numericTenantId,
        incomingPhoneId: phoneNumberId,
        cleanPhone,
        customerName: staffMember.name,
        replyRecord,
        messageBody: `💬 Counter-offer of ₹${counterAmt.toLocaleString("en-IN")} sent for #${neg.reference_code || neg.id} (${neg.item_title}).`,
        customCredentials,
        sendTextFn
      });
    }

    // 3. /block <code> <YYYY-MM-DD> & /unblock <code> <YYYY-MM-DD>
    if (lowerFirst === "/block" || lowerFirst === "/unblock") {
      const codeToken = tokens[1];
      const dateStr = tokens[2];
      const isBlock = lowerFirst === "/block";
      if (!codeToken || !dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        return await dispatchAndLogReply({
          tenantId: numericTenantId,
          incomingPhoneId: phoneNumberId,
          cleanPhone,
          customerName: staffMember.name,
          replyRecord,
          messageBody: `Usage: ${lowerFirst} <item_or_room_code> <YYYY-MM-DD>`,
          customCredentials,
          sendTextFn
        });
      }

      const offering = findOfferingByCodeOrName(numericTenantId, codeToken);
      if (!offering) {
        return await dispatchAndLogReply({
          tenantId: numericTenantId,
          incomingPhoneId: phoneNumberId,
          cleanPhone,
          customerName: staffMember.name,
          replyRecord,
          messageBody: `⚠️ Offering code '${codeToken}' not found in unified catalog.`,
          customCredentials,
          sendTextFn
        });
      }

      if (offering.source === "HOSPITALITY_INVENTORY" || offering.room_type_id) {
        const roomTypeId = Number(offering.room_type_id || offering.id);
        const propId = Number(offering.property_id || 1);
        const existingDaily = db.prepare(`
          SELECT * FROM room_inventory_daily
          WHERE tenant_id = ? AND room_type_id = ? AND inventory_date = ?
          LIMIT 1
        `).get(numericTenantId, roomTypeId, dateStr);

        if (existingDaily) {
          db.prepare(`
            UPDATE room_inventory_daily
            SET is_closed = ?, available_qty = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).run(isBlock ? 1 : 0, isBlock ? 0 : Math.max(1, Number(existingDaily.total_rooms || 5) - Number(existingDaily.allocated_qty || 0)), `wa_staff:${staffMember.phone}`, existingDaily.id);
        } else {
          db.prepare(`
            INSERT INTO room_inventory_daily (
              tenant_id, property_id, room_type_id, inventory_date, total_rooms, blocked_qty,
              out_of_service_qty, allocated_qty, available_qty, base_rate, is_closed, updated_by
            ) VALUES (?, ?, ?, ?, 5, 0, 0, 0, ?, ?, ?, ?)
          `).run(numericTenantId, propId, roomTypeId, dateStr, isBlock ? 0 : 5, Number(offering.basePrice || 0), isBlock ? 1 : 0, `wa_staff:${staffMember.phone}`);
        }
      } else {
        const itemId = Number(offering.catalog_item_id || offering.id);
        const entityId = Number(offering.entity_id || 1);
        // Toggle daily_inventory_matrix AND catalog_availability_slots if present
        db.prepare(`
          INSERT INTO daily_inventory_matrix (tenant_id, entity_id, item_id, inventory_date, available_qty, is_closed)
          VALUES (?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            is_closed = VALUES(is_closed),
            available_qty = VALUES(available_qty),
            updated_at = CURRENT_TIMESTAMP
        `).run(numericTenantId, entityId, itemId, dateStr, isBlock ? 0 : Math.max(1, Number(offering.available_units || 10)), isBlock ? 1 : 0);

        db.prepare(`
          UPDATE catalog_availability_slots
          SET is_blocked = ?, updated_at = UTC_TIMESTAMP()
          WHERE tenant_id = ? AND catalog_item_id = ? AND slot_date = ?
        `).run(isBlock ? 1 : 0, numericTenantId, itemId, dateStr);
      }

      logStaffAudit(numericTenantId, staffMember, isBlock ? "STAFF_CMD_BLOCK" : "STAFF_CMD_UNBLOCK", offering.code, {
        date: dateStr,
        offeringId: offering.id
      });

      return await dispatchAndLogReply({
        tenantId: numericTenantId,
        incomingPhoneId: phoneNumberId,
        cleanPhone,
        customerName: staffMember.name,
        replyRecord,
        messageBody: isBlock
          ? `🔒 *Blocked* ${offering.name} (${offering.code}) for ${dateStr}.`
          : `🔓 *Unblocked* ${offering.name} (${offering.code}) for ${dateStr}. Now open for bookings.`,
        customCredentials,
        sendTextFn
      });
    }

    // 4. /price <code> <amount>
    if (lowerFirst === "/price") {
      const codeToken = tokens[1];
      const newPrice = Number(String(tokens[2] || "").replace(/[^0-9.]/g, ""));
      if (!codeToken || Number.isNaN(newPrice) || newPrice <= 0) {
        return await dispatchAndLogReply({
          tenantId: numericTenantId,
          incomingPhoneId: phoneNumberId,
          cleanPhone,
          customerName: staffMember.name,
          replyRecord,
          messageBody: "Usage: /price <item_or_room_code> <amount>",
          customCredentials,
          sendTextFn
        });
      }

      const offering = findOfferingByCodeOrName(numericTenantId, codeToken);
      if (!offering) {
        return await dispatchAndLogReply({
          tenantId: numericTenantId,
          incomingPhoneId: phoneNumberId,
          cleanPhone,
          customerName: staffMember.name,
          replyRecord,
          messageBody: `⚠️ Offering code '${codeToken}' not found.`,
          customCredentials,
          sendTextFn
        });
      }

      if (offering.source === "HOSPITALITY_INVENTORY" || offering.room_type_id) {
        const roomTypeId = Number(offering.room_type_id || offering.id);
        const propId = Number(offering.property_id || 1);
        hospitalityConfigService.updateRoomCategory(roomTypeId, propId, { base_rate: newPrice }, numericTenantId, `wa_staff:${staffMember.phone}`);
      } else {
        const itemId = Number(offering.catalog_item_id || offering.id);
        db.prepare(`
          UPDATE catalog_items SET base_price = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?
        `).run(newPrice, itemId, numericTenantId);
      }

      logStaffAudit(numericTenantId, staffMember, "STAFF_CMD_PRICE", offering.code, {
        oldPrice: offering.basePrice,
        newPrice
      });

      return await dispatchAndLogReply({
        tenantId: numericTenantId,
        incomingPhoneId: phoneNumberId,
        cleanPhone,
        customerName: staffMember.name,
        replyRecord,
        messageBody: `💰 Updated price of *${offering.name}* (${offering.code}) to *₹${newPrice.toLocaleString("en-IN")}* / ${offering.unitLabel || "unit"} across WebView & WhatsApp.`,
        customCredentials,
        sendTextFn
      });
    }

    // 5. /today
    if (lowerFirst === "/today") {
      const todayStr = new Date().toISOString().split("T")[0];
      const bookings = db.prepare(`
        SELECT booking_ref, guest_name, room_preference, check_in, status, estimated_total
        FROM booking_enquiries
        WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
          AND (DATE(check_in) = ? OR DATE(created_at) = ?)
        ORDER BY id DESC LIMIT 10
      `).all(numericTenantId, todayStr, todayStr);

      const txns = db.prepare(`
        SELECT reference_code, customer_name, transaction_type, fulfillment_status, grand_total
        FROM universal_transactions
        WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
          AND (DATE(service_date) = ? OR DATE(created_at) = ?)
        ORDER BY id DESC LIMIT 10
      `).all(numericTenantId, todayStr, todayStr);

      const lines = [`📊 *Today's Summary (${todayStr})*`];
      if (bookings.length === 0 && txns.length === 0) {
        lines.push("No check-ins, orders, or bookings recorded yet for today.");
      } else {
        for (const b of bookings) {
          lines.push(`• *${b.booking_ref || "Booking"}* — ${b.guest_name || "Guest"} (${b.room_preference || "Stay"}) [${b.status}] ₹${Number(b.estimated_total || 0).toLocaleString("en-IN")}`);
        }
        for (const t of txns) {
          lines.push(`• *${t.reference_code}* — ${t.customer_name || "Customer"} (${t.transaction_type}) [${t.fulfillment_status}] ₹${Number(t.grand_total || 0).toLocaleString("en-IN")}`);
        }
      }

      logStaffAudit(numericTenantId, staffMember, "STAFF_CMD_TODAY", todayStr, {
        bookingsCount: bookings.length,
        txnsCount: txns.length
      });

      return await dispatchAndLogReply({
        tenantId: numericTenantId,
        incomingPhoneId: phoneNumberId,
        cleanPhone,
        customerName: staffMember.name,
        replyRecord,
        messageBody: lines.join("\n"),
        customCredentials,
        sendTextFn
      });
    }

    return { handled: false };
  }

  // -------------------------------------------------------------------------
  // B. CONFIGURED TENANT COMMANDS & BUILT-IN CUSTOMER COMMANDS
  // -------------------------------------------------------------------------
  ensureDefaultCommandsForTenant(numericTenantId);
  const configuredCommands = listCommands(numericTenantId).filter(c => c.audience === "CUSTOMER");

  let matchedCmd = configuredCommands.find(c => {
    const kw = String(c.keyword || "").toUpperCase();
    if (upperFirst === kw || upperFull === kw) return true;
    const aliases = Array.isArray(c.aliases) ? c.aliases.map(a => String(a).toUpperCase()) : [];
    return aliases.includes(upperFirst) || aliases.includes(upperFull);
  }) || null;

  // Fallback mapping even if tenant edited aliases
  const effectiveAction = matchedCmd?.action_type || (
    ["MENU", "START", "BOOK"].includes(upperFirst) ? "LAUNCH_ROOT_FLOW" :
    (upperFirst === "STATUS" || upperFull.startsWith("MY BOOKINGS")) ? "BOOKING_STATUS" :
    upperFirst === "OFFER" ? "SUBMIT_OFFER" :
    ["AGENT", "SUPPORT"].includes(upperFirst) ? "AGENT_HANDOFF" : null
  );

  if (!effectiveAction) {
    return { handled: false };
  }

  // 1. AGENT / SUPPORT -> pause bot and hand off cleanly to #inbox
  if (effectiveAction === "AGENT_HANDOFF") {
    if (typeof pauseBotFn === "function") {
      try {
        pauseBotFn(cleanPhone, { tenantId: numericTenantId, phoneNumberId: phoneNumberId || "", reason: `Customer texted ${upperFirst}` });
      } catch (_) {}
    } else {
      try {
        db.prepare(`
          INSERT INTO conversation_handoff_states (tenant_id, phone_number_id, clean_phone, is_paused, paused_until, paused_by, reason)
          VALUES (?, ?, ?, 1, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 4 HOUR), 'customer_command', ?)
          ON DUPLICATE KEY UPDATE is_paused = 1, paused_until = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 4 HOUR), reason = VALUES(reason)
        `).run(numericTenantId, phoneNumberId || "", cleanPhone, `Customer requested ${upperFirst}`);
      } catch (_) {}
    }

    broadcastEngine.emit("inbox:handoff_requested", {
      tenantId: numericTenantId,
      phone: cleanPhone,
      customerName,
      keyword: upperFirst
    });

    const msg = matchedCmd?.response_template || "🙌 Connected you with our support team! A team member will message you shortly. (Reply *MENU* anytime to resume automated booking.)";
    return await dispatchAndLogReply({
      tenantId: numericTenantId,
      incomingPhoneId: phoneNumberId,
      cleanPhone,
      customerName,
      replyRecord,
      messageBody: msg,
      customCredentials,
      sendTextFn
    });
  }

  // 2. MENU / START / BOOK or Custom Flow Command -> unpause bot & launch Root/Target Flow
  if (effectiveAction === "LAUNCH_ROOT_FLOW" || effectiveAction === "LAUNCH_FLOW") {
    if (typeof resumeBotFn === "function") {
      try {
        resumeBotFn(cleanPhone, { tenantId: numericTenantId, phoneNumberId: phoneNumberId || "" });
      } catch (_) {}
    }
    let rootFlowId = matchedCmd?.target_flow_id ? Number(matchedCmd.target_flow_id) : null;
    if (!rootFlowId) {
      try {
        const gf = db.prepare("SELECT root_flow_id FROM flow_global_settings WHERE tenant_id = ? LIMIT 1").get(numericTenantId);
        if (gf?.root_flow_id) rootFlowId = Number(gf.root_flow_id);
      } catch (_) {}
    }
    return {
      handled: false,
      forceLaunchRootFlow: true,
      targetFlowId: rootFlowId,
      commandKeyword: matchedCmd?.keyword || upperFirst
    };
  }

  // 3. STATIC_REPLY custom customer command
  if (effectiveAction === "STATIC_REPLY" && matchedCmd?.response_template) {
    return await dispatchAndLogReply({
      tenantId: numericTenantId,
      incomingPhoneId: phoneNumberId,
      cleanPhone,
      customerName,
      replyRecord,
      messageBody: matchedCmd.response_template,
      customCredentials,
      sendTextFn
    });
  }

  // 4. STATUS <ref> / MY BOOKINGS -> live booking/order status + public receipt URL
  if (effectiveAction === "BOOKING_STATUS") {
    const refArg = upperFull.startsWith("MY BOOKINGS") ? tokens[2] : tokens[1];
    const lines = [];

    if (refArg) {
      const txn = db.prepare(`
        SELECT reference_code, transaction_type, fulfillment_status, payment_status, grand_total, service_date
        FROM universal_transactions
        WHERE tenant_id = ? AND UPPER(reference_code) = UPPER(?) AND COALESCE(delete_status, 0) = 0
        LIMIT 1
      `).get(numericTenantId, refArg);

      const booking = !txn ? db.prepare(`
        SELECT booking_ref, guest_name, room_preference, check_in, check_out, status, estimated_total
        FROM booking_enquiries
        WHERE tenant_id = ? AND (UPPER(booking_ref) = UPPER(?) OR CAST(id AS CHAR) = ?) AND COALESCE(delete_status, 0) = 0
        LIMIT 1
      `).get(numericTenantId, refArg, refArg) : null;

      if (txn) {
        lines.push(`📄 *Order / Booking ${txn.reference_code}*`);
        lines.push(`Status: *${txn.fulfillment_status}* (${txn.payment_status})`);
        lines.push(`Total: *₹${Number(txn.grand_total || 0).toLocaleString("en-IN")}*`);
        lines.push(`Receipt: ${resolveReceiptUrl(txn.reference_code)}`);
      } else if (booking) {
        const ref = booking.booking_ref || refArg;
        lines.push(`🏨 *Booking ${ref}*`);
        lines.push(`Room/Unit: *${booking.room_preference || "Standard"}* (${booking.check_in} → ${booking.check_out})`);
        lines.push(`Status: *${booking.status}* · Total: *₹${Number(booking.estimated_total || 0).toLocaleString("en-IN")}*`);
        lines.push(`Receipt: ${resolveReceiptUrl(ref)}`);
      } else {
        lines.push(`🔍 No booking or order found with reference *${refArg}*. Reply *MY BOOKINGS* to view your recent bookings.`);
      }
    } else {
      const bookings = db.prepare(`
        SELECT booking_ref, id, room_preference, check_in, check_out, status, estimated_total
        FROM booking_enquiries
        WHERE tenant_id = ? AND RIGHT(REGEXP_REPLACE(COALESCE(guest_phone, ''), '[^0-9]', ''), 10) = ?
          AND COALESCE(delete_status, 0) = 0
        ORDER BY id DESC LIMIT 3
      `).all(numericTenantId, last10);

      const txns = db.prepare(`
        SELECT reference_code, transaction_type, fulfillment_status, grand_total
        FROM universal_transactions
        WHERE tenant_id = ? AND RIGHT(REGEXP_REPLACE(COALESCE(customer_phone, ''), '[^0-9]', ''), 10) = ?
          AND COALESCE(delete_status, 0) = 0
        ORDER BY id DESC LIMIT 3
      `).all(numericTenantId, last10);

      if (bookings.length === 0 && txns.length === 0) {
        lines.push("📋 You have no active bookings or orders yet. Reply *MENU* or *BOOK* to start!");
      } else {
        lines.push("📋 *Your Recent Bookings & Orders*");
        for (const t of txns) {
          lines.push(`• *${t.reference_code}* — ${t.fulfillment_status} · ₹${Number(t.grand_total || 0).toLocaleString("en-IN")}\n  Receipt: ${resolveReceiptUrl(t.reference_code)}`);
        }
        for (const b of bookings) {
          const ref = b.booking_ref || `BK-${b.id}`;
          lines.push(`• *${ref}* — ${b.room_preference || "Booking"} [${b.status}] · ₹${Number(b.estimated_total || 0).toLocaleString("en-IN")}\n  Receipt: ${resolveReceiptUrl(ref)}`);
        }
      }
    }

    return await dispatchAndLogReply({
      tenantId: numericTenantId,
      incomingPhoneId: phoneNumberId,
      cleanPhone,
      customerName,
      replyRecord,
      messageBody: lines.join("\n"),
      customCredentials,
      sendTextFn
    });
  }

  // 5. OFFER <amount> -> submits guardrailed offer into inapp_rate_negotiations
  if (effectiveAction === "SUBMIT_OFFER") {
    let offerAmount = null;
    let itemCode = null;
    if (tokens.length >= 3) {
      itemCode = tokens[1];
      offerAmount = Number(String(tokens[2] || "").replace(/[^0-9.]/g, ""));
    } else if (tokens.length === 2) {
      offerAmount = Number(String(tokens[1] || "").replace(/[^0-9.]/g, ""));
    }

    if (!offerAmount || Number.isNaN(offerAmount) || offerAmount <= 0) {
      return await dispatchAndLogReply({
        tenantId: numericTenantId,
        incomingPhoneId: phoneNumberId,
        cleanPhone,
        customerName,
        replyRecord,
        messageBody: "Usage: *OFFER <amount>* (e.g. `OFFER 2700`) or *OFFER <code> <amount>*.",
        customCredentials,
        sendTextFn
      });
    }

    const inappNegotiationService = require("./inapp/inappNegotiationService");
    const result = inappNegotiationService.submitWhatsAppOffer(numericTenantId, cleanPhone, {
      offeredPrice: offerAmount,
      itemCode,
      customerName
    });

    if (!result.success) {
      return await dispatchAndLogReply({
        tenantId: numericTenantId,
        incomingPhoneId: phoneNumberId,
        cleanPhone,
        customerName,
        replyRecord,
        messageBody: `ℹ️ ${result.message || "Could not submit rate offer."}`,
        customCredentials,
        sendTextFn
      });
    }

    const neg = result.negotiation;
    let msg;
    if (result.status === "AUTO_APPROVED") {
      msg = `🎉 *Instant Rate Approved!* (#${neg.reference_code})\nItem: *${neg.item_title}*\nApproved Rate: *₹${Number(neg.approved_final_price).toLocaleString("en-IN")}*\n⏳ This special rate is held for *30 minutes*. Reply *MENU* or tap your booking card to confirm!`;
    } else {
      msg = `📩 *Offer Submitted for Host Review* (#${neg.reference_code})\nItem: *${neg.item_title}*\nYour Offer: *₹${Number(neg.customer_offer_price).toLocaleString("en-IN")}*\nOur team is reviewing your request and will reply here shortly.`;
    }

    return await dispatchAndLogReply({
      tenantId: numericTenantId,
      incomingPhoneId: phoneNumberId,
      cleanPhone,
      customerName,
      replyRecord,
      messageBody: msg,
      customCredentials,
      sendTextFn
    });
  }

  return { handled: false };
}

module.exports = {
  ensureDefaultCommandsForTenant,
  listCommands,
  upsertCommand,
  deleteCommand,
  isAuthorizedStaffPhone,
  tryHandleInboundCommand
};
