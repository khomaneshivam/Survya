import test from "node:test";
import assert from "node:assert/strict";
import { app } from "../server.js";
import { db } from "../src/shared/index.js";
import {
  ecomStoreService,
  ecomCatalogService,
  ecomCartCheckoutService,
  ecomPaymentService,
  ecomAnalyticsService
} from "../src/modules/ecommerce/index.js";
import {
  inappExperienceService
} from "../src/modules/studio/index.js";
import {
  paymentPayoutService
} from "../src/modules/auth-tenants/index.js";
import {
  chatLinkService,
  resolveWorkspaceWabaState
} from "../src/modules/whatsapp/index.js";
import { closeTestResources } from "./helpers/testFixtures.js";

let server;
let baseUrl;
const createdTenants = [];
const createdUserIds = [];

test.before(() => {
  server = app.listen(0);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  for (const tid of createdTenants) {
    try {
      db.prepare("DELETE FROM ecom_payment_attempts WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM ecom_sales_invoices WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM universal_transaction_items WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM universal_transactions WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM ecom_inventory_movements WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM ecom_inventory_balances WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM ecom_product_variants WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM catalog_items WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM ecom_warehouses WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM ecom_stores WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM inapp_screens WHERE experience_id IN (SELECT id FROM inapp_experiences WHERE tenant_id = ?)").run(tid);
      db.prepare("DELETE FROM inapp_experiences WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM business_entities WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM chat_link_events WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM chat_links WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM customer_replies WHERE COALESCE(tenant_id, 1) = ?").run(tid);
      db.prepare("DELETE FROM audit_logs WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM tenant_user_memberships WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM users WHERE tenant_id = ?").run(tid);
      db.prepare("DELETE FROM tenants WHERE id = ?").run(tid);
    } catch (_) {}
  }
  for (const uid of createdUserIds) {
    try {
      db.prepare("DELETE FROM users WHERE id = ?").run(uid);
    } catch (_) {}
  }
  await closeTestResources(server);
});

test("R1: robots.txt and sitemap.xml expose /privacy, /terms, and /refund-policy", async () => {
  const robotsRes = await fetch(`${baseUrl}/robots.txt`);
  assert.equal(robotsRes.status, 200);
  const robotsTxt = await robotsRes.text();
  assert.match(robotsTxt, /Allow:\s*\/privacy/);
  assert.match(robotsTxt, /Allow:\s*\/terms/);
  assert.match(robotsTxt, /Allow:\s*\/refund-policy/);

  const sitemapRes = await fetch(`${baseUrl}/sitemap.xml`);
  assert.equal(sitemapRes.status, 200);
  const xml = await sitemapRes.text();
  assert.ok(xml.includes("/privacy"));
  assert.ok(xml.includes("/terms"));
  assert.ok(xml.includes("/refund-policy"));
});

