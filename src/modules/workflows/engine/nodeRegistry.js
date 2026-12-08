/**
 * Declarative Unified Node Registry (src/workflows/nodeRegistry.js)
 * Single plugin contract across DAG execution, legacy WhatsApp conversations, and Flow Studio Inspector:
 *   { type, label, category, inputs[], outputs[], propertiesSchema[], execute(ctx, inputData, nodeConfig) }
 */

import { CORE_NODES } from "./nodes/coreNodes.js";
import { ECOM_NODES } from "./nodes/ecomNodes.js";
import { sanitizeEnvelopeValue } from "./expressionEngine.js";
import triggerExecutor from "../services/workflow/nodeExecutors/triggerExecutor.js";
import messageExecutor from "../services/workflow/nodeExecutors/messageExecutor.js";
import templateExecutor from "../services/workflow/nodeExecutors/templateExecutor.js";
import whatsappFlowExecutor from "../services/workflow/nodeExecutors/whatsappFlowExecutor.js";
import intakeExecutor from "../services/workflow/nodeExecutors/intakeExecutor.js";
import conditionExecutor from "../services/workflow/nodeExecutors/conditionExecutor.js";
import variableExecutor from "../services/workflow/nodeExecutors/variableExecutor.js";
import crmUpsertExecutor from "../services/workflow/nodeExecutors/crmUpsertExecutor.js";
import catalogBookingExecutor from "../services/workflow/nodeExecutors/catalogBookingExecutor.js";
import webhookExecutor from "../services/workflow/nodeExecutors/webhookExecutor.js";
import handoffExecutor from "../services/workflow/nodeExecutors/handoffExecutor.js";
import endExecutor from "../services/workflow/nodeExecutors/endExecutor.js";
import catalogBrowserExecutor from "../services/workflow/nodeExecutors/catalogBrowserExecutor.js";
import addonQuoteExecutor from "../services/workflow/nodeExecutors/addonQuoteExecutor.js";
import masterPickerExecutor from "../services/workflow/nodeExecutors/masterPickerExecutor.js";
import inappBridgeExecutor from "../services/workflow/nodeExecutors/inappBridgeExecutor.js";
import ctaUrlExecutor from "../services/workflow/nodeExecutors/ctaUrlExecutor.js";

const REGISTRY = new Map();

/**
 * Normalizes legacy executor outputs ({ action, nextHandle, updatedData, replyMessages, ... })
 * into the unified DAG node execution result shape { outputPort, data, ... }.
 */
function adaptLegacyExecutor(legacyExecutor, defaultMeta = {}) {
  return {
    type: defaultMeta.type,
    label: defaultMeta.label || defaultMeta.type,
    category: defaultMeta.category || "ACTION",
    inputs: defaultMeta.inputs || ["main"],
    outputs: defaultMeta.outputs || ["main", "error"],
    propertiesSchema: defaultMeta.propertiesSchema || [],
    legacyExecutor,
    async execute(ctx = {}, inputData = {}, nodeConfig = {}) {
      const legacyNode = ctx.rawNode || {
        id: ctx.nodeId || "node",
        type: defaultMeta.type,
        title: defaultMeta.label || defaultMeta.type,
        config: nodeConfig,
        data: nodeConfig
      };
      const legacyCtx = ctx.legacyContext || {
        tenantId: ctx.tenantId || 1,
        flowId: ctx.flowId,
        session: ctx.session || {},
        variableContext: ctx.variableContext || ctx.envelope || {},
        userInput: ctx.userInput ?? ctx.envelope?.$trigger?.text ?? "",
        userPayload: ctx.userPayload ?? ctx.envelope?.$trigger?.payload ?? null,
        isWaitingForThisNode: Boolean(ctx.isWaitingForThisNode),
        dryRun: Boolean(ctx.isSimulation),
        isSimulation: Boolean(ctx.isSimulation),
        phoneNumberId: ctx.phoneNumberId || null
      };

      const res = await legacyExecutor.execute(legacyNode, legacyCtx);
      const outputPort = res?.nextHandle && res.nextHandle !== "default"
        ? String(res.nextHandle)
        : "main";

      let wait = null;
      if (res?.action === "WAIT_FOR_INPUT") {
        wait = { waitType: "WAIT_FOR_REPLY" };
      } else if (res?.action === "DELAY_SCHEDULED") {
        wait = { waitType: "DELAY", waitUntil: res.runAt || null };
      }

      return {
        outputPort,
        data: sanitizeEnvelopeValue({
          ...(res?.updatedData || {}),
          replyMessages: res?.replyMessages || [],
          replyInteractive: res?.replyInteractive || null,
          traceNote: res?.traceNote || null,
          legacyAction: res?.action || "CONTINUE"
        }),
        varsPatch: res?.updatedData ? sanitizeEnvelopeValue(res.updatedData) : undefined,
        wait,
        terminal: res?.action === "END" || res?.action === "HANDOFF",
        legacyResult: res
      };
    }
  };
}

