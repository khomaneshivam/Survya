/**
 * Lightweight Internal Workflow Event Bus (Zero Generative AI)
 * Dispatches domain events (booking.confirmed, lead.created, negotiation.pending)
 * to published TRIGGER_EVENT DAG workflows without risking domain transaction failure.
 */

async function emitWorkflowEventAsync(tenantId = 1, eventName, payload = {}, runtimeDeps = {}) {
  if (!eventName) return [];
  try {
    const workflowTriggerService = require("../services/workflow/workflowTriggerService");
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

module.exports = {
  emitWorkflowEvent,
  emitWorkflowEventAsync,
  emitEvent: emitWorkflowEventAsync
};
