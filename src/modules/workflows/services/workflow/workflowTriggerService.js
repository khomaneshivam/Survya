import crypto from "node:crypto";
import { db as liveDb } from "../../../../shared/index.js";
import { invalidateTriggers, getCompiledTriggerIndex } from "./runtimeCache.js";
import { computeNextRunAt, normalizeCronExpr } from "../../engine/cronParser.js";
import dagEngine, { toMysqlUtcDatetime } from "../../engine/dagEngine.js";
import conversationFlowEngine from "../conversationFlowEngine.js";

const db = new Proxy({}, {
  get(target, prop) {
    // liveDb imported directly as db alias from shared
    const val = liveDb[prop];
    return typeof val === "function" ? val.bind(liveDb) : val;
  }
});

/**
 * Workflow Trigger Service
 * Manages trigger indexing on flow publish, inbound trigger matching, and external webhook execution.
 */
class WorkflowTriggerService {
  /**
   * Syncs and indexes triggers for a published flow.
   * Scans nodes for TRIGGER_WHATSAPP, TRIGGER_EVENT, and START nodes.
   */
  syncFlowTriggers(tenantId = 1, flowId, nodes = [], phoneNumberId = undefined) {
    if (!flowId || !Array.isArray(nodes)) return;
    invalidateTriggers(tenantId);

    let targetPhoneId = phoneNumberId;
    let flowRow = null;
    try {
      flowRow = db.prepare("SELECT phone_number_id, trigger_keywords_json FROM conversation_flows WHERE id = ?").get(flowId);
      if (targetPhoneId === undefined) {
        targetPhoneId = flowRow?.phone_number_id || null;
      }
    } catch (e) {
      if (targetPhoneId === undefined) targetPhoneId = null;
    }
    targetPhoneId = (!targetPhoneId || targetPhoneId === "ALL" || targetPhoneId === "null") ? null : String(targetPhoneId).trim();

    // Remove existing triggers for this flow
    db.prepare(`
      DELETE FROM workflow_triggers
      WHERE tenant_id = ? AND flow_id = ?
    `).run(Number(tenantId) || 1, String(flowId));

    const insertStmt = db.prepare(`
      INSERT INTO workflow_triggers (
        tenant_id, phone_number_id, flow_id, trigger_key, trigger_type, match_config_json,
        secret_token, cron_expression, timezone, next_run_at, priority, active_status, delete_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, NOW(), NOW())
    `);

    // computeNextRunAt, normalizeCronExpr, toMysqlUtcDatetime imported at module top

    let tenantTz = "Asia/Kolkata";
    try {
      const tRow = db.prepare("SELECT timezone FROM tenants WHERE id = ? LIMIT 1").get(Number(tenantId) || 1);
      if (tRow?.timezone) tenantTz = tRow.timezone;
    } catch (_) {}

    for (const node of nodes) {
      const type = node.type;
      const data = { ...(node.config || {}), ...(node.data || {}) };

      if (type === "TRIGGER_WHATSAPP" || type === "START") {
        const rawTriggerType = String(data.triggerType || "KEYWORD").toUpperCase();
        let triggerType = "KEYWORD";
        let isCatchAll = false;
        let isCtwa = false;

        if (["INBOUND_ANY", "FIRST_MESSAGE", "CATCH_ALL"].includes(rawTriggerType)) {
          triggerType = "CATCH_ALL";
          isCatchAll = true;
        } else if (rawTriggerType === "CTWA_AD" || rawTriggerType === "AD_REFERRAL") {
          triggerType = "CTWA_AD";
          isCtwa = true;
        } else {
          triggerType = "KEYWORD";
        }

        let rawKeywords = data.keywords || data.triggerKeywords || (data.keyword ? [data.keyword] : []);
        const rawFlowKw = flowRow?.trigger_keywords_json ?? flowRow?.trigger_keywords;
        if ((!rawKeywords || (Array.isArray(rawKeywords) && rawKeywords.length === 0)) && rawFlowKw) {
          try {
            rawKeywords = JSON.parse(rawFlowKw);
          } catch (_) {
            rawKeywords = String(rawFlowKw).split(",").map(k => k.trim()).filter(Boolean);
          }
        }
        const keywords = Array.isArray(rawKeywords)
          ? rawKeywords.map(k => String(k).trim()).filter(Boolean)
          : String(rawKeywords || "").split(",").map(k => k.trim()).filter(Boolean);

        const matchType = data.matchType || "CONTAINS"; // EXACT, CONTAINS, REGEX
        const triggerKey = data.triggerKey || `trg_${flowId}_${node.id}`.replace(/[^a-zA-Z0-9_]/g, "_");

        const priorityVal = data.priority || (isCatchAll ? 999 : 100);

        const configJson = JSON.stringify({
          nodeId: node.id,
          nodeType: type,
          keywords,
          matchType,
          ignoreCase: data.ignoreCase !== false,
          isCatchAll,
          isCtwa,
          priority: priorityVal
        });

        insertStmt.run(
          Number(tenantId) || 1,
          targetPhoneId,
          String(flowId),
          triggerKey,
          triggerType,
          configJson,
          null,
          null,
          null,
          null,
          priorityVal
        );
      } else if (type === "TRIGGER_WEBHOOK") {
        const triggerKey = String(data.hookKey || data.triggerKey || `hook_${flowId}_${node.id}`).replace(/[^a-zA-Z0-9_-]/g, "_");
        const authMode = String(data.authMode || (data.webhookSecret || data.secretToken ? "BEARER_SECRET" : "NONE")).toUpperCase();
        const secret = data.webhookSecret || data.secretToken || null;

        const configJson = JSON.stringify({
          nodeId: node.id,
          nodeType: "TRIGGER_WEBHOOK",
          hookKey: triggerKey,
          authMode,
          payloadMapping: data.payloadMapping || {}
        });

        insertStmt.run(
          Number(tenantId) || 1,
          targetPhoneId,
          String(flowId),
          triggerKey,
          "WEBHOOK",
          configJson,
          secret,
          null,
          null,
          null,
          data.priority || 40
        );
      } else if (type === "TRIGGER_CRON") {
        const triggerKey = String(data.triggerKey || `cron_${flowId}_${node.id}`).replace(/[^a-zA-Z0-9_-]/g, "_");
        const cronExpr = normalizeCronExpr(data.cronExpression || "0 9 * * *");
        const tz = String(data.timezone || tenantTz || "Asia/Kolkata");
        const nextRunAt = toMysqlUtcDatetime(computeNextRunAt(cronExpr, { timeZone: tz }));

        const configJson = JSON.stringify({
          nodeId: node.id,
          nodeType: "TRIGGER_CRON",
          cronExpression: cronExpr,
          timezone: tz
        });

        insertStmt.run(
          Number(tenantId) || 1,
          targetPhoneId,
          String(flowId),
          triggerKey,
          "CRON",
          configJson,
          null,
          cronExpr,
          tz,
          nextRunAt,
          data.priority || 50
        );
      } else if (type === "TRIGGER_EVENT") {
        const rawEventType = String(data.eventType || "INTERNAL_EVENT").toUpperCase();
        const triggerType = rawEventType === "WEBHOOK" ? "WEBHOOK" : "INTERNAL_EVENT";
        const triggerKey = data.triggerKey || `evt_${flowId}_${node.id}`.replace(/[^a-zA-Z0-9_-]/g, "_");
        const secret = data.secretToken || data.webhookSecret || (triggerType === "WEBHOOK" ? crypto.randomBytes(16).toString("hex") : null);

        const configJson = JSON.stringify({
          nodeId: node.id,
          nodeType: type,
          eventType: rawEventType,
          eventName: data.customEventName || data.eventName || "booking.confirmed",
          payloadMapping: data.payloadMapping || {},
          fieldMappings: data.fieldMappings || {}
        });

        insertStmt.run(
          Number(tenantId) || 1,
          targetPhoneId,
          String(flowId),
          triggerKey,
          triggerType,
          configJson,
          secret,
          null,
          null,
          null,
          data.priority || 50
        );
      } else if (type === "FORM_SUBMITTED") {
        const triggerKey = data.triggerKey || `form_${flowId}_${node.id}`.replace(/[^a-zA-Z0-9_-]/g, "_");
        const configJson = JSON.stringify({
          nodeId: node.id,
          nodeType: "FORM_SUBMITTED",
          formId: data.formId !== undefined && data.formId !== null && String(data.formId).trim() !== ""
            ? String(data.formId).trim()
            : "*"
        });

        insertStmt.run(
          Number(tenantId) || 1,
          targetPhoneId,
          String(flowId),
          triggerKey,
          "FORM_SUBMITTED",
          configJson,
          null,
          null,
          null,
          null,
          data.priority || 30
        );
      }
    }
  }

