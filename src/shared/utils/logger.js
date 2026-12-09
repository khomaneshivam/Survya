import crypto from "node:crypto";

const SENSITIVE_KEY_PATTERN = /(password|passphrase|secret|token|authorization|api_?key|cookie|credential)/i;
const LEVEL_WEIGHT = { debug: 10, info: 20, warn: 30, error: 40 };

function sanitizeLogMeta(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 4) return "[Truncated]";
  if (Array.isArray(value)) return value.slice(0, 25).map((item) => sanitizeLogMeta(item, depth + 1));
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeLogMeta(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function shouldEmitStructured() {
  if (process.env.LOG_STRUCTURED === "false") return false;
  if (process.env.LOG_STRUCTURED === "true") return true;
  return process.env.NODE_ENV === "production";
}

/**
 * Lightweight structured logger with correlation ID support and secret redaction.
 */
export function logEvent(level, event, meta = {}) {
  const normalizedLevel = String(level || "info").toLowerCase();
  const minLevel = String(process.env.LOG_LEVEL || "info").toLowerCase();
  const safeMeta = sanitizeLogMeta(meta);
  const entry = {
    ts: new Date().toISOString(),
    level: normalizedLevel,
    event,
    ...safeMeta
  };
  if (shouldEmitStructured() && (LEVEL_WEIGHT[normalizedLevel] || 20) >= (LEVEL_WEIGHT[minLevel] || 20)) {
    const line = JSON.stringify(entry);
    if (entry.level === "error") console.error(line);
    else if (entry.level === "warn") console.warn(line);
    else console.log(line);
  }
  return entry;
}

/**
 * Express middleware attaching deterministic/incoming x-request-id correlation header
 * and recording structured API latency telemetry when LOG_STRUCTURED=true or production.
 */
export function correlationMiddleware(req, res, next) {
  const incoming = req.headers["x-request-id"];
  const requestId = (incoming && String(incoming).trim()) || crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("X-Request-Id", requestId);

  const startedAt = process.hrtime.bigint();
  res.on("finish", () => {
    if (!shouldEmitStructured()) return;
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const lvl = res.statusCode >= 500 ? "error" : (res.statusCode >= 400 ? "warn" : "info");
    logEvent(lvl, "http_request", {
      requestId,
      tenantId: req.user?.tenant_id ? Number(req.user.tenant_id) : null,
      method: req.method,
      path: req.originalUrl || req.url,
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100
    });
  });

  next();
}

export default {
  logEvent,
  correlationMiddleware
};
