/**
 * Universal n8n-Style Core Node Pack (Zero Generative AI Dependency)
 * Each node conforms to:
 *   { type, label, category, inputs, outputs, propertiesSchema, execute(ctx, inputData, nodeConfig) => { outputPort, data, wait?, terminal? } }
 */

import crypto from "node:crypto";
import dns from "dns";
import { db, jobQueueService } from "../../../../shared/index.js";
import { evaluateExpression,
  resolveTemplateOrValue,
  resolveConfigObject,
  sanitizeEnvelopeValue,
  BLOCKED_IDENTIFIERS } from "../expressionEngine.js";
import { computeNextRunAt, normalizeCronExpr } from "../cronParser.js";
import { validateUrlSecurity, validateResolvedUrlSecurity } from "../../services/workflow/nodeExecutors/webhookExecutor.js";
import { unifiedCatalogService, emailNotificationService } from "../../../studio/index.js";
import { metaWhatsAppService } from "../../../whatsapp/index.js";
import { enquiryService, crmPipelineService, contactCrmService } from "../../../crm-inbox/index.js";

const ALLOWED_HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH"]);

function normalizeKeyValueEntries(raw) {
  if (!raw) return {};
  if (Array.isArray(raw)) {
    const out = {};
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const k = String(item.key ?? item.name ?? "").trim();
      if (!k || BLOCKED_IDENTIFIERS.has(k)) continue;
      out[k] = item.value ?? "";
    }
    return out;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return normalizeKeyValueEntries(parsed);
    } catch (_) {
      return {};
    }
  }
  if (typeof raw === "object") {
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (!BLOCKED_IDENTIFIERS.has(k)) out[k] = v;
    }
    return out;
  }
  return {};
}

function setNestedSafe(target, pathStr, value) {
  const parts = String(pathStr || "")
    .split(".")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return target;
  if (parts.some((p) => BLOCKED_IDENTIFIERS.has(p))) {
    throw new Error(`Blocked assignment key in SET_TRANSFORM: '${pathStr}'`);
  }

  let ptr = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts[i];
    if (!ptr[seg] || typeof ptr[seg] !== "object" || Array.isArray(ptr[seg])) {
      ptr[seg] = {};
    }
    ptr = ptr[seg];
  }
  ptr[parts[parts.length - 1]] = value;
  return target;
}

function evaluateConditionRule(actual, operator, expected) {
  const op = String(operator || "eq").trim().toLowerCase();

  if (op === "isempty" || op === "is_empty") {
    if (actual === null || actual === undefined) return true;
    if (typeof actual === "string") return actual.trim().length === 0;
    if (Array.isArray(actual)) return actual.length === 0;
    if (typeof actual === "object") return Object.keys(actual).length === 0;
    return false;
  }
  if (op === "isnotempty" || op === "is_not_empty") {
    return !evaluateConditionRule(actual, "isEmpty", expected);
  }

  const numA = Number(actual);
  const numB = Number(expected);
  const bothNumeric =
    actual !== "" &&
    actual !== null &&
    actual !== undefined &&
    expected !== "" &&
    expected !== null &&
    expected !== undefined &&
    typeof actual !== "boolean" &&
    typeof expected !== "boolean" &&
    Number.isFinite(numA) &&
    Number.isFinite(numB);

  switch (op) {
    case "eq":
    case "==":
    case "equals":
      if (bothNumeric) return numA === numB;
      if (typeof actual === "boolean" || typeof expected === "boolean") {
        return String(actual).toLowerCase() === String(expected).toLowerCase();
      }
      return String(actual ?? "").trim() === String(expected ?? "").trim();

    case "neq":
    case "!=":
    case "not_equals":
      return !evaluateConditionRule(actual, "eq", expected);

    case "contains": {
      if (Array.isArray(actual)) {
        return actual.some((item) => String(item).toLowerCase() === String(expected ?? "").toLowerCase());
      }
      return String(actual ?? "").toLowerCase().includes(String(expected ?? "").toLowerCase());
    }

    case "not_contains":
      return !evaluateConditionRule(actual, "contains", expected);

    case "gt":
    case ">":
      return bothNumeric && numA > numB;

    case "gte":
    case ">=":
      return bothNumeric && numA >= numB;

    case "lt":
    case "<":
      return bothNumeric && numA < numB;

    case "lte":
    case "<=":
      return bothNumeric && numA <= numB;

    case "regex": {
      const pattern = String(expected ?? "");
      if (!pattern || pattern.length > 300) {
        throw new Error("Invalid or overly long regex pattern in condition rule");
      }
      const re = new RegExp(pattern, "i");
      return re.test(String(actual ?? ""));
    }

    default:
      throw new Error(`Unsupported condition operator '${operator}'`);
  }
}

async function resolveRuleOperand(raw, envelope) {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.includes("{{")) {
      return resolveTemplateOrValue(trimmed, envelope, { preserveType: true, undefinedAsEmpty: false });
    }
    if (
      trimmed.startsWith("$trigger.") ||
      trimmed.startsWith("$node.") ||
      trimmed.startsWith("$vars.") ||
      trimmed.startsWith("$tenant.")
    ) {
      return evaluateExpression(trimmed, envelope);
    }
  }
  return raw;
}

const TRIGGER_WEBHOOK = {
  type: "TRIGGER_WEBHOOK",
  label: "Webhook Trigger",
  category: "TRIGGER",
  inputs: [],
  outputs: ["main"],
  propertiesSchema: [
    { key: "hookKey", label: "Hook Key", type: "text", placeholder: "e.g. booking-created", expressionEnabled: false },
    {
      key: "authMode",
      label: "Signature / Auth Verification",
      type: "select",
      defaultValue: "NONE",
      options: [
        { label: "None (Public Hook)", value: "NONE" },
        { label: "HMAC-SHA256 (X-Hub-Signature-256 / X-Webhook-Signature)", value: "HMAC_SHA256" },
        { label: "Bearer Token / X-Webhook-Secret", value: "BEARER_SECRET" }
      ]
    },
    { key: "webhookSecret", label: "Webhook Secret / Token", type: "text", placeholder: "Optional secret for HMAC or Bearer verification" }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const triggerEnv = ctx?.envelope?.$trigger || inputData || {};
    return {
      outputPort: "main",
      data: sanitizeEnvelopeValue({
        hookKey: nodeConfig.hookKey || triggerEnv.hookKey || null,
        body: triggerEnv.body ?? inputData.body ?? triggerEnv.payload ?? inputData,
        query: triggerEnv.query ?? inputData.query ?? {},
        headers: triggerEnv.headers ?? {},
        receivedAt: new Date().toISOString()
      })
    };
  }
};

