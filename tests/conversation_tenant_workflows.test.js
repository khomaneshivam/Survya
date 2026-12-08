/**
 * Regression tests for the tenant/channel-scoped workflow foundation.
 * Pure tests: no Meta credentials or production database required.
 */
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { __setMockDatabase, __resetDatabase } from "../src/shared/index.js";
import {
  resolveWhatsAppContext,
  nodeExecutors,
  conversationFlowService,
  conversationFlowEngine
} from "../src/modules/workflows/index.js";

const currentFilename = fileURLToPath(import.meta.url);
const currentDirname = path.dirname(currentFilename);

afterEach(() => {
  __resetDatabase();
});

function fakeDb(accounts, flow = null, property = null) {
  return {
    prepare(sql) {
      return {
        all(id) { return accounts.filter((r) => r.phone_number_id === id).slice(0, 2); },
        get() { return /conversation_flows/.test(sql) ? flow : property; }
      };
    }
  };
}

test("inbound unknown and ambiguous channel IDs fail closed", () => {
  assert.equal(resolveWhatsAppContext(null), null);
  assert.equal(resolveWhatsAppContext("missing", { database: fakeDb([]) }), null);
  assert.equal(resolveWhatsAppContext("phone", {
    database: fakeDb([
      { phone_number_id: "phone", tenant_id: 3 },
      { phone_number_id: "phone", tenant_id: 4 }
    ])
  }), null);
  assert.equal(resolveWhatsAppContext("phone", {
    database: fakeDb([{ phone_number_id: "phone", tenant_id: 0 }])
  }), null);
});

test("simulation fallback is explicit", () => {
  assert.deepEqual(resolveWhatsAppContext(null, { simulation: true }), {
    tenantId: 1, propertyId: 1, channelAccountId: null
  });
});

test("business line selects the correct tenant and bound property", () => {
  assert.deepEqual(resolveWhatsAppContext("line-42", {
    database: fakeDb([{ phone_number_id: "line-42", tenant_id: 42 }], { property_id: 18 })
  }), { tenantId: 42, propertyId: 18, channelAccountId: "line-42" });
  assert.equal(resolveWhatsAppContext("line-42", {
    database: fakeDb([{ phone_number_id: "line-42", tenant_id: 42 }], null, { id: 99 })
  }).propertyId, 99);
});

test("node registry rejects invalid nodes and accepts trusted extensions", () => {
  assert.equal(typeof nodeExecutors.getNodeExecutor("SEND_MESSAGE").execute, "function");
  assert.equal(typeof nodeExecutors.getNodeExecutor("AGENT_HANDOFF").execute, "function");
  assert.throws(() => nodeExecutors.getNodeExecutor("UNRECOGNIZED_NODE"), { code: "UNSUPPORTED_WORKFLOW_NODE" });
  assert.throws(() => nodeExecutors.getNodeExecutor(null), { code: "UNSUPPORTED_WORKFLOW_NODE" });
  assert.throws(() => nodeExecutors.registerNodeExecutor("SEND_MESSAGE", { execute() {} }), /Already registered/);
  nodeExecutors.registerNodeExecutor("CUSTOM_ACTION", { execute: () => 42 });
  assert.equal(nodeExecutors.getNodeExecutor("CUSTOM_ACTION").execute(), 42);
});

test("publish validation rejects unsupported node types", () => {
  __setMockDatabase({ db: {} });
  const nodes = [
    { id: "start", type: "START", config: {} },
    { id: "finish", type: "END", config: {} }
  ];
  const transitions = [{ source: "start", target: "finish" }];
  assert.equal(conversationFlowService.validateFlowGraph(nodes, transitions).isValid, true);
  const broken = [
    ...nodes,
    { id: "bad", type: "UNRECOGNIZED_NODE", config: {} }
  ];
  const result = conversationFlowService.validateFlowGraph(broken, [
    ...transitions,
    { source: "start", target: "bad" }
  ]);
  assert.equal(result.isValid, false);
  assert.match(result.errors.join(" "), /unsupported type/i);
});

test("active session lookup uses channel-account-scoped key", () => {
  const calls = [];
  const db = {
    prepare(sql) {
      return {
        get(...args) {
          calls.push({ sql, args });
          return { last_interaction_at: null, expires_at: null, created_at: null, session_status: "ACTIVE" };
        }
      };
    }
  };
  __setMockDatabase({ db, getSetting: () => "30" });
  conversationFlowEngine.getActiveSession(42, "+91 90000 12345", "line-a");
  conversationFlowEngine.getActiveSession(42, "+91 90000 12345", "line-b");
  assert.deepEqual(calls[0].args, [42, "WHATSAPP:919000012345:42:line-a"]);
  assert.deepEqual(calls[1].args, [42, "WHATSAPP:919000012345:42:line-b"]);
  assert.match(calls[0].sql, /s\.tenant_id = \? AND s\.session_key = \?/);
});

test("legacy hospital fallback is explicitly excluded for non-legacy tenants", () => {
  const source = fs.readFileSync(path.join(currentDirname, "../src/modules/whatsapp/services/webhookService.js"), "utf8");
  assert.match(source, /matchInboundTrigger\(tenantId,/);
  assert.match(source, /tenantId !== 1\) return null/);
  assert.match(source, /resolveWhatsAppContext\(incomingPhoneId,/);
});
