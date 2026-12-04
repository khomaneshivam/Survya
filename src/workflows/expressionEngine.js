/**
 * Sandboxed Workflow Expression Engine (powered by jexl)
 * Zero eval() / new Function().
 * Evaluates {{ ... }} tokens against { $trigger, $node, $vars, $tenant }.
 */

const BLOCKED_IDENTIFIERS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
  "process",
  "global",
  "globalThis",
  "require",
  "module",
  "exports",
  "Function",
  "eval"
]);

const DANGEROUS_EXPR_PATTERN = /(?:^|[^\w$])(__proto__|constructor|prototype|__defineGetter__|__defineSetter__|__lookupGetter__|__lookupSetter__|process|globalThis|require)(?:$|[^\w$])/;

let cachedJexlInstance = null;

/**
 * Normalizes a node title or explicit key into a predictable identifier for $node.<nodeKey>.
 */
function sanitizeNodeKey(rawKey, fallbackId = "node") {
  const base = String(rawKey || fallbackId || "node")
    .trim()
    .replace(/[^a-zA-Z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return base || String(fallbackId || "node");
}

/**
 * Deeply clones an arbitrary JS value into plain objects/arrays with null/clean keys,
 * stripping __proto__, constructor, and prototype keys recursively.
 */
function sanitizeEnvelopeValue(value, depth = 0, seen = new WeakSet()) {
  if (depth > 16) return "[MaxDepth]";
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === "string" || t === "number" || t === "boolean") return value;
  if (t === "bigint") return value.toString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (t === "function" || t === "symbol") return undefined;

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeEnvelopeValue(item, depth + 1, seen));
  }

  if (t === "object") {
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    const clean = {};
    for (const key of Object.keys(value)) {
      if (BLOCKED_IDENTIFIERS.has(key)) continue;
      const cleanVal = sanitizeEnvelopeValue(value[key], depth + 1, seen);
      if (cleanVal !== undefined) {
        clean[key] = cleanVal;
      }
    }
    return clean;
  }

  return String(value);
}

/**
 * Lazily initializes and returns the configured singleton Jexl instance.
 */
function getJexlInstance() {
  if (cachedJexlInstance) return cachedJexlInstance;

  let JexlLib;
  try {
    JexlLib = require("jexl");
  } catch (err) {
    const missingErr = new Error("Expression dependency 'jexl' is not installed. Run 'npm install' before executing workflow expressions.");
    missingErr.code = "MISSING_JEXL_DEPENDENCY";
    throw missingErr;
  }

  const JexlCtor = JexlLib.Jexl || JexlLib.default?.Jexl;
  const instance = typeof JexlCtor === "function" ? new JexlCtor() : JexlLib;

  const transforms = {
    lower: (val) => (val === null || val === undefined ? "" : String(val).toLowerCase()),
    upper: (val) => (val === null || val === undefined ? "" : String(val).toUpperCase()),
    trim: (val) => (val === null || val === undefined ? "" : String(val).trim()),
    default: (val, fallback = "") => (val === null || val === undefined || val === "" ? fallback : val),
    round: (val, digits = 0) => {
      const num = Number(val);
      if (!Number.isFinite(num)) return 0;
      const factor = Math.pow(10, Math.max(0, Math.min(6, Number(digits) || 0)));
      return Math.round(num * factor) / factor;
    },
    floor: (val) => (Number.isFinite(Number(val)) ? Math.floor(Number(val)) : 0),
    ceil: (val) => (Number.isFinite(Number(val)) ? Math.ceil(Number(val)) : 0),
    abs: (val) => (Number.isFinite(Number(val)) ? Math.abs(Number(val)) : 0),
    number: (val, fallback = 0) => {
      const n = Number(val);
      return Number.isFinite(n) ? n : fallback;
    },
    string: (val) => (val === null || val === undefined ? "" : String(val)),
    bool: (val) => Boolean(val),
    length: (val) => {
      if (val === null || val === undefined) return 0;
      if (typeof val === "string" || Array.isArray(val)) return val.length;
      if (typeof val === "object") return Object.keys(val).length;
      return 0;
    },
    split: (val, sep = ",") => String(val ?? "").split(sep),
    join: (val, sep = ", ") => (Array.isArray(val) ? val.join(sep) : String(val ?? "")),
    replace: (val, search = "", rep = "") => String(val ?? "").split(String(search)).join(String(rep)),
    slice: (val, start = 0, end) => (typeof val === "string" || Array.isArray(val) ? val.slice(start, end) : val),
    includes: (val, target) => {
      if (Array.isArray(val)) return val.includes(target);
      return String(val ?? "").toLowerCase().includes(String(target ?? "").toLowerCase());
    },
    json: (val, spaces = 0) => JSON.stringify(val ?? null, null, Number(spaces) || 0),
    parseJson: (val, fallback = null) => {
      if (typeof val !== "string") return val ?? fallback;
      try {
        return sanitizeEnvelopeValue(JSON.parse(val));
      } catch (_) {
        return fallback;
      }
    },
    keys: (val) => (val && typeof val === "object" ? Object.keys(val) : []),
    values: (val) => (val && typeof val === "object" ? Object.values(val) : []),
    first: (val) => (Array.isArray(val) ? val[0] : undefined),
    last: (val) => (Array.isArray(val) ? val[val.length - 1] : undefined),
    dateAddHours: (val, hours = 0) => {
      const d = val ? new Date(val) : new Date();
      if (Number.isNaN(d.getTime())) return null;
      return new Date(d.getTime() + (Number(hours) || 0) * 3600 * 1000).toISOString();
    },
    dateAddDays: (val, days = 0) => {
      const d = val ? new Date(val) : new Date();
      if (Number.isNaN(d.getTime())) return null;
      return new Date(d.getTime() + (Number(days) || 0) * 86400 * 1000).toISOString();
    },
    nowIso: () => new Date().toISOString()
  };

  if (typeof instance.addTransform === "function") {
    for (const [name, fn] of Object.entries(transforms)) {
      instance.addTransform(name, fn);
    }
  }
  if (typeof instance.addFunction === "function") {
    for (const [name, fn] of Object.entries(transforms)) {
      instance.addFunction(name, fn);
    }
  }

  cachedJexlInstance = instance;
  return instance;
}

