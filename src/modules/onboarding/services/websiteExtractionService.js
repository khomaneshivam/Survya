/**
 * Merchant Website Safe Extraction Service
 * Enforces SSRF validation via SafeUrlResolver, robots.txt compliance,
 * bounded page count (<= 5), structured HTML/JSON-LD/OpenGraph parsing,
 * transparent failure/SPA/CAPTCHA notices, and strict tenant context isolation.
 */
import crypto from "node:crypto";
import { db, config, safeFetch, assertUrlSafeSync, writeAuditLog } from "../../../shared/index.js";
import { assertSessionOwnership, transitionSetupState, SETUP_STATES } from "./setupSessionService.js";
import { registerImportSource, sanitizeForAuditLog, SOURCE_TYPES } from "./sourcePolicyService.js";

const RELEVANT_PATH_RE = /(about|contact|shop|store|product|catalog|menu|service|room|stay|villa|faq|polic|shipping|return|refund)/i;
const MAX_PAGE_TEXT_CHARS = 25000;

function isDisallowedByRobots(robotsTxt = "", targetPath = "/", userAgent = "SurvyaOnboardingBot") {
  const lines = String(robotsTxt || "").split(/\r?\n/);
  let currentGroupMatches = false;
  const disallows = [];

  for (const rawLine of lines) {
    const line = rawLine.split("#")[0].trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const directive = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();

    if (directive === "user-agent") {
      const ua = val.toLowerCase();
      currentGroupMatches = ua === "*" || userAgent.toLowerCase().includes(ua);
    } else if (currentGroupMatches && directive === "disallow" && val) {
      disallows.push(val);
    }
  }

  return disallows.some((rule) => {
    if (rule === "/") return true;
    return targetPath.startsWith(rule);
  });
}

function decodeHtmlEntities(str = "") {
  return String(str)
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, " ");
}

function extractMetaTag(html, attrName, attrVal) {
  const re = new RegExp(`<meta[^>]+${attrName}=["']${attrVal}["'][^>]*content=["']([^"']*)["'][^>]*>|<meta[^>]+content=["']([^"']*)["'][^>]*${attrName}=["']${attrVal}["'][^>]*>`, "i");
  const m = html.match(re);
  return m ? decodeHtmlEntities((m[1] || m[2] || "").trim()) : null;
}

function extractJsonLdBlocks(html) {
  const blocks = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const rawJson = (m[1] || "").trim();
    if (!rawJson) continue;
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) blocks.push(...parsed);
      else blocks.push(parsed);
    } catch (_) {}
  }
  return blocks;
}

function extractInternalLinks(html, baseOrigin) {
  const links = new Set();
  const re = /<a[^>]+href=["']([^"'#]+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    try {
      const resolved = new URL(m[1].trim(), baseOrigin);
      if (resolved.origin !== baseOrigin) continue;
      if (RELEVANT_PATH_RE.test(resolved.pathname)) {
        links.add(resolved.toString());
      }
    } catch (_) {}
  }
  return Array.from(links);
}

function extractCleanText(html) {
  return decodeHtmlEntities(
    String(html || "")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|iframe)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  ).slice(0, MAX_PAGE_TEXT_CHARS);
}

function extractContactsAndLinks(html, cleanText) {
  const phones = new Set();
  const emails = new Set();
  const telMatches = cleanText.match(/(?:\+91[\s-]?)?[6-9]\d{9}\b|\+\d{8,15}/g) || [];
  telMatches.slice(0, 5).forEach((p) => phones.add(p.replace(/\s+/g, "")));

  const mailMatches = (html + " " + cleanText).match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  mailMatches.filter((e) => !/sentry|example\.png|wixpress/i.test(e)).slice(0, 5).forEach((e) => emails.add(e.toLowerCase()));

  return {
    phones: Array.from(phones),
    emails: Array.from(emails)
  };
}

function parseJsonLdEntities(jsonLdBlocks = []) {
  const products = [];
  const faqs = [];
  let orgInfo = null;

  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node["@graph"])) node["@graph"].forEach(visit);
    const t = String(node["@type"] || "").toLowerCase();

    if (/organization|localbusiness|store|hotel|lodgingbusiness|restaurant|beautysalon|medicalclinic/.test(t)) {
      orgInfo = {
        name: node.name || orgInfo?.name || null,
        description: node.description || orgInfo?.description || null,
        telephone: node.telephone || orgInfo?.telephone || null,
        email: node.email || orgInfo?.email || null,
        address: typeof node.address === "object"
          ? [node.address.streetAddress, node.address.addressLocality, node.address.addressRegion, node.address.postalCode].filter(Boolean).join(", ")
          : (node.address || orgInfo?.address || null),
        city: node.address?.addressLocality || orgInfo?.city || null,
        state: node.address?.addressRegion || orgInfo?.state || null
      };
    }

    if (t.includes("product") && node.name) {
      const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
      const numericPrice = offer?.price !== undefined && offer?.price !== null && Number.isFinite(Number(offer.price))
        ? Number(offer.price)
        : null;
      products.push({
        name: String(node.name).trim(),
        description: node.description ? String(node.description).trim() : null,
        sku: node.sku ? String(node.sku).trim() : null,
        price: numericPrice,
        currency: offer?.priceCurrency || "INR",
        imageUrl: Array.isArray(node.image) ? node.image[0] : (node.image || null)
      });
    }

    if (t.includes("faqpage") && Array.isArray(node.mainEntity)) {
      for (const qa of node.mainEntity) {
        const q = qa?.name;
        const a = qa?.acceptedAnswer?.text;
        if (q && a) faqs.push({ question: decodeHtmlEntities(q), answer: decodeHtmlEntities(a) });
      }
    }
  };

  jsonLdBlocks.forEach(visit);
  return { orgInfo, products, faqs };
}

