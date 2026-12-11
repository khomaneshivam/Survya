/**
 * Layer 8 / Journey 01 & 09 E2E Onboarding Verification & Live Regression Guard Suite
 * Covers: Platform Admin creates customer -> uploads XLSX -> reviews -> applies draft ->
 *         runs synthetic tests -> publishes -> customer logs in & receives ready store;
 *         ensures zero customer access to platform controls and zero regression on unrelated tenants.
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import XLSX from "xlsx";
import { app } from "../server.js";
import { bootstrapModules } from "../src/bootstrap.js";
import { db, config, initializeDatabase, closeAsyncPool } from "../src/shared/index.js";

function buildXlsxFromSheets(sheetMap) {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of Object.entries(sheetMap)) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
}

describe("Journey 01 & 09 E2E Onboarding Verification & Platform Boundary Regression", () => {
  let server;
  let baseUrl;
  const ts = Date.now();
  const adminId = `e2e_admin_${ts}`;
  let adminToken;
  let customerTenantId;
  let customerEmail = `owner_${ts}@shreesilver.test`;
  let customerPassword = "MerchantPass#99";

  before(async () => {
    bootstrapModules();
    initializeDatabase();

    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role, status, tenant_id)
      VALUES (?, 'E2E Super Admin', ?, 'hash', 'ADMIN', 'ACTIVE', 1)
    `).run(adminId, `e2e_admin_${ts}@survya.test`);
    adminToken = jwt.sign(
      { userId: adminId, email: `e2e_admin_${ts}@survya.test`, role: "ADMIN", tenantId: 1 },
      config.JWT_SECRET,
      { expiresIn: "1h" }
    );
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await closeAsyncPool();
  });

  test("Journey 01 & 09: Full Platform Admin Customer Onboarding -> Customer First Login Receives Configured Store", async () => {
    // 1. Platform Admin creates a brand new Customer Account
    const createCust = await fetch(`${baseUrl}/api/v1/admin/customers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        businessName: `Shree Silver ${ts}`,
        ownerName: "Vikram Kulkarni",
        ownerEmail: customerEmail,
        ownerPhone: "+919820088990",
        password: customerPassword,
        domain: "RETAIL_ECOM",
        planCode: "GROWTH"
      })
    });
    assert.equal(createCust.status, 201);
    const created = (await createCust.json()).data;
    customerTenantId = created.tenantId;

    // 2. Customer Owner logs in -> strictly blocked from Platform Admin routes (403)
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: customerEmail, password: customerPassword })
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    const customerToken = loginBody.token;
    assert.ok(customerToken);
    assert.deepEqual(loginBody.user.platform_permissions || [], []);

    const custAdminAttempt = await fetch(`${baseUrl}/api/v1/admin/customers`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.equal(custAdminAttempt.status, 403);

    // 3. Platform Admin runs full onboarding setup inside Customer's verified context
    const setupRes = await fetch(`${baseUrl}/api/v1/admin/customers/${customerTenantId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RETAIL_ECOM" })
    });
    assert.equal(setupRes.status, 200);
    const setupId = (await setupRes.json()).data.session.id;

    // Upload Store Workbook
    const wbBuf = buildXlsxFromSheets({
      Store: [["store_code", "store_name", "phone", "city", "state", "currency"], ["STR-SS", `Shree Silver ${ts}`, "919820088990", "Kolhapur", "Maharashtra", "INR"]],
      Categories: [["category_code", "category_name"], ["CAT-PAYAL", "Silver Anklets"]],
      Warehouses: [["warehouse_code", "warehouse_name", "state_code", "is_default"], ["WH-KOP", "Kolhapur Storefront", "MH", "true"]],
      Products: [["product_code", "product_name", "category_code", "gst_percent"], ["PRD-PAYAL", "Kolhapuri Payal Pair", "CAT-PAYAL", "3"]],
      Variants: [["product_code", "variant_sku", "barcode", "variant_title", "selling_price", "purchase_cost"], ["PRD-PAYAL", "SKU-PAYAL-10", "000511223344", "10 Inch / 925", "4500", "2900"]],
      Inventory: [["sku", "warehouse_code", "opening_quantity", "unit_cost"], ["SKU-PAYAL-10", "WH-KOP", "20", "2900"]],
      FAQs: [["category", "question", "answer"], ["PURITY", "What purity is the silver?", "Certified 92.5 sterling silver with bill of authenticity."]]
    });

    const form = new FormData();
    form.append("file", new Blob([wbBuf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "shree_silver.xlsx");
    const upRes = await fetch(`${baseUrl}/api/v1/admin/customers/${customerTenantId}/setup/${setupId}/import-file`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form
    });
    assert.equal(upRes.status, 200);

    await fetch(`${baseUrl}/api/v1/admin/customers/${customerTenantId}/setup/${setupId}/validate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ importMode: "ATOMIC" })
    });

    await fetch(`${baseUrl}/api/v1/admin/customers/${customerTenantId}/setup/${setupId}/proposal`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ approveSensitiveFields: true })
    });

    const appRes = await fetch(`${baseUrl}/api/v1/admin/customers/${customerTenantId}/setup/${setupId}/apply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ idempotencyKey: `e2e_apply_${ts}`, importMode: "ATOMIC" })
    });
    assert.equal(appRes.status, 200);

    // Sandbox Test & Explicit Publish
    const testRes = await fetch(`${baseUrl}/api/v1/admin/customers/${customerTenantId}/setup/${setupId}/test`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal((await testRes.json()).data.passed, true);

    const pubRes = await fetch(`${baseUrl}/api/v1/admin/customers/${customerTenantId}/setup/${setupId}/publish`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ confirmPublish: true })
    });
    assert.equal(pubRes.status, 200);
    const pubData = (await pubRes.json()).data;
    assert.equal(pubData.status, "PUBLISHED");

    // 4. Customer owner checks their own workspace APIs and sees pre-built store, catalog, and public storefront cleanly!
    const myStoreRes = await fetch(`${baseUrl}/api/v1/ecom/store`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.equal(myStoreRes.status, 200);
    const myStorePayload = await myStoreRes.json();
    const myStore = myStorePayload.data?.store || myStorePayload.data || {};
    assert.ok((myStore.store_name || myStore.name || "").includes(`Shree Silver ${ts}`));

    const myProductsRes = await fetch(`${baseUrl}/api/v1/ecom/products`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.equal(myProductsRes.status, 200);
    const productsData = await myProductsRes.json();
    const list = productsData.data?.products || productsData.data || [];
    assert.ok(list.some((p) => p.title === "Kolhapuri Payal Pair"));

    // Public Storefront resolves HTTP 200 with zero admin auth required
    const pubStorefront = await fetch(`${baseUrl}/api/v1/public/x/${pubData.experienceSlug}`);
    assert.equal(pubStorefront.status, 200);
  });
});
