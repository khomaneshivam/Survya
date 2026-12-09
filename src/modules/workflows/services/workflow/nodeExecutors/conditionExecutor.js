import { evaluateRules, evaluateSingleRule, getPath } from "../expressionEvaluator.js";

function resolveConditionValue(evalContext, varName) {
  if (!varName) return undefined;
  let val = getPath(evalContext, varName);
  if (val !== undefined) return val;
  if (evalContext?.$trigger?.answers) {
    val = getPath(evalContext.$trigger.answers, varName);
    if (val !== undefined) return val;
  }
  if (evalContext?.$trigger?.attribution) {
    val = getPath(evalContext.$trigger.attribution, varName);
    if (val !== undefined) return val;
  }
  if (evalContext?.$trigger?.contact) {
    val = getPath(evalContext.$trigger.contact, varName);
    if (val !== undefined) return val;
  }
  return undefined;
}

/**
 * 6. Condition & Branching Node Executor (CONDITION)
 */
async function execute(node, context) {
  const { session = {}, variableContext } = context;
  const config = { ...(node.data || {}), ...(node.config || {}) };
  const evalContext = variableContext || session;

  const rules = Array.isArray(config.rules) ? config.rules : [];
  const hasTargetNodeIds = rules.some(r => r.targetNodeId);

  // If rules specify explicit targetNodeIds (graph branch routing)
  if (hasTargetNodeIds || config.defaultTargetNodeId) {
    for (const rule of rules) {
      const varName = rule.variable || rule.left || config.variable;
      const actualVal = resolveConditionValue(evalContext, varName);
      if (rule.targetNodeId && evaluateSingleRule(actualVal, rule.operator || 'equals', rule.value)) {
        return {
          action: 'CONTINUE',
          targetNodeId: rule.targetNodeId,
          nextHandle: rule.targetNodeId,
          traceNote: `Condition matched rule: ${varName} ${rule.operator || 'equals'} ${rule.value} -> ${rule.targetNodeId}`
        };
      }
    }
    if (config.defaultTargetNodeId) {
      return {
        action: 'CONTINUE',
        targetNodeId: config.defaultTargetNodeId,
        nextHandle: config.defaultTargetNodeId,
        traceNote: `Condition using default target -> ${config.defaultTargetNodeId}`
      };
    }
  }

  // Standard boolean handle evaluation (true/false edges)
  const matchMode = config.matchMode || config.conditionMatch || 'ALL';
  let passes = false;

  if (rules.length > 0) {
    const mappedRules = rules.map((r) => ({
      ...r,
      variable: r.variable || r.left
    }));
    const evalCtxWithAliases = {
      ...evalContext,
      ...(evalContext?.$trigger?.answers || {}),
      ...(evalContext?.$trigger?.attribution || {}),
      ...(evalContext?.$trigger?.contact?.tags ? { tags: evalContext.$trigger.contact.tags } : {})
    };
    passes = evaluateRules(mappedRules, matchMode, evalCtxWithAliases);
  } else if (config.variable) {
    // Legacy single rule fallback
    const val = resolveConditionValue(evalContext, config.variable);
    passes = evaluateSingleRule(val, config.operator || 'eq', config.value);
  } else {
    passes = true;
  }

  const handle = passes ? 'true' : 'false';
  return {
    action: 'CONTINUE',
    nextHandle: handle,
    traceNote: `Condition evaluated to ${passes ? 'TRUE ✅' : 'FALSE ❌'} [Routing handle: ${handle}]`
  };
}

export {
  execute
};

export default {
  execute
};