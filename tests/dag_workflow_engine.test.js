const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");
const crypto = require("node:crypto");

const ROOT = path.resolve(__dirname, "..");

/**
 * Offline In-Memory MySQL Harness for n8n DAG Workflow Engine tests.
 * Zero production DB connections, zero live Meta Cloud API sends.
 */
function createDagTestHarness() {
  const tables = {
    tenants: [{ id: 1, name: "KonkanTrip Hospitality", slug: "konkantrip", timezone: "Asia/Kolkata", is_sandbox: 1 }],
    conversation_flows: [],
    conversation_flow_versions: [],
    flow_versions: [],
    workflow_triggers: [],
    workflow_executions: [],
    workflow_node_runs: [],
    conversation_flow_sessions: [],
    audit_logs: []
  };

  let seq = 100;

  const mockDb = {
    exec() {
      return { changes: 0 };
    },
    prepare(sql) {
      const norm = sql.replace(/\s+/g, " ").trim();
      return {
        all(...params) {
          if (norm.includes("FROM workflow_executions") && norm.includes("wait_type = 'DELAY'")) {
            const nowSec = Date.now();
            return tables.workflow_executions
              .filter((e) => {
                if (e.status !== "WAITING" || e.wait_type !== "DELAY" || !e.wait_until) return false;
                const ts = Date.parse(String(e.wait_until).replace(" ", "T") + "Z");
                return Number.isFinite(ts) && ts <= nowSec;
              })
              .map((e) => ({ id: e.id }));
          }
          if (norm.includes("FROM workflow_node_runs WHERE execution_id = ?")) {
            return tables.workflow_node_runs
              .filter((r) => Number(r.execution_id) === Number(params[0]))
              .sort((a, b) => a.id - b.id);
          }
          if (norm.includes("FROM workflow_executions we")) {
            return tables.workflow_executions
              .filter((e) => Number(e.tenant_id) === Number(params[0]))
              .map((e) => {
                const f = tables.conversation_flows.find((cf) => Number(cf.id) === Number(e.flow_id));
                const runs = tables.workflow_node_runs.filter((r) => Number(r.execution_id) === Number(e.id));
                return {
                  ...e,
                  flow_name: f?.name || `Flow #${e.flow_id}`,
                  total_duration_ms: runs.reduce((acc, r) => acc + (r.duration_ms || 0), 0),
                  node_count: runs.length
                };
              })
              .sort((a, b) => b.id - a.id);
          }
          if (norm.includes("FROM workflow_triggers t") && norm.includes("INTERNAL_EVENT")) {
            return tables.workflow_triggers
              .filter((t) => Number(t.tenant_id) === Number(params[0]) && t.trigger_type === "INTERNAL_EVENT" && t.active_status === 1 && t.delete_status === 0)
              .map((t) => {
                const f = tables.conversation_flows.find((cf) => Number(cf.id) === Number(t.flow_id));
                return { ...t, flow_status: f?.status || "PUBLISHED" };
              });
          }
          if (norm.includes("FROM conversation_flow_versions WHERE flow_id = ?")) {
            return tables.conversation_flow_versions
              .filter((v) => Number(v.flow_id) === Number(params[0]))
              .sort((a, b) => b.version_number - a.version_number);
          }
          return [];
        },
        get(...params) {
          if (norm.includes("SELECT id, name, slug, timezone FROM tenants")) {
            return tables.tenants.find((t) => Number(t.id) === Number(params[0])) || null;
          }
          if (norm.includes("SELECT id, slug FROM tenants WHERE id = ?")) {
            return tables.tenants.find((t) => Number(t.id) === Number(params[0])) || null;
          }
          if (norm.includes("SELECT id, slug FROM tenants WHERE slug = ?")) {
            return tables.tenants.find((t) => t.slug === params[0]) || null;
          }
          if (norm.includes("SELECT * FROM workflow_executions WHERE tenant_id = ? AND trigger_type = ? AND external_key = ?")) {
            return tables.workflow_executions.find(
              (e) => Number(e.tenant_id) === Number(params[0]) && e.trigger_type === params[1] && e.external_key === params[2]
            ) || null;
          }
          if (norm.includes("FROM workflow_executions we") && norm.includes("WHERE we.id = ?")) {
            const e = tables.workflow_executions.find((x) => Number(x.id) === Number(params[0]) && Number(x.tenant_id) === Number(params[1]));
            if (!e) return null;
            const f = tables.conversation_flows.find((cf) => Number(cf.id) === Number(e.flow_id));
            return { ...e, flow_name: f?.name || `Flow #${e.flow_id}` };
          }
          if (norm.includes("SELECT * FROM workflow_executions WHERE id = ?")) {
            return tables.workflow_executions.find((e) => Number(e.id) === Number(params[0])) || null;
          }
          if (norm.includes("SELECT * FROM workflow_executions WHERE wait_token = ?")) {
            return tables.workflow_executions.find((e) => e.wait_token === params[0] && e.status === "WAITING") || null;
          }
          if (norm.includes("SELECT COUNT(*) as total FROM workflow_executions")) {
            return { total: tables.workflow_executions.filter((e) => Number(e.tenant_id) === Number(params[0])).length };
          }
          if (norm.includes("FROM conversation_flow_versions v JOIN conversation_flows f")) {
            const ver = tables.conversation_flow_versions.find((v) => Number(v.id) === Number(params[0]));
            if (!ver) return null;
            const f = tables.conversation_flows.find((cf) => Number(cf.id) === Number(ver.flow_id) && Number(cf.tenant_id) === Number(params[1]));
            return f ? { ...ver, tenant_id: f.tenant_id } : null;
          }
          if (norm.includes("FROM flow_versions fv JOIN conversation_flows f")) {
            const fv = tables.flow_versions.find(
              (v) => Number(v.id) === Number(params[0]) || (Number(v.flow_id) === Number(params[1]) && Number(v.version_number) === Number(params[2]))
            );
            if (!fv) return null;
            const f = tables.conversation_flows.find((cf) => Number(cf.id) === Number(fv.flow_id) && Number(cf.tenant_id) === Number(params[3]));
            return f ? { ...fv, tenant_id: f.tenant_id } : null;
          }
          if (norm.includes("SELECT id, published_version_id, current_draft_version_id FROM conversation_flows")) {
            return tables.conversation_flows.find((f) => Number(f.id) === Number(params[0]) && Number(f.tenant_id) === Number(params[1])) || null;
          }
          if (norm.includes("SELECT * FROM conversation_flows WHERE id = ? AND tenant_id = ?")) {
            return tables.conversation_flows.find((f) => Number(f.id) === Number(params[0]) && Number(f.tenant_id) === Number(params[1])) || null;
          }
          if (norm.includes("FROM conversation_flows f") && norm.includes("WHERE f.id = ?")) {
            return tables.conversation_flows.find((f) => Number(f.id) === Number(params[0]) && Number(f.tenant_id) === Number(params[1])) || null;
          }
          if (norm.includes("FROM conversation_flow_versions WHERE id = ?")) {
            return tables.conversation_flow_versions.find((v) => Number(v.id) === Number(params[0])) || null;
          }
          if (norm.includes("FROM workflow_triggers t") && norm.includes("WHERE t.tenant_id = ? AND t.trigger_key = ?")) {
            const trg = tables.workflow_triggers.find(
              (t) => Number(t.tenant_id) === Number(params[0]) && t.trigger_key === params[1] && t.active_status === 1 && t.delete_status === 0
            );
            if (!trg) return null;
            const f = tables.conversation_flows.find((cf) => Number(cf.id) === Number(trg.flow_id));
            return { ...trg, flow_status: f?.status || "PUBLISHED" };
          }
          if (norm.includes("SELECT phone_number_id, trigger_keywords_json FROM conversation_flows")) {
            return tables.conversation_flows.find((f) => Number(f.id) === Number(params[0])) || null;
          }
          return null;
        },
        run(...params) {
          if (norm.startsWith("INSERT INTO workflow_executions")) {
            const id = ++seq;
            tables.workflow_executions.push({
              id,
              tenant_id: params[0],
              flow_id: params[1],
              flow_version_id: params[2],
              trigger_type: params[3],
              external_key: params[4],
              status: "RUNNING",
              current_node_id: params[5],
              wait_type: null,
              wait_until: null,
              wait_token: null,
              context_json: params[6],
              error_message: null,
              started_at: new Date().toISOString(),
              finished_at: null
            });
            return { changes: 1, lastInsertRowid: id };
          }
          if (norm.startsWith("UPDATE workflow_executions SET status = 'RUNNING', wait_type = NULL")) {
            const row = tables.workflow_executions.find((e) => Number(e.id) === Number(params[0]) && e.status === "WAITING");
            if (!row) return { changes: 0 };
            row.status = "RUNNING";
            row.wait_type = null;
            row.wait_until = null;
            row.wait_token = null;
            return { changes: 1 };
          }
          if (norm.startsWith("UPDATE workflow_executions SET ")) {
            const id = Number(params[params.length - 1]);
            const row = tables.workflow_executions.find((e) => Number(e.id) === id);
            if (!row) return { changes: 0 };
            const setPart = norm.slice("UPDATE workflow_executions SET ".length, norm.indexOf(" WHERE id = ?"));
            const assignments = setPart.split(",").map((s) => s.trim());
            let pi = 0;
            for (const a of assignments) {
              if (a === "finished_at = UTC_TIMESTAMP()") {
                row.finished_at = new Date().toISOString();
              } else {
                const col = a.split("=")[0].trim();
                row[col] = params[pi++];
              }
            }
            return { changes: 1 };
          }
          if (norm.startsWith("INSERT INTO workflow_node_runs")) {
            const id = ++seq;
            tables.workflow_node_runs.push({
              id,
              execution_id: params[0],
              node_id: params[1],
              node_type: params[2],
              status: params[3],
              input_json: params[4],
              output_json: params[5],
              output_port: params[6],
              duration_ms: params[7],
              attempt: params[8],
              error_message: params[9],
              executed_at: new Date().toISOString()
            });
            return { changes: 1, lastInsertRowid: id };
          }
          if (norm.startsWith("DELETE FROM workflow_triggers")) {
            tables.workflow_triggers = tables.workflow_triggers.filter(
              (t) => !(Number(t.tenant_id) === Number(params[0]) && String(t.flow_id) === String(params[1]))
            );
            return { changes: 1 };
          }
          if (norm.startsWith("UPDATE workflow_triggers SET active_status = 0")) {
            let changes = 0;
            for (const t of tables.workflow_triggers) {
              if (Number(t.tenant_id) === Number(params[0]) && String(t.flow_id) === String(params[1])) {
                t.active_status = 0;
                changes += 1;
              }
            }
            return { changes };
          }
          if (norm.startsWith("UPDATE conversation_flows SET status = ?, is_default = 0")) {
            const target = tables.conversation_flows.find((f) => Number(f.id) === Number(params[2]));
            if (!target) return { changes: 0 };
            target.status = params[0];
            target.is_default = 0;
            target.updated_by = params[1];
            return { changes: 1 };
          }
          if (norm.startsWith("UPDATE conversation_flows SET status = ?")) {
            const target = tables.conversation_flows.find((f) => Number(f.id) === Number(params[2]));
            if (!target) return { changes: 0 };
            target.status = params[0];
            target.updated_by = params[1];
            return { changes: 1 };
          }
          if (norm.startsWith("INSERT INTO workflow_triggers")) {
            const id = ++seq;
            tables.workflow_triggers.push({
              id,
              tenant_id: params[0],
              phone_number_id: params[1],
              flow_id: params[2],
              trigger_key: params[3],
              trigger_type: params[4],
              match_config_json: params[5],
              secret_token: params[6],
              cron_expression: params[7],
              timezone: params[8],
              next_run_at: params[9],
              priority: params[10],
              active_status: 1,
              delete_status: 0
            });
            return { changes: 1, lastInsertRowid: id };
          }
          return { changes: 0 };
        }
      };
    }
  };

  // Intercept database.js cleanly in Node require cache, mutating exports in-place across tests
  const dbModulePath = path.join(ROOT, "src", "config", "database.js");
  if (require.cache[dbModulePath] && require.cache[dbModulePath].exports) {
    require.cache[dbModulePath].exports.db = mockDb;
    require.cache[dbModulePath].exports.getDb = () => mockDb;
    require.cache[dbModulePath].exports.initializeDatabase = () => {};
    require.cache[dbModulePath].exports.getSetting = () => "false";
    require.cache[dbModulePath].exports.setSetting = () => {};
    require.cache[dbModulePath].exports.getAllSettings = () => ({});
  } else {
    require.cache[dbModulePath] = {
      id: dbModulePath,
      filename: dbModulePath,
      loaded: true,
      exports: {
        db: mockDb,
        getDb: () => mockDb,
        initializeDatabase: () => {},
        getSetting: () => "false",
        setSetting: () => {},
        getAllSettings: () => ({})
      }
    };
  }

  return { tables, mockDb };
}

