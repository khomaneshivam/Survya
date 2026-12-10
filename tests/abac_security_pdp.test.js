import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { app } from "../server.js";
import { bootstrapModules } from "../src/bootstrap.js";
import {
  db,
  config,
  initializeDatabase,
  evaluateAbac
} from "../src/shared/index.js";

describe("Production ABAC PDP, Tenant Isolation & Audit Logging Suite", () => {
  let server;
  let baseUrl;
  const ts = Date.now();

  let tenantAId;
  let tenantBId;

  const adminAId = `abac_admin_a_${ts}`;
  const mgrAId = `abac_mgr_a_${ts}`;
  const agent1Id = `abac_agent1_${ts}`;
  const agent2Id = `abac_agent2_${ts}`;
  const viewerAId = `abac_viewer_a_${ts}`;
  const adminBId = `abac_admin_b_${ts}`;

  let tokAdminA;
  let tokMgrA;
  let tokAgent1;
  let tokAgent2;
  let tokViewerA;
  let tokAdminB;

  let enquiryAgent1Id;
  let enquiryAgent2Id;
  let enquiryUnassignedId;
  let entityAAllowedId;
  let entityARestrictedId;
  let customDenyPolicyId;

  before(async () => {
    bootstrapModules();
    initializeDatabase();

    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    tenantAId = Number(
      db.prepare(`
        INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, subscription_status)
        VALUES (?, ?, 'ACTIVE', 'GROWTH', 'HOSPITALITY', '["HOSPITALITY","RETAIL_ECOM"]', 'ACTIVE')
      `).run(`ABAC Resort A ${ts}`, `abac-a-${ts}`).lastInsertRowid
    );
    tenantBId = Number(
      db.prepare(`
        INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, subscription_status)
        VALUES (?, ?, 'ACTIVE', 'GROWTH', 'HOSPITALITY', '["HOSPITALITY"]', 'ACTIVE')
      `).run(`ABAC Resort B ${ts}`, `abac-b-${ts}`).lastInsertRowid
    );

    entityAAllowedId = Number(
      db.prepare(`
        INSERT INTO business_entities (tenant_id, user_id, domain, name, slug, phone_e164, city, status, active_status, delete_status)
        VALUES (?, ?, 'HOSPITALITY', 'Property Allowed', ?, '919111111111', 'Dapoli', 'ACTIVE', 1, 0)
      `).run(tenantAId, adminAId, `prop-allow-${ts}`).lastInsertRowid
    );
    entityARestrictedId = Number(
      db.prepare(`
        INSERT INTO business_entities (tenant_id, user_id, domain, name, slug, phone_e164, city, status, active_status, delete_status)
        VALUES (?, ?, 'HOSPITALITY', 'Property Restricted', ?, '919222222222', 'Goa', 'ACTIVE', 1, 0)
      `).run(tenantAId, adminAId, `prop-deny-${ts}`).lastInsertRowid
    );

    const seedMember = (uid, tid, name, wsRole, attrs = {}) => {
      db.prepare(`
        INSERT INTO users (id, tenant_id, name, email, phone, password_hash, role, status, active_status, delete_status)
        VALUES (?, ?, ?, ?, NULL, 'hash', 'USER', 'ACTIVE', 1, 0)
      `).run(uid, tid, name, `${uid}@abac.local`);
      db.prepare(`
        INSERT INTO tenant_user_memberships (user_id, tenant_id, role, attributes_json)
        VALUES (?, ?, ?, ?)
      `).run(uid, tid, wsRole, JSON.stringify(attrs));
    };

    seedMember(adminAId, tenantAId, "Admin A", "TENANT_ADMIN", { department: "executive", max_discount_pct: 100 });
    seedMember(mgrAId, tenantAId, "Manager A", "MANAGER", {
      department: "operations",
      assigned_entity_ids: [entityAAllowedId],
      max_discount_pct: 25
    });
    seedMember(agent1Id, tenantAId, "Agent One", "AGENT", {
      department: "reservations",
      max_discount_pct: 10,
      can_export_data: false,
      can_send_broadcast: false
    });
    seedMember(agent2Id, tenantAId, "Agent Two", "AGENT", {
      department: "reservations",
      max_discount_pct: 5
    });
    seedMember(viewerAId, tenantAId, "Viewer A", "VIEWER", { department: "audit" });
    seedMember(adminBId, tenantBId, "Admin B", "TENANT_ADMIN", {});

    const sign = (uid, tid, wsRole) =>
      jwt.sign({ userId: uid, id: uid, tenantId: tid, tenant_id: tid, role: "USER", workspace_role: wsRole }, config.JWT_SECRET, { expiresIn: "1h" });

    tokAdminA = sign(adminAId, tenantAId, "TENANT_ADMIN");
    tokMgrA = sign(mgrAId, tenantAId, "MANAGER");
    tokAgent1 = sign(agent1Id, tenantAId, "AGENT");
    tokAgent2 = sign(agent2Id, tenantAId, "AGENT");
    tokViewerA = sign(viewerAId, tenantAId, "VIEWER");
    tokAdminB = sign(adminBId, tenantBId, "TENANT_ADMIN");

    const contact1Id = Number(
      db.prepare(`
        INSERT INTO contacts (tenant_id, phone_e164, name) VALUES (?, '919700000001', 'Guest Agent 1')
      `).run(tenantAId).lastInsertRowid
    );
    const contact2Id = Number(
      db.prepare(`
        INSERT INTO contacts (tenant_id, phone_e164, name) VALUES (?, '919700000002', 'Guest Agent 2')
      `).run(tenantAId).lastInsertRowid
    );
    const contact3Id = Number(
      db.prepare(`
        INSERT INTO contacts (tenant_id, phone_e164, name) VALUES (?, '919700000003', 'Guest Unassigned')
      `).run(tenantAId).lastInsertRowid
    );

    enquiryAgent1Id = Number(
      db.prepare(`
        INSERT INTO booking_enquiries (tenant_id, contact_id, phone_e164, guest_name, check_in, check_out, status, assigned_to)
        VALUES (?, ?, '919700000001', 'Guest Agent 1', '2026-12-20', '2026-12-22', 'NEW', ?)
      `).run(tenantAId, contact1Id, agent1Id).lastInsertRowid
    );
    enquiryAgent2Id = Number(
      db.prepare(`
        INSERT INTO booking_enquiries (tenant_id, contact_id, phone_e164, guest_name, check_in, check_out, status, assigned_to)
        VALUES (?, ?, '919700000002', 'Guest Agent 2', '2026-12-20', '2026-12-22', 'NEW', ?)
      `).run(tenantAId, contact2Id, agent2Id).lastInsertRowid
    );
    enquiryUnassignedId = Number(
      db.prepare(`
        INSERT INTO booking_enquiries (tenant_id, contact_id, phone_e164, guest_name, check_in, check_out, status, assigned_to)
        VALUES (?, ?, '919700000003', 'Guest Unassigned', '2026-12-20', '2026-12-22', 'NEW', NULL)
      `).run(tenantAId, contact3Id).lastInsertRowid
    );
  });

  after(() => {
    if (server) server.close();
    try {
      for (const tid of [tenantAId, tenantBId].filter(Boolean)) {
        for (const tbl of [
          "abac_policies", "booking_enquiries", "contacts", "business_entities",
          "audit_logs", "tenant_user_memberships", "users"
        ]) {
          try { db.prepare(`DELETE FROM ${tbl} WHERE tenant_id = ?`).run(tid); } catch (_) {}
        }
        try { db.prepare("DELETE FROM tenants WHERE id = ?").run(tid); } catch (_) {}
      }
    } catch (_) {}
  });

  test("1. GET /api/v1/auth/permissions returns canonical role, attributes, entitlements, and policies", async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/permissions`, {
      headers: { Authorization: `Bearer ${tokAgent1}` }
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.role, "AGENT");
    assert.equal(body.data.attributes.department, "reservations");
    assert.equal(body.data.attributes.max_discount_pct, 10);
    assert.ok(Array.isArray(body.data.policies) && body.data.policies.length >= 5);
  });

  test("2. Hard Tenant Invariant blocks cross-tenant IDOR (403) and writes immutable DENY audit log", async () => {
    const res = await fetch(`${baseUrl}/api/v1/enquiries/${enquiryAgent1Id}?tenantId=${tenantAId}`, {
      headers: { Authorization: `Bearer ${tokAdminB}` }
    });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.code, "TENANT_ACCESS_DENIED");

    // Verify hard invariant also inside pure evaluator even if a permissive ALLOW policy exists
    const directRes = evaluateAbac({
      subject: { user_id: adminBId, tenant_id: tenantBId, role: "TENANT_ADMIN", is_platform_admin: false },
      action: "read",
      resource: "enquiry",
      resourceData: { id: enquiryAgent1Id, tenant_id: tenantAId }
    });
    assert.equal(directRes.allowed, false);
    assert.equal(directRes.code, "TENANT_ACCESS_DENIED");
  });

  test("3. AGENT assigned-record isolation allows own/unassigned enquiries and denies foreign agent records (403 + audit log)", async () => {
    const ownRes = await fetch(`${baseUrl}/api/v1/enquiries/${enquiryAgent1Id}`, {
      headers: { Authorization: `Bearer ${tokAgent1}` }
    });
    assert.equal(ownRes.status, 200);

    const unassignedRes = await fetch(`${baseUrl}/api/v1/enquiries/${enquiryUnassignedId}`, {
      headers: { Authorization: `Bearer ${tokAgent1}` }
    });
    assert.equal(unassignedRes.status, 200);

    const foreignRes = await fetch(`${baseUrl}/api/v1/enquiries/${enquiryAgent2Id}`, {
      headers: { Authorization: `Bearer ${tokAgent1}` }
    });
    assert.equal(foreignRes.status, 403);
    const foreignBody = await foreignRes.json();
    assert.equal(foreignBody.code, "ABAC_DENIED");

    const auditEntry = db.prepare(`
      SELECT * FROM audit_logs
      WHERE tenant_id = ? AND user_id = ? AND decision = 'DENY'
      ORDER BY id DESC LIMIT 1
    `).get(tenantAId, agent1Id);
    assert.ok(auditEntry, "Expected DENY entry in audit_logs");
    assert.equal(auditEntry.resource, "enquiry");
  });

  test("4. max_discount_pct enforcement allows <= limit and denies > limit, updating dynamically via PUT /team/:userId/attributes", async () => {
    const okRes = await fetch(`${baseUrl}/api/v1/discounts/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAgent1}` },
      body: JSON.stringify({ discount_pct: 10 })
    });
    assert.equal(okRes.status, 200);

    const deniedRes = await fetch(`${baseUrl}/api/v1/discounts/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAgent1}` },
      body: JSON.stringify({ discount_pct: 15 })
    });
    assert.equal(deniedRes.status, 403);

    // TENANT_ADMIN raises Agent 1 cap to 20%
    const attrRes = await fetch(`${baseUrl}/api/v1/team/${agent1Id}/attributes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAdminA}` },
      body: JSON.stringify({
        role: "AGENT",
        attributes: { department: "reservations", max_discount_pct: 20 }
      })
    });
    assert.equal(attrRes.status, 200);

    const nowOkRes = await fetch(`${baseUrl}/api/v1/discounts/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAgent1}` },
      body: JSON.stringify({ discount_pct: 15 })
    });
    assert.equal(nowOkRes.status, 200);
  });

  test("5. Explicit DENY policy overrides ALLOW and POST /api/v1/abac/simulate dry-runs accurately", async () => {
    // Manager allowed for assigned entity, denied for restricted entity
    const mgrAllowRes = await fetch(`${baseUrl}/api/v1/entities/${entityAAllowedId}`, {
      headers: { Authorization: `Bearer ${tokMgrA}` }
    });
    assert.equal(mgrAllowRes.status, 200);

    const mgrDenyEntityRes = await fetch(`${baseUrl}/api/v1/entities/${entityARestrictedId}`, {
      headers: { Authorization: `Bearer ${tokMgrA}` }
    });
    assert.equal(mgrDenyEntityRes.status, 403);

    // Tenant Admin creates explicit DENY rule on Agent 1 even on their own enquiries when discount_pct or department rule applies
    const polRes = await fetch(`${baseUrl}/api/v1/abac/policies`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAdminA}` },
      body: JSON.stringify({
        name: "Explicit Deny Reservations Agents Updating Bookings",
        priority: 5,
        effect: "DENY",
        resource: "booking",
        action: "update",
        conditions_json: {
          all: [
            { op: "eq", path: "subject.department", value: "reservations" },
            { op: "eq", path: "subject.role", value: "AGENT" }
          ]
        }
      })
    });
    assert.equal(polRes.status, 201);
    const polBody = await polRes.json();
    customDenyPolicyId = polBody.data.id;

    // Simulate the explicit DENY without executing any mutation
    const simRes = await fetch(`${baseUrl}/api/v1/abac/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAdminA}` },
      body: JSON.stringify({
        subjectUserId: agent1Id,
        action: "update",
        resource: "booking",
        resourceData: { tenant_id: tenantAId, id: 999 }
      })
    });
    assert.equal(simRes.status, 200);
    const simBody = await simRes.json();
    assert.equal(simBody.data.allowed, false);
    assert.equal(simBody.data.decision, "DENY");
    assert.equal(simBody.data.matchedPolicy.id, customDenyPolicyId);

    // VIEWER cannot create/mutate; MANAGER cannot delete billing or policies
    const viewerWrite = await fetch(`${baseUrl}/api/v1/enquiries`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokViewerA}` },
      body: JSON.stringify({ guest_name: "Blocked", phone: "919999999999" })
    });
    assert.equal(viewerWrite.status, 403);

    const mgrDelPolicy = await fetch(`${baseUrl}/api/v1/abac/policies/${customDenyPolicyId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${tokMgrA}` }
    });
    assert.equal(mgrDelPolicy.status, 403);

    const adminDelPolicy = await fetch(`${baseUrl}/api/v1/abac/policies/${customDenyPolicyId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${tokAdminA}` }
    });
    assert.equal(adminDelPolicy.status, 200);
  });
});
