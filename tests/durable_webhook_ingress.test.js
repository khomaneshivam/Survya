import test, { afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  JobWorkerEngine,
  jobQueueService,
  __setMockDatabase,
  __resetDatabase,
  __setMockAsyncPool
} from "../src/shared/index.js";
import { webhookController, webhookService } from "../src/modules/whatsapp/index.js";

const currentFilename = fileURLToPath(import.meta.url);
const currentDirname = path.dirname(currentFilename);

const originalNodeEnv = process.env.NODE_ENV;
const originalVerifyFlag = process.env.VERIFY_WEBHOOK_SIGNATURE;
const originalSecret = process.env.META_APP_SECRET;

afterEach(() => {
  mock.restoreAll();
  __resetDatabase();
  __setMockAsyncPool(null);
  process.env.NODE_ENV = originalNodeEnv;
  if (originalVerifyFlag === undefined) delete process.env.VERIFY_WEBHOOK_SIGNATURE;
  else process.env.VERIFY_WEBHOOK_SIGNATURE = originalVerifyFlag;
  if (originalSecret === undefined) delete process.env.META_APP_SECRET;
  else process.env.META_APP_SECRET = originalSecret;
});

function response() {
  return {
    statusCode: 200,
    payload: null,
    status(value) { this.statusCode = value; return this; },
    json(value) { this.payload = value; return this; },
    send(value) { this.payload = value; return this; }
  };
}

function setupWebhookHandler(enqueueJob, { nodeEnv = "development", verifyFlag = "false", appSecret = "local-secret" } = {}) {
  process.env.NODE_ENV = nodeEnv;
  process.env.VERIFY_WEBHOOK_SIGNATURE = verifyFlag;
  if (appSecret !== undefined) process.env.META_APP_SECRET = appSecret;
  __setMockDatabase({ db: {}, getSetting: () => null });
  mock.method(jobQueueService, "enqueueJob", enqueueJob);
  return webhookController;
}

test("Meta returns 200 only after durable queue confirms persistence", () => {
  const queued = [];
  const ctl = setupWebhookHandler((job) => {
    queued.push(job);
    return { success: true, jobId: 9 };
  });
  const rawBody = Buffer.from(JSON.stringify({ entry: [{ id: "waba-stable-id" }] }));
  const req = { body: { entry: [{ id: "waba-stable-id" }] }, rawBody, headers: {} };
  const first = response();
  const second = response();
  ctl.handleIncomingEvent(req, first);
  ctl.handleIncomingEvent(req, second);
  assert.equal(first.statusCode, 200);
  assert.equal(first.payload, "EVENT_RECEIVED");
  assert.equal(second.statusCode, 200);
  assert.equal(queued.length, 2);
  assert.equal(queued[0].jobType, "META_WEBHOOK_INGEST");
  assert.equal(queued[0].queueName, "webhook");
  assert.equal(queued[0].tenantId, 0);
  assert.equal(queued[0].idempotencyKey, queued[1].idempotencyKey);
  assert.match(queued[0].idempotencyKey, /^meta_ingest_[a-f0-9]{64}$/);
});

test("failed enqueue returns 503 so Meta can retry", () => {
  const ctl = setupWebhookHandler(() => { throw new Error("DB unavailable"); });
  const res = response();
  ctl.handleIncomingEvent({ body: { entry: [] }, headers: {} }, res);
  assert.equal(res.statusCode, 503);
  assert.match(res.payload.message, /Temporary webhook ingestion failure/);
});

test("missing live signature is rejected before touching durable queue", () => {
  let enqueues = 0;
  const ctl = setupWebhookHandler(() => { enqueues++; return { success: true }; }, {
    nodeEnv: "production",
    verifyFlag: "false"
  });
  const res = response();
  ctl.handleIncomingEvent({ body: { entry: [] }, rawBody: Buffer.from("{}"), headers: {} }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(enqueues, 0);
});

test("webhook worker dispatches the persisted payload through the existing parser", async () => {
  const events = [];
  __setMockDatabase({ db: {} });
  __setMockAsyncPool(() => { throw Error("Not used"); });
  mock.method(webhookService, "processIncomingPayload", async (payload) => {
    events.push(payload);
    return { processed: 1 };
  });
  const worker = new JobWorkerEngine({ queueName: "webhook" });
  const data = { entry: [{ id: "test" }] };
  const result = await worker.handlers.get("META_WEBHOOK_INGEST")(data, { id: 4 });
  assert.deepEqual(events, [data]);
  assert.equal(result.processed, 1);
});

test("worker is started on boot and stopped before DB close", () => {
  const code = fs.readFileSync(path.join(currentDirname, "../server.js"), "utf8");
  assert.match(code, /webhookWorker\.start\(\)/);
  assert.match(code, /await webhookWorker\.stop\(\)/);
});

test("private inbound media is guarded before public static files", () => {
  const code = fs.readFileSync(path.join(currentDirname, "../server.js"), "utf8");
  const authGate = code.indexOf('app.use("/uploads/inbound", authenticateToken');
  const staticRoot = code.indexOf("express.static(publicPath");
  assert.ok(authGate > 0 && staticRoot > authGate);
  assert.match(code, /WHERE tenant_id = \? AND deleted_at IS NULL/);
  assert.match(code, /Cache-Control", "private, no-store"/);
});
