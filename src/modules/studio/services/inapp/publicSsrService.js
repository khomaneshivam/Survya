import fs from "node:fs";
import path from "node:path";
import { db } from "../../../../shared/index.js";
import inappRuntimeService from "./inappRuntimeService.js";

/**
 * Escapes arbitrary strings before interpolating into HTML attributes or text nodes.
 */
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Serializes JSON-LD safely for embedding inside a <script type="application/ld+json"> tag.
 */
function safeJsonLdStringify(obj) {
  return JSON.stringify(obj, null, 2)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

function toAbsoluteUrl(rawUrl, origin) {
  const cleanOrigin = String(origin || "https://survya.flex-us.in").replace(/\/+$/, "");
  const clean = String(rawUrl || "").trim();
  if (!clean) return `${cleanOrigin}/favicon.svg`;
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith("//")) return `https:${clean}`;
  if (clean.startsWith("/")) return `${cleanOrigin}${clean}`;
  return `${cleanOrigin}/${clean.replace(/^\.\//, "")}`;
}

function resolveFallbackTelephone(tenantId) {
  try {
    const waba = db.prepare(`
      SELECT phone_number
      FROM waba_phone_numbers
      WHERE tenant_id = ? AND COALESCE(is_active, 1) = 1 AND COALESCE(status, '') != 'DEREGISTERED'
      ORDER BY is_default DESC, created_at ASC
      LIMIT 1
    `).get(tenantId);
    if (waba?.phone_number) return String(waba.phone_number).trim();
  } catch (_) {}
  try {
    const owner = db.prepare(`
      SELECT phone FROM users
      WHERE tenant_id = ? AND phone IS NOT NULL AND TRIM(phone) != ''
      ORDER BY CASE WHEN UPPER(role) IN ('OWNER','ADMIN','TENANT_ADMIN') THEN 0 ELSE 1 END, id ASC
      LIMIT 1
    `).get(tenantId);
    if (owner?.phone) return String(owner.phone).trim();
  } catch (_) {}
  return null;
}

function buildOpeningHoursSpec(businessHours) {
  if (!businessHours || typeof businessHours !== "object") return undefined;
  const open = businessHours.open || businessHours.opens || businessHours.start || null;
  const close = businessHours.close || businessHours.closes || businessHours.end || null;
  if (!open || !close) return undefined;
  const days = Array.isArray(businessHours.days) && businessHours.days.length > 0
    ? businessHours.days
    : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  return [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: days,
      opens: String(open),
      closes: String(close)
    }
  ];
}

/**
 * Resolves metadata and schema.org JSON-LD for a public /x/:slug page.
 */
function buildPublicExperienceMeta(slug, { origin = "https://survya.flex-us.in" } = {}) {
  const cleanOrigin = String(origin || "https://survya.flex-us.in").replace(/\/+$/, "");
  const cleanSlug = String(slug || "").trim();
  const canonicalUrl = `${cleanOrigin}/x/${encodeURIComponent(cleanSlug)}`;

  let data = null;
  let unavailableReason = null;
  try {
    data = inappRuntimeService.getPublicExperience(cleanSlug);
  } catch (err) {
    unavailableReason = err?.message || "Experience unavailable";
  }

  if (!data || !data.experience) {
    return {
      found: false,
      title: "Survya Storefront",
      description: unavailableReason || "Browse verified catalogs and book or shop directly on Survya.",
      robots: "noindex, nofollow",
      canonicalUrl,
      ogType: "website",
      imageUrl: `${cleanOrigin}/favicon.svg`,
      themeColor: "#0F172A",
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: "Survya Storefront",
        url: canonicalUrl
      }
    };
  }

  const exp = data.experience;
  const prop = data.linkedProperty || null;
  const store = data.storeConfig || null;
  const tenantId = Number(exp.tenantId || 1);
  const domainUpper = String(exp.domainType || "").toUpperCase();
  const isRetail = ["RETAIL_ECOM", "B2B_WHOLESALE", "RETAIL", "ECOMMERCE"].includes(domainUpper) || Boolean(store);
  const isHospitality = !isRetail && (domainUpper === "HOSPITALITY" || Boolean(prop));

  const businessName = String(
    (isRetail ? store?.storeName : prop?.name) || exp.name || store?.storeName || prop?.name || "Survya Business"
  ).trim();
  const titleSuffix = isRetail ? "Online Store" : "Book Direct";
  const pageTitle = `${businessName} — ${titleSuffix}`;

  const locationParts = isRetail
    ? [store?.stateName || "India"].filter(Boolean)
    : [prop?.address, prop?.locationLabel || [prop?.city, prop?.state].filter(Boolean).join(", ")].filter(Boolean);
  const locationText = locationParts.join(", ");

  const rawTagline = String(
    exp.theme?.tagline ||
    prop?.description ||
    exp.description ||
    ""
  ).trim();

  const descriptionParts = [];
  if (rawTagline) descriptionParts.push(rawTagline);
  if (locationText && !rawTagline.toLowerCase().includes(locationText.toLowerCase())) {
    descriptionParts.push(locationText);
  }
  const description = descriptionParts.join(" — ").slice(0, 300)
    || (isRetail ? `Shop online from ${businessName}` : `Book directly with ${businessName}`);

  const rawImage = exp.theme?.coverImageUrl
    || store?.bannerUrl
    || prop?.coverImageUrl
    || exp.theme?.logoUrl
    || store?.logoUrl
    || prop?.logoUrl
    || data.galleryPhotos?.[0]?.url
    || null;
  const imageUrl = toAbsoluteUrl(rawImage, cleanOrigin);
  const telephone = (isRetail ? store?.supportPhone : prop?.phone) || resolveFallbackTelephone(tenantId);

  const addressObj = (prop?.address || prop?.city || prop?.state || store?.stateName)
    ? {
        "@type": "PostalAddress",
        ...(prop?.address ? { streetAddress: prop.address } : {}),
        ...(prop?.city ? { addressLocality: prop.city } : {}),
        ...((prop?.state || store?.stateName) ? { addressRegion: prop?.state || store?.stateName } : {}),
        addressCountry: prop?.country || "IN"
      }
    : undefined;

  const openingHoursSpecification = buildOpeningHoursSpec(exp.businessHours);

  const schemaType = isHospitality
    ? ["Hotel", "LodgingBusiness"]
    : (isRetail ? ["Store", "LocalBusiness"] : "LocalBusiness");

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": schemaType,
    name: businessName,
    description,
    url: canonicalUrl,
    image: imageUrl,
    ...(telephone ? { telephone } : {}),
    ...(addressObj ? { address: addressObj } : {}),
    ...(openingHoursSpecification ? { openingHoursSpecification } : {}),
    ...(isHospitality && prop?.checkInTime ? { checkinTime: prop.checkInTime } : {}),
    ...(isHospitality && prop?.checkOutTime ? { checkoutTime: prop.checkOutTime } : {}),
    ...(isRetail && store?.currency ? { currenciesAccepted: store.currency } : {}),
    ...(isHospitality && prop?.currency ? { currenciesAccepted: prop.currency } : {})
  };

  return {
    found: true,
    title: pageTitle,
    description,
    robots: "index, follow",
    canonicalUrl,
    ogType: isRetail ? "website" : "business.business",
    imageUrl,
    themeColor: exp.theme?.primaryColor || store?.brandColor || "#2F5219",
    businessName,
    jsonLd
  };
}

