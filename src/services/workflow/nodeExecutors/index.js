const triggerExecutor = require('./triggerExecutor');
const messageExecutor = require('./messageExecutor');
const templateExecutor = require('./templateExecutor');
const whatsappFlowExecutor = require('./whatsappFlowExecutor');
const intakeExecutor = require('./intakeExecutor');
const conditionExecutor = require('./conditionExecutor');
const variableExecutor = require('./variableExecutor');
const delayExecutor = require('./delayExecutor');
const crmUpsertExecutor = require('./crmUpsertExecutor');
const catalogBookingExecutor = require('./catalogBookingExecutor');
const webhookExecutor = require('./webhookExecutor');
const handoffExecutor = require('./handoffExecutor');
const endExecutor = require('./endExecutor');
const aiReplyExecutor = require('./aiReplyExecutor');
const catalogBrowserExecutor = require('./catalogBrowserExecutor');
const addonQuoteExecutor = require('./addonQuoteExecutor');
const aiHybridExecutor = require('./aiHybridExecutor');
const masterPickerExecutor = require('./masterPickerExecutor');
const inappBridgeExecutor = require('./inappBridgeExecutor');
const subflowExecutor = require('./subflowExecutor');
const ctaUrlExecutor = require('./ctaUrlExecutor');

const EXECUTORS = {
  // Triggers
  TRIGGER_WHATSAPP: triggerExecutor,
  TRIGGER_EVENT: triggerExecutor,
  START: triggerExecutor,

  // Messaging & Browsing
  SEND_MESSAGE: messageExecutor,
  MESSAGE: messageExecutor,
  CTA_URL: ctaUrlExecutor,
  SEND_CTA_URL: ctaUrlExecutor,
  BUTTON_MENU: messageExecutor,
  INTERACTIVE_MENU: messageExecutor,
  SELECTION: messageExecutor,
  CONFIRMATION: messageExecutor,
  PAYMENT: messageExecutor,
  SEND_TEMPLATE: templateExecutor,
  SEND_WHATSAPP_FLOW: whatsappFlowExecutor,
  AI_KNOWLEDGE_REPLY: aiReplyExecutor,
  AI_REPLY: aiReplyExecutor,
  AI_HYBRID_ASSIST: aiHybridExecutor,
  CATALOG_BROWSER: catalogBrowserExecutor,
  ADDON_UPSELL_AND_QUOTE: addonQuoteExecutor,
  MASTER_PICKER: masterPickerExecutor,
  DYNAMIC_MASTER_SELECTION: masterPickerExecutor,
  OPEN_INAPP_EXPERIENCE: inappBridgeExecutor,
  INAPP_BRIDGE: inappBridgeExecutor,
  INTERACTIVE_APP: inappBridgeExecutor,

  // Intake
  ASK_INPUT: intakeExecutor,
  COLLECT_INPUT: intakeExecutor,
  SCHEMA_INPUT: intakeExecutor,
  INPUT_COLLECTION: intakeExecutor,
  QUESTION: intakeExecutor,

  // Logic & Routing
  CONDITION: conditionExecutor,
  SET_VARIABLE: variableExecutor,
  CALL_SUBFLOW: subflowExecutor,
  SUBFLOW: subflowExecutor,

  // Timing
  WAIT_DELAY: delayExecutor,
  DELAY: delayExecutor,

  // Actions & Integrations
  CRM_UPSERT: crmUpsertExecutor,
  CRM_CREATE_OR_UPDATE_RECORD: crmUpsertExecutor,
  CATALOG_BOOKING: catalogBookingExecutor,
  BUSINESS_ACTION: catalogBookingExecutor,
  TRANSACTION: catalogBookingExecutor,
  BOOKING: catalogBookingExecutor,
  QUOTATION: catalogBookingExecutor,
  HTTP_WEBHOOK: webhookExecutor,
  API_INTEGRATION: webhookExecutor,
  ACTION_API: webhookExecutor,
  API_ACTION: webhookExecutor,

  // Terminal
  HUMAN_HANDOFF: handoffExecutor,
  AGENT_HANDOFF: handoffExecutor,
  HANDOFF: handoffExecutor,
  END: endExecutor
};

/**
 * Returns the executor for a given node type.
 * Falls back to messageExecutor or generic continuation if unknown.
 */
function getNodeExecutor(nodeType) {
  const type = String(nodeType || '').trim().toUpperCase();
  if (Object.prototype.hasOwnProperty.call(EXECUTORS, type)) {
    return EXECUTORS[type];
  }
  // Fallback to canonical Phase 1 declarative nodeRegistry (lazy require avoids circular load)
  try {
    const { getNodeDefinition } = require('../../../workflows/nodeRegistry');
    const def = getNodeDefinition(type);
    if (def) {
      return {
        async execute(node, context = {}) {
          const { buildExecutionEnvelope, sanitizeNodeKey } = require('../../../workflows/expressionEngine');
          const config = { ...(node.data || {}), ...(node.config || {}) };
          const envelope = context.envelope || buildExecutionEnvelope({
            trigger: context.trigger || {
              text: context.userInput || '',
              payload: context.userPayload || null,
              phone: context.session?.sender_phone || ''
            },
            nodeOutputs: context.nodeOutputs || {},
            vars: context.session || context.variableContext || {},
            tenant: context.tenant || { id: context.tenantId || 1 },
            legacyContext: context.variableContext || context.session || {}
          });
          const res = await def.execute({
            ...context,
            nodeId: node.id,
            nodeKey: config.nodeKey || sanitizeNodeKey(node.title, node.id),
            envelope
          }, context.inputData || {}, config);

          return {
            action: res.wait?.waitType === 'DELAY'
              ? 'DELAY_SCHEDULED'
              : res.wait?.waitType === 'WAIT_FOR_REPLY'
                ? 'WAIT_FOR_INPUT'
                : 'CONTINUE',
            nextHandle: res.outputPort === 'main' ? 'default' : res.outputPort,
            updatedData: res.varsPatch || (typeof res.data === 'object' ? res.data : {}),
            replyMessages: res.data?.replyMessages || res.replyMessages || [],
            replyInteractive: res.data?.replyInteractive || null,
            traceNote: `Executed [${def.type}] -> port:${res.outputPort}`,
            dagResult: res
          };
        }
      };
    }
  } catch (_) {}

  const error = new Error(`Unsupported workflow node type: ${type || '(empty)'}`);
  error.code = 'UNSUPPORTED_WORKFLOW_NODE';
  throw error;
}

function registerNodeExecutor(nodeType, executor) {
  const type = String(nodeType || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(type)) throw new TypeError('Invalid node type');
  if (!executor || typeof executor.execute !== 'function') throw new TypeError('Invalid executor');
  if (Object.prototype.hasOwnProperty.call(EXECUTORS, type)) throw new Error('Already registered');
  EXECUTORS[type] = executor;
  return type;
}

module.exports = {
  EXECUTORS,
  getNodeExecutor,
  registerNodeExecutor
};
