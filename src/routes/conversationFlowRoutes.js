/**
 * Conversation Flow & Automation Studio API Routes
 * Endpoints for visual flows, versions, publication, templates, simulation, and analytics.
 */

const express = require("express");
const router = express.Router();
const flowController = require("../controllers/conversationFlowController");
const flowApprovalController = require("../controllers/flowApprovalController");
const { authenticateToken, requireWorkspaceAdmin } = require("../middleware/authMiddleware");

// =========================================================================
// AI FLOW ARCHITECT (PROMPT-TO-WORKFLOW & ITERATIVE REFINER)
// =========================================================================

// Live system capabilities introspector (rooms, catalog, CRM pipelines, templates, lines, AI status)
router.get(["/flows/ai/capabilities", "/ai/capabilities"], authenticateToken, requireWorkspaceAdmin, flowController.getAiCapabilities);

// 1-Click Prompt-to-Workflow Generator Grounded in Live System APIs
router.post(["/flows/ai-generate", "/flows/ai/generate", "/ai-generate", "/ai/generate"], authenticateToken, requireWorkspaceAdmin, flowController.generateFlowWithAi);

// Prompt-based conversational refiner
router.post(["/flows/:id(\\d+)/ai-refine", "/flows/ai/refine", "/flows/conversation-flows/:id(\\d+)/refine", "/:id(\\d+)/ai-refine", "/ai/refine"], authenticateToken, requireWorkspaceAdmin, flowController.refineFlowWithAi);

// Linear-time trigger conflict detection across lines & flows
router.get(["/flows/conflicts", "/flows/trigger-conflicts", "/conflicts", "/trigger-conflicts"], authenticateToken, requireWorkspaceAdmin, flowController.getTriggerConflicts);

// Direct WhatsApp Business Phone Line Assignment
router.patch(["/flows/conversation-flows/:id(\\d+)/assign-line", "/:id(\\d+)/assign-line"], authenticateToken, requireWorkspaceAdmin, flowController.assignFlowToLine);
router.post(["/flows/conversation-flows/:id(\\d+)/assign-line", "/:id(\\d+)/assign-line"], authenticateToken, requireWorkspaceAdmin, flowController.assignFlowToLine);

// Set Default Active Flow
router.post(["/flows/conversation-flows/:id(\\d+)/set-default", "/:id(\\d+)/set-default"], authenticateToken, requireWorkspaceAdmin, flowController.setDefaultFlow);
router.patch(["/flows/conversation-flows/:id(\\d+)/set-default", "/:id(\\d+)/set-default"], authenticateToken, requireWorkspaceAdmin, flowController.setDefaultFlow);

// =========================================================================
// CONVERSATION FLOWS (STUDIO BUILDER & LIFECYCLE)
// =========================================================================

// List flows (Tenant-scoped)
router.get(["/flows/conversation-flows", "/conversation-flows"], authenticateToken, flowController.listFlows);

// Create flow (Tenant-scoped)
router.post(["/flows/conversation-flows", "/conversation-flows"], authenticateToken, flowController.createFlow);

// In-Memory Test Simulator (zero dispatch, zero live charges)
router.post(["/flows/conversation-flows/simulate", "/simulate"], authenticateToken, flowController.simulateTurn);

// Reusable Message Templates
router.get(["/flows/message-templates", "/message-templates"], authenticateToken, flowController.listMessageTemplates);
router.post(["/flows/message-templates", "/message-templates"], authenticateToken, flowController.saveMessageTemplate);
router.delete(["/flows/message-templates/:id", "/message-templates/:id"], authenticateToken, flowController.deleteMessageTemplate);

// Starter Journey Templates
router.get(["/flows/conversation-templates", "/conversation-templates"], authenticateToken, flowController.listTemplates);
router.post(["/flows/conversation-templates", "/conversation-templates"], authenticateToken, flowController.createTemplate);
router.post(["/flows/conversation-templates/:slug/clone", "/conversation-templates/:slug/clone"], authenticateToken, flowController.cloneTemplate);

