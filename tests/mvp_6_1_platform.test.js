import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { app } from "../server.js";
import { db, config, jobQueueService, jobWorkerEngine } from "../src/shared/index.js";
import { initializeDatabase } from "../src/shared/index.js";
import { bootstrapModules } from "../src/bootstrap.js";
import { webhookService } from "../src/modules/whatsapp/index.js";
import { workflowTriggerService, eventBus as workflowEventBus } from "../src/modules/workflows/index.js";

describe("MVP 6.1 Commercial Platform Integration Suite", () => {
  let server;
  let baseUrl;

  const ts = Date.now();
  let tenantAId;
  let tenantBId;
  let tenantASlug = `mvp-resort-a-${ts}`;
  let tenantBSlug = `mvp-resort-b-${ts}`;

  const adminAId = `mvp_admin_a_${ts}`;
  const managerAId = `mvp_mgr_a_${ts}`;
  const agentAId = `mvp_agent_a_${ts}`;
  const agentA2Id = `mvp_agent_a2_${ts}`;
  const viewerAId = `mvp_viewer_a_${ts}`;
  const adminBId = `mvp_admin_b_${ts}`;

  let tokAdminA;
  let tokManagerA;
  let tokAgentA;
  let tokViewerA;
  let tokAdminB;

  const testPhone = `919899${String(ts).slice(-6)}`;
  let createdFormId;
  let createdFormSlug;
  let createdEnquiryId;
  let createdQuoteId;
  let createdFlowId;

  before(async () => {
    bootstrapModules();
    initializeDatabase();
    void workflowEventBus;

    server = app.listen(0);
    const port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}`;

    const insA = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, subscription_status)
      VALUES (?, ?, 'ACTIVE', 'GROWTH', 'HOSPITALITY', '["HOSPITALITY"]', 'ACTIVE')
    `).run(`MVP Resort A ${ts}`, tenantASlug);
    tenantAId = Number(insA.lastInsertRowid);

    const insB = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json, subscription_status)
      VALUES (?, ?, 'ACTIVE', 'GROWTH', 'HOSPITALITY', '["HOSPITALITY"]', 'ACTIVE')
    `).run(`MVP Resort B ${ts}`, tenantBSlug);
    tenantBId = Number(insB.lastInsertRowid);

    const createMember = (uid, tid, name, role, wsRole, flags = null) => {
      db.prepare(`
        INSERT INTO users (id, tenant_id, name, email, phone, password_hash, role, status, active_status, delete_status)
        VALUES (?, ?, ?, ?, NULL, 'hash', ?, 'ACTIVE', 1, 0)
      `).run(uid, tid, name, `${uid}@mvp.local`, role);
      db.prepare(`
        INSERT INTO tenant_user_memberships (user_id, tenant_id, role, role_permissions_json)
        VALUES (?, ?, ?, ?)
      `).run(uid, tid, wsRole, flags ? JSON.stringify(flags) : null);
    };

    createMember(adminAId, tenantAId, "Admin A", "USER", "TENANT_ADMIN");
    createMember(managerAId, tenantAId, "Manager A", "USER", "MANAGER");
    createMember(agentAId, tenantAId, "Agent A1", "USER", "AGENT");
    createMember(agentA2Id, tenantAId, "Agent A2", "USER", "AGENT");
    createMember(viewerAId, tenantAId, "Viewer A", "USER", "READ_ONLY_VIEWER");
    createMember(adminBId, tenantBId, "Admin B", "USER", "TENANT_ADMIN");

    const sign = (id, tid, wsRole) =>
      jwt.sign({ userId: id, id, tenantId: tid, tenant_id: tid, role: "USER", workspace_role: wsRole }, config.JWT_SECRET, { expiresIn: "1h" });

    tokAdminA = sign(adminAId, tenantAId, "TENANT_ADMIN");
    tokManagerA = sign(managerAId, tenantAId, "MANAGER");
    tokAgentA = sign(agentAId, tenantAId, "AGENT");
    tokViewerA = sign(viewerAId, tenantAId, "READ_ONLY_VIEWER");
    tokAdminB = sign(adminBId, tenantBId, "TENANT_ADMIN");
  });

  after(() => {
    if (server) server.close();
    try {
      const ids = [tenantAId, tenantBId].filter(Boolean);
      for (const tid of ids) {
        for (const tbl of [
          "form_submissions", "forms", "enquiry_notes", "quote_items", "quotes",
          "booking_enquiries", "crm_tasks", "team_notifications", "consent_events",
          "contact_suppressions", "contacts", "customer_replies", "whatsapp_messages",
          "workflow_node_runs", "workflow_executions", "workflow_triggers",
          "conversation_flow_versions", "conversation_flows", "tenant_settings",
          "system_job_queue", "audit_logs", "tenant_user_memberships", "users"
        ]) {
          try { db.prepare(`DELETE FROM ${tbl} WHERE tenant_id = ?`).run(tid); } catch (_) {}
        }
        try { db.prepare("DELETE FROM tenants WHERE id = ?").run(tid); } catch (_) {}
      }
    } catch (_) {}
  });

  test("1. Health & Readiness probes return 200", async () => {
    const hRes = await fetch(`${baseUrl}/health`);
    assert.equal(hRes.status, 200);
    const hBody = await hRes.json();
    assert.equal(hBody.status, "healthy");

    const rRes = await fetch(`${baseUrl}/ready`);
    assert.equal(rRes.status, 200);
    const rBody = await rRes.json();
    assert.equal(rBody.ok, true);
    assert.equal(rBody.database, "connected");
  });

  test("2. Cross-tenant isolation (403 on foreign tenant IDs) & RBAC role restrictions", async () => {
    // Cross-tenant attempt via query/header/param fails with 403 TENANT_ACCESS_DENIED
    const crossQuery = await fetch(`${baseUrl}/api/v1/enquiries?tenantId=${tenantAId}`, {
      headers: { Authorization: `Bearer ${tokAdminB}` }
    });
    assert.equal(crossQuery.status, 403);
    const crossBody = await crossQuery.json();
    assert.equal(crossBody.code, "TENANT_ACCESS_DENIED");

    const crossHeader = await fetch(`${baseUrl}/api/v1/forms`, {
      headers: { Authorization: `Bearer ${tokAdminB}`, "x-tenant-id": String(tenantAId) }
    });
    assert.equal(crossHeader.status, 403);

    // AGENT cannot create forms, manage team, or view audit logs
    const agentFormRes = await fetch(`${baseUrl}/api/v1/forms`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAgentA}` },
      body: JSON.stringify({ name: "Blocked Agent Form" })
    });
    assert.equal(agentFormRes.status, 403);

    const agentTeamRes = await fetch(`${baseUrl}/api/v1/workspace/users`, {
      headers: { Authorization: `Bearer ${tokAgentA}` }
    });
    assert.equal(agentTeamRes.status, 403);

    const agentAuditRes = await fetch(`${baseUrl}/api/v1/workspace/audit-logs`, {
      headers: { Authorization: `Bearer ${tokAgentA}` }
    });
    assert.equal(agentAuditRes.status, 403);

    // READ_ONLY_VIEWER cannot create/mutate enquiries
    const viewerEnqRes = await fetch(`${baseUrl}/api/v1/enquiries`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokViewerA}` },
      body: JSON.stringify({ phone: testPhone, guest_name: "Blocked", check_in: "2026-12-20", check_out: "2026-12-22" })
    });
    assert.equal(viewerEnqRes.status, 403);

    // MANAGER can create forms & workflows; TENANT_ADMIN can view workspace audit logs
    const adminAuditRes = await fetch(`${baseUrl}/api/v1/workspace/audit-logs`, {
      headers: { Authorization: `Bearer ${tokAdminA}` }
    });
    assert.equal(adminAuditRes.status, 200);
  });

  test("3. Form Creation, Conditional Validation, Contact Dedupe, Workflow Execution (Lead + Task + Round-Robin Assign + Notify + Schedule Follow-Up)", async () => {
    // 3a. MANAGER creates a form with conditional visibility & consent_checkbox
    const createFormRes = await fetch(`${baseUrl}/api/v1/forms`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokManagerA}` },
      body: JSON.stringify({
        name: "Stay & Group Enquiry Form",
        slug: `stay-form-${ts}`,
        status: "PUBLISHED",
        fields: [
          { key: "full_name", type: "text", label: "Full Name", required: true },
          { key: "phone", type: "phone", label: "WhatsApp Phone", required: true },
          { key: "email", type: "email", label: "Email", required: false },
          { key: "trip_type", type: "select", label: "Trip Type", required: true, options: ["Family", "Corporate Group"] },
          {
            key: "group_headcount",
            type: "number",
            label: "Group Headcount",
            required: true,
            visibleWhen: { fieldKey: "trip_type", operator: "equals", value: "Corporate Group" }
          },
          { key: "whatsapp_consent", type: "consent_checkbox", label: "WhatsApp Opt-in", required: true, channel: "WHATSAPP" }
        ]
      })
    });
    assert.equal(createFormRes.status, 201);
    const formJson = await createFormRes.json();
    createdFormId = formJson.data.id;
    createdFormSlug = formJson.data.slug;
    assert.ok(formJson.data.iframeSnippet.includes(`/f/${tenantASlug}/${createdFormSlug}`));
    assert.ok(formJson.data.scriptSnippet.includes("URLSearchParams"));

    // 3b. Conditional visibility validation check:
    // Submitting trip_type = "Corporate Group" WITHOUT group_headcount must fail 400
    const failCondRes = await fetch(`${baseUrl}/api/v1/public/forms/${tenantASlug}/${createdFormSlug}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        answers: {
          full_name: "Test Corporate",
          phone: testPhone,
          trip_type: "Corporate Group",
          whatsapp_consent: true
        }
      })
    });
    assert.equal(failCondRes.status, 400);

    // 3c. Create & publish a DAG Workflow triggered by FORM_SUBMITTED
    const nodes = [
      { id: "n_trig", type: "FORM_SUBMITTED", title: "Form Submitted", config: { formId: String(createdFormId) } },
      { id: "n_lead", type: "CREATE_LEAD_OR_ENQUIRY", title: "Create Enquiry", config: { entityMode: "ENQUIRY", status: "NEW" } },
      { id: "n_task", type: "CREATE_TASK", title: "Create Task", config: { title: "Call {{ $trigger.contact.name }}", priority: "HIGH", dueInMinutes: 30 } },
      { id: "n_assign", type: "ASSIGN_OWNER", title: "Assign Round-Robin", config: { mode: "ROUND_ROBIN", roles: "AGENT,MANAGER" } },
      { id: "n_notify", type: "NOTIFY_TEAM", title: "Notify Owner", config: { title: "New Form Lead", message: "Assigned lead {{ $trigger.contact.name }}" } },
      { id: "n_followup", type: "SCHEDULE_FOLLOWUP", title: "Schedule Follow-Up", config: { delayMinutes: 5, to: "{{ $trigger.contact.phone_e164 }}", messageBody: "Hi, checking on your stay!" } }
    ];
    const transitions = [
      { id: "e1", source: "n_trig", target: "n_lead", sourceHandle: "main" },
      { id: "e2", source: "n_lead", target: "n_task", sourceHandle: "main" },
      { id: "e3", source: "n_task", target: "n_assign", sourceHandle: "main" },
      { id: "e4", source: "n_assign", target: "n_notify", sourceHandle: "main" },
      { id: "e5", source: "n_notify", target: "n_followup", sourceHandle: "main" }
    ];

    const flowRes = await fetch(`${baseUrl}/api/flows/conversation-flows`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAdminA}` },
      body: JSON.stringify({
        name: `Form Automation ${ts}`,
        nodes,
        transitions,
        variables: {}
      })
    });
    assert.equal(flowRes.status, 201);
    const flowData = await flowRes.json();
    createdFlowId = flowData.flow.id;

    const pubRes = await fetch(`${baseUrl}/api/flows/conversation-flows/${createdFlowId}/publish`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokAdminA}` }
    });
    assert.equal(pubRes.status, 200);

    // 3d. Submit form with Family trip_type (group_headcount hidden -> valid!) and UTM attribution
    const sub1Res = await fetch(`${baseUrl}/api/v1/public/forms/${tenantASlug}/${createdFormSlug}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        answers: {
          full_name: "Priya Deshmukh",
          phone: testPhone,
          email: "priya@example.com",
          trip_type: "Family",
          whatsapp_consent: true
        },
        utm_source: "instagram",
        utm_medium: "reel_cta",
        utm_campaign: "winter_beach",
        cta_id: "hero_cta_1",
        referrer_url: "https://instagram.com/konkan"
      })
    });
    assert.equal(sub1Res.status, 201);
    const sub1Body = await sub1Res.json();
    assert.equal(sub1Body.data.consentRecorded, true);
    assert.ok(sub1Body.data.workflowOutcome.createdEnquiryId);
    assert.ok(sub1Body.data.workflowOutcome.createdTaskIds.length >= 1);
    assert.ok(sub1Body.data.workflowOutcome.assignedOwnerId);

    createdEnquiryId = sub1Body.data.workflowOutcome.createdEnquiryId;

    // 3e. Deduplication check: re-submit with normalized phone (+91...) -> reuses same contact.id!
    const sub2Res = await fetch(`${baseUrl}/api/v1/public/forms/${createdFormId}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        answers: {
          full_name: "Priya Deshmukh",
          phone: `+${testPhone}`,
          trip_type: "Family",
          whatsapp_consent: true
        },
        utm_source: "google"
      })
    });
    assert.equal(sub2Res.status, 201);
    const sub2Body = await sub2Res.json();
    assert.equal(sub2Body.data.contact.id, sub1Body.data.contact.id);
    assert.equal(sub2Body.data.contact.created, false);
  });

  test("4. WhatsApp delivery status sync & STOP opt-out cancelling scheduled follow-ups", async () => {
    const wamid = `wamid_out_${ts}`;
    db.prepare(`
      INSERT INTO whatsapp_messages (
        id, tenant_id, recipient_phone, direction, message_type, template_category,
        message_body, status, meta_message_id, created_at
      ) VALUES (?, ?, ?, 'OUTBOUND', 'template', 'UTILITY', 'Hello guest', 'SENT', ?, UTC_TIMESTAMP())
    `).run(crypto.randomUUID(), tenantAId, testPhone, wamid);

    db.prepare(`
      INSERT INTO customer_replies (
        tenant_id, wa_message_id, from_phone, customer_name, message_type,
        message_body, reply_text, reply_status, received_at, source
      ) VALUES (?, ?, ?, 'Priya Deshmukh', 'outbound', 'Hello guest', 'Hello guest', 'SENT', UTC_TIMESTAMP(), 'WHATSAPP')
    `).run(tenantAId, wamid, testPhone);

    // 4a. Meta status webhook DELIVERED -> READ updates whatsapp_messages + customer_replies
    webhookService.updateRecipientDeliveryStatus({ id: wamid, status: "delivered", timestamp: String(Math.floor(Date.now() / 1000)) });
    let cr = db.prepare("SELECT reply_status FROM customer_replies WHERE wa_message_id = ?").get(wamid);
    assert.equal(cr.reply_status, "DELIVERED");

    webhookService.updateRecipientDeliveryStatus({ id: wamid, status: "read", timestamp: String(Math.floor(Date.now() / 1000)) });
    cr = db.prepare("SELECT reply_status FROM customer_replies WHERE wa_message_id = ?").get(wamid);
    assert.equal(cr.reply_status, "READ");

    // 4b. Usage report returns category counts + delivery rate
    const usageRes = await fetch(`${baseUrl}/api/v1/whatsapp/usage`, {
      headers: { Authorization: `Bearer ${tokAdminA}` }
    });
    assert.equal(usageRes.status, 200);
    const usageJson = await usageRes.json();
    assert.ok(usageJson.whatsappMessagesSummary.total >= 1);
    assert.ok(usageJson.whatsappMessagesSummary.read >= 1);

    // 4c. Enqueue a pending FOLLOWUP_SCHEDULED_SEND job and trigger STOP opt-out
    const pendingFollowup = jobQueueService.enqueueJob({
      tenantId: tenantAId,
      queueName: "default",
      jobType: "FOLLOWUP_SCHEDULED_SEND",
      runAt: new Date(Date.now() + 300 * 1000),
      payload: {
        tenantId: tenantAId,
        phone: testPhone,
        templateName: "stay_followup",
        isSimulation: true
      }
    });

    const preStopJobs = db.prepare(`
      SELECT COUNT(*) AS c FROM system_job_queue
      WHERE tenant_id = ? AND status = 'PENDING' AND job_type = 'FOLLOWUP_SCHEDULED_SEND' AND payload_json LIKE ?
    `).get(tenantAId, `%${testPhone.slice(-10)}%`).c;
    assert.ok(preStopJobs >= 1);

    webhookService._handleInboundOptOut(tenantAId, testPhone, `wamid_stop_${ts}`, "STOP", "customer");

    const postStopJobs = db.prepare(`
      SELECT COUNT(*) AS c FROM system_job_queue
      WHERE id = ? AND status = 'CANCELLED'
    `).get(pendingFollowup.jobId).c;
    assert.equal(postStopJobs, 1);

    // Direct worker execution guard: even if an uncancelled followup runs, it skips OPTED_OUT contacts
    const followupHandler = jobWorkerEngine.handlers.get("FOLLOWUP_SCHEDULED_SEND");
    const simResult = await followupHandler({ tenantId: tenantAId, phone: testPhone, templateName: "stay_followup", isSimulation: true }, { tenant_id: tenantAId });
    assert.equal(simResult.skipped, true);
    assert.equal(simResult.reason, "OPTED_OUT");
  });

  test("5. Hospitality Enquiry, Notes, Versioned Quotations, Timeline & Dashboard Metrics", async () => {
    // 5a. Update enquiry status -> NEGOTIATING & add Staff Note
    const patchRes = await fetch(`${baseUrl}/api/v1/enquiries/${createdEnquiryId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAdminA}` },
      body: JSON.stringify({ status: "NEGOTIATING", adults: 4, children: 1 })
    });
    assert.equal(patchRes.status, 200);

    const noteRes = await fetch(`${baseUrl}/api/v1/enquiries/${createdEnquiryId}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAdminA}` },
      body: JSON.stringify({ note_text: "Guest prefers sea-facing cottages on Dec 20." })
    });
    assert.equal(noteRes.status, 201);

    // 5b. Create v1 Quote, revise to v2, send v2 via WhatsApp (simulation)
    const q1Res = await fetch(`${baseUrl}/api/v1/enquiries/${createdEnquiryId}/quotes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAdminA}` },
      body: JSON.stringify({
        items: [{ description: "Sea View Cottage", quantity: 2, nights: 2, unit_rate: 4500 }],
        notes: "Includes breakfast"
      })
    });
    assert.equal(q1Res.status, 201);
    const q1 = (await q1Res.json()).data;
    assert.equal(Number(q1.version_number), 1);

    const q2Res = await fetch(`${baseUrl}/api/v1/quotes/${q1.id}/revise`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAdminA}` },
      body: JSON.stringify({
        items: [{ description: "Sea View Cottage (Discounted)", quantity: 2, nights: 2, unit_rate: 4000 }],
        discount_amount: 500
      })
    });
    assert.equal(q2Res.status, 201);
    const q2 = (await q2Res.json()).data;
    createdQuoteId = q2.id;
    assert.equal(Number(q2.version_number), 2);
    assert.equal(Number(q2.parent_quote_id), q1.id);

    const sendQRes = await fetch(`${baseUrl}/api/v1/quotes/${createdQuoteId}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokAdminA}` },
      body: JSON.stringify({ isSimulation: true })
    });
    assert.equal(sendQRes.status, 200);

    // 5c. Unified Customer Activity Timeline contains FORM_SUBMITTED, ENQUIRY_CREATED, STAFF_NOTE, QUOTATION, CONSENT_EVENT, TASK
    const tlRes = await fetch(`${baseUrl}/api/v1/contacts/by-phone/${testPhone}/timeline?enquiryId=${createdEnquiryId}`, {
      headers: { Authorization: `Bearer ${tokAdminA}` }
    });
    assert.equal(tlRes.status, 200);
    const tlBody = await tlRes.json();
    const types = new Set((tlBody.timeline || []).map((e) => e.type));
    assert.ok(types.has("FORM_SUBMITTED"));
    assert.ok(types.has("ENQUIRY_CREATED"));
    assert.ok(types.has("STAFF_NOTE"));
    assert.ok(types.has("QUOTATION"));
    assert.ok(types.has("CONSENT_EVENT"));
    assert.ok(types.has("TASK"));

    // 5d. MVP Dashboard Summary includes submissions, UTMs, assignments, and FRT
    const dashRes = await fetch(`${baseUrl}/api/v1/dashboard/summary`, {
      headers: { Authorization: `Bearer ${tokAdminA}` }
    });
    assert.equal(dashRes.status, 200);
    const dashBody = await dashRes.json();
    assert.ok(dashBody.data.submissions.total >= 2);
    assert.ok(Array.isArray(dashBody.data.submissions.byUtmSource));
    assert.ok(Array.isArray(dashBody.data.assignments));
    assert.ok(dashBody.data.first_response_time.sampleSize >= 1);
  });
});