/**
 * Validates expression safety before handing off to JEXL.
 */
function assertSafeExpression(expr) {
  const source = String(expr || "").trim();
  if (!source) return source;
  if (source.length > 2000) {
    const err = new Error("Workflow expression exceeds maximum length (2000 chars).");
    err.code = "UNSAFE_EXPRESSION";
    throw err;
  }
  if (DANGEROUS_EXPR_PATTERN.test(source)) {
    const err = new Error("Expression references forbidden internal symbol or prototype property.");
    err.code = "UNSAFE_EXPRESSION";
    throw err;
  }
  return source;
}

/**
 * Builds the canonical execution envelope exposed to JEXL:
 *   $trigger, $node.<nodeKey>, $vars, $tenant
 * Optionally retains safe legacy top-level keys when migrating older templates.
 */
function buildExecutionEnvelope({
  trigger = {},
  nodeOutputs = {},
  nodeKeyAliases = {},
  vars = {},
  tenant = {},
  legacyContext = null
} = {}) {
  const safeTrigger = sanitizeEnvelopeValue(trigger || {});
  const safeVars = sanitizeEnvelopeValue(vars || {});
  const rawNodes = sanitizeEnvelopeValue(nodeOutputs || {});
  const mappedNodes = {};

  for (const [nodeId, output] of Object.entries(rawNodes)) {
    mappedNodes[nodeId] = output;
    const alias = nodeKeyAliases[nodeId];
    if (alias && !BLOCKED_IDENTIFIERS.has(alias)) {
      mappedNodes[alias] = output;
    }
  }

  // Strictly non-secret tenant metadata only
  const safeTenant = {
    id: Number(tenant?.id) || 1,
    name: String(tenant?.name || "Workspace"),
    slug: String(tenant?.slug || "workspace"),
    timezone: String(tenant?.timezone || "Asia/Kolkata"),
    currency: String(tenant?.currency || "INR")
  };

  const envelope = Object.create(null);

  if (legacyContext && typeof legacyContext === "object") {
    const safeLegacy = sanitizeEnvelopeValue(legacyContext);
    for (const [k, v] of Object.entries(safeLegacy)) {
      if (!BLOCKED_IDENTIFIERS.has(k) && !k.startsWith("$")) {
        envelope[k] = v;
      }
    }
  }

  envelope.$trigger = safeTrigger;
  envelope.$node = mappedNodes;
  envelope.$vars = safeVars;
  envelope.$tenant = safeTenant;

  // Non-dollar aliases for convenience when UI tools strip '$'
  envelope.trigger = safeTrigger;
  envelope.node = mappedNodes;
  envelope.vars = safeVars;
  envelope.tenant = safeTenant;

  return envelope;
}