  /**
   * Deactivates all triggers for an unpublished/paused/archived flow.
   */
  deactivateFlowTriggers(tenantId = 1, flowId) {
    if (!flowId) return;
    invalidateTriggers(tenantId);
    db.prepare(`
      UPDATE workflow_triggers
      SET active_status = 0, updated_at = NOW()
      WHERE tenant_id = ? AND flow_id = ?
    `).run(Number(tenantId) || 1, String(flowId));
  }

  /**
   * Linear-time trigger conflict detection O(sum K_i).
   * Identifies overlapping keywords across multiple published flows on identical or global phone lines,
   * as well as competing duplicate catch-all flows.
   */
  detectTriggerConflicts(tenantId = 1) {
    const numericTenantId = Number(tenantId) || 1;
    const triggers = db.prepare(`
      SELECT t.id, t.flow_id, t.phone_number_id, t.trigger_key, t.trigger_type,
             t.match_config_json, t.priority, f.name as flow_name, f.status as flow_status, f.is_default
      FROM workflow_triggers t
      JOIN conversation_flows f ON f.id = t.flow_id
      WHERE t.tenant_id = ? AND t.active_status = 1 AND t.delete_status = 0
        AND f.status = 'PUBLISHED'
      ORDER BY f.is_default DESC, t.priority DESC, t.id ASC
    `).all(numericTenantId);

    const keywordIndex = new Map();
    const catchAllIndex = new Map();

    for (const trg of triggers) {
      let config = {};
      try {
        config = JSON.parse(trg.match_config_json || "{}");
      } catch (e) {
        continue;
      }

      const lineKey = trg.phone_number_id ? String(trg.phone_number_id) : "GLOBAL";
      const isCatchAll = Boolean(config.isCatchAll || trg.trigger_type === "CATCH_ALL" || trg.trigger_type === "INBOUND_ANY");

      if (isCatchAll) {
        if (!catchAllIndex.has(lineKey)) {
          catchAllIndex.set(lineKey, []);
        }
        catchAllIndex.get(lineKey).push({
          triggerId: trg.id,
          flowId: trg.flow_id,
          flowName: trg.flow_name,
          nodeId: config.nodeId,
          phoneNumberId: trg.phone_number_id,
          lineKey,
          priority: trg.priority
        });
      }

      const keywords = Array.isArray(config.keywords) ? config.keywords : [];
      for (const kw of keywords) {
        const cleanKw = String(kw || "").trim().toLowerCase();
        if (!cleanKw) continue;

        if (!keywordIndex.has(cleanKw)) {
          keywordIndex.set(cleanKw, []);
        }

        keywordIndex.get(cleanKw).push({
          triggerId: trg.id,
          flowId: trg.flow_id,
          flowName: trg.flow_name,
          nodeId: config.nodeId,
          phoneNumberId: trg.phone_number_id,
          lineKey,
          priority: trg.priority
        });
      }
    }

    const conflicts = [];

    // 1. Keyword Overlaps
    for (const [kw, entries] of keywordIndex.entries()) {
      const flowIds = new Set(entries.map(e => e.flowId));
      if (flowIds.size > 1) {
        const hasGlobal = entries.some(e => e.lineKey === "GLOBAL");
        const lines = new Set(entries.map(e => e.lineKey));

        if (hasGlobal || lines.size < entries.length) {
          conflicts.push({
            type: "KEYWORD_OVERLAP",
            keyword: kw,
            phoneNumberId: entries[0].phoneNumberId || null,
            lineKey: entries[0].lineKey,
            competingFlowCount: flowIds.size,
            reason: `Multiple published flows claim the keyword '${kw}' on the same line or global line.`,
            flows: entries.map(e => ({
              flowId: e.flowId,
              flowName: e.flowName,
              nodeId: e.nodeId,
              phoneNumberId: e.phoneNumberId,
              priority: e.priority
            }))
          });
        }
      }
    }

    // 2. Duplicate Catch-Alls
    for (const [lineKey, entries] of catchAllIndex.entries()) {
      const flowIds = new Set(entries.map(e => e.flowId));
      if (flowIds.size > 1) {
        conflicts.push({
          type: "DUPLICATE_CATCHALL",
          lineKey,
          competingFlowCount: flowIds.size,
          reason: `Multiple published catch-all / INBOUND_ANY flows are competing on line ${lineKey}.`,
          flows: entries.map(e => ({
            flowId: e.flowId,
            flowName: e.flowName,
            nodeId: e.nodeId,
            phoneNumberId: e.phoneNumberId,
            priority: e.priority
          }))
        });
      }
    }

    return {
      conflicts,
      totalConflicts: conflicts.length,
      evaluatedTriggersCount: triggers.length,
      evaluatedAt: new Date().toISOString()
    };
  }