test("Phase 1: expressionEngine evaluates Jexl templates cleanly and blocks prototype pollution", async () => {
  const {
    buildExecutionEnvelope,
    evaluateExpression,
    resolveTemplateOrValue
  } = require("../src/workflows/expressionEngine");

  const envelope = buildExecutionEnvelope({
    trigger: { body: { name: "  Shivam Khomane  ", nights: 2, vip: true } },
    nodeOutputs: { node_quote_1: { totalAmount: 6000, currency: "INR" } },
    nodeKeyAliases: { node_quote_1: "Quote" },
    vars: { promo: "DIRECT" },
    tenant: { id: 1, name: "KonkanTrip", slug: "konkantrip", timezone: "Asia/Kolkata", currency: "INR" }
  });

  const greeting = await resolveTemplateOrValue(
    "Hello {{ $trigger.body.name | trim | upper }} ({{ $vars.promo }}) total={{ $node.Quote.totalAmount * 1.12 | round(0) }} {{ $tenant.currency }}",
    envelope
  );
  assert.equal(greeting, "Hello SHIVAM KHOMANE (DIRECT) total=6720 INR");

  // Typed resolution on standalone expression token
  const numVal = await resolveTemplateOrValue("{{ $node.Quote.totalAmount + 500 }}", envelope, { preserveType: true });
  assert.equal(numVal, 6500);
  assert.equal(typeof numVal, "number");

  // Single-pass safety against nested template re-evaluation
  const sstEnv = buildExecutionEnvelope({ trigger: { name: "{{ $tenant.name }}" }, tenant: { name: "SecretTenant" } });
  const rendered = await resolveTemplateOrValue("Hi {{ $trigger.name }}", sstEnv);
  assert.equal(rendered, "Hi {{ $tenant.name }}");

  // Security: strictly reject __proto__, constructor, process, require
  await assert.rejects(() => evaluateExpression("__proto__.polluted", envelope), { code: "UNSAFE_EXPRESSION" });
  await assert.rejects(() => evaluateExpression("$trigger.constructor.constructor('return process')()", envelope), { code: "UNSAFE_EXPRESSION" });
  await assert.rejects(() => evaluateExpression("process.env", envelope), { code: "UNSAFE_EXPRESSION" });
});

