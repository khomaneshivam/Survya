import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { db, initializeDatabase } from "../src/shared/index.js";
import { whatsappLineController } from "../src/modules/whatsapp/index.js";
import { sarvyaConnectController } from "../src/modules/auth-tenants/index.js";
import { settingsController } from "../src/modules/auth-tenants/index.js";
import { adminController } from "../src/modules/auth-tenants/index.js";
import { metaWhatsAppService } from "../src/modules/whatsapp/index.js";
import { resolveWhatsAppContext } from "../src/modules/workflows/index.js";
import { webhookService } from "../src/modules/whatsapp/index.js";
import { closeTestResources } from "./helpers/testFixtures.js";

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
}

describe("WhatsApp Business Line Lifecycle (Change, Disconnect, Reconnect, Remove)", () => {
  const suffix = Date.now();
  let tenantA;
  let tenantB;
  let ownerA;
  let agentA;
  let ownerB;
  let superAdmin;

  let lineA1Id;
  let lineA2Id;
  let phoneIdA1 = `999001${suffix}`;
  const swappedPhoneIdA1 = `999002${suffix}`;
  const phoneIdA2 = `999003${suffix}`;

  let flowUuidA1;
  let expIdA1;
  let campIdA1;
  let linkIdA1;
  let msgIdA1;
  let contactIdA;
  let enquiryIdA;

  before(() => {
    initializeDatabase();

    const tA = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json)
      VALUES ('Lifecycle Resort A', ?, 'ACTIVE', 'ENTERPRISE', 'HOSPITALITY', '["HOSPITALITY"]')
    `).run(`lifecycle_a_${suffix}`);
    tenantA = Number(tA.lastInsertRowid);

    const tB = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json)
      VALUES ('Lifecycle Resort B', ?, 'ACTIVE', 'ENTERPRISE', 'HOSPITALITY', '["HOSPITALITY"]')
    `).run(`lifecycle_b_${suffix}`);
    tenantB = Number(tB.lastInsertRowid);

    const propA = db.prepare(`
      INSERT INTO properties (tenant_id, name, city, status)
      VALUES (?, 'Lifecycle Resort A', 'Goa', 'ACTIVE')
    `).run(tenantA);
    const propertyIdA = Number(propA.lastInsertRowid);

    ownerA = {
      id: `usr_owner_a_${suffix}`,
      email: `owner_a_${suffix}@test.local`,
      tenant_id: tenantA,
      role: "ADMIN",
      workspace_role: "OWNER"
    };
    agentA = {
      id: `usr_agent_a_${suffix}`,
      email: `agent_a_${suffix}@test.local`,
      tenant_id: tenantA,
      role: "USER",
      workspace_role: "USER"
    };
    ownerB = {
      id: `usr_owner_b_${suffix}`,
      email: `owner_b_${suffix}@test.local`,
      tenant_id: tenantB,
      role: "ADMIN",
      workspace_role: "OWNER"
    };
    superAdmin = {
      id: `usr_super_${suffix}`,
      email: `super_${suffix}@test.local`,
      tenant_id: 1,
      role: "ADMIN",
      workspace_role: "OWNER",
      is_platform_admin: true
    };

    lineA1Id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO waba_phone_numbers (
        id, tenant_id, display_name, phone_number, phone_number_id, waba_id,
        quality_rating, status, is_active, active_status, is_default, registered_by, access_token
      ) VALUES (?, ?, 'Resort A Main Line', '+91 91111 00001', ?, ?, 'GREEN', 'VERIFIED', 1, 1, 1, ?, 'EAA_MOCK_VALID_TOKEN_FOR_LIFECYCLE_UNIT_TEST_0000000000001')
    `).run(lineA1Id, tenantA, phoneIdA1, `WABA_A_${suffix}`, ownerA.id);

    // Seed dependent flow, Studio experience, campaign, chat link + historical message/enquiry
    flowUuidA1 = crypto.randomUUID();
    db.prepare(`
      INSERT INTO conversation_flows (
        uuid, tenant_id, property_id, phone_number_id, name, category, flow_role, trigger_type, status
      ) VALUES (?, ?, ?, ?, 'Concierge Flow A1', 'HOSPITALITY_ENQUIRY', 'MAIN', 'KEYWORD_MATCH', 'PUBLISHED')
    `).run(flowUuidA1, tenantA, propertyIdA, phoneIdA1);

    const expRes = db.prepare(`
      INSERT INTO inapp_experiences (
        tenant_id, slug, name, domain_type, assigned_phone_number_id, status
      ) VALUES (?, ?, 'Experience A1', 'HOSPITALITY', ?, 'PUBLISHED')
    `).run(tenantA, `exp-a1-${suffix}`, phoneIdA1);
    expIdA1 = Number(expRes.lastInsertRowid);

    campIdA1 = crypto.randomUUID();
    db.prepare(`
      INSERT INTO campaigns (
        id, tenant_id, name, status, user_id, phone_number_id
      ) VALUES (?, ?, 'Scheduled Promo A1', 'SCHEDULED', ?, ?)
    `).run(campIdA1, tenantA, ownerA.id, phoneIdA1);

    linkIdA1 = crypto.randomUUID();
    db.prepare(`
      INSERT INTO chat_links (
        id, tenant_id, user_id, phone_number_id, phone_number, title, slug, default_message
      ) VALUES (?, ?, ?, ?, '+91 91111 00001', 'Chat Link A1', ?, 'Hi!')
    `).run(linkIdA1, tenantA, ownerA.id, phoneIdA1, `cl-a1-${suffix}`);

    msgIdA1 = crypto.randomUUID();
    db.prepare(`
      INSERT INTO whatsapp_messages (
        id, tenant_id, user_id, phone_number_id, recipient_phone, direction, message_type, message_body, status
      ) VALUES (?, ?, ?, ?, '+919900011111', 'OUTBOUND', 'TEXT', 'Historical greeting', 'DELIVERED')
    `).run(msgIdA1, tenantA, ownerA.id, phoneIdA1);

    const cRes = db.prepare(`
      INSERT INTO contacts (tenant_id, phone_e164, name)
      VALUES (?, '+919900011111', 'Guest A')
    `).run(tenantA);
    contactIdA = Number(cRes.lastInsertRowid);

    const eRes = db.prepare(`
      INSERT INTO booking_enquiries (
        tenant_id, property_id, contact_id, guest_name, phone_e164, check_in, check_out, status
      ) VALUES (?, ?, ?, 'Guest A', '+919900011111', '2026-12-20', '2026-12-22', 'WON')
    `).run(tenantA, propertyIdA, contactIdA);
    enquiryIdA = Number(eRes.lastInsertRowid);
  });

  after(async () => {
    try {
      db.prepare("DELETE FROM audit_logs WHERE tenant_id IN (?, ?)").run(tenantA, tenantB);
      db.prepare("DELETE FROM booking_enquiries WHERE tenant_id IN (?, ?)").run(tenantA, tenantB);
      db.prepare("DELETE FROM contacts WHERE tenant_id IN (?, ?)").run(tenantA, tenantB);
      db.prepare("DELETE FROM customer_replies WHERE tenant_id IN (?, ?)").run(tenantA, tenantB);
      db.prepare("DELETE FROM whatsapp_messages WHERE tenant_id IN (?, ?)").run(tenantA, tenantB);
      db.prepare("DELETE FROM chat_links WHERE tenant_id IN (?, ?)").run(tenantA, tenantB);
      db.prepare("DELETE FROM campaigns WHERE tenant_id IN (?, ?)").run(tenantA, tenantB);
      db.prepare("DELETE FROM inapp_experiences WHERE tenant_id IN (?, ?)").run(tenantA, tenantB);
      db.prepare("DELETE FROM conversation_flows WHERE tenant_id IN (?, ?)").run(tenantA, tenantB);
      db.prepare("DELETE FROM waba_phone_numbers WHERE tenant_id IN (?, ?)").run(tenantA, tenantB);
      db.prepare("DELETE FROM properties WHERE tenant_id IN (?, ?)").run(tenantA, tenantB);
      db.prepare("DELETE FROM tenants WHERE id IN (?, ?)").run(tenantA, tenantB);
    } catch (_) {}
    await closeTestResources();
  });

  test("1. Workspace Owner can change/replace line in-place (with mocked Meta verify) and cascade phone_number_id updates", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      assert.ok(String(url).includes(swappedPhoneIdA1), "Meta verify call must target new phoneNumberId");
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            id: swappedPhoneIdA1,
            verified_name: "Resort A Swapped",
            display_phone_number: "+91 92222 00002",
            quality_rating: "GREEN",
            code_verification_status: "VERIFIED"
          };
        }
      };
    };

    try {
      const req = {
        user: ownerA,
        params: { id: lineA1Id },
        body: {
          phone_number_id: swappedPhoneIdA1,
          waba_id: `WABA_A_NEW_${suffix}`,
          verified_name: "Resort A Swapped",
          display_phone_number: "+91 92222 00002",
          access_token: "EAA_MOCK_SWAPPED_TOKEN_LONG_ENOUGH_FOR_VALIDATION_00000000002",
          verify_with_meta: true,
          reason: "Upgraded to dedicated WABA line"
        }
      };
      const res = mockRes();
      await whatsappLineController.changeWorkspaceLine(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.line.phone_number_id, swappedPhoneIdA1);
      assert.equal(res.body.line.display_name, "Resort A Swapped");
      phoneIdA1 = swappedPhoneIdA1;

      // Dependent entities must follow the new phone_number_id without losing history
      const flow = db.prepare("SELECT phone_number_id FROM conversation_flows WHERE uuid = ?").get(flowUuidA1);
      assert.equal(flow.phone_number_id, swappedPhoneIdA1);

      const exp = db.prepare("SELECT assigned_phone_number_id FROM inapp_experiences WHERE id = ?").get(expIdA1);
      assert.equal(exp.assigned_phone_number_id, swappedPhoneIdA1);

      const camp = db.prepare("SELECT phone_number_id FROM campaigns WHERE id = ?").get(campIdA1);
      assert.equal(camp.phone_number_id, swappedPhoneIdA1);

      const link = db.prepare("SELECT phone_number_id FROM chat_links WHERE id = ?").get(linkIdA1);
      assert.equal(link.phone_number_id, swappedPhoneIdA1);

      const audit = db.prepare("SELECT action, details FROM audit_logs WHERE tenant_id = ? AND action = 'LINE_CHANGED' ORDER BY id DESC LIMIT 1").get(tenantA);
      assert.ok(audit, "Audit log LINE_CHANGED must be recorded");
      assert.ok(String(audit.details).includes(swappedPhoneIdA1));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("2. RBAC & Cross-tenant guards reject standard agents and foreign workspace owners with 403", async () => {
    // Non-admin agent in Tenant A rejected
    const r1 = mockRes();
    await whatsappLineController.changeWorkspaceLine({
      user: agentA,
      params: { id: lineA1Id },
      body: { verified_name: "Hack", display_phone_number: "+91 000" }
    }, r1);
    assert.equal(r1.statusCode, 403);

    const r2 = mockRes();
    await whatsappLineController.listWorkspaceLines({ user: agentA, params: {} }, r2);
    assert.equal(r2.statusCode, 403);

    // Owner of Tenant B rejected from touching Tenant A line
    const r3 = mockRes();
    await whatsappLineController.disconnectWorkspaceLine({
      user: ownerB,
      params: { id: lineA1Id },
      body: { reason: "Cross-tenant attempt" }
    }, r3);
    assert.equal(r3.statusCode, 403);

    // Owner of Tenant B rejected from Super Admin endpoints
    const r4 = mockRes();
    await whatsappLineController.listTenantLinesAdmin({
      user: ownerB,
      params: { tenantId: String(tenantA) }
    }, r4);
    assert.equal(r4.statusCode, 403);
  });

  test("3. Disconnecting pauses sends, marks verify-meta offline, suppresses webhook auto-reply, and Reconnect restores active state", async () => {
    const discRes = mockRes();
    await whatsappLineController.disconnectWorkspaceLine({
      user: ownerA,
      params: { id: lineA1Id },
      body: { reason: "Maintenance pause" }
    }, discRes);
    assert.equal(discRes.statusCode, 200);
    assert.equal(discRes.body.line.status, "DISCONNECTED");
    assert.equal(discRes.body.line.is_active, 0);

    // Connect endpoint must report connected=false & activeLinesCount=0
    const acctRes = mockRes();
    await sarvyaConnectController.listWhatsAppAccounts({ user: ownerA }, acctRes);
    assert.equal(acctRes.statusCode, 200);
    assert.equal(acctRes.body.connected, false);
    assert.equal(acctRes.body.activeLinesCount, 0);
    assert.equal(acctRes.body.connectedNumbersCount, 1);

    // Topbar / verify-meta check must fail closed for Tenant A
    const verifyRes = mockRes();
    await settingsController.handleTestConnection({ user: ownerA, body: {} }, verifyRes);
    assert.equal(verifyRes.statusCode, 400);
    assert.equal(verifyRes.body.success, false);

    // Outbound credential resolver must reject disconnected line
    assert.throws(() => {
      metaWhatsAppService.resolveCredentials({ phoneNumberId: phoneIdA1, tenantId: tenantA });
    }, /DISCONNECTED/i);

    // Webhook resolver & saveCustomerReply must suppress disconnected receiving account
    assert.equal(resolveWhatsAppContext(phoneIdA1), null);
    const savedReply = webhookService.saveCustomerReply(
      { id: `wa_disc_${suffix}`, from: "919900011111", type: "text", text: { body: "hello" } },
      [],
      { metadata: { phone_number_id: phoneIdA1 } }
    );
    assert.equal(savedReply, null);

    // Reconnect restores line & connectivity
    const reconnRes = mockRes();
    await whatsappLineController.reconnectWorkspaceLine({
      user: ownerA,
      params: { id: lineA1Id },
      body: { reason: "Maintenance complete" }
    }, reconnRes);
    assert.equal(reconnRes.statusCode, 200);
    assert.equal(reconnRes.body.line.is_active, 1);
    assert.equal(reconnRes.body.line.is_default, 1);

    const ctxAfter = resolveWhatsAppContext(phoneIdA1);
    assert.ok(ctxAfter && Number(ctxAfter.tenantId) === tenantA);

    const acctAfter = mockRes();
    await sarvyaConnectController.listWhatsAppAccounts({ user: ownerA }, acctAfter);
    assert.equal(acctAfter.body.connected, true);
    assert.equal(acctAfter.body.activeLinesCount, 1);
  });

  test("4. Removing safely unbinds/reassigns dependencies, preserves historical records, wipes tokens, and allows re-attaching phone_number_id", async () => {
    lineA2Id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO waba_phone_numbers (
        id, tenant_id, display_name, phone_number, phone_number_id, waba_id,
        quality_rating, status, is_active, active_status, is_default, registered_by, access_token
      ) VALUES (?, ?, 'Resort A Backup Line', '+91 93333 00003', ?, ?, 'GREEN', 'VERIFIED', 1, 1, 0, ?, 'EAA_MOCK_BACKUP_TOKEN_LONG_ENOUGH_FOR_VALIDATION_00000000003')
    `).run(lineA2Id, tenantA, phoneIdA2, `WABA_A_${suffix}`, ownerA.id);

    // Inspect impact before removing lineA1
    const impRes = mockRes();
    await whatsappLineController.getWorkspaceLineImpact({
      user: ownerA,
      params: { id: lineA1Id }
    }, impRes);
    assert.equal(impRes.statusCode, 200);
    assert.ok(impRes.body.impacts.flowsCount >= 1);
    assert.ok(impRes.body.impacts.experiencesCount >= 1);
    assert.ok(impRes.body.impacts.campaignsCount >= 1);
    assert.ok(impRes.body.impacts.chatLinksCount >= 1);
    assert.equal(impRes.body.activeSiblings.length, 1);

    // Remove lineA1 while reassigning to lineA2
    const remRes = mockRes();
    await whatsappLineController.removeWorkspaceLine({
      user: ownerA,
      params: { id: lineA1Id },
      body: { replacementLineId: lineA2Id, reason: "Retiring A1" }
    }, remRes);
    assert.equal(remRes.statusCode, 200);
    assert.equal(remRes.body.success, true);

    // Verify soft-delete + token wipe + preservation of messages & bookings
    const rawA1 = db.prepare("SELECT delete_status, status, is_active, access_token, access_token_enc, deleted_at FROM waba_phone_numbers WHERE id = ?").get(lineA1Id);
    assert.equal(Number(rawA1.delete_status), 1);
    assert.equal(rawA1.status, "REMOVED");
    assert.equal(Number(rawA1.is_active), 0);
    assert.equal(rawA1.access_token, null);
    assert.equal(rawA1.access_token_enc, null);
    assert.ok(rawA1.deleted_at);

    const flowAfter = db.prepare("SELECT phone_number_id FROM conversation_flows WHERE uuid = ?").get(flowUuidA1);
    assert.equal(flowAfter.phone_number_id, phoneIdA2);
    const expAfter = db.prepare("SELECT assigned_phone_number_id FROM inapp_experiences WHERE id = ?").get(expIdA1);
    assert.equal(expAfter.assigned_phone_number_id, phoneIdA2);

    const msgPreserved = db.prepare("SELECT id FROM whatsapp_messages WHERE id = ?").get(msgIdA1);
    assert.ok(msgPreserved, "Historical WhatsApp messages must never be deleted");
    const enqPreserved = db.prepare("SELECT id FROM booking_enquiries WHERE id = ?").get(enquiryIdA);
    assert.ok(enqPreserved, "Historical booking enquiries must never be deleted");

    // Remove last active line (lineA2) without replacement -> pauses active scheduled campaign & sets refs NULL
    const remLastRes = mockRes();
    await whatsappLineController.removeWorkspaceLine({
      user: ownerA,
      params: { id: lineA2Id },
      body: { reason: "Closing workspace WhatsApp" }
    }, remLastRes);
    assert.equal(remLastRes.statusCode, 200);
    assert.equal(remLastRes.body.activeLinesCount, 0);

    const campPaused = db.prepare("SELECT phone_number_id, status FROM campaigns WHERE id = ?").get(campIdA1);
    assert.equal(campPaused.phone_number_id, null);
    assert.equal(campPaused.status, "PAUSED");

    const expUnbound = db.prepare("SELECT assigned_phone_number_id FROM inapp_experiences WHERE id = ?").get(expIdA1);
    assert.equal(expUnbound.assigned_phone_number_id, null);

    // Re-attach the exact previously removed phone_number_id (swappedPhoneIdA1) to Tenant B cleanly (active_phone_number_id unique constraint test)
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          id: phoneIdA1,
          verified_name: "Reattached on B",
          display_phone_number: "+91 94444 00004",
          quality_rating: "GREEN",
          status: "VERIFIED"
        };
      }
    });
    try {
      const reattachRes = mockRes();
      await sarvyaConnectController.connectWhatsAppAccount({
        user: ownerB,
        body: {
          displayName: "Reattached on B",
          phoneNumber: "+91 94444 00004",
          phoneNumberId: phoneIdA1,
          wabaId: `WABA_B_${suffix}`,
          isDefault: true
        }
      }, reattachRes);
      assert.ok([200, 201].includes(reattachRes.statusCode), `Expected 200 or 201, got ${reattachRes.statusCode}`);
      assert.equal(reattachRes.body.success, true);
      assert.equal(reattachRes.body.account.phone_number_id, phoneIdA1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("5. Super Admin can inspect, disconnect, reconnect, change, and remove tenant lines with audit logging", async () => {
    const listRes = mockRes();
    await whatsappLineController.listTenantLinesAdmin({
      user: superAdmin,
      params: { tenantId: String(tenantB) }
    }, listRes);
    assert.equal(listRes.statusCode, 200);
    assert.equal(listRes.body.lines.length, 1);
    const bLineId = listRes.body.lines[0].id;

    // Force disconnect as Super Admin
    const discRes = mockRes();
    await whatsappLineController.disconnectTenantLineAdmin({
      user: superAdmin,
      params: { tenantId: String(tenantB), id: bLineId },
      body: { reason: "Policy audit hold" }
    }, discRes);
    assert.equal(discRes.statusCode, 200);
    assert.equal(discRes.body.line.is_active, 0);

    // Reconnect as Super Admin
    const recRes = mockRes();
    await whatsappLineController.reconnectTenantLineAdmin({
      user: superAdmin,
      params: { tenantId: String(tenantB), id: bLineId },
      body: { reason: "Audit hold lifted" }
    }, recRes);
    assert.equal(recRes.statusCode, 200);
    assert.equal(recRes.body.line.is_active, 1);

    // Legacy deletePhoneNumber endpoint must also use safe soft-delete even for default lines
    const legacyDelRes = mockRes();
    await adminController.deletePhoneNumber({
      user: superAdmin,
      params: { id: bLineId },
      body: { reason: "Super Admin cleanup" }
    }, legacyDelRes);
    assert.equal(legacyDelRes.statusCode, 200);
    assert.equal(legacyDelRes.body.success, true);

    const bAudit = db.prepare("SELECT action, details FROM audit_logs WHERE tenant_id = ? ORDER BY id ASC").all(tenantB);
    const actions = bAudit.map((r) => r.action);
    assert.ok(actions.includes("LINE_DISCONNECTED"));
    assert.ok(actions.includes("LINE_RECONNECTED"));
    assert.ok(actions.includes("LINE_REMOVED"));
    assert.ok(bAudit.some((r) => String(r.details).includes("Policy audit hold")));
  });

  test("6. EXPIRED sender line status resets cleanly to ACTIVE on Test Connection, Update Token, and Change Line", async () => {
    const expLineId = crypto.randomUUID();
    const expPhoneId = `999004${suffix}`;
    db.prepare(`
      INSERT INTO waba_phone_numbers (
        id, tenant_id, display_name, phone_number, phone_number_id, waba_id,
        quality_rating, status, is_active, active_status, is_default, registered_by, access_token,
        token_expired_at, last_error
      ) VALUES (?, ?, 'Expired Resort Line', '+91 95555 00005', ?, ?, 'GREEN', 'EXPIRED', 1, 1, 1, ?, 'EAA_MOCK_TOKEN_FOR_EXPIRED_RECOVERY_TEST_000000000000005', UTC_TIMESTAMP(), 'OAuth token expired')
    `).run(expLineId, tenantB, expPhoneId, `WABA_B_${suffix}`, ownerB.id);

    // While EXPIRED, inbound webhook resolver must reject receiving account
    assert.equal(resolveWhatsAppContext(expPhoneId), null);

    // Mock Meta returning CONNECTED + stale code_verification_status='EXPIRED'
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          id: expPhoneId,
          verified_name: "Expired Resort Line",
          display_phone_number: "+91 95555 00005",
          quality_rating: "GREEN",
          code_verification_status: "EXPIRED",
          status: "CONNECTED"
        };
      }
    });

    try {
      // 1) Test Connection resets EXPIRED -> ACTIVE and enables webhook delivery
      const testRes = mockRes();
      await adminController.testPhoneNumber({
        user: ownerB,
        params: { id: expLineId },
        body: {}
      }, testRes);
      assert.equal(testRes.statusCode, 200);
      assert.equal(testRes.body.data.status, "ACTIVE");
      assert.equal(testRes.body.line.status, "ACTIVE");

      const rowAfterTest = db.prepare("SELECT status, is_active, token_expired_at, last_error FROM waba_phone_numbers WHERE id = ?").get(expLineId);
      assert.equal(rowAfterTest.status, "ACTIVE");
      assert.equal(Number(rowAfterTest.is_active), 1);
      assert.equal(rowAfterTest.token_expired_at, null);
      assert.equal(rowAfterTest.last_error, null);
      assert.equal(resolveWhatsAppContext(expPhoneId)?.tenantId, tenantB);

      // 2) Mark EXPIRED again and verify Update Token resets to ACTIVE
      db.prepare("UPDATE waba_phone_numbers SET status = 'EXPIRED', token_expired_at = UTC_TIMESTAMP(), last_error = 'Token invalid' WHERE id = ?").run(expLineId);
      const tokRes = mockRes();
      await adminController.updatePhoneNumberToken({
        user: ownerB,
        params: { id: expLineId },
        body: { token: "EAA_FRESH_TOKEN_LONG_ENOUGH_FOR_RECOVERY_TEST_000000000006" }
      }, tokRes);
      assert.equal(tokRes.statusCode, 200);
      assert.equal(tokRes.body.data.status, "ACTIVE");
      assert.equal(tokRes.body.line.status, "ACTIVE");

      // 3) Mark EXPIRED again and verify Change Line resets to ACTIVE even without verify_with_meta
      db.prepare("UPDATE waba_phone_numbers SET status = 'EXPIRED', token_expired_at = UTC_TIMESTAMP(), last_error = 'Token expired' WHERE id = ?").run(expLineId);
      const chgRes = mockRes();
      await whatsappLineController.changeWorkspaceLine({
        user: ownerB,
        params: { id: expLineId },
        body: {
          access_token: "EAA_CHANGED_TOKEN_LONG_ENOUGH_FOR_RECOVERY_TEST_0000000007",
          verified_name: "Recovered Resort Line",
          display_phone_number: "+91 95555 00005"
        }
      }, chgRes);
      assert.equal(chgRes.statusCode, 200);
      assert.equal(chgRes.body.line.status, "ACTIVE");
      assert.equal(chgRes.body.line.is_active, 1);
      assert.equal(resolveWhatsAppContext(expPhoneId)?.tenantId, tenantB);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