  /**
   * Matches inbound message text against registered active triggers.
   * Leverages bounded runtime LRU trigger index for sub-2ms resolution.
   * Prioritizes triggers specifically assigned to the receiving phone_number_id,
   * falling back to global unassigned triggers (phone_number_id IS NULL).
   * Returns { flowId, nodeId, triggerKey, triggerType } or null.
   */
  matchInboundTrigger(tenantId = 1, { text = "", phone = "", phoneNumberId = null, event = null, referral = null } = {}) {
    const targetPhoneId = (!phoneNumberId || phoneNumberId === "ALL" || phoneNumberId === "null") ? null : String(phoneNumberId).trim();
    const numericTenantId = Number(tenantId) || 1;

    // Use compiled trigger index from LRU cache
    // getCompiledTriggerIndex imported at module top
    const compiledIndex = getCompiledTriggerIndex(numericTenantId, targetPhoneId, () => {
      try {
        const unindexed = db.prepare(`
          SELECT f.id, f.phone_number_id, v.nodes_json
          FROM conversation_flows f
          JOIN conversation_flow_versions v ON v.id = f.published_version_id
          WHERE f.tenant_id = ? AND f.status = 'PUBLISHED'
            AND NOT EXISTS (
              SELECT 1 FROM workflow_triggers t
              WHERE t.flow_id = f.id AND t.tenant_id = f.tenant_id AND t.delete_status = 0 AND t.active_status = 1
            )
        `).all(numericTenantId);
        for (const uf of unindexed) {
          try {
            const parsedNodes = JSON.parse(uf.nodes_json || "[]");
            if (Array.isArray(parsedNodes) && parsedNodes.some(n => n.type === "TRIGGER_WHATSAPP" || n.type === "START")) {
              this.syncFlowTriggers(numericTenantId, uf.id, parsedNodes, uf.phone_number_id);
            }
          } catch (_) {}
        }
      } catch (_) {}

      return db.prepare(`
        SELECT t.*, f.status as flow_status
        FROM workflow_triggers t
        JOIN conversation_flows f ON t.flow_id = f.id
        JOIN conversation_flow_versions v ON v.id = f.published_version_id
        WHERE t.tenant_id = ? 
          AND t.active_status = 1 
          AND t.delete_status = 0
          AND f.status = 'PUBLISHED'
          AND (? IS NULL OR t.phone_number_id = ? OR t.phone_number_id IS NULL)
        ORDER BY 
          CASE 
            WHEN ? IS NOT NULL AND t.phone_number_id = ? THEN 0
            WHEN t.phone_number_id IS NULL THEN 1
            ELSE 2
          END ASC,
          f.is_default DESC,
          t.priority DESC, t.id ASC
      `).all(numericTenantId, targetPhoneId, targetPhoneId, targetPhoneId, targetPhoneId);
    });

    if (!compiledIndex || compiledIndex.totalTriggers === 0) return null;

    // 1. CTWA (Click-to-WhatsApp Ad) Referral Trigger
    if (referral && compiledIndex.ctwa) {
      return {
        flowId: compiledIndex.ctwa.flowId,
        nodeId: compiledIndex.ctwa.nodeId,
        triggerKey: compiledIndex.ctwa.triggerKey,
        triggerType: compiledIndex.ctwa.triggerType,
        referral
      };
    }

    const normalizedText = String(text || "").trim();
    const textLower = normalizedText.toLowerCase();

    // 2. Exact O(1) Match
    if (compiledIndex.exactMap && compiledIndex.exactMap.has(textLower)) {
      const match = compiledIndex.exactMap.get(textLower)[0];
      if (match) {
        return {
          flowId: match.flowId,
          nodeId: match.nodeId,
          triggerKey: match.triggerKey,
          triggerType: match.triggerType,
          matchedKeyword: textLower
        };
      }
    }

    // 3. Contains List
    for (const item of (compiledIndex.containsList || [])) {
      const targetStr = item.ignoreCase ? textLower : normalizedText;
      const kw = item.ignoreCase ? item.keywordLower : item.rawKeyword;
      if (kw && targetStr.includes(kw)) {
        return {
          flowId: item.triggerRef.flowId,
          nodeId: item.triggerRef.nodeId,
          triggerKey: item.triggerRef.triggerKey,
          triggerType: item.triggerRef.triggerType,
          matchedKeyword: item.rawKeyword
        };
      }
    }

    // 4. Compiled Regex List
    for (const item of (compiledIndex.compiledRegexList || [])) {
      if (item.regex.test(normalizedText)) {
        return {
          flowId: item.triggerRef.flowId,
          nodeId: item.triggerRef.nodeId,
          triggerKey: item.triggerRef.triggerKey,
          triggerType: item.triggerRef.triggerType,
          matchedKeyword: item.keyword
        };
      }
    }

    // 5. Catch-All Trigger fallback
    if (compiledIndex.catchAll && normalizedText.length > 0) {
      return {
        flowId: compiledIndex.catchAll.flowId,
        nodeId: compiledIndex.catchAll.nodeId,
        triggerKey: compiledIndex.catchAll.triggerKey,
        triggerType: compiledIndex.catchAll.triggerType
      };
    }

    return null;
  }

