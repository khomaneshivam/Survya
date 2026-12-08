/**
 * Offline regression tests for the engine's fail-closed simulation boundary.
 * Every dependency is replaced before the engine is loaded; no database,
 * network, AI, webhook, CRM, or WhatsApp code is available to the test.
 */

import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { __setMockDatabase, __resetDatabase } from "../src/shared/index.js";
import {
  conversationFlowEngine,
  nodeExecutors,
  flowAnalyticsService
} from "../src/modules/workflows/index.js";

function loadEngineWithOfflineStubs() {
  let databaseTouched = false;
  let executorRequested = false;
  const failIfUsed = () => {
    databaseTouched = true;
    throw new Error("Simulation must not access the production database");
  };

  __setMockDatabase({ db: { prepare: failIfUsed } });
  const m1 = mock.method(nodeExecutors, "getNodeExecutor", () => {
    executorRequested = true;
    throw new Error("Simulation must not resolve a production node executor");
  });
  const m2 = mock.method(flowAnalyticsService, "recordNodeEvent", () => {
    throw new Error("Simulation must not write analytics");
  });

  return {
    engine: conversationFlowEngine,
    didTouchDatabase: () => databaseTouched,
    didRequestExecutor: () => executorRequested,
    restore() {
      m1.mock.restore();
      m2.mock.restore();
      __resetDatabase();
    }
  };
}

test("simulated engine turns use only the pure interpreter", async () => {
  const loaded = loadEngineWithOfflineStubs();
  try {
    const result = await loaded.engine.processTurn({
      senderPhone: "919999999999",
      userInput: "start",
      context: {
        isSimulation: true,
        flowOverride: {
          nodes: [
            { id: "start", type: "TRIGGER_WHATSAPP", config: {} },
            { id: "external", type: "HTTP_WEBHOOK", title: "External API", config: { url: "https://example.test" } },
            { id: "end", type: "END", config: { farewellMessage: "Done" } }
          ],
          transitions: [
            { source: "start", target: "external", sourceHandle: "default" },
            { source: "external", target: "end", sourceHandle: "success" }
          ]
        }
      }
    });

    assert.equal(result.handled, true);
    assert.equal(result.sessionStatus, "COMPLETED");
    assert.match(result.replyText, /mocked/i);
    assert.match(result.replyText, /Done/);
    assert.equal(loaded.didTouchDatabase(), false);
    assert.equal(loaded.didRequestExecutor(), false);
  } finally {
    loaded.restore();
  }
});

test("simulated engine turns reject missing in-memory graph without database fallback", async () => {
  const loaded = loadEngineWithOfflineStubs();
  try {
    const result = await loaded.engine.processTurn({
      senderPhone: "919999999999",
      context: { isSimulation: true }
    });

    assert.equal(result.handled, false);
    assert.match(result.reason, /explicit in-memory flow graph/i);
    assert.equal(loaded.didTouchDatabase(), false);
    assert.equal(loaded.didRequestExecutor(), false);
  } finally {
    loaded.restore();
  }
});
