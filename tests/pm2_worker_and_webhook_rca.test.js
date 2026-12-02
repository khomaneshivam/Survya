const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { db, initializeDatabase } = require("../src/config/database");
const webhookService = require("../src/services/webhookService");
const { JobWorkerEngine } = require("../src/services/queue/jobWorkerEngine");
const { closeTestResources } = require("./helpers/testFixtures");

describe("PM2 Worker Deadlock, Handler & getConversationMessages RCA Regressions", () => {
  const suffix = Date.now();
  let tenantId;

  before(() => {
    initializeDatabase();
    const res = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json)
      VALUES ('RCA Regression Resort', ?, 'ACTIVE', 'ENTERPRISE', 'HOSPITALITY', '["HOSPITALITY"]')
    `).run(`rca_reg_${suffix}`);
    tenantId = Number(res.lastInsertRowid);
  });

  after(async () => {
    try {
      db.prepare("DELETE FROM customer_replies WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM tenants WHERE id = ?").run(tenantId);
    } catch (_) {}
    await closeTestResources();
  });

  test("1. WebhookService.getConversationMessages handles E.164 and inapp_<id> phones without ReferenceError", () => {
    const waPhone = `+9198222${String(suffix).slice(-5)}`;
    const inappPhone = `inapp_${String(suffix).slice(-5)}`;

    db.prepare(`
      INSERT INTO customer_replies (
        tenant_id, wa_message_id, from_phone, customer_name, message_type, message_body, source, is_read, received_at
      ) VALUES (?, ?, ?, 'WA Guest', 'text', 'Hello from WhatsApp', 'WHATSAPP', 0, UTC_TIMESTAMP())
    `).run(tenantId, `wa_msg_${suffix}`, waPhone);

    db.prepare(`
      INSERT INTO customer_replies (
        tenant_id, wa_message_id, from_phone, customer_name, message_type, message_body, source, is_read, received_at
      ) VALUES (?, ?, ?, 'Studio Guest', 'text', 'Hello from InApp', 'IN_APP', 0, UTC_TIMESTAMP())
    `).run(tenantId, `inapp_msg_${suffix}`, inappPhone);

    const waHist = webhookService.getConversationMessages({ phone: waPhone, tenantId });
    assert.equal(waHist.total, 1);
    assert.equal(waHist.messages.length, 1);
    assert.equal(waHist.messages[0].message_body, "Hello from WhatsApp");

    const inappHist = webhookService.getConversationMessages({ phone: inappPhone, tenantId });
    assert.equal(inappHist.total, 1);
    assert.equal(inappHist.messages.length, 1);
    assert.equal(inappHist.messages[0].message_body, "Hello from InApp");
  });

  test("2. JobWorkerEngine registers all scheduled maintenance & dispatch handlers", () => {
    const engine = new JobWorkerEngine({ workerId: `test-rca-${suffix}` });
    for (const jobType of [
      "META_WEBHOOK_INGEST",
      "OUTBOUND_MESSAGE_DISPATCH",
      "SESSION_CLEANUP",
      "CALLBACK_SLA_CHECK",
      "NEGOTIATION_EXPIRE",
      "BROADCAST_DISPATCH",
      "RELEASE_EXPIRED_HOLDS",
      "ROLLUP_FLOW_DROPOFFS",
      "PRUNE_OLD_EVENTS",
      "PRUNE_MAINTENANCE_RECORDS"
    ]) {
      assert.ok(engine.handlers.has(jobType), `Missing handler for ${jobType}`);
    }
  });

  test("3. JobWorkerEngine._withDeadlockRetry retries ER_LOCK_DEADLOCK cleanly", async () => {
    const engine = new JobWorkerEngine({ workerId: `test-retry-${suffix}` });
    let calls = 0;
    const result = await engine._withDeadlockRetry(async () => {
      calls += 1;
      if (calls < 3) {
        const err = new Error("Deadlock found when trying to get lock; try restarting transaction");
        err.errno = 1213;
        err.code = "ER_LOCK_DEADLOCK";
        throw err;
      }
      return "recovered";
    }, 4);

    assert.equal(calls, 3);
    assert.equal(result, "recovered");
  });

  test("4. JobWorkerEngine._recoverStaleLocks selects stale IDs with SKIP LOCKED and throttles sweeps", async () => {
    const engine = new JobWorkerEngine({ workerId: `test-stale-${suffix}` });
    const executedSql = [];
    const fakeConn = {
      async beginTransaction() {},
      async commit() {},
      async rollback() {},
      async query(sql, params) {
        executedSql.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
        if (sql.includes("SELECT id")) {
          return [[{ id: 101 }, { id: 102 }]];
        }
        return [{ affectedRows: 2 }];
      }
    };

    const recoveredFirst = await engine._recoverStaleLocks(fakeConn);
    assert.equal(recoveredFirst, 2);
    assert.ok(executedSql.some((q) => q.sql.includes("FOR UPDATE SKIP LOCKED")));
    assert.ok(executedSql.some((q) => q.sql.includes("WHERE id IN (?, ?)")));

    // Immediate second call within 30s must throttle cleanly without querying DB
    const recoveredSecond = await engine._recoverStaleLocks(fakeConn);
    assert.equal(recoveredSecond, 0);
    assert.equal(executedSql.length, 2);
  });

  test("5. JobWorkerEngine._isScheduleEligible queries real tables for RELEASE_EXPIRED_HOLDS, ROLLUP_FLOW_DROPOFFS, BROADCAST_DISPATCH", async () => {
    const engine = new JobWorkerEngine({ workerId: `test-elig-${suffix}` });
    for (const jType of ["RELEASE_EXPIRED_HOLDS", "ROLLUP_FLOW_DROPOFFS", "BROADCAST_DISPATCH", "CALLBACK_SLA_CHECK"]) {
      const val = await engine._isScheduleEligible(null, { job_type: jType });
      assert.equal(typeof val, "boolean");
    }
  });
});
