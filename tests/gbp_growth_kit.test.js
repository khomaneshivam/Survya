import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { app } from "../server.js";
import { bootstrapModules } from "../src/bootstrap.js";
import {
  db,
  config,
  initializeDatabase,
  closeAsyncPool
} from "../src/shared/index.js";
import {
  validateNoShorteners,
  validateWaMePhoneInput,
  validateGbpActionUrl,
  validateGoogleReviewUrl
} from "../src/modules/auth-tenants/index.js";
import { webhookService } from "../src/modules/whatsapp/index.js";
import { contactCrmService } from "../src/modules/crm-inbox/index.js";
import { reviewBoosterService } from "../src/modules/workflows/index.js";

function extractJsonLdBlocks(html) {
  const matches = [];
  const regex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = regex.exec(html)) !== null) {
    matches.push(JSON.parse(m[1].trim()));
  }
  return matches;
}

describe("Google Business Profile (GBP) Growth Kit End-to-End Suite", () => {
  let server;
  let baseUrl;
  const ts = Date.now();

  let hospTenantId;
  let retailTenantId;
  let hospAdminTok;
  let retailAdminTok;
  let hospExpId;
  let retailExpId;
  let retailStoreId;
  let hospPropId;

  const hospSlug = `gbp-resort-${ts}`;
  const retailSlug = `gbp-store-${ts}`;
  const hospAdminId = `gbp_hosp_admin_${ts}`;
  const retailAdminId = `gbp_ret_admin_${ts}`;
  const hospWabaPhoneId = `waba_gbp_${ts}`;
  const testPhoneOptIn = `9198880${String(ts).slice(-5)}`;
  const testPhoneOptOut = `9197770${String(ts).slice(-5)}`;
  const testPhoneWaInbound = `9196660${String(ts).slice(-5)}`;

  before(async () => {
    bootstrapModules();
    initializeDatabase();

    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    // Create isolated Hospitality Tenant & Property & Experience
    hospTenantId = Number(
      db.prepare(`
        INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, subscription_status)
        VALUES (?, ?, 'ACTIVE', 'GROWTH', 'HOSPITALITY', '["HOSPITALITY"]', 'ACTIVE')
      `).run(`GBP Konkan Retreat ${ts}`, hospSlug).lastInsertRowid
    );

    db.prepare(`
      INSERT INTO users (id, tenant_id, name, email, phone, password_hash, role, status)
      VALUES (?, ?, 'GBP Hosp Owner', ?, '919307382030', 'hash', 'ADMIN', 'ACTIVE')
    `).run(hospAdminId, hospTenantId, `hosp-${ts}@survya.test`);

    hospAdminTok = jwt.sign(
      { id: hospAdminId, email: `hosp-${ts}@survya.test`, role: "ADMIN", tenant_id: hospTenantId },
      config.JWT_SECRET,
      { expiresIn: "1h" }
    );

    db.prepare(`
      INSERT INTO waba_phone_numbers (
        id, tenant_id, display_name, phone_number, phone_number_id, status, is_default, is_active
      ) VALUES (?, ?, 'GBP Konkan Retreat', '+91 9307382030', ?, 'VERIFIED', 1, 1)
    `).run(`waba_row_${ts}`, hospTenantId, hospWabaPhoneId);

    hospPropId = Number(
      db.prepare(`
        INSERT INTO properties (
          tenant_id, name, property_type, description, address, city, state, country,
          phone, check_in_time, check_out_time, cover_image_url, publication_status, delete_status
        ) VALUES (?, ?, 'RESORT', 'Seafront Boutique Sanctuary', 'Palande Beach', 'Dapoli', 'Maharashtra', 'India',
                  '+91 9307382030', '14:00', '11:00', 'https://survya.flex-us.in/assets/dapoli-hero.jpg', 'PUBLISHED', 0)
      `).run(hospTenantId, `GBP Konkan Retreat`).lastInsertRowid
    );

    hospExpId = Number(
      db.prepare(`
        INSERT INTO inapp_experiences (
          tenant_id, name, slug, domain_type, status, active_status, delete_status,
          theme_json, features_json, business_hours_json
        ) VALUES (?, 'GBP Konkan Retreat', ?, 'HOSPITALITY', 'PUBLISHED', 1, 0, ?, ?, ?)
      `).run(
        hospTenantId,
        hospSlug,
        JSON.stringify({ tagline: "Beachfront cottages & Konkan dining", primaryColor: "#2F5219", coverImageUrl: "https://survya.flex-us.in/assets/dapoli-hero.jpg" }),
        JSON.stringify({}),
        JSON.stringify({ open: "08:00", close: "22:00" })
      ).lastInsertRowid
    );

    // Create isolated Retail Tenant & Storefront & Experience
    retailTenantId = Number(
      db.prepare(`
        INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, subscription_status)
        VALUES (?, ?, 'ACTIVE', 'GROWTH', 'RETAIL_ECOM', '["RETAIL_ECOM"]', 'ACTIVE')
      `).run(`GBP Omkar Crafts ${ts}`, retailSlug).lastInsertRowid
    );

    db.prepare(`
      INSERT INTO users (id, tenant_id, name, email, phone, password_hash, role, status)
      VALUES (?, ?, 'GBP Retail Owner', ?, '919112233445', 'hash', 'ADMIN', 'ACTIVE')
    `).run(retailAdminId, retailTenantId, `retail-${ts}@survya.test`);

    retailAdminTok = jwt.sign(
      { id: retailAdminId, email: `retail-${ts}@survya.test`, role: "ADMIN", tenant_id: retailTenantId },
      config.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const retailEntityId = Number(
      db.prepare(`
        INSERT INTO business_entities (tenant_id, user_id, domain, name, slug, phone_e164, city, status, active_status, delete_status)
        VALUES (?, ?, 'RETAIL_ECOM', 'GBP Omkar Crafts', ?, '919112233445', 'Pune', 'ACTIVE', 1, 0)
      `).run(retailTenantId, retailAdminId, retailSlug).lastInsertRowid
    );

    retailStoreId = Number(
      db.prepare(`
        INSERT INTO ecom_stores (
          tenant_id, entity_id, store_name, store_slug, state_name, currency, support_phone, banner_url, delete_status
        ) VALUES (?, ?, 'GBP Omkar Crafts', ?, 'Maharashtra', 'INR', '919112233445', 'https://survya.flex-us.in/assets/store-banner.jpg', 0)
      `).run(retailTenantId, retailEntityId, retailSlug).lastInsertRowid
    );

    retailExpId = Number(
      db.prepare(`
        INSERT INTO inapp_experiences (
          tenant_id, business_entity_id, name, slug, domain_type, status, active_status, delete_status,
          theme_json, features_json, business_hours_json
        ) VALUES (?, ?, 'GBP Omkar Crafts', ?, 'RETAIL_ECOM', 'PUBLISHED', 1, 0, ?, ?, ?)
      `).run(
        retailTenantId,
        retailEntityId,
        retailSlug,
        JSON.stringify({ tagline: "Handcrafted gold-plated jewellery", primaryColor: "#7C2D12", coverImageUrl: "https://survya.flex-us.in/assets/store-banner.jpg" }),
        JSON.stringify({}),
        JSON.stringify({ open: "10:00", close: "20:00" })
      ).lastInsertRowid
    );
  });

  after(async () => {
    try {
      for (const tid of [hospTenantId, retailTenantId].filter(Boolean)) {
        db.prepare("DELETE FROM review_booster_logs WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM inapp_visit_events WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM system_job_queue WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM audit_logs WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM whatsapp_messages WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM waba_phone_numbers WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM customer_replies WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM consent_events WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM booking_enquiries WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM universal_transactions WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM inapp_sessions WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM inapp_experiences WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM ecom_stores WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM business_entities WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM properties WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM contacts WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM tenant_settings WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM users WHERE tenant_id = ?").run(tid);
        db.prepare("DELETE FROM tenants WHERE id = ?").run(tid);
      }
    } catch (_) {}

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await closeAsyncPool();
  });

  test("1. GBP Validators reject +, spaces, missing country code, shorteners & wa.me in Booking/Action URLs", () => {
    assert.throws(() => validateWaMePhoneInput("+919307382030"), /Remove the '\+' sign/);
    assert.throws(() => validateWaMePhoneInput("91 93073 82030"), /Remove spaces/);
    assert.throws(() => validateWaMePhoneInput("9307382030"), /country code/);
    assert.equal(validateWaMePhoneInput("919307382030"), "919307382030");

    assert.throws(() => validateNoShorteners("https://bit.ly/myresort"), /Link shorteners/);
    assert.throws(() => validateNoShorteners("https://tinyurl.com/abc"), /Link shorteners/);
    assert.throws(() => validateGbpActionUrl("https://wa.me/919307382030"), /rejects messaging links/);
    assert.ok(validateGbpActionUrl("https://survya.flex-us.in/x/konkantrip-beach-resort-concierge?utm_source=google_maps"));

    assert.throws(() => validateGoogleReviewUrl("https://bit.ly/rev"), /Link shorteners/);
    assert.equal(validateGoogleReviewUrl("https://g.page/r/Cdemo123/review"), "https://g.page/r/Cdemo123/review");
    assert.equal(validateGoogleReviewUrl("https://search.google.com/local/writereview?placeid=xyz"), "https://search.google.com/local/writereview?placeid=xyz");
  });

  test("2. GET /robots.txt allows Googlebot & Google-InspectionTool on /x/ and GET /x/:slug injects dynamic HTML + JSON-LD", async () => {
    const robRes = await fetch(`${baseUrl}/robots.txt`);
    assert.equal(robRes.status, 200);
    const robots = await robRes.text();
    assert.ok(robots.includes("User-agent: Googlebot"));
    assert.ok(robots.includes("User-agent: Google-InspectionTool"));
    assert.ok(robots.includes("Allow: /x/"));
    assert.ok(!robots.includes("Disallow: /x/"));

    // Hospitality SSR Check
    const hospRes = await fetch(`${baseUrl}/x/${hospSlug}`);
    assert.equal(hospRes.status, 200);
    const hospHtml = await hospRes.text();
    assert.ok(hospHtml.includes("<title>GBP Konkan Retreat — Book Direct</title>"), "Dynamic title must be injected");
    assert.ok(hospHtml.includes('name="description"') && hospHtml.includes("Dapoli, Maharashtra"), "Meta description must include location");
    assert.ok(hospHtml.includes('property="og:image"') && hospHtml.includes("dapoli-hero.jpg"), "OG image must reflect tenant image");
    assert.ok(hospHtml.includes('content="index, follow"'), "Published storefront must be indexable");
    const hospSchemas = extractJsonLdBlocks(hospHtml);
    assert.equal(hospSchemas.length, 1, "Should replace generic SaaS schemas with 1 tenant schema");
    assert.deepEqual(hospSchemas[0]["@type"], ["Hotel", "LodgingBusiness"]);
    assert.equal(hospSchemas[0].telephone, "+91 9307382030");

    // Retail E-Commerce SSR Check
    const retRes = await fetch(`${baseUrl}/x/${retailSlug}`);
    assert.equal(retRes.status, 200);
    const retHtml = await retRes.text();
    assert.ok(retHtml.includes("<title>GBP Omkar Crafts — Online Store</title>"));
    assert.ok(retHtml.includes("store-banner.jpg"));
    const retSchemas = extractJsonLdBlocks(retHtml);
    assert.equal(retSchemas.length, 1);
    assert.deepEqual(retSchemas[0]["@type"], ["Store", "LocalBusiness"]);
  });

  test("3. Studio GBP Kit & Settings Review Booster APIs validate and persist per tenant", async () => {
    const getKitRes = await fetch(`${baseUrl}/api/v1/studio/gbp-kit`, {
      headers: { Authorization: `Bearer ${hospAdminTok}` }
    });
    assert.equal(getKitRes.status, 200);
    const kitJson = await getKitRes.json();
    assert.equal(kitJson.data.whatsapp.digitsOnly, "919307382030");
    assert.ok(kitJson.data.links.chatWhatsapp.url === "https://wa.me/919307382030");
    assert.ok(kitJson.data.links.website.url.includes(`utm_source=google_maps&utm_medium=gbp_website`));
    assert.ok(kitJson.data.links.action.url.includes(`utm_source=google_maps&utm_medium=gbp_action`));

    // Reject '+' in custom phone update
    const badPhoneRes = await fetch(`${baseUrl}/api/v1/studio/gbp-kit`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${hospAdminTok}` },
      body: JSON.stringify({ customWhatsappPhone: "+919307382030" })
    });
    assert.equal(badPhoneRes.status, 400);

    // Reject shortener URL in Review Booster settings
    const badRevRes = await fetch(`${baseUrl}/api/v1/settings/review-booster`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${hospAdminTok}` },
      body: JSON.stringify({ google_review_url: "https://bit.ly/fake", review_booster_enabled: true })
    });
    assert.equal(badRevRes.status, 400);

    // Persist valid GBP checklist + Review Booster settings
    const saveRes = await fetch(`${baseUrl}/api/v1/studio/gbp-kit`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${hospAdminTok}` },
      body: JSON.stringify({
        checklist: { step_whatsapp_chat: true, step_website: true },
        google_review_url: "https://g.page/r/CtestKonkan/review",
        review_booster_enabled: true,
        review_delay_hours: 24
      })
    });
    assert.equal(saveRes.status, 200);
    const savedData = (await saveRes.json()).data;
    assert.equal(savedData.checklist.step_whatsapp_chat, true);
    assert.equal(savedData.reviewBooster.review_booster_enabled, true);
    assert.equal(savedData.reviewBooster.review_delay_hours, 24);
  });

  test("4. End-to-End GBP Attribution (/visit, /enquiry & WhatsApp 'google maps' webhook) populates Studio & Dashboard GBP Metrics", async () => {
    const visitRes = await fetch(`${baseUrl}/api/v1/public/x/${hospSlug}/visit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        utm_source: "google_maps",
        utm_medium: "gbp_product",
        itemRef: "room_12",
        visitorKey: `vk_${ts}`
      })
    });
    assert.equal(visitRes.status, 200);
    assert.equal((await visitRes.json()).data.recorded, true);

    const enqRes = await fetch(`${baseUrl}/api/v1/public/x/${hospSlug}/enquiry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Aarav Deshmukh",
        phone: testPhoneOptIn,
        utm_source: "google_maps",
        utm_medium: "gbp_action",
        itemTitle: "Seafront Cottage"
      })
    });
    assert.equal(enqRes.status, 201);
    const enqData = await enqRes.json();
    assert.equal(enqData.enquiry.utm_source, "google_maps");

    // Simulate inbound WhatsApp first message containing 'Google Maps'
    await webhookService.saveCustomerReply(
      {
        id: `wamid_gbp_${ts}`,
        from: testPhoneWaInbound,
        type: "text",
        text: { body: "Hi! Found you on Google Maps and want cottage pricing" },
        timestamp: String(Math.floor(Date.now() / 1000))
      },
      [{ wa_id: testPhoneWaInbound, profile: { name: "Rohan Joshi" } }],
      { is_simulation: true, metadata: { phone_number_id: hospWabaPhoneId, display_phone_number: "+91 9307382030" } }
    );

    const taggedContact = db.prepare("SELECT * FROM contacts WHERE tenant_id = ? AND phone_e164 = ?").get(hospTenantId, testPhoneWaInbound);
    assert.equal(taggedContact?.utm_source, "google_maps");

    const analyticsRes = await fetch(`${baseUrl}/api/v1/studio/analytics?days=all`, {
      headers: { Authorization: `Bearer ${hospAdminTok}` }
    });
    assert.equal(analyticsRes.status, 200);
    const anJson = await analyticsRes.json();
    assert.ok(anJson.data.gbpMetrics.visits >= 1, "GBP Visits must count attributed visits");
    assert.ok(anJson.data.gbpMetrics.leads >= 2, "GBP Leads must count public + WhatsApp Google Maps leads");

    const dashRes = await fetch(`${baseUrl}/api/v1/dashboard/summary`, {
      headers: { Authorization: `Bearer ${hospAdminTok}` }
    });
    assert.equal(dashRes.status, 200);
    const dashJson = await dashRes.json();
    assert.ok((dashJson.data?.gbp_metrics?.visits ?? 0) >= 1, "Dashboard summary gbp_metrics.visits must be >= 1");
    assert.ok((dashJson.data?.gbp_metrics?.leads ?? 0) >= 2, "Dashboard summary gbp_metrics.leads must be >= 2");
  });

  test("5. Review Booster schedules on CHECKED_OUT, enforces idempotency, blocks opted-out contacts, and logs simulated send to timeline", async () => {
    // Ensure Review Booster enabled cleanly for tenant
    const cfgRes = await fetch(`${baseUrl}/api/v1/settings/review-booster`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${hospAdminTok}` },
      body: JSON.stringify({
        google_review_url: "https://g.page/r/CtestKonkan/review",
        review_booster_enabled: true,
        review_delay_hours: 24
      })
    });
    assert.equal(cfgRes.status, 200);

    const txnOptInRes = db.prepare(`
      INSERT INTO universal_transactions (
        tenant_id, reference_code, transaction_type, source_channel, customer_phone, customer_name,
        subtotal_amount, grand_total, fulfillment_status, utm_source
      ) VALUES (?, ?, 'BOOKING', 'GOOGLE_MAPS', ?, 'Priya Kulkarni', 5000, 5600, 'CONFIRMED', 'google_maps')
    `).run(hospTenantId, `SRV-GBP-IN-${ts}`, testPhoneOptIn);
    const txnOptInId = Number(txnOptInRes.lastInsertRowid);

    // Move Hospitality transaction to CHECKED_OUT via API
    const checkoutRes = await fetch(`${baseUrl}/api/v1/transactions/${txnOptInId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${hospAdminTok}` },
      body: JSON.stringify({ status: "CHECKED_OUT" })
    });
    assert.equal(checkoutRes.status, 200);

    // Idempotency: re-trigger schedule directly — must NOT duplicate
    const dupRes = reviewBoosterService.scheduleReviewBoosterJob({
      tenantId: hospTenantId,
      transactionId: txnOptInId,
      referenceCode: `SRV-GBP-IN-${ts}`,
      customerPhone: testPhoneOptIn
    });
    assert.equal(dupRes.duplicate, true);

    const jobs = db.prepare("SELECT * FROM system_job_queue WHERE tenant_id = ? AND job_type = 'REVIEW_BOOSTER_SEND'").all(hospTenantId);
    assert.equal(jobs.length, 1, "Must enqueue exactly 1 Review Booster job per booking");

    // Process worker job safely in simulation mode
    const rawPayload = typeof jobs[0].payload_json === "string" ? JSON.parse(jobs[0].payload_json) : (jobs[0].payload_json || {});
    const procRes = await reviewBoosterService.processReviewBoosterJob(
      { ...rawPayload, isSimulation: true },
      jobs[0]
    );
    assert.equal(procRes.sent, true);
    assert.equal(procRes.simulated, true);
    assert.ok(procRes.messageBody.includes("https://g.page/r/CtestKonkan/review"));

    // Timeline check
    const timelineRes = contactCrmService.getContactActivityTimeline(hospTenantId, { phone: testPhoneOptIn, limit: 20 });
    assert.ok(
      Array.isArray(timelineRes?.timeline) &&
      timelineRes.timeline.some((e) => e.type === "WHATSAPP_TEMPLATE_SENT" && String(e.description || "").includes("CtestKonkan")),
      "Simulated Review Booster message must appear in Customer Activity Timeline"
    );

    // Opted-out contact protection check
    const optOutContact = contactCrmService.upsertAndEnrichContact(hospTenantId, { phone: testPhoneOptOut, name: "Opt Out Guest" });
    contactCrmService.recordConsentEvent(hospTenantId, {
      contactId: optOutContact.id,
      phone: testPhoneOptOut,
      channel: "WHATSAPP",
      status: "OPTED_OUT",
      source: "STOP_COMMAND"
    });
    const txnOutRes = db.prepare(`
      INSERT INTO universal_transactions (
        tenant_id, reference_code, transaction_type, source_channel, customer_phone, customer_name,
        subtotal_amount, grand_total, fulfillment_status
      ) VALUES (?, ?, 'BOOKING', 'IN_APP', ?, 'Opt Out Guest', 4000, 4480, 'CONFIRMED')
    `).run(hospTenantId, `SRV-GBP-OUT-${ts}`, testPhoneOptOut);

    const optOutSched = reviewBoosterService.scheduleReviewBoosterJob({
      tenantId: hospTenantId,
      transactionId: Number(txnOutRes.lastInsertRowid),
      referenceCode: `SRV-GBP-OUT-${ts}`,
      customerPhone: testPhoneOptOut,
      isSimulation: true
    });
    assert.equal(optOutSched.scheduled, false);
    assert.equal(optOutSched.reason, "OPTED_OUT");

    const optOutProcess = await reviewBoosterService.processReviewBoosterJob({
      tenantId: hospTenantId,
      referenceCode: `SRV-GBP-OUT-${ts}`,
      customerPhone: testPhoneOptOut,
      reviewUrl: "https://g.page/r/CtestKonkan/review",
      isSimulation: true
    });
    assert.equal(optOutProcess.skipped, true);
    assert.equal(optOutProcess.reason, "OPTED_OUT");
  });
});