  /**
   * Executes a tenant-scoped external webhook hook (POST /api/v1/hooks/:tenantSlug/:hookKey).
   * Supports optional HMAC-SHA256 or Bearer/Secret token validation and arbitrary JSON payloads.
   */
  async executeTenantWebhookHook({ tenantSlug, hookKey, body = {}, query = {}, headers = {}, rawBody = null, runtimeDeps = {} } = {}) {
    if (!hookKey) {
      return { success: false, statusCode: 400, message: "Missing hookKey parameter" };
    }

    let tenantRow = null;
    if (tenantSlug) {
      if (/^\d+$/.test(String(tenantSlug).trim())) {
        tenantRow = db.prepare("SELECT id, slug FROM tenants WHERE id = ? LIMIT 1").get(Number(tenantSlug));
      }
      if (!tenantRow) {
        tenantRow = db.prepare("SELECT id, slug FROM tenants WHERE slug = ? LIMIT 1").get(String(tenantSlug).trim());
      }
      if (!tenantRow) {
        return { success: false, statusCode: 404, message: "Tenant workspace not found" };
      }
    }

    const trg = tenantRow
      ? db.prepare(`
          SELECT t.*, f.status as flow_status
          FROM workflow_triggers t
          LEFT JOIN conversation_flows f ON t.flow_id = f.id
          WHERE t.tenant_id = ? AND t.trigger_key = ? AND t.active_status = 1 AND t.delete_status = 0
          LIMIT 1
        `).get(tenantRow.id, String(hookKey))
      : db.prepare(`
          SELECT t.*, f.status as flow_status
          FROM workflow_triggers t
          LEFT JOIN conversation_flows f ON t.flow_id = f.id
          WHERE t.trigger_key = ? AND t.active_status = 1 AND t.delete_status = 0
          LIMIT 1
        `).get(String(hookKey));

    if (!trg || (trg.flow_status && trg.flow_status !== "PUBLISHED")) {
      return { success: false, statusCode: 404, message: "Webhook trigger not found, inactive, or flow is not published" };
    }

    let config = {};
    try {
      config = JSON.parse(trg.match_config_json || "{}");
    } catch (_) {}

    const authMode = String(config.authMode || (trg.secret_token ? "BEARER_SECRET" : "NONE")).toUpperCase();
    if (authMode === "HMAC_SHA256" && trg.secret_token) {
      const sigHeader = String(headers["x-hub-signature-256"] || headers["x-webhook-signature"] || "").trim();
      const rawBuf = Buffer.isBuffer(rawBody)
        ? rawBody
        : Buffer.from(typeof rawBody === "string" ? rawBody : JSON.stringify(body || {}), "utf8");
      const expectedHex = crypto.createHmac("sha256", String(trg.secret_token)).update(rawBuf).digest("hex");
      const normalizedProvided = sigHeader.replace(/^sha256=/i, "");
      const sigValid = /^[0-9a-f]{64}$/i.test(normalizedProvided) &&
        crypto.timingSafeEqual(Buffer.from(normalizedProvided, "hex"), Buffer.from(expectedHex, "hex"));
      if (!sigValid) {
        return { success: false, statusCode: 401, message: "Unauthorized: Invalid HMAC-SHA256 webhook signature" };
      }
    } else if ((authMode === "BEARER_SECRET" || (authMode !== "NONE" && trg.secret_token)) && trg.secret_token) {
      const provided = String(
        headers["x-webhook-secret"] ||
        headers["authorization"]?.replace(/^Bearer\s+/i, "") ||
        body?.secret ||
        body?.secret_token ||
        ""
      ).trim();
      const expected = String(trg.secret_token).trim();
      const valid = provided.length === expected.length &&
        crypto.timingSafeEqual(Buffer.from(provided, "utf8"), Buffer.from(expected, "utf8"));
      if (!valid) {
        return { success: false, statusCode: 401, message: "Unauthorized: Invalid or missing webhook secret" };
      }
    }

    // Strip auth/cookie headers before hydrating $trigger
    const safeHeaders = {};
    const sensitiveHeaders = new Set(["authorization", "x-webhook-secret", "x-hub-signature-256", "x-webhook-signature", "cookie"]);
    for (const [hk, hv] of Object.entries(headers || {})) {
      if (!sensitiveHeaders.has(String(hk).toLowerCase())) {
        safeHeaders[hk] = hv;
      }
    }

    // dagEngine imported at module top
    const externalKey = headers["x-idempotency-key"] || headers["x-webhook-id"] || body?.idempotencyKey || body?.eventId || null;

    const dagRes = await dagEngine.startExecution({
      tenantId: trg.tenant_id,
      flowId: trg.flow_id,
      triggerType: "TRIGGER_WEBHOOK",
      externalKey: externalKey ? `wh_${trg.id}_${externalKey}` : null,
      triggerNodeId: config.nodeId || null,
      triggerPayload: {
        hookKey: trg.trigger_key,
        tenantSlug: tenantSlug || tenantRow?.slug || String(trg.tenant_id),
        body,
        query,
        headers: safeHeaders,
        phone: body?.phone || body?.to || body?.customer_phone || body?.contact?.phone || null
      },
      isSimulation: Boolean(body?.isSimulation),
      runtimeDeps
    });

    return {
      success: dagRes.status !== "FAILED",
      statusCode: dagRes.status === "FAILED" ? 500 : 200,
      flowId: trg.flow_id,
      executionId: dagRes.executionId || null,
      deduplicated: Boolean(dagRes.deduplicated),
      status: dagRes.status,
      vars: dagRes.vars || {},
      error: dagRes.error || null
    };
  }

