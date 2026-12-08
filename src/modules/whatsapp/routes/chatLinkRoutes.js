import express from "express";
const router = express.Router();
import chatLinkController from "../controllers/chatLinkController.js";
import { authenticateToken } from "../../../shared/index.js";
import { publicLimiter } from "../../../shared/index.js";

// Authenticated Chat Links Management
router.get("/v1/chat-links", authenticateToken, (req, res, next) => chatLinkController.listLinks(req, res, next));
router.get("/chat-links", authenticateToken, (req, res, next) => chatLinkController.listLinks(req, res, next));
router.post("/v1/chat-links", authenticateToken, (req, res, next) => chatLinkController.createLink(req, res, next));
router.post("/chat-links", authenticateToken, (req, res, next) => chatLinkController.createLink(req, res, next));
router.post("/v1/chat-links/bulk-generate", authenticateToken, (req, res, next) => chatLinkController.bulkGenerateLinks(req, res, next));
router.post("/chat-links/bulk-generate", authenticateToken, (req, res, next) => chatLinkController.bulkGenerateLinks(req, res, next));
router.post("/v1/chat-links/bulk", authenticateToken, (req, res, next) => chatLinkController.bulkGenerateLinks(req, res, next));
router.post("/chat-links/bulk", authenticateToken, (req, res, next) => chatLinkController.bulkGenerateLinks(req, res, next));
router.get("/v1/chat-links/:id", authenticateToken, (req, res, next) => chatLinkController.getLink(req, res, next));
router.get("/chat-links/:id", authenticateToken, (req, res, next) => chatLinkController.getLink(req, res, next));
router.put("/v1/chat-links/:id", authenticateToken, (req, res, next) => chatLinkController.updateLink(req, res, next));
router.put("/chat-links/:id", authenticateToken, (req, res, next) => chatLinkController.updateLink(req, res, next));
router.patch("/v1/chat-links/:id/status", authenticateToken, (req, res, next) => chatLinkController.toggleLinkStatus(req, res, next));
router.patch("/chat-links/:id/status", authenticateToken, (req, res, next) => chatLinkController.toggleLinkStatus(req, res, next));
router.delete("/v1/chat-links/:id", authenticateToken, (req, res, next) => chatLinkController.deleteLink(req, res, next));
router.delete("/chat-links/:id", authenticateToken, (req, res, next) => chatLinkController.deleteLink(req, res, next));
router.get("/v1/chat-links/:id/qr", authenticateToken, (req, res, next) => chatLinkController.getQrCode(req, res, next));
router.get("/chat-links/:id/qr", authenticateToken, (req, res, next) => chatLinkController.getQrCode(req, res, next));

// Public Customer In-App Endpoints (No Auth, Protected with publicLimiter)
router.get("/v1/public/chat-links/:slug/gallery", publicLimiter, (req, res, next) => chatLinkController.getPublicChatLinkGallery(req, res, next));
router.get("/public/chat-links/:slug/gallery", publicLimiter, (req, res, next) => chatLinkController.getPublicChatLinkGallery(req, res, next));
router.get("/v1/public/chat-links/:slug", publicLimiter, (req, res, next) => chatLinkController.getPublicLinkBySlug(req, res, next));
router.get("/public/chat-links/:slug", publicLimiter, (req, res, next) => chatLinkController.getPublicLinkBySlug(req, res, next));
router.post("/v1/public/chat-links/:slug/start-chat", publicLimiter, (req, res, next) => chatLinkController.startPublicChat(req, res, next));
router.post("/public/chat-links/:slug/start-chat", publicLimiter, (req, res, next) => chatLinkController.startPublicChat(req, res, next));
router.get("/v1/public/chat-links/:slug/messages", publicLimiter, (req, res, next) => chatLinkController.getPublicChatMessages(req, res, next));
router.get("/public/chat-links/:slug/messages", publicLimiter, (req, res, next) => chatLinkController.getPublicChatMessages(req, res, next));
router.post("/v1/public/chat-links/:slug/send-message", publicLimiter, (req, res, next) => chatLinkController.sendPublicChatMessage(req, res, next));
router.post("/public/chat-links/:slug/send-message", publicLimiter, (req, res, next) => chatLinkController.sendPublicChatMessage(req, res, next));
router.post("/v1/public/chat-links/:slug/messages", publicLimiter, (req, res, next) => chatLinkController.sendPublicChatMessage(req, res, next));
router.post("/public/chat-links/:slug/messages", publicLimiter, (req, res, next) => chatLinkController.sendPublicChatMessage(req, res, next));
router.get("/v1/public/chat-links/:slug/qr", publicLimiter, (req, res, next) => chatLinkController.getQrCode(req, res, next));
router.get("/public/chat-links/:slug/qr", publicLimiter, (req, res, next) => chatLinkController.getQrCode(req, res, next));

export default router;