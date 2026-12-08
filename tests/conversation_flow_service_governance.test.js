/**
 * Offline guards for live-routing shortcuts on governed flows.
 * No database, network, AI, Meta, or WhatsApp service is loaded by this test.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { __setMockDatabase, __resetDatabase } from "../src/shared/index.js";
import { conversationFlowService } from "../src/modules/workflows/index.js";

function loadServiceWithStubs({ target, governedPublishedDefault = null }) {
  const db = {
    prepare(sql) {
      const query = sql.replace(/\s+/g, " ").trim().toLowerCase();
      return {
        get(...params) {
          if (query.startsWith("select * from conversation_flows where id = ?")) {
            return String(params[0]) === String(target.id) ? { ...target } : undefined;
          }
          if (query.startsWith("select id from conversation_flows") && query.includes("approval_required = 1")) {
            return governedPublishedDefault ? { id: governedPublishedDefault.id } : undefined;
          }
          return undefined;
        },
        run() {
          return { changes: 1 };
        }
      };
    }
  };

  __setMockDatabase({ db });

  return {
    service: conversationFlowService,
    restore() {
      __resetDatabase();
    }
  };
}

test("set-default shortcut cannot change routing for a governed published flow", () => {
  const { service, restore } = loadServiceWithStubs({
    target: { id: 17, tenant_id: 3, approval_required: 1, status: "PUBLISHED", is_default: 0 }
  });

  try {
    assert.throws(
      () => service.setDefaultFlow(17, { id: "admin-1" }, 3),
      error => error.code === "FLOW_REVIEW_REQUIRED"
    );
  } finally {
    restore();
  }
});

test("set-default shortcut cannot unset a different governed published default", () => {
  const { service, restore } = loadServiceWithStubs({
    target: { id: 18, tenant_id: 3, approval_required: 0, status: "PUBLISHED", is_default: 0 },
    governedPublishedDefault: { id: 17 }
  });

  try {
    assert.throws(
      () => service.setDefaultFlow(18, { id: "admin-1" }, 3),
      error => error.code === "FLOW_REVIEW_REQUIRED"
    );
  } finally {
    restore();
  }
});
