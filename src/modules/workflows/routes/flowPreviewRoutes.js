import express from "express";
import flowPreviewController from "../controllers/flowPreviewController.js";
import { authenticateToken, requireAdmin } from "../../../shared/index.js";
import { publicLimiter } from "../../../shared/index.js";

const router = express.Router();

// A preview snapshot can only be created, inspected, or revoked by an
// authenticated administrator in the selected tenant.
router.post(
  "/flows/conversation-flows/:flowId/preview-links",
  authenticateToken,
  requireAdmin,
  (req, res, next) => flowPreviewController.createPreviewLink(req, res, next)
);
router.get(
  "/flows/conversation-flows/:flowId/preview-links",
  authenticateToken,
  requireAdmin,
  (req, res, next) => flowPreviewController.listPreviewLinks(req, res, next)
);
router.post(
  "/flow-preview-links/:previewLinkId/revoke",
  authenticateToken,
  requireAdmin,
  (req, res, next) => flowPreviewController.revokePreviewLink(req, res, next)
);
router.delete(
  "/flow-preview-links/:previewLinkId",
  authenticateToken,
  requireAdmin,
  (req, res, next) => flowPreviewController.revokePreviewLink(req, res, next)
);

// Public token access is deliberately limited to a sanitized, frozen graph
// and a pure local interpreter. These endpoints never receive a WhatsApp
// phone number and never invoke the production flow engine.
router.get("/public/flow-previews/:token", publicLimiter, (req, res, next) => flowPreviewController.getPublicPreview(req, res, next));
router.post("/public/flow-previews/:token/simulate", publicLimiter, (req, res, next) => flowPreviewController.simulatePublicPreview(req, res, next));

export default router;