function registerNodeDefinition(def, aliases = []) {
  if (!def || !def.type || typeof def.execute !== "function") {
    throw new TypeError("Node definition must include 'type' and 'execute(ctx, inputData, nodeConfig)'");
  }
  const canonicalType = String(def.type).trim().toUpperCase();
  const normalized = {
    type: canonicalType,
    label: def.label || canonicalType,
    category: def.category || "ACTION",
    inputs: Array.isArray(def.inputs) ? def.inputs : ["main"],
    outputs: Array.isArray(def.outputs) ? def.outputs : ["main", "error"],
    propertiesSchema: Array.isArray(def.propertiesSchema) ? def.propertiesSchema : [],
    execute: def.execute,
    legacyExecutor: def.legacyExecutor || null
  };

  REGISTRY.set(canonicalType, normalized);
  for (const alias of aliases) {
    const cleanAlias = String(alias || "").trim().toUpperCase();
    if (cleanAlias) REGISTRY.set(cleanAlias, normalized);
  }
  return normalized;
}

let initialized = false;
function ensureInitialized() {
  if (initialized) return;
  initialized = true;

  // 1. Register all Universal Core Nodes first
  for (const coreDef of CORE_NODES) {
    const extraAliases =
      coreDef.type === "WAIT_DELAY"
        ? ["DELAY"]
        : coreDef.type === "SUB_FLOW"
          ? ["CALL_SUBFLOW", "SUBFLOW"]
          : [];
    registerNodeDefinition(coreDef, extraAliases);
  }

  // 1b. Register Dedicated E-Commerce Store Nodes
  for (const ecomDef of ECOM_NODES) {
    registerNodeDefinition(ecomDef);
  }

  // 2. Wrap all existing legacy SARVYA node executors cleanly inside the unified contract (imported at top)

  const legacyRegistrations = [
    [
      { type: "TRIGGER_WHATSAPP", label: "WhatsApp Trigger", category: "TRIGGER", inputs: [], outputs: ["main"] },
      triggerExecutor,
      ["START"]
    ],
    [
      { type: "MESSAGE", label: "WhatsApp Message", category: "CHANNEL", inputs: ["main"], outputs: ["main", "error"] },
      messageExecutor,
      ["SEND_MESSAGE", "BUTTON_MENU", "INTERACTIVE_MENU", "SELECTION", "CONFIRMATION", "PAYMENT"]
    ],
    [
      { type: "CTA_URL", label: "CTA URL Button", category: "CHANNEL", inputs: ["main"], outputs: ["main", "error"] },
      ctaUrlExecutor,
      ["SEND_CTA_URL"]
    ],
    [
      { type: "OPEN_INAPP_EXPERIENCE", label: "Survya Studio (/x/)", category: "CHANNEL", inputs: ["main"], outputs: ["main", "error"] },
      inappBridgeExecutor,
      ["IN-APP /X/", "INAPP_BRIDGE", "INTERACTIVE_APP"]
    ],
    [
      { type: "META_FLOW", label: "WhatsApp Meta Flow Form", category: "CHANNEL", inputs: ["main"], outputs: ["submitted", "error"] },
      whatsappFlowExecutor,
      ["SEND_WHATSAPP_FLOW"]
    ],
    [
      { type: "CATALOG", label: "Catalog Browser", category: "ACTION", inputs: ["main"], outputs: ["main", "error"] },
      catalogBrowserExecutor,
      ["CATALOG_BROWSER"]
    ],
    [
      { type: "PRICING", label: "Add-on Upsell & Quote", category: "ACTION", inputs: ["main"], outputs: ["main", "error"] },
      addonQuoteExecutor,
      ["ADDON_UPSELL_AND_QUOTE"]
    ],
    [
      { type: "CATALOG_BOOKING", label: "Quotation & Booking", category: "ACTION", inputs: ["main"], outputs: ["main", "error"] },
      catalogBookingExecutor,
      ["BUSINESS_ACTION", "TRANSACTION", "BOOKING", "QUOTATION"]
    ],
    [
      { type: "HANDOFF", label: "Human Handoff", category: "ACTION", inputs: ["main"], outputs: [] },
      handoffExecutor,
      ["HUMAN_HANDOFF", "AGENT_HANDOFF"]
    ],
    [
      { type: "ASK_INPUT", label: "Ask Customer Input", category: "CHANNEL", inputs: ["main"], outputs: ["main", "error"] },
      intakeExecutor,
      ["COLLECT_INPUT", "SCHEMA_INPUT", "INPUT_COLLECTION", "QUESTION"]
    ],
    [
      { type: "CONDITION", label: "Legacy Condition", category: "LOGIC", inputs: ["main"], outputs: ["true", "false"] },
      conditionExecutor,
      []
    ],
    [
      { type: "SET_VARIABLE", label: "Set Variable", category: "LOGIC", inputs: ["main"], outputs: ["main"] },
      variableExecutor,
      []
    ],
    [
      { type: "CRM_UPSERT", label: "CRM Upsert Lead", category: "ACTION", inputs: ["main"], outputs: ["main", "error"] },
      crmUpsertExecutor,
      ["CRM_CREATE_OR_UPDATE_RECORD"]
    ],
    [
      { type: "SEND_TEMPLATE", label: "WhatsApp Template", category: "CHANNEL", inputs: ["main"], outputs: ["main", "error"] },
      templateExecutor,
      []
    ],
    [
      { type: "MASTER_PICKER", label: "Master Option Picker", category: "ACTION", inputs: ["main"], outputs: ["main", "error"] },
      masterPickerExecutor,
      ["DYNAMIC_MASTER_SELECTION"]
    ],
    [
      { type: "HTTP_WEBHOOK", label: "Legacy HTTP Webhook", category: "INTEGRATION", inputs: ["main"], outputs: ["success", "failure", "error"] },
      webhookExecutor,
      ["API_INTEGRATION", "ACTION_API", "API_ACTION"]
    ],
    [
      { type: "END", label: "End Workflow", category: "ACTION", inputs: ["main"], outputs: [] },
      endExecutor,
      []
    ]
  ];

  for (const [meta, executor, aliases] of legacyRegistrations) {
    registerNodeDefinition(adaptLegacyExecutor(executor, meta), aliases);
  }
}

