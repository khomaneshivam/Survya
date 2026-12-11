/**
 * Layers 4 & 5 Automated Security & Discovery Tests
 * Covers: SafeUrlResolver (TC-027..TC-042 SSRF/DNS rebinding/redirects/limits),
 *         Google Business Discovery & Places Attribution/Degradation (TC-011..TC-026),
 *         Merchant Website Extraction & robots.txt compliance.
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { app } from "../server.js";
import { bootstrapModules } from "../src/bootstrap.js";
import {
  db,
  config,
  initializeDatabase,
  closeAsyncPool,
  setSetting,
  assertUrlSafeSync,
  resolveAndPinHost,
  safeFetch
} from "../src/shared/index.js";
import {
  googlePlacesProvider,
  websiteExtractionService
} from "../src/modules/onboarding/index.js";

function makeMockResponse({ status = 200, headers = {}, body = "" }) {
  const buf = Buffer.from(body, "utf8");
  const hdrMap = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      forEach: (cb) => hdrMap.forEach((v, k) => cb(v, k)),
      get: (k) => hdrMap.get(String(k).toLowerCase()) || null
    },
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    json: async () => JSON.parse(body || "{}")
  };
}

describe("Layers 4 & 5: SafeUrlResolver SSRF, Google Discovery & Website Extraction", () => {
  let server;
  let baseUrl;
  const ts = Date.now();
  const adminId = `l45_admin_${ts}`;
  let adminToken;
  let tenantId;
  let otherTenantId;
  let setupId;
  let otherSetupId;

  const publicDns = async () => [{ address: "93.184.216.34", family: 4 }];

  before(async () => {
    bootstrapModules();
    initializeDatabase();

    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role, status, tenant_id)
      VALUES (?, 'Layer45 Plat Admin', ?, 'hash', 'ADMIN', 'ACTIVE', 1)
    `).run(adminId, `l45_admin_${ts}@survya.test`);
    adminToken = jwt.sign(
      { userId: adminId, email: `l45_admin_${ts}@survya.test`, role: "ADMIN", tenantId: 1 },
      config.JWT_SECRET,
      { expiresIn: "1h" }
    );

    tenantId = Number(
      db.prepare(`
        INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, onboarding_status)
        VALUES (?, ?, 'ACTIVE', 'GROWTH', 'RETAIL_ECOM', '["RETAIL_ECOM"]', 'NOT_STARTED')
      `).run(`Verma Optics ${ts}`, `verma-optics-${ts}`).lastInsertRowid
    );

    otherTenantId = Number(
      db.prepare(`
        INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, onboarding_status)
        VALUES (?, ?, 'ACTIVE', 'STARTER', 'HOSPITALITY', '["HOSPITALITY"]', 'NOT_STARTED')
      `).run(`Other Biz ${ts}`, `other-biz-${ts}`).lastInsertRowid
    );

    const s1 = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RETAIL_ECOM" })
    });
    setupId = (await s1.json()).data.session.id;

    const s2 = await fetch(`${baseUrl}/api/v1/admin/customers/${otherTenantId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "HOSPITALITY" })
    });
    otherSetupId = (await s2.json()).data.session.id;
  });

  after(async () => {
    setSetting("GOOGLE_MAPS_API_KEY", "");
    if (server) await new Promise((resolve) => server.close(resolve));
    await closeAsyncPool();
  });

  test("TC-027..TC-037: SafeUrlResolver blocks SSRF, metadata, obfuscated IPs, DNS rebinding, credentials, bad redirects & size limits", async () => {
    const blockedUrls = [
      "http://merchant.example", // non-HTTPS blocked by default
      "file:///etc/passwd",
      "ftp://files.example/list",
      "https://localhost/admin",
      "https://127.0.0.1/status",
      "https://169.254.169.254/latest/meta-data",
      "https://metadata.google.internal/computeMetadata/v1/",
      "https://10.0.0.8/internal",
      "https://192.168.1.1/router",
      "https://172.16.4.2/db",
      "https://100.64.0.5/cgnat",
      "https://[::1]/local6",
      "https://[fe80::1]/link",
      "https://[fc00::5]/ula",
      "https://[::ffff:127.0.0.1]/mapped",
      "https://[::ffff:7f00:1]/mappedhex",
      "https://2130706433/",
      "https://0x7f000001/",
      "https://0177.0.0.1/",
      "https://user:pass@merchant.example/",
      "https://merchant.example:22/"
    ];

    for (const u of blockedUrls) {
      assert.throws(() => assertUrlSafeSync(u, { allowHttp: false }), (e) => ["SSRF_BLOCKED", "PROTOCOL_BLOCKED", "INVALID_URL"].includes(e.code), `Expected block on ${u}`);
    }

    // DNS rebinding / dual-record mixed public + internal IP rejection
    await assert.rejects(
      () => resolveAndPinHost("https://rebind.example/", {
        dnsLookupFn: async () => [{ address: "93.184.216.34", family: 4 }, { address: "169.254.169.254", family: 4 }]
      }),
      (e) => e.code === "SSRF_BLOCKED"
    );

    // Redirect hopping to private IP blocked
    await assert.rejects(
      () => safeFetch("https://safe.example/start", {
        dnsLookupFn: publicDns,
        fetchImpl: async () => makeMockResponse({ status: 302, headers: { location: "https://127.0.0.1/secret" } })
      }),
      (e) => e.code === "SSRF_BLOCKED"
    );

    // > 5 redirects blocked
    await assert.rejects(
      () => safeFetch("https://safe.example/loop", {
        dnsLookupFn: publicDns,
        maxRedirects: 5,
        fetchImpl: async () => makeMockResponse({ status: 302, headers: { location: "https://safe.example/loop2" } })
      }),
      (e) => e.code === "TOO_MANY_REDIRECTS"
    );

    // Strip Cookie & Authorization outbound headers + cap response > maxBytes
    let seenHeaders = null;
    const okRes = await safeFetch("https://safe.example/page", {
      headers: { Cookie: "session=secret", Authorization: "Bearer mysecret", "X-Custom": "safe" },
      dnsLookupFn: publicDns,
      fetchImpl: async (_url, opts) => {
        seenHeaders = opts.headers;
        return makeMockResponse({ status: 200, body: "hello ok" });
      }
    });
    assert.equal(okRes.status, 200);
    assert.equal(seenHeaders.Cookie, undefined);
    assert.equal(seenHeaders.Authorization, undefined);
    assert.equal(seenHeaders["X-Custom"], "safe");

    await assert.rejects(
      () => safeFetch("https://safe.example/huge", {
        maxBytes: 100,
        dnsLookupFn: publicDns,
        fetchImpl: async () => makeMockResponse({ status: 200, body: "x".repeat(500) })
      }),
      (e) => e.code === "RESPONSE_TOO_LARGE"
    );
  });

  test("TC-011..TC-026: Google Link Resolution, FieldMask Minimal API, Attribution, Disambiguation & Graceful Degradation", async () => {
    // 1. Disallowed host rejected
    const badRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantId}/setup/${setupId}/discover`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ googleMapsUrl: "https://notgoogle.example/maps" })
    });
    assert.equal(badRes.status, 400);
    assert.equal((await badRes.json()).code, "INVALID_GOOGLE_LINK");

    // 2. Graceful degradation when GOOGLE_MAPS_API_KEY is missing (NO 500 crash!)
    setSetting("GOOGLE_MAPS_API_KEY", "");
    const noKeyRes = await googlePlacesProvider.discoverGoogleBusiness({
      customerId: tenantId,
      setupId,
      query: "Verma Optics",
      city: "Pune",
      adminUser: { id: adminId }
    });
    assert.equal(noKeyRes.degraded, true);
    assert.equal(noKeyRes.degradedCode, "NO_PROVIDER_KEY");

    // 3. Mock Google short link resolution + Places API (New) Search & verify minimal FieldMask + no reviews/photos stored
    setSetting("GOOGLE_MAPS_API_KEY", "test_places_key_secret_999");
    let capturedFieldMask = "";
    const discRes = await googlePlacesProvider.discoverGoogleBusiness({
      customerId: tenantId,
      setupId,
      googleMapsUrl: "https://maps.app.goo.gl/vermaShortLink",
      adminUser: { id: adminId },
      dnsLookupFn: publicDns,
      fetchFn: async (url, opts = {}) => {
        if (String(url).includes("maps.app.goo.gl")) {
          return makeMockResponse({
            status: 302,
            headers: { location: "https://www.google.com/maps/place/Verma+Optics/@18.5204,73.8567,17z?query_place_id=ChIJVermaOptics123" }
          });
        }
        if (String(url).includes("www.google.com/maps")) {
          return makeMockResponse({ status: 200, body: "<html><title>Verma Optics</title></html>" });
        }
        if (String(url).includes("places.googleapis.com/v1/places/")) {
          capturedFieldMask = opts.headers["X-Goog-FieldMask"] || "";
          return makeMockResponse({
            status: 200,
            body: JSON.stringify({
              id: "ChIJVermaOptics123",
              displayName: { text: "Verma Optics" },
              formattedAddress: "12 MG Road, Pune",
              location: { latitude: 18.5204, longitude: 73.8567 },
              primaryType: "optician",
              types: ["store"],
              websiteUri: "https://vermaoptics.example",
              nationalPhoneNumber: "+91 98200 11122",
              reviews: [{ text: "FAKE_SHOULD_NOT_SAVE" }],
              photos: [{ name: "places/photo/1" }]
            })
          });
        }
        throw new Error(`Unexpected URL ${url}`);
      }
    });

    assert.equal(discRes.degraded, false);
    assert.ok(!capturedFieldMask.includes("reviews"));
    assert.ok(!capturedFieldMask.includes("photos"));
    assert.ok(!capturedFieldMask.includes("rating"));
    assert.equal(discRes.requiresConfirmation, true);
    assert.equal(discRes.candidates[0].placeId, "ChIJVermaOptics123");
    assert.match(discRes.attribution.requiredDisplayText, /Google Places/i);

    // 4. Confirm selected place via HTTP API -> persists ONLY place_id permanently, never reviews/photos!
    const confRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantId}/setup/${setupId}/discover/confirm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        placeId: "ChIJVermaOptics123",
        websiteUrl: "https://vermaoptics.example",
        confirmCoordinates: true,
        latitude: 18.5204,
        longitude: 73.8567
      })
    });
    assert.equal(confRes.status, 200);
    const sess = db.prepare("SELECT selected_place_id, website_url FROM customer_setup_sessions WHERE id = ?").get(setupId);
    assert.equal(sess.selected_place_id, "ChIJVermaOptics123");
    const srcs = db.prepare("SELECT ephemeral_payload_json FROM business_import_sources WHERE setup_session_id = ? AND source_type = 'GOOGLE_PLACES'").all(setupId);
    for (const s of srcs) {
      assert.ok(!String(s.ephemeral_payload_json || "").includes("FAKE_SHOULD_NOT_SAVE"));
    }

    // 5. Cross-tenant confirmation denied (403)
    const crossConf = await fetch(`${baseUrl}/api/v1/admin/customers/${otherTenantId}/setup/${setupId}/discover/confirm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ placeId: "ChIJVermaOptics123" })
    });
    assert.equal(crossConf.status, 403);
  });

  test("TC-038..TC-042: Website Extraction obeys robots.txt, bounds pages <=5, parses JSON-LD/Contacts & handles SPA/blocks", async () => {
    // 1. robots.txt disallow test
    const robotsBlocked = await websiteExtractionService.extractMerchantWebsite({
      customerId: otherTenantId,
      setupId: otherSetupId,
      websiteUrl: "https://blockedsite.example/",
      dnsLookupFn: publicDns,
      fetchFn: async (url) => {
        if (String(url).endsWith("/robots.txt")) {
          return makeMockResponse({ status: 200, body: "User-agent: *\nDisallow: /" });
        }
        return makeMockResponse({ status: 200, body: "<html><body>Should not crawl</body></html>" });
      }
    });
    assert.equal(robotsBlocked.blocked, true);
    assert.equal(robotsBlocked.blockerCode, "ROBOTS_DISALLOWED");

    // 2. Clean merchant site crawl capped at maxPages=3 (despite homepage listing 8 links) + JSON-LD extraction
    const mockHtmlHome = `
      <html>
        <head>
          <title>Verma Optics Store</title>
          <meta name="description" content="Prescription frames and sunglasses in Pune" />
          <meta property="og:image" content="https://vermaoptics.example/logo.png" />
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "Store",
              "name": "Verma Optics",
              "telephone": "+919820011122",
              "email": "care@vermaoptics.example",
              "address": { "streetAddress": "12 MG Road", "addressLocality": "Pune", "addressRegion": "Maharashtra" }
            }
          </script>
        </head>
        <body>
          <script>window.secretTracker = "strip_me";</script>
          <h1>Welcome to Verma Optics</h1>
          <a href="/products">Products</a>
          <a href="/faq">FAQ</a>
          <a href="/about">About</a>
          <a href="/contact">Contact</a>
          <a href="/shipping-policy">Shipping</a>
          <a href="/returns">Returns</a>
        </body>
      </html>
    `;
    const mockHtmlProducts = `
      <html><body>
        <script type="application/ld+json">
          {
            "@type": "Product",
            "name": "Titanium Aviator Frame",
            "sku": "FRM-TI-01",
            "offers": { "price": 3200, "priceCurrency": "INR" }
          }
        </script>
        <p>Lightweight titanium frame.</p>
      </body></html>
    `;
    const mockHtmlFaq = `
      <html><body>
        <script type="application/ld+json">
          {
            "@type": "FAQPage",
            "mainEntity": [
              { "@type": "Question", "name": "Do you make power lenses?", "acceptedAnswer": { "@type": "Answer", "text": "Yes, single vision and progressive lenses fitted in 48 hours." } }
            ]
          }
        </script>
      </body></html>
    `;

    const webRes = await websiteExtractionService.extractMerchantWebsite({
      customerId: tenantId,
      setupId,
      websiteUrl: "https://vermaoptics.example",
      maxPages: 3,
      dnsLookupFn: publicDns,
      fetchFn: async (url) => {
        const u = String(url);
        if (u.endsWith("/robots.txt")) return makeMockResponse({ status: 404, body: "" });
        if (u.endsWith("/products")) return makeMockResponse({ status: 200, body: mockHtmlProducts });
        if (u.endsWith("/faq")) return makeMockResponse({ status: 200, body: mockHtmlFaq });
        return makeMockResponse({ status: 200, body: mockHtmlHome });
      }
    });

    assert.equal(webRes.pagesCrawled, 3); // Strictly capped <= maxPages (3)
    assert.equal(webRes.extracted.identity.name, "Verma Optics");
    assert.equal(webRes.extracted.contacts.phone, "+919820011122");
    assert.equal(webRes.extracted.contacts.email, "care@vermaoptics.example");
    assert.equal(webRes.extracted.products[0].sku, "FRM-TI-01");
    assert.equal(webRes.extracted.products[0].price, 3200);
    assert.equal(webRes.extracted.faqs[0].question, "Do you make power lenses?");
    assert.ok(!JSON.stringify(webRes.extracted.pageTexts).includes("strip_me"));

    // Verify source recorded under WEBSITE scope
    const srcRow = db.prepare("SELECT policy_classification, eligible_for_ai FROM business_import_sources WHERE setup_session_id = ? AND source_type = 'WEBSITE' ORDER BY id DESC LIMIT 1").get(setupId);
    assert.equal(srcRow.policy_classification, "MERCHANT_PERMITTED");
    assert.equal(Number(srcRow.eligible_for_ai), 1);
  });
});
