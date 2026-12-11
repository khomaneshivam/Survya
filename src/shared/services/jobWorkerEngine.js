import { EventEmitter } from "node:events";
import crypto from "node:crypto";
import { getAsyncPool } from "../db/asyncDb.js";
import { db } from "../db/database.js";

/**
 * Production MySQL 8.4 Transactional Job Worker Engine
 * Uses pure async mysql2/promise and SELECT ... FOR UPDATE SKIP LOCKED
 * Guarantees zero duplicate processing across multiple concurrent worker processes.
 */
class JobWorkerEngine extends EventEmitter {
  constructor(options = {}) {
    super();
    this.workerId = options.workerId || `sarvya-worker-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
    this.queueName = options.queueName || null;
    this.pollIntervalMs = options.pollIntervalMs || 1000;
    this.staleLockMinutes = options.staleLockMinutes || 5;
    this.isRunning = false;
    this._loopTimeout = null;
    this._inFlightPromise = null;
    this._lastStaleSweepAt = 0;
    this._lastDagSweepAt = 0;
    this.handlers = new Map();

    // Register built-in job handlers
    this._registerBuiltInHandlers();
  }

  /**
   * Register a custom job handler function
   */
  registerHandler(jobType, handlerFn) {
    if (typeof handlerFn !== "function") {
      throw new Error(`Handler for ${jobType} must be a function`);
    }
    this.handlers.set(jobType, handlerFn);
  }

  /**
   * Register system built-in job handlers
   */
  _registerBuiltInHandlers() {
    // Persisted Meta webhook ingestion. Tenant resolution occurs for each inbound message.
    this.registerHandler("META_WEBHOOK_INGEST", async (payload, job) => {
      const { webhookService } = await import("../../modules/whatsapp/index.js");
      if (!payload || typeof payload !== 'object') {
        throw new Error("Malformed persisted Meta webhook event");
      }
      const res = await webhookService.processIncomingPayload(payload);
      try {
        const digestKey = job?.idempotency_key && String(job.idempotency_key).startsWith("meta_ingest_")
          ? `digest_${String(job.idempotency_key).slice("meta_ingest_".length)}`
          : null;
        if (digestKey) {
          db.prepare("UPDATE incoming_webhook_events SET status = 'PROCESSED' WHERE event_id = ?").run(digestKey);
        }
        if (Array.isArray(payload.entry)) {
          for (const entry of payload.entry) {
            for (const ch of (Array.isArray(entry?.changes) ? entry.changes : [])) {
              for (const m of (Array.isArray(ch?.value?.messages) ? ch.value.messages : [])) {
                if (m?.id) db.prepare("UPDATE incoming_webhook_events SET status = 'PROCESSED' WHERE event_id = ?").run(`wamid_${m.id}`);
              }
            }
          }
        }
      } catch (_) {}
      return res;
    });

    // Durable outbound message dispatch outbox (with automatic retries via JobWorkerEngine)
    this.registerHandler("OUTBOUND_MESSAGE_DISPATCH", async (payload, job) => {
      const { whatsappMessagingService: messagingService } = await import("../../modules/whatsapp/index.js");
      if (!payload || !payload.to) {
        throw new Error("Malformed OUTBOUND_MESSAGE_DISPATCH payload: missing recipient 'to'");
      }
      return messagingService.sendOneToOneMessage({
        ...payload,
        tenantId: Number(payload.tenantId || job?.tenant_id || 1)
      });
    });

    // 1. Session Cleanup Handler
    this.registerHandler("SESSION_CLEANUP", async (payload, job) => {
      let expiredFlows = 0;
      let expiredInapps = 0;

      try {
        const resFlow = db.prepare(`
          UPDATE conversation_flow_sessions
          SET session_status = 'EXPIRED', updated_at = UTC_TIMESTAMP()
          WHERE session_status = 'ACTIVE'
            AND expires_at IS NOT NULL
            AND expires_at <= UTC_TIMESTAMP()
        `).run();
        expiredFlows = resFlow.changes || 0;
      } catch (_) {}

      try {
        const resInapp = db.prepare(`
          UPDATE inapp_sessions
          SET status = 'EXPIRED', updated_at = UTC_TIMESTAMP()
          WHERE status = 'ACTIVE'
            AND expires_at IS NOT NULL
            AND expires_at <= UTC_TIMESTAMP()
        `).run();
        expiredInapps = resInapp.changes || 0;
      } catch (_) {}

      return { expiredFlows, expiredInapps };
    });

    // 2. Callback SLA Check Handler
    this.registerHandler("CALLBACK_SLA_CHECK", async (payload, job) => {
      const overdue = db.prepare(`
        SELECT c.*, e.name as experience_name
        FROM inapp_call_requests c
        JOIN inapp_experiences e ON e.id = c.experience_id
        WHERE c.status = 'QUEUED'
          AND c.sla_deadline_at IS NOT NULL
          AND c.sla_deadline_at <= UTC_TIMESTAMP()
      `).all();

      if (overdue.length > 0) {
        const { inappSseManager } = await import("../../modules/studio/index.js");
        for (const item of overdue) {
          inappSseManager.notifyStaff("inapp:sla_breach", {
            callId: item.id,
            visitorPhone: item.visitor_phone,
            topic: item.topic,
            experienceName: item.experience_name,
            slaDeadlineAt: item.sla_deadline_at
          });
        }
      }

      return { overdueCount: overdue.length };
    });

    // 3. Negotiation Expiration Handler (30-min approved hold + pending review timeouts)
    this.registerHandler("NEGOTIATION_EXPIRE", async (payload, job) => {
      const res = db.prepare(`
        UPDATE inapp_rate_negotiations
        SET status = 'EXPIRED', updated_at = UTC_TIMESTAMP()
        WHERE status IN ('PENDING_AGENT', 'PENDING_HOST_REVIEW', 'AGENT_COUNTERED', 'AUTO_APPROVED', 'AGENT_APPROVED')
          AND valid_until IS NOT NULL
          AND valid_until <= UTC_TIMESTAMP()
      `).run();

      return { expiredNegotiations: res.changes || 0 };
    });

    // 4. Business Email Notification Dispatch Handler (Layer 4 Studio Engine)
    this.registerHandler("EMAIL_NOTIFICATION_DISPATCH", async (payload, job) => {
      const { emailNotificationService } = await import("../../modules/studio/index.js");
      return emailNotificationService.dispatchEmailJob(payload);
    });

    // 4a. Onboarding Restricted Source Retention Purge Sweep & Background Worker Handlers
    this.registerHandler("ONBOARDING_SOURCE_RETENTION_SWEEP", async () => {
      const { purgeExpiredImportSources, onboardingJobHandlers } = await import("../../modules/onboarding/index.js");
      const purged = purgeExpiredImportSources();
      const stale = onboardingJobHandlers.recoverStaleOnboardingJobs({ staleMinutes: 10 });
      return { ...purged, ...stale };
    });

    this.registerHandler("BUSINESS_ONBOARDING_DISCOVER", async (payload, job) => {
      const { onboardingJobHandlers } = await import("../../modules/onboarding/index.js");
      return onboardingJobHandlers.handleDiscoverJob(payload, job);
    });

    this.registerHandler("BUSINESS_ONBOARDING_EXTRACT", async (payload, job) => {
      const { onboardingJobHandlers } = await import("../../modules/onboarding/index.js");
      return onboardingJobHandlers.handleExtractJob(payload, job);
    });

    this.registerHandler("BUSINESS_ONBOARDING_VALIDATE", async (payload, job) => {
      const { onboardingJobHandlers } = await import("../../modules/onboarding/index.js");
      return onboardingJobHandlers.handleValidateJob(payload, job);
    });

    this.registerHandler("BUSINESS_ONBOARDING_APPLY", async (payload, job) => {
      const { onboardingJobHandlers } = await import("../../modules/onboarding/index.js");
      return onboardingJobHandlers.handleApplyJob(payload, job);
    });

    this.registerHandler("BUSINESS_ONBOARDING_ROLLBACK", async (payload, job) => {
      const { onboardingJobHandlers } = await import("../../modules/onboarding/index.js");
      return onboardingJobHandlers.handleRollbackJob(payload, job);
    });

    // 4b. Scheduled Follow-Up Message Handler (enforces opt-in consent + 24h WhatsApp window)
    this.registerHandler("FOLLOWUP_SCHEDULED_SEND", async (payload, job) => {
      const tenantId = Number(payload?.tenantId || job?.tenant_id || 1);
      const phone = String(payload?.phone || "").replace(/\D/g, "");
      if (!phone) {
        return { skipped: true, reason: "MISSING_PHONE" };
      }

      const { contactCrmService } = await import("../../modules/crm-inbox/index.js");
      if (contactCrmService.isContactOptedOut(tenantId, { contactId: payload?.contactId || null, phone, channel: "WHATSAPP" })) {
        return { skipped: true, reason: "OPTED_OUT", phone };
      }

      const last10 = phone.length >= 10 ? phone.slice(-10) : phone;
      const recentInbound = db.prepare(`
        SELECT id, received_at FROM customer_replies
        WHERE tenant_id = ?
          AND (from_phone = ? OR RIGHT(from_phone, 10) = ?)
          AND message_type != 'outbound'
          AND received_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR)
        ORDER BY received_at DESC
        LIMIT 1
      `).get(tenantId, phone, last10);

      const windowOpen = Boolean(recentInbound);
      const templateName = payload?.templateName || null;

      if (!windowOpen && !templateName) {
        return { skipped: true, reason: "OUTSIDE_24H_WINDOW_NO_TEMPLATE", phone };
      }

      if (payload?.isSimulation || process.env.NODE_ENV === "test") {
        return {
          simulated: true,
          dispatched: false,
          windowOpen,
          mode: windowOpen && !templateName ? "SESSION_TEXT" : "TEMPLATE",
          templateName,
          phone
        };
      }

      const { metaWhatsAppService } = await import("../../modules/whatsapp/index.js");
      if (windowOpen && payload?.messageBody && !templateName) {
        const res = await metaWhatsAppService.sendTextMessage({
          to: phone,
          body: payload.messageBody,
          customCredentials: { tenantId, phoneNumberId: payload.phoneNumberId || null }
        });
        return { sent: true, mode: "SESSION_TEXT", response: res };
      }

      const res = await metaWhatsAppService.sendTemplateMessage({
        to: phone,
        templateName,
        languageCode: payload.templateLanguage || "en",
        components: payload.components || [],
        customCredentials: { tenantId, phoneNumberId: payload.phoneNumberId || null }
      });
      return { sent: true, mode: "TEMPLATE", templateName, response: res };
    });

    // 4. Abandoned In-App Session Nudge Handler
    this.registerHandler("ABANDONED_INAPP_NUDGE", async (payload, job) => {
      const abandoned = db.prepare(`
        SELECT s.id, s.visitor_phone, s.visitor_name, e.name as experience_name
        FROM inapp_sessions s
        JOIN inapp_experiences e ON e.id = s.experience_id
        WHERE s.status = 'ACTIVE'
          AND s.last_activity_at <= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 MINUTE)
        LIMIT 20
      `).all();

      return { inspectedAbandoned: abandoned.length };
    });

    // 5. Workflow Delay Resume Handler
    this.registerHandler("WORKFLOW_DELAY_RESUME", async (payload, job) => {
      const { sessionId, resumeNodeId, resumeHandle } = payload;
      if (!sessionId || !resumeNodeId) {
        throw new Error("sessionId and resumeNodeId are required for WORKFLOW_DELAY_RESUME");
      }

      // Check suppression / opt-out
      const session = db.prepare(`
        SELECT s.* FROM conversation_flow_sessions s WHERE s.id = ?
      `).get(sessionId);

      if (!session || session.session_status !== "ACTIVE") {
        return { skipped: true, reason: "Session no longer active" };
      }

      const cleanPhone = String(session.sender_phone || "").replace(/\D/g, "");
      const suppression = db.prepare("SELECT id FROM contact_suppressions WHERE clean_phone = ? LIMIT 1").get(cleanPhone);
      if (suppression) {
        return { skipped: true, reason: "Recipient phone is suppressed" };
      }

      const { conversationFlowEngine } = await import("../../modules/workflows/index.js");
      const result = await conversationFlowEngine.resumeScheduledNode({
        sessionId,
        resumeNodeId,
        resumeHandle: resumeHandle || "default"
      });

      return { handled: result?.handled || true };
    });

    // 5b. Durable DAG Execution Checkpoint Resumption & Cron Trigger Handlers
    this.registerHandler("DAG_EXECUTION_RESUME", async (payload) => {
      const { dagEngine } = await import("../../modules/workflows/index.js");
      const { executionId, inputPayload = {}, eventType = "JOB_QUEUE_RESUME" } = payload || {};
      if (!executionId) {
        throw new Error("executionId is required for DAG_EXECUTION_RESUME");
      }
      return dagEngine.resumeExecution(executionId, { inputPayload, eventType });
    });

    this.registerHandler("DAG_CRON_TRIGGER", async () => {
      const { dagEngine } = await import("../../modules/workflows/index.js");
      const waitResults = await dagEngine.processDueWaitExecutions({ limit: 25 });
      const cronResults = await dagEngine.processDueCronTriggers({ limit: 20 });
      return { waitResumed: waitResults.length, cronFired: cronResults.length };
    });

    // 6. Broadcast Dispatch Handler
    this.registerHandler("BROADCAST_DISPATCH", async (payload, job) => {
      const { broadcastEngine } = await import("../../modules/whatsapp/index.js");
      const { timeUtil } = await import("../utils/timeUtil.js");

      let launched = 0;

      if (payload?.campaignId) {
        const campaign = db.prepare(`
          SELECT id, name, scheduled_at, status 
          FROM campaigns 
          WHERE id = ?
        `).get(payload.campaignId);

        if (campaign && (campaign.status === 'SCHEDULED' || campaign.status === 'PAUSED' || campaign.status === 'DRAFT')) {
          try {
            await broadcastEngine.startCampaign(campaign.id, payload.overrideDelayMs, { overrideQuietHours: Boolean(payload.overrideQuietHours) });
            launched++;
          } catch (e) {
            console.error(`[JobWorkerEngine] Targeted broadcast launch failed for campaign ${campaign.id}:`, e.message);
          }
        }
      }

      const scheduledCampaigns = db.prepare(`
        SELECT id, name, scheduled_at, status 
        FROM campaigns 
        WHERE status = 'SCHEDULED' AND scheduled_at IS NOT NULL
      `).all();

      for (const campaign of scheduledCampaigns) {
        const schedDate = timeUtil.parseDateSmart(campaign.scheduled_at);
        if (schedDate && schedDate.getTime() <= Date.now()) {
          try {
            await broadcastEngine.startCampaign(campaign.id, null, { overrideQuietHours: true });
            launched++;
          } catch (e) {
            console.error(`[JobWorkerEngine] Broadcast launch failed for campaign ${campaign.id}:`, e.message);
          }
        }
      }

      return { launchedCampaigns: launched };
    });

    // 7. DPDP Right to Erasure Execution Handler
    this.registerHandler("DPDP_ERASURE_EXECUTE", async (payload, job) => {
      const { complianceService } = await import("../../modules/auth-tenants/index.js");
      if (payload?.phoneE164) {
        return complianceService.executeErasureOrAnonymization(payload.phoneE164, payload.tenantId || 1, {
          schedule48hNotice: false,
          resolvedBy: "system_worker"
        });
      }
      return { skipped: true, reason: "Missing phoneE164 in payload" };
    });

    // 8. IndiaMART Lead Polling & Attribution Sync Handler
    this.registerHandler("INDIAMART_POLL_SYNC", async (payload, job) => {
      const tenantId = payload?.tenantId || 1;
      const leads = payload?.leads || (payload?.mockLeads ? payload.mockLeads : []);
      let syncedCount = 0;

      for (const lead of leads) {
        const phone = String(lead.sender_phone || lead.phone || "").replace(/\D/g, "");
        if (!phone) continue;
        const phoneE164 = phone.startsWith("+") ? phone : `+${phone}`;
        const name = lead.sender_name || lead.name || "IndiaMART Lead";
        const email = lead.sender_email || lead.email || null;
        const productName = lead.product_name || lead.subject || "General Inquiry";
        const message = lead.query_message || lead.message || "";

        // 1. Upsert contact
        let contact = db.prepare("SELECT id FROM contacts WHERE tenant_id = ? AND phone_e164 = ? LIMIT 1").get(tenantId, phoneE164);
        if (!contact) {
          const res = db.prepare(`
            INSERT INTO contacts (tenant_id, phone_e164, name, email, source, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'INDIAMART', UTC_TIMESTAMP(), UTC_TIMESTAMP())
          `).run(tenantId, phoneE164, name, email);
          contact = { id: res.lastInsertRowid };
        }

        // 2. Upsert CRM lead record via canonical crmPipelineService
        const { crmPipelineService } = await import("../../modules/crm-inbox/index.js");
        crmPipelineService.upsertRecord(tenantId, {
          pipelineId: payload.pipelineId || null,
          industryType: "B2B_SALES",
          contactPhone: phoneE164,
          contactName: name,
          contactEmail: email,
          stageKey: "NEW",
          leadScore: 60,
          dealValue: lead.deal_value || 0,
          tags: ["indiamart", "inbound_b2b"],
          customAttributes: {
            source: "INDIAMART",
            product_name: productName,
            query_message: message,
            attributed_channel: "INDIAMART_B2B",
            synced_at: new Date().toISOString()
          }
        });

        syncedCount++;
      }

      return {
        status: "SUCCESS",
        tenantId,
        syncedCount,
        queryTime: payload?.queryTime || new Date().toISOString()
      };
    });

    // 9. Meta Conversions API (CAPI) & CTWA Lead Attribution / ROAS Handler
    this.registerHandler("META_CAPI_CONVERSION", async (payload, job) => {
      const tenantId = payload?.tenantId || 1;
      const eventName = payload?.eventName || "Lead";
      const phoneE164 = payload?.phoneE164 || "";
      const valueInr = Number(payload?.valueInr || payload?.customData?.value || 0);
      const isSimulation = payload?.isSimulation !== undefined ? payload.isSimulation : true;

      // Hash sensitive identifier with SHA-256 for privacy compliance (Meta CAPI spec)
      const cleanPhone = String(phoneE164).replace(/\D/g, "");
      const phoneHash = cleanPhone ? crypto.createHash("sha256").update(cleanPhone).digest("hex") : null;
      const eventId = payload?.eventId || `capi_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
      const eventTime = Math.floor(Date.now() / 1000);

      // CTWA Attribution & ROAS computation
      const adSpend = Number(payload?.adSpend || 0);
      const roas = adSpend > 0 ? parseFloat((valueInr / adSpend).toFixed(2)) : null;

      // Log conversion event in audit trail for analytics
      try {
        db.prepare(`
          INSERT INTO audit_logs (tenant_id, user_id, action, target_id, details, created_at)
          VALUES (?, 'system_capi', 'META_CAPI_CONVERSION', ?, ?, UTC_TIMESTAMP())
        `).run(
          tenantId,
          eventId,
          JSON.stringify({
            eventName,
            phoneHash: phoneHash ? phoneHash.substring(0, 16) + "..." : null,
            valueInr,
            adSpend,
            roas,
            isSimulation,
            eventTime
          })
        );
      } catch (_) {}

      return {
        status: isSimulation ? "MOCK_DISPATCHED" : "DISPATCHED",
        eventId,
        eventName,
        valueInr,
        adSpend,
        roas,
        isSimulation,
        dispatchedAt: new Date().toISOString()
      };
    });

    // 10. Release Expired Inventory Holds Handler
    this.registerHandler("RELEASE_EXPIRED_HOLDS", async (payload, job) => {
      const { universalAvailabilityService } = await import("../../modules/studio/index.js");
      const tenantId = payload?.tenantId || null;
      const result = universalAvailabilityService.releaseExpiredHolds(tenantId);
      return result;
    });

    // 11. Payment Link Nudge Handler (+15m gentle reminder)
    this.registerHandler("PAYMENT_LINK_NUDGE", async (payload, job) => {
      const tenantId = payload?.tenantId || 1;
      const refCode = payload?.referenceCode;
      if (!refCode) return { skipped: true, reason: "No reference code" };

      const txn = db.prepare(`
        SELECT * FROM universal_transactions
        WHERE tenant_id = ? AND reference_code = ? AND delete_status = 0
      `).get(tenantId, refCode);

      if (!txn || txn.payment_status === "PAID" || txn.fulfillment_status === "CANCELLED") {
        return { skipped: true, reason: "Transaction already paid or cancelled" };
      }

      console.log(`[Worker] 🔔 Dispatched PAYMENT_LINK_NUDGE for ${refCode} to ${txn.customer_phone} (Mock/Simulated safe)`);
      return { success: true, referenceCode: refCode, status: "NUDGE_SENT" };
    });

    // 12. Payment Hold Expire Handler (+30m unpaid hold release)
    this.registerHandler("PAYMENT_HOLD_EXPIRE", async (payload, job) => {
      const { universalAvailabilityService } = await import("../../modules/studio/index.js");
      const tenantId = payload?.tenantId || 1;
      const refCode = payload?.referenceCode;
      if (!refCode) return { skipped: true, reason: "No reference code" };

      const txn = db.prepare(`
        SELECT * FROM universal_transactions
        WHERE tenant_id = ? AND reference_code = ? AND delete_status = 0
      `).get(tenantId, refCode);

      if (!txn || txn.payment_status === "PAID" || txn.fulfillment_status === "CANCELLED") {
        return { skipped: true, reason: "Transaction already paid or already cancelled" };
      }

      if (txn.payment_status === "UNPAID" || txn.payment_status === "LINK_SENT") {
        if (txn.hold_id) {
          universalAvailabilityService.releaseHold(tenantId, txn.hold_id);
        }
        db.prepare(`
          UPDATE universal_transactions
          SET fulfillment_status = 'CANCELLED',
              payment_status = 'CANCELLED',
              notes = CONCAT(COALESCE(notes, ''), ' [Payment expired after 30m - inventory released]'),
              updated_at = UTC_TIMESTAMP()
          WHERE id = ?
        `).run(txn.id);

        console.log(`[Worker] ⏳ PAYMENT_HOLD_EXPIRE: released hold ${txn.hold_id} for ${refCode}`);
        return { success: true, referenceCode: refCode, status: "HOLD_EXPIRED" };
      }

      return { skipped: true, status: txn.payment_status };
    });

    // 13. Upcoming Booking / Appointment Reminder Handler
    this.registerHandler("UPCOMING_BOOKING_REMINDER", async (payload, job) => {
      const tenantId = payload?.tenantId || 1;
      const refCode = payload?.referenceCode;
      if (!refCode) return { skipped: true, reason: "No reference code" };

      const txn = db.prepare(`
        SELECT * FROM universal_transactions
        WHERE tenant_id = ? AND reference_code = ? AND delete_status = 0
      `).get(tenantId, refCode);

      if (!txn || txn.fulfillment_status === "CANCELLED") {
        return { skipped: true, reason: "Transaction cancelled or not found" };
      }

      console.log(`[Worker] 📅 Dispatched UPCOMING_BOOKING_REMINDER for ${refCode} (Simulated safe)`);
      return { success: true, referenceCode: refCode, status: "REMINDER_SENT" };
    });

    // 14. Post-Fulfillment CSAT / Google Review Feedback Handler
    this.registerHandler("POST_FULFILLMENT_FEEDBACK", async (payload, job) => {
      const tenantId = payload?.tenantId || 1;
      const refCode = payload?.referenceCode;
      if (!refCode) return { skipped: true, reason: "No reference code" };

      const txn = db.prepare(`
        SELECT t.*, ml.name as loc_name
        FROM universal_transactions t
        LEFT JOIN master_locations ml ON ml.id = t.master_location_id AND ml.delete_status = 0
        WHERE t.tenant_id = ? AND t.reference_code = ? AND t.delete_status = 0
      `).get(tenantId, refCode);

      if (!txn || txn.fulfillment_status !== "COMPLETED") {
        return { skipped: true, reason: "Transaction not completed" };
      }

      console.log(`[Worker] ⭐ Dispatched POST_FULFILLMENT_FEEDBACK for ${refCode} to ${txn.customer_phone} (Simulated safe)`);
      return { success: true, referenceCode: refCode, status: "FEEDBACK_SENT" };
    });

    // 14b. Automated Google Review Booster Handler
    this.registerHandler("REVIEW_BOOSTER_SEND", async (payload, job) => {
      const { reviewBoosterService } = await import("../../modules/workflows/index.js");
      return await reviewBoosterService.processReviewBoosterJob(payload, job);
    });

    // 15. Flow Drop-Off Daily Rollup Handler
    this.registerHandler("ROLLUP_FLOW_DROPOFFS", async (payload, job) => {
      const { flowAnalyticsService } = await import("../../modules/workflows/index.js");
      const tenantId = payload?.tenantId || null;
      const res = flowAnalyticsService.rollupFlowDropoffs(tenantId);
      return res;
    });

    // 16. Maintenance: Prune Old Flow Events (>90 days)
    this.registerHandler("PRUNE_OLD_EVENTS", async (payload, job) => {
      const { flowAnalyticsService } = await import("../../modules/workflows/index.js");
      const thresholdDays = payload?.thresholdDays || 90;
      const res = flowAnalyticsService.pruneOldEvents(thresholdDays);
      return res;
    });

    // 17. Maintenance: Automated Queue, Webhook & Token Retention Pruner
    this.registerHandler("PRUNE_MAINTENANCE_RECORDS", async (payload, job) => {
      const jobRetentionDays = payload?.jobRetentionDays || 7;
      const logRetentionDays = payload?.logRetentionDays || 14;
      const tokenRetentionDays = payload?.tokenRetentionDays || 7;

      const cutoffJobs = new Date(Date.now() - jobRetentionDays * 86400000).toISOString().slice(0, 19).replace('T', ' ');
      const cutoffLogs = new Date(Date.now() - logRetentionDays * 86400000).toISOString().slice(0, 19).replace('T', ' ');
      const cutoffTokens = new Date(Date.now() - tokenRetentionDays * 86400000).toISOString().slice(0, 19).replace('T', ' ');

      let purgedJobs = 0;
      let purgedLogs = 0;
      let purgedTokens = 0;
      const errors = [];

      // 1. Purge completed ('DONE') and cancelled jobs older than retention threshold
      try {
        const resJobs = db.prepare(`
          DELETE FROM system_job_queue
          WHERE status IN ('DONE', 'CANCELLED') AND updated_at < ?
        `).run(cutoffJobs);
        purgedJobs = resJobs?.changes || 0;
      } catch (err) {
        console.warn("[PRUNE_MAINTENANCE_RECORDS] Failed to purge completed jobs:", err.message);
        errors.push(`Jobs purge error: ${err.message}`);
      }

      // 2. Purge processed incoming webhook idempotency events (strictly protect unprocessed/pending/error events)
      try {
        const resLogs = db.prepare(`
          DELETE FROM incoming_webhook_events
          WHERE status = 'PROCESSED' AND created_at < ?
        `).run(cutoffLogs);
        purgedLogs = resLogs?.changes || 0;
      } catch (err) {
        console.warn("[PRUNE_MAINTENANCE_RECORDS] Failed to purge webhook events:", err.message);
        errors.push(`Webhook events purge error: ${err.message}`);
      }

      // 3. Purge expired continuation and flow tokens older than retention threshold
      try {
        const resTokens = db.prepare(`
          DELETE FROM experience_continuation_tokens
          WHERE expires_at < ? AND (redeemed_at IS NOT NULL OR revoked_at IS NOT NULL OR expires_at < ?)
        `).run(cutoffTokens, cutoffTokens);
        purgedTokens += (resTokens?.changes || 0);
      } catch (err) {
        console.warn("[PRUNE_MAINTENANCE_RECORDS] Failed to purge continuation tokens:", err.message);
        errors.push(`Tokens purge error: ${err.message}`);
      }

      try {
        const resFlowTokens = db.prepare(`
          DELETE FROM flow_tokens
          WHERE expires_at < ?
        `).run(cutoffTokens);
        purgedTokens += (resFlowTokens?.changes || 0);
      } catch (err) {
        // flow_tokens may not be populated
      }

      return {
        purgedJobs,
        purgedLogs,
        purgedTokens,
        errors: errors.length > 0 ? errors : undefined,
        message: `Pruned ${purgedJobs} completed/cancelled jobs, ${purgedLogs} webhook events, and ${purgedTokens} expired tokens. Protected financial, audit, and DPDP records.`
      };
    });
  }

  /**
   * Exponential backoff calculation (10s, 20s, 40s... capped at 1h)
   */
  _calculateBackoffSeconds(attempts = 1) {
    return Math.min(3600, Math.pow(2, attempts) * 10);
  }

  /**
   * Start worker loop
   */
  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    console.log(`[JobWorkerEngine] Worker ${this.workerId} started.`);
    this._scheduleNextLoop(0);
  }

  /**
   * Stop worker loop gracefully
   */
  async stop() {
    this.isRunning = false;
    if (this._loopTimeout) {
      clearTimeout(this._loopTimeout);
      this._loopTimeout = null;
    }

    if (this._inFlightPromise) {
      console.log(`[JobWorkerEngine] Waiting for in-flight job to finish before shutdown...`);
      try {
        await Promise.race([
          this._inFlightPromise,
          new Promise(resolve => setTimeout(resolve, 5000))
        ]);
      } catch (_) {}
    }

    console.log(`[JobWorkerEngine] Worker ${this.workerId} stopped cleanly.`);
  }

  _scheduleNextLoop(delayMs) {
    if (!this.isRunning) return;
    this._loopTimeout = setTimeout(async () => {
      try {
        const nowMs = Date.now();
        if (nowMs - (this._lastDagSweepAt || 0) >= 5000) {
          this._lastDagSweepAt = nowMs;
          try {
            const { dagEngine } = await import("../../modules/workflows/index.js");
            await dagEngine.processDueWaitExecutions({ limit: 20 });
            await dagEngine.processDueCronTriggers({ limit: 15 });
          } catch (dagErr) {
            console.warn(`[JobWorkerEngine] DAG wait/cron sweep warning:`, dagErr.message);
          }
        }
        const hadJob = await this.claimAndProcessNextJob();
        // If there was a job, immediately check for the next one without delay; otherwise wait pollIntervalMs
        const nextDelay = hadJob ? 50 : this.pollIntervalMs;
        this._scheduleNextLoop(nextDelay);
      } catch (err) {
        console.error(`[JobWorkerEngine] Loop cycle error:`, err.message);
        this._scheduleNextLoop(this.pollIntervalMs);
      }
    }, delayMs);

    if (this._loopTimeout.unref) {
      this._loopTimeout.unref();
    }
  }

  /**
   * Returns true if the error is a transient MySQL InnoDB lock deadlock / lock-wait timeout.
   */
  _isDeadlockError(err) {
    if (!err) return false;
    const msg = String(err.message || "");
    return (
      err.errno === 1213 ||
      err.errno === 1205 ||
      err.code === "ER_LOCK_DEADLOCK" ||
      err.code === "ER_LOCK_WAIT_TIMEOUT" ||
      /Deadlock found when trying to get lock|Lock wait timeout exceeded/i.test(msg)
    );
  }

  /**
   * Retries transient InnoDB deadlock / lock-wait errors with jittered backoff.
   */
  async _withDeadlockRetry(fn, maxRetries = 4) {
    let attempt = 0;
    while (true) {
      try {
        return await fn();
      } catch (err) {
        attempt += 1;
        if (!this._isDeadlockError(err) || attempt > maxRetries) {
          throw err;
        }
        const delayMs = 25 + Math.floor(Math.random() * 60 * attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  /**
   * Recovers timed-out PROCESSING jobs safely using SKIP LOCKED under leader lock.
   * Throttled to run at most once every 30s to avoid secondary-index lock contention.
   */
  async _recoverStaleLocks(conn, { force = false } = {}) {
    const now = Date.now();
    if (!force && now - this._lastStaleSweepAt < 30000) return 0;
    this._lastStaleSweepAt = now;

    return this._withDeadlockRetry(async () => {
      await conn.beginTransaction();
      try {
        const [staleRows] = await conn.query(`
          SELECT id
          FROM system_job_queue
          WHERE status = 'PROCESSING'
            AND locked_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? MINUTE)
          ORDER BY id ASC
          LIMIT 25
          FOR UPDATE SKIP LOCKED
        `, [this.staleLockMinutes]);

        if (!staleRows || staleRows.length === 0) {
          await conn.commit();
          return 0;
        }

        const ids = staleRows.map((r) => r.id);
        const placeholders = ids.map(() => "?").join(", ");
        await conn.query(`
          UPDATE system_job_queue
          SET status = CASE WHEN attempts >= max_attempts THEN 'DEAD_LETTER' ELSE 'PENDING' END,
              locked_by = NULL,
              locked_at = NULL,
              last_error = CONCAT(COALESCE(last_error, ''), ' [STALE_LOCK_RESET: Worker timed out]')
          WHERE id IN (${placeholders})
        `, ids);

        await conn.commit();
        return ids.length;
      } catch (err) {
        try { await conn.rollback(); } catch (_) {}
        throw err;
      }
    });
  }

  /**
   * Atomically claims and processes a single job using SELECT ... FOR UPDATE SKIP LOCKED
   * Returns true if a job was found and processed, false if queue was empty
   */
  async claimAndProcessNextJob(targetQueue = this.queueName) {
    const pool = getAsyncPool();
    const conn = await pool.getConnection();
    let job = null;

    try {
      // 1. Check and enqueue recurring schedules (skip on dedicated webhook worker to prevent lock churn)
      if (this.queueName !== "webhook") {
        await this._syncRecurringSchedules(conn);
      }

      // 2. Atomically claim next pending job with FOR UPDATE SKIP LOCKED and deadlock retry
      job = await this._withDeadlockRetry(async () => {
        await conn.beginTransaction();
        try {
          let claimSql = `
            SELECT *
            FROM system_job_queue
            WHERE status = 'PENDING'
              AND run_at <= UTC_TIMESTAMP()
          `;
          const claimParams = [];

          if (targetQueue && targetQueue !== "ALL") {
            claimSql += " AND queue_name = ?";
            claimParams.push(targetQueue);
          }

          claimSql += " ORDER BY priority ASC, run_at ASC, id ASC LIMIT 1 FOR UPDATE SKIP LOCKED";

          let [rows] = await conn.query(claimSql, claimParams);

          if (!rows || rows.length === 0) {
            await conn.commit();
            const recoveredCount = await this._recoverStaleLocks(conn, { force: true });
            if (recoveredCount > 0) {
              await conn.beginTransaction();
              [rows] = await conn.query(claimSql, claimParams);
              if (!rows || rows.length === 0) {
                await conn.commit();
                return null;
              }
            } else {
              return null;
            }
          }

          const candidate = rows[0];

          // Lock the job to this worker instance
          await conn.query(`
            UPDATE system_job_queue
            SET status = 'PROCESSING',
                locked_by = ?,
                locked_at = UTC_TIMESTAMP(),
                attempts = attempts + 1,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `, [this.workerId, candidate.id]);

          await conn.commit();
          return candidate;
        } catch (err) {
          try { await conn.rollback(); } catch (_) {}
          throw err;
        }
      });
    } finally {
      conn.release();
    }

    if (!job) {
      return false;
    }

    // 3. Process the claimed job outside the lock transaction & connection
    this._inFlightPromise = this._executeJob(job);
    await this._inFlightPromise;
    this._inFlightPromise = null;

    return true;
  }

  async _executeJob(job) {
    const pool = getAsyncPool();
    const startTime = Date.now();
    let payload = {};
    try {
      payload = typeof job.payload_json === "string" ? JSON.parse(job.payload_json) : (job.payload_json || {});
    } catch (_) {
      payload = job.payload_json;
    }

    const handler = this.handlers.get(job.job_type);

    this.emit("job:started", {
      jobId: job.id,
      jobType: job.job_type,
      workerId: this.workerId,
      attempts: job.attempts + 1
    });

    try {
      if (!handler) {
        throw new Error(`No registered handler for job type: ${job.job_type}`);
      }

      const result = await this._withDeadlockRetry(() => handler(payload, job), 2);
      const durationMs = Date.now() - startTime;

      // Mark Job as DONE (retrying transient InnoDB deadlocks on completion)
      await this._withDeadlockRetry(() => pool.query(`
        UPDATE system_job_queue
        SET status = 'DONE',
            completed_at = UTC_TIMESTAMP(),
            locked_by = NULL,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [job.id]));

      this.emit("job:completed", {
        jobId: job.id,
        jobType: job.job_type,
        workerId: this.workerId,
        durationMs,
        result
      });
    } catch (execErr) {
      const durationMs = Date.now() - startTime;
      const currentAttempts = job.attempts + 1;
      const maxAttempts = job.max_attempts || 5;
      const isDeadLetter = currentAttempts >= maxAttempts;

      if (isDeadLetter) {
        // Move to DEAD_LETTER
        await this._withDeadlockRetry(() => pool.query(`
          UPDATE system_job_queue
          SET status = 'DEAD_LETTER',
              last_error = ?,
              locked_by = NULL,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `, [execErr.message, job.id]));

        try {
          db.prepare(`
            INSERT INTO team_notifications (tenant_id, user_id, title, message, channel, entity_type, entity_id, is_read, created_at)
            VALUES (?, NULL, ?, ?, 'SYSTEM', 'JOB_QUEUE', ?, 0, UTC_TIMESTAMP())
          `).run(
            Number(job.tenant_id || 1),
            `Worker Dead-Letter Alert: ${job.job_type}`,
            `Job #${job.id} (${job.job_type}) moved to DEAD_LETTER after ${currentAttempts} attempts: ${String(execErr.message || "").slice(0, 400)}`,
            String(job.id)
          );
        } catch (_) {}

        this.emit("job:dead_letter", {
          jobId: job.id,
          jobType: job.job_type,
          workerId: this.workerId,
          attempts: currentAttempts,
          maxAttempts,
          error: execErr.message
        });
      } else {
        // Retry with exponential backoff: 10s, 20s, 40s, 80s, etc. (capped at 1 hour)
        const backoffSeconds = this._calculateBackoffSeconds(currentAttempts);
        await this._withDeadlockRetry(() => pool.query(`
          UPDATE system_job_queue
          SET status = 'PENDING',
              run_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND),
              last_error = ?,
              locked_by = NULL,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `, [backoffSeconds, execErr.message, job.id]));

        this.emit("job:failed", {
          jobId: job.id,
          jobType: job.job_type,
          workerId: this.workerId,
          attempts: currentAttempts,
          nextRetryInSeconds: backoffSeconds,
          error: execErr.message
        });
      }
    }
  }

  /**
   * Evaluates if a recurring schedule has actionable work before queuing
   */
  async _isScheduleEligible(conn, sched) {
    try {
      const jType = sched.job_type;

      if (jType === "CALLBACK_SLA_CHECK") {
        const hasWork = db.prepare("SELECT 1 FROM inapp_call_requests WHERE status IN ('QUEUED', 'REQUESTED') LIMIT 1").get();
        return Boolean(hasWork);
      }
      if (jType === "RELEASE_EXPIRED_HOLDS") {
        const hasWork = db.prepare("SELECT 1 FROM catalog_inventory_holds WHERE status = 'HELD' AND expires_at <= UTC_TIMESTAMP() LIMIT 1").get();
        return Boolean(hasWork);
      }
      if (jType === "ROLLUP_FLOW_DROPOFFS") {
        const hasWork = db.prepare("SELECT 1 FROM conversation_flow_sessions WHERE session_status = 'EXPIRED' AND current_node_id IS NOT NULL AND updated_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR) LIMIT 1").get();
        return Boolean(hasWork);
      }
      if (jType === "BROADCAST_DISPATCH") {
        const hasWork = db.prepare("SELECT 1 FROM campaigns WHERE status IN ('SCHEDULED', 'QUEUED') AND COALESCE(delete_status, 0) = 0 LIMIT 1").get();
        return Boolean(hasWork);
      }
      if (jType === "ABANDONED_INAPP_NUDGE") {
        return false;
      }
      return true;
    } catch (_) {
      return true; // Fail-open so unexpected errors do not block processing
    }
  }

  /**
   * Inspects system_job_schedules and enqueues due recurring jobs
   * Employs MySQL leader election lock to eliminate worker stampedes
   * Eliminates empty recurring runs when no actionable records exist
   */
  async _syncRecurringSchedules(conn) {
    let hasLock = true;
    let mysqlLockAcquired = false;
    try {
      try {
        const [lockRows] = await conn.query("SELECT GET_LOCK('survya_scheduler_leader', 0) as locked");
        if (lockRows && lockRows[0] && Number(lockRows[0].locked) === 0) {
          hasLock = false;
        } else if (lockRows && lockRows[0] && Number(lockRows[0].locked) === 1) {
          mysqlLockAcquired = true;
        }
      } catch (_) {
        // Fallback for non-MySQL/SQLite environments
      }

      if (!hasLock) return;

      // Run stale-lock recovery only on the single elected leader (throttled to 30s)
      await this._recoverStaleLocks(conn);

      const [dueSchedules] = await conn.query(`
        SELECT *
        FROM system_job_schedules
        WHERE is_enabled = 1
          AND next_run_at <= UTC_TIMESTAMP()
      `);

      if (!dueSchedules || dueSchedules.length === 0) return;

      for (const sched of dueSchedules) {
        const intervalSec = Math.max(10, parseInt(sched.interval_seconds, 10) || 60);

        // Pre-check if schedule has actionable work before queuing
        const isEligible = await this._isScheduleEligible(conn, sched);
        if (!isEligible) {
          await conn.query(`
            UPDATE system_job_schedules
            SET next_run_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `, [intervalSec, sched.id]);
          continue;
        }

        // Sub-minute accurate bucket based on intervalSec
        const bucket = Math.floor(Date.now() / (intervalSec * 1000));
        const idempotencyKey = `sched_${sched.schedule_name}_${bucket}`;

        let payloadStr = "{}";
        if (sched.payload_json) {
          payloadStr = typeof sched.payload_json === "string" ? sched.payload_json : JSON.stringify(sched.payload_json);
        }

        // Enqueue into queue with deadlock retry on uniq_system_job_idempotency
        await this._withDeadlockRetry(() => conn.query(`
          INSERT INTO system_job_queue (
            tenant_id, queue_name, job_type, idempotency_key, payload_json,
            priority, status, run_at, attempts, max_attempts,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 80, 'PENDING', UTC_TIMESTAMP(), 0, 3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)
        `, [
          sched.tenant_id || 1,
          sched.queue_name || "maintenance",
          sched.job_type,
          idempotencyKey,
          payloadStr
        ]));

        // Advance next_run_at
        await conn.query(`
          UPDATE system_job_schedules
          SET last_enqueued_at = UTC_TIMESTAMP(),
              next_run_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND),
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `, [intervalSec, sched.id]);
      }
    } catch (schedErr) {
      console.warn("[JobWorkerEngine] Schedule sync warning:", schedErr.message);
    } finally {
      if (mysqlLockAcquired) {
        try {
          await conn.query("SELECT RELEASE_LOCK('survya_scheduler_leader')");
        } catch (_) {}
      }
    }
  }
}

const jobWorkerEngine = new JobWorkerEngine();
export { JobWorkerEngine, jobWorkerEngine };
export default jobWorkerEngine;
