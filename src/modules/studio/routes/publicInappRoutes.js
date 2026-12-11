import express from "express";
const router = express.Router();
import runtimeController from "../controllers/inappRuntimeController.js";
import inappCallService from "../services/inapp/inappCallService.js";
import inappSseManager from "../services/inapp/inappSseManager.js";
import { db } from "../../../shared/index.js";
import { apiLimiter } from "../../../shared/index.js";

// Rate limit public runtime endpoints
router.use(apiLimiter);

// Experience Discovery, PWA Manifest & Live Availability/Quote/Activity
router.get("/:slug", (req, res, next) => runtimeController.getExperience(req, res, next));
router.get("/:slug/manifest.webmanifest", (req, res, next) => runtimeController.getManifest(req, res, next));
router.get("/:slug/availability", (req, res, next) => runtimeController.getAvailability(req, res, next));
router.post("/:slug/quote", (req, res, next) => runtimeController.calculateQuote(req, res, next));
router.get("/:slug/activity", (req, res, next) => runtimeController.getActivity(req, res, next));
router.post("/:slug/book", (req, res, next) => runtimeController.bookExperience(req, res, next));
router.post("/:slug/visit", (req, res, next) => runtimeController.recordVisit(req, res, next));
router.post("/:slug/enquiry", (req, res, next) => runtimeController.submitEnquiry(req, res, next));
router.post("/:slug/order", (req, res, next) => runtimeController.checkoutStorefront(req, res, next));

// Session Lifecycle & Opaque Continuation Token Exchange
router.post("/:slug/session", (req, res, next) => runtimeController.handleSession(req, res, next));
router.post("/:slug/continuation/redeem", (req, res, next) => runtimeController.redeemContinuation(req, res, next));
router.post("/:slug/channel-switch", (req, res, next) => runtimeController.switchChannel(req, res, next));

// Live Dynamic Catalog Query, Gallery Feed, Quote & Rate Negotiation
router.get("/:slug/catalog", (req, res, next) => runtimeController.getCatalog(req, res, next));
router.get("/:slug/gallery", (req, res, next) => runtimeController.getGallery(req, res, next));
router.post("/:slug/negotiate", (req, res, next) => runtimeController.submitNegotiationOffer(req, res, next));
router.get("/:slug/negotiations/:negotiationId", (req, res, next) => runtimeController.getNegotiationStatus(req, res, next));

// Multi-Screen Navigation & Validated Actions
router.post("/:slug/navigate", (req, res, next) => runtimeController.handleNavigate(req, res, next));

// Dynamic E-Commerce Storefront Runtime (Cart, Coupons, Checkout, Tracking, Invoice, Returns)
router.get("/:slug/store", (req, res, next) => runtimeController.getStorefrontData(req, res, next));
router.get("/:slug/cart", (req, res, next) => runtimeController.getStorefrontCart(req, res, next));
router.post("/:slug/cart/items", (req, res, next) => runtimeController.upsertStorefrontCartItem(req, res, next));
router.patch("/:slug/cart/meta", (req, res, next) => runtimeController.updateStorefrontCartMeta(req, res, next));
router.post("/:slug/validate-coupon", (req, res, next) => runtimeController.validateStorefrontCoupon(req, res, next));
router.post("/:slug/checkout", (req, res, next) => runtimeController.checkoutStorefront(req, res, next));
router.post("/:slug/payments/verify", (req, res, next) => runtimeController.verifyStorefrontPayment(req, res, next));
router.get("/:slug/orders/:ref", (req, res, next) => runtimeController.trackStorefrontOrder(req, res, next));
router.get("/:slug/orders/:ref/invoice", (req, res, next) => runtimeController.getStorefrontInvoiceHtml(req, res, next));
router.post("/:slug/orders/:ref/return", (req, res, next) => runtimeController.submitStorefrontReturn(req, res, next));

// =========================================================================
// Real-Time Visitor SSE Stream
// =========================================================================
router.get("/:slug/stream", (req, res) => {
  const { sessionToken } = req.query;
  if (!sessionToken) {
    return res.status(400).json({ success: false, message: "sessionToken is required for SSE stream" });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  inappSseManager.addVisitorClient(sessionToken, res);
});

// =========================================================================
// Calls, Direct Dial & Callbacks Engine
// =========================================================================
router.get("/:slug/call-availability", (req, res) => {
  try {
    const { slug } = req.params;
    const result = inappCallService.getCallAvailability(slug);
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
});

router.post("/:slug/calls", (req, res) => {
  try {
    const { slug } = req.params;
    const result = inappCallService.requestCall(slug, req.body);
    return res.status(200).json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
});

// =========================================================================
// Live Customer ↔ Agent Chat
// =========================================================================
router.get("/:slug/messages", (req, res) => {
  try {
    const { sessionToken } = req.query;
    if (!sessionToken) {
      return res.status(400).json({ success: false, message: "sessionToken is required" });
    }

    const session = db.prepare("SELECT * FROM inapp_sessions WHERE session_token = ? AND delete_status = 0").get(sessionToken);
    if (!session) {
      return res.status(404).json({ success: false, message: "Session not found" });
    }

    const phone = session.visitor_phone || session.session_token;
    const sessionTenantId = Number(session.tenant_id || 1);
    const messages = db.prepare(`
      SELECT id, wa_message_id, from_phone, customer_name, message_type,
             message_body, reply_text, reply_sent_at, received_at, media_url, source
      FROM customer_replies
      WHERE tenant_id = ? AND (from_phone = ? OR link_id = ?)
      ORDER BY id ASC LIMIT 100
    `).all(sessionTenantId, phone, String(session.id));

    return res.status(200).json({ success: true, data: messages });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

router.post("/:slug/messages", (req, res) => {
  try {
    const { slug } = req.params;
    const { sessionToken, message, mediaUrl } = req.body || {};

    if (!sessionToken || !message?.trim()) {
      return res.status(400).json({ success: false, message: "sessionToken and message are required" });
    }

    const session = db.prepare("SELECT * FROM inapp_sessions WHERE session_token = ? AND delete_status = 0").get(sessionToken);
    if (!session) {
      return res.status(404).json({ success: false, message: "Session not found" });
    }

    const phone = session.visitor_phone || `guest_${session.id}`;
    const name = session.visitor_name || "In-App Visitor";
    const sessionTenantId = Number(session.tenant_id || 1);
    const waMsgId = `inapp_msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const insertRes = db.prepare(`
      INSERT INTO customer_replies (
        tenant_id, wa_message_id, from_phone, customer_name, message_type, message_body,
        media_url, is_read, received_at, link_id, source
      ) VALUES (
        ?, ?, ?, ?, 'text', ?,
        ?, 0, CURRENT_TIMESTAMP, ?, 'INAPP_CHAT'
      )
    `).run(
      sessionTenantId,
      waMsgId,
      phone,
      name,
      message.trim(),
      mediaUrl || null,
      String(session.id)
    );

    const saved = db.prepare("SELECT * FROM customer_replies WHERE id = ?").get(insertRes.lastInsertRowid);

    // Notify agents via SSE
    inappSseManager.notifyStaff("inapp:chat_message", {
      messageId: saved.id,
      phone,
      name,
      message: message.trim(),
      experienceSlug: slug,
      sessionId: session.id
    });

    // Also push to visitor's own stream for multi-device sync
    inappSseManager.sendToVisitor(sessionToken, "chat_message", saved);

    return res.status(200).json({ success: true, data: saved });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;