test("Phase 1 & Flow #28 Compatibility: nodeRegistry wraps legacy WhatsApp nodes & simulates Flow #28 untouched", async () => {
  createDagTestHarness();
  const { listNodeDefinitions, getNodeDefinition } = require("../src/workflows/nodeRegistry");
  const dagEngine = require("../src/workflows/dagEngine");

  const defs = listNodeDefinitions();
  const registeredTypes = new Set(defs.map((d) => d.type));
  for (const required of [
    "TRIGGER_WHATSAPP", "MESSAGE", "CTA_URL", "OPEN_INAPP_EXPERIENCE",
    "META_FLOW", "CATALOG", "PRICING", "HANDOFF",
    "TRIGGER_WEBHOOK", "TRIGGER_EVENT", "TRIGGER_CRON",
    "IF", "SWITCH", "WAIT_DELAY", "SET_TRANSFORM", "SUB_FLOW",
    "HTTP_REQUEST", "UNIFIED_QUOTE", "SEND_EMAIL", "SEND_WHATSAPP"
  ]) {
    assert.ok(registeredTypes.has(required), `Missing node type ${required} in nodeRegistry`);
  }
  assert.ok(getNodeDefinition("IN-APP /X/"));

  // Legacy Flow #28 simulation graph (zero Meta API calls via isSimulation: true)
  const flow28Graph = {
    versionId: 2801,
    versionNumber: 1,
    nodes: [
      { id: "n1", type: "TRIGGER_WHATSAPP", config: { keywords: ["hi", "book"] } },
      { id: "n2", type: "CTA_URL", config: { bodyText: "Explore KonkanTrip Rooms", buttonLabel: "Book a Stay", url: "https://survya.flex-us.in/x/konkantrip-beach-resort-concierge" } },
      { id: "n3", type: "END", config: { farewellMessage: "Done!" } }
    ],
    transitions: [
      { source: "n1", target: "n2", sourceHandle: "main" },
      { source: "n2", target: "n3", sourceHandle: "main" }
    ]
  };

  const res = await dagEngine.startExecution({
    tenantId: 1,
    flowId: 28,
    triggerType: "TRIGGER_WHATSAPP",
    triggerPayload: { text: "hi", phone: "919876543210" },
    isSimulation: true,
    persist: false,
    flowOverride: flow28Graph
  });

  assert.equal(res.status, "COMPLETED");
  assert.equal(res.hops, 3);
  assert.equal(res.nodeOutputs.n2.replyInteractive.type, "CTA_URL");
  assert.match(res.nodeOutputs.n2.replyInteractive.url, /konkantrip-beach-resort-concierge/);
});

