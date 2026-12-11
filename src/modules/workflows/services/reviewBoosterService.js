import crypto from "node:crypto";
import { db, internalEventBus, jobQueueService } from "../../../shared/index.js";
import { reviewBoosterSettingsService } from "../../auth-tenants/index.js";
import { contactCrmService } from "../../crm-inbox/index.js";
import { metaWhatsAppService } from "../../whatsapp/index.js";

function resolveBusinessName(tenantId) {
  const numericTenantId = Number(tenantId) || 1;
  try {
    const store = db.prepare(`
      SELECT store_name FROM ecom_stores
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
      ORDER BY id ASC LIMIT 1
    `).get(numericTenantId);
    if (store?.store_name) return String(store.store_name).trim();
  } catch (_) {}
  try {
    const prop = db.prepare(`
      SELECT name FROM properties
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
      ORDER BY CASE WHEN publication_status = 'PUBLISHED' THEN 0 ELSE 1 END, id ASC LIMIT 1
    `).get(numericTenantId);
    if (prop?.name) return String(prop.name).trim();
  } catch (_) {}
  try {
    const t = db.prepare("SELECT name FROM tenants WHERE id = ? LIMIT 1").get(numericTenantId);
    if (t?.name) return String(t.name).trim();
  } catch (_) {}
  return "our business";
}

function buildReviewBoosterMessage({ customerName, businessName, reviewUrl }) {
  const greeting = customerName ? `Hi ${String(customerName).trim()}, ` : "Hi! ";
  return (
    `${greeting}thank you for choosing ${businessName}! ` +
    `We'd truly appreciate your quick feedback on Google Maps: ${reviewUrl}`
  );
}

/**
 * Schedules a delayed REVIEW_BOOSTER_SEND job for a checked-out booking or delivered order,
 * enforcing tenant enablement, opt-out checks, and strict per-transaction idempotency.
 */
function scheduleReviewBoosterJob({
  tenantId = 1,
  transactionId = null,
  referenceCode = null,
  customerPhone = null,
  customerName = null,
  delayHoursOverride = null,
  isSimulation = false
} = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const settings = reviewBoosterSettingsService.getReviewBoosterSettings(numericTenantId);
  if (!settings.review_booster_enabled || !settings.google_review_url) {
    return { scheduled: false, reason: "BOOSTER_DISABLED_OR_NO_URL" };
  }

  let txn = null;
  if (transactionId || referenceCode) {
    try {
      txn = db.prepare(`
        SELECT id, reference_code, customer_phone, customer_name
        FROM universal_transactions
        WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
          AND (${transactionId ? "id = ?" : "reference_code = ?"})
        LIMIT 1
      `).get(numericTenantId, transactionId || referenceCode);
    } catch (_) {}
  }

  const resolvedRef = String(referenceCode || txn?.reference_code || (transactionId ? `TXN-${transactionId}` : "")).trim();
  if (!resolvedRef) {
    return { scheduled: false, reason: "MISSING_REFERENCE" };
  }

  const resolvedTxnId = Number(transactionId || txn?.id || 0) || null;
  const rawPhone = String(customerPhone || txn?.customer_phone || "").replace(/\D/g, "");
  const cleanName = String(customerName || txn?.customer_name || "").trim() || null;

  if (!rawPhone || rawPhone.length < 8) {
    return { scheduled: false, reason: "MISSING_PHONE" };
  }

  const existing = db.prepare(`
    SELECT id, status, job_id FROM review_booster_logs
    WHERE tenant_id = ? AND reference_code = ?
    LIMIT 1
  `).get(numericTenantId, resolvedRef);

  if (existing) {
    return {
      scheduled: false,
      duplicate: true,
      existingStatus: existing.status,
      jobId: existing.job_id || null
    };
  }

  const optedOut = contactCrmService.isContactOptedOut(numericTenantId, {
    phone: rawPhone,
    channel: "WHATSAPP"
  });

  if (optedOut) {
    try {
      db.prepare(`
        INSERT IGNORE INTO review_booster_logs (
          tenant_id, transaction_id, reference_code, customer_phone,
          review_url, status, skip_reason
        ) VALUES (?, ?, ?, ?, ?, 'SKIPPED_OPT_OUT', 'OPTED_OUT_BEFORE_SCHEDULE')
      `).run(numericTenantId, resolvedTxnId, resolvedRef, rawPhone, settings.google_review_url);
    } catch (_) {}
    return { scheduled: false, optedOut: true, reason: "OPTED_OUT" };
  }

  const delayHours = (delayHoursOverride !== null && delayHoursOverride !== undefined && Number.isFinite(Number(delayHoursOverride)))
    ? Math.max(0, Number(delayHoursOverride))
    : settings.review_delay_hours;
  const runAt = new Date(Date.now() + delayHours * 60 * 60 * 1000);
  const idempotencyKey = `review_booster:${numericTenantId}:${resolvedRef}`;

  const jobRes = jobQueueService.enqueueJob({
    tenantId: numericTenantId,
    queueName: "default",
    jobType: "REVIEW_BOOSTER_SEND",
    idempotencyKey,
    runAt,
    priority: 60,
    payload: {
      tenantId: numericTenantId,
      transactionId: resolvedTxnId,
      referenceCode: resolvedRef,
      customerPhone: rawPhone,
      customerName: cleanName,
      reviewUrl: settings.google_review_url,
      templateName: settings.review_template_name || null,
      isSimulation: Boolean(isSimulation)
    }
  });

  try {
    db.prepare(`
      INSERT IGNORE INTO review_booster_logs (
        tenant_id, transaction_id, reference_code, customer_phone,
        review_url, job_id, status
      ) VALUES (?, ?, ?, ?, ?, ?, 'SCHEDULED')
    `).run(
      numericTenantId,
      resolvedTxnId,
      resolvedRef,
      rawPhone,
      settings.google_review_url,
      jobRes?.jobId || null
    );
  } catch (_) {}

  return {
    scheduled: true,
    jobId: jobRes?.jobId || null,
    idempotencyKey,
    referenceCode: resolvedRef,
    delayHours,
    runAt: runAt.toISOString()
  };
}

