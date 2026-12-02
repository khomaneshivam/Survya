const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { db, initializeDatabase, setSetting } = require("../src/config/database");
const webhookService = require("../src/services/webhookService");
const workflowTriggerService = require("../src/services/workflow/workflowTriggerService");
const { closeTestResources } = require("./helpers/testFixtures");

describe("WhatsApp Flow Trigger Execution & WAMID Deduplication (Decoupled from Once-Per-Contact)", () => {
  const suffix = Date.now();
  let tenantId;
  let flowId;
  const lineId = `line_flow_${suffix}`;
  const phoneNumberId = `777888${suffix}`;
  const wabaId = `WABA_FLOW_${suffix}`;

  before(() => {
    initializeDatabase();

    const tRes = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json)
      VALUES ('Flow 28 Concierge Resort', ?, 'ACTIVE', 'ENTERPRISE', 'HOSPITALITY', '["HOSPITALITY"]')
    `).run(`flow28_test_${suffix}`);
    tenantId = Number(tRes.lastInsertRowid);

    db.prepare(`
      INSERT INTO waba_phone_numbers (
        id, tenant_id, display_name, phone_number, phone_number_id, waba_id,
        quality_rating, status, is_active, active_status, is_default, registered_by, access_token
      ) VALUES (?, ?, 'Flow 28 Line', '+91 96666 00028', ?, ?, 'GREEN', 'ACTIVE', 1, 1, 1, 'system', 'EAA_MOCK_FLOW28_VALID_TOKEN_00000000000000000000000028')
    `).run(lineId, tenantId, phoneNumberId, wabaId);

    // Create a published flow mimicking Flow #28 with TRIGGER_WHATSAPP (node_trigger -> Welcome & Options)
    const nodes = [
      {
        id: "node_trigger",
        type: "TRIGGER_WHATSAPP",
        data: {
          triggerType: "KEYWORD",
          keywords: ["hi", "hello", "menu"],
          matchType: "CONTAINS"
        }
      },
      {
        id: "node_welcome_options",
        type: "INTERACTIVE_OPTIONS",
        data: {
          text: "Welcome to KonkanTrip Resort! How can we help today?",
          options: [
            { id: "opt_rooms", title: "Book Room" },
            { id: "opt_rates", title: "View Tariff" }
          ]
        }
      }
    ];
    const transitions = [
      { source: "node_trigger", target: "node_welcome_options", sourceHandle: "default" }
    ];

    const fRes = db.prepare(`
      INSERT INTO conversation_flows (
        uuid, tenant_id, phone_number_id, name, category, flow_role, trigger_type,
        status, is_default, priority, created_at, updated_at
      ) VALUES (?, ?, ?, 'Flow 28 Test Welcome', 'HOSPITALITY_ENQUIRY', 'MAIN', 'KEYWORD_MATCH', 'PUBLISHED', 1, 100, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `).run(crypto.randomUUID(), tenantId, phoneNumberId);
    flowId = Number(fRes.lastInsertRowid);

    const vRes = db.prepare(`
      INSERT INTO conversation_flow_versions (
        flow_id, version_number, status, nodes_json, transitions_json, variables_json, published_at, created_at
      ) VALUES (?, 1, 'PUBLISHED', ?, ?, '{}', UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `).run(flowId, JSON.stringify(nodes), JSON.stringify(transitions));
    const versionId = Number(vRes.lastInsertRowid);

    db.prepare(`
      UPDATE conversation_flows
      SET published_version_id = ?, current_draft_version_id = ?
      WHERE id = ?
    `).run(versionId, versionId, flowId);

    workflowTriggerService.syncFlowTriggers(tenantId, flowId, nodes, phoneNumberId);
  });

  after(async () => {
    try {
      db.prepare("DELETE FROM workflow_triggers WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM conversation_flow_events WHERE flow_id = ?").run(flowId);
      db.prepare("DELETE FROM conversation_flow_sessions WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM conversation_flow_versions WHERE flow_id = ?").run(flowId);
      db.prepare("DELETE FROM conversation_flows WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM customer_replies WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM waba_phone_numbers WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM tenants WHERE id = ?").run(tenantId);
    } catch (_) {}
    await closeTestResources();
  });

  test("1. Sending 'Hi' runs TRIGGER_WHATSAPP flow for both new & returning contacts even under ONCE_PER_CONTACT, while duplicate wamid retries are ignored", async () => {
    const guestPhone = `9198444${String(suffix).slice(-5)}`;
    const originalFetch = globalThis.fetch;
    const outboundRequests = [];
    let wamidSeq = 1;

    globalThis.fetch = async (url, opts) => {
      outboundRequests.push({ url: String(url), body: JSON.parse(opts.body) });
      return {
        ok: true,
        status: 200,
        async json() {
          return { messages: [{ id: `wamid.out.${suffix}.${wamidSeq++}` }] };
        }
      };
    };

    try {
      // Enable ONCE_PER_CONTACT globally & seed a prior AUTO_REPLIED message for this contact (returning user!)
      setSetting("AUTO_REPLY_MODE", "ONCE_PER_CONTACT");
      db.prepare(`
        INSERT INTO customer_replies (
          tenant_id, wa_message_id, from_phone, customer_name, message_type, message_body,
          reply_text, reply_sent_at, reply_status, source, is_read, received_at, channel_account_id
        ) VALUES (?, ?, ?, 'Returning Guest', 'text', 'Old hello', 'Old reply', UTC_TIMESTAMP(), 'AUTO_REPLIED', 'WHATSAPP', 1, UTC_TIMESTAMP(), ?)
      `).run(tenantId, `wamid_old_${suffix}`, guestPhone, phoneNumberId);

      // Deliver fresh inbound "Hi" (distinct wamid)
      const wamidHi1 = `wamid_hi1_${suffix}`;
      const rawMsg1 = { from: guestPhone, id: wamidHi1, type: "text", text: { body: "Hi" } };
      const rawValue1 = {
        metadata: { phone_number_id: phoneNumberId, display_phone_number: "+919666600028" }
      };

      const saved1 = webhookService.saveCustomerReply(rawMsg1, [{ wa_id: guestPhone, profile: { name: "Returning Guest" } }], rawValue1);
      assert.equal(saved1.saved, true);

      const flowRes1 = await webhookService.processConversationalFlow(saved1.reply, rawMsg1, rawValue1);
      assert.ok(flowRes1 && flowRes1.success, "TRIGGER_WHATSAPP flow MUST execute even when contact already has prior AUTO_REPLIED history");
      assert.ok(flowRes1.replyText.includes("Welcome to KonkanTrip Resort"));
      assert.equal(outboundRequests.length, 1, "Exactly 1 interactive message must be sent via Meta API");
      assert.equal(outboundRequests[0].body.type, "interactive");

      // Active flow session & #inbox outbound log created
      const session = db.prepare("SELECT * FROM conversation_flow_sessions WHERE tenant_id = ? AND flow_id = ?").get(tenantId, flowId);
      assert.ok(session && session.session_status === "ACTIVE", "Active session must be created/incremented");

      const inboxOutbound = db.prepare(`
        SELECT * FROM customer_replies
        WHERE tenant_id = ? AND from_phone = ? AND message_type = 'outbound'
        ORDER BY id DESC LIMIT 1
      `).get(tenantId, guestPhone);
      assert.ok(inboxOutbound, "Outbound flow reply must be logged in #inbox (customer_replies)");

      // Meta duplicate retry of EXACT SAME wamidHi1 must be suppressed strictly by wamid
      const dupSave = webhookService.saveCustomerReply(rawMsg1, [{ wa_id: guestPhone, profile: { name: "Returning Guest" } }], rawValue1);
      assert.equal(dupSave.saved, false);
      assert.equal(dupSave.duplicate, true);

      const dupFlowRes = await webhookService.processConversationalFlow(saved1.reply, rawMsg1, rawValue1);
      assert.equal(dupFlowRes, null, "Duplicate wamid retry must be ignored");
      assert.equal(outboundRequests.length, 1, "No second outbound send for duplicate wamid");

      // Another real inbound "Hi" with a NEW wamidHi2 executes cleanly (not blocked by ONCE_PER_CONTACT)
      const wamidHi2 = `wamid_hi2_${suffix}`;
      const rawMsg2 = { from: guestPhone, id: wamidHi2, type: "text", text: { body: "Hi" } };
      const saved2 = webhookService.saveCustomerReply(rawMsg2, [{ wa_id: guestPhone, profile: { name: "Returning Guest" } }], rawValue1);
      const flowRes2 = await webhookService.processConversationalFlow(saved2.reply, rawMsg2, rawValue1);
      assert.ok(flowRes2 && flowRes2.success, "New wamid message MUST execute flow cleanly");
      assert.equal(outboundRequests.length, 2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("2. Static Inbound Auto-Reply fallback checks prior outbound auto-replies without self-counting current inbound message", async () => {
    const staticPhone = `9198555${String(suffix).slice(-5)}`;
    const origMode = "HOSPITALITY_FLOW";
    setSetting("AUTO_REPLY_MODE", "ONCE_PER_CONTACT");
    setSetting("AUTO_REPLY_ENGINE_MODE", "SIMPLE_GREETING");
    db.prepare(`
      INSERT INTO tenant_settings (tenant_id, setting_key, setting_value)
      VALUES (?, 'AUTO_REPLY_ENGINE_MODE', 'SIMPLE_GREETING'), (?, 'AUTO_REPLY_MODE', 'ONCE_PER_CONTACT')
      ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)
    `).run(tenantId, tenantId);

    const originalFetch = globalThis.fetch;
    let sendCount = 0;
    globalThis.fetch = async () => {
      sendCount += 1;
      return {
        ok: true,
        status: 200,
        async json() {
          return { messages: [{ id: `wamid.static.${suffix}.${sendCount}` }] };
        }
      };
    };

    try {
      const msg1 = { from: staticPhone, id: `wamid_static_1_${suffix}`, type: "text", text: { body: "Hello there" } };
      const rawVal = { metadata: { phone_number_id: phoneNumberId } };
      const s1 = webhookService.saveCustomerReply(msg1, [{ wa_id: staticPhone, profile: { name: "Neha" } }], rawVal);
      const r1 = await webhookService.processConversationalFlow(s1.reply, msg1, rawVal);

      assert.ok(r1 && r1.success, "First static greeting must not self-count its own newly inserted inbound row");
      assert.equal(sendCount, 1);

      const msg2 = { from: staticPhone, id: `wamid_static_2_${suffix}`, type: "text", text: { body: "Anyone there?" } };
      const s2 = webhookService.saveCustomerReply(msg2, [{ wa_id: staticPhone, profile: { name: "Neha" } }], rawVal);
      const r2 = await webhookService.processConversationalFlow(s2.reply, msg2, rawVal);

      assert.equal(r2, null, "Second static greeting must be skipped under ONCE_PER_CONTACT after outbound auto-reply exists");
      assert.equal(sendCount, 1);
    } finally {
      setSetting("AUTO_REPLY_ENGINE_MODE", origMode);
      db.prepare("DELETE FROM tenant_settings WHERE tenant_id = ?").run(tenantId);
      globalThis.fetch = originalFetch;
    }
  });
});