  /**
   * Dispatches an internal business event (booking.confirmed, lead.created, negotiation.pending, etc.)
   * to any published tenant flows listening on TRIGGER_EVENT.
   */
  async emitWorkflowEvent(tenantId = 1, eventName, payload = {}, runtimeDeps = {}) {
    if (!eventName) return [];
    const numTenant = Number(tenantId) || 1;
    let triggers = [];
    try {
      triggers = db.prepare(`
        SELECT t.*, f.status as flow_status
        FROM workflow_triggers t
        JOIN conversation_flows f ON f.id = t.flow_id
        WHERE t.tenant_id = ?
          AND t.trigger_type = 'INTERNAL_EVENT'
          AND t.active_status = 1
          AND t.delete_status = 0
          AND f.status = 'PUBLISHED'
      `).all(numTenant);
    } catch (_) {
      return [];
    }

    // dagEngine imported at module top
    const results = [];
    for (const trg of triggers) {
      let cfg = {};
      try { cfg = JSON.parse(trg.match_config_json || "{}"); } catch (_) {}
      const targetEvt = String(cfg.customEventName || cfg.eventName || "").trim().toLowerCase();
      if (targetEvt !== String(eventName).trim().toLowerCase()) continue;

      try {
        const res = await dagEngine.startExecution({
          tenantId: numTenant,
          flowId: trg.flow_id,
          triggerType: "TRIGGER_EVENT",
          triggerNodeId: cfg.nodeId || null,
          triggerPayload: {
            eventName,
            payload,
            body: payload,
            phone: payload?.customerPhone || payload?.phone || null
          },
          isSimulation: Boolean(payload?.isSimulation),
          runtimeDeps
        });
        results.push({ flowId: trg.flow_id, executionId: res.executionId, status: res.status });
      } catch (err) {
        results.push({ flowId: trg.flow_id, success: false, error: err.message });
      }
    }

    if (String(eventName).trim().toLowerCase() === "form.submitted") {
      try {
        const formTriggers = db.prepare(`
          SELECT t.*, f.status as flow_status
          FROM workflow_triggers t
          JOIN conversation_flows f ON f.id = t.flow_id
          WHERE t.tenant_id = ?
            AND t.trigger_type = 'FORM_SUBMITTED'
            AND t.active_status = 1
            AND t.delete_status = 0
            AND f.status = 'PUBLISHED'
        `).all(numTenant);

        for (const fTrg of formTriggers) {
          let cfg = {};
          try { cfg = JSON.parse(fTrg.match_config_json || "{}"); } catch (_) {}
          const targetFormId = String(cfg.formId || "*").trim();
          const matches = targetFormId === "*" ||
            targetFormId === String(payload?.formId || "") ||
            targetFormId.toLowerCase() === String(payload?.formSlug || "").toLowerCase();
          if (!matches) continue;

          try {
            const res = await dagEngine.startExecution({
              tenantId: numTenant,
              flowId: fTrg.flow_id,
              triggerType: "FORM_SUBMITTED",
              triggerNodeId: cfg.nodeId || null,
              triggerPayload: {
                eventName,
                ...payload,
                body: payload?.answers || payload?.body || {},
                phone: payload?.contact?.phone_e164 || payload?.answers?.phone || null
              },
              isSimulation: Boolean(payload?.isSimulation),
              runtimeDeps
            });
            results.push({ flowId: fTrg.flow_id, executionId: res.executionId, status: res.status, triggerType: "FORM_SUBMITTED" });
          } catch (fErr) {
            results.push({ flowId: fTrg.flow_id, success: false, error: fErr.message, triggerType: "FORM_SUBMITTED" });
          }
        }
      } catch (_) {}
    }

    return results;
  }

