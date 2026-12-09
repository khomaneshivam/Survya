/**
 * Durable Multi-Tenant DAG Workflow Engine (src/workflows/dagEngine.js)
 * Zero generative AI dependency.
 * - Version-pinned execution via flow_versions
 * - Port-by-port edge routing (main, true, false, branch_0..N, default, error)
 * - Configurable max-hop loop guard (default 50)
 * - Per-node retryCount, backoffMs, continueOnFail, and error output handle
 * - Durable WAITING checkpoints (WAIT_FOR_REPLY, WAIT_FOR_WEBHOOK, DELAY)
 * - Single-node testing & Replay from Failed Node
 */

import crypto from "node:crypto";
import { db as sharedDb } from "../../../shared/index.js";
import { buildExecutionEnvelope,
  sanitizeEnvelopeValue,
  sanitizeNodeKey } from "./expressionEngine.js";
import { getNodeDefinition,
  executeRegistryNode } from "./nodeRegistry.js";
import { computeNextRunAt } from "./cronParser.js";

const liveDb = sharedDb;
const db = new Proxy({}, {
  get(_target, prop) {
    const val = liveDb[prop];
    return typeof val === "function" ? val.bind(liveDb) : val;
  }
});

function toMysqlUtcDatetime(dateInput) {
  if (!dateInput) return null;
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace("T", " ");
}

