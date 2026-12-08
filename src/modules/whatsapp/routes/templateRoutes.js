import express from "express";
const router = express.Router();
import templateController from "../controllers/templateController.js";
import { sarvyaConnectController } from "../../auth-tenants/index.js";
import { authenticateToken } from "../../../shared/index.js";

// Meta Template Registry & Auto-Mapping
router.get("/templates", authenticateToken, (req, res, next) => templateController.listTemplates(req, res, next));
router.post("/templates", authenticateToken, (req, res, next) => templateController.addTemplate(req, res, next));
router.get("/templates/inspect", authenticateToken, (req, res, next) => templateController.getTemplate(req, res, next));
router.delete("/templates/:templateId", authenticateToken, (req, res, next) => templateController.deleteTemplate(req, res, next));

// Custom Template Builder & Sync
router.post("/templates/custom", authenticateToken, (req, res, next) => sarvyaConnectController.createCustomTemplate(req, res, next));
router.put("/templates/custom/:id", authenticateToken, (req, res, next) => sarvyaConnectController.updateCustomTemplate(req, res, next));
router.post("/templates/custom/:id/submit", authenticateToken, (req, res, next) => sarvyaConnectController.submitTemplateToMeta(req, res, next));
router.delete("/templates/custom/:id", authenticateToken, (req, res, next) => templateController.deleteTemplate(req, res, next));
router.post("/templates/sync-meta", authenticateToken, (req, res, next) => templateController.syncTemplatesFromMeta(req, res, next));

export default router;