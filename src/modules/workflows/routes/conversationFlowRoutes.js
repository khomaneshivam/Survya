/**
 * Conversation Flow & Automation Studio API Routes
 * Endpoints for visual flows, versions, publication, templates, simulation, and analytics.
 */

import express from "express";
const router = express.Router();
import flowController from "../controllers/conversationFlowController.js";
import flowApprovalController from "../controllers/flowApprovalController.js";
import { authenticateToken, requireWorkspaceAdmin, requireTenantAccess, requirePermission, authorize, PERMISSIONS } from "../../../shared/index.js";

// =========================================================================
// AI FLOW ARCHITECT (PROMPT-TO-WORKFLOW & ITERATIVE REFINER)
// =========================================================================

// Live system capabilities introspector (rooms, catalog, CRM pipelines, templates, lines, AI status)
router.get(["/flows/ai/capabilities", "/ai/capabilities"], authenticateToken, requireTenantAccess, authorize("read", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.getAiCapabilities(req, res, next));

// 1-Click Prompt-to-Workflow Generator Grounded in Live System APIs
router.post(["/flows/ai-generate", "/flows/ai/generate", "/ai-generate", "/ai/generate"], authenticateToken, requireTenantAccess, authorize("create", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.generateFlowWithAi(req, res, next));

// Prompt-based conversational refiner
router.post(["/flows/:id(\\d+)/ai-refine", "/flows/ai/refine", "/flows/conversation-flows/:id(\\d+)/refine", "/:id(\\d+)/ai-refine", "/ai/refine"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.refineFlowWithAi(req, res, next));

// Linear-time trigger conflict detection across lines & flows
router.get(["/flows/conflicts", "/flows/trigger-conflicts", "/conflicts", "/trigger-conflicts"], authenticateToken, requireTenantAccess, authorize("read", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.getTriggerConflicts(req, res, next));

// Direct WhatsApp Business Phone Line Assignment
router.patch(["/flows/conversation-flows/:id(\\d+)/assign-line", "/:id(\\d+)/assign-line"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.assignFlowToLine(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/assign-line", "/:id(\\d+)/assign-line"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.assignFlowToLine(req, res, next));

// Set Default Active Flow
router.post(["/flows/conversation-flows/:id(\\d+)/set-default", "/:id(\\d+)/set-default"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.setDefaultFlow(req, res, next));
router.patch(["/flows/conversation-flows/:id(\\d+)/set-default", "/:id(\\d+)/set-default"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.setDefaultFlow(req, res, next));

// =========================================================================
// CONVERSATION FLOWS (STUDIO BUILDER & LIFECYCLE)
// =========================================================================

// List flows (Tenant-scoped)
router.get(["/flows/conversation-flows", "/conversation-flows"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.listFlows(req, res, next));

// Create flow (Tenant-scoped)
router.post(["/flows/conversation-flows", "/conversation-flows"], authenticateToken, requireTenantAccess, authorize("create", "flow"), requirePermission(PERMISSIONS.MANAGE_WORKFLOWS), (req, res, next) => flowController.createFlow(req, res, next));

// In-Memory Test Simulator (zero dispatch, zero live charges)
router.post(["/flows/conversation-flows/simulate", "/simulate"], authenticateToken, requireTenantAccess, authorize("update", "flow"), (req, res, next) => flowController.simulateTurn(req, res, next));

// Reusable Message Templates
router.get(["/flows/message-templates", "/message-templates"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.listMessageTemplates(req, res, next));
router.post(["/flows/message-templates", "/message-templates"], authenticateToken, requireTenantAccess, authorize("create", "flow"), (req, res, next) => flowController.saveMessageTemplate(req, res, next));
router.delete(["/flows/message-templates/:id", "/message-templates/:id"], authenticateToken, requireTenantAccess, authorize("delete", "flow"), (req, res, next) => flowController.deleteMessageTemplate(req, res, next));

// Starter Journey Templates
router.get(["/flows/conversation-templates", "/conversation-templates"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.listTemplates(req, res, next));
router.post(["/flows/conversation-templates", "/conversation-templates"], authenticateToken, requireTenantAccess, authorize("create", "flow"), (req, res, next) => flowController.createTemplate(req, res, next));
router.post(["/flows/conversation-templates/:slug/clone", "/conversation-templates/:slug/clone"], authenticateToken, requireTenantAccess, authorize("create", "flow"), (req, res, next) => flowController.cloneTemplate(req, res, next));

// Single Flow Operations
// Approval checkpoints are administrative, auditable gates for AI-generated flows.
router.get(["/flows/conversation-flows/:id(\\d+)/approvals", "/conversation-flows/:id(\\d+)/approvals", "/:id(\\d+)/approvals"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowApprovalController.getFlowApprovals(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/approvals/request", "/conversation-flows/:id(\\d+)/approvals/request", "/:id(\\d+)/approvals/request"], authenticateToken, requireTenantAccess, authorize("update", "flow"), (req, res, next) => flowApprovalController.requestFlowApproval(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/approvals/decision", "/conversation-flows/:id(\\d+)/approvals/decision", "/:id(\\d+)/approvals/decision"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requireWorkspaceAdmin, (req, res, next) => flowApprovalController.decideFlowApproval(req, res, next));
router.get(["/flows/conversation-flows/:id(\\d+)", "/conversation-flows/:id(\\d+)", "/:id(\\d+)"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.getFlowById(req, res, next));
router.put(["/flows/conversation-flows/:id(\\d+)", "/conversation-flows/:id(\\d+)", "/:id(\\d+)"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requirePermission(PERMISSIONS.MANAGE_WORKFLOWS), (req, res, next) => flowController.updateFlow(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/duplicate", "/conversation-flows/:id(\\d+)/duplicate", "/:id(\\d+)/duplicate"], authenticateToken, requireTenantAccess, authorize("create", "flow"), requirePermission(PERMISSIONS.MANAGE_WORKFLOWS), (req, res, next) => flowController.duplicateFlow(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/draft", "/conversation-flows/:id(\\d+)/draft", "/:id(\\d+)/draft"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requirePermission(PERMISSIONS.MANAGE_WORKFLOWS), (req, res, next) => flowController.saveFlowDraft(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/validate", "/conversation-flows/:id(\\d+)/validate", "/:id(\\d+)/validate"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.validateFlow(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/publish", "/conversation-flows/:id(\\d+)/publish", "/:id(\\d+)/publish"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requirePermission(PERMISSIONS.MANAGE_WORKFLOWS), (req, res, next) => flowController.publishFlow(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/unpublish", "/conversation-flows/:id(\\d+)/unpublish", "/:id(\\d+)/unpublish"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requirePermission(PERMISSIONS.MANAGE_WORKFLOWS), (req, res, next) => flowController.unpublishFlow(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/pause", "/conversation-flows/:id(\\d+)/pause", "/:id(\\d+)/pause"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requirePermission(PERMISSIONS.MANAGE_WORKFLOWS), (req, res, next) => flowController.pauseFlow(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/archive", "/conversation-flows/:id(\\d+)/archive", "/:id(\\d+)/archive"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requirePermission(PERMISSIONS.MANAGE_WORKFLOWS), (req, res, next) => flowController.archiveFlow(req, res, next));
router.delete(["/flows/conversation-flows/:id(\\d+)", "/conversation-flows/:id(\\d+)", "/:id(\\d+)"], authenticateToken, requireTenantAccess, authorize("delete", "flow"), requirePermission(PERMISSIONS.MANAGE_WORKFLOWS), (req, res, next) => flowController.deleteFlow(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/delete", "/conversation-flows/:id(\\d+)", "/:id(\\d+)/delete"], authenticateToken, requireTenantAccess, authorize("delete", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.deleteFlow(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/rollback", "/conversation-flows/:id(\\d+)/rollback", "/:id(\\d+)/rollback"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.rollbackFlow(req, res, next));
router.get(["/flows/conversation-flows/:id(\\d+)/versions", "/conversation-flows/:id(\\d+)/versions", "/:id(\\d+)/versions"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.listVersions(req, res, next));
router.get(["/flows/conversation-flows/:id(\\d+)/analytics", "/conversation-flows/:id(\\d+)/analytics", "/:id(\\d+)/analytics"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.getFlowAnalytics(req, res, next));
router.get(["/flows/conversation-flows/:id(\\d+)/ai-optimize", "/conversation-flows/:id(\\d+)/ai-optimize", "/:id(\\d+)/ai-optimize"], authenticateToken, requireTenantAccess, authorize("read", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.getAiOptimizationRecommendations(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/ai-optimize", "/conversation-flows/:id(\\d+)/ai-optimize", "/:id(\\d+)/ai-optimize"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.getAiOptimizationRecommendations(req, res, next));
router.post(["/flows/conversation-flows/:id(\\d+)/ai-optimize/apply", "/conversation-flows/:id(\\d+)/ai-optimize/apply", "/:id(\\d+)/ai-optimize/apply"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.applyAiOptimization(req, res, next));
router.get(["/flows/conversation-flows/:id(\\d+)/executions", "/conversation-flows/:id(\\d+)/executions", "/:id(\\d+)/executions"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.listFlowExecutions(req, res, next));

// Global Settings (Navigation, Root Menu, Fallback)
router.get(["/flows/global-settings", "/global-settings"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.getGlobalSettings(req, res, next));
router.put(["/flows/global-settings", "/global-settings"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.updateGlobalSettings(req, res, next));

// Live Sessions Monitor & Audit Trace
router.get(["/flows/sessions", "/flows/executions", "/sessions", "/executions"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.listSessions(req, res, next));
router.get(["/flows/sessions/:id/events", "/flows/executions/:id", "/sessions/:id/events", "/executions/:id", "/sessions/:id"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.getSessionEvents(req, res, next));
router.post(["/flows/sessions/:id/reset", "/sessions/:id/reset"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.resetSession(req, res, next));

// Phase 1-4 n8n DAG Node Registry, Single-Node Testing & Visual Execution Debugger
router.get(["/flows/node-registry", "/node-registry"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.getNodeRegistry(req, res, next));
router.post(["/flows/:id(\\d+)/nodes/test", "/flows/conversation-flows/:id(\\d+)/nodes/test", "/:id(\\d+)/nodes/test", "/nodes/test"], authenticateToken, requireTenantAccess, authorize("update", "flow"), (req, res, next) => flowController.testWorkflowNode(req, res, next));
router.get(["/flows/dag-executions", "/dag-executions"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.listDagExecutions(req, res, next));
router.get(["/flows/dag-executions/:executionId(\\d+)", "/dag-executions/:executionId(\\d+)"], authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => flowController.getDagExecutionDetail(req, res, next));
router.post(["/flows/dag-executions/:executionId(\\d+)/replay", "/dag-executions/:executionId(\\d+)/replay"], authenticateToken, requireTenantAccess, authorize("update", "flow"), requireWorkspaceAdmin, (req, res, next) => flowController.replayDagExecution(req, res, next));

export default router;