  /**
   * Executes an external webhook trigger by triggerKey.
   * POST /api/v1/workflows/hooks/:triggerKey
   */
  async executeWebhookTrigger(triggerKey, payload = {}, headers = {}) {
    if (!triggerKey) {
      return { success: false, statusCode: 400, message: "Missing triggerKey parameter" };
    }

    const trg = db.prepare(`
      SELECT t.*, f.status as flow_status
      FROM workflow_triggers t
      LEFT JOIN conversation_flows f ON t.flow_id = f.id
      WHERE t.trigger_key = ? 
        AND t.active_status = 1 
        AND t.delete_status = 0
      LIMIT 1
    `).get(String(triggerKey));

    if (!trg || (trg.flow_status && trg.flow_status !== 'PUBLISHED')) {
      return {
        success: false,
        statusCode: 404,
        message: "Trigger key not found, inactive, or flow is not published"
      };
    }

    // Verify secret token if configured
    if (trg.secret_token) {
      const providedSecret = headers["x-webhook-secret"] ||
                             headers["authorization"]?.replace(/^Bearer\s+/i, "") ||
                             payload.secret ||
                             payload.secret_token;
      if (!providedSecret || providedSecret !== trg.secret_token) {
        return {
          success: false,
          statusCode: 401,
          message: "Unauthorized: Invalid or missing webhook secret"
        };
      }
    }

    let config = {};
    try {
      config = JSON.parse(trg.match_config_json || "{}");
    } catch (e) {
      config = {};
    }

    // Extract recipient phone number
    const rawPhone = payload.phone ||
                     payload.to ||
                     payload.recipient ||
                     payload.customer_phone ||
                     payload.contact?.phone ||
                     payload.data?.phone;

    if (!rawPhone) {
      return {
        success: false,
        statusCode: 400,
        message: "Missing recipient phone in payload (expected 'phone', 'to', or 'customer_phone')"
      };
    }

    const cleanPhone = String(rawPhone).replace(/\D/g, "");
    if (!cleanPhone || cleanPhone.length < 8) {
      return {
        success: false,
        statusCode: 400,
        message: "Invalid recipient phone number format"
      };
    }

    // conversationFlowEngine imported at module top

    // Process turn starting at target trigger node
    const result = await conversationFlowEngine.processTurn({
      senderPhone: cleanPhone,
      userInput: payload.text || payload.message || "[Trigger Event: Inbound Webhook]",
      userPayload: payload,
      startFlowId: trg.flow_id,
      startNodeId: config.nodeId,
      context: {
        tenantId: trg.tenant_id,
        channel: "WEBHOOK",
        triggerKey: trg.trigger_key,
        externalPayload: payload,
        isSimulation: Boolean(payload.isSimulation)
      }
    });

    return {
      success: true,
      statusCode: 200,
      flowId: trg.flow_id,
      nodeId: config.nodeId,
      recipientPhone: cleanPhone,
      sessionId: result?.sessionId || null,
      replyText: result?.replyText || null,
      replyInteractive: result?.replyInteractive || null
    };
  }
}

const workflowTriggerService = new WorkflowTriggerService();
export { WorkflowTriggerService, workflowTriggerService };
export default workflowTriggerService;