// Single Flow Operations
// Approval checkpoints are administrative, auditable gates for AI-generated flows.
router.get(["/flows/conversation-flows/:id(\\d+)/approvals", "/conversation-flows/:id(\\d+)/approvals", "/:id(\\d+)/approvals"], authenticateToken, flowApprovalController.getFlowApprovals);
router.post(["/flows/conversation-flows/:id(\\d+)/approvals/request", "/conversation-flows/:id(\\d+)/approvals/request", "/:id(\\d+)/approvals/request"], authenticateToken, flowApprovalController.requestFlowApproval);
router.post(["/flows/conversation-flows/:id(\\d+)/approvals/decision", "/conversation-flows/:id(\\d+)/approvals/decision", "/:id(\\d+)/approvals/decision"], authenticateToken, requireWorkspaceAdmin, flowApprovalController.decideFlowApproval);
router.get(["/flows/conversation-flows/:id(\\d+)", "/conversation-flows/:id(\\d+)", "/:id(\\d+)"], authenticateToken, flowController.getFlowById);
router.put(["/flows/conversation-flows/:id(\\d+)", "/conversation-flows/:id(\\d+)", "/:id(\\d+)"], authenticateToken, flowController.updateFlow);
router.post(["/flows/conversation-flows/:id(\\d+)/duplicate", "/conversation-flows/:id(\\d+)/duplicate", "/:id(\\d+)/duplicate"], authenticateToken, flowController.duplicateFlow);
router.post(["/flows/conversation-flows/:id(\\d+)/draft", "/conversation-flows/:id(\\d+)/draft", "/:id(\\d+)/draft"], authenticateToken, flowController.saveFlowDraft);
router.post(["/flows/conversation-flows/:id(\\d+)/validate", "/conversation-flows/:id(\\d+)/validate", "/:id(\\d+)/validate"], authenticateToken, flowController.validateFlow);
router.post(["/flows/conversation-flows/:id(\\d+)/publish", "/conversation-flows/:id(\\d+)/publish", "/:id(\\d+)/publish"], authenticateToken, requireWorkspaceAdmin, flowController.publishFlow);
router.post(["/flows/conversation-flows/:id(\\d+)/unpublish", "/conversation-flows/:id(\\d+)/unpublish", "/:id(\\d+)/unpublish"], authenticateToken, requireWorkspaceAdmin, flowController.unpublishFlow);
router.post(["/flows/conversation-flows/:id(\\d+)/pause", "/conversation-flows/:id(\\d+)/pause", "/:id(\\d+)/pause"], authenticateToken, requireWorkspaceAdmin, flowController.pauseFlow);
router.post(["/flows/conversation-flows/:id(\\d+)/archive", "/conversation-flows/:id(\\d+)/archive", "/:id(\\d+)/archive"], authenticateToken, requireWorkspaceAdmin, flowController.archiveFlow);
router.delete(["/flows/conversation-flows/:id(\\d+)", "/conversation-flows/:id(\\d+)", "/:id(\\d+)"], authenticateToken, requireWorkspaceAdmin, flowController.deleteFlow);
router.post(["/flows/conversation-flows/:id(\\d+)/delete", "/conversation-flows/:id(\\d+)", "/:id(\\d+)/delete"], authenticateToken, requireWorkspaceAdmin, flowController.deleteFlow);
router.post(["/flows/conversation-flows/:id(\\d+)/rollback", "/conversation-flows/:id(\\d+)/rollback", "/:id(\\d+)/rollback"], authenticateToken, requireWorkspaceAdmin, flowController.rollbackFlow);
router.get(["/flows/conversation-flows/:id(\\d+)/versions", "/conversation-flows/:id(\\d+)/versions", "/:id(\\d+)/versions"], authenticateToken, flowController.listVersions);
router.get(["/flows/conversation-flows/:id(\\d+)/analytics", "/conversation-flows/:id(\\d+)/analytics", "/:id(\\d+)/analytics"], authenticateToken, flowController.getFlowAnalytics);
router.get(["/flows/conversation-flows/:id(\\d+)/ai-optimize", "/conversation-flows/:id(\\d+)/ai-optimize", "/:id(\\d+)/ai-optimize"], authenticateToken, requireWorkspaceAdmin, flowController.getAiOptimizationRecommendations);
router.post(["/flows/conversation-flows/:id(\\d+)/ai-optimize", "/conversation-flows/:id(\\d+)/ai-optimize", "/:id(\\d+)/ai-optimize"], authenticateToken, requireWorkspaceAdmin, flowController.getAiOptimizationRecommendations);
router.post(["/flows/conversation-flows/:id(\\d+)/ai-optimize/apply", "/conversation-flows/:id(\\d+)/ai-optimize/apply", "/:id(\\d+)/ai-optimize/apply"], authenticateToken, requireWorkspaceAdmin, flowController.applyAiOptimization);
router.get(["/flows/conversation-flows/:id(\\d+)/executions", "/conversation-flows/:id(\\d+)/executions", "/:id(\\d+)/executions"], authenticateToken, flowController.listFlowExecutions);

// Global Settings (Navigation, Root Menu, Fallback)
router.get(["/flows/global-settings", "/global-settings"], authenticateToken, flowController.getGlobalSettings);
router.put(["/flows/global-settings", "/global-settings"], authenticateToken, requireWorkspaceAdmin, flowController.updateGlobalSettings);

// Live Sessions Monitor & Audit Trace
router.get(["/flows/sessions", "/flows/executions", "/sessions", "/executions"], authenticateToken, flowController.listSessions);
router.get(["/flows/sessions/:id/events", "/flows/executions/:id", "/sessions/:id/events", "/executions/:id", "/sessions/:id"], authenticateToken, flowController.getSessionEvents);
router.post(["/flows/sessions/:id/reset", "/sessions/:id/reset"], authenticateToken, requireWorkspaceAdmin, flowController.resetSession);

// Phase 1-4 n8n DAG Node Registry, Single-Node Testing & Visual Execution Debugger
router.get(["/flows/node-registry", "/node-registry"], authenticateToken, flowController.getNodeRegistry);
router.post(["/flows/:id(\\d+)/nodes/test", "/flows/conversation-flows/:id(\\d+)/nodes/test", "/:id(\\d+)/nodes/test", "/nodes/test"], authenticateToken, flowController.testWorkflowNode);
router.get(["/flows/dag-executions", "/dag-executions"], authenticateToken, flowController.listDagExecutions);
router.get(["/flows/dag-executions/:executionId(\\d+)", "/dag-executions/:executionId(\\d+)"], authenticateToken, flowController.getDagExecutionDetail);
router.post(["/flows/dag-executions/:executionId(\\d+)/replay", "/dag-executions/:executionId(\\d+)/replay"], authenticateToken, requireWorkspaceAdmin, flowController.replayDagExecution);

module.exports = router;
