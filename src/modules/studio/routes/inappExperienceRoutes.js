import express from "express";
const router = express.Router();
import inappController from "../controllers/inappExperienceController.js";
import { authenticateToken, requireWorkspaceAdmin } from "../../../shared/index.js";

// All routes require authentication and tenant context
router.use(authenticateToken);

// Experiences CRUD & Lifecycle (Workspace Owner / Platform Admin)
router.get("/experiences", requireWorkspaceAdmin, (req, res, next) => inappController.listExperiences(req, res, next));
router.post("/experiences", requireWorkspaceAdmin, (req, res, next) => inappController.createExperience(req, res, next));
router.post("/experiences/from-starter", requireWorkspaceAdmin, (req, res, next) => inappController.createFromStarter(req, res, next));

router.get("/experiences/:id", requireWorkspaceAdmin, (req, res, next) => inappController.getExperience(req, res, next));
router.put("/experiences/:id", requireWorkspaceAdmin, (req, res, next) => inappController.updateExperience(req, res, next));
router.delete("/experiences/:id", requireWorkspaceAdmin, (req, res, next) => inappController.deleteExperience(req, res, next));
router.patch("/experiences/:id/status", requireWorkspaceAdmin, (req, res, next) => inappController.updateStatus(req, res, next));
router.get("/experiences/:id/qr", requireWorkspaceAdmin, (req, res, next) => inappController.getQrCode(req, res, next));

// Screens Management (Workspace Owner / Platform Admin)
router.get("/experiences/:id/screens", requireWorkspaceAdmin, (req, res, next) => inappController.listScreens(req, res, next));
router.post("/experiences/:id/screens", requireWorkspaceAdmin, (req, res, next) => inappController.createScreen(req, res, next));
router.post("/experiences/:id/screens/reorder", requireWorkspaceAdmin, (req, res, next) => inappController.reorderScreens(req, res, next));

router.put("/screens/:screenId", requireWorkspaceAdmin, (req, res, next) => inappController.updateScreen(req, res, next));
router.delete("/screens/:screenId", requireWorkspaceAdmin, (req, res, next) => inappController.deleteScreen(req, res, next));

// Form Fields Management & Validation (Workspace Owner / Platform Admin)
router.get("/screens/:screenId/fields", requireWorkspaceAdmin, (req, res, next) => inappController.listFields(req, res, next));
router.post("/screens/:screenId/fields", requireWorkspaceAdmin, (req, res, next) => inappController.createField(req, res, next));
router.post("/screens/:screenId/fields/reorder", requireWorkspaceAdmin, (req, res, next) => inappController.reorderFields(req, res, next));

router.put("/fields/:fieldId", requireWorkspaceAdmin, (req, res, next) => inappController.updateField(req, res, next));
router.delete("/fields/:fieldId", requireWorkspaceAdmin, (req, res, next) => inappController.deleteField(req, res, next));

router.post("/screens/:screenId/validate", requireWorkspaceAdmin, (req, res, next) => inappController.validateForm(req, res, next));

// Agent Call Requests Management
import inappCallService from "../services/inapp/inappCallService.js";
router.get("/calls", requireWorkspaceAdmin, (req, res) => {
  try {
    const list = inappCallService.listCalls(req.tenantId || req.user?.tenant_id || 1, req.query);
    return res.status(200).json({ success: true, data: list });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

router.patch("/calls/:id", requireWorkspaceAdmin, (req, res) => {
  try {
    const result = inappCallService.updateCallStatus(
      req.tenantId || req.user?.tenant_id || 1,
      req.params.id,
      { ...req.body, userId: req.user?.name || req.user?.id || "agent" }
    );
    return res.status(200).json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
});

export default router;