/**
 * Layer 3 Multi-Domain Provisioning Adapters Suite
 * Covers: Hospitality (TC-075, explicit tariff guard, rate plans, inventory, facilities, policies, FAQs),
 *         Restaurant & Food (menu categories, items, variants, DRAFT storefront),
 *         Service Businesses & Unsupported Sections Blocker (TC-076: EmployeesOrResources flagged cleanly).
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import XLSX from "xlsx";
import { app } from "../server.js";
import { bootstrapModules } from "../src/bootstrap.js";
import { db, config, initializeDatabase, closeAsyncPool } from "../src/shared/index.js";
import { hospitalityConfigService } from "../src/modules/hospitality/index.js";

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

describe("Layer 3: Multi-Domain Provisioning Adapters (Hospitality, Restaurant, Services)", () => {
  let server;
  let baseUrl;
  const ts = Date.now();
  const adminId = `l3_plat_admin_${ts}`;
  let adminToken;
  let hospTenantId;
  let restTenantId;
  let svcTenantId;

  before(async () => {
    bootstrapModules();
    initializeDatabase();

    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role, status, tenant_id)
      VALUES (?, 'Layer3 Plat Admin', ?, 'hash', 'ADMIN', 'ACTIVE', 1)
    `).run(adminId, `l3_admin_${ts}@survya.test`);
    adminToken = jwt.sign(
      { userId: adminId, email: `l3_admin_${ts}@survya.test`, role: "ADMIN", tenantId: 1 },
      config.JWT_SECRET,
      { expiresIn: "1h" }
    );

    hospTenantId = Number(
      db.prepare(`
        INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, onboarding_status)
        VALUES (?, ?, 'ACTIVE', 'GROWTH', 'HOSPITALITY', '["HOSPITALITY"]', 'NOT_STARTED')
      `).run(`Bayview Resort ${ts}`, `bayview-resort-${ts}`).lastInsertRowid
    );

    restTenantId = Number(
      db.prepare(`
        INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, onboarding_status)
        VALUES (?, ?, 'ACTIVE', 'GROWTH', 'RESTAURANT_FOOD', '["RESTAURANT_FOOD"]', 'NOT_STARTED')
      `).run(`Kokum Table ${ts}`, `kokum-table-${ts}`).lastInsertRowid
    );

    svcTenantId = Number(
      db.prepare(`
        INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, onboarding_status)
        VALUES (?, ?, 'ACTIVE', 'GROWTH', 'SALON_WELLNESS', '["SALON_WELLNESS"]', 'NOT_STARTED')
      `).run(`Prana Spa ${ts}`, `prana-spa-${ts}`).lastInsertRowid
    );
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await closeAsyncPool();
  });

  test("TC-075 + Explicit Room Tariff Guard: Rejects zero/missing base_tariff, provisions DRAFT Hospitality suite", async () => {
    const sRes = await fetch(`${baseUrl}/api/v1/admin/customers/${hospTenantId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "HOSPITALITY" })
    });
    const setupId = (await sRes.json()).data.session.id;

    // 1. Missing/0 room tariff must fail validation & never default to 3500
    const badHospBuf = buildXlsxFromSheets({
      Property: [
        ["property_name", "city", "state", "check_in_time", "check_out_time"],
        [`Bayview Retreat ${ts}`, "Dapoli", "Maharashtra", "13:00", "11:00"]
      ],
      RoomTypes: [
        ["room_code", "room_category", "base_tariff", "max_adults", "max_children"],
        ["RM-UNPRICED", "Sunset Villa", "", "2", "1"]
      ]
    });

    await uploadBuffer({ baseUrl, token: adminToken, customerId: hospTenantId, setupId, buffer: badHospBuf, filename: "bad_hosp.xlsx" });
    const badVal = await fetch(`${baseUrl}/api/v1/admin/customers/${hospTenantId}/setup/${setupId}/validate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ importMode: "ATOMIC" })
    });
    const badValData = (await badVal.json()).data;
    assert.equal(badValData.validation.validForAtomic, false);
    assert.ok(badValData.validation.errors.some((e) => e.column_name === "base_tariff"));

    // Verify direct service requireExplicitRate guard also rejects missing/zero rate instead of fabricating ₹3,500
    const dummyProp = hospitalityConfigService.createProperty({ name: `GuardCheck ${ts}`, publication_status: "DRAFT" }, hospTenantId, adminId);
    assert.throws(
      () => hospitalityConfigService.createRoomCategory(dummyProp.id, { name: "Zero Rate", base_rate: 0, requireExplicitRate: true }, hospTenantId, adminId),
      (e) => e.code === "INVALID_ROOM_TARIFF"
    );
    db.prepare("DELETE FROM properties WHERE id = ? AND tenant_id = ?").run(dummyProp.id, hospTenantId);

    // 2. Upload valid complete Hospitality workbook
    const goodHospBuf = buildXlsxFromSheets({
      Property: [
        ["property_name", "property_type", "city", "state", "phone", "check_in_time", "check_out_time"],
        [`Bayview Retreat ${ts}`, "RESORT", "Dapoli", "Maharashtra", "919820011223", "13:00", "11:00"]
      ],
      RoomTypes: [
        ["room_code", "room_category", "description", "base_tariff", "max_adults", "max_children", "extra_adult_price"],
        ["RM-OCEAN", "Ocean View Suite", "Sea facing balcony suite", "6800", "2", "2", "1500"],
        ["RM-GARDEN", "Garden Cottage", "Quiet palm grove cottage", "4900", "2", "1", "1000"]
      ],
      RoomInventory: [
        ["room_code", "inventory_date", "available_qty", "base_rate"],
        ["RM-OCEAN", "2026-12-24", "4", "6800"],
        ["RM-GARDEN", "2026-12-24", "6", "4900"]
      ],
      RatePlans: [
        ["plan_code", "plan_name", "meal_plan", "is_refundable", "cancellation_policy"],
        ["CP-1", "Bed & Breakfast (CP)", "CP", "true", "Free cancellation 48h prior"]
      ],
      SeasonalRates: [
        ["room_code", "season_name", "start_date", "end_date", "seasonal_rate"],
        ["RM-OCEAN", "New Year Peak", "2026-12-28", "2027-01-03", "8900"]
      ],
      Facilities: [
        ["category", "name", "is_featured"],
        ["Dining", "Beachside Restaurant", "true"],
        ["Amenities", "Free WiFi", "true"]
      ],
      Policies: [
        ["policy_type", "title", "content"],
        ["CHECKIN", "Check-in Policy", "Valid government photo ID mandatory at check-in."]
      ],
      FAQs: [
        ["category", "question", "answer"],
        ["PARKING", "Is parking available?", "Free private gated parking on property premises."]
      ]
    });

    await uploadBuffer({ baseUrl, token: adminToken, customerId: hospTenantId, setupId, buffer: goodHospBuf, filename: "bayview.xlsx" });
    const valRes = await fetch(`${baseUrl}/api/v1/admin/customers/${hospTenantId}/setup/${setupId}/validate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ importMode: "ATOMIC" })
    });
    const valBody = (await valRes.json()).data;
    assert.equal(valBody.validation.validForAtomic, true, JSON.stringify(valBody.validation.errors));

    await fetch(`${baseUrl}/api/v1/admin/customers/${hospTenantId}/setup/${setupId}/proposal`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ approveSensitiveFields: true })
    });

    const appRes = await fetch(`${baseUrl}/api/v1/admin/customers/${hospTenantId}/setup/${setupId}/apply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ idempotencyKey: `hosp_apply_${ts}`, importMode: "ATOMIC" })
    });
    const appBody = await appRes.json();
    assert.equal(appRes.status, 200, JSON.stringify(appBody));
    assert.equal(appBody.data.result.createdRoomsCount, 2);
    assert.equal(appBody.data.result.facilitiesCount, 2);
    assert.equal(appBody.data.result.policiesCount, 1);
    assert.equal(appBody.data.result.faqsCount, 1);

    const propRow = db.prepare("SELECT * FROM properties WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(hospTenantId);
    assert.equal(propRow.publication_status, "DRAFT");
    const oceanRoom = db.prepare("SELECT * FROM room_types WHERE tenant_id = ? AND room_code = 'RM-OCEAN'").get(hospTenantId);
    assert.equal(Number(oceanRoom.base_rate), 6800);
    const invRow = db.prepare("SELECT available_qty FROM room_inventory_daily WHERE tenant_id = ? AND room_type_id = ? AND inventory_date = '2026-12-24'").get(hospTenantId, oceanRoom.id);
    assert.equal(Number(invRow.available_qty), 4);
    const draftExp = db.prepare("SELECT status, slug FROM inapp_experiences WHERE tenant_id = ? AND business_entity_id = ?").get(hospTenantId, appBody.data.result.entityId);
    assert.equal(draftExp.status, "DRAFT");
    assert.equal((await fetch(`${baseUrl}/api/v1/public/x/${draftExp.slug}`)).status, 410);
  });

  test("Restaurant & Food Domain Provisioning (menu categories, items, variants, DRAFT storefront)", async () => {
    const sRes = await fetch(`${baseUrl}/api/v1/admin/customers/${restTenantId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RESTAURANT_FOOD" })
    });
    const setupId = (await sRes.json()).data.session.id;

    const restBuf = buildXlsxFromSheets({
      Restaurant: [
        ["restaurant_name", "phone", "city", "state"],
        [`Kokum Table ${ts}`, "919820055566", "Pune", "Maharashtra"]
      ],
      MenuCategories: [
        ["category_code", "category_name", "sort_order"],
        ["CAT-THALI", "Coastal Thalis", "1"]
      ],
      MenuItems: [
        ["item_code", "item_name", "category_code", "dietary_flag", "selling_price", "gst_percent", "prep_time_minutes"],
        ["DISH-1", "Prawns Masala Thali", "CAT-THALI", "NON_VEG", "520", "5", "20"],
        ["DISH-2", "Kokum Solkadhi", "CAT-THALI", "VEG", "90", "5", "5"]
      ],
      Variants: [
        ["item_code", "variant_sku", "variant_title", "selling_price"],
        ["DISH-1", "DISH-1-JUMBO", "Jumbo Portion", "680"]
      ],
      FAQs: [
        ["category", "question", "answer"],
        ["DIETARY", "Is seafood fresh?", "Catch of the day sourced daily from Dapoli."]
      ]
    });

    await uploadBuffer({ baseUrl, token: adminToken, customerId: restTenantId, setupId, buffer: restBuf, filename: "menu.xlsx" });
    await fetch(`${baseUrl}/api/v1/admin/customers/${restTenantId}/setup/${setupId}/validate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ importMode: "ATOMIC" })
    });
    await fetch(`${baseUrl}/api/v1/admin/customers/${restTenantId}/setup/${setupId}/proposal`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ approveSensitiveFields: true })
    });

    const appRes = await fetch(`${baseUrl}/api/v1/admin/customers/${restTenantId}/setup/${setupId}/apply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ idempotencyKey: `rest_apply_${ts}`, importMode: "ATOMIC" })
    });
    const appBody = await appRes.json();
    assert.equal(appRes.status, 200, JSON.stringify(appBody));
    assert.equal(appBody.data.result.createdItemsCount, 2);

    const items = db.prepare("SELECT title, item_type, dietary_flag, base_price FROM catalog_items WHERE tenant_id = ? AND entity_id = ?").all(restTenantId, appBody.data.result.entityId);
    assert.equal(items.length, 2);
    assert.equal(items[0].item_type, "MENU_ITEM");
    const draftExp = db.prepare("SELECT status FROM inapp_experiences WHERE tenant_id = ? AND id = ?").get(restTenantId, appBody.data.result.experienceId);
    assert.equal(draftExp.status, "DRAFT");
  });

  test("TC-076: Service Business Provisioning + Unsupported EmployeesOrResources Calendar Honest Blocker", async () => {
    const sRes = await fetch(`${baseUrl}/api/v1/admin/customers/${svcTenantId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "SALON_WELLNESS" })
    });
    const setupId = (await sRes.json()).data.session.id;

    const svcBuf = buildXlsxFromSheets({
      Business: [
        ["business_name", "category", "phone", "city", "state"],
        [`Prana Spa ${ts}`, "SALON_WELLNESS", "919820044422", "Mumbai", "Maharashtra"]
      ],
      ServiceCategories: [
        ["category_code", "category_name"],
        ["CAT-SPA", "Ayurvedic Rituals"]
      ],
      Services: [
        ["service_code", "service_name", "category_code", "duration_minutes", "selling_price", "gst_percent"],
        ["SVC-ABH", "Abhyanga Massage (60m)", "CAT-SPA", "60", "2800", "18"]
      ],
      Locations: [
        ["location_code", "name", "city", "state", "phone"],
        ["LOC-JUHU", "Juhu Flagship Studio", "Mumbai", "Maharashtra", "919820044422"]
      ],
      EmployeesOrResources: [
        ["resource_code", "resource_name", "role_or_specialty"],
        ["THER-01", "Meera Nair", "Abhyanga Specialist"]
      ],
      FAQs: [
        ["category", "question", "answer"],
        ["BOOKING", "Do you accept walk-ins?", "Appointments are recommended at least 24 hours in advance."]
      ]
    });

    await uploadBuffer({ baseUrl, token: adminToken, customerId: svcTenantId, setupId, buffer: svcBuf, filename: "spa.xlsx" });
    const valRes = await fetch(`${baseUrl}/api/v1/admin/customers/${svcTenantId}/setup/${setupId}/validate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ importMode: "ATOMIC" })
    });
    const valBody = (await valRes.json()).data;
    assert.equal(valBody.validation.validForAtomic, true);
    assert.ok(valBody.validation.errors.some((e) => e.error_code === "UNSUPPORTED_SECTION" && e.sheet_name === "EmployeesOrResources"));

    await fetch(`${baseUrl}/api/v1/admin/customers/${svcTenantId}/setup/${setupId}/proposal`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ approveSensitiveFields: true })
    });

    const appRes = await fetch(`${baseUrl}/api/v1/admin/customers/${svcTenantId}/setup/${setupId}/apply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ idempotencyKey: `svc_apply_${ts}`, importMode: "ATOMIC" })
    });
    const appBody = await appRes.json();
    assert.equal(appRes.status, 200, JSON.stringify(appBody));
    assert.equal(appBody.data.result.createdServicesCount, 1);
    assert.ok(appBody.data.result.configurationBlockers.some((b) => b.section === "EmployeesOrResources"));
    const loc = db.prepare("SELECT * FROM master_locations WHERE tenant_id = ? AND location_code = 'LOC-JUHU'").get(svcTenantId);
    assert.ok(loc);
    const faq = db.prepare("SELECT active_status FROM ai_knowledge_sources WHERE tenant_id = ?").get(svcTenantId);
    assert.equal(Number(faq.active_status), 0); // Must stay inactive draft until publish
  });
});
