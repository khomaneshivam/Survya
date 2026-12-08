/**
 * Template Installations Routes
 * Mounted at /api/v1/template-installations
 */

import express from "express";
const router = express.Router();
import templateController from "./templateController.js";
import { authenticateToken, requireWorkspaceAdmin } from "../../../shared/index.js";

// All routes require authentication
router.use(authenticateToken);

router.get("/", (req, res) => templateController.listInstallations(req, res));
router.get("/:id", (req, res) => templateController.getInstallation(req, res));
router.patch("/:id/config", requireWorkspaceAdmin, (req, res) => templateController.updateConfig(req, res));
router.post("/:id/validate", (req, res) => templateController.validateInstallation(req, res));
router.post("/:id/activate", requireWorkspaceAdmin, (req, res) => templateController.activateInstallation(req, res));
router.get("/:id/upgrade", (req, res) => templateController.checkUpgrade(req, res));
router.post("/:id/upgrade", requireWorkspaceAdmin, (req, res) => templateController.upgradeInstallation(req, res));

export default router;