test("Phase 2 & 3: IF, SWITCH, SET_TRANSFORM, SUB_FLOW cycle guard & max-hop loop guard", async () => {
  const { tables } = createDagTestHarness();
  const dagEngine = require("../src/workflows/dagEngine");

  // Publish Flow 301 as a reusable sub-flow
  tables.conversation_flows.push({ id: 301, tenant_id: 1, name: "Discount Child Flow", status: "PUBLISHED", published_version_id: 3011 });
  tables.conversation_flow_versions.push({
    id: 3011,
    flow_id: 301,
    version_number: 1,
    status: "PUBLISHED",
    nodes_json: JSON.stringify([
      { id: "c1", type: "SET_TRANSFORM", config: { assignments: [{ key: "vipBadge", value: "GOLD_TIER" }], writeToVars: true } }
    ]),
    transitions_json: JSON.stringify([]),
    variables_json: "{}"
  });

  const branchGraph = {
    versionId: 5001,
    nodes: [
      { id: "t1", type: "TRIGGER_WEBHOOK", config: { hookKey: "order" } },
      {
        id: "if1",
        type: "IF",
        config: {
          combinator: "AND",
          rules: [
            { left: "{{ $trigger.body.amount }}", operator: "gt", right: "2000" },
            { left: "{{ $trigger.body.email }}", operator: "contains", right: "@" }
          ]
        }
      },
      {
        id: "sw1",
        type: "SWITCH",
        config: {
          valueExpression: "{{ $trigger.body.tier }}",
          branches: [
            { id: "branch_0", label: "VIP", operator: "eq", right: "VIP" },
            { id: "branch_1", label: "BULK", operator: "eq", right: "BULK" }
          ]
        }
      },
      { id: "sub1", type: "SUB_FLOW", config: { targetFlowId: 301 } },
      { id: "set_std", type: "SET_TRANSFORM", config: { assignments: [{ key: "route", value: "STANDARD" }] } }
    ],
    transitions: [
      { source: "t1", target: "if1", sourceHandle: "main" },
      { source: "if1", target: "sw1", sourceHandle: "true" },
      { source: "if1", target: "set_std", sourceHandle: "false" },
      { source: "sw1", target: "sub1", sourceHandle: "branch_0" },
      { source: "sw1", target: "set_std", sourceHandle: "default" }
    ]
  };

  const vipRun = await dagEngine.startExecution({
    tenantId: 1,
    flowId: 300,
    triggerType: "TRIGGER_WEBHOOK",
    triggerPayload: { body: { amount: 4500, email: "guest@example.com", tier: "VIP" } },
    persist: false,
    flowOverride: branchGraph
  });
  assert.equal(vipRun.status, "COMPLETED");
  assert.equal(vipRun.vars.vipBadge, "GOLD_TIER");

  // Loop guard test (cycle n1 -> n2 -> n1 terminates cleanly at maxHops = 50)
  const loopGraph = {
    versionId: 9001,
    nodes: [
      { id: "n1", type: "SET_TRANSFORM", config: { assignments: [{ key: "step", value: "1" }] } },
      { id: "n2", type: "SET_TRANSFORM", config: { assignments: [{ key: "step", value: "2" }] } }
    ],
    transitions: [
      { source: "n1", target: "n2", sourceHandle: "main" },
      { source: "n2", target: "n1", sourceHandle: "main" }
    ]
  };
  const loopRes = await dagEngine.startExecution({
    tenantId: 1,
    flowId: 302,
    triggerType: "TRIGGER_WEBHOOK",
    triggerPayload: {},
    persist: false,
    flowOverride: loopGraph
  });
  assert.equal(loopRes.status, "FAILED");
  assert.equal(loopRes.errorCode, "MAX_HOPS_EXCEEDED");
  assert.equal(loopRes.hops, 50);
});

