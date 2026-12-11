// Enforce Indian Standard Time (IST) globally across all Node.js operations
process.env.TZ = "Asia/Kolkata";

import express from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import {
  config,
  db,
  initializeDatabase,
  closeAsyncPool,
  schedulerService,
  JobWorkerEngine,
  securityHeaders,
  correlationMiddleware,
  authenticateToken,
  getBuildInfo,
  apiLimiter,
  publicLimiter,
  masterRoutes,
  jobQueueRoutes,
  PROJECT_ROOT
} from "./src/shared/index.js";
import { bootstrapModules } from "./src/bootstrap.js";
import apiRoutes from "./src/routes/apiRoutes.js";
import {
  webhookController,
  metaWhatsAppService,
  downloadAndSaveInboundMedia,
  chatLinkService
} from "./src/modules/whatsapp/index.js";
import {
  flowController,
  workflowTriggerService,
  dagEngine,
  conversationFlowRoutes
} from "./src/modules/workflows/index.js";
import {
  inappExperienceRoutes,
  studioRoutes,
  publicInappRoutes,
  universalCatalogRoutes,
  universalFulfillmentRoutes,
  publicSsrService
} from "./src/modules/studio/index.js";
import {
  aiAssistantRoutes,
  publicUniversalFulfillmentRoutes,
  publicFormRoutes
} from "./src/modules/crm-inbox/index.js";

bootstrapModules();
if (process.env.NODE_ENV !== "test") {
  initializeDatabase();
}
// cors imported above
// path imported above
// fs imported above
// zlib imported above
// config imported above
// database initialized via bootstrapModules + initializeDatabase above
// schedulerService imported above
// JobWorkerEngine imported above
const webhookWorker = new JobWorkerEngine({ queueName: "webhook", pollIntervalMs: 1000 });
const defaultWorker = new JobWorkerEngine({ queueName: "default", pollIntervalMs: 3000 });
const maintenanceWorker = new JobWorkerEngine({ queueName: "maintenance", pollIntervalMs: 10000 });
// apiRoutes imported above
// webhookController imported above
// securityHeaders imported above
// correlationMiddleware imported above

const app = express();

// Disable X-Powered-By header to prevent fingerprinting
app.disable("x-powered-by");

// Apply enterprise HTTP security headers (OWASP compliant) & correlation request tracking
app.use(securityHeaders);
app.use(correlationMiddleware);

// Response compression middleware (gzip & brotli via built-in Node zlib)
app.use((req, res, next) => {
  // Never compress SSE streams, audio/video downloads, or incoming webhooks
  if (
    req.path.includes("/stream") ||
    req.path.includes("/events") ||
    req.path.startsWith("/webhook") ||
    req.path.startsWith("/api/webhook")
  ) {
    return next();
  }
  const acceptEncoding = req.headers["accept-encoding"] || "";
  const originalSend = res.send;
  res.send = function (body) {
    if (!body || res.headersSent) return originalSend.call(this, body);
    const isString = typeof body === "string";
    const isBuffer = Buffer.isBuffer(body);
    if (!isString && !isBuffer) return originalSend.call(this, body);

    const buffer = isBuffer ? body : Buffer.from(body);
    if (buffer.length < 1024) return originalSend.call(this, body);

    if (acceptEncoding.includes("br") && zlib.brotliCompressSync) {
      try {
        const compressed = zlib.brotliCompressSync(buffer);
        res.setHeader("Content-Encoding", "br");
        res.removeHeader("Content-Length");
        return originalSend.call(this, compressed);
      } catch (e) {}
    } else if (acceptEncoding.includes("gzip")) {
      try {
        const compressed = zlib.gzipSync(buffer);
        res.setHeader("Content-Encoding", "gzip");
        res.removeHeader("Content-Length");
        return originalSend.call(this, compressed);
      } catch (e) {}
    }
    return originalSend.call(this, body);
  };
  next();
});

// 1. CORS Configuration: In production, enforce trusted origin policy
function normalizeOrigin(originStr) {
  if (!originStr || typeof originStr !== "string") return "";
  const clean = originStr.trim().replace(/\/+$/, "");
  if (!clean) return "";
  try {
    const urlStr = clean.startsWith("http://") || clean.startsWith("https://") ? clean : `https://${clean}`;
    const parsed = new URL(urlStr);
    const port = parsed.port ? `:${parsed.port}` : "";
    return `${parsed.protocol}//${parsed.hostname}${port}`.toLowerCase();
  } catch (e) {
    return clean.toLowerCase();
  }
}