function getNodeDefinition(nodeType) {
  ensureInitialized();
  const key = String(nodeType || "").trim().toUpperCase();
  return REGISTRY.get(key) || null;
}

function listNodeDefinitions() {
  ensureInitialized();
  const seen = new Set();
  const defs = [];
  for (const def of REGISTRY.values()) {
    if (seen.has(def.type)) continue;
    seen.add(def.type);
    defs.push({
      type: def.type,
      label: def.label,
      category: def.category,
      inputs: def.inputs,
      outputs: def.outputs,
      propertiesSchema: def.propertiesSchema
    });
  }
  return defs;
}

/**
 * Executes any registered node using the unified plugin contract:
 *   execute(ctx, inputData, nodeConfig) => { outputPort, data, ... }
 */
async function executeRegistryNode(nodeType, ctx = {}, inputData = {}, nodeConfig = {}) {
  const def = getNodeDefinition(nodeType);
  if (!def) {
    const err = new Error(`Unsupported workflow node type: ${nodeType || "(empty)"}`);
    err.code = "UNSUPPORTED_WORKFLOW_NODE";
    throw err;
  }
  const result = await def.execute(ctx, inputData, nodeConfig);
  const outputPort = result && result.outputPort ? String(result.outputPort) : "main";
  return {
    outputPort,
    data: result?.data !== undefined ? result.data : {},
    varsPatch: result?.varsPatch,
    wait: result?.wait || null,
    subflowCall: result?.subflowCall || null,
    terminal: Boolean(result?.terminal),
    legacyResult: result?.legacyResult || null
  };
}

export {
  getNodeDefinition,
  listNodeDefinitions,
  registerNodeDefinition,
  executeRegistryNode,
  adaptLegacyExecutor
};

export default {
  getNodeDefinition,
  listNodeDefinitions,
  registerNodeDefinition,
  executeRegistryNode,
  adaptLegacyExecutor
};