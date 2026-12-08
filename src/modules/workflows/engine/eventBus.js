/**
 * Lightweight Internal Workflow Event Bus (Zero Generative AI)
 * Dispatches domain events (booking.confirmed, lead.created, negotiation.pending)
 * to published TRIGGER_EVENT DAG workflows without risking domain transaction failure.
 */

import { internalEventBus } from "../../../shared/index.js";
import workflowTriggerService from "../services/workflow/workflowTriggerService.js";

async function emitWorkflowEventAsync(tenantId = 1, eventName, payload = {}, runtimeDeps = {}) {
  if (!eventName) return [];
  try {
    // workflowTriggerService imported at module top
    if (typeof workflowTriggerService.emitWorkflowEvent === "function") {
      return await workflowTriggerService.emitWorkflowEvent(tenantId, eventName, payload, runtimeDeps);
    }
  } catch (err) {
    console.warn(`[WorkflowEventBus] Failed to dispatch '${eventName}':`, err.message);
  }
  return [];
}

function emitWorkflowEvent(tenantId = 1, eventName, payload = {}) {
  if (!eventName) return;
  if (process.env.NODE_ENV === "test") {
    // Synchronous microtask-queued trigger in unit tests when explicitly awaited or mocked
    Promise.resolve().then(() => emitWorkflowEventAsync(tenantId, eventName, payload)).catch(() => {});
    return;
  }
  setImmediate(() => {
    emitWorkflowEventAsync(tenantId, eventName, payload).catch(() => {});
  });
}

const __exported = {
  emitWorkflowEvent,
  emitWorkflowEventAsync,
  emitEvent: emitWorkflowEventAsync
};

if (!globalThis.__survyaWorkflowEventBridgeRegistered) {
  globalThis.__survyaWorkflowEventBridgeRegistered = true;
  internalEventBus.on("*", (envelope) => {
    if (!envelope?.eventName) return;
    if (envelope.async) {
      return __exported.emitEvent(envelope.tenantId, envelope.eventName, envelope.payload);
    }
    __exported.emitWorkflowEvent(envelope.tenantId, envelope.eventName, envelope.payload);
  });
}
export default __exported;