function buildAllowedOrigins() {
  const allowed = new Set();
  const rawSources = [
    config.CORS_ORIGIN,
    process.env.CORS_ORIGINS,
    process.env.CORS_ORIGIN,
    config.PUBLIC_APP_URL,
    process.env.PUBLIC_APP_URL
  ];

  for (const source of rawSources) {
    if (!source) continue;
    const parts = String(source).split(",");
    for (const part of parts) {
      const norm = normalizeOrigin(part);
      if (!norm) continue;
      allowed.add(norm);

      try {
        const parsed = new URL(norm);
        const host = parsed.hostname;
        const port = parsed.port ? `:${parsed.port}` : "";
        if (host.startsWith("www.")) {
          // Add apex domain: e.g. https://www.example.com -> https://example.com
          allowed.add(`${parsed.protocol}//${host.substring(4)}${port}`.toLowerCase());
        } else if (!host.startsWith("localhost") && !/^\d+\.\d+\.\d+\.\d+$/.test(host) && host.includes(".")) {
          // Add www subdomain: e.g. https://example.com -> https://www.example.com
          allowed.add(`${parsed.protocol}//www.${host}${port}`.toLowerCase());
        }
      } catch (e) {}
    }
  }

  return allowed;
}

const corsOptions = {
  origin: (origin, callback) => {
    // Non-browser or server-to-server requests (like Meta webhooks, cron, curl) have no Origin header
    if (!origin) return callback(null, true);

    if (config.NODE_ENV !== "production") {
      return callback(null, true);
    }

    const allowed = buildAllowedOrigins();
    if (allowed.size === 0) {
      const corsErr = new Error("Origin not allowed");
      corsErr.statusCode = 403;
      corsErr.status = 403;
      corsErr.isCors = true;
      return callback(corsErr);
    }

    const normOrigin = normalizeOrigin(origin);
    const rawNormalized = origin.trim().replace(/\/+$/, "").toLowerCase();
    if (allowed.has(normOrigin) || allowed.has(rawNormalized)) {
      return callback(null, true);
    }

    // Origin not allowed: create a structured 403 error caught cleanly without unhandled server logging
    const corsError = new Error("Origin not allowed");
    corsError.statusCode = 403;
    corsError.status = 403;
    corsError.isCors = true;
    return callback(corsError);
  },
  credentials: true
};

app.use(cors(corsOptions));

// Clean 403 handler for CORS policy rejections
app.use((err, req, res, next) => {
  if (err && (err.isCors || err.status === 403 || err.statusCode === 403 || err.message === "Origin not allowed")) {
    return res.status(403).json({ success: false, message: "Origin not allowed" });
  }
  next(err);
});

// 2. Request Parsers with Raw Body Preservation for Meta Webhook HMAC Verification
app.use(
  express.json({
    limit: "50mb",
    verify: (req, res, buf) => {
      req.rawBody = buf;
    }
  })
);
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

const distPath = path.join(PROJECT_ROOT, "frontend", "dist");
const frontendPublicPath = path.join(PROJECT_ROOT, "frontend", "public");
const publicPath = path.join(PROJECT_ROOT, "public");

// Uploads Path Traversal Guard & File Execution Defense (must execute BEFORE /uploads/inbound auth)
app.use("/uploads", (req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  let decodedUrl = "";
  try {
    decodedUrl = decodeURIComponent(req.url || "");
  } catch (e) {
    return res.status(400).json({ success: false, message: "Malformed URI." });
  }
  if (req.url.includes("..") || decodedUrl.includes("..") || decodedUrl.includes("\\")) {
    return res.status(403).json({ success: false, message: "Forbidden: Path traversal detected." });
  }
  if (/\.(svg|html|htm|xhtml|xml|js|exe|bat|cmd|sh|php)$/i.test(decodedUrl)) {
    return res.status(403).json({ success: false, message: "Forbidden: Insecure file access prohibited." });
  }
  next();
});