/**
 * Replaces the generic Survya SaaS head metadata in index.html with tenant-specific SEO, OpenGraph, and JSON-LD tags.
 */
function renderPublicExperienceHtml(baseHtml, slug, { origin = "https://survya.flex-us.in" } = {}) {
  const meta = buildPublicExperienceMeta(slug, { origin });
  const safeTitle = escapeHtml(meta.title);
  const safeDesc = escapeHtml(meta.description);
  const safeImg = escapeHtml(meta.imageUrl);
  const safeCanon = escapeHtml(meta.canonicalUrl);
  const safeRobots = escapeHtml(meta.robots);
  const safeSiteName = escapeHtml(meta.businessName || meta.title);
  const safeThemeColor = escapeHtml(meta.themeColor || "#0F172A");

  let html = String(baseHtml || "");

  // Strip hardcoded SARVYA SEO / OG / Twitter / JSON-LD blocks so crawlers see only this storefront's schema
  html = html
    .replace(/<title>[\s\S]*?<\/title>/gi, "")
    .replace(/<meta[^>]+name=["'](?:description|keywords|author|robots|theme-color|twitter:[^"']+)["'][^>]*>\s*/gi, "")
    .replace(/<meta[^>]+property=["']og:[^"']+["'][^>]*>\s*/gi, "")
    .replace(/<link[^>]+rel=["']canonical["'][^>]*>\s*/gi, "")
    .replace(/<script[^>]+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi, "");

  const headInject = [
    `    <title>${safeTitle}</title>`,
    `    <meta name="description" content="${safeDesc}" />`,
    `    <meta name="robots" content="${safeRobots}" />`,
    `    <meta name="theme-color" content="${safeThemeColor}" />`,
    `    <link rel="canonical" href="${safeCanon}" />`,
    `    <meta property="og:type" content="${escapeHtml(meta.ogType || "website")}" />`,
    `    <meta property="og:site_name" content="${safeSiteName}" />`,
    `    <meta property="og:title" content="${safeTitle}" />`,
    `    <meta property="og:description" content="${safeDesc}" />`,
    `    <meta property="og:url" content="${safeCanon}" />`,
    `    <meta property="og:image" content="${safeImg}" />`,
    `    <meta property="og:locale" content="en_IN" />`,
    `    <meta name="twitter:card" content="summary_large_image" />`,
    `    <meta name="twitter:title" content="${safeTitle}" />`,
    `    <meta name="twitter:description" content="${safeDesc}" />`,
    `    <meta name="twitter:image" content="${safeImg}" />`,
    `    <script type="application/ld+json">\n${safeJsonLdStringify(meta.jsonLd)}\n    </script>`
  ].join("\n");

  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${headInject}\n  </head>`);
  }
  return `<!doctype html><html><head>${headInject}</head><body><div id="root"></div></body></html>`;
}

function readSpaHtmlTemplate(candidatePaths = []) {
  for (const p of candidatePaths) {
    try {
      if (p && fs.existsSync(p)) {
        return fs.readFileSync(p, "utf8");
      }
    } catch (_) {}
  }
  return null;
}

export {
  buildPublicExperienceMeta,
  renderPublicExperienceHtml,
  readSpaHtmlTemplate
};

export default {
  buildPublicExperienceMeta,
  renderPublicExperienceHtml,
  readSpaHtmlTemplate
};
