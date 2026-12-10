import express from "express";
const router = express.Router();
import templateController from "../controllers/templateController.js";
import { sarvyaConnectController } from "../../auth-tenants/index.js";
import { authenticateToken, requireTenantAccess, authorize } from "../../../shared/index.js";

// Meta Template Registry & Auto-Mapping
router.get("/templates", authenticateToken, requireTenantAccess, authorize("read", "report"), (req, res, next) => templateController.listTemplates(req, res, next));
router.post("/templates", authenticateToken, requireTenantAccess, authorize("create", "campaign"), (req, res, next) => templateController.addTemplate(req, res, next));
router.get("/templates/inspect", authenticateToken, requireTenantAccess, authorize("read", "report"), (req, res, next) => templateController.getTemplate(req, res, next));
router.delete("/templates/:templateId", authenticateToken, requireTenantAccess, authorize("delete", "campaign"), (req, res, next) => templateController.deleteTemplate(req, res, next));

// Custom Template Builder & Sync
router.post("/templates/custom", authenticateToken, requireTenantAccess, authorize("create", "campaign"), (req, res, next) => sarvyaConnectController.createCustomTemplate(req, res, next));
router.put("/templates/custom/:id", authenticateToken, requireTenantAccess, authorize("update", "campaign"), (req, res, next) => sarvyaConnectController.updateCustomTemplate(req, res, next));
router.post("/templates/custom/:id/submit", authenticateToken, requireTenantAccess, authorize("update", "campaign"), (req, res, next) => sarvyaConnectController.submitTemplateToMeta(req, res, next));
router.delete("/templates/custom/:id", authenticateToken, requireTenantAccess, authorize("delete", "campaign"), (req, res, next) => templateController.deleteTemplate(req, res, next));
router.post("/templates/sync-meta", authenticateToken, requireTenantAccess, authorize("update", "campaign"), (req, res, next) => templateController.syncTemplatesFromMeta(req, res, next));

export default router;