test("Phase 2: Durable WAIT_DELAY, WAIT_FOR_WEBHOOK resume, idempotency & version pinning", async () => {
  const { tables } = createDagTestHarness();
  const dagEngine = require("../src/workflows/dagEngine");

  // Seed v1 (tag: "FROM_V1") & v2 (tag: "FROM_V2")
  tables.conversation_flows.push({ id: 400, tenant_id: 1, name: "Version Pinned Wait Flow", status: "PUBLISHED", published_version_id: 4001 });
  tables.conversation_flow_versions.push({
    id: 4001,
    flow_id: 400,
    version_number: 1,
    status: "PUBLISHED",
    nodes_json: JSON.stringify([
      { id: "t1", type: "TRIGGER_WEBHOOK", config: {} },
      { id: "w1", type: "WAIT_DELAY", config: { mode: "WAIT_FOR_WEBHOOK" } },
      { id: "s1", type: "SET_TRANSFORM", config: { assignments: [{ key: "verTag", value: "FROM_V1" }, { key: "cb", value: "{{ $trigger.callback.body.approved }}" }] } }
    ]),
    transitions_json: JSON.stringify([
      { source: "t1", target: "w1", sourceHandle: "main" },
      { source: "w1", target: "s1", sourceHandle: "main" }
    ]),
    variables_json: "{}"
  });

  // Start execution on v1 with idempotency externalKey
  const exec1 = await dagEngine.startExecution({
    tenantId: 1,
    flowId: 400,
    triggerType: "TRIGGER_WEBHOOK",
    externalKey: "wamid.unique_1",
    triggerPayload: { body: { guest: "Asha" } }
  });
  assert.equal(exec1.status, "WAITING");
  assert.ok(exec1.waitToken);

  // Verify idempotent replay ignores duplicate externalKey
  const dup = await dagEngine.startExecution({
    tenantId: 1,
    flowId: 400,
    triggerType: "TRIGGER_WEBHOOK",
    externalKey: "wamid.unique_1"
  });
  assert.equal(dup.deduplicated, true);
  assert.equal(dup.executionId, exec1.executionId);

  // Now publish v2 BEFORE resuming exec1!
  tables.conversation_flow_versions.push({
    id: 4002,
    flow_id: 400,
    version_number: 2,
    status: "PUBLISHED",
    nodes_json: JSON.stringify([
      { id: "t1", type: "TRIGGER_WEBHOOK", config: {} },
      { id: "w1", type: "WAIT_DELAY", config: { mode: "WAIT_FOR_WEBHOOK" } },
      { id: "s1", type: "SET_TRANSFORM", config: { assignments: [{ key: "verTag", value: "FROM_V2" }] } }
    ]),
    transitions_json: JSON.stringify([
      { source: "t1", target: "w1", sourceHandle: "main" },
      { source: "w1", target: "s1", sourceHandle: "main" }
    ]),
    variables_json: "{}"
  });
  tables.conversation_flows[0].published_version_id = 4002;

  // Resume v1 by waitToken -> MUST complete on v1 ("FROM_V1"), NOT v2!
  const resumed = await dagEngine.resumeByWaitToken(exec1.waitToken, { body: { approved: true } });
  assert.equal(resumed.status, "COMPLETED");
  assert.equal(resumed.result.vars.verTag, "FROM_V1");
  assert.equal(resumed.result.vars.cb, true);

  // A new execution MUST pick up v2 ("FROM_V2")
  const v2Wait = await dagEngine.startExecution({
    tenantId: 1,
    flowId: 400,
    triggerType: "TRIGGER_WEBHOOK",
    externalKey: "wamid.unique_2",
    triggerPayload: {}
  });
  const v2Resumed = await dagEngine.resumeByWaitToken(v2Wait.waitToken, {});
  assert.equal(v2Resumed.result.vars.verTag, "FROM_V2");

  // Also test DELAY due poller
  tables.conversation_flows.push({ id: 401, tenant_id: 1, name: "Delay Poll Flow", status: "PUBLISHED", published_version_id: 4011 });
  tables.conversation_flow_versions.push({
    id: 4011,
    flow_id: 401,
    version_number: 1,
    status: "PUBLISHED",
    nodes_json: JSON.stringify([
      { id: "d1", type: "WAIT_DELAY", config: { mode: "DURATION", delayValue: 0, delayUnit: "SECONDS" } },
      { id: "s2", type: "SET_TRANSFORM", config: { assignments: [{ key: "delayDone", value: "YES" }] } }
    ]),
    transitions_json: JSON.stringify([{ source: "d1", target: "s2", sourceHandle: "main" }]),
    variables_json: "{}"
  });
  const delayed = await dagEngine.startExecution({ tenantId: 1, flowId: 401, triggerType: "TRIGGER_CRON" });
  assert.equal(delayed.status, "WAITING");
  const dueResults = await dagEngine.processDueWaitExecutions({ limit: 10 });
  assert.equal(dueResults.length, 1);
  assert.equal(dueResults[0].status, "COMPLETED");
});

