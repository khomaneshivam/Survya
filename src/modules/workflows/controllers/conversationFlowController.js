/**
 * Conversation Flow Controller
 * Handles HTTP requests for the Conversation Flow & Automation Studio
 */

import flowService from "../services/conversationFlowService.js";
import flowEngine from "../services/conversationFlowEngine.js";
import flowGlobalSettingsService from "../services/flowGlobalSettingsService.js";
import aiFlowGenerator from "../services/workflow/aiFlowGeneratorService.js";
import flowAnalyticsService from "../services/workflow/flowAnalyticsService.js";
import workflowTriggerService from "../services/workflow/workflowTriggerService.js";
import { listNodeDefinitions } from "../engine/nodeRegistry.js";
import dagEngine from "../engine/dagEngine.js";
import { db, writeAuditLog } from "../../../shared/index.js";

function requireEnabledAiFlowBuilder(res) {
  try {
    // The service owns the persisted setting lookup. The fallback preserves
    // compatibility with isolated controller tests that stub the generator.
    if (typeof aiFlowGenerator.isAiFlowBuilderEnabled !== "function" || aiFlowGenerator.isAiFlowBuilderEnabled()) {
      return true;
    }
  } catch (_) {
    // Fail closed if the setting cannot be read.
  }

  res.status(403).json({
    success: false,
    error: "AI Flow Builder is disabled. An administrator must enable it in AI Flow Builder Setup before generating or refining flows."
  });
  return false;
}

