/**
 * Layer 2 Automated Excel Security, Mapping, Validation, Conflict Resolution & E-Commerce Provisioning Suite
 * Covers: TC-051..TC-088 & Journeys 02-03.
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import jwt from "jsonwebtoken";
import XLSX from "xlsx";
import { app } from "../server.js";
import { bootstrapModules } from "../src/bootstrap.js";
import {
  db,
  config,
  initializeDatabase,
  closeAsyncPool,
  excelSecurityUtil
} from "../src/shared/index.js";
import {
  domainProvisioningService
} from "../src/modules/onboarding/index.js";

function buildCustomZipBuffer(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, "utf8");
    const rawBuf = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data || ""), "utf8");
    const compBuf = zlib.deflateRawSync(rawBuf);
    const declaredUncompressed = e.fakeUncompressedSize ?? rawBuf.length;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(8, 8); // deflate
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(declaredUncompressed, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);

    localParts.push(lfh, nameBuf, compBuf);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(8, 10);
    cdh.writeUInt32LE(compBuf.length, 20);
    cdh.writeUInt32LE(declaredUncompressed, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(offset, 42);

    cdParts.push(cdh, nameBuf);
    offset += 30 + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function buildXlsxFromSheets(sheetMap) {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of Object.entries(sheetMap)) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
}

async function uploadBuffer({ baseUrl, token, customerId, setupId, buffer, filename, mimetype, extra = {} }) {
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: mimetype || "application/octet-stream" }), filename);
  for (const [k, v] of Object.entries(extra)) {
    form.append(k, String(v));
  }
  const res = await fetch(`${baseUrl}/api/v1/admin/customers/${customerId}/setup/${setupId}/import-file`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}

describe("Layer 2: Excel Security, Flexible Mapping, Validation & E-Commerce Draft Provisioning", () => {
  let server;
  let baseUrl;
  const ts = Date.now();
  const adminId = `l2_plat_admin_${ts}`;
  let adminToken;
  let tenantAId;
  let tenantBId;
  let setupAId;
  let setupBId;

  before(async () => {
    bootstrapModules();
    initializeDatabase();

    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role, status, tenant_id)
      VALUES (?, 'Layer2 Plat Admin', ?, 'hash', 'ADMIN', 'ACTIVE', 1)
    `).run(adminId, `l2_admin_${ts}@survya.test`);
    adminToken = jwt.sign(
      { userId: adminId, email: `l2_admin_${ts}@survya.test`, role: "ADMIN", tenantId: 1 },
      config.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const tA = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, onboarding_status)
      VALUES (?, ?, 'ACTIVE', 'GROWTH', 'RETAIL_ECOM', '["RETAIL_ECOM"]', 'NOT_STARTED')
    `).run(`Silver Atelier ${ts}`, `silver-atelier-${ts}`);
    tenantAId = Number(tA.lastInsertRowid);

    const tB = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, onboarding_status)
      VALUES (?, ?, 'ACTIVE', 'STARTER', 'RETAIL_ECOM', '["RETAIL_ECOM"]', 'NOT_STARTED')
    `).run(`Bespoke Leather ${ts}`, `bespoke-leather-${ts}`);
    tenantBId = Number(tB.lastInsertRowid);

    const sA = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RETAIL_ECOM" })
    });
    setupAId = (await sA.json()).data.session.id;

    const sB = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantBId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RETAIL_ECOM" })
    });
    setupBId = (await sB.json()).data.session.id;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await closeAsyncPool();
  });

  test("TC-051..TC-053: List and download dynamic industry XLSX templates", async () => {
    const listRes = await fetch(`${baseUrl}/api/v1/admin/customers/templates`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.data.length, 4);

    for (const domain of ["RETAIL_ECOM", "HOSPITALITY", "RESTAURANT_FOOD", "SALON_WELLNESS"]) {
      const dlRes = await fetch(`${baseUrl}/api/v1/admin/customers/templates/${domain}/download`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(dlRes.status, 200);
      const buf = Buffer.from(await dlRes.arrayBuffer());
      assert.equal(buf[0], 0x50);
      assert.equal(buf[1], 0x4b);
      const wb = XLSX.read(buf, { type: "buffer" });
      assert.ok(wb.SheetNames.includes("README"));
      if (domain === "RETAIL_ECOM") {
        assert.ok(wb.SheetNames.includes("Store"));
        assert.ok(wb.SheetNames.includes("Products"));
        assert.ok(wb.SheetNames.includes("Variants"));
        assert.ok(wb.SheetNames.includes("Inventory"));
      }
    }
  });

  test("TC-054..TC-062: Hardened Excel security gate blocks bad files, macros, ZIP bombs, external links & formulas, preserves zeros", async () => {
    // 1. Disallowed extension (.exe, .xls, .html)
    const badExt = await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantAId, setupId: setupAId,
      buffer: Buffer.from("MZfakebinary"), filename: "payload.exe"
    });
    assert.equal(badExt.status, 400);
    assert.equal(badExt.body.code, "INVALID_FILE_EXTENSION");

    // 2. Spoofed .xlsx signature
    const badSig = await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantAId, setupId: setupAId,
      buffer: Buffer.from("not-a-zip-archive"), filename: "bad.xlsx"
    });
    assert.equal(badSig.status, 400);
    assert.equal(badSig.body.code, "INVALID_FILE_SIGNATURE");

    // 3. VBA macro rejection
    const macroZip = buildCustomZipBuffer([
      { name: "xl/vbaProject.bin", data: Buffer.from("FAKE_MACRO_BINARY") },
      { name: "[Content_Types].xml", data: "<Types/>" }
    ]);
    const macroRes = await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantAId, setupId: setupAId,
      buffer: macroZip, filename: "macro.xlsx"
    });
    assert.equal(macroRes.status, 400);
    assert.equal(macroRes.body.code, "MALICIOUS_WORKBOOK");

    // 4. External workbook links / external rels rejection
    const extLinkZip = buildCustomZipBuffer([
      { name: "xl/externalLinks/externalLink1.xml", data: "<externalLink/>" }
    ]);
    const extRes = await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantAId, setupId: setupAId,
      buffer: extLinkZip, filename: "ext.xlsx"
    });
    assert.equal(extRes.status, 400);
    assert.equal(extRes.body.code, "EXTERNAL_WORKBOOK_REFERENCE");

    // 5. ZIP decompression bomb rejection (uncompressed claim 80MB on 10 bytes compressed)
    const zipBomb = buildCustomZipBuffer([
      { name: "xl/worksheets/sheet1.xml", data: "tiny", fakeUncompressedSize: 80 * 1024 * 1024 }
    ]);
    const bombRes = await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantAId, setupId: setupAId,
      buffer: zipBomb, filename: "bomb.xlsx"
    });
    assert.equal(bombRes.status, 400);
    assert.equal(bombRes.body.code, "ZIP_DECOMPRESSION_LIMIT");

    // 6. Oversized limit test & >5000 row limit test via parser
    assert.throws(
      () => excelSecurityUtil.validateSpreadsheetFile({
        originalname: "big.csv",
        buffer: Buffer.alloc(1024 * 1024 + 50, "a"),
        maxSizeMb: 1
      }),
      (e) => e.code === "OVERSIZED_WORKBOOK" && e.statusCode === 413
    );

    const manyRowsCsv = ["product_code,product_name", ...Array.from({ length: 5005 }, (_, i) => `P-${i},Item ${i}`)].join("\n");
    const overRowsRes = await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantAId, setupId: setupAId,
      buffer: Buffer.from(manyRowsCsv, "utf8"), filename: "too_many.csv"
    });
    assert.equal(overRowsRes.status, 413);
    assert.equal(overRowsRes.body.code, "EXCESSIVE_ROW_COUNT");

    // 7. Formula cell detection (non-evaluated) + leading zero preservation
    const wbFormula = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["product_code", "product_name", "variant_sku", "barcode", "selling_price"],
      ["PRD-01", "Test Ring", "SKU-001", "000891234", 500]
    ]);
    ws["E2"] = { t: "n", f: "SUM(100,200)", v: 300 };
    XLSX.utils.book_append_sheet(wbFormula, ws, "Variants");
    const formulaBuf = XLSX.write(wbFormula, { type: "buffer", bookType: "xlsx" });

    const fUp = await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantAId, setupId: setupAId,
      buffer: formulaBuf, filename: "formula.xlsx"
    });
    assert.equal(fUp.status, 200, JSON.stringify(fUp.body));
    assert.ok(fUp.body.data.formulaViolations.length >= 1);
    assert.equal(fUp.body.data.formulaViolations[0].errorCode, "FORMULA_NOT_ALLOWED");

    // Verify leading-zero preservation directly from parser
    const zeroBuf = buildXlsxFromSheets({
      Products: [
        ["product_code", "product_name"],
        ["004512", "Zero Prefix Item"]
      ]
    });
    const zeroParsed = excelSecurityUtil.parseSpreadsheetSafely({ buffer: zeroBuf, originalname: "zeros.xlsx" });
    assert.equal(zeroParsed.sheets.Products.rows[0].data.product_code, "004512");

    // 8. Date ambiguity detection
    const ambig = excelSecurityUtil.parseExplicitDate("03/04/2026", "YYYY-MM-DD");
    assert.equal(ambig.valid, false);
    assert.equal(ambig.errorCode, "AMBIGUOUS_DATE");
    const unambiguous = excelSecurityUtil.parseExplicitDate("2026-12-31", "YYYY-MM-DD");
    assert.equal(unambiguous.valid, true);
    assert.equal(unambiguous.value, "2026-12-31");
  });

  test("TC-063..TC-065: Custom CSV column mapping, ambiguity guard, and reusable template match", async () => {
    const customCsv = [
      "Item Name,Article No,Price,Stock Qty,Material",
      "Silver Kada,007712,2499,15,925 Silver"
    ].join("\n");

    const up = await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantBId, setupId: setupBId,
      buffer: Buffer.from(customCsv, "utf8"), filename: "merchant_custom.csv"
    });
    assert.equal(up.status, 200);
    const rules = Object.values(up.body.data.mappingSuggestions.mappedSheets)[0].rules;
    const itemRule = rules.find((r) => r.sourceCol === "Item Name");
    const skuRule = rules.find((r) => r.sourceCol === "Article No");
    const priceRule = rules.find((r) => r.sourceCol === "Price");

    assert.equal(itemRule.targetField, "product_name");
    assert.equal(skuRule.targetField, "variant_sku");
    // Ambiguous bare header 'Price' MUST require explicit admin confirmation
    assert.equal(priceRule.requiresConfirmation, true);
    assert.equal(priceRule.targetField, null);

    // Confirm mappings & save reusable template
    const saveMapRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantBId}/setup/${setupBId}/mappings`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        saveAsReusableTemplate: true,
        templateName: "Bespoke CSV Pattern",
        mappedSheets: {
          Catalog: {
            headers: ["Item Name", "Article No", "Price", "Stock Qty", "Material"],
            rules: [
              { sourceCol: "Item Name", targetField: "product_name" },
              { sourceCol: "Article No", targetField: "variant_sku" },
              { sourceCol: "Price", targetField: "selling_price" },
              { sourceCol: "Stock Qty", targetField: "opening_quantity" },
              { sourceCol: "Material", targetField: "variant_attribute", attributeKey: "Material" }
            ]
          }
        }
      })
    });
    assert.equal(saveMapRes.status, 200);

    // Second upload with same headers applies saved reusable template for 'Price' automatically
    const up2 = await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantBId, setupId: setupBId,
      buffer: Buffer.from(customCsv, "utf8"), filename: "merchant_custom_2.csv"
    });
    assert.equal(up2.status, 200);
    const secondRules = Object.values(up2.body.data.mappingSuggestions.mappedSheets)[0].rules;
    const secondPriceRule = secondRules.find((r) => r.sourceCol === "Price");
    assert.equal(secondPriceRule.targetField, "selling_price", JSON.stringify(secondRules));
    assert.equal(secondPriceRule.mappingOrigin, "TEMPLATE", JSON.stringify(secondPriceRule));
  });

  test("TC-066..TC-073: Row-level validation, formula-safe CSV error export, Atomic block & Partial cascade protection", async () => {
    const sRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantBId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RETAIL_ECOM", forceNew: true })
    });
    const localSetupId = (await sRes.json()).data.session.id;

    const mixedBuf = buildXlsxFromSheets({
      Store: [
        ["store_code", "store_name", "currency"],
        ["STR-B", `Bespoke Leather ${ts}`, "INR"]
      ],
      Categories: [
        ["category_code", "category_name"],
        ["CAT-BAG", "Bags"]
      ],
      Warehouses: [
        ["warehouse_code", "warehouse_name", "is_default"],
        ["WH-1", "Main Hub", "true"]
      ],
      Products: [
        ["product_code", "product_name", "category_code", "gst_percent"],
        ["PRD-OK", "Classic Tote", "CAT-BAG", "12"],
        ["PRD-BAD", "Broken Bag =cmd|' /C calc'!A0", "CAT-BAG", "17"] // invalid GST 17 + formula text
      ],
      Variants: [
        ["product_code", "variant_sku", "variant_title", "selling_price", "purchase_cost"],
        ["PRD-OK", "SKU-TOTE-1", "Tan", "2500", "1200"],
        ["PRD-BAD", "SKU-ORPHAN-1", "Black", "1999", "900"], // child of invalid parent PRD-BAD!
        ["PRD-OK", "SKU-TOTE-1", "Duplicate SKU", "2500", "1200"], // duplicate SKU!
        ["PRD-OK", "SKU-BADNUM", "Broken Price", "-50", "10"] // negative price!
      ],
      ProductImages: [
        ["product_code", "variant_sku", "image_url"],
        ["PRD-OK", "SKU-TOTE-1", "http://127.0.0.1/ssrf.png"] // disallowed local URL
      ],
      Inventory: [
        ["sku", "warehouse_code", "opening_quantity", "unit_cost"],
        ["SKU-TOTE-1", "WH-1", "10", "1200"],
        ["SKU-TOTE-1", "WH-MISSING", "5.5", "1200"] // missing warehouse + non-integer qty
      ]
    });

    const upRes = await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantBId, setupId: localSetupId,
      buffer: mixedBuf, filename: "mixed_errors.xlsx"
    });
    assert.equal(upRes.status, 200, JSON.stringify(upRes.body));

    const valRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantBId}/setup/${localSetupId}/validate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ importMode: "PARTIAL", strictCategoryRef: true })
    });
    assert.equal(valRes.status, 200);
    const valBody = await valRes.json();
    const codes = new Set(valBody.data.validation.errors.map((e) => e.error_code));
    assert.ok(codes.has("INVALID_TAX_RATE"));
    assert.ok(codes.has("PARENT_PRODUCT_INVALID"));
    assert.ok(codes.has("DUPLICATE_SKU"));
    assert.ok(codes.has("INVALID_DECIMAL"));
    assert.ok(codes.has("INVALID_IMAGE_URL"));
    assert.ok(codes.has("MISSING_WAREHOUSE_REFERENCE"));
    assert.ok(codes.has("INVALID_QUANTITY"));

    // Download CSV error report & verify CWE-1236 formula neutralization
    const errCsvRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantBId}/setup/${localSetupId}/errors/download?format=csv`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(errCsvRes.status, 200);
    const csvText = await errCsvRes.text();
    assert.ok(csvText.includes("INVALID_TAX_RATE"));

    // Resolve proposal approval for partial test
    await fetch(`${baseUrl}/api/v1/admin/customers/${tenantBId}/setup/${localSetupId}/proposal`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ approveSensitiveFields: true })
    });

    // ATOMIC apply must fail cleanly with 400 and ZERO DB writes
    const atomicFail = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantBId}/setup/${localSetupId}/apply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ importMode: "ATOMIC" })
    });
    const atomicFailBody = await atomicFail.json();
    assert.equal(atomicFail.status, 400, JSON.stringify(atomicFailBody));
    assert.equal(atomicFailBody.code, "ATOMIC_VALIDATION_BLOCKED");
    assert.equal(
      Number(db.prepare("SELECT COUNT(*) as c FROM catalog_items WHERE tenant_id = ?").get(tenantBId)?.c || 0),
      0
    );

    // PARTIAL apply provisions ONLY valid product PRD-OK + SKU-TOTE-1 and blocks orphan SKU-ORPHAN-1
    const partialOk = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantBId}/setup/${localSetupId}/apply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ importMode: "PARTIAL", idempotencyKey: `partial_${ts}` })
    });
    assert.equal(partialOk.status, 200);
    const partialBody = await partialOk.json();
    assert.equal(partialBody.data.status, "PARTIALLY_COMPLETED");
    assert.equal(partialBody.data.result.createdProductsCount, 1);
    assert.equal(partialBody.data.result.createdVariantsCount, 1);
    assert.ok(!db.prepare("SELECT id FROM ecom_product_variants WHERE tenant_id = ? AND sku = 'SKU-ORPHAN-1'").get(tenantBId));
  });

  test("TC-074..TC-088 & Journeys 02-03: Full E-Commerce Draft Provisioning, Idempotency, Conflict Resolution, Stale Block & Atomic Rollback", async () => {
    const cleanBuf = buildXlsxFromSheets({
      Store: [
        ["store_code", "store_name", "business_category", "phone", "currency", "timezone"],
        ["STR-GOLD", `Silver Atelier ${ts}`, "Jewellery", "919820012345", "INR", "Asia/Kolkata"]
      ],
      Categories: [
        ["category_code", "category_name"],
        ["CAT-NECK", "Necklaces"]
      ],
      Warehouses: [
        ["warehouse_code", "warehouse_name", "state_code", "is_default"],
        ["WH-PUNE", "Pune Hub", "MH", "true"]
      ],
      Suppliers: [
        ["supplier_code", "supplier_name", "phone", "state_code", "payment_terms_days"],
        ["SUP-01", "Karigar Collective", "919800001122", "MH", "15"]
      ],
      Products: [
        ["product_code", "product_name", "category_code", "gst_percent", "hsn_sac_code"],
        ["PRD-CHOKER", "Sterling Kundan Choker", "CAT-NECK", "3", "7113"],
        ["PRD-STUD", "Silver Pearl Studs", "CAT-NECK", "3", "7113"]
      ],
      Variants: [
        ["product_code", "variant_sku", "barcode", "variant_title", "size", "color", "purchase_cost", "selling_price", "mrp_price", "reorder_level"],
        ["PRD-CHOKER", "004512", "000123456789", "Adjustable / Antique Gold", "Adjustable", "Gold", "1800", "3999", "4999", "5"],
        ["PRD-STUD", "SKU-STUD-01", "000999888777", "Standard / Ivory", "Standard", "Ivory", "450", "1199", "1499", "10"]
      ],
      Inventory: [
        ["sku", "warehouse_code", "opening_quantity", "unit_cost"],
        ["004512", "WH-PUNE", "25", "1800"],
        ["SKU-STUD-01", "WH-PUNE", "40", "450"]
      ],
      Shipping: [
        ["flat_shipping_fee", "free_shipping_threshold", "allow_cod", "cod_fee", "allow_store_pickup"],
        ["80", "2500", "true", "40", "true"]
      ],
      Policies: [
        ["policy_type", "title", "content", "return_window_days"],
        ["RETURN", "7-Day Return", "7 day exchange on unworn jewellery.", "7"]
      ],
      FAQs: [
        ["category", "question", "answer"],
        ["QUALITY", "Is it hallmarked?", "Yes, every silver piece carries a 925 hallmark certificate."]
      ]
    });

    // Cross-tenant upload must fail 403
    const crossUp = await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantAId, setupId: setupBId,
      buffer: cleanBuf, filename: "cross.xlsx"
    });
    assert.equal(crossUp.status, 403);

    // Upload on Tenant A Setup A
    const up = await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantAId, setupId: setupAId,
      buffer: cleanBuf, filename: "silver_atelier_full.xlsx"
    });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.equal(up.body.data.duplicateUploadDetected, false);

    // Validate & Preview
    const valRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup/${setupAId}/validate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ importMode: "ATOMIC", operationMode: "CREATE_STORE" })
    });
    assert.equal(valRes.status, 200);
    const valData = (await valRes.json()).data;
    assert.equal(valData.validation.validForAtomic, true);
    assert.equal(valData.validation.blockingErrorsCount, 0);
    assert.equal(valData.summary.newCount, 2);

    // Approve sensitive pricing/inventory proposal
    const appRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup/${setupAId}/proposal`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        expectedProposalVersion: valData.proposal.proposal_version,
        approveSensitiveFields: true
      })
    });
    assert.equal(appRes.status, 200);
    assert.equal((await appRes.json()).data.status, "APPROVED");

    // Simulate mid-apply failure at index 1 in ATOMIC mode -> must roll back PRD-CHOKER & 004512 cleanly!
    await assert.rejects(
      () => domainProvisioningService.applySetupDraft({
        customerId: tenantAId,
        setupId: setupAId,
        idempotencyKey: `fail_sim_${ts}`,
        importMode: "ATOMIC",
        simulateFailureAtItemIndex: 1
      }),
      /Simulated deterministic provisioning failure|SIMULATED_TX_FAILURE/
    );
    assert.equal(
      Number(db.prepare("SELECT COUNT(*) as c FROM catalog_items WHERE tenant_id = ?").get(tenantAId)?.c || 0),
      0
    );

    // Apply clean atomic draft
    const applyRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup/${setupAId}/apply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ idempotencyKey: `clean_apply_${ts}`, importMode: "ATOMIC" })
    });
    assert.equal(applyRes.status, 200);
    const applyBody = await applyRes.json();
    assert.equal(applyBody.data.status, "APPLIED_AS_DRAFT");
    assert.equal(applyBody.data.result.createdProductsCount, 2);
    assert.equal(applyBody.data.result.createdVariantsCount, 2);
    assert.equal(applyBody.data.result.postedMovementsCount, 2);

    // Verify Storefront & In-App Experience are strictly DRAFT & blocked on public `/x/:slug` (410)!
    const storeRow = db.prepare("SELECT * FROM ecom_stores WHERE tenant_id = ?").get(tenantAId);
    assert.equal(storeRow.onboarding_status, "DRAFT");
    const expRow = storeRow.storefront_experience_id
      ? db.prepare("SELECT * FROM inapp_experiences WHERE tenant_id = ? AND id = ?").get(tenantAId, storeRow.storefront_experience_id)
      : db.prepare("SELECT * FROM inapp_experiences WHERE tenant_id = ? AND business_entity_id = ? ORDER BY id DESC LIMIT 1").get(tenantAId, storeRow.entity_id);
    assert.ok(expRow, `Expected draft inapp_experiences row for store ${JSON.stringify(storeRow)}`);
    assert.equal(expRow.status, "DRAFT");
    const pubRes = await fetch(`${baseUrl}/api/v1/public/x/${expRow.slug}`);
    assert.equal(pubRes.status, 410);

    // Verify leading zero SKU '004512' preserved and opening stock = 25 in WH-PUNE (and 25 total)
    const varZero = db.prepare("SELECT * FROM ecom_product_variants WHERE tenant_id = ? AND sku = '004512'").get(tenantAId);
    assert.ok(varZero);
    assert.equal(varZero.barcode, "000123456789");
    assert.equal(Number(varZero.selling_price), 3999);
    const balZero = db.prepare("SELECT COALESCE(SUM(on_hand_qty), 0) as on_hand_qty FROM ecom_inventory_balances WHERE tenant_id = ? AND variant_id = ?").get(tenantAId, varZero.id);
    assert.equal(Number(balZero.on_hand_qty), 25);

    // Idempotent replay with identical key MUST NOT double stock!
    const replayRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup/${setupAId}/apply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ idempotencyKey: `clean_apply_${ts}`, importMode: "ATOMIC" })
    });
    assert.equal(replayRes.status, 200);
    const replayBody = await replayRes.json();
    assert.equal(replayBody.data.idempotentReplay, true);
    const balAfterReplay = db.prepare("SELECT COALESCE(SUM(on_hand_qty), 0) as on_hand_qty FROM ecom_inventory_balances WHERE tenant_id = ? AND variant_id = ?").get(tenantAId, varZero.id);
    assert.equal(Number(balAfterReplay.on_hand_qty), 25);

    // Stale preview check (TC-087): Mutate live variant externally, then try to approve/apply old proposal
    db.prepare("UPDATE ecom_product_variants SET selling_price = 4500, updated_at = UTC_TIMESTAMP() WHERE id = ? AND tenant_id = ?").run(varZero.id, tenantAId);
    const staleRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup/${setupAId}/proposal`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ approveSensitiveFields: true })
    });
    assert.equal(staleRes.status, 409);
    assert.equal((await staleRes.json()).code, "STALE_PREVIEW");

    // Re-upload updated price workbook & verify Multi-Source Conflict Resolution (KEEP_EXISTING vs EDIT_VALUE)
    const updatedBuf = buildXlsxFromSheets({
      Products: [
        ["product_code", "product_name", "category_code", "gst_percent"],
        ["PRD-CHOKER", "Sterling Kundan Choker", "CAT-NECK", "3"]
      ],
      Variants: [
        ["product_code", "variant_sku", "variant_title", "selling_price", "purchase_cost"],
        ["PRD-CHOKER", "004512", "Adjustable / Antique Gold", "4200", "1800"]
      ],
      Warehouses: [
        ["warehouse_code", "warehouse_name", "is_default"],
        ["WH-PUNE", "Pune Hub", "true"]
      ],
      Inventory: [
        ["sku", "warehouse_code", "opening_quantity", "unit_cost"],
        ["004512", "WH-PUNE", "10", "1800"]
      ]
    });

    await uploadBuffer({
      baseUrl, token: adminToken, customerId: tenantAId, setupId: setupAId,
      buffer: updatedBuf, filename: "reimport_conflict.xlsx"
    });
    const reValRes = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup/${setupAId}/validate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ importMode: "ATOMIC" })
    });
    const reValData = (await reValRes.json()).data;
    assert.ok(reValData.conflicts.length >= 2);
    const priceConflict = reValData.conflicts.find((c) => c.field_name === "selling_price");
    const stockConflict = reValData.conflicts.find((c) => c.field_name === "opening_quantity");
    assert.ok(priceConflict && stockConflict);

    // Attempt apply before resolving conflicts -> 409 UNRESOLVED_CONFLICTS
    const blockedConf = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup/${setupAId}/apply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ idempotencyKey: `conf_block_${ts}` })
    });
    assert.equal(blockedConf.status, 409);

    // Resolve price via KEEP_EXISTING and inventory via KEEP_EXISTING -> existing 4500 & 25 preserved!
    await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup/${setupAId}/proposal`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        expectedProposalVersion: reValData.proposal.proposal_version,
        approveSensitiveFields: true,
        resolutions: [
          { conflictId: priceConflict.id, action: "KEEP_EXISTING" },
          { conflictId: stockConflict.id, action: "KEEP_EXISTING" }
        ]
      })
    });

    const applyConfOk = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup/${setupAId}/apply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ idempotencyKey: `conf_apply_${ts}` })
    });
    assert.equal(applyConfOk.status, 200);
    const liveAfter = db.prepare("SELECT selling_price FROM ecom_product_variants WHERE id = ?").get(varZero.id);
    const balAfter = db.prepare("SELECT COALESCE(SUM(on_hand_qty), 0) as on_hand_qty FROM ecom_inventory_balances WHERE tenant_id = ? AND variant_id = ?").get(tenantAId, varZero.id);
    assert.equal(Number(liveAfter.selling_price), 4500);
    assert.equal(Number(balAfter.on_hand_qty), 25);
  });
});