/**
 * Worker processor for REVIEW_BOOSTER_SEND delayed queue jobs.
 */
async function processReviewBoosterJob(payload = {}, job = {}) {
  const tenantId = Number(payload?.tenantId || job?.tenant_id || 1);
  const referenceCode = String(payload?.referenceCode || "").trim();
  const cleanPhone = String(payload?.customerPhone || "").replace(/\D/g, "");
  if (!referenceCode || !cleanPhone) {
    return { skipped: true, reason: "MISSING_REFERENCE_OR_PHONE" };
  }

  const existingLog = db.prepare(`
    SELECT * FROM review_booster_logs
    WHERE tenant_id = ? AND reference_code = ?
    LIMIT 1
  `).get(tenantId, referenceCode);

  if (existingLog && existingLog.status === "SENT") {
    return { skipped: true, duplicate: true, reason: "ALREADY_SENT" };
  }

  const settings = reviewBoosterSettingsService.getReviewBoosterSettings(tenantId);
  const reviewUrl = String(settings.google_review_url || payload?.reviewUrl || "").trim();
  if (!settings.review_booster_enabled || !reviewUrl) {
    if (existingLog) {
      db.prepare(`
        UPDATE review_booster_logs SET status = 'SKIPPED_DISABLED', skip_reason = 'BOOSTER_DISABLED_OR_NO_URL' WHERE id = ?
      `).run(existingLog.id);
    }
    return { skipped: true, reason: "BOOSTER_DISABLED_OR_NO_URL" };
  }

  if (contactCrmService.isContactOptedOut(tenantId, { phone: cleanPhone, channel: "WHATSAPP" })) {
    db.prepare(`
      INSERT INTO review_booster_logs (tenant_id, transaction_id, reference_code, customer_phone, review_url, status, skip_reason)
      VALUES (?, ?, ?, ?, ?, 'SKIPPED_OPT_OUT', 'OPTED_OUT')
      ON DUPLICATE KEY UPDATE status = 'SKIPPED_OPT_OUT', skip_reason = 'OPTED_OUT'
    `).run(tenantId, payload?.transactionId || null, referenceCode, cleanPhone, reviewUrl);
    try {
      db.prepare(`
        INSERT INTO audit_logs (tenant_id, user_id, action, entity_type, entity_id, details, metadata_json)
        VALUES (?, 'worker', 'REVIEW_BOOSTER_SKIPPED_OPT_OUT', 'review_booster', ?, ?, ?)
      `).run(tenantId, referenceCode, `Skipped review request for opted-out contact ${cleanPhone}`, JSON.stringify({ referenceCode }));
    } catch (_) {}
    return { skipped: true, reason: "OPTED_OUT", phone: cleanPhone };
  }

  const businessName = resolveBusinessName(tenantId);
  const messageBody = buildReviewBoosterMessage({
    customerName: payload?.customerName || null,
    businessName,
    reviewUrl
  });
  const templateName = payload?.templateName || settings.review_template_name || null;
  const isSim = Boolean(payload?.isSimulation || process.env.NODE_ENV === "test");

  const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
  const recentInbound = db.prepare(`
    SELECT id, received_at FROM customer_replies
    WHERE tenant_id = ?
      AND (from_phone = ? OR RIGHT(from_phone, 10) = ?)
      AND message_type != 'outbound'
      AND received_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR)
    ORDER BY received_at DESC LIMIT 1
  `).get(tenantId, cleanPhone, last10);
  const windowOpen = Boolean(recentInbound);

  let dispatchedStatus = isSim ? "SIMULATED" : "SENT";
  let metaMessageId = null;

  if (!isSim) {
    if (!windowOpen && !templateName) {
      db.prepare(`
        INSERT INTO review_booster_logs (tenant_id, transaction_id, reference_code, customer_phone, review_url, status, skip_reason)
        VALUES (?, ?, ?, ?, ?, 'SKIPPED_OUTSIDE_WINDOW', 'OUTSIDE_24H_WINDOW_NO_TEMPLATE')
        ON DUPLICATE KEY UPDATE status = 'SKIPPED_OUTSIDE_WINDOW', skip_reason = 'OUTSIDE_24H_WINDOW_NO_TEMPLATE'
      `).run(tenantId, payload?.transactionId || null, referenceCode, cleanPhone, reviewUrl);
      return { skipped: true, reason: "OUTSIDE_24H_WINDOW_NO_TEMPLATE" };
    }

    if (windowOpen && !templateName) {
      const sendRes = await metaWhatsAppService.sendTextMessage({
        to: cleanPhone,
        body: messageBody,
        customCredentials: { tenantId, phoneNumberId: payload?.phoneNumberId || null }
      });
      metaMessageId = sendRes?.messages?.[0]?.id || sendRes?.messageId || null;
    } else {
      const sendRes = await metaWhatsAppService.sendTemplateMessage({
        to: cleanPhone,
        templateName,
        languageCode: payload?.templateLanguage || "en",
        components: payload?.components || [
          {
            type: "body",
            parameters: [
              { type: "text", text: payload?.customerName || "Guest" },
              { type: "text", text: reviewUrl }
            ]
          }
        ],
        customCredentials: { tenantId, phoneNumberId: payload?.phoneNumberId || null }
      });
      metaMessageId = sendRes?.messages?.[0]?.id || sendRes?.messageId || null;
    }
  } else {
    metaMessageId = `sim_rb_${crypto.randomUUID()}`;
  }

  // Record in whatsapp_messages so Customer Activity Timeline renders it automatically
  try {
    db.prepare(`
      INSERT INTO whatsapp_messages (
        id, tenant_id, recipient_phone, direction, message_type,
        template_name, template_category, message_body, status, meta_message_id
      ) VALUES (?, ?, ?, 'OUTBOUND', ?, ?, 'UTILITY', ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      tenantId,
      cleanPhone,
      templateName ? "template" : "text",
      templateName || "google_review_booster",
      messageBody,
      dispatchedStatus,
      metaMessageId
    );
  } catch (_) {}

  db.prepare(`
    INSERT INTO review_booster_logs (
      tenant_id, transaction_id, reference_code, customer_phone,
      review_url, job_id, status, message_id, sent_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'SENT', ?, UTC_TIMESTAMP())
    ON DUPLICATE KEY UPDATE
      status = 'SENT',
      skip_reason = NULL,
      message_id = VALUES(message_id),
      sent_at = UTC_TIMESTAMP()
  `).run(tenantId, payload?.transactionId || null, referenceCode, cleanPhone, reviewUrl, job?.id || null, metaMessageId);

  try {
    db.prepare(`
      INSERT INTO audit_logs (
        tenant_id, user_id, action, entity_type, entity_id, details, metadata_json
      ) VALUES (?, 'worker', 'REVIEW_BOOSTER_SENT', 'review_booster', ?, ?, ?)
    `).run(
      tenantId,
      referenceCode,
      `Google Review Booster ${isSim ? "simulated" : "sent"} to ${cleanPhone}`,
      JSON.stringify({ referenceCode, reviewUrl, isSimulation: isSim, metaMessageId })
    );
  } catch (_) {}

  return {
    success: true,
    sent: true,
    simulated: isSim,
    referenceCode,
    customerPhone: cleanPhone,
    reviewUrl,
    messageBody
  };
}

/**
 * Registers idempotent event listeners for completed Hospitality stays and delivered E-Commerce orders.
 */
function registerReviewBoosterListeners() {
  if (globalThis.__survyaReviewBoosterListenersRegistered) return;
  globalThis.__survyaReviewBoosterListenersRegistered = true;

  const handleTriggerEvent = (envelope) => {
    try {
      const p = envelope?.payload || {};
      const tenantId = Number(envelope?.tenantId || p?.tenantId || 1);
      scheduleReviewBoosterJob({
        tenantId,
        transactionId: p.transactionId || null,
        referenceCode: p.referenceCode || null,
        customerPhone: p.customerPhone || null,
        customerName: p.customerName || null,
        isSimulation: Boolean(p.isSimulation || process.env.NODE_ENV === "test")
      });
    } catch (err) {
      console.warn("[ReviewBooster] Event trigger schedule note:", err.message);
    }
  };

  internalEventBus.on("booking.checked_out", handleTriggerEvent);
  internalEventBus.on("order.delivered", handleTriggerEvent);
}

export {
  buildReviewBoosterMessage,
  scheduleReviewBoosterJob,
  processReviewBoosterJob,
  registerReviewBoosterListeners
};

export default {
  buildReviewBoosterMessage,
  scheduleReviewBoosterJob,
  processReviewBoosterJob,
  registerReviewBoosterListeners
};