/**
 * Safely crawls up to BUSINESS_IMPORT_MAX_PAGES public pages on a merchant website
 * and stores extracted business metadata & sanitized text into `business_import_sources` (WEBSITE).
 */
export async function extractMerchantWebsite({
  customerId,
  setupId,
  websiteUrl,
  maxPages = null,
  adminUser = null,
  ipAddress = null,
  fetchFn = null,
  dnsLookupFn = undefined
} = {}) {
  if (!config.BUSINESS_IMPORT_WEBSITE_ENABLED) {
    const err = new Error("Website extraction is disabled by platform configuration.");
    err.statusCode = 403;
    throw err;
  }

  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;
  const actorId = String(adminUser?.id || "admin");

  const parsedHome = assertUrlSafeSync(websiteUrl, { allowHttp: false });
  const baseOrigin = parsedHome.origin;
  const maxCrawl = Math.min(5, Math.max(1, Number(maxPages || config.BUSINESS_IMPORT_MAX_PAGES || 5)));
  const timeoutMs = Number(config.BUSINESS_IMPORT_TIMEOUT_MS || 10000);

  const correlationId = `web_${crypto.randomBytes(6).toString("hex")}`;
  const jobIns = db.prepare(`
    INSERT INTO business_import_jobs (
      tenant_id, setup_session_id, correlation_id, job_kind, operation_mode,
      status, progress_current, progress_total, stage_label, started_at, created_by
    ) VALUES (?, ?, ?, 'EXTRACT', 'WEBSITE_CRAWL', 'EXTRACTING', 0, ?, 'Checking robots.txt', UTC_TIMESTAMP(), ?)
  `).run(tid, sid, correlationId, maxCrawl, actorId);
  const jobId = Number(jobIns.lastInsertRowid);

  // 1. Check robots.txt
  let robotsTxt = "";
  try {
    const robotsRes = await safeFetch(`${baseOrigin}/robots.txt`, {
      allowHttp: false,
      timeoutMs,
      fetchImpl: fetchFn,
      dnsLookupFn
    });
    if (robotsRes.status === 200) {
      robotsTxt = robotsRes.bodyText || "";
    }
  } catch (_) {}

  if (isDisallowedByRobots(robotsTxt, parsedHome.pathname || "/")) {
    db.prepare(`
      UPDATE business_import_jobs
      SET status = 'REVIEW_REQUIRED',
          error_code = 'ROBOTS_DISALLOWED',
          error_message = 'Target website robots.txt disallows automated extraction.',
          completed_at = UTC_TIMESTAMP()
      WHERE id = ? AND tenant_id = ?
    `).run(jobId, tid);

    return {
      jobId,
      blocked: true,
      blockerCode: "ROBOTS_DISALLOWED",
      message: "Website robots.txt disallows crawling. Upload merchant spreadsheet/documents or enter details manually.",
      pages: []
    };
  }

  const queue = [parsedHome.toString()];
  const visited = new Set();
  const extractedPages = [];
  const allProducts = [];
  const allFaqs = [];
  const allPhones = new Set();
  const allEmails = new Set();
  let primaryTitle = null;
  let primaryDescription = null;
  let primaryLogo = null;
  let orgSummary = null;
  let thinSpaDetected = false;
  let captchaOrBlockDetected = false;

  const startedAtMs = Date.now();
  while (queue.length > 0 && extractedPages.length < maxCrawl && Date.now() - startedAtMs < 60000) {
    const target = queue.shift();
    if (visited.has(target)) continue;
    visited.add(target);

    const targetPath = new URL(target).pathname || "/";
    if (isDisallowedByRobots(robotsTxt, targetPath)) continue;

    const pageRes = await safeFetch(target, {
      allowHttp: false,
      timeoutMs,
      maxRedirects: 5,
      fetchImpl: fetchFn,
      dnsLookupFn
    });

    if ([403, 429, 503].includes(pageRes.status) && /cloudflare|captcha|verify you are human|access denied/i.test(pageRes.bodyText)) {
      captchaOrBlockDetected = true;
      continue;
    }
    if (pageRes.status >= 400) continue;

    const html = pageRes.bodyText || "";
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, " ").trim()) : null;
    const metaDesc = extractMetaTag(html, "name", "description") || extractMetaTag(html, "property", "og:description");
    const ogTitle = extractMetaTag(html, "property", "og:title");
    const ogImg = extractMetaTag(html, "property", "og:image");
    const cleanText = extractCleanText(html);

    if (cleanText.length < 120 && /<div id=["'](?:root|app|__next)["'][^>]*>\s*<\/div>/i.test(html)) {
      thinSpaDetected = true;
    }

    if (!primaryTitle) primaryTitle = ogTitle || title;
    if (!primaryDescription) primaryDescription = metaDesc;
    if (!primaryLogo && ogImg) primaryLogo = ogImg;

    const jsonLd = extractJsonLdBlocks(html);
    const ldParsed = parseJsonLdEntities(jsonLd);
    if (ldParsed.orgInfo && !orgSummary) orgSummary = ldParsed.orgInfo;
    allProducts.push(...ldParsed.products);
    allFaqs.push(...ldParsed.faqs);

    const contacts = extractContactsAndLinks(html, cleanText);
    contacts.phones.forEach((p) => allPhones.add(p));
    contacts.emails.forEach((e) => allEmails.add(e));

    extractedPages.push({
      url: pageRes.finalUrl || target,
      title,
      metaDescription: metaDesc,
      textLength: cleanText.length,
      cleanText
    });

    // Discover up to remaining slots from internal links on homepage
    if (extractedPages.length === 1) {
      const moreLinks = extractInternalLinks(html, baseOrigin);
      for (const link of moreLinks) {
        if (!visited.has(link) && queue.length < maxCrawl * 2) queue.push(link);
      }
    }
  }

  const structuredWebsitePayload = {
    sourceType: SOURCE_TYPES.WEBSITE,
    websiteUrl: parsedHome.toString(),
    pagesCrawled: extractedPages.length,
    identity: {
      name: orgSummary?.name || primaryTitle || null,
      description: orgSummary?.description || primaryDescription || null,
      logoUrl: primaryLogo || null,
      address: orgSummary?.address || null,
      city: orgSummary?.city || null,
      state: orgSummary?.state || null,
      sourceType: SOURCE_TYPES.WEBSITE
    },
    contacts: {
      phone: orgSummary?.telephone || Array.from(allPhones)[0] || null,
      email: orgSummary?.email || Array.from(allEmails)[0] || null,
      phones: Array.from(allPhones),
      emails: Array.from(allEmails)
    },
    products: allProducts,
    faqs: allFaqs,
    pageTexts: extractedPages.map((p) => ({ url: p.url, title: p.title, text: p.cleanText })),
    warnings: [
      ...(thinSpaDetected ? ["Client-side JS SPA rendering detected with thin HTML; structured JSON-LD or Excel upload recommended."] : []),
      ...(captchaOrBlockDetected ? ["Target website returned anti-bot/CAPTCHA challenge; skipped blocked pages without bypassing controls."] : [])
    ]
  };

  registerImportSource({
    tenantId: tid,
    setupSessionId: sid,
    sourceType: SOURCE_TYPES.WEBSITE,
    sourceRef: parsedHome.toString(),
    ephemeralPayload: structuredWebsitePayload,
    actorUserId: actorId
  });

  db.prepare(`
    UPDATE business_import_jobs
    SET status = 'REVIEW_REQUIRED',
        progress_current = ?,
        stage_label = ?,
        result_summary_json = ?,
        completed_at = UTC_TIMESTAMP()
    WHERE id = ? AND tenant_id = ?
  `).run(
    extractedPages.length,
    `Crawled ${extractedPages.length} page(s)`,
    JSON.stringify({ pagesCrawled: extractedPages.length, productsFound: allProducts.length, faqsFound: allFaqs.length }),
    jobId,
    tid
  );

  transitionSetupState(tid, sid, SETUP_STATES.REVIEW_REQUIRED, {
    websiteUrl: parsedHome.toString(),
    actorUserId: actorId,
    ipAddress,
    auditAction: "ONBOARDING_WEBSITE_EXTRACTED",
    auditMeta: sanitizeForAuditLog({ jobId, websiteUrl: parsedHome.toString(), pagesCrawled: extractedPages.length })
  });

  return {
    jobId,
    blocked: captchaOrBlockDetected && extractedPages.length === 0,
    thinSpaDetected,
    captchaOrBlockDetected,
    pagesCrawled: extractedPages.length,
    extracted: structuredWebsitePayload
  };
}

export default {
  isDisallowedByRobots,
  extractMerchantWebsite
};