const TRIGGER_EVENT = {
  type: "TRIGGER_EVENT",
  label: "Internal Event Trigger",
  category: "TRIGGER",
  inputs: [],
  outputs: ["main"],
  propertiesSchema: [
    {
      key: "eventName",
      label: "Event Name",
      type: "select",
      defaultValue: "booking.confirmed",
      options: [
        { label: "booking.confirmed", value: "booking.confirmed" },
        { label: "lead.created", value: "lead.created" },
        { label: "custom.event", value: "custom.event" }
      ]
    },
    { key: "customEventName", label: "Custom Event Key (optional)", type: "text", placeholder: "e.g. invoice.paid" }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const triggerEnv = ctx?.envelope?.$trigger || inputData || {};
    return {
      outputPort: "main",
      data: sanitizeEnvelopeValue({
        eventName: triggerEnv.eventName || nodeConfig.customEventName || nodeConfig.eventName || "booking.confirmed",
        payload: triggerEnv.payload ?? triggerEnv.body ?? inputData,
        triggeredAt: new Date().toISOString()
      })
    };
  }
};

const TRIGGER_CRON = {
  type: "TRIGGER_CRON",
  label: "Schedule (Cron) Trigger",
  category: "TRIGGER",
  inputs: [],
  outputs: ["main"],
  propertiesSchema: [
    { key: "cronExpression", label: "Cron Expression (5-field)", type: "text", defaultValue: "0 9 * * *", placeholder: "0 9 * * * (Daily at 09:00)" },
    { key: "timezone", label: "Timezone (IANA)", type: "text", defaultValue: "Asia/Kolkata", placeholder: "Asia/Kolkata" }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const expr = normalizeCronExpr(nodeConfig.cronExpression || "0 9 * * *");
    const tz = nodeConfig.timezone || ctx?.envelope?.$tenant?.timezone || "UTC";
    const nextRunAt = computeNextRunAt(expr, { timeZone: tz }).toISOString();
    return {
      outputPort: "main",
      data: {
        cronExpression: expr,
        timezone: tz,
        scheduledAt: inputData?.scheduledAt || new Date().toISOString(),
        nextRunAt
      }
    };
  }
};

const IF_NODE = {
  type: "IF",
  label: "IF Condition",
  category: "LOGIC",
  inputs: ["main"],
  outputs: ["true", "false", "error"],
  propertiesSchema: [
    {
      key: "combinator",
      label: "Combine Rules With",
      type: "select",
      defaultValue: "AND",
      options: [
        { label: "AND (All rules match)", value: "AND" },
        { label: "OR (Any rule matches)", value: "OR" }
      ]
    },
    { key: "rules", label: "Conditions", type: "ruleList", expressionEnabled: true }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const envelope = ctx.envelope || {};
    const combinator = String(nodeConfig.combinator || nodeConfig.matchType || "AND").toUpperCase();
    const isOr = combinator === "OR" || combinator === "ANY";
    const rules = Array.isArray(nodeConfig.rules) ? nodeConfig.rules : [];

    // Support direct JEXL boolean expression if user opted into raw expression mode
    if (rules.length === 0 && nodeConfig.expression) {
      const val = await resolveRuleOperand(nodeConfig.expression, envelope);
      const passed = Boolean(val);
      return {
        outputPort: passed ? "true" : "false",
        data: { matched: passed, expression: nodeConfig.expression, input: inputData }
      };
    }

    if (rules.length === 0) {
      return {
        outputPort: "true",
        data: { matched: true, evaluatedRules: [] }
      };
    }

    const evaluatedRules = [];
    for (const rule of rules) {
      const leftRaw = rule.left ?? rule.field ?? rule.variable ?? "";
      const op = rule.operator ?? rule.op ?? "eq";
      const rightRaw = rule.right ?? rule.value ?? "";

      const leftVal = await resolveRuleOperand(leftRaw, envelope);
      const rightVal = await resolveRuleOperand(rightRaw, envelope);
      const passed = Boolean(evaluateConditionRule(leftVal, op, rightVal));

      evaluatedRules.push({ left: leftVal, operator: op, right: rightVal, passed });
    }

    const finalMatch = isOr
      ? evaluatedRules.some((r) => r.passed)
      : evaluatedRules.every((r) => r.passed);

    return {
      outputPort: finalMatch ? "true" : "false",
      data: {
        matched: finalMatch,
        combinator: isOr ? "OR" : "AND",
        evaluatedRules
      }
    };
  }
};

const SWITCH_NODE = {
  type: "SWITCH",
  label: "Switch Router",
  category: "LOGIC",
  inputs: ["main"],
  outputs: ["branch_0", "branch_1", "default", "error"],
  propertiesSchema: [
    { key: "valueExpression", label: "Value / Variable to Match", type: "text", placeholder: "{{ $trigger.body.category }}", expressionEnabled: true },
    { key: "branches", label: "Routing Rules", type: "switchBranches", expressionEnabled: true }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const envelope = ctx.envelope || {};
    const branches = Array.isArray(nodeConfig.branches || nodeConfig.rules)
      ? (nodeConfig.branches || nodeConfig.rules)
      : [];

    const fallbackSubject = nodeConfig.valueExpression !== undefined
      ? await resolveRuleOperand(nodeConfig.valueExpression, envelope)
      : undefined;

    for (let i = 0; i < branches.length; i++) {
      const branch = branches[i] || {};
      const port = String(branch.port || branch.id || `branch_${i}`).trim();
      const op = branch.operator || branch.op || "eq";
      const subject = branch.left !== undefined || branch.field !== undefined
        ? await resolveRuleOperand(branch.left ?? branch.field, envelope)
        : fallbackSubject;
      const expected = await resolveRuleOperand(branch.right ?? branch.value ?? "", envelope);

      if (evaluateConditionRule(subject, op, expected)) {
        return {
          outputPort: port,
          data: {
            matchedBranch: branch.label || port,
            outputPort: port,
            matchedValue: subject
          }
        };
      }
    }

    return {
      outputPort: "default",
      data: {
        matchedBranch: "default",
        outputPort: "default",
        matchedValue: fallbackSubject
      }
    };
  }
};