test("Phase 3 & 4: HTTP_REQUEST SSRF guard, Retry/Error port routing, Single-Node Test & Replay", async () => {
  const { tables } = createDagTestHarness();
  const dagEngine = require("../src/workflows/dagEngine");

  // 1. SSRF Protection must block private/loopback/metadata IPs BEFORE any request
  for (const blockedUrl of [
    "http://127.0.0.1/secret",
    "http://10.0.0.5/internal",
    "http://169.254.169.254/latest/meta-data",
    "http://172.16.0.1/metrics",
    "http://192.168.1.10/admin",
    "http://[::1]/local"
  ]) {
    const ssrfRes = await dagEngine.executeSingleNode({
      node: { id: "http_ssrf", type: "HTTP_REQUEST", config: { method: "GET", url: blockedUrl } }
    });
    assert.equal(ssrfRes.success, false, `Expected SSRF block for ${blockedUrl}`);
    assert.equal(ssrfRes.outputPort, "error");
  }

  // 2. Retry + Error port fallback routing + Replay
  tables.conversation_flows.push({ id: 500, tenant_id: 1, name: "Webhook Retry Error Flow", status: "PUBLISHED", published_version_id: 5001 });
  tables.conversation_flow_versions.push({
    id: 5001,
    flow_id: 500,
    version_number: 1,
    status: "PUBLISHED",
    nodes_json: JSON.stringify([
      { id: "trg", type: "TRIGGER_WEBHOOK", config: {} },
      {
        id: "api",
        type: "HTTP_REQUEST",
        config: {
          method: "POST",
          url: "https://api.partner.example.com/notify",
          bodyJson: { ref: "{{ $trigger.body.bookingId }}" },
          retryCount: 2,
          backoffMs: 1
        }
      },
      { id: "fallback", type: "SET_TRANSFORM", config: { assignments: [{ key: "handledFallback", value: "YES" }] } },
      { id: "wa", type: "SEND_WHATSAPP", config: { to: "{{ $trigger.body.phone }}", text: "Partner status: {{ $node.api.status }}" } }
    ]),
    transitions_json: JSON.stringify([
      { source: "trg", target: "api", sourceHandle: "main" },
      { source: "api", target: "wa", sourceHandle: "main" },
      { source: "api", target: "fallback", sourceHandle: "error" }
    ]),
    variables_json: "{}"
  });

  let callAttempts = 0;
  const failingFetch = async () => {
    callAttempts += 1;
    return { ok: false, status: 503, headers: new Map(), text: async () => "Unavailable" };
  };

  const errBranchRun = await dagEngine.startExecution({
    tenantId: 1,
    flowId: 500,
    triggerType: "TRIGGER_WEBHOOK",
    triggerPayload: { body: { bookingId: "BK-77", phone: "919876543210" } },
    isSimulation: true,
    runtimeDeps: {
      fetch: failingFetch,
      dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }],
      sleep: async () => {}
    }
  });
  assert.equal(callAttempts, 3, "Should perform 1 initial + 2 retries before error port routing");
  assert.equal(errBranchRun.status, "COMPLETED");
  assert.equal(errBranchRun.vars.handledFallback, "YES");

  // 3. Single-Node Test ("Test This Node") with Pinned Upstream Data & simulated WhatsApp
  const singleRes = await dagEngine.executeSingleNode({
    node: {
      id: "wa",
      type: "SEND_WHATSAPP",
      config: { to: "919876543210", text: "Order {{ $node.Webhook.body.orderNo }} total ₹{{ $node.Quote.totalAmount }}" }
    },
    pinnedOutputs: {
      Webhook: { body: { orderNo: "ORD-991" } },
      Quote: { totalAmount: 3360 }
    }
  });
  assert.equal(singleRes.success, true);
  assert.equal(singleRes.data.simulated, true);
  assert.equal(singleRes.data.text, "Order ORD-991 total ₹3360");

  // 4. Replay from failed node after fixing partner endpoint
  const replayRes = await dagEngine.replayExecutionFromNode(1, errBranchRun.executionId, "api", {
    isSimulation: true,
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: new Map([["content-type", "application/json"]]),
      text: async () => JSON.stringify({ synced: true })
    }),
    dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }]
  });
  assert.equal(replayRes.status, "COMPLETED");
  assert.equal(replayRes.nodeOutputs.api.status, 200);
  assert.equal(replayRes.nodeOutputs.wa.simulated, true);
});