test("R2: POST /api/auth/register enforces acceptedTerms and logs consent timestamp", async () => {
  const ts = Date.now();
  const rejectRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Consent Missing User",
      email: `noconsent_${ts}@example.test`,
      phone: "919900001111",
      password: "Password@123"
    })
  });
  assert.equal(rejectRes.status, 400);

  const okRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Audit Retail Merchant",
      businessName: "Verdian Heritage Co",
      domain: "RETAIL_ECOM",
      email: `retail_audit_${ts}@example.test`,
      phone: "919900002222",
      password: "Password@123",
      acceptedTerms: true
    })
  });
  assert.equal(okRes.status, 201);
  const okJson = await okRes.json();
  const tenantId = Number(okJson.user.tenant_id);
  createdTenants.push(tenantId);
  createdUserIds.push(okJson.user.id);

  const audit = db.prepare(`
    SELECT metadata_json, details FROM audit_logs
    WHERE tenant_id = ? AND user_id = ? AND action = 'AUTH_REGISTER'
    ORDER BY id DESC LIMIT 1
  `).get(tenantId, okJson.user.id);
  const rawAudit = audit?.metadata_json || audit?.details;
  assert.ok(rawAudit);
  const meta = typeof rawAudit === "string" ? JSON.parse(rawAudit) : rawAudit;
  assert.equal(meta.acceptedTerms, true);
  assert.ok(meta.termsAcceptedAt);

  // R3: Fresh production retail merchant never inherits Tenant 1 fallback credentials and cannot trigger demo seed
  const wabaState = resolveWorkspaceWabaState(tenantId);
  assert.equal(wabaState.connected, false);
  assert.equal(wabaState.mode, "DISCONNECTED");

  const phoneRes = await fetch(`${baseUrl}/api/phone-numbers?activeOnly=true`, {
    headers: { Authorization: `Bearer ${okJson.token}` }
  });
  assert.equal(phoneRes.status, 200);
  const phoneJson = await phoneRes.json();
  assert.equal(phoneJson.meta.connected, false);
  assert.equal(phoneJson.data.length, 0);

  const connectAccRes = await fetch(`${baseUrl}/api/v1/channels/whatsapp/accounts`, {
    headers: { Authorization: `Bearer ${okJson.token}` }
  });
  assert.equal(connectAccRes.status, 200);
  const connectAccJson = await connectAccRes.json();
  assert.equal(connectAccJson.connected, false);

  const seedRes = await fetch(`${baseUrl}/api/v1/ecom/demo/seed`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${okJson.token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({})
  });
  assert.equal(seedRes.status, 403);

  // R4: Storefront isolation, slug deduplication, and 0-screen publish 422 guard
  const storeA = ecomStoreService.getOrCreateStore(tenantId, {});
  const updatedStoreA = ecomStoreService.updateStore(tenantId, storeA.id, {
    store_name: "Verdian Store Alpha",
    store_slug: "verdianverdian",
    free_shipping_threshold: 1499
  }, okJson.user.id);
  assert.equal(updatedStoreA.store_slug, "verdian");

  const customEntityRes = db.prepare(`
    INSERT INTO business_entities (tenant_id, domain, name, slug, phone_e164, city, currency, status)
    VALUES (?, 'CUSTOM', 'Separate Brand Exp', ?, '919900002222', 'Pune', 'INR', 'ACTIVE')
  `).run(tenantId, `sep-brand-${ts}`);
  const sepEntityId = Number(customEntityRes.lastInsertRowid);

  const zeroExp = inappExperienceService.createExperience({
    name: "Separate Experience Zero",
    slug: `sep-exp-${ts}`,
    domain_type: "CUSTOM",
    business_entity_id: sepEntityId
  }, tenantId, okJson.user.id);

  // Attempting to publish a 0-screen non-storefront experience via API returns 422
  const pubRes = await fetch(`${baseUrl}/api/v1/inapp/experiences/${zeroExp.id}/status`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${okJson.token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ status: "PUBLISHED" })
  });
  assert.equal(pubRes.status, 422);

  // Separate experience never bleeds Verdian Store Alpha name or freeShippingThreshold
  inappExperienceService.createScreen(zeroExp.id, { screen_key: "welcome", title: "Welcome" }, tenantId, okJson.user.id);
  inappExperienceService.updateExperienceStatus(zeroExp.id, "PUBLISHED", tenantId, okJson.user.id);

  const pubPayloadRes = await fetch(`${baseUrl}/api/v1/public/x/${zeroExp.slug}`);
  assert.equal(pubPayloadRes.status, 200);
  const pubPayload = await pubPayloadRes.json();
  const expData = pubPayload.data || pubPayload;
  assert.equal(expData.experience.name, "Separate Experience Zero");
  assert.equal(expData.storeConfig, null);

  // R5: Financial & Tax Register reconciliation (COD + Paid order counts + Payout summary)
  const product = ecomCatalogService.createProduct(tenantId, storeA.id, {
    title: "Handcrafted Ring",
    sku: `RNG-${ts}`,
    base_price: 1000,
    cost_price: 400,
    gst_percent: 18,
    opening_stock: 10
  });
  const variantId = product.variants[0].id;

  const codCheckout = await ecomCartCheckoutService.checkoutOrder(tenantId, storeA.id, {
    storeId: storeA.id,
    customerName: "Ananya Rao",
    customerPhone: "919822112233",
    paymentMethod: "COD",
    deliveryType: "STORE_PICKUP",
    items: [{ catalogItemId: product.id, variantId, quantity: 1 }]
  }, okJson.user.id);

  const overview1 = ecomAnalyticsService.getSalesAndProfitReport(tenantId, storeA.id, {});
  const gst1 = ecomAnalyticsService.getGstTaxReport(tenantId, storeA.id, {});
  assert.equal(gst1.outputTax.total, overview1.taxCollected);
  assert.equal(overview1.codOrdersCount, 1);

  // Capture ONLINE payment for a second order -> Prepaid + Payout summary reconciled
  const onlineCheckout = await ecomCartCheckoutService.checkoutOrder(tenantId, storeA.id, {
    storeId: storeA.id,
    customerName: "Karan Kulkarni",
    customerPhone: "919822112244",
    paymentMethod: "ONLINE",
    deliveryType: "STORE_PICKUP",
    items: [{ catalogItemId: product.id, variantId, quantity: 1 }]
  }, okJson.user.id);

  await ecomPaymentService.captureOrderPayment(tenantId, onlineCheckout.order.id, {
    paymentMethod: "ONLINE",
    amount: onlineCheckout.order.grand_total,
    signatureVerified: true
  }, okJson.user.id);

  const overview2 = ecomAnalyticsService.getSalesAndProfitReport(tenantId, storeA.id, {});
  assert.equal(overview2.prepaidOrdersCount, 1);
  assert.equal(overview2.codOrdersCount, 1);

  const payoutSummary = paymentPayoutService.getPayoutSummary(storeA.entity_id);
  assert.ok(payoutSummary.totalSettledInr >= onlineCheckout.order.grand_total);
  assert.ok(payoutSummary.merchantDirectTransactionsCount >= 1);
  assert.ok(payoutSummary.pendingCollectionsInr >= codCheckout.order.grand_total);

  // R6: Chat Links conversion rate capped <= 100% and unlinked inbound messages excluded from campaign reply rate
  const linkRes = chatLinkService.createLink({
    tenantId,
    userId: okJson.user.id,
    title: "Catalog Inquiry Link",
    slug: `lnk-${ts}`,
    phoneNumber: "919900002222",
    defaultMessage: "Hi, tell me more"
  });
  const linkId = linkRes.id || linkRes.link?.id;
  db.prepare("UPDATE chat_links SET clicks_count = 1, conversations_count = 5 WHERE id = ?").run(linkId);

  const linksSummary = chatLinkService.listLinks({ tenantId, userId: okJson.user.id, isAdmin: true });
  assert.ok(linksSummary.summary.conversionRate <= 100);
  assert.equal(linksSummary.summary.directWhatsappEntries, 4);

  db.prepare(`
    INSERT INTO customer_replies (tenant_id, from_phone, customer_name, message_body, source, user_id)
    VALUES (?, '919877665544', 'Unlinked Chat', 'Hello store', 'WHATSAPP', ?)
  `).run(tenantId, okJson.user.id);

  const reportsRes = await fetch(`${baseUrl}/api/reports/overview`, {
    headers: { Authorization: `Bearer ${okJson.token}` }
  });
  assert.equal(reportsRes.status, 200);
  const reportsJson = await reportsRes.json();
  assert.equal(reportsJson.data.totalReplies, 0);
  assert.ok(reportsJson.data.workspaceInboundMessages >= 1);
  assert.equal(reportsJson.data.replyRate, "0.0%");
});