/**
 * Evaluates a JEXL expression synchronously-free (async) against the structured envelope.
 */
async function evaluateExpression(expr, envelope = {}) {
  const cleanExpr = assertSafeExpression(expr);
  if (!cleanExpr) return undefined;

  const engine = getJexlInstance();
  const safeEnv =
    envelope && (Object.prototype.hasOwnProperty.call(envelope, "$trigger") || "$trigger" in envelope)
      ? envelope
      : buildExecutionEnvelope({ legacyContext: envelope, vars: envelope });

  return engine.eval(cleanExpr, safeEnv);
}

/**
 * Resolves {{ ... }} tokens in a string or structured JSON value.
 * - Single exact token "{{ $node.Quote.total }}" preserves its runtime JS type when preserveType=true.
 * - Compound strings "Hi {{ $trigger.name }}, ₹{{ $node.Quote.total }}" coerce tokens to string.
 */
async function resolveTemplateOrValue(input, envelope = {}, options = {}) {
  const { preserveType = true, undefinedAsEmpty = true } = options;

  if (input === null || input === undefined) return input;
  if (typeof input === "number" || typeof input === "boolean") return input;

  if (Array.isArray(input)) {
    const out = [];
    for (const item of input) {
      out.push(await resolveTemplateOrValue(item, envelope, options));
    }
    return out;
  }

  if (typeof input === "object") {
    return resolveConfigObject(input, envelope, options);
  }

  const raw = String(input);
  if (!raw.includes("{{")) return raw;

  // Exact single expression token -> preserve typed result when desired
  const singleMatch = raw.trim().match(/^\{\{([\s\S]+?)\}\}$/);
  if (singleMatch && preserveType && raw.trim().indexOf("{{", 2) === -1) {
    const val = await evaluateExpression(singleMatch[1], envelope);
    if (val === undefined && undefinedAsEmpty) return "";
    return val;
  }

  // Single-pass async string interpolation supporting multiple {{ ... }} spans
  // Rebuilds via slices so substituted values can never trigger nested {{ ... }} evaluation.
  const regex = /\{\{([\s\S]*?)\}\}/g;
  const parts = [];
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      parts.push(raw.slice(lastIndex, match.index));
    }
    const expr = match[1];
    let resolved;
    try {
      resolved = await evaluateExpression(expr, envelope);
    } catch (err) {
      if (err.code === "UNSAFE_EXPRESSION" || err.code === "MISSING_JEXL_DEPENDENCY") {
        throw err;
      }
      resolved = undefined;
    }
    const replacement =
      resolved === null || resolved === undefined
        ? (undefinedAsEmpty ? "" : String(resolved))
        : typeof resolved === "object"
          ? JSON.stringify(resolved)
          : String(resolved);
    parts.push(replacement);
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex === 0) return raw;
  if (lastIndex < raw.length) {
    parts.push(raw.slice(lastIndex));
  }

  return parts.join("");
}

/**
 * Deeply resolves expression tokens inside plain config objects (headers, query, JSON body, etc.).
 */
async function resolveConfigObject(obj, envelope = {}, options = {}) {
  if (obj === null || obj === undefined || typeof obj !== "object") {
    return resolveTemplateOrValue(obj, envelope, options);
  }
  if (Array.isArray(obj)) {
    const arr = [];
    for (const item of obj) {
      arr.push(await resolveConfigObject(item, envelope, options));
    }
    return arr;
  }
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (BLOCKED_IDENTIFIERS.has(k)) continue;
    const resolvedKey = typeof k === "string" && k.includes("{{")
      ? String(await resolveTemplateOrValue(k, envelope, { ...options, preserveType: false }))
      : k;
    if (BLOCKED_IDENTIFIERS.has(resolvedKey)) continue;
    out[resolvedKey] = await resolveConfigObject(v, envelope, options);
  }
  return out;
}

module.exports = {
  BLOCKED_IDENTIFIERS,
  sanitizeNodeKey,
  sanitizeEnvelopeValue,
  buildExecutionEnvelope,
  evaluateExpression,
  resolveTemplateOrValue,
  resolveConfigObject,
  assertSafeExpression
};
