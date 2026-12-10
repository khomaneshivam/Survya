import express from "express";
const router = express.Router();
import aiAssistantController from "../controllers/aiAssistantController.js";
import { authenticateToken, requireWorkspaceAdmin, requireTenantAccess, authorize } from "../../../shared/index.js";

// All AI Assistant routes require authentication and tenant boundary check
router.use(authenticateToken, requireTenantAccess);

// 1. Agent Configuration
router.get('/config', authorize('read', 'ai'), (req, res, next) => aiAssistantController.getConfig(req, res, next));
router.put('/config', authorize('manage', 'settings'), requireWorkspaceAdmin, (req, res, next) => aiAssistantController.updateConfig(req, res, next));

// 2. Grounded Knowledge Sources
router.get('/knowledge', authorize('read', 'ai'), (req, res, next) => aiAssistantController.listKnowledge(req, res, next));
router.post('/knowledge', authorize('create', 'ai'), requireWorkspaceAdmin, (req, res, next) => aiAssistantController.createKnowledge(req, res, next));
router.put('/knowledge/:id', authorize('update', 'ai'), requireWorkspaceAdmin, (req, res, next) => aiAssistantController.updateKnowledge(req, res, next));
router.delete('/knowledge/:id', authorize('delete', 'ai'), requireWorkspaceAdmin, (req, res, next) => aiAssistantController.deleteKnowledge(req, res, next));

// 3. Interactive Sandbox Test Query
router.post('/test-query', authorize('update', 'ai'), (req, res, next) => aiAssistantController.testQuery(req, res, next));

// 4. Interaction Audit Logs & Per-Tenant Token/Cost Metering
router.get('/logs', authorize('read', 'ai'), (req, res, next) => aiAssistantController.getLogs(req, res, next));
router.get('/usage', authorize('read', 'ai'), (req, res, next) => aiAssistantController.getUsage(req, res, next));

// 5. Inbox AI Copilot Actions
router.post('/copilot/draft-reply', authorize('update', 'inbox'), (req, res, next) => aiAssistantController.copilotDraftReply(req, res, next));
router.post('/copilot/translate', authorize('update', 'inbox'), (req, res, next) => aiAssistantController.copilotTranslate(req, res, next));
router.post('/copilot/summarize', authorize('read', 'inbox'), (req, res, next) => aiAssistantController.copilotSummarize(req, res, next));

export default router;