async function getAiCapabilities(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const propertyId = req.query.propertyId || 1;
    const data = aiFlowGenerator.getAiCapabilities(tenantId, propertyId);
    return res.json(data);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function generateFlowWithAi(req, res) {
  try {
    if (!requireEnabledAiFlowBuilder(res)) return;
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const { prompt, propertyId, phoneNumberId } = req.body;

    const result = await aiFlowGenerator.generateFlowFromPrompt({
      prompt,
      tenantId,
      propertyId: propertyId || 1,
      phoneNumberId,
      // Client input may never auto-publish a generated flow.
      autoPublish: false,
      user
    });

    return res.status(201).json(result);
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function refineFlowWithAi(req, res) {
  try {
    if (!requireEnabledAiFlowBuilder(res)) return;
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const flowId = req.params.id || req.body.flowId;
    const { prompt } = req.body;

    const result = await aiFlowGenerator.refineFlowWithAi({
      flowId,
      prompt,
      tenantId,
      user
    });

    return res.json(result);
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function getTriggerConflicts(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    // workflowTriggerService imported at module top
    const result = workflowTriggerService.detectTriggerConflicts(tenantId);
    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function assignFlowToLine(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const flowId = req.params.id;
    const { phoneNumberId } = req.body;

    const result = flowService.assignFlowToLine(flowId, phoneNumberId, user, tenantId);
    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function setDefaultFlow(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const flowId = req.params.id;

    const result = flowService.setDefaultFlow(flowId, user, tenantId);
    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function listFlows(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const { propertyId, status, category, search, page, limit } = req.query;
    const data = flowService.listFlows(tenantId, { propertyId, status, category, search, page, limit });
    return res.json({ success: true, ...data });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function getFlowById(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const flowId = req.params.id;
    const data = flowService.getFlowById(flowId, tenantId);
    return res.json({ success: true, ...data });
  } catch (err) {
    return res.status(404).json({ success: false, error: err.message });
  }
}

async function createFlow(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const result = flowService.createFlow({ ...req.body, tenant_id: tenantId }, user);
    writeAuditLog(db, {
      tenantId,
      actorUserId: user.id,
      action: "WORKFLOW_CREATED",
      entityType: "FLOW",
      entityId: String(result.flow?.id || ""),
      metadata: { name: result.flow?.name },
      ipAddress: req.ip || null
    });
    return res.status(201).json({
      success: true,
      flow: result.flow,
      draftVersion: result.draftVersion,
      publishedVersion: result.publishedVersion
    });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function updateFlow(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const flowId = req.params.id;
    const data = flowService.updateFlow(flowId, req.body, user, tenantId);
    writeAuditLog(db, {
      tenantId,
      actorUserId: user.id,
      action: "WORKFLOW_UPDATED",
      entityType: "FLOW",
      entityId: String(flowId),
      metadata: { name: req.body?.name },
      ipAddress: req.ip || null
    });
    return res.json({ success: true, ...data });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function saveFlowDraft(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const flowId = req.params.id;
    const data = flowService.saveFlowDraft(flowId, req.body, user, tenantId);
    writeAuditLog(db, {
      tenantId,
      actorUserId: user.id,
      action: "WORKFLOW_DRAFT_SAVED",
      entityType: "FLOW",
      entityId: String(flowId),
      metadata: { nodeCount: Array.isArray(req.body?.nodes) ? req.body.nodes.length : undefined },
      ipAddress: req.ip || null
    });
    return res.json({ success: true, message: "Flow draft saved successfully", ...data });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function validateFlow(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const flowId = req.params.id;
    const report = flowService.validateFlow(flowId, tenantId);
    return res.json({ success: true, report });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function publishFlow(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const flowId = req.params.id;
    const data = flowService.publishFlow(flowId, user, tenantId);
    writeAuditLog(db, {
      tenantId,
      actorUserId: user.id,
      action: "WORKFLOW_PUBLISHED",
      entityType: "FLOW",
      entityId: String(flowId),
      metadata: { versionNumber: data?.version?.version_number },
      ipAddress: req.ip || null
    });
    return res.json({ success: true, message: "Flow published successfully", ...data });
  } catch (err) {
    return res.status(400).json({
      success: false,
      error: err.message,
      validationErrors: err.validationErrors || []
    });
  }
}

async function pauseFlow(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const flowId = req.params.id;
    const data = flowService.pauseFlow(flowId, user, tenantId);
    return res.json({ success: true, message: "Flow paused", ...data });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function unpublishFlow(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const flowId = req.params.id;
    const data = flowService.unpublishFlow(flowId, user, tenantId);
    return res.json({ success: true, message: "Flow unpublished and moved back to Draft", ...data });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function archiveFlow(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const flowId = req.params.id;
    const data = flowService.archiveFlow(flowId, user, tenantId);
    return res.json({ success: true, message: "Flow archived", ...data });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function deleteFlow(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const flowId = req.params.id;
    const result = flowService.deleteFlow(flowId, user, tenantId);
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function rollbackFlow(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const flowId = req.params.id;
    const { targetVersionNumber, immediatePublish = true } = req.body || {};
    if (!targetVersionNumber) {
      return res.status(400).json({ success: false, error: "targetVersionNumber is required." });
    }
    const data = flowService.rollbackFlow(flowId, Number(targetVersionNumber), user, tenantId, { immediatePublish });
    return res.json({ success: true, message: `Rolled back to version ${targetVersionNumber}`, ...data });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function listVersions(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const flowId = req.params.id;
    const versions = flowService.listVersions(flowId, tenantId);
    return res.json({ success: true, versions });
  } catch (err) {
    return res.status(404).json({ success: false, error: err.message });
  }
}

async function getFlowAnalytics(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const flowId = req.params.id;
    const days = req.query.days || 30;
    const legacyAnalytics = flowService.getFlowAnalytics(flowId, tenantId);
    let funnelAnalytics = null;
    try {
      funnelAnalytics = flowAnalyticsService.getFlowFunnelAnalytics(tenantId, flowId, days);
    } catch (_) {}

    return res.json({
      success: true,
      analytics: {
        ...legacyAnalytics,
        ...(funnelAnalytics || {}),
        funnel: funnelAnalytics
      }
    });
  } catch (err) {
    return res.status(404).json({ success: false, error: err.message });
  }
}

async function getAiOptimizationRecommendations(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const flowId = req.params.id;
    const result = aiFlowGenerator.optimizeFlow(tenantId, flowId);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function applyAiOptimization(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const flowId = req.params.id;
    const user = req.user || { id: "admin", name: "Administrator" };
    const { recommendationId, patch, patchType } = req.body;
    const result = aiFlowGenerator.applyOptimization(tenantId, flowId, {
      recommendationId,
      patch,
      patchType,
      user
    });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * In-memory test simulator endpoint (ZERO DISPATCH, ZERO CHARGE)
 */
async function simulateTurn(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const {
      senderPhone = "919876543210",
      userInput = "",
      userPayload = null,
      simulationState = null,
      flowOverride = null,
      propertyId = 1,
      fastForward = false
    } = req.body;

    if (!flowOverride || !Array.isArray(flowOverride.nodes) || !Array.isArray(flowOverride.transitions)) {
      return res.status(400).json({
        success: false,
        error: "Simulation requires an explicit draft graph. Published flow routing is not available in simulation mode."
      });
    }

    // A truthy state tells the engine to remain entirely in-memory on the
    // first turn too; it must never create or resume a production session.
    const isolatedSimulationState = simulationState || {
      currentNodeId: null,
      collectedData: {},
      nodes: flowOverride.nodes,
      transitions: flowOverride.transitions
    };

    const result = await flowEngine.processTurn({
      senderPhone,
      userInput,
      userPayload,
      context: {
        tenantId,
        propertyId,
        channel: "WHATSAPP",
        isSimulation: true,
        dryRun: true,
        simulationState: isolatedSimulationState,
        flowOverride,
        fastForward
      }
    });

    return res.json({ success: true, result });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function listTemplates(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const { industry, category } = req.query;
    const templates = flowService.listTemplates(industry, category, tenantId);
    return res.json({ success: true, templates });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function createTemplate(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const template = flowService.createTemplate(req.body, user, tenantId);
    return res.status(201).json({ success: true, template });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function cloneTemplate(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const { slug } = req.params;
    const result = flowService.createFlowFromTemplate(slug, req.body, user, tenantId);
    return res.status(201).json({
      success: true,
      flow: result.flow,
      draftVersion: result.draftVersion,
      publishedVersion: result.publishedVersion
    });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function listMessageTemplates(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const { propertyId } = req.query;
    const templates = flowService.listMessageTemplates(tenantId, propertyId);
    return res.json({ success: true, templates });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function saveMessageTemplate(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const tpl = flowService.saveMessageTemplate(req.body, user, tenantId);
    return res.json({ success: true, template: tpl });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function deleteMessageTemplate(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const { id } = req.params;
    const result = flowService.deleteMessageTemplate(id, tenantId);
    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function duplicateFlow(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const user = req.user || { id: "admin", name: "Administrator" };
    const flowId = req.params.id;
    const result = flowService.duplicateFlow(flowId, req.body, user, tenantId);
    return res.status(201).json({
      success: true,
      message: "Flow duplicated successfully",
      flow: result.flow,
      draftVersion: result.draftVersion,
      publishedVersion: result.publishedVersion
    });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function listFlowExecutions(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const flowId = req.params.id || req.query.flowId;
    const { status, phone, page, limit } = req.query;
    const data = flowService.listFlowExecutions(flowId, { status, phone, page, limit }, tenantId);
    return res.json({ success: true, ...data });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function getExecutionDetails(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const sessionId = req.params.sessionId;
    const data = flowService.getExecutionDetails(sessionId, tenantId);
    return res.json({ success: true, ...data });
  } catch (err) {
    return res.status(404).json({ success: false, error: err.message });
  }
}

async function getGlobalSettings(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const phoneNumberId = req.query.phoneNumberId || null;
    const settings = flowGlobalSettingsService.getSettings(tenantId, phoneNumberId);
    return res.json({ success: true, settings });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function updateGlobalSettings(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const phoneNumberId = req.body.phoneNumberId || req.query.phoneNumberId || null;
    const updated = flowGlobalSettingsService.updateSettings(tenantId, phoneNumberId, req.body);
    return res.json({ success: true, settings: updated });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function listSessions(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const { flowId, status, search, phone, page, limit } = req.query;
    const data = flowService.listFlowExecutions(flowId || null, { status, phone: phone || search, search, page, limit }, tenantId);
    return res.json({ success: true, ...data });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function getSessionEvents(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const sessionId = req.params.id;
    const data = flowService.getExecutionDetails(sessionId, tenantId);
    return res.json({ success: true, ...data });
  } catch (err) {
    return res.status(404).json({ success: false, error: err.message });
  }
}

async function resetSession(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const sessionId = req.params.id;
    const result = flowService.resetSession(sessionId, tenantId);
    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function getNodeRegistry(req, res) {
  try {
    // listNodeDefinitions imported at module top
    return res.json({ success: true, nodes: listNodeDefinitions() });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function testWorkflowNode(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const flowId = req.params.id ? Number(req.params.id) : null;
    const { node, inputData = {}, pinnedOutputs = {}, vars = {}, trigger = {} } = req.body || {};
    // dagEngine imported at module top
    const result = await dagEngine.executeSingleNode({
      tenantId,
      flowId,
      node,
      inputData,
      pinnedOutputs,
      vars,
      trigger
    });
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function listDagExecutions(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const { flowId, status, page, limit } = req.query || {};
    // dagEngine imported at module top
    const data = dagEngine.listDagExecutions(tenantId, { flowId, status, page, limit });
    return res.json({ success: true, ...data });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function getDagExecutionDetail(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const executionId = Number(req.params.executionId || req.params.id);
    // dagEngine imported at module top
    const data = dagEngine.getDagExecutionDetail(tenantId, executionId);
    return res.json({ success: true, ...data });
  } catch (err) {
    return res.status(404).json({ success: false, error: err.message });
  }
}

async function replayDagExecution(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const executionId = Number(req.params.executionId || req.params.id);
    const targetNodeId = req.body?.nodeId || null;
    // dagEngine imported at module top
    const result = await dagEngine.replayExecutionFromNode(tenantId, executionId, targetNodeId, {
      isSimulation: Boolean(req.body?.isSimulation)
    });
    return res.json({ success: result.status !== "FAILED", replayResult: result });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

export {
  listFlows,
  getFlowById,
  createFlow,
  updateFlow,
  duplicateFlow,
  saveFlowDraft,
  validateFlow,
  publishFlow,
  pauseFlow,
  unpublishFlow,
  archiveFlow,
  deleteFlow,
  rollbackFlow,
  listVersions,
  getFlowAnalytics,
  listFlowExecutions,
  getExecutionDetails,
  simulateTurn,
  listTemplates,
  createTemplate,
  cloneTemplate,
  listMessageTemplates,
  saveMessageTemplate,
  deleteMessageTemplate,
  getAiCapabilities,
  generateFlowWithAi,
  refineFlowWithAi,
  getTriggerConflicts,
  assignFlowToLine,
  setDefaultFlow,
  getAiOptimizationRecommendations,
  applyAiOptimization,
  getGlobalSettings,
  updateGlobalSettings,
  listSessions,
  getSessionEvents,
  resetSession,
  getNodeRegistry,
  testWorkflowNode,
  listDagExecutions,
  getDagExecutionDetail,
  replayDagExecution
};

export default {
  listFlows,
  getFlowById,
  createFlow,
  updateFlow,
  duplicateFlow,
  saveFlowDraft,
  validateFlow,
  publishFlow,
  pauseFlow,
  unpublishFlow,
  archiveFlow,
  deleteFlow,
  rollbackFlow,
  listVersions,
  getFlowAnalytics,
  listFlowExecutions,
  getExecutionDetails,
  simulateTurn,
  listTemplates,
  createTemplate,
  cloneTemplate,
  listMessageTemplates,
  saveMessageTemplate,
  deleteMessageTemplate,
  getAiCapabilities,
  generateFlowWithAi,
  refineFlowWithAi,
  getTriggerConflicts,
  assignFlowToLine,
  setDefaultFlow,
  getAiOptimizationRecommendations,
  applyAiOptimization,
  getGlobalSettings,
  updateGlobalSettings,
  listSessions,
  getSessionEvents,
  resetSession,
  getNodeRegistry,
  testWorkflowNode,
  listDagExecutions,
  getDagExecutionDetail,
  replayDagExecution
};