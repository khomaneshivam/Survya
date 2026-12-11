/**
 * Layer 8 Backend: Async Worker Context Isolation, Cancellation, Controlled Rollback,
 * Stale Lock Recovery & 500/5000-Row Performance Benchmarks.
 * Covers: TC-007, TC-099..TC-108 & Journeys 04-08.
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import XLSX from "xlsx";
import { app } from "../server.js";
import { bootstrapModules } from "../src/bootstrap.js";
import {
  db,
  config,
  initializeDatabase,
  closeAsyncPool,
  jobWorkerEngine,
  excelSecurityUtil
} from "../src/shared/index.js";
import { onboardingJobHandlers } from "../src/modules/onboarding/index.js";

function buildXlsxFromSheets(sheetMap) {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of Object.entries(sheetMap)) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
}

async function uploadBuffer({ baseUrl, token, customerId, setupId, buffer, filename }) {
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
  const res = await fetch(`${baseUrl}/api/v1/admin/customers/${customerId}/setup/${setupId}/import-file`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

describe("Layer 8: Async Worker Context Isolation, Cancellation, Rollback & Scale Benchmarks", () => {
  let server;
  let baseUrl;
  const ts = Date.now();
  const adminId = `l8_admin_${ts}`;
  let adminToken;
  let tenantXId;
  let tenantYId;
  let tenantZId;

  before(async () => {
    bootstrapModules();
    initializeDatabase();

    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role, status, tenant_id)
      VALUES (?, 'Layer8 Admin', ?, 'hash', 'ADMIN', 'ACTIVE', 1)
    `).run(adminId, `l8_admin_${ts}@survya.test`);
    adminToken = jwt.sign(
      { userId: adminId, email: `l8_admin_${ts}@survya.test`, role: "ADMIN", tenantId: 1 },
      config.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const mkTenant = (label, slug) => Number(
      db.prepare(`
        INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, onboarding_status)
        VALUES (?, ?, 'ACTIVE', 'GROWTH', 'RETAIL_ECOM', '["RETAIL_ECOM"]', 'NOT_STARTED')
      `).run(label, slug).lastInsertRowid
    );

    tenantXId = mkTenant(`Tenant X Silver ${ts}`, `tenant-x-${ts}`);
    tenantYId = mkTenant(`Tenant Y Leather ${ts}`, `tenant-y-${ts}`);
    tenantZId = mkTenant(`Tenant Z Live ${ts}`, `tenant-z-${ts}`);
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await closeAsyncPool();
  });

  test("TC-007 & TC-099..TC-103: Async Worker preserves target tenant context, supports pre-commit cancel & warns after commit", async () => {
    const sx = (await (await fetch(`${baseUrl}/api/v1/admin/customers/${tenantXId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RETAIL_ECOM" })
    })).json()).data.session.id;

    const sy = (await (await fetch(`${baseUrl}/api/v1/admin/customers/${tenantYId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RETAIL_ECOM" })
    })).json()).data.session.id;

    const bufX = buildXlsxFromSheets({
      Store: [["store_code", "store_name"], ["STR-X", `Store X ${ts}`]],
      Categories: [["category_code", "category_name"], ["CAT-X", "Category X"]],
      Warehouses: [["warehouse_code", "warehouse_name", "is_default"], ["WH-X", "WH X", "true"]],
      Products: [["product_code", "product_name", "category_code", "gst_percent"], ["PX-1", "Worker Silver Ring", "CAT-X", "3"]],
      Variants: [["product_code", "variant_sku", "variant_title", "selling_price"], ["PX-1", "SKU-X1", "Standard", "1999"]],
      Inventory: [["sku", "warehouse_code", "opening_quantity"], ["SKU-X1", "WH-X", "15"]]
    });

    const bufY = buildXlsxFromSheets({
      Store: [["store_code", "store_name"], ["STR-Y", `Store Y ${ts}`]],
      Categories: [["category_code", "category_name"], ["CAT-Y", "Category Y"]],
      Warehouses: [["warehouse_code", "warehouse_name", "is_default"], ["WH-Y", "WH Y", "true"]],
      Products: [["product_code", "product_name", "category_code", "gst_percent"], ["PY-1", "Cancelled Item", "CAT-Y", "12"]],
      Variants: [["product_code", "variant_sku", "variant_title", "selling_price"], ["PY-1", "SKU-Y1", "Std", "999"]]
    });

    await uploadBuffer({ baseUrl, token: adminToken, customerId: tenantXId, setupId: sx, buffer: bufX, filename: "x.xlsx" });
    await fetch(`${baseUrl}/api/v1/admin/customers/${tenantXId}/setup/${sx}/validate`, {
      method: "POST", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ importMode: "ATOMIC" })
    });
    await fetch(`${baseUrl}/api/v1/admin/customers/${tenantXId}/setup/${sx}/proposal`, {
      method: "PUT", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ approveSensitiveFields: true })
    });

    await uploadBuffer({ baseUrl, token: adminToken, customerId: tenantYId, setupId: sy, buffer: bufY, filename: "y.xlsx" });
    await fetch(`${baseUrl}/api/v1/admin/customers/${tenantYId}/setup/${sy}/validate`, {
      method: "POST", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ importMode: "ATOMIC" })
    });
    await fetch(`${baseUrl}/api/v1/admin/customers/${tenantYId}/setup/${sy}/proposal`, {
      method: "PUT", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ approveSensitiveFields: true })
    });

    // Clear any pre-existing leftover pending jobs from prior suites so our queued job executes immediately
    db.prepare("UPDATE system_job_queue SET status = 'CANCELLED' WHERE status = 'PENDING'").run();

    // Enqueue background apply for Tenant X (202 Accepted)
    const asyncX = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantXId}/setup/${sx}/apply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ async: true, idempotencyKey: `bg_x_${ts}` })
    });
    assert.equal(asyncX.status, 202);
    const asyncXData = (await asyncX.json()).data;

    // Simulate Admin switching UI context immediately to Tenant Y & queuing then cancelling Tenant Y job!
    const asyncY = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantYId}/setup/${sy}/apply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ async: true, idempotencyKey: `bg_y_${ts}` })
    });
    assert.equal(asyncY.status, 202);
    const asyncYData = (await asyncY.json()).data;

    // Cancel Tenant Y BEFORE commit
    const cancelY = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantYId}/setup/${sy}/jobs/${asyncYData.importJobId}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(cancelY.status, 200);
    assert.equal((await cancelY.json()).data.cancelled, true);

    // Worker drains pending queue -> MUST apply ONLY Tenant X while skipping cancelled Tenant Y
    while (await jobWorkerEngine.claimAndProcessNextJob()) {}

    assert.equal(Number(db.prepare("SELECT COUNT(*) as c FROM catalog_items WHERE tenant_id = ?").get(tenantXId)?.c || 0), 1);
    assert.equal(Number(db.prepare("SELECT COUNT(*) as c FROM catalog_items WHERE tenant_id = ?").get(tenantYId)?.c || 0), 0);

    // Attempt cancelling Tenant X's already-committed job -> warns rollbackRecommended instead of cancelling
    const cancelCommitted = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantXId}/setup/${sx}/jobs/${asyncXData.importJobId}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(cancelCommitted.status, 200);
    const ccBody = (await cancelCommitted.json()).data;
    assert.equal(ccBody.cancelled, false);
    assert.equal(ccBody.alreadyCommitted, true);
    assert.equal(ccBody.rollbackRecommended, true);

    // Controlled Rollback reverses Tenant X clean draft state completely (inventory zeroed via ADJUSTMENT_OUT, store/items archived)
    const impactOk = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantXId}/setup/${sx}/rollback/impact`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal((await impactOk.json()).data.canRollbackSafely, true);

    const rbRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantXId}/setup/${sx}/rollback`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    assert.equal(rbRes.status, 200);
    const rbBody = (await rbRes.json()).data;
    assert.equal(rbBody.status, "ROLLED_BACK");
    assert.ok(rbBody.reversedCount >= 4);
    assert.equal(Number(db.prepare("SELECT COALESCE(SUM(on_hand_qty), 0) as s FROM ecom_inventory_balances WHERE tenant_id = ?").get(tenantXId)?.s || 0), 0);
    assert.equal(Number(db.prepare("SELECT COUNT(*) as c FROM catalog_items WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(tenantXId)?.c || 0), 0);
  });

  test("TC-104 & TC-107: Unsafe rollback blocked when live transactions exist & Stale worker locks recover cleanly", async () => {
    const sz = (await (await fetch(`${baseUrl}/api/v1/admin/customers/${tenantZId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RETAIL_ECOM" })
    })).json()).data.session.id;

    const bufZ = buildXlsxFromSheets({
      Store: [["store_code", "store_name"], ["STR-Z", `Store Z ${ts}`]],
      Categories: [["category_code", "category_name"], ["CAT-Z", "Category Z"]],
      Products: [["product_code", "product_name", "category_code", "gst_percent"], ["PZ-1", "Live Order Ring", "CAT-Z", "3"]],
      Variants: [["product_code", "variant_sku", "variant_title", "selling_price"], ["PZ-1", "SKU-Z1", "Std", "1500"]]
    });

    await uploadBuffer({ baseUrl, token: adminToken, customerId: tenantZId, setupId: sz, buffer: bufZ, filename: "z.xlsx" });
    await fetch(`${baseUrl}/api/v1/admin/customers/${tenantZId}/setup/${sz}/validate`, {
      method: "POST", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ importMode: "ATOMIC" })
    });
    await fetch(`${baseUrl}/api/v1/admin/customers/${tenantZId}/setup/${sz}/proposal`, {
      method: "PUT", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ approveSensitiveFields: true })
    });
    await fetch(`${baseUrl}/api/v1/admin/customers/${tenantZId}/setup/${sz}/apply`, {
      method: "POST", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ idempotencyKey: `z_apply_${ts}` })
    });

    // Simulate a live customer order placed in universal_transactions
    db.prepare(`
      INSERT INTO universal_transactions (tenant_id, reference_code, transaction_type, source_channel, customer_phone, grand_total, created_at)
      VALUES (?, ?, 'ORDER', 'INAPP', '919820012345', 1545, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 SECOND))
    `).run(tenantZId, `TXN_LIVE_${ts}`);

    const rbBlocked = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantZId}/setup/${sz}/rollback`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    assert.equal(rbBlocked.status, 409);
    assert.equal((await rbBlocked.json()).code, "UNSAFE_ROLLBACK_BLOCKED");

    // Stale lock recovery test (TC-107)
    db.prepare(`
      INSERT INTO business_import_jobs (tenant_id, setup_session_id, job_kind, status, started_at, created_by)
      VALUES (?, ?, 'APPLY', 'APPLYING', DATE_SUB(UTC_TIMESTAMP(), INTERVAL 25 MINUTE), 'worker')
    `).run(tenantZId, sz);
    const rec = onboardingJobHandlers.recoverStaleOnboardingJobs({ staleMinutes: 10 });
    assert.ok(rec.recoveredCount >= 1);
  });

  test("TC-108 & Performance Benchmark: 500-row XLSX validates <10s and 5,000-row CSV parses within memory bounds", async () => {
    const perfTenantId = Number(
      db.prepare(`
        INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, onboarding_status)
        VALUES (?, ?, 'ACTIVE', 'ENTERPRISE', 'RETAIL_ECOM', '["RETAIL_ECOM"]', 'NOT_STARTED')
      `).run(`Perf Store ${ts}`, `perf-store-${ts}`).lastInsertRowid
    );
    const sp = (await (await fetch(`${baseUrl}/api/v1/admin/customers/${perfTenantId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RETAIL_ECOM" })
    })).json()).data.session.id;

    // 1. 500-row multi-sheet XLSX benchmark via real HTTP upload + validate
    const prodRows = [["product_code", "product_name", "category_code", "gst_percent"]];
    const varRows = [["product_code", "variant_sku", "variant_title", "selling_price", "purchase_cost"]];
    for (let i = 1; i <= 500; i++) {
      prodRows.push([`P-${i}`, `Catalog Product ${i}`, "CAT-BULK", "12"]);
      varRows.push([`P-${i}`, `SKU-B-${String(i).padStart(4, "0")}`, "Default", String(100 + i), "50"]);
    }
    const buf500 = buildXlsxFromSheets({
      Categories: [["category_code", "category_name"], ["CAT-BULK", "Bulk Catalog"]],
      Products: prodRows,
      Variants: varRows
    });

    const t0 = Date.now();
    const up500 = await uploadBuffer({ baseUrl, token: adminToken, customerId: perfTenantId, setupId: sp, buffer: buf500, filename: "bench500.xlsx" });
    assert.equal(up500.status, 200);
    const val500 = await fetch(`${baseUrl}/api/v1/admin/customers/${perfTenantId}/setup/${sp}/validate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ importMode: "ATOMIC" })
    });
    assert.equal(val500.status, 200);
    const elapsed500Ms = Date.now() - t0;
    assert.ok(elapsed500Ms < 10000, `500-row upload + validation took ${elapsed500Ms}ms (limit 10000ms)`);

    // 2. 5,000-row CSV safe parse memory & latency check
    const lines5k = ["product_code,product_name,sku,selling_price,opening_quantity"];
    for (let i = 1; i <= 5000; i++) {
      lines5k.push(`BULK-${i},Product Item ${i},000${i},${199 + (i % 100)},10`);
    }
    const csv5kBuf = Buffer.from(lines5k.join("\n"), "utf8");
    const heapBefore = process.memoryUsage().heapUsed;
    const t5k = Date.now();
    const parsed5k = excelSecurityUtil.parseSpreadsheetSafely({
      buffer: csv5kBuf,
      originalname: "bench5000.csv",
      maxRows: 5000
    });
    const elapsed5kMs = Date.now() - t5k;
    const heapDeltaMb = (process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024);
    assert.equal(parsed5k.totalDataRows, 5000);
    assert.ok(elapsed5kMs < 8000, `5,000-row parse took ${elapsed5kMs}ms`);
    assert.ok(heapDeltaMb < 256, `5,000-row heap growth ${heapDeltaMb.toFixed(1)}MB exceeded safety limit`);
    console.log(`[Perf Benchmark] 500-row HTTP upload+validate=${elapsed500Ms}ms; 5,000-row CSV parse=${elapsed5kMs}ms (heapDelta=${heapDeltaMb.toFixed(1)}MB)`);
  });
});
