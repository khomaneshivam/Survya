import express from "express";
const router = express.Router();
import agencyController from "../controllers/agencyController.js";
import { authenticateToken, requireWorkspaceAdmin } from "../../../shared/index.js";

// All agency white-label endpoints require authentication
router.use(authenticateToken);

router.get("/workspaces", (req, res, next) => agencyController.listWorkspaces(req, res, next));
router.post("/workspaces", requireWorkspaceAdmin, (req, res, next) => agencyController.createWorkspace(req, res, next));
router.post("/switch-workspace", (req, res, next) => agencyController.switchWorkspace(req, res, next));
router.put("/branding", requireWorkspaceAdmin, (req, res, next) => agencyController.updateBranding(req, res, next));

export default router;