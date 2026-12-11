/**
 * Hardened Outbound SSRF & Safe Fetch Utility (`SafeUrlResolver`)
 * Enforces HTTPS-only defaults, credential/port blocking, IPv4/IPv6/hex/octal/decimal obfuscation checks,
 * pre-connect DNS resolution pinning against private/loopback/cloud-metadata IPs,
 * manual redirect hop re-validation (max 5), bounded stream size (2MB), and strict header sanitization.
 */
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

const DEFAULT_TIMEOUT_MS = 10000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024; // 2MB
const DEFAULT_MAX_REDIRECTS = 5;
const MAX_CONCURRENT_REQUESTS = 4;

let activeRequests = 0;
const waitQueue = [];

async function acquireConcurrencySlot() {
  if (activeRequests < MAX_CONCURRENT_REQUESTS) {
    activeRequests += 1;
    return;
  }
  await new Promise((resolve) => waitQueue.push(resolve));
  activeRequests += 1;
}

function releaseConcurrencySlot() {
  activeRequests = Math.max(0, activeRequests - 1);
  if (waitQueue.length > 0) {
    const next = waitQueue.shift();
    next();
  }
}

function makeUrlError(message, code = "SSRF_BLOCKED", statusCode = 400) {
  const err = new Error(message);
  err.code = code;
  err.statusCode = statusCode;
  return err;
}

export function normalizeIpString(rawIp) {
  const ip = String(rawIp || "").toLowerCase().trim().replace(/^\[|\]$/g, "").split("%")[0];
  if (ip.startsWith("::ffff:")) {
    const rest = ip.slice(7);
    if (net.isIPv4(rest)) return rest;
    // Handle compressed/hex IPv4-mapped IPv6 e.g. ::ffff:7f00:1 or ::ffff:7f00:0001
    const hexMatch = rest.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
  }
  return ip;
}

export function checkIpBlockedReason(rawIp) {
  const ip = normalizeIpString(rawIp);
  if (!ip) return "Empty or missing target IP address.";

  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return "Invalid IPv4 address.";
    }
    const [a, b] = parts;
    if (a === 127 || a === 0) return "Loopback and local IPv4 addresses are blocked.";
    if (a === 169 && b === 254) return "Cloud metadata and link-local addresses (169.254.0.0/16) are blocked.";
    if (a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)) {
      return "Private RFC1918 IPv4 addresses are blocked.";
    }
    if (a === 100 && b >= 64 && b <= 127) {
      return "Shared CGNAT IPv4 addresses (100.64.0.0/10) are blocked.";
    }
    if (a >= 224) {
      return "Multicast and reserved IPv4 addresses are blocked.";
    }
    return null;
  }

  if (net.isIPv6(ip)) {
    if (ip === "::1" || ip === "::" || /^0+:0+:0+:0+:0+:0+:0+:[01]$/.test(ip)) {
      return "IPv6 loopback/unspecified addresses are blocked.";
    }
    if (ip.startsWith("fe80:") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) {
      return "IPv6 link-local addresses are blocked.";
    }
    if (/^f[cd][0-9a-f]{0,2}:/i.test(ip)) {
      return "IPv6 Unique Local Addresses (fc00::/7) are blocked.";
    }
    if (ip.startsWith("::ffff:")) {
      return "IPv4-mapped IPv6 addresses are blocked.";
    }
    return null;
  }

  return "Unrecognized IP address format.";
}

/**
 * Synchronous structural & host validation against SSRF vectors.
 */
export function assertUrlSafeSync(urlStr, { allowHttp = false, allowedPorts = null } = {}) {
  const raw = String(urlStr || "").trim();
  if (!raw) throw makeUrlError("Target URL is required.", "INVALID_URL", 400);

  let parsed;
  try {
    parsed = new URL(raw);
  } catch (_) {
    throw makeUrlError(`Invalid URL format: '${raw.slice(0, 120)}'.`, "INVALID_URL", 400);
  }

  const allowedProtos = allowHttp ? ["https:", "http:"] : ["https:"];
  if (!allowedProtos.includes(parsed.protocol)) {
    throw makeUrlError(
      `Disallowed URL scheme '${parsed.protocol}'. Only HTTPS${allowHttp ? "/HTTP" : ""} URLs are permitted.`,
      "PROTOCOL_BLOCKED",
      400
    );
  }

  if (parsed.username || parsed.password) {
    throw makeUrlError("URLs containing embedded username or password credentials are prohibited.", "SSRF_BLOCKED", 400);
  }

  const allowedPortSet = Array.isArray(allowedPorts)
    ? new Set(allowedPorts.map(String))
    : new Set(allowHttp ? ["", "443", "80"] : ["", "443"]);
  if (!allowedPortSet.has(parsed.port || "")) {
    throw makeUrlError(`Disallowed target port '${parsed.port}'. Only standard HTTPS/HTTP ports are permitted.`, "SSRF_BLOCKED", 400);
  }

  const host = (parsed.hostname || "").toLowerCase().trim().replace(/^\[|\]$/g, "");
  if (!host) throw makeUrlError("URL hostname is empty.", "INVALID_URL", 400);

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localdomain") ||
    host === "metadata.google.internal" ||
    host === "metadata" ||
    host.startsWith("169.254.")
  ) {
    throw makeUrlError(`Access to local/internal hostname '${host}' is blocked by SSRF policy.`, "SSRF_BLOCKED", 400);
  }

  // Integer / hex / octal obfuscated IPv4 literals (e.g., 2130706433, 0x7f000001, 0177.0.0.1)
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host) || /^0[0-7]+(\.|$)/.test(host)) {
    throw makeUrlError("Obfuscated integer/hex/octal IPv4 hostnames are blocked.", "SSRF_BLOCKED", 400);
  }

  if (net.isIP(host)) {
    const reason = checkIpBlockedReason(host);
    if (reason) throw makeUrlError(reason, "SSRF_BLOCKED", 400);
  }

  return parsed;
}

