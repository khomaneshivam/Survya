/**
 * Layer 1 Automated Security, Foundation & Policy Tests
 * Covers: TC-001..TC-010 (Auth/RBAC/Cross-Tenant/Context Isolation),
 *         Customer Creation, State Machine, Source Policy Gate, and Secret Masking.
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { app } from "../server.js";
import { bootstrapModules } from "../src/bootstrap.js";
import {
  db,
  config,
  initializeDatabase,
  closeAsyncPool,
  setSetting,
  getSetting
} from "../src/shared/index.js";
import {
  evaluateSourceFieldPolicy,
  filterForAiProcessing,
  filterForPermanentPersistence,
  sanitizeForAuditLog,
  purgeExpiredImportSources,
  SOURCE_TYPES
} from "../src/modules/onboarding/index.js";

describe("Layer 1: Admin-Only Onboarding Foundation & Security Boundary Suite", () => {
  let server;
  let baseUrl;
  const ts = Date.now();

  const platformAdminId = `onb_plat_admin_${ts}`;
  const restrictedPlatAdminId = `onb_plat_readonly_${ts}`;
  const tenantAdminUserId = `onb_tenant_admin_${ts}`;
  const normalUserId = `onb_normal_user_${ts}`;
  let tenantAId;
  let tenantBId;
  let platformAdminToken;
  let restrictedPlatAdminToken;
  let tenantAdminToken;
  let normalUserToken;
  let setupAId;
  let setupBId;

  before(async () => {
    bootstrapModules();
    initializeDatabase();

    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    // Create two synthetic customer tenants (never touching existing live tenants)
    const tA = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, onboarding_status)
      VALUES (?, ?, 'ACTIVE', 'STARTER', 'RETAIL_ECOM', '["RETAIL_ECOM"]', 'NOT_STARTED')
    `).run(`Synth Customer A ${ts}`, `synth-cust-a-${ts}`);
    tenantAId = Number(tA.lastInsertRowid);

    const tB = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, onboarding_status)
      VALUES (?, ?, 'ACTIVE', 'STARTER', 'HOSPITALITY', '["HOSPITALITY"]', 'NOT_STARTED')
    `).run(`Synth Customer B ${ts}`, `synth-cust-b-${ts}`);
    tenantBId = Number(tB.lastInsertRowid);

    // 1. Platform Admin (Tenant 1 ADMIN)
    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role, status, tenant_id)
      VALUES (?, 'Platform Super Admin', ?, 'hash', 'ADMIN', 'ACTIVE', 1)
    `).run(platformAdminId, `plat_${ts}@survya.test`);
    platformAdminToken = jwt.sign(
      { userId: platformAdminId, email: `plat_${ts}@survya.test`, role: "ADMIN", tenantId: 1 },
      config.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // 2. Restricted Platform Operator (read-only platform permission)
    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role, status, tenant_id)
      VALUES (?, 'ReadOnly Plat Operator', ?, 'hash', 'ADMIN', 'ACTIVE', 1)
    `).run(restrictedPlatAdminId, `plat_ro_${ts}@survya.test`);
    db.prepare(`
      INSERT INTO tenant_user_memberships (user_id, tenant_id, role, attributes_json)
      VALUES (?, 1, 'ADMIN', ?)
    `).run(
      restrictedPlatAdminId,
      JSON.stringify({ platform_permissions: ["platform.customers.read"] })
    );
    restrictedPlatAdminToken = jwt.sign(
      { userId: restrictedPlatAdminId, email: `plat_ro_${ts}@survya.test`, role: "ADMIN", tenantId: 1 },
      config.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // 3. Tenant Admin (OWNER of Customer A ONLY — MUST be blocked from platform endpoints)
    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role, status, tenant_id)
      VALUES (?, 'Tenant A Owner', ?, 'hash', 'USER', 'ACTIVE', ?)
    `).run(tenantAdminUserId, `towner_${ts}@survya.test`, tenantAId);
    db.prepare(`
      INSERT INTO tenant_user_memberships (user_id, tenant_id, role, role_permissions_json, attributes_json)
      VALUES (?, ?, 'OWNER', ?, ?)
    `).run(
      tenantAdminUserId,
      tenantAId,
      JSON.stringify({ grant: ["platform.customers.setup", "platform.customers.read"] }), // Spoof attempt
      JSON.stringify({ platform_permissions: ["platform.customers.setup"] })
    );
    tenantAdminToken = jwt.sign(
      { userId: tenantAdminUserId, email: `towner_${ts}@survya.test`, role: "USER", tenantId: tenantAId },
      config.JWT_SECRET,
      { expiresIn: "1h" }
    );

    // 4. Ordinary User on Customer B
    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role, status, tenant_id)
      VALUES (?, 'Normal Staff User', ?, 'hash', 'USER', 'ACTIVE', ?)
    `).run(normalUserId, `staff_${ts}@survya.test`, tenantBId);
    normalUserToken = jwt.sign(
      { userId: normalUserId, email: `staff_${ts}@survya.test`, role: "USER", tenantId: tenantBId },
      config.JWT_SECRET,
      { expiresIn: "1h" }
    );
  });

  after(async () => {
    try {
      await closeAsyncPool();
    } catch (_) {}
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test("TC-001..TC-004: Platform admin access, customer/tenant admin denial & missing platform permission denial", async () => {
    // Unauthenticated -> 401
    const rUnauth = await fetch(`${baseUrl}/api/v1/admin/customers`);
    assert.equal(rUnauth.status, 401);

    // TC-002: Ordinary customer user denied (403)
    const rNorm = await fetch(`${baseUrl}/api/v1/admin/customers`, {
      headers: { Authorization: `Bearer ${normalUserToken}` }
    });
    assert.equal(rNorm.status, 403);

    // TC-003: Tenant administrator (even with spoofed platform permission override) denied (403)
    const rTenantAdmin = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tenantAdminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RETAIL_ECOM" })
    });
    assert.equal(rTenantAdmin.status, 403);

    // TC-004: Platform operator with read-only permission can read but cannot mutate setup (403)
    const rRoList = await fetch(`${baseUrl}/api/v1/admin/customers`, {
      headers: { Authorization: `Bearer ${restrictedPlatAdminToken}` }
    });
    assert.equal(rRoList.status, 200);

    const rRoMutate = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${restrictedPlatAdminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RETAIL_ECOM" })
    });
    assert.equal(rRoMutate.status, 403);
    const roBody = await rRoMutate.json();
    assert.equal(roBody.code, "FORBIDDEN_PLATFORM_PERMISSION");

    // TC-001: Authorized platform admin succeeds and creates Customer A setup session
    const rOk = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${platformAdminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "RETAIL_ECOM" })
    });
    assert.equal(rOk.status, 200);
    const okBody = await rOk.json();
    assert.equal(okBody.success, true);
    assert.equal(okBody.data.session.tenantId, tenantAId);
    assert.equal(okBody.data.session.status, "CREATED");
    setupAId = okBody.data.session.id;

    // Create Customer B setup session as well
    const rOkB = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantBId}/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${platformAdminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: "HOSPITALITY" })
    });
    const okBodyB = await rOkB.json();
    setupBId = okBodyB.data.session.id;
  });

  test("TC-005..TC-006: Cross-tenant setup session access denied & Customer creation isolates tenant cleanly", async () => {
    // Even platform admin specifying Customer A's customerId with Customer B's setupId is blocked (403 CROSS_TENANT_SETUP_DENIED)
    const rCross = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup/${setupBId}`, {
      headers: { Authorization: `Bearer ${platformAdminToken}` }
    });
    assert.equal(rCross.status, 403);
    const crossBody = await rCross.json();
    assert.equal(crossBody.code, "CROSS_TENANT_SETUP_DENIED");

    // Platform Admin creates a brand new Customer C cleanly without auto-publishing anything
    const createRes = await fetch(`${baseUrl}/api/v1/admin/customers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${platformAdminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        businessName: `Kalyani Silver ${ts}`,
        ownerName: "Meera Joshi",
        ownerEmail: `meera_${ts}@kalyanisilver.test`,
        ownerPhone: "+919800001234",
        password: "StrongPassword#123",
        domain: "RETAIL_ECOM",
        planCode: "GROWTH"
      })
    });
    assert.equal(createRes.status, 201);
    const createBody = await createRes.json();
    assert.equal(createBody.data.onboardingStatus, "NOT_STARTED");
    assert.equal(createBody.data.whatsappStatus.status, "NOT_CONFIGURED");
    assert.equal(createBody.data.businessSummary.publishedExperienceCount, 0);
    assert.equal(createBody.data.businessSummary.publishedFlowCount, 0);

    // Tenant admin cannot spoof x-workspace-id to hit platform routes
    const rSpoof = await fetch(`${baseUrl}/api/v1/admin/customers/${createBody.data.tenantId}`, {
      headers: {
        Authorization: `Bearer ${tenantAdminToken}`,
        "x-workspace-id": String(createBody.data.tenantId)
      }
    });
    assert.equal(rSpoof.status, 403);
  });

  test("AC-003 & Manual Input: Manual config stays strictly scoped to Customer A and computes state/history cleanly", async () => {
    // Save manual config for Customer A while sending misleading x-workspace-id for Tenant B
    const rManual = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup/${setupAId}/manual`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${platformAdminToken}`,
        "x-workspace-id": String(tenantBId),
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        identity: { storeName: `Synth Store A ${ts}`, city: "Pune", state: "Maharashtra", stateCode: "MH" },
        contacts: { phone: "+919811112222", email: `sales_${ts}@storea.test` }
      })
    });
    assert.equal(rManual.status, 200);
    const manualBody = await rManual.json();
    assert.equal(manualBody.data.customerId, tenantAId);
    assert.equal(manualBody.data.session.status, "REVIEW_REQUIRED");
    assert.equal(manualBody.data.proposal.proposal.identity.storeName, `Synth Store A ${ts}`);

    // Verify Tenant B's active setup stayed untouched in CREATED
    const rGetB = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantBId}/setup/${setupBId}`, {
      headers: { Authorization: `Bearer ${platformAdminToken}` }
    });
    const bBody = await rGetB.json();
    assert.equal(bBody.data.session.status, "CREATED");
    assert.equal(bBody.data.proposal, null);

    // History endpoint returns audit log for Customer A
    const rHist = await fetch(`${baseUrl}/api/v1/admin/customers/${tenantAId}/setup/history`, {
      headers: { Authorization: `Bearer ${platformAdminToken}` }
    });
    assert.equal(rHist.status, 200);
    const histBody = await rHist.json();
    assert.ok(histBody.data.auditLogs.some((l) => l.action === "ONBOARDING_MANUAL_CONFIG_SAVED"));
  });

  test("AC-007 & TC-022 & TC-050: Source Policy Gate blocks Google reviews/photos/unverified attrs & masks API keys", async () => {
    // 1. Place ID allowed permanently, Coords limited to 30d, Reviews/Photos prohibited
    const pPlace = evaluateSourceFieldPolicy(SOURCE_TYPES.GOOGLE_PLACES, "place_id");
    assert.equal(pPlace.permanentStorage, true);
    assert.equal(pPlace.aiAllowed, false);

    const pCoords = evaluateSourceFieldPolicy(SOURCE_TYPES.GOOGLE_PLACES, "latitude");
    assert.equal(pCoords.ttlDays, 30);
    assert.equal(pCoords.permanentStorage, false);

    const pRev = evaluateSourceFieldPolicy(SOURCE_TYPES.GOOGLE_PLACES, "reviews");
    assert.equal(pRev.permanentStorage, false);
    assert.equal(pRev.aiAllowed, false);
    assert.equal(pRev.prohibited, true);

    // 2. AI context firewall drops all GOOGLE_PLACES sources cleanly while keeping WEBSITE
    const aiSafe = filterForAiProcessing([
      { sourceType: SOURCE_TYPES.GOOGLE_PLACES, field: "reviews", value: "Great hotel!" },
      { sourceType: SOURCE_TYPES.GOOGLE_PLACES, field: "displayName", value: "Hotel Test" },
      { sourceType: SOURCE_TYPES.WEBSITE, field: "description", value: "Authorized website overview" }
    ]);
    assert.equal(aiSafe.length, 1);
    assert.equal(aiSafe[0].sourceType, SOURCE_TYPES.WEBSITE);

    // 3. Permanent save filter blocks unverified GOOGLE_PLACES name/phone/photos
    const { permitted, blocked } = filterForPermanentPersistence([
      { sourceType: SOURCE_TYPES.GOOGLE_PLACES, field: "displayName", value: "Google Name" },
      { sourceType: SOURCE_TYPES.GOOGLE_PLACES, field: "photos", value: ["https://lh3.googleusercontent.com/x"] },
      { sourceType: SOURCE_TYPES.WEBSITE, field: "storeName", value: "Verified Store Name" }
    ]);
    assert.equal(permitted.length, 1);
    assert.equal(blocked.length, 2);

    // 4. Audit log scrubber removes secrets and restricted Google content
    const scrubbed = sanitizeForAuditLog({
      sourceType: SOURCE_TYPES.GOOGLE_PLACES,
      placeId: "ChIJ123",
      reviews: ["Secret"],
      googleMapsApiKey: "AIzaSyFakeKey",
      displayName: "Google Hint"
    });
    assert.equal(scrubbed.placeId, "ChIJ123");
    assert.equal(scrubbed.reviews, undefined);
    assert.equal(scrubbed.googleMapsApiKey, undefined);
    assert.equal(scrubbed.displayName, undefined);

    // 5. GOOGLE_MAPS_API_KEY encrypted at rest & masked in GET /api/settings, provider-status exposes boolean only
    setSetting("GOOGLE_MAPS_API_KEY", "AIzaTestPlatformSecretKey987654");
    assert.equal(getSetting("GOOGLE_MAPS_API_KEY"), "AIzaTestPlatformSecretKey987654");
    const rawRow = db.prepare("SELECT value FROM settings WHERE `key` = 'GOOGLE_MAPS_API_KEY'").get();
    assert.ok(rawRow.value && !rawRow.value.includes("AIzaTestPlatformSecretKey987654"), "Key must be encrypted at rest");

    const rSet = await fetch(`${baseUrl}/api/settings`, {
      headers: { Authorization: `Bearer ${platformAdminToken}` }
    });
    const sJson = await rSet.json();
    assert.ok(String(sJson.data.GOOGLE_MAPS_API_KEY).includes("••••"));

    const rProv = await fetch(`${baseUrl}/api/v1/admin/customers/provider-status`, {
      headers: { Authorization: `Bearer ${platformAdminToken}` }
    });
    assert.equal(rProv.status, 200);
    const pJson = await rProv.json();
    assert.equal(pJson.data.providers.googlePlaces.configured, true);
    assert.equal(JSON.stringify(pJson).includes("AIzaTestPlatformSecretKey987654"), false);

    // 6. Expired Google temporary source payload is purged cleanly
    db.prepare(`
      INSERT INTO business_import_sources (
        tenant_id, setup_session_id, source_type, source_ref, policy_classification,
        eligible_for_permanent_save, eligible_for_ai, eligible_for_publish,
        retention_expires_at, ephemeral_payload_json, status
      ) VALUES (?, ?, 'GOOGLE_PLACES', 'ChIJOld', 'TTL_COORDS_30D', 0, 0, 0, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 HOUR), '{"lat":18.5}', 'ACTIVE')
    `).run(tenantAId, setupAId);
    const purgeRes = purgeExpiredImportSources();
    assert.ok(purgeRes.purgedCount >= 1);
    const purgedRow = db.prepare("SELECT status, ephemeral_payload_json FROM business_import_sources WHERE source_ref = 'ChIJOld' AND tenant_id = ?").get(tenantAId);
    assert.equal(purgedRow.status, "EXPIRED_PURGED");
    assert.equal(purgedRow.ephemeral_payload_json, null);

    // Clean up test setting
    setSetting("GOOGLE_MAPS_API_KEY", null);
  });
});