// Private inbound media must never be served by Express static without tenant
// authentication and an ownership lookup. This gate runs before publicPath.
// authenticateToken imported at module top
app.use("/uploads/inbound", authenticateToken, (req, res, next) => {
  const filename = path.basename(req.path || "").replace(/^\//, "");
  const mediaId = filename.replace(/\.[a-zA-Z0-9]+$/, "");
  if (!/^[a-zA-Z0-9_.-]+$/.test(mediaId)) {
    return res.status(400).json({ success: false, message: "Invalid media ID." });
  }
  try {
    // db imported at module top
    const permitted = db.prepare(`
      SELECT id FROM customer_replies
      WHERE tenant_id = ? AND deleted_at IS NULL
        AND (media_url LIKE ? OR raw_payload LIKE ?)
      LIMIT 1
    `).get(req.user.tenant_id, `%/${mediaId}%`, `%"id":"${mediaId}"%`);
    if (!permitted) return res.status(404).json({ success: false, message: "Media not found." });
    res.setHeader("Cache-Control", "private, no-store");
    next();
  } catch (e) {
    console.error("[Media Security] Ownership check failed:", e.message);
    return res.status(503).json({ success: false, message: "Media access temporarily unavailable." });
  }
});

// Static files (Modern React SPA build or fallback) with HTTP cache headers
const setCustomCacheHeaders = (res, filePath) => {
  const normalized = filePath.replace(/\\/g, "/");
  if (normalized.includes("/assets/")) {
    // Vite hashed static assets (JS, CSS, images) - immutable 1 year cache
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  } else if (normalized.endsWith(".html") || normalized.endsWith("manifest.webmanifest") || normalized.endsWith("sw.js")) {
    // HTML, manifest, and service worker must revalidate
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  }
};

if (fs.existsSync(distPath)) {
  app.use(express.static(distPath, { setHeaders: setCustomCacheHeaders }));
}
if (fs.existsSync(frontendPublicPath)) {
  app.use(express.static(frontendPublicPath, { setHeaders: setCustomCacheHeaders }));
}
app.use(express.static(publicPath, { setHeaders: setCustomCacheHeaders }));

const uploadsPath = path.join(PROJECT_ROOT, "public", "uploads");
const inboundUploadsPath = path.join(uploadsPath, "inbound");
if (!fs.existsSync(inboundUploadsPath)) {
  fs.mkdirSync(inboundUploadsPath, { recursive: true });
}

// 4. Inbound Media On-Demand with Path Traversal Protection
app.get("/uploads/inbound/:filename", async (req, res, next) => {
  const safeFilename = path.basename(req.params.filename);
  const resolvedBase = path.resolve(inboundUploadsPath);
  const resolvedTarget = path.resolve(inboundUploadsPath, safeFilename);

  // Path traversal check
  if (!resolvedTarget.startsWith(resolvedBase)) {
    return res.status(403).json({ success: false, message: "Access denied." });
  }

  if (fs.existsSync(resolvedTarget)) {
    return next();
  }

  try {
    const rawId = safeFilename.replace(/\.[a-zA-Z0-9]+$/, "");
    if (/^[a-zA-Z0-9_.-]+$/.test(rawId)) {
      // downloadAndSaveInboundMedia imported at module top
      const downloadRes = await downloadAndSaveInboundMedia(rawId, req.user?.tenant_id || null);
      if (downloadRes?.localPath && fs.existsSync(downloadRes.localPath)) {
        res.setHeader("Cache-Control", "private, no-store");
        return res.sendFile(downloadRes.localPath);
      }
    }
  } catch (e) {
    console.warn("[Uploads Inbound On-Demand] Error:", e.message);
  }

  return res.status(404).json({ success: false, message: "Inbound media file not found." });
});

app.use("/uploads", express.static(uploadsPath));

// 4. Comprehensive Root & API Webhook endpoints for Meta
// flowController imported at module top
const webhookAliases = [
  "/webhook",
  "/webhook/",
  "/api/webhook",
  "/api/webhook/",
  "/api/v1/webhook",
  "/api/v1/webhook/",
  "/v1/webhook",
  "/v1/webhook/",
  "/webhooks",
  "/webhooks/",
  "/webhooks/meta/whatsapp",
  "/webhooks/meta/whatsapp/",
  "/api/v1/webhooks/meta/whatsapp",
  "/api/v1/webhooks/meta/whatsapp/"
];
app.get(webhookAliases, (req, res, next) => webhookController.handleVerification(req, res, next));
app.post(webhookAliases, (req, res, next) => webhookController.handleIncomingEvent(req, res, next));
app.post(["/flows/exchange", "/webhooks/meta/flows", "/api/flows/exchange"], (req, res, next) => flowController.handleDataExchange(req, res, next));

// Public Workflow Webhook Trigger Endpoints
// workflowTriggerService imported at module top
// dagEngine imported at module top

app.post(["/workflows/hooks/:triggerKey", "/v1/workflows/hooks/:triggerKey", "/api/v1/workflows/hooks/:triggerKey"], async (req, res) => {
  try {
    const result = await workflowTriggerService.executeWebhookTrigger(
      req.params.triggerKey,
      req.body,
      req.headers
    );
    return res.status(result.statusCode || 200).json(result);
  } catch (err) {
    console.error("[Webhook Trigger Hook] Execution error:", err);
    return res.status(500).json({ success: false, message: err.message || "Failed to execute webhook trigger" });
  }
});

// Phase 3 Tenant-Scoped Universal Webhook Endpoint (HMAC / Bearer optional, arbitrary JSON payload)
app.post(["/api/v1/hooks/:tenantSlug/:hookKey", "/api/hooks/:tenantSlug/:hookKey"], async (req, res) => {
  try {
    const result = await workflowTriggerService.executeTenantWebhookHook({
      tenantSlug: req.params.tenantSlug,
      hookKey: req.params.hookKey,
      body: req.body,
      query: req.query,
      headers: req.headers,
      rawBody: req.rawBody
    });
    return res.status(result.statusCode || 200).json(result);
  } catch (err) {
    console.error("[Tenant Webhook Hook] Execution error:", err);
    return res.status(500).json({ success: false, message: err.message || "Failed to execute tenant webhook" });
  }
});

// Phase 2 Durable WAIT_FOR_WEBHOOK Checkpoint Resume Endpoint
app.post(["/api/v1/hooks/resume/:waitToken", "/api/hooks/resume/:waitToken"], async (req, res) => {
  try {
    const result = await dagEngine.resumeByWaitToken(req.params.waitToken, {
      body: req.body,
      query: req.query
    });
    return res.status(result.statusCode || 200).json(result);
  } catch (err) {
    console.error("[Webhook Wait Resume] Error:", err);
    return res.status(500).json({ success: false, message: err.message || "Failed to resume execution" });
  }
});

// Dedicated Click-to-Chat / QR Redirect Route with tracking (/r/:slug, /c/:slug/redirect)
app.get(["/r/:slug", "/c/:slug/redirect"], (req, res) => {
  try {
    // chatLinkService imported at module top
    const visitorIp = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket?.remoteAddress || null;
    const sessionToken = req.query.s || null;
    const link = chatLinkService.getLinkByIdOrSlug(req.params.slug, {
      incrementClicks: true,
      visitorIp,
      sessionToken,
      queryParams: req.query
    });
    if (link && link.urls?.waMeUrl) {
      return res.redirect(302, link.urls.waMeUrl);
    }
  } catch (e) { }
  return res.redirect(302, `/c/${encodeURIComponent(req.params.slug)}`);
});

// Direct WhatsApp Link Redirect Helper (/c/:slug?redirect=whatsapp, /chat/:slug)
app.get(["/c/:slug", "/chat/:slug"], (req, res, next) => {
  if (req.query.redirect === "whatsapp" || req.query.wa === "1") {
    try {
      // chatLinkService imported at module top
      const visitorIp = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket?.remoteAddress || null;
      const sessionToken = req.query.s || null;
      const link = chatLinkService.getLinkByIdOrSlug(req.params.slug, {
        incrementClicks: true,
        visitorIp,
        sessionToken,
        queryParams: req.query
      });
      if (link && link.urls?.waMeUrl) {
        return res.redirect(302, link.urls.waMeUrl);
      }
    } catch (e) { }
  }
  next();
});

// 4b. Liveness, Database-Verified Readiness & Lightweight Operational Metrics Endpoints
// getBuildInfo imported at module top

app.get("/livez", (req, res) => {
  return res.status(200).json({
    status: "alive",
    build: getBuildInfo(),
    uptimeSeconds: Math.round(process.uptime()),
    requestId: req.requestId || null,
    timestamp: new Date().toISOString()
  });
});

app.get(["/api/health", "/health", "/ready", "/readyz", "/api/system/health"], (req, res) => {
  const startedAt = process.hrtime.bigint();
  try {
    // db imported at module top
    const row = db.prepare("SELECT 1 as ok").get();
    const dbLatencyMs = Math.round((Number(process.hrtime.bigint() - startedAt) / 1e6) * 100) / 100;
    if (!row || Number(row.ok) !== 1) {
      throw new Error("Database probe did not return expected sentinel.");
    }
    let queueConnected = "connected";
    try {
      db.prepare("SELECT COUNT(*) as c FROM system_job_queue LIMIT 1").get();
    } catch (_) {
      queueConnected = "degraded";
    }
    return res.status(200).json({
      ok: true,
      status: "healthy",
      build: getBuildInfo(),
      database: "connected",
      queue: queueConnected,
      dbLatencyMs,
      uptimeSeconds: Math.round(process.uptime()),
      requestId: req.requestId || null,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return res.status(503).json({
      ok: false,
      status: "unhealthy",
      build: getBuildInfo(),
      database: "disconnected",
      queue: "unreachable",
      error: config.NODE_ENV === "production" ? "Database unreachable" : err.message,
      requestId: req.requestId || null,
      timestamp: new Date().toISOString()
    });
  }
});

app.get("/metrics", (req, res) => {
  const mem = process.memoryUsage();
  let queueStats = { pending: 0, dead_letter: 0 };
  try {
    // db imported at module top
    const qRow = db.prepare(`
      SELECT
        SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) as pending,
        SUM(CASE WHEN status = 'DEAD_LETTER' THEN 1 ELSE 0 END) as dead_letter
      FROM system_job_queue
    `).get();
    if (qRow) {
      queueStats = {
        pending: Number(qRow.pending || 0),
        dead_letter: Number(qRow.dead_letter || 0)
      };
    }
  } catch (_) {}
  const lines = [
    `# HELP process_uptime_seconds Node.js process uptime in seconds`,
    `# TYPE process_uptime_seconds gauge`,
    `process_uptime_seconds ${Math.round(process.uptime())}`,
    `# HELP process_resident_memory_bytes Resident set size in bytes`,
    `# TYPE process_resident_memory_bytes gauge`,
    `process_resident_memory_bytes ${mem.rss}`,
    `# HELP survya_job_queue_pending Pending jobs in system_job_queue`,
    `# TYPE survya_job_queue_pending gauge`,
    `survya_job_queue_pending ${queueStats.pending}`,
    `# HELP survya_job_queue_dead_letter Dead-letter jobs in system_job_queue`,
    `# TYPE survya_job_queue_dead_letter gauge`,
    `survya_job_queue_dead_letter ${queueStats.dead_letter}`
  ];
  res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
  return res.status(200).send(lines.join("\n") + "\n");
});

// rateLimiters imported at module top

// 4c. In-App Experience & Survya Studio APIs (rate-limited uniformly with /api)
// inappExperienceRoutes imported above
app.use(["/api/v1/inapp", "/api/inapp"], apiLimiter, inappExperienceRoutes);
// studioRoutes imported above
app.use(["/api/v1/studio", "/api/studio", "/v1/studio"], apiLimiter, studioRoutes);

// 4d. Public Dynamic In-App Experience Runtime (/api/v1/public/x/:slug) & Hosted Forms (/api/v1/public/forms/:id)
// publicInappRoutes & publicFormRoutes imported above
app.use(["/api/v1/public/x", "/v1/public/x", "/public/x"], publicLimiter, publicInappRoutes);
app.use(["/api/v1/public/forms", "/v1/public/forms", "/public/forms"], publicLimiter, publicFormRoutes);

// 4e. Admin Transactional Job Queue API (/api/v1/admin/queue)
// jobQueueRoutes imported above
app.use(["/api/v1/admin/queue", "/api/admin/queue", "/api/queue"], apiLimiter, jobQueueRoutes);

// 4f. Task-Scoped AI Agent & Inbox Copilot API (/api/v1/ai)
// aiAssistantRoutes imported above
app.use(["/api/v1/ai", "/api/ai"], apiLimiter, aiAssistantRoutes);

// 4g. Universal Master Data Layer API (/api/v1/masters)
// masterRoutes imported above
app.use(["/api/v1/masters", "/api/masters"], apiLimiter, masterRoutes);

// 4h. Universal Catalog, Availability, Addons & Pricing Engine API (/api/v1/universal-catalog)
// universalCatalogRoutes imported above
app.use(["/api/v1/universal-catalog", "/api/universal-catalog"], apiLimiter, universalCatalogRoutes);

// 4i. Universal Multi-Flow Hub & Studio API (/api/v1/flows)
// conversationFlowRoutes imported above
app.use(["/api/v1/flows", "/v1/flows", "/api/flows", "/flows"], apiLimiter, conversationFlowRoutes);

// 4j. Universal Fulfillment & Transactions API (/api/v1/transactions)
// universalFulfillmentRoutes imported above
// publicUniversalFulfillmentRoutes imported above
app.use(["/api/v1/transactions", "/api/transactions"], apiLimiter, universalFulfillmentRoutes);
app.use(["/api/v1/public", "/api/public", "/public"], publicLimiter, publicUniversalFulfillmentRoutes);

// 5. API routes
app.use("/api", apiRoutes);

// 5b. Technical SEO: robots.txt
app.get("/robots.txt", (req, res) => {
  const protocol = req.headers["x-forwarded-proto"] || req.protocol || "https";
  const host = req.headers["x-forwarded-host"] || req.get("host") || "sarvya.com";
  const baseUrl = (process.env.PUBLIC_APP_URL || `${protocol}://${host}`).replace(/\/+$/, "");

  const robotsTxt = [
    "User-agent: Googlebot",
    "Allow: /x/",
    "Allow: /pricing",
    "Allow: /solutions",
    "Disallow: /api/",
    "Disallow: /admin",
    "Disallow: /dashboard",
    "Disallow: /flows/",
    "",
    "User-agent: Google-InspectionTool",
    "Allow: /x/",
    "Allow: /pricing",
    "Disallow: /api/",
    "Disallow: /admin",
    "Disallow: /dashboard",
    "",
    "User-agent: *",
    "Allow: /",
    "Allow: /x/",
    "Allow: /pricing",
    "Allow: /solutions",
    "Allow: /solutions/*",
    "Allow: /privacy",
    "Allow: /terms",
    "Allow: /refund-policy",
    "Disallow: /api/",
    "Disallow: /admin",
    "Disallow: /admin/",
    "Disallow: /dashboard",
    "Disallow: /dashboard/",
    "Disallow: /c/",
    "Disallow: /f/",
    "Disallow: /uploads/",
    "Disallow: /flows/",
    "",
    `Sitemap: ${baseUrl}/sitemap.xml`
  ].join("\n");

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.send(robotsTxt);
});

// 5c. Technical SEO: sitemap.xml
app.get("/sitemap.xml", (req, res) => {
  const protocol = req.headers["x-forwarded-proto"] || req.protocol || "https";
  const host = req.headers["x-forwarded-host"] || req.get("host") || "sarvya.com";
  const baseUrl = (process.env.PUBLIC_APP_URL || `${protocol}://${host}`).replace(/\/+$/, "");
  const today = new Date().toISOString().split("T")[0];

  const routes = [
    { path: "/", priority: "1.0", changefreq: "weekly" },
    { path: "/pricing", priority: "0.9", changefreq: "weekly" },
    { path: "/solutions/hospitality", priority: "0.8", changefreq: "monthly" },
    { path: "/solutions/b2b-sales", priority: "0.8", changefreq: "monthly" },
    { path: "/solutions/clinics", priority: "0.8", changefreq: "monthly" },
    { path: "/solutions/d2c", priority: "0.8", changefreq: "monthly" },
    { path: "/privacy", priority: "0.5", changefreq: "monthly" },
    { path: "/terms", priority: "0.5", changefreq: "monthly" },
    { path: "/refund-policy", priority: "0.5", changefreq: "monthly" }
  ];

  const xmlEntries = routes
    .map(
      (r) => `  <url>
    <loc>${baseUrl}${r.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${r.changefreq}</changefreq>
    <priority>${r.priority}</priority>
  </url>`
    )
    .join("\n");

  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${xmlEntries}
</urlset>`;

  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.send(sitemapXml);
});

// 5d. Technical PWA: manifest.webmanifest & manifest.json
app.get(["/manifest.webmanifest", "/manifest.json"], (req, res) => {
  res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  const candidates = [
    path.join(distPath, "manifest.webmanifest"),
    path.join(frontendPublicPath, "manifest.webmanifest"),
    path.join(publicPath, "manifest.webmanifest")
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return res.sendFile(candidate);
    }
  }
  return res.status(404).type("text/plain").send("Manifest not found");
});

// 5e. Technical PWA: sw.js
app.get("/sw.js", (req, res) => {
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.setHeader("Service-Worker-Allowed", "/");
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  const candidates = [
    path.join(distPath, "sw.js"),
    path.join(frontendPublicPath, "sw.js"),
    path.join(publicPath, "sw.js")
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return res.sendFile(candidate);
    }
  }
  return res.status(404).type("text/plain").send("Service worker not found");
});

// 5f. Crawler-safe SSR metadata + JSON-LD injector for public GBP Storefronts (/x/:slug)
app.get("/x/:slug", (req, res) => {
  const protocol = req.headers["x-forwarded-proto"] || req.protocol || "https";
  const host = req.headers["x-forwarded-host"] || req.get("host") || "survya.flex-us.in";
  const origin = (process.env.PUBLIC_APP_URL || `${protocol}://${host}`).replace(/\/+$/, "");

  const baseHtml = publicSsrService.readSpaHtmlTemplate([
    path.join(distPath, "index.html"),
    path.join(PROJECT_ROOT, "frontend", "index.html"),
    path.join(publicPath, "index.html")
  ]) || "<!doctype html><html><head></head><body><div id=\"root\"></div></body></html>";

  const injectedHtml = publicSsrService.renderPublicExperienceHtml(baseHtml, req.params.slug, { origin });
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  return res.status(200).send(injectedHtml);
});

// 6. SPA fallback
app.get("*", (req, res) => {
  // If request is for an asset, script, style, image, or font that doesn't exist, NEVER return index.html!
  // Return 404 so browsers fail cleanly and client-side chunk recovery can trigger.
  if (
    req.path.startsWith("/assets/") ||
    /\.(js|mjs|css|map|wasm|json|webmanifest|png|jpg|jpeg|gif|svg|ico|webp|woff|woff2|ttf|eot)$/i.test(req.path)
  ) {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    return res.status(404).type("text/plain").send("Asset not found");
  }

  if (!req.path.startsWith("/api") && !req.path.startsWith("/webhook") && !req.path.startsWith("/webhooks") && !req.path.startsWith("/uploads") && !req.path.startsWith("/flows")) {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    if (fs.existsSync(path.join(distPath, "index.html"))) {
      res.sendFile(path.join(distPath, "index.html"));
    } else {
      res.sendFile(path.join(publicPath, "index.html"));
    }
  } else {
    res.status(404).json({ success: false, message: "Resource not found" });
  }
});

// 7. Sanitized Error Handling (No stack traces in production)
app.use((err, req, res, next) => {
  if (err && (err.isCors || err.status === 403 || err.statusCode === 403 || err.message === "Origin not allowed")) {
    return res.status(403).json({ success: false, message: "Origin not allowed" });
  }
  console.error("Unhandled Server Error:", err.message);
  const isProd = config.NODE_ENV === "production";
  return res.status(err.statusCode || 500).json({
    success: false,
    message: isProd ? "Internal server error" : (err.message || "Internal server error")
  });
});

let server = null;

const __entryFilename = fileURLToPath(import.meta.url);
const isDirectEntry = Boolean(process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__entryFilename));
// PM2 invokes scripts via ProcessContainer.js/ProcessContainerFork.js so process.argv[1] != server.js
const isPm2Runtime = Boolean(process.env.PM2_HOME || process.env.pm_id !== undefined || process.env.NODE_APP_INSTANCE !== undefined);
const isMainModule = isDirectEntry || (isPm2Runtime && process.env.NODE_ENV !== "test");
if (isMainModule) {
  const PORT = config.PORT || 5000;
  const HOST = process.env.HOST || "0.0.0.0";
  server = app.listen(PORT, HOST, () => {
    // Start background campaign scheduler
    schedulerService.initScheduler();
    // Dedicated workers inside server.js only run when not offloaded to sarvya-worker PM2 process
    if (process.env.ENABLE_EMBEDDED_WORKERS !== "false") {
      webhookWorker.start();
      defaultWorker.start();
      maintenanceWorker.start();
    } else {
      console.log("[Server] Embedded job workers disabled (offloaded to sarvya-worker process).");
    }

    // Log active Meta Webhook App Secret source on startup so stale DB overrides never silently cause HMAC failures
    let secretSourceLabel = "Not Configured";
    try {
      const metaService = metaWhatsAppService;
      const secInfo = metaService.resolveMetaAppSecret();
      secretSourceLabel = `${secInfo.source}${secInfo.appSecret ? ` (len=${secInfo.appSecret.length})` : ""}`;
      if (secInfo.conflict) {
        console.warn(`[Webhook Security WARNING] Stale META_APP_SECRET in db_settings differs from .env (dbDiffersFromEnv=true). Active verification prioritizes ${secInfo.source}; clear the stale DB setting in Admin Settings to resolve the mismatch.`);
      }
      metaService.ensureWabaSubscribedApp().catch(() => {});
    } catch (e) {}

    const dbTarget = config.DB_CLIENT === "mysql"
      ? `MySQL (${config.DB_NAME} on ${config.DB_HOST}:${config.DB_PORT})`
      : `SQLite (${path.join(config.DATA_DIR, "whatsapp_bulk.db")})`;

    console.log(`
========================================================================
ðŸš€ WhatsApp Bulk Broadcast System
ðŸ“¡ Server running on: http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}
ðŸ’¾ Database: ${dbTarget}
ðŸ“± Meta Phone ID: ${config.WHATSAPP_PHONE_NUMBER_ID || "Not Configured"}
ðŸ” Webhook App Secret Source: ${secretSourceLabel}
â° Scheduler: Active (Auto-Dispatches Scheduled Campaigns)
    ========================================================================
    `);
    if (typeof process.send === "function") {
      process.send("ready");
    }
  });

  // PM2 & OS Process Lifecycle: Graceful Shutdown (SIGINT & SIGTERM)
  let isShuttingDown = false;

  const gracefulShutdown = (signal) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`\n[Server] Received ${signal}. Initiating graceful shutdown...`);

    // Safety timeout: exit cleanly after in-flight webhook processing gets a shutdown window
    const forceExitTimer = setTimeout(() => {
      console.warn("[Server] Graceful shutdown timeout (10s) reached. Forcing clean exit.");
      try {
        // db imported at module top
        if (db && typeof db.close === "function") db.close();
      } catch (e) {}
      process.exit(0);
    }, 10000);
    if (forceExitTimer.unref) forceExitTimer.unref();

    // 1. Clear all background scheduler timers
    try {
      schedulerService.stopSchedulers();
    } catch (schedErr) {
      console.warn("[Server] Error stopping schedulers:", schedErr.message);
    }

    // 2. Stop accepting new HTTP connections and close idle connections
    if (server) {
      try {
        if (typeof server.closeIdleConnections === "function") {
          server.closeIdleConnections();
        }
      } catch (e) {}

      server.close(async (err) => {
        if (process.env.ENABLE_EMBEDDED_WORKERS !== "false") {
          try { await webhookWorker.stop(); } catch (e) { console.warn("[Server] Webhook worker shutdown warning:", e.message); }
          try { await defaultWorker.stop(); } catch (e) { console.warn("[Server] Default worker shutdown warning:", e.message); }
          try { await maintenanceWorker.stop(); } catch (e) { console.warn("[Server] Maintenance worker shutdown warning:", e.message); }
        }
        if (err) {
          console.warn("[Server] Error closing HTTP server:", err.message);
        } else {
          console.log("[Server] HTTP server closed.");
        }

        // 3. Close database worker cleanly
        try {
          // db imported at module top
          if (db && typeof db.close === "function") {
            db.close();
            console.log("[Server] Database connection worker closed.");
          }
        } catch (dbErr) {
          console.warn("[Server] Error closing database:", dbErr.message);
        }

        try {
          // closeAsyncPool imported at module top
          closeAsyncPool();
        } catch (_) {}

        clearTimeout(forceExitTimer);
        console.log("[Server] Graceful shutdown completed cleanly.");
        process.exit(0);
      });
    } else {
      try {
        // db imported at module top
        if (db && typeof db.close === "function") db.close();
      } catch (e) {}
      clearTimeout(forceExitTimer);
      process.exit(0);
    }
  };

  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
}

export { app };
export default app;