test("Phase 3: Tenant Webhook HMAC-SHA256 verification, Internal Event emission & Cron schedule calculation", async () => {
  const { tables } = createDagTestHarness();
  const triggerService = require("../src/services/workflow/workflowTriggerService");
  const { computeNextRunAt } = require("../src/workflows/cronParser");

  const secret = "super_hmac_secret_123";
  tables.conversation_flows.push({ id: 600, tenant_id: 1, name: "HMAC Webhook Flow", status: "PUBLISHED", published_version_id: 6001 });
  tables.conversation_flow_versions.push({
    id: 6001,
    flow_id: 600,
    version_number: 1,
    status: "PUBLISHED",
    nodes_json: JSON.stringify([
      { id: "wh", type: "TRIGGER_WEBHOOK", config: { hookKey: "pms-sync", authMode: "HMAC_SHA256", webhookSecret: secret } },
      { id: "set", type: "SET_TRANSFORM", config: { assignments: [{ key: "pmsRef", value: "{{ $trigger.body.reservationId }}" }] } }
    ]),
    transitions_json: JSON.stringify([{ source: "wh", target: "set", sourceHandle: "main" }]),
    variables_json: "{}"
  });

  triggerService.syncFlowTriggers(1, 600, JSON.parse(tables.conversation_flow_versions[0].nodes_json));

  const body = { reservationId: "RES-2026-88", guests: 4 }; // Intentionally NO phone number!
  const rawBody = Buffer.from(JSON.stringify(body), "utf8");
  const validSig = "sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex");

  // Reject bad signature
  const badRes = await triggerService.executeTenantWebhookHook({
    tenantSlug: "konkantrip",
    hookKey: "pms-sync",
    body,
    rawBody,
    headers: { "x-hub-signature-256": "sha256=" + "0".repeat(64) }
  });
  assert.equal(badRes.statusCode, 401);

  // Accept valid HMAC signature and arbitrary non-phone JSON payload
  const okRes = await triggerService.executeTenantWebhookHook({
    tenantSlug: "konkantrip",
    hookKey: "pms-sync",
    body,
    rawBody,
    headers: { "x-hub-signature-256": validSig, "x-idempotency-key": "evt-88" }
  });
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.vars.pmsRef, "RES-2026-88");

  // Test Internal Event trigger (booking.confirmed)
  tables.conversation_flows.push({ id: 601, tenant_id: 1, name: "Booking Confirmed Flow", status: "PUBLISHED", published_version_id: 6011 });
  const flow601Nodes = [
    { id: "ev", type: "TRIGGER_EVENT", config: { eventName: "booking.confirmed" } },
    { id: "set2", type: "SET_TRANSFORM", config: { assignments: [{ key: "confirmedCode", value: "{{ $trigger.payload.referenceCode }}" }] } }
  ];
  tables.conversation_flow_versions.push({
    id: 6011,
    flow_id: 601,
    version_number: 1,
    status: "PUBLISHED",
    nodes_json: JSON.stringify(flow601Nodes),
    transitions_json: JSON.stringify([{ source: "ev", target: "set2", sourceHandle: "main" }]),
    variables_json: "{}"
  });
  triggerService.syncFlowTriggers(1, 601, flow601Nodes);

  const evtRuns = await triggerService.emitWorkflowEvent(1, "booking.confirmed", { referenceCode: "KT-9901" });
  assert.equal(evtRuns.length, 1);
  assert.equal(evtRuns[0].status, "COMPLETED");

  // Cron next-run verification
  const nextRun = computeNextRunAt("0 9 * * *", { fromDate: new Date("2026-12-04T00:00:00Z"), timeZone: "Asia/Kolkata" });
  assert.ok(nextRun instanceof Date && !Number.isNaN(nextRun.getTime()));
  assert.equal(nextRun.toISOString(), "2026-12-04T03:30:00.000Z"); // 09:00 IST = 03:30 UTC

  // Unpublish Flow 601 -> reverts to DRAFT, clears is_default, deactivates workflow_triggers, stops future triggers
  const conversationFlowService = require("../src/services/conversationFlowService");
  tables.conversation_flows[tables.conversation_flows.length - 1].is_default = 1;
  const unpubRes = conversationFlowService.unpublishFlow(601, { id: "admin_1", name: "Workspace Admin" }, 1);
  assert.equal(unpubRes.flow.status, "DRAFT");
  assert.equal(unpubRes.flow.is_default, 0);
  const flow601Triggers = tables.workflow_triggers.filter((t) => String(t.flow_id) === "601");
  assert.equal(flow601Triggers.every((t) => Number(t.active_status) === 0), true);
  const postUnpubRuns = await triggerService.emitWorkflowEvent(1, "booking.confirmed", { referenceCode: "KT-9902" });
  assert.equal(postUnpubRuns.length, 0);
});