const WAIT_DELAY_NODE = {
  type: "WAIT_DELAY",
  label: "Wait / Delay",
  category: "LOGIC",
  inputs: ["main"],
  outputs: ["main", "error"],
  propertiesSchema: [
    {
      key: "mode",
      label: "Wait Mode",
      type: "select",
      defaultValue: "DURATION",
      options: [
        { label: "Wait for Duration (Delay)", value: "DURATION" },
        { label: "Wait Until Dynamic Timestamp", value: "UNTIL_TIMESTAMP" },
        { label: "Wait for Webhook Callback", value: "WAIT_FOR_WEBHOOK" },
        { label: "Wait for WhatsApp Reply", value: "WAIT_FOR_REPLY" }
      ]
    },
    { key: "delayValue", label: "Duration Value", type: "number", defaultValue: 5 },
    {
      key: "delayUnit",
      label: "Unit",
      type: "select",
      defaultValue: "MINUTES",
      options: [
        { label: "Seconds", value: "SECONDS" },
        { label: "Minutes", value: "MINUTES" },
        { label: "Hours", value: "HOURS" },
        { label: "Days", value: "DAYS" }
      ]
    },
    { key: "untilTimestamp", label: "Target Timestamp Expression", type: "text", placeholder: "{{ $node.Booking.checkIn }}", expressionEnabled: true },
    { key: "offsetHours", label: "Offset Hours (e.g. -24 for 24h before)", type: "number", defaultValue: 0 }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const envelope = ctx.envelope || {};
    const mode = String(nodeConfig.mode || (nodeConfig.untilTimestamp ? "UNTIL_TIMESTAMP" : "DURATION")).toUpperCase();

    if (mode === "WAIT_FOR_WEBHOOK") {
      const waitToken = ctx.waitToken || crypto.randomBytes(20).toString("hex");
      return {
        outputPort: "main",
        wait: {
          waitType: "WAIT_FOR_WEBHOOK",
          waitToken
        },
        data: {
          waitingFor: "WEBHOOK_CALLBACK",
          waitToken,
          resumeUrl: `/api/v1/hooks/resume/${waitToken}`
        }
      };
    }

    if (mode === "WAIT_FOR_REPLY") {
      return {
        outputPort: "main",
        wait: {
          waitType: "WAIT_FOR_REPLY"
        },
        data: {
          waitingFor: "WHATSAPP_REPLY"
        }
      };
    }

    let targetDate;
    if (mode === "UNTIL_TIMESTAMP" || nodeConfig.untilTimestamp) {
      const rawTs = await resolveTemplateOrValue(nodeConfig.untilTimestamp || "", envelope, { preserveType: true });
      const parsed = rawTs instanceof Date ? rawTs : new Date(rawTs);
      if (!rawTs || Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid dynamic WAIT_DELAY timestamp: '${rawTs}'`);
      }
      const offsetHours = Number(nodeConfig.offsetHours || 0);
      targetDate = new Date(parsed.getTime() + offsetHours * 3600 * 1000);
    } else {
      const amount = Math.max(0, Number(nodeConfig.delayValue ?? nodeConfig.duration ?? 5));
      const unit = String(nodeConfig.delayUnit || nodeConfig.unit || "MINUTES").toUpperCase();
      const multMap = { SECONDS: 1000, MINUTES: 60000, HOURS: 3600000, DAYS: 86400000 };
      const ms = amount * (multMap[unit] || 60000);
      targetDate = new Date(Date.now() + ms);
    }

    return {
      outputPort: "main",
      wait: {
        waitType: "DELAY",
        waitUntil: targetDate.toISOString()
      },
      data: {
        waitingUntil: targetDate.toISOString(),
        mode
      }
    };
  }
};

const SET_TRANSFORM_NODE = {
  type: "SET_TRANSFORM",
  label: "Set / Transform JSON",
  category: "LOGIC",
  inputs: ["main"],
  outputs: ["main", "error"],
  propertiesSchema: [
    { key: "assignments", label: "Field Assignments", type: "keyValue", expressionEnabled: true },
    { key: "jsonTemplate", label: "Or Raw JSON Template", type: "json", expressionEnabled: true },
    { key: "keepOnlySet", label: "Keep Only Set Fields (drop upstream input)", type: "boolean", defaultValue: false },
    { key: "writeToVars", label: "Also Store Inside $vars", type: "boolean", defaultValue: true }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const envelope = ctx.envelope || {};
    const keepOnlySet = Boolean(nodeConfig.keepOnlySet);
    const writeToVars = nodeConfig.writeToVars !== false;

    const baseOutput = keepOnlySet
      ? {}
      : sanitizeEnvelopeValue(typeof inputData === "object" && inputData !== null ? inputData : { value: inputData });

    const setFields = {};

    if (nodeConfig.jsonTemplate) {
      let parsedTemplate = nodeConfig.jsonTemplate;
      if (typeof parsedTemplate === "string") {
        // Resolve expressions before parsing JSON if full string is expression, else parse structure first
        const trimmed = parsedTemplate.trim();
        if (trimmed.startsWith("{{") && trimmed.endsWith("}}")) {
          parsedTemplate = await resolveTemplateOrValue(trimmed, envelope, { preserveType: true });
        } else {
          parsedTemplate = JSON.parse(trimmed);
        }
      }
      const resolvedObj = await resolveConfigObject(parsedTemplate, envelope, { preserveType: true });
      if (resolvedObj && typeof resolvedObj === "object" && !Array.isArray(resolvedObj)) {
        for (const [k, v] of Object.entries(resolvedObj)) {
          if (!BLOCKED_IDENTIFIERS.has(k)) {
            setNestedSafe(baseOutput, k, v);
            setNestedSafe(setFields, k, v);
          }
        }
      }
    }

    const entries = Array.isArray(nodeConfig.assignments)
      ? nodeConfig.assignments
      : Object.entries(normalizeKeyValueEntries(nodeConfig.assignments)).map(([key, value]) => ({ key, value }));

    for (const entry of entries) {
      const k = String(entry?.key || "").trim();
      if (!k) continue;
      const val = await resolveTemplateOrValue(entry.value, envelope, { preserveType: true, undefinedAsEmpty: false });
      setNestedSafe(baseOutput, k, val);
      setNestedSafe(setFields, k, val);
    }

    return {
      outputPort: "main",
      data: sanitizeEnvelopeValue(baseOutput),
      varsPatch: writeToVars ? sanitizeEnvelopeValue(setFields) : undefined
    };
  }
};

const SUB_FLOW_NODE = {
  type: "SUB_FLOW",
  label: "Call Sub-Flow",
  category: "LOGIC",
  inputs: ["main"],
  outputs: ["main", "error"],
  propertiesSchema: [
    { key: "targetFlowId", label: "Target Published Flow ID", type: "number", placeholder: "Flow ID" },
    { key: "inputVars", label: "Sub-Flow Input Variables (JSON)", type: "json", expressionEnabled: true }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const envelope = ctx.envelope || {};
    const rawTarget = await resolveTemplateOrValue(
      nodeConfig.targetFlowId || nodeConfig.subflowId || nodeConfig.flowId,
      envelope,
      { preserveType: true }
    );
    const targetFlowId = Number(rawTarget);
    if (!Number.isFinite(targetFlowId) || targetFlowId <= 0) {
      throw new Error("SUB_FLOW requires a valid targetFlowId");
    }

    let mappedInput = inputData;
    if (nodeConfig.inputVars) {
      const tpl = typeof nodeConfig.inputVars === "string" ? JSON.parse(nodeConfig.inputVars) : nodeConfig.inputVars;
      mappedInput = await resolveConfigObject(tpl, envelope, { preserveType: true });
    }

    return {
      outputPort: "main",
      subflowCall: {
        targetFlowId,
        inputVars: sanitizeEnvelopeValue(mappedInput || {})
      },
      data: sanitizeEnvelopeValue({ targetFlowId, inputVars: mappedInput })
    };
  }
};

const HTTP_REQUEST_NODE = {
  type: "HTTP_REQUEST",
  label: "HTTP Request",
  category: "INTEGRATION",
  inputs: ["main"],
  outputs: ["main", "error"],
  propertiesSchema: [
    {
      key: "method",
      label: "Method",
      type: "select",
      defaultValue: "GET",
      options: [
        { label: "GET", value: "GET" },
        { label: "POST", value: "POST" },
        { label: "PUT", value: "PUT" },
        { label: "PATCH", value: "PATCH" }
      ]
    },
    { key: "url", label: "Request URL", type: "text", placeholder: "https://api.example.com/v1/bookings", expressionEnabled: true },
    { key: "queryParams", label: "Query Parameters", type: "keyValue", expressionEnabled: true },
    { key: "headers", label: "Headers", type: "keyValue", expressionEnabled: true },
    { key: "bodyJson", label: "JSON Body", type: "json", expressionEnabled: true },
    { key: "timeoutMs", label: "Timeout (ms)", type: "number", defaultValue: 5000 }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const envelope = ctx.envelope || {};
    const method = String(nodeConfig.method || "GET").trim().toUpperCase();
    if (!ALLOWED_HTTP_METHODS.has(method)) {
      throw new Error(`HTTP_REQUEST method '${method}' is not allowed (permitted: GET, POST, PUT, PATCH)`);
    }

    const rawUrl = String(
      await resolveTemplateOrValue(nodeConfig.url || "", envelope, { preserveType: false })
    ).trim();

    if (!rawUrl) {
      throw new Error("HTTP_REQUEST URL is required");
    }

    // Parse & attach query parameters BEFORE SSRF validation
    let urlObj;
    try {
      urlObj = new URL(rawUrl);
    } catch (_) {
      throw new Error(`Invalid URL format: ${rawUrl}`);
    }

    const rawQuery = normalizeKeyValueEntries(nodeConfig.queryParams);
    const resolvedQuery = await resolveConfigObject(rawQuery, envelope, { preserveType: false });
    for (const [qk, qv] of Object.entries(resolvedQuery)) {
      if (qv !== undefined && qv !== null && qv !== "") {
        urlObj.searchParams.set(qk, String(qv));
      }
    }
    const finalUrl = urlObj.toString();

    // MANDATORY SSRF Validation BEFORE any mock or network call
    validateUrlSecurity(finalUrl);
    const dnsLookup = ctx.dnsLookup || dns.promises.lookup;
    await validateResolvedUrlSecurity(finalUrl, dnsLookup, {
      allowUnresolvedTestDomain: Boolean(ctx.allowUnresolvedTestDomain)
    });

    const timeoutMs = Math.max(200, Math.min(15000, Number(nodeConfig.timeoutMs) || 5000));
    const rawHeaders = normalizeKeyValueEntries(nodeConfig.headers);
    const resolvedHeaders = await resolveConfigObject(rawHeaders, envelope, { preserveType: false });
    const headers = {};
    for (const [hk, hv] of Object.entries(resolvedHeaders)) {
      if (hv !== undefined && hv !== null) headers[hk] = String(hv);
    }

    let bodyStr;
    if (method !== "GET" && nodeConfig.bodyJson !== undefined && nodeConfig.bodyJson !== null && nodeConfig.bodyJson !== "") {
      let bodyObj = nodeConfig.bodyJson;
      if (typeof bodyObj === "string") {
        const trimmed = bodyObj.trim();
        if (trimmed.startsWith("{{") && trimmed.endsWith("}}")) {
          bodyObj = await resolveTemplateOrValue(trimmed, envelope, { preserveType: true });
        } else {
          try {
            bodyObj = JSON.parse(trimmed);
          } catch (_) {
            bodyObj = await resolveTemplateOrValue(trimmed, envelope, { preserveType: false });
          }
        }
      }
      const resolvedBody = typeof bodyObj === "object"
        ? await resolveConfigObject(bodyObj, envelope, { preserveType: true })
        : bodyObj;

      if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
        headers["Content-Type"] = "application/json";
      }
      bodyStr = typeof resolvedBody === "string" ? resolvedBody : JSON.stringify(resolvedBody);
    }

    if (nodeConfig.mockResponse && ctx.allowMockResponse) {
      return {
        outputPort: "main",
        data: {
          status: 200,
          ok: true,
          mocked: true,
          url: finalUrl,
          body: sanitizeEnvelopeValue(nodeConfig.mockResponse)
        }
      };
    }

    const fetchFn = ctx.fetch || global.fetch;
    const response = await fetchFn(finalUrl, {
      method,
      headers,
      body: bodyStr,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs)
    });

    if (response.status >= 300 && response.status < 400) {
      const err = new Error(`HTTP redirects (${response.status}) blocked by SSRF guard`);
      err.code = "SSRF_REDIRECT_BLOCKED";
      throw err;
    }

    const contentType = response.headers?.get?.("content-type") || "";
    const text = await response.text();
    let parsedBody = text;
    if (contentType.includes("json") || text.trim().startsWith("{") || text.trim().startsWith("[")) {
      try {
        parsedBody = JSON.parse(text);
      } catch (_) {}
    }

    const outHeaders = {};
    if (response.headers?.forEach) {
      response.headers.forEach((v, k) => { outHeaders[k] = v; });
    }

    const resultData = {
      status: response.status,
      ok: Boolean(response.ok),
      url: finalUrl,
      headers: outHeaders,
      body: sanitizeEnvelopeValue(parsedBody)
    };

    if (!response.ok) {
      const httpErr = new Error(`HTTP ${method} ${finalUrl} returned status ${response.status}`);
      httpErr.httpResponse = resultData;
      throw httpErr;
    }

    return {
      outputPort: "main",
      data: resultData
    };
  }
};

const UNIFIED_QUOTE_NODE = {
  type: "UNIFIED_QUOTE",
  label: "Unified Price Quote",
  category: "ACTION",
  inputs: ["main"],
  outputs: ["main", "error"],
  propertiesSchema: [
    { key: "offeringId", label: "Offering / Room ID", type: "text", placeholder: "{{ $trigger.body.offeringId }}", expressionEnabled: true },
    { key: "checkIn", label: "Check-in / Date", type: "text", placeholder: "{{ $trigger.body.checkIn }}", expressionEnabled: true },
    { key: "checkOut", label: "Check-out Date", type: "text", placeholder: "{{ $trigger.body.checkOut }}", expressionEnabled: true },
    { key: "quantity", label: "Quantity / Rooms / Seats", type: "text", defaultValue: "1", expressionEnabled: true },
    { key: "adults", label: "Guests / Adults", type: "text", defaultValue: "2", expressionEnabled: true }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const envelope = ctx.envelope || {};
    const unifiedCatalogService_ctx = ctx.unifiedCatalogService || unifiedCatalogService;
    const tenantId = Number(ctx.tenantId || envelope.$tenant?.id || 1);

    const payload = await resolveConfigObject({
      offeringId: nodeConfig.offeringId,
      roomTypeId: nodeConfig.roomTypeId,
      checkIn: nodeConfig.checkIn,
      checkOut: nodeConfig.checkOut,
      quantity: nodeConfig.quantity || 1,
      adults: nodeConfig.adults || 2,
      slotId: nodeConfig.slotId
    }, envelope, { preserveType: true });

    const quote = unifiedCatalogService_ctx.calculateUnifiedQuote(tenantId, payload);
    return {
      outputPort: "main",
      data: sanitizeEnvelopeValue(quote),
      varsPatch: {
        quote_total: quote.totalAmount ?? quote.total ?? 0,
        quote_subtotal: quote.subtotal ?? 0,
        tax_total: quote.taxTotal ?? 0,
        currency: quote.currency || envelope.$tenant?.currency || "INR"
      }
    };
  }
};

const SEND_EMAIL_NODE = {
  type: "SEND_EMAIL",
  label: "Send Email (SMTP)",
  category: "CHANNEL",
  inputs: ["main"],
  outputs: ["main", "error"],
  propertiesSchema: [
    { key: "to", label: "Recipient Email", type: "text", placeholder: "{{ $trigger.body.email }}", expressionEnabled: true },
    { key: "subject", label: "Subject", type: "text", placeholder: "Booking Confirmed #{{ $node.Quote.reference }}", expressionEnabled: true },
    { key: "text", label: "Plain Text / Body", type: "textarea", placeholder: "Hello {{ $trigger.body.name }}, ...", expressionEnabled: true },
    { key: "html", label: "HTML Body (optional)", type: "textarea", expressionEnabled: true }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const envelope = ctx.envelope || {};
    const to = String(await resolveTemplateOrValue(nodeConfig.to || "", envelope, { preserveType: false })).trim();
    const subject = String(await resolveTemplateOrValue(nodeConfig.subject || "Survya Notification", envelope, { preserveType: false })).trim();
    const text = String(await resolveTemplateOrValue(nodeConfig.text || "", envelope, { preserveType: false }));
    const html = nodeConfig.html
      ? String(await resolveTemplateOrValue(nodeConfig.html, envelope, { preserveType: false }))
      : undefined;

    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      throw new Error(`Invalid SEND_EMAIL recipient address: '${to}'`);
    }

    if (ctx.isSimulation) {
      return {
        outputPort: "main",
        data: {
          simulated: true,
          channel: "EMAIL",
          to,
          subject,
          text,
          html: html || null
        }
      };
    }

    const emailService = emailNotificationService;
    const envStatus = emailService.getEnvEmailStatus();
    if (!envStatus.configured && !ctx.emailTransport) {
      throw new Error(`SMTP unconfigured: missing ${envStatus.missingFields.join(", ")}`);
    }

    const { default: nodemailer } = await import("nodemailer");
    const transport = ctx.emailTransport || nodemailer.createTransport({
      host: String(process.env.SMTP_HOST || "").trim(),
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || "false").toLowerCase() === "true",
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
    });

    const info = await transport.sendMail({
      from: `"${envelope.$tenant?.name || "Survya"}" <${envStatus.fromAddress || "no-reply@example.com"}>`,
      to,
      subject,
      text,
      html
    });

    return {
      outputPort: "main",
      data: {
        sent: true,
        channel: "EMAIL",
        messageId: info?.messageId || null,
        to,
        subject
      }
    };
  }
};

const SEND_WHATSAPP_NODE = {
  type: "SEND_WHATSAPP",
  label: "Send WhatsApp Message",
  category: "CHANNEL",
  inputs: ["main"],
  outputs: ["main", "error"],
  propertiesSchema: [
    { key: "to", label: "Recipient Phone (E.164)", type: "text", placeholder: "{{ $trigger.phone || $trigger.body.phone }}", expressionEnabled: true },
    { key: "text", label: "Message Text", type: "textarea", placeholder: "Hi {{ $trigger.body.name }}, your quote is ready!", expressionEnabled: true },
    { key: "mediaUrl", label: "Optional Media URL", type: "text", placeholder: "https://...", expressionEnabled: true }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const envelope = ctx.envelope || {};
    const toRaw = nodeConfig.to || envelope.$trigger?.phone || envelope.$trigger?.body?.phone || envelope.$vars?.sender_phone || "";
    const to = String(await resolveTemplateOrValue(toRaw, envelope, { preserveType: false })).replace(/[^\d+]/g, "");
    const text = String(await resolveTemplateOrValue(nodeConfig.text || nodeConfig.prompt || "", envelope, { preserveType: false })).trim();
    const mediaUrl = nodeConfig.mediaUrl
      ? String(await resolveTemplateOrValue(nodeConfig.mediaUrl, envelope, { preserveType: false })).trim()
      : null;

    if (!to) {
      throw new Error("SEND_WHATSAPP could not resolve recipient phone number");
    }

    const previewPayload = {
      channel: "WHATSAPP",
      to,
      text,
      mediaUrl,
      phoneNumberId: ctx.phoneNumberId || nodeConfig.phoneNumberId || null
    };

    // Strict Safety Boundary (AGENTS.md Rule 1): tests & single-node tests NEVER hit Meta API
    if (ctx.isSimulation) {
      return {
        outputPort: "main",
        data: {
          simulated: true,
          ...previewPayload
        },
        replyMessages: text ? [text] : []
      };
    }

    const response = (ctx.whatsappService && typeof ctx.whatsappService.sendMessage === "function")
      ? await ctx.whatsappService.sendMessage(
          ctx.tenantId || 1,
          to,
          text,
          null,
          ctx.phoneNumberId || nodeConfig.phoneNumberId || null
        )
      : await metaWhatsAppService.sendTextMessage({
          to,
          body: text,
          customCredentials: {
            tenantId: ctx.tenantId || 1,
            phoneNumberId: ctx.phoneNumberId || nodeConfig.phoneNumberId || null
          }
        });

    return {
      outputPort: "main",
      data: {
        sent: true,
        ...previewPayload,
        response: sanitizeEnvelopeValue(response)
      },
      replyMessages: text ? [text] : []
    };
  }
};

const FORM_SUBMITTED_NODE = {
  type: "FORM_SUBMITTED",
  label: "Form Submitted Trigger",
  category: "TRIGGER",
  inputs: [],
  outputs: ["main"],
  propertiesSchema: [
    { key: "formId", label: "Form ID, Slug, or * for Any Form", type: "text", defaultValue: "*", placeholder: "* or 12 or resort-enquiry", expressionEnabled: false }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const trig = ctx.envelope?.$trigger || inputData || {};
    return {
      outputPort: "main",
      data: sanitizeEnvelopeValue({
        formId: trig.formId || nodeConfig.formId || null,
        formSlug: trig.formSlug || null,
        formName: trig.formName || null,
        submissionId: trig.submissionId || null,
        contactId: trig.contactId || null,
        contact: trig.contact || null,
        answers: trig.answers || trig.body || {},
        attribution: trig.attribution || {},
        phone: trig.contact?.phone_e164 || trig.answers?.phone || trig.phone || null
      }),
      varsPatch: {
        contact_id: trig.contactId || null,
        form_id: trig.formId || null,
        submission_id: trig.submissionId || null,
        utm_source: trig.attribution?.utm_source || null
      }
    };
  }
};

const CREATE_LEAD_OR_ENQUIRY_NODE = {
  type: "CREATE_LEAD_OR_ENQUIRY",
  label: "Create Lead / Enquiry",
  category: "ACTION",
  inputs: ["main"],
  outputs: ["main", "error"],
  propertiesSchema: [
    { key: "entityMode", label: "Create Type", type: "select", defaultValue: "ENQUIRY", options: ["ENQUIRY", "CRM_RECORD", "BOTH"] },
    { key: "status", label: "Initial Status", type: "select", defaultValue: "NEW", options: ["NEW", "CONTACTED", "QUOTED", "NEGOTIATING", "CONFIRMED"] },
    { key: "pipelineId", label: "CRM Pipeline ID (Optional)", type: "text", expressionEnabled: false },
    { key: "stageKey", label: "CRM Stage Key", type: "text", defaultValue: "NEW", expressionEnabled: false },
    { key: "notes", label: "Lead Notes", type: "textarea", placeholder: "Captured from form {{ $trigger.formName }}", expressionEnabled: true }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const tenantId = Number(ctx.tenantId || 1);
    const envelope = ctx.envelope || {};
    const trig = envelope.$trigger || {};
    const answers = trig.answers || inputData?.answers || trig.body || {};
    const contact = trig.contact || inputData?.contact || {};
    const attribution = trig.attribution || inputData?.attribution || {};

    const phone = contact.phone_e164 || answers.phone || answers.whatsapp || trig.phone || null;
    const guestName = contact.name || answers.full_name || answers.name || answers.guest_name || "Lead";
    const email = contact.email || answers.email || null;
    const mode = String(nodeConfig.entityMode || "ENQUIRY").toUpperCase();
    const initialStatus = String(nodeConfig.status || "NEW").toUpperCase();
    const resolvedNotes = nodeConfig.notes
      ? String(await resolveTemplateOrValue(nodeConfig.notes, envelope, { preserveType: false })).trim()
      : `Form submission (${trig.formName || trig.formSlug || "Direct"})`;

    let createdEnquiry = null;
    let createdCrmRecord = null;

    if (mode === "ENQUIRY" || mode === "BOTH") {
      const dateRange = answers.stay_dates || answers.dates || answers.date_range || {};
      const checkIn = answers.check_in || answers.checkIn || dateRange?.start || new Date().toISOString().slice(0, 10);
      const checkOut = answers.check_out || answers.checkOut || dateRange?.end || checkIn;
      const adults = Number(answers.adults || answers.guests || answers.adults_count || 2) || 2;
      const children = Number(answers.children || answers.children_count || 0) || 0;

      createdEnquiry = enquiryService.createEnquiry(tenantId, {
        phone: phone || `910000${String(contact.id || Date.now()).slice(-6)}`,
        guest_name: guestName,
        email,
        check_in: String(checkIn).slice(0, 10),
        check_out: String(checkOut).slice(0, 10),
        adults,
        children,
        rooms_requested: Number(answers.rooms_requested || answers.rooms || 1) || 1,
        room_preference: answers.room_preference || answers.room_type || answers.product || null,
        preferences: answers,
        status: initialStatus,
        notes: resolvedNotes,
        source_channel: trig.formId ? "FORM" : "WORKFLOW",
        utm_source: attribution.utm_source || contact.utm_source || null,
        utm_medium: attribution.utm_medium || contact.utm_medium || null,
        utm_campaign: attribution.utm_campaign || contact.utm_campaign || null,
        utm_content: attribution.utm_content || contact.utm_content || null,
        cta_id: attribution.cta_id || contact.cta_id || null,
        referrer_url: attribution.referrer_url || contact.referrer_url || null,
        form_submission_id: trig.submissionId || null
      }, "workflow");

      if (trig.workflowOutcome && createdEnquiry?.id) {
        trig.workflowOutcome.createdEnquiryId = createdEnquiry.id;
      }
    }

    if (mode === "CRM_RECORD" || mode === "BOTH") {
      createdCrmRecord = crmPipelineService.createRecord({
        tenantId,
        pipelineId: nodeConfig.pipelineId ? Number(nodeConfig.pipelineId) : (trig.defaultPipelineId || null),
        contactPhone: phone || "",
        contactName: guestName,
        contactEmail: email,
        stageKey: nodeConfig.stageKey || "NEW",
        leadScore: Number(answers.lead_score || 10),
        dealValue: Number(answers.budget || answers.deal_value || 0) || 0,
        tags: contact.tags || [],
        customAttributes: answers,
        notes: resolvedNotes,
        utm_source: attribution.utm_source || null,
        utm_medium: attribution.utm_medium || null,
        utm_campaign: attribution.utm_campaign || null,
        utm_content: attribution.utm_content || null,
        cta_id: attribution.cta_id || null,
        referrer_url: attribution.referrer_url || null,
        userId: "workflow"
      });
    }

    return {
      outputPort: "main",
      data: sanitizeEnvelopeValue({
        enquiry: createdEnquiry,
        enquiryId: createdEnquiry?.id || null,
        crmRecord: createdCrmRecord,
        crmRecordId: createdCrmRecord?.id || null
      }),
      varsPatch: {
        enquiryId: createdEnquiry?.id || envelope.$vars?.enquiryId || null,
        crmRecordId: createdCrmRecord?.id || envelope.$vars?.crmRecordId || null
      }
    };
  }
};

const CREATE_TASK_NODE = {
  type: "CREATE_TASK",
  label: "Create Follow-up Task",
  category: "ACTION",
  inputs: ["main"],
  outputs: ["main", "error"],
  propertiesSchema: [
    { key: "title", label: "Task Title", type: "text", defaultValue: "Follow up on new lead", expressionEnabled: true },
    { key: "description", label: "Task Description", type: "textarea", expressionEnabled: true },
    { key: "priority", label: "Priority", type: "select", defaultValue: "HIGH", options: ["LOW", "NORMAL", "HIGH", "URGENT"] },
    { key: "assignedTo", label: "Assign User ID (Optional)", type: "text", expressionEnabled: true },
    { key: "dueInMinutes", label: "Due In Minutes", type: "number", defaultValue: 60 }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const tenantId = Number(ctx.tenantId || 1);
    const envelope = ctx.envelope || {};
    const trig = envelope.$trigger || {};
    const title = String(await resolveTemplateOrValue(nodeConfig.title || "Follow up with customer", envelope, { preserveType: false })).trim();
    const description = nodeConfig.description
      ? String(await resolveTemplateOrValue(nodeConfig.description, envelope, { preserveType: false })).trim()
      : null;
    const assignedTo = nodeConfig.assignedTo
      ? String(await resolveTemplateOrValue(nodeConfig.assignedTo, envelope, { preserveType: false })).trim() || null
      : (envelope.$vars?.assigned_owner_id || null);

    const dueMins = Number(nodeConfig.dueInMinutes || 0);
    const dueAt = dueMins > 0
      ? new Date(Date.now() + dueMins * 60000).toISOString().slice(0, 19).replace("T", " ")
      : null;

    const enquiryId = envelope.$vars?.enquiryId || inputData?.enquiryId || trig.workflowOutcome?.createdEnquiryId || null;
    const contactId = trig.contactId || envelope.$vars?.contact_id || null;

    const task = contactCrmService.createTask(tenantId, {
      title,
      description,
      contact_id: contactId,
      enquiry_id: enquiryId,
      assigned_to: assignedTo,
      priority: nodeConfig.priority || "NORMAL",
      due_at: dueAt
    }, "workflow");

    if (trig.workflowOutcome && Array.isArray(trig.workflowOutcome.createdTaskIds) && task?.id) {
      trig.workflowOutcome.createdTaskIds.push(task.id);
    }

    return {
      outputPort: "main",
      data: sanitizeEnvelopeValue({ task, taskId: task?.id || null }),
      varsPatch: { lastTaskId: task?.id || null }
    };
  }
};

const ASSIGN_OWNER_NODE = {
  type: "ASSIGN_OWNER",
  label: "Assign Team Owner",
  category: "ACTION",
  inputs: ["main"],
  outputs: ["main", "error"],
  propertiesSchema: [
    { key: "mode", label: "Assignment Mode", type: "select", defaultValue: "ROUND_ROBIN", options: ["ROUND_ROBIN", "SPECIFIC"] },
    { key: "userId", label: "Specific User ID (when SPECIFIC)", type: "text", expressionEnabled: true },
    { key: "roles", label: "Eligible Roles (comma-separated)", type: "text", defaultValue: "AGENT,MANAGER" }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const tenantId = Number(ctx.tenantId || 1);
    const envelope = ctx.envelope || {};
    const trig = envelope.$trigger || {};
    const mode = String(nodeConfig.mode || (nodeConfig.userId ? "SPECIFIC" : "ROUND_ROBIN")).toUpperCase();

    let chosenUser = null;
    if (mode === "SPECIFIC" && nodeConfig.userId) {
      const targetUid = String(await resolveTemplateOrValue(nodeConfig.userId, envelope, { preserveType: false })).trim();
      chosenUser = db.prepare(`
        SELECT u.id, u.name, u.email, COALESCE(m.role, u.role) AS workspace_role
        FROM users u
        LEFT JOIN tenant_user_memberships m ON m.user_id = u.id AND m.tenant_id = ?
        WHERE u.id = ? AND (u.tenant_id = ? OR m.tenant_id = ?) AND COALESCE(u.delete_status, 0) = 0 AND u.status = 'ACTIVE'
        LIMIT 1
      `).get(tenantId, targetUid, tenantId, tenantId);
    }

    if (!chosenUser) {
      const roleTokens = String(nodeConfig.roles || "AGENT,MANAGER,USER")
        .split(",")
        .map((r) => r.trim().toUpperCase())
        .filter(Boolean);
      const roleSet = new Set(roleTokens);

      const candidates = db.prepare(`
        SELECT u.id, u.name, u.email,
               COALESCE(m.role, CASE WHEN u.role = 'ADMIN' THEN 'OWNER' ELSE 'AGENT' END) AS workspace_role
        FROM users u
        LEFT JOIN tenant_user_memberships m ON m.user_id = u.id AND m.tenant_id = ?
        WHERE (u.tenant_id = ? OR m.tenant_id = ?)
          AND COALESCE(u.delete_status, 0) = 0
          AND COALESCE(u.active_status, 1) = 1
          AND u.status = 'ACTIVE'
        ORDER BY u.created_at ASC, u.id ASC
      `).all(tenantId, tenantId, tenantId);

      const pool = candidates.filter((c) => roleSet.has(String(c.workspace_role || "").toUpperCase()));
      const finalPool = pool.length > 0 ? pool : candidates;
      if (finalPool.length === 0) {
        throw new Error("No active workspace team members found for owner assignment.");
      }

      // Atomic round-robin index persisted in tenant_settings
      const settingKey = "crm_round_robin_cursor";
      const prevRow = db.prepare("SELECT setting_value FROM tenant_settings WHERE tenant_id = ? AND setting_key = ?").get(tenantId, settingKey);
      const nextIdx = (Number(prevRow?.setting_value || -1) + 1) % finalPool.length;
      chosenUser = finalPool[nextIdx];
      db.prepare(`
        INSERT INTO tenant_settings (tenant_id, setting_key, setting_value)
        VALUES (?, ?, ?)
        ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = CURRENT_TIMESTAMP
      `).run(tenantId, settingKey, String(nextIdx));
    }

    const enquiryId = envelope.$vars?.enquiryId || inputData?.enquiryId || trig.workflowOutcome?.createdEnquiryId || null;
    const crmRecordId = envelope.$vars?.crmRecordId || inputData?.crmRecordId || null;
    const taskId = envelope.$vars?.lastTaskId || inputData?.taskId || null;

    if (enquiryId) {
      db.prepare("UPDATE booking_enquiries SET assigned_to = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?")
        .run(chosenUser.id, enquiryId, tenantId);
    }
    if (crmRecordId) {
      db.prepare("UPDATE crm_records SET assigned_user_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?")
        .run(chosenUser.id, crmRecordId, tenantId);
    }
    if (taskId) {
      db.prepare("UPDATE crm_tasks SET assigned_to = ?, updated_at = UTC_TIMESTAMP() WHERE id = ? AND tenant_id = ?")
        .run(chosenUser.id, taskId, tenantId);
    }
    if (trig.workflowOutcome) {
      trig.workflowOutcome.assignedOwnerId = chosenUser.id;
      trig.workflowOutcome.assignedOwnerName = chosenUser.name;
    }

    return {
      outputPort: "main",
      data: sanitizeEnvelopeValue({
        assignedOwnerId: chosenUser.id,
        assignedOwnerName: chosenUser.name,
        assignedOwnerEmail: chosenUser.email,
        workspaceRole: chosenUser.workspace_role,
        enquiryId,
        crmRecordId,
        taskId
      }),
      varsPatch: {
        assigned_owner_id: chosenUser.id,
        assigned_owner_name: chosenUser.name
      }
    };
  }
};

const NOTIFY_TEAM_NODE = {
  type: "NOTIFY_TEAM",
  label: "Notify Team",
  category: "ACTION",
  inputs: ["main"],
  outputs: ["main", "error"],
  propertiesSchema: [
    { key: "title", label: "Notification Title", type: "text", defaultValue: "New Lead Assigned", expressionEnabled: true },
    { key: "message", label: "Notification Message", type: "textarea", placeholder: "Lead from {{ $trigger.contact.name || $trigger.phone }}", expressionEnabled: true },
    { key: "userId", label: "Specific Recipient User ID (Blank = All / Owner)", type: "text", expressionEnabled: true },
    { key: "sendEmail", label: "Also Send Email Alert", type: "boolean", defaultValue: false },
    { key: "emailTo", label: "Override Alert Email", type: "text", expressionEnabled: true }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const tenantId = Number(ctx.tenantId || 1);
    const envelope = ctx.envelope || {};
    const trig = envelope.$trigger || {};
    const title = String(await resolveTemplateOrValue(nodeConfig.title || "Team Alert", envelope, { preserveType: false })).trim();
    const message = String(await resolveTemplateOrValue(nodeConfig.message || "A new customer activity requires attention.", envelope, { preserveType: false })).trim();
    const targetUserId = nodeConfig.userId
      ? String(await resolveTemplateOrValue(nodeConfig.userId, envelope, { preserveType: false })).trim() || null
      : (envelope.$vars?.assigned_owner_id || null);

    const notification = contactCrmService.createNotification(tenantId, {
      userId: targetUserId,
      title,
      message,
      channel: nodeConfig.sendEmail ? "EMAIL" : "IN_APP",
      entityType: envelope.$vars?.enquiryId ? "ENQUIRY" : (trig.formId ? "FORM_SUBMISSION" : "WORKFLOW"),
      entityId: envelope.$vars?.enquiryId || trig.submissionId || ctx.executionId || null
    });

    if (nodeConfig.sendEmail && !ctx.isSimulation) {
      const emailTo = nodeConfig.emailTo
        ? String(await resolveTemplateOrValue(nodeConfig.emailTo, envelope, { preserveType: false })).trim()
        : null;
      if (emailTo) {
        try {
          await emailNotificationService.dispatchEmailJob({
            tenantId,
            to: emailTo,
            subject: title,
            text: message
          });
        } catch (_) {}
      }
    }

    return {
      outputPort: "main",
      data: sanitizeEnvelopeValue({ notification, notificationId: notification?.id || null })
    };
  }
};

const SCHEDULE_FOLLOWUP_NODE = {
  type: "SCHEDULE_FOLLOWUP",
  label: "Schedule WhatsApp Follow-Up",
  category: "ACTION",
  inputs: ["main"],
  outputs: ["main", "error"],
  propertiesSchema: [
    { key: "delayMinutes", label: "Delay (Minutes)", type: "number", defaultValue: 60 },
    { key: "to", label: "Recipient Phone (E.164)", type: "text", placeholder: "{{ $trigger.phone || $trigger.contact.phone_e164 }}", expressionEnabled: true },
    { key: "templateName", label: "Approved Template Name (if outside 24h window)", type: "text", expressionEnabled: true },
    { key: "templateLanguage", label: "Template Language", type: "text", defaultValue: "en" },
    { key: "messageBody", label: "Message Text (within 24h window)", type: "textarea", expressionEnabled: true }
  ],
  async execute(ctx, inputData = {}, nodeConfig = {}) {
    const tenantId = Number(ctx.tenantId || 1);
    const envelope = ctx.envelope || {};
    const trig = envelope.$trigger || {};
    const delayMinutes = Math.max(0, Number(nodeConfig.delayMinutes ?? 60));
    const toRaw = nodeConfig.to || trig.contact?.phone_e164 || trig.answers?.phone || trig.phone || envelope.$vars?.sender_phone || "";
    const to = String(await resolveTemplateOrValue(toRaw, envelope, { preserveType: false })).replace(/\D/g, "");
    if (!to) {
      throw new Error("SCHEDULE_FOLLOWUP requires a recipient phone number.");
    }
    const templateName = nodeConfig.templateName
      ? String(await resolveTemplateOrValue(nodeConfig.templateName, envelope, { preserveType: false })).trim()
      : null;
    const messageBody = nodeConfig.messageBody
      ? String(await resolveTemplateOrValue(nodeConfig.messageBody, envelope, { preserveType: false })).trim()
      : null;
    const contactId = trig.contactId || envelope.$vars?.contact_id || null;
    const enquiryId = envelope.$vars?.enquiryId || trig.workflowOutcome?.createdEnquiryId || null;

    if (contactCrmService.isContactOptedOut(tenantId, { contactId, phone: to, channel: "WHATSAPP" })) {
      return {
        outputPort: "main",
        data: { skipped: true, reason: "CONTACT_OPTED_OUT", phone: to }
      };
    }

    const delaySeconds = Math.round(delayMinutes * 60);
    const runAt = new Date(Date.now() + delaySeconds * 1000);
    const jobRes = jobQueueService.enqueueJob({
      tenantId,
      queueName: "default",
      jobType: "FOLLOWUP_SCHEDULED_SEND",
      runAt,
      idempotencyKey: `followup_${tenantId}_${ctx.executionId || Date.now()}_${ctx.nodeId || "node"}_${to}`,
      payload: {
        tenantId,
        contactId,
        enquiryId,
        phone: to,
        phoneNumberId: ctx.phoneNumberId || null,
        templateName,
        templateLanguage: nodeConfig.templateLanguage || "en",
        messageBody,
        isSimulation: Boolean(ctx.isSimulation)
      }
    });

    return {
      outputPort: "main",
      data: sanitizeEnvelopeValue({
        scheduled: true,
        jobId: jobRes?.jobId || null,
        phone: to,
        delayMinutes
      })
    };
  }
};

const __exported = {
  CORE_NODES: [
    TRIGGER_WEBHOOK,
    TRIGGER_EVENT,
    TRIGGER_CRON,
    FORM_SUBMITTED_NODE,
    IF_NODE,
    SWITCH_NODE,
    WAIT_DELAY_NODE,
    SET_TRANSFORM_NODE,
    SUB_FLOW_NODE,
    HTTP_REQUEST_NODE,
    UNIFIED_QUOTE_NODE,
    SEND_EMAIL_NODE,
    SEND_WHATSAPP_NODE,
    CREATE_LEAD_OR_ENQUIRY_NODE,
    CREATE_TASK_NODE,
    ASSIGN_OWNER_NODE,
    NOTIFY_TEAM_NODE,
    SCHEDULE_FOLLOWUP_NODE
  ],
  evaluateConditionRule,
  normalizeKeyValueEntries
};
export const CORE_NODES = __exported.CORE_NODES;
export { evaluateConditionRule, normalizeKeyValueEntries };
export default __exported;