function parseJsonSafe(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function defaultSleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadTenantMeta(tenantId) {
  const numId = Number(tenantId) || 1;
  try {
    const row = db.prepare("SELECT id, name, slug, timezone FROM tenants WHERE id = ? LIMIT 1").get(numId);
    if (row) {
      return {
        id: Number(row.id) || numId,
        name: row.name || "Workspace",
        slug: row.slug || `tenant-${numId}`,
        timezone: row.timezone || "Asia/Kolkata",
        currency: "INR"
      };
    }
  } catch (_) {}
  return { id: numId, name: "Workspace", slug: `tenant-${numId}`, timezone: "Asia/Kolkata", currency: "INR" };
}

/**
 * Loads pinned immutable graph snapshot for a flow version.
 * Prefers flow_versions table and cleanly falls back to conversation_flow_versions.
 */
function loadPinnedVersionGraph(flowId, flowVersionId, tenantId) {
  const numFlowId = Number(flowId);
  const numVerId = Number(flowVersionId);

  if (numVerId > 0) {
    try {
      const cfv = db.prepare(`
        SELECT v.*, f.tenant_id
        FROM conversation_flow_versions v
        JOIN conversation_flows f ON f.id = v.flow_id
        WHERE v.id = ? AND f.tenant_id = ?
        LIMIT 1
      `).get(numVerId, tenantId);

      if (cfv) {
        return {
          versionId: cfv.id,
          versionNumber: cfv.version_number,
          nodes: parseJsonSafe(cfv.nodes_json, []),
          transitions: parseJsonSafe(cfv.transitions_json, []),
          variables: parseJsonSafe(cfv.variables_json, {})
        };
      }
    } catch (_) {}

    try {
      const fv = db.prepare(`
        SELECT fv.*, f.tenant_id
        FROM flow_versions fv
        JOIN conversation_flows f ON f.id = fv.flow_id
        WHERE (fv.id = ? OR (fv.flow_id = ? AND fv.version_number = ?))
          AND f.tenant_id = ?
        LIMIT 1
      `).get(numVerId, numFlowId, numVerId, tenantId);

      if (fv && fv.graph_json) {
        const g = parseJsonSafe(fv.graph_json, {});
        return {
          versionId: fv.id,
          versionNumber: fv.version_number,
          nodes: g.nodes || [],
          transitions: g.transitions || [],
          variables: g.variables || {}
        };
      }
    } catch (_) {}
  }

  // Fallback to latest published snapshot for flowId
  if (numFlowId > 0) {
    const flowRow = db.prepare(`
      SELECT id, published_version_id, current_draft_version_id
      FROM conversation_flows
      WHERE id = ? AND tenant_id = ?
      LIMIT 1
    `).get(numFlowId, tenantId);
    if (flowRow) {
      const targetVerId = flowRow.published_version_id || flowRow.current_draft_version_id;
      if (targetVerId && targetVerId !== numVerId) {
        return loadPinnedVersionGraph(numFlowId, targetVerId, tenantId);
      }
    }
  }

  return null;
}

/**
 * Finds outgoing transition matching nodeId and outputPort.
 */
function findMatchingEdge(transitions = [], sourceNodeId, outputPort = "main") {
  const outgoing = transitions.filter((t) => (t.source || t.from) === sourceNodeId);
  if (outgoing.length === 0) return null;

  const port = String(outputPort || "main").trim();
  const portLower = port.toLowerCase();

  // Strictly match error port so errors never leak onto main branch accidentally
  if (portLower === "error") {
    return outgoing.find((t) => String(t.sourceHandle || t.condition || t.handle || "").trim().toLowerCase() === "error") || null;
  }

  // Exact handle / condition / label match
  const exact = outgoing.find((t) => {
    const h = String(t.sourceHandle || t.condition || t.handle || "").trim();
    return h === port || h.toLowerCase() === portLower;
  });
  if (exact) return exact;

  // Generic default / main fallback (never steal 'true'/'false'/'error' edges)
  if (portLower === "main" || portLower === "default") {
    return outgoing.find((t) => {
      const h = String(t.sourceHandle || t.condition || t.handle || "").trim().toLowerCase();
      return !h || h === "main" || h === "default" || h === "source-output" || h === "completed";
    }) || null;
  }

  // Dynamic branch fallback (for legacy flows using default transition when a specific branch wasn't drawn)
  return outgoing.find((t) => {
    const h = String(t.sourceHandle || t.condition || t.handle || "").trim().toLowerCase();
    return h === "default";
  }) || null;
}

function buildNodeKeyMap(nodes = []) {
  const aliases = {};
  for (const node of nodes) {
    if (!node || !node.id) continue;
    const cfg = { ...(node.data || {}), ...(node.config || {}) };
    aliases[node.id] = cfg.nodeKey
      ? sanitizeNodeKey(cfg.nodeKey, node.id)
      : sanitizeNodeKey(node.title || node.type, node.id);
  }
  return aliases;
}

function resolveTriggerStartNode(nodes = [], triggerNodeId = null, triggerType = null) {
  if (triggerNodeId) {
    const explicit = nodes.find((n) => n.id === triggerNodeId);
    if (explicit) return explicit;
  }
  if (triggerType) {
    const byType = nodes.find((n) => String(n.type || "").toUpperCase() === String(triggerType).toUpperCase());
    if (byType) return byType;
  }
  const triggerSet = new Set(["TRIGGER_WEBHOOK", "TRIGGER_EVENT", "TRIGGER_CRON", "TRIGGER_WHATSAPP", "FORM_SUBMITTED", "START"]);
  return nodes.find((n) => triggerSet.has(String(n.type || "").toUpperCase())) || nodes[0] || null;
}

function recordNodeRun({
  executionId,
  nodeId,
  nodeType,
  status,
  inputJson,
  outputJson,
  outputPort = null,
  durationMs = 0,
  attempt = 1,
  errorMessage = null
}) {
  if (!executionId) return null;
  try {
    const res = db.prepare(`
      INSERT INTO workflow_node_runs (
        execution_id, node_id, node_type, status,
        input_json, output_json, output_port,
        duration_ms, attempt, error_message, executed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
    `).run(
      executionId,
      String(nodeId),
      String(nodeType || "UNKNOWN"),
      status,
      inputJson !== undefined ? JSON.stringify(inputJson) : null,
      outputJson !== undefined ? JSON.stringify(outputJson) : null,
      outputPort,
      Math.max(0, Math.round(Number(durationMs) || 0)),
      Math.max(1, Number(attempt) || 1),
      errorMessage ? String(errorMessage).slice(0, 4000) : null
    );
    return res.lastInsertRowid || null;
  } catch (err) {
    console.warn("[DagEngine] Failed to record workflow_node_run:", err.message);
    return null;
  }
}

function updateExecutionRecord(executionId, patch = {}) {
  if (!executionId) return;
  const fields = [];
  const params = [];

  if (patch.status !== undefined) {
    fields.push("status = ?");
    params.push(patch.status);
  }
  if (patch.currentNodeId !== undefined) {
    fields.push("current_node_id = ?");
    params.push(patch.currentNodeId);
  }
  if (patch.waitType !== undefined) {
    fields.push("wait_type = ?");
    params.push(patch.waitType);
  }
  if (patch.waitUntil !== undefined) {
    fields.push("wait_until = ?");
    params.push(toMysqlUtcDatetime(patch.waitUntil));
  }
  if (patch.waitToken !== undefined) {
    fields.push("wait_token = ?");
    params.push(patch.waitToken);
  }
  if (patch.contextJson !== undefined) {
    fields.push("context_json = ?");
    params.push(typeof patch.contextJson === "string" ? patch.contextJson : JSON.stringify(patch.contextJson));
  }
  if (patch.errorMessage !== undefined) {
    fields.push("error_message = ?");
    params.push(patch.errorMessage ? String(patch.errorMessage).slice(0, 4000) : null);
  }
  if (patch.finishedNow) {
    fields.push("finished_at = UTC_TIMESTAMP()");
  }

  if (fields.length === 0) return;
  params.push(executionId);

  try {
    db.prepare(`UPDATE workflow_executions SET ${fields.join(", ")} WHERE id = ?`).run(...params);
  } catch (err) {
    console.warn("[DagEngine] Failed to update workflow_execution:", err.message);
  }
}

/**
 * Starts a new durable DAG execution pinned to the flow's current published version.
 */
async function startExecution({
  tenantId = 1,
  flowId,
  triggerType = "TRIGGER_WEBHOOK",
  externalKey = null,
  triggerNodeId = null,
  triggerPayload = {},
  vars = {},
  isSimulation = false,
  persist = true,
  flowOverride = null,
  runtimeDeps = {}
} = {}) {
  const numTenantId = Number(tenantId) || 1;
  const numFlowId = Number(flowId) || 0;
  const cleanExternalKey = externalKey ? String(externalKey).slice(0, 191) : null;

  // 1. Idempotency check by (tenant_id, trigger_type, external_key)
  if (persist && cleanExternalKey) {
    const existing = db.prepare(`
      SELECT * FROM workflow_executions
      WHERE tenant_id = ? AND trigger_type = ? AND external_key = ?
      LIMIT 1
    `).get(numTenantId, String(triggerType), cleanExternalKey);

    if (existing) {
      return {
        success: true,
        deduplicated: true,
        executionId: existing.id,
        status: existing.status,
        execution: existing
      };
    }
  }

  // 2. Resolve pinned flow version snapshot
  let graph = null;
  let flowVersionId = 0;

  if (flowOverride) {
    graph = {
      versionId: flowOverride.versionId || 0,
      versionNumber: flowOverride.versionNumber || 1,
      nodes: flowOverride.nodes || [],
      transitions: flowOverride.transitions || [],
      variables: flowOverride.variables || {}
    };
    flowVersionId = Number(flowOverride.versionId || 0);
  } else {
    const flowRow = db.prepare(`
      SELECT * FROM conversation_flows
      WHERE id = ? AND tenant_id = ?
      LIMIT 1
    `).get(numFlowId, numTenantId);

    if (!flowRow) {
      throw new Error(`Workflow flow #${numFlowId} not found for tenant ${numTenantId}.`);
    }

    flowVersionId = Number(flowRow.published_version_id || flowRow.current_draft_version_id || 0);
    graph = loadPinnedVersionGraph(numFlowId, flowVersionId, numTenantId);
    if (!graph) {
      throw new Error(`No executable version snapshot found for flow #${numFlowId}.`);
    }
  }

  const startNode = resolveTriggerStartNode(graph.nodes, triggerNodeId, triggerType);
  if (!startNode) {
    throw new Error(`Workflow flow #${numFlowId} has no trigger or start node.`);
  }

  const tenantMeta = runtimeDeps.tenant || loadTenantMeta(numTenantId);
  const initialState = {
    trigger: sanitizeEnvelopeValue(triggerPayload || {}),
    nodeOutputs: {},
    nodeKeyAliases: buildNodeKeyMap(graph.nodes),
    vars: sanitizeEnvelopeValue({
      ...(typeof graph.variables === "object" && !Array.isArray(graph.variables) ? graph.variables : {}),
      ...(vars || {})
    }),
    tenant: tenantMeta,
    hops: 0,
    maxHops: Number(graph.variables?.settings?.maxHops || process.env.WORKFLOW_MAX_HOPS || 50),
    callStack: runtimeDeps.callStack || [],
    currentInputData: sanitizeEnvelopeValue(triggerPayload || {})
  };

  let executionId = null;
  if (persist) {
    const ins = db.prepare(`
      INSERT INTO workflow_executions (
        tenant_id, flow_id, flow_version_id, trigger_type, external_key,
        status, current_node_id, context_json, started_at
      ) VALUES (?, ?, ?, ?, ?, 'RUNNING', ?, ?, UTC_TIMESTAMP())
    `).run(
      numTenantId,
      numFlowId,
      flowVersionId,
      String(triggerType),
      cleanExternalKey,
      startNode.id,
      JSON.stringify(initialState)
    );
    executionId = ins.lastInsertRowid || db.prepare("SELECT LAST_INSERT_ID() as id").get()?.id;
  }

  return _executeGraphLoop({
    executionId,
    tenantId: numTenantId,
    flowId: numFlowId,
    flowVersionId,
    graph,
    state: initialState,
    startNodeId: startNode.id,
    isSimulation,
    persist,
    runtimeDeps
  });
}

/**
 * Resumes a paused WAITING execution cleanly using its pinned flow_version_id.
 */
async function resumeExecution(executionId, { inputPayload = {}, eventType = "RESUME" } = {}, runtimeDeps = {}) {
  const numExecId = Number(executionId);
  if (!numExecId) throw new Error("executionId is required to resume DAG execution.");

  // Atomic claim ensures concurrent sarvya-worker instances never double-resume
  const claim = db.prepare(`
    UPDATE workflow_executions
    SET status = 'RUNNING', wait_type = NULL, wait_until = NULL, wait_token = NULL
    WHERE id = ? AND status = 'WAITING'
  `).run(numExecId);

  if (!claim || Number(claim.changes || 0) === 0) {
    return {
      success: false,
      skipped: true,
      reason: `Execution #${numExecId} is not in WAITING state or was already claimed.`
    };
  }

  const execution = db.prepare("SELECT * FROM workflow_executions WHERE id = ? LIMIT 1").get(numExecId);
  if (!execution) {
    throw new Error(`Execution #${numExecId} not found.`);
  }

  const graph = runtimeDeps.flowOverride || loadPinnedVersionGraph(execution.flow_id, execution.flow_version_id, execution.tenant_id);
  if (!graph) {
    updateExecutionRecord(numExecId, {
      status: "FAILED",
      errorMessage: "Pinned flow version snapshot not found during resume.",
      finishedNow: true
    });
    throw new Error(`Pinned flow version snapshot #${execution.flow_version_id} not found.`);
  }

  const state = parseJsonSafe(execution.context_json, {});
  state.nodeOutputs = state.nodeOutputs || {};
  state.vars = state.vars || {};
  state.nodeKeyAliases = state.nodeKeyAliases || buildNodeKeyMap(graph.nodes);
  state.tenant = state.tenant || loadTenantMeta(execution.tenant_id);

  // Merge resumed callback/reply payload cleanly under wait node output & trigger
  const waitNodeId = execution.current_node_id;
  const waitOutput = {
    ...(state.nodeOutputs[waitNodeId] || {}),
    resumedAt: new Date().toISOString(),
    resumedBy: eventType,
    callback: sanitizeEnvelopeValue(inputPayload)
  };
  state.nodeOutputs[waitNodeId] = waitOutput;
  state.trigger = {
    ...(state.trigger || {}),
    callback: sanitizeEnvelopeValue(inputPayload)
  };
  state.currentInputData = waitOutput;

  const resumeNodeId = state.nextNodeAfterWait;
  delete state.nextNodeAfterWait;

  if (!resumeNodeId) {
    updateExecutionRecord(numExecId, {
      status: "COMPLETED",
      contextJson: state,
      finishedNow: true
    });
    return {
      success: true,
      executionId: numExecId,
      status: "COMPLETED",
      nodeOutputs: state.nodeOutputs,
      vars: state.vars
    };
  }

  return _executeGraphLoop({
    executionId: numExecId,
    tenantId: execution.tenant_id,
    flowId: execution.flow_id,
    flowVersionId: execution.flow_version_id,
    graph,
    state,
    startNodeId: resumeNodeId,
    isSimulation: Boolean(runtimeDeps.isSimulation),
    persist: true,
    runtimeDeps
  });
}

async function resumeByWaitToken(waitToken, payload = {}, runtimeDeps = {}) {
  const token = String(waitToken || "").trim();
  if (!token) {
    return { success: false, statusCode: 400, message: "Missing wait token" };
  }
  const exec = db.prepare(`
    SELECT * FROM workflow_executions
    WHERE wait_token = ? AND status = 'WAITING'
    LIMIT 1
  `).get(token);

  if (!exec) {
    return { success: false, statusCode: 404, message: "No active WAITING execution found for this resume token." };
  }

  const res = await resumeExecution(exec.id, { inputPayload: payload, eventType: "WAIT_FOR_WEBHOOK" }, runtimeDeps);
  return {
    success: true,
    statusCode: 200,
    executionId: exec.id,
    status: res.status,
    result: res
  };
}

/**
 * Core DAG graph traversal loop with retries, backoff, error ports, checkpoints, and hop guard.
 */
async function _executeGraphLoop({
  executionId,
  tenantId,
  flowId,
  flowVersionId,
  graph,
  state,
  startNodeId,
  isSimulation = false,
  persist = true,
  runtimeDeps = {}
}) {
  const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  const transitions = Array.isArray(graph.transitions) ? graph.transitions : [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const sleepFn = runtimeDeps.sleep || defaultSleep;

  const maxHops = Math.max(1, Number(runtimeDeps.maxHops ?? state.maxHops ?? process.env.WORKFLOW_MAX_HOPS ?? 50));
  let hops = Number(state.hops || 0);
  let currentNode = nodeMap.get(startNodeId) || null;
  let lastResult = null;
  const nodeRunLog = [];

  while (currentNode) {
    hops += 1;
    if (hops > maxHops) {
      const loopErr = new Error(`Workflow exceeded max-hop guard (${maxHops} steps). Execution terminated to prevent infinite loop.`);
      loopErr.code = "MAX_HOPS_EXCEEDED";
      if (persist && executionId) {
        updateExecutionRecord(executionId, {
          status: "FAILED",
          currentNodeId: currentNode.id,
          contextJson: { ...state, hops: hops - 1 },
          errorMessage: loopErr.message,
          finishedNow: true
        });
      }
      return {
        success: false,
        executionId,
        flowId,
        flowVersionId,
        status: "FAILED",
        errorCode: "MAX_HOPS_EXCEEDED",
        error: loopErr.message,
        hops: hops - 1,
        nodeOutputs: state.nodeOutputs,
        vars: state.vars,
        nodeRuns: nodeRunLog
      };
    }

    const node = currentNode;
    const nodeConfig = { ...(node.data || {}), ...(node.config || {}) };
    const nodeKey = state.nodeKeyAliases[node.id] || sanitizeNodeKey(node.title || node.type, node.id);
    const inputData = sanitizeEnvelopeValue(state.currentInputData ?? state.trigger ?? {});
    const retryCount = Math.max(0, Math.min(5, Number(nodeConfig.retryCount ?? 0)));
    const backoffMs = Math.max(0, Math.min(30000, Number(nodeConfig.backoffMs ?? 200)));
    const continueOnFail = Boolean(nodeConfig.continueOnFail);

    let attempt = 0;
    let execRes = null;
    let lastError = null;
    const nodeStartMs = Date.now();

    while (attempt <= retryCount) {
      attempt += 1;
      try {
        const envelope = buildExecutionEnvelope({
          trigger: state.trigger,
          nodeOutputs: state.nodeOutputs,
          nodeKeyAliases: state.nodeKeyAliases,
          vars: state.vars,
          tenant: state.tenant,
          legacyContext: { ...(state.vars || {}), trigger: state.trigger }
        });

        const execCtx = {
          ...runtimeDeps,
          executionId,
          tenantId,
          flowId,
          flowVersionId,
          nodeId: node.id,
          nodeKey,
          rawNode: node,
          envelope,
          session: state.vars,
          variableContext: envelope,
          isSimulation: Boolean(isSimulation),
          dryRun: Boolean(isSimulation)
        };

        execRes = await executeRegistryNode(node.type, execCtx, inputData, nodeConfig);
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        if (attempt <= retryCount && backoffMs > 0) {
          await sleepFn(backoffMs * attempt);
        }
      }
    }

    const durationMs = Math.max(0, Date.now() - nodeStartMs);

    // Handle node failure (after exhausting retries)
    if (lastError) {
      const errorPayload = {
        error: lastError.message,
        code: lastError.code || "NODE_EXECUTION_ERROR",
        httpResponse: lastError.httpResponse || null,
        nodeId: node.id,
        attempts: attempt
      };

      const errorEdge = findMatchingEdge(transitions, node.id, "error");
      if (errorEdge) {
        state.nodeOutputs[node.id] = errorPayload;
        state.currentInputData = errorPayload;
        state.hops = hops;

        if (persist && executionId) {
          recordNodeRun({
            executionId,
            nodeId: node.id,
            nodeType: node.type,
            status: "FAILED",
            inputJson: inputData,
            outputJson: errorPayload,
            outputPort: "error",
            durationMs,
            attempt,
            errorMessage: lastError.message
          });
        }
        nodeRunLog.push({ nodeId: node.id, nodeType: node.type, status: "FAILED", outputPort: "error", durationMs, attempt, error: lastError.message, input: inputData, output: errorPayload });
        currentNode = nodeMap.get(errorEdge.target || errorEdge.to) || null;
        continue;
      }

      if (continueOnFail) {
        state.nodeOutputs[node.id] = errorPayload;
        state.currentInputData = errorPayload;
        state.hops = hops;

        if (persist && executionId) {
          recordNodeRun({
            executionId,
            nodeId: node.id,
            nodeType: node.type,
            status: "FAILED",
            inputJson: inputData,
            outputJson: errorPayload,
            outputPort: "main",
            durationMs,
            attempt,
            errorMessage: lastError.message
          });
        }
        nodeRunLog.push({ nodeId: node.id, nodeType: node.type, status: "FAILED", outputPort: "main", durationMs, attempt, error: lastError.message, input: inputData, output: errorPayload });
        const mainEdge = findMatchingEdge(transitions, node.id, "main");
        currentNode = mainEdge ? (nodeMap.get(mainEdge.target || mainEdge.to) || null) : null;
        continue;
      }

      // Unhandled failure terminates execution cleanly
      if (persist && executionId) {
        recordNodeRun({
          executionId,
          nodeId: node.id,
          nodeType: node.type,
          status: "FAILED",
          inputJson: inputData,
          outputJson: errorPayload,
          outputPort: null,
          durationMs,
          attempt,
          errorMessage: lastError.message
        });
        updateExecutionRecord(executionId, {
          status: "FAILED",
          currentNodeId: node.id,
          contextJson: { ...state, hops },
          errorMessage: lastError.message,
          finishedNow: true
        });
      }
      nodeRunLog.push({ nodeId: node.id, nodeType: node.type, status: "FAILED", outputPort: null, durationMs, attempt, error: lastError.message, input: inputData, output: errorPayload });
      return {
        success: false,
        executionId,
        flowId,
        flowVersionId,
        status: "FAILED",
        failedNodeId: node.id,
        error: lastError.message,
        errorCode: lastError.code || "NODE_EXECUTION_ERROR",
        hops,
        nodeOutputs: state.nodeOutputs,
        vars: state.vars,
        nodeRuns: nodeRunLog
      };
    }

    // Handle SUB_FLOW nested execution with cycle & recursion depth guard
    if (execRes?.subflowCall) {
      try {
        const { targetFlowId, inputVars } = execRes.subflowCall;
        const callStack = Array.isArray(state.callStack) ? state.callStack : [];
        if (callStack.length >= 10) {
          throw new Error(`SUB_FLOW max recursion depth (10) exceeded at node '${node.id}'`);
        }
        if (Number(flowId) === Number(targetFlowId) || callStack.some((f) => Number(f.flowId) === Number(targetFlowId))) {
          throw new Error(`SUB_FLOW cycle detected invoking flow #${targetFlowId}`);
        }

        const subRes = await startExecution({
          tenantId,
          flowId: targetFlowId,
          triggerType: "SUB_FLOW",
          triggerPayload: inputVars || {},
          vars: { ...(state.vars || {}), ...(inputVars || {}) },
          isSimulation,
          persist,
          flowOverride: runtimeDeps.subflowOverrides?.[targetFlowId] || null,
          runtimeDeps: {
            ...runtimeDeps,
            callStack: [...callStack, { flowId: Number(flowId), nodeId: node.id }]
          }
        });

        if (!subRes.success && subRes.status === "FAILED") {
          throw new Error(subRes.error || `Sub-flow #${targetFlowId} failed`);
        }

        execRes.data = {
          subflowExecutionId: subRes.executionId || null,
          targetFlowId,
          status: subRes.status,
          vars: subRes.vars || {},
          nodeOutputs: subRes.nodeOutputs || {}
        };
        if (subRes.vars && typeof subRes.vars === "object") {
          state.vars = { ...(state.vars || {}), ...subRes.vars };
        }
      } catch (subErr) {
        const errOut = { error: subErr.message, code: "SUBFLOW_ERROR" };
        state.nodeOutputs[node.id] = errOut;
        state.currentInputData = errOut;
        state.hops = hops;
        const errorEdge = findMatchingEdge(transitions, node.id, "error");
        if (errorEdge) {
          if (persist && executionId) {
            recordNodeRun({
              executionId,
              nodeId: node.id,
              nodeType: node.type,
              status: "FAILED",
              inputJson: inputData,
              outputJson: errOut,
              outputPort: "error",
              durationMs,
              attempt,
              errorMessage: subErr.message
            });
          }
          nodeRunLog.push({ nodeId: node.id, nodeType: node.type, status: "FAILED", outputPort: "error", durationMs, attempt, error: subErr.message, input: inputData, output: errOut });
          currentNode = nodeMap.get(errorEdge.target || errorEdge.to) || null;
          continue;
        }
        if (continueOnFail) {
          const mainEdge = findMatchingEdge(transitions, node.id, "main");
          if (persist && executionId) {
            recordNodeRun({
              executionId,
              nodeId: node.id,
              nodeType: node.type,
              status: "FAILED",
              inputJson: inputData,
              outputJson: errOut,
              outputPort: "main",
              durationMs,
              attempt,
              errorMessage: subErr.message
            });
          }
          nodeRunLog.push({ nodeId: node.id, nodeType: node.type, status: "FAILED", outputPort: "main", durationMs, attempt, error: subErr.message, input: inputData, output: errOut });
          currentNode = mainEdge ? (nodeMap.get(mainEdge.target || mainEdge.to) || null) : null;
          continue;
        }
        if (persist && executionId) {
          recordNodeRun({
            executionId,
            nodeId: node.id,
            nodeType: node.type,
            status: "FAILED",
            inputJson: inputData,
            outputJson: errOut,
            outputPort: null,
            durationMs,
            attempt,
            errorMessage: subErr.message
          });
          updateExecutionRecord(executionId, {
            status: "FAILED",
            currentNodeId: node.id,
            contextJson: state,
            errorMessage: subErr.message,
            finishedNow: true
          });
        }
        return {
          success: false,
          executionId,
          flowId,
          flowVersionId,
          status: "FAILED",
          failedNodeId: node.id,
          error: subErr.message,
          errorCode: "SUBFLOW_ERROR",
          hops,
          nodeOutputs: state.nodeOutputs,
          vars: state.vars,
          nodeRuns: nodeRunLog
        };
      }
    }

    // Apply successful node output & $vars patch
    const outputData = sanitizeEnvelopeValue(execRes?.data ?? {});
    state.nodeOutputs[node.id] = outputData;
    if (execRes?.varsPatch && typeof execRes.varsPatch === "object") {
      state.vars = { ...(state.vars || {}), ...execRes.varsPatch };
    }
    state.currentInputData = outputData;
    state.hops = hops;
    lastResult = execRes;

    const outputPort = execRes?.outputPort || "main";
    const nextEdge = findMatchingEdge(transitions, node.id, outputPort);
    const nextNodeId = nextEdge ? (nextEdge.target || nextEdge.to) : null;

    // Durable Checkpoint Pause (DELAY / WAIT_FOR_WEBHOOK / WAIT_FOR_REPLY)
    if (execRes?.wait) {
      const waitType = execRes.wait.waitType || "DELAY";
      const waitUntil = execRes.wait.waitUntil || null;
      const waitToken = execRes.wait.waitToken || null;
      state.nextNodeAfterWait = nextNodeId || null;

      if (persist && executionId) {
        recordNodeRun({
          executionId,
          nodeId: node.id,
          nodeType: node.type,
          status: "WAITING",
          inputJson: inputData,
          outputJson: outputData,
          outputPort,
          durationMs,
          attempt
        });
        updateExecutionRecord(executionId, {
          status: "WAITING",
          currentNodeId: node.id,
          waitType,
          waitUntil,
          waitToken,
          contextJson: state
        });
      }
      nodeRunLog.push({ nodeId: node.id, nodeType: node.type, status: "WAITING", outputPort, durationMs, attempt, input: inputData, output: outputData });
      return {
        success: true,
        executionId,
        flowId,
        flowVersionId,
        status: "WAITING",
        waitType,
        waitUntil,
        waitToken,
        currentNodeId: node.id,
        nextNodeAfterWait: nextNodeId,
        hops,
        nodeOutputs: state.nodeOutputs,
        vars: state.vars,
        nodeRuns: nodeRunLog
      };
    }

    if (persist && executionId) {
      recordNodeRun({
        executionId,
        nodeId: node.id,
        nodeType: node.type,
        status: "SUCCESS",
        inputJson: inputData,
        outputJson: outputData,
        outputPort,
        durationMs,
        attempt
      });
    }
    nodeRunLog.push({ nodeId: node.id, nodeType: node.type, status: "SUCCESS", outputPort, durationMs, attempt, input: inputData, output: outputData });

    if (execRes?.terminal || !nextNodeId) {
      currentNode = null;
      break;
    }

    currentNode = nodeMap.get(nextNodeId) || null;
  }

  if (persist && executionId) {
    updateExecutionRecord(executionId, {
      status: "COMPLETED",
      contextJson: state,
      finishedNow: true
    });
  }

  return {
    success: true,
    executionId,
    flowId,
    flowVersionId,
    status: "COMPLETED",
    hops,
    lastOutput: state.currentInputData,
    lastPort: lastResult?.outputPort || "main",
    nodeOutputs: state.nodeOutputs,
    vars: state.vars,
    nodeRuns: nodeRunLog
  };
}

/**
 * Executes a single node in isolation against sample/pinned JSON inputs (used by UI "Test This Node").
 * Always enforces isSimulation=true so outbound WhatsApp APIs are never triggered during building.
 */
async function executeSingleNode({
  tenantId = 1,
  flowId = null,
  node,
  inputData = {},
  pinnedOutputs = {},
  vars = {},
  trigger = {},
  runtimeDeps = {}
} = {}) {
  if (!node || !node.type) {
    throw new Error("Target node object with valid 'type' is required.");
  }

  const cfg = { ...(node.data || {}), ...(node.config || {}) };
  const tenantMeta = runtimeDeps.tenant || loadTenantMeta(tenantId);
  const nodeKeyAliases = {
    [node.id]: cfg.nodeKey ? sanitizeNodeKey(cfg.nodeKey, node.id) : sanitizeNodeKey(node.title || node.type, node.id),
    ...(runtimeDeps.nodeKeyAliases || {})
  };

  const envelope = buildExecutionEnvelope({
    trigger: { ...trigger, body: trigger.body ?? inputData, payload: trigger.payload ?? inputData },
    nodeOutputs: pinnedOutputs,
    nodeKeyAliases,
    vars,
    tenant: tenantMeta,
    legacyContext: { ...(vars || {}), ...(typeof inputData === "object" && inputData ? inputData : {}) }
  });

  const startedAt = Date.now();
  try {
    const result = await executeRegistryNode(
      node.type,
      {
        ...runtimeDeps,
        tenantId,
        flowId,
        nodeId: node.id,
        nodeKey: nodeKeyAliases[node.id],
        rawNode: node,
        envelope,
        session: vars,
        variableContext: envelope,
        isSimulation: true,
        dryRun: true
      },
      sanitizeEnvelopeValue(inputData),
      cfg
    );

    return {
      success: true,
      nodeId: node.id,
      nodeType: node.type,
      outputPort: result.outputPort || "main",
      data: result.data,
      varsPatch: result.varsPatch || null,
      wait: result.wait || null,
      durationMs: Math.max(0, Date.now() - startedAt),
      error: null
    };
  } catch (err) {
    return {
      success: false,
      nodeId: node.id,
      nodeType: node.type,
      outputPort: "error",
      data: { error: err.message, code: err.code || "NODE_TEST_ERROR", httpResponse: err.httpResponse || null },
      durationMs: Math.max(0, Date.now() - startedAt),
      error: err.message
    };
  }
}

/**
 * Queries recent DAG executions for the Visual Execution Debugger.
 */
function listDagExecutions(tenantId = 1, { flowId = null, status = null, page = 1, limit = 25 } = {}) {
  const numTenant = Number(tenantId) || 1;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.max(1, Math.min(100, Number(limit) || 25));
  const offset = (pageNum - 1) * limitNum;

  const conds = ["we.tenant_id = ?"];
  const params = [numTenant];

  if (flowId && String(flowId).toLowerCase() !== "all") {
    conds.push("we.flow_id = ?");
    params.push(Number(flowId));
  }
  if (status && status !== "ALL") {
    conds.push("we.status = ?");
    params.push(String(status).toUpperCase());
  }

  const where = conds.join(" AND ");
  const totalRow = db.prepare(`SELECT COUNT(*) as total FROM workflow_executions we WHERE ${where}`).get(...params);
  const total = Number(totalRow?.total || 0);

  const rows = db.prepare(`
    SELECT we.*,
           f.name as flow_name,
           (SELECT SUM(r.duration_ms) FROM workflow_node_runs r WHERE r.execution_id = we.id) as total_duration_ms,
           (SELECT COUNT(*) FROM workflow_node_runs r WHERE r.execution_id = we.id) as node_count
    FROM workflow_executions we
    LEFT JOIN conversation_flows f ON f.id = we.flow_id
    WHERE ${where}
    ORDER BY we.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limitNum, offset);

  return {
    executions: rows.map((r) => ({
      ...r,
      total_duration_ms: Number(r.total_duration_ms || 0),
      node_count: Number(r.node_count || 0),
      context: parseJsonSafe(r.context_json, {})
    })),
    total,
    page: pageNum,
    limit: limitNum,
    totalPages: Math.max(1, Math.ceil(total / limitNum))
  };
}

/**
 * Fetches full execution trace + workflow_node_runs + pinned flow version graph.
 */
function getDagExecutionDetail(tenantId = 1, executionId) {
  const numTenant = Number(tenantId) || 1;
  const numExecId = Number(executionId);

  const execution = db.prepare(`
    SELECT we.*, f.name as flow_name
    FROM workflow_executions we
    LEFT JOIN conversation_flows f ON f.id = we.flow_id
    WHERE we.id = ? AND we.tenant_id = ?
    LIMIT 1
  `).get(numExecId, numTenant);

  if (!execution) {
    throw new Error(`DAG Execution #${executionId} not found.`);
  }

  const runs = db.prepare(`
    SELECT * FROM workflow_node_runs
    WHERE execution_id = ?
    ORDER BY id ASC
  `).all(numExecId);

  const parsedRuns = runs.map((r) => ({
    ...r,
    input: parseJsonSafe(r.input_json, null),
    output: parseJsonSafe(r.output_json, null)
  }));

  const versionGraph = loadPinnedVersionGraph(execution.flow_id, execution.flow_version_id, numTenant) || {
    versionId: execution.flow_version_id,
    nodes: [],
    transitions: [],
    variables: {}
  };

  return {
    execution: {
      ...execution,
      context: parseJsonSafe(execution.context_json, {})
    },
    nodeRuns: parsedRuns,
    versionGraph
  };
}

/**
 * Replays an execution starting cleanly from a specific (e.g. failed) node using preserved upstream $node/$vars state.
 */
async function replayExecutionFromNode(tenantId = 1, executionId, targetNodeId = null, runtimeDeps = {}) {
  const detail = getDagExecutionDetail(tenantId, executionId);
  const { execution, nodeRuns, versionGraph } = detail;
  const origContext = execution.context || {};

  const startId = targetNodeId || execution.current_node_id || nodeRuns.find((r) => r.status === "FAILED")?.node_id;
  if (!startId) {
    throw new Error("Could not determine node to replay from.");
  }

  // Reconstruct $node outputs cleanly up to the target node
  const restoredOutputs = { ...(origContext.nodeOutputs || {}) };
  let replayInput = origContext.trigger || {};
  for (const r of nodeRuns) {
    if (r.node_id === startId) {
      replayInput = r.input || replayInput;
      break;
    }
    if (r.status === "SUCCESS" && r.output !== null) {
      restoredOutputs[r.node_id] = r.output;
    }
  }

  const replayState = {
    trigger: sanitizeEnvelopeValue(origContext.trigger || {}),
    nodeOutputs: sanitizeEnvelopeValue(restoredOutputs),
    nodeKeyAliases: origContext.nodeKeyAliases || buildNodeKeyMap(versionGraph.nodes),
    vars: sanitizeEnvelopeValue(origContext.vars || {}),
    tenant: origContext.tenant || loadTenantMeta(execution.tenant_id),
    hops: 0,
    maxHops: Number(origContext.maxHops || 50),
    callStack: [],
    currentInputData: sanitizeEnvelopeValue(replayInput),
    replayedFromExecutionId: execution.id
  };

  const ins = db.prepare(`
    INSERT INTO workflow_executions (
      tenant_id, flow_id, flow_version_id, trigger_type, external_key,
      status, current_node_id, context_json, started_at
    ) VALUES (?, ?, ?, 'REPLAY', ?, 'RUNNING', ?, ?, UTC_TIMESTAMP())
  `).run(
    execution.tenant_id,
    execution.flow_id,
    execution.flow_version_id,
    `replay_${execution.id}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
    startId,
    JSON.stringify(replayState)
  );

  const replayExecutionId = ins.lastInsertRowid || db.prepare("SELECT LAST_INSERT_ID() as id").get()?.id;

  return _executeGraphLoop({
    executionId: replayExecutionId,
    tenantId: execution.tenant_id,
    flowId: execution.flow_id,
    flowVersionId: execution.flow_version_id,
    graph: versionGraph,
    state: replayState,
    startNodeId: startId,
    isSimulation: Boolean(runtimeDeps.isSimulation),
    persist: true,
    runtimeDeps
  });
}

/**
 * Worker poller: claims due WAITING DELAY executions and resumes them cleanly.
 */
async function processDueWaitExecutions({ limit = 25, runtimeDeps = {} } = {}) {
  let rows = [];
  try {
    rows = db.prepare(`
      SELECT id FROM workflow_executions
      WHERE status = 'WAITING'
        AND wait_type = 'DELAY'
        AND wait_until IS NOT NULL
        AND wait_until <= UTC_TIMESTAMP()
      ORDER BY wait_until ASC
      LIMIT ?
    `).all(Math.max(1, Number(limit) || 25));
  } catch (_) {
    return [];
  }

  const results = [];
  for (const row of rows) {
    try {
      const res = await resumeExecution(row.id, { eventType: "DELAY_DUE" }, runtimeDeps);
      results.push({ executionId: row.id, ...res });
    } catch (err) {
      results.push({ executionId: row.id, success: false, error: err.message });
    }
  }
  return results;
}

/**
 * Worker poller: claims due TRIGGER_CRON schedules and starts DAG executions idempotently.
 */
async function processDueCronTriggers({ limit = 20, runtimeDeps = {} } = {}) {
  let dueTriggers = [];
  try {
    dueTriggers = db.prepare(`
      SELECT t.*, ten.timezone as tenant_tz
      FROM workflow_triggers t
      JOIN conversation_flows f ON f.id = t.flow_id
      LEFT JOIN tenants ten ON ten.id = t.tenant_id
      WHERE t.trigger_type = 'CRON'
        AND t.active_status = 1
        AND t.delete_status = 0
        AND f.status = 'PUBLISHED'
        AND t.next_run_at IS NOT NULL
        AND t.next_run_at <= UTC_TIMESTAMP()
      ORDER BY t.next_run_at ASC
      LIMIT ?
    `).all(Math.max(1, Number(limit) || 20));
  } catch (_) {
    return [];
  }

  const results = [];
  for (const trg of dueTriggers) {
    try {
      const cfg = parseJsonSafe(trg.match_config_json, {});
      const expr = trg.cron_expression || cfg.cronExpression || "0 9 * * *";
      const tz = trg.timezone || cfg.timezone || trg.tenant_tz || "UTC";
      const nextDate = computeNextRunAt(expr, { timeZone: tz });
      const nextMysql = toMysqlUtcDatetime(nextDate);

      // Optimistic compare-and-set on next_run_at prevents multiple workers double-firing the same minute slot
      const claimed = db.prepare(`
        UPDATE workflow_triggers
        SET next_run_at = ?, updated_at = NOW()
        WHERE id = ? AND next_run_at = ?
      `).run(nextMysql, trg.id, trg.next_run_at);

      if (!claimed || Number(claimed.changes || 0) === 0) continue;

      const slotIso = toMysqlUtcDatetime(trg.next_run_at) || new Date().toISOString().slice(0, 16);
      const runRes = await startExecution({
        tenantId: trg.tenant_id,
        flowId: trg.flow_id,
        triggerType: "TRIGGER_CRON",
        externalKey: `cron_${trg.id}_${slotIso}`,
        triggerNodeId: cfg.nodeId || null,
        triggerPayload: {
          cronExpression: expr,
          timezone: tz,
          scheduledAt: slotIso,
          triggerKey: trg.trigger_key
        },
        runtimeDeps
      });
      results.push({ triggerId: trg.id, ...runRes });
    } catch (err) {
      results.push({ triggerId: trg.id, success: false, error: err.message });
    }
  }
  return results;
}

export {
  startExecution,
  resumeExecution,
  resumeByWaitToken,
  executeSingleNode,
  listDagExecutions,
  getDagExecutionDetail,
  replayExecutionFromNode,
  processDueWaitExecutions,
  processDueCronTriggers,
  loadPinnedVersionGraph,
  findMatchingEdge,
  getNodeDefinition,
  toMysqlUtcDatetime
};

export default {
  startExecution,
  resumeExecution,
  resumeByWaitToken,
  executeSingleNode,
  listDagExecutions,
  getDagExecutionDetail,
  replayExecutionFromNode,
  processDueWaitExecutions,
  processDueCronTriggers,
  loadPinnedVersionGraph,
  findMatchingEdge,
  getNodeDefinition,
  toMysqlUtcDatetime
};