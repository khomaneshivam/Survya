import express from "express";
const router = express.Router();
import aiAssistantController from "../controllers/aiAssistantController.js";
import { authenticateToken, requireWorkspaceAdmin } from "../../../shared/index.js";

// All AI Assistant routes require standard authentication
router.use(authenticateToken);

// 1. Agent Configuration
router.get('/config', (req, res, next) => aiAssistantController.getConfig(req, res, next));
router.put('/config', requireWorkspaceAdmin, (req, res, next) => aiAssistantController.updateConfig(req, res, next));

// 2. Grounded Knowledge Sources
router.get('/knowledge', (req, res, next) => aiAssistantController.listKnowledge(req, res, next));
router.post('/knowledge', requireWorkspaceAdmin, (req, res, next) => aiAssistantController.createKnowledge(req, res, next));
router.put('/knowledge/:id', requireWorkspaceAdmin, (req, res, next) => aiAssistantController.updateKnowledge(req, res, next));
router.delete('/knowledge/:id', requireWorkspaceAdmin, (req, res, next) => aiAssistantController.deleteKnowledge(req, res, next));

// 3. Interactive Sandbox Test Query
router.post('/test-query', (req, res, next) => aiAssistantController.testQuery(req, res, next));

// 4. Interaction Audit Logs & Per-Tenant Token/Cost Metering
router.get('/logs', (req, res, next) => aiAssistantController.getLogs(req, res, next));
router.get('/usage', (req, res, next) => aiAssistantController.getUsage(req, res, next));

// 5. Inbox AI Copilot Actions
router.post('/copilot/draft-reply', (req, res, next) => aiAssistantController.copilotDraftReply(req, res, next));
router.post('/copilot/translate', (req, res, next) => aiAssistantController.copilotTranslate(req, res, next));
router.post('/copilot/summarize', (req, res, next) => aiAssistantController.copilotSummarize(req, res, next));

export default router;