/**
 * Resolves DNS A/AAAA records cleanly and ensures ALL resolved IPs are public routable addresses.
 */
export async function resolveAndPinHost(urlStr, {
  allowHttp = false,
  allowedPorts = null,
  dnsLookupFn = dns.promises.lookup
} = {}) {
  const parsed = assertUrlSafeSync(urlStr, { allowHttp, allowedPorts });
  const host = (parsed.hostname || "").toLowerCase().trim().replace(/^\[|\]$/g, "");

  if (net.isIP(host)) {
    const reason = checkIpBlockedReason(host);
    if (reason) throw makeUrlError(reason, "SSRF_BLOCKED", 400);
    return { parsed, host, pinnedIp: host, family: net.isIPv6(host) ? 6 : 4 };
  }

  let records;
  try {
    records = await dnsLookupFn(host, { all: true });
  } catch (err) {
    throw makeUrlError(`DNS lookup failed for '${host}': ${err.code || err.message}`, "DNS_RESOLUTION_FAILED", 400);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw makeUrlError(`DNS resolution returned zero addresses for '${host}'.`, "DNS_RESOLUTION_FAILED", 400);
  }

  for (const rec of records) {
    const reason = checkIpBlockedReason(rec.address);
    if (reason) {
      throw makeUrlError(`Blocked DNS target '${host}' -> '${rec.address}': ${reason}`, "SSRF_BLOCKED", 400);
    }
  }

  return {
    parsed,
    host,
    pinnedIp: records[0].address,
    family: records[0].family || (net.isIPv6(records[0].address) ? 6 : 4)
  };
}

function executePinnedNodeRequest(parsedUrl, {
  method = "GET",
  headers = {},
  body = null,
  pinnedIp,
  family = 4,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxBytes = DEFAULT_MAX_BYTES
}) {
  return new Promise((resolve, reject) => {
    const mod = parsedUrl.protocol === "http:" ? http : https;
    let settled = false;
    const done = (fn, arg) => {
      if (settled) return;
      settled = true;
      fn(arg);
    };

    const req = mod.request(
      {
        protocol: parsedUrl.protocol,
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (parsedUrl.protocol === "http:" ? 80 : 443),
        path: `${parsedUrl.pathname || "/"}${parsedUrl.search || ""}`,
        method,
        headers,
        servername: net.isIP(parsedUrl.hostname) ? undefined : parsedUrl.hostname,
        lookup: (_h, _opts, cb) => cb(null, pinnedIp, family),
        timeout: timeoutMs
      },
      (res) => {
        const chunks = [];
        let receivedBytes = 0;

        res.on("data", (chunk) => {
          receivedBytes += chunk.length;
          if (receivedBytes > maxBytes) {
            req.destroy();
            done(reject, makeUrlError(`Response size exceeded maximum limit of ${maxBytes} bytes.`, "RESPONSE_TOO_LARGE", 413));
            return;
          }
          chunks.push(chunk);
        });

        res.on("end", () => {
          const outHeaders = {};
          for (const [k, v] of Object.entries(res.headers || {})) {
            outHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v);
          }
          done(resolve, {
            status: Number(res.statusCode || 0),
            headers: outHeaders,
            bodyBuffer: Buffer.concat(chunks),
            bodyText: Buffer.concat(chunks).toString("utf8")
          });
        });

        res.on("error", (err) => {
          done(reject, makeUrlError(`Response stream error: ${err.message}`, "FETCH_FAILED", 502));
        });
      }
    );

    req.on("timeout", () => {
      req.destroy();
      done(reject, makeUrlError(`Request to '${parsedUrl.hostname}' timed out after ${timeoutMs}ms.`, "FETCH_TIMEOUT", 504));
    });

    req.on("error", (err) => {
      done(reject, makeUrlError(`Connection failed for '${parsedUrl.hostname}': ${err.message}`, "FETCH_FAILED", 502));
    });

    if (body !== null && body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}

function sanitizeOutboundHeaders(inputHeaders = {}, { stripSensitive = true } = {}) {
  const clean = {};
  for (const [k, v] of Object.entries(inputHeaders || {})) {
    const lk = k.toLowerCase();
    if (stripSensitive && ["cookie", "authorization", "x-auth-token"].includes(lk)) continue;
    clean[k] = v;
  }
  if (!clean["user-agent"] && !clean["User-Agent"]) {
    clean["User-Agent"] = "SurvyaOnboardingBot/1.0 (+https://survya.flex-us.in)";
  }
  return clean;
}

/**
 * Performs a hardened outbound HTTP/HTTPS request with pre-flight SSRF/DNS validation,
 * manual redirect hop re-validation (max 5), timeout enforcement, and max byte capping.
 */
export async function safeFetch(urlStr, {
  method = "GET",
  headers = {},
  body = null,
  allowHttp = false,
  allowedPorts = null,
  maxRedirects = DEFAULT_MAX_REDIRECTS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxBytes = DEFAULT_MAX_BYTES,
  stripSensitiveHeaders = true,
  allowedRedirectHosts = null,
  dnsLookupFn = dns.promises.lookup,
  fetchImpl = null
} = {}) {
  await acquireConcurrencySlot();
  try {
    let currentUrl = String(urlStr || "").trim();
    const redirectChain = [];
    const safeHeaders = sanitizeOutboundHeaders(headers, { stripSensitive: stripSensitiveHeaders });

    for (let hop = 0; hop <= maxRedirects; hop++) {
      const pinned = await resolveAndPinHost(currentUrl, { allowHttp, allowedPorts, dnsLookupFn });
      let response;

      if (typeof fetchImpl === "function") {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const r = await fetchImpl(currentUrl, {
            method,
            headers: safeHeaders,
            body,
            redirect: "manual",
            signal: controller.signal,
            pinnedIp: pinned.pinnedIp
          });
          const rawBuf = Buffer.from(await r.arrayBuffer());
          if (rawBuf.length > maxBytes) {
            throw makeUrlError(`Response exceeded ${maxBytes} bytes.`, "RESPONSE_TOO_LARGE", 413);
          }
          const outHdr = {};
          if (r.headers && typeof r.headers.forEach === "function") {
            r.headers.forEach((v, k) => { outHdr[k.toLowerCase()] = v; });
          } else if (r.headers && typeof r.headers === "object") {
            for (const [k, v] of Object.entries(r.headers)) outHdr[k.toLowerCase()] = String(v);
          }
          response = {
            status: Number(r.status || 200),
            headers: outHdr,
            bodyBuffer: rawBuf,
            bodyText: rawBuf.toString("utf8")
          };
        } catch (err) {
          if (err?.name === "AbortError") {
            throw makeUrlError(`Request timed out after ${timeoutMs}ms.`, "FETCH_TIMEOUT", 504);
          }
          if (err?.code && err?.statusCode) throw err;
          throw makeUrlError(`Fetch failed: ${err?.message || "Unknown network error"}`, "FETCH_FAILED", 502);
        } finally {
          clearTimeout(timer);
        }
      } else {
        response = await executePinnedNodeRequest(pinned.parsed, {
          method,
          headers: safeHeaders,
          body,
          pinnedIp: pinned.pinnedIp,
          family: pinned.family,
          timeoutMs,
          maxBytes
        });
      }

      const isRedirect = response.status >= 300 && response.status < 400 && response.headers.location;
      if (!isRedirect) {
        return {
          finalUrl: currentUrl,
          pinnedIp: pinned.pinnedIp,
          redirectChain,
          status: response.status,
          headers: response.headers,
          bodyBuffer: response.bodyBuffer,
          bodyText: response.bodyText
        };
      }

      if (hop === maxRedirects) {
        throw makeUrlError(`Too many HTTP redirects (exceeded ${maxRedirects} hops).`, "TOO_MANY_REDIRECTS", 400);
      }

      const nextUrl = new URL(response.headers.location, currentUrl).toString();
      if (Array.isArray(allowedRedirectHosts) && allowedRedirectHosts.length > 0) {
        const nextParsed = assertUrlSafeSync(nextUrl, { allowHttp, allowedPorts });
        const nextHost = nextParsed.hostname.toLowerCase();
        const allowedMatch = allowedRedirectHosts.some((h) => nextHost === h || nextHost.endsWith(`.${h}`));
        if (!allowedMatch) {
          throw makeUrlError(`Redirect target host '${nextHost}' is outside allowed discovery hosts.`, "REDIRECT_HOST_DISALLOWED", 400);
        }
      }
      redirectChain.push({ from: currentUrl, to: nextUrl, status: response.status });
      currentUrl = nextUrl;
    }

    throw makeUrlError(`Too many HTTP redirects (exceeded ${maxRedirects} hops).`, "TOO_MANY_REDIRECTS", 400);
  } finally {
    releaseConcurrencySlot();
  }
}

export default {
  normalizeIpString,
  checkIpBlockedReason,
  assertUrlSafeSync,
  resolveAndPinHost,
  safeFetch
};
