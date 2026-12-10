import express from "express";
const router = express.Router();
import payoutController from "../controllers/payoutController.js";
import { authenticateToken, optionalAuth, requireWorkspaceAdmin, requireTenantAccess, authorize } from "../../../shared/index.js";
import { publicLimiter } from "../../../shared/index.js";

const withEntity = (req) => ({ entity_id: req.params?.id ? Number(req.params.id) : undefined });

// Merchant Payment Configuration
router.get("/v1/entities/:id/payment-config", authenticateToken, requireTenantAccess, authorize("read", "billing", withEntity), (req, res, next) => payoutController.getPaymentConfig(req, res, next));
router.get("/entities/:id/payment-config", authenticateToken, requireTenantAccess, authorize("read", "billing", withEntity), (req, res, next) => payoutController.getPaymentConfig(req, res, next));
router.put("/v1/entities/:id/payment-config", authenticateToken, requireTenantAccess, authorize("manage", "billing", withEntity), requireWorkspaceAdmin, (req, res, next) => payoutController.savePaymentConfig(req, res, next));
router.put("/entities/:id/payment-config", authenticateToken, requireTenantAccess, authorize("manage", "billing", withEntity), requireWorkspaceAdmin, (req, res, next) => payoutController.savePaymentConfig(req, res, next));

// Pay-In Checkout Sessions, Capture & Webhooks
router.post("/v1/entities/:id/create-checkout", optionalAuth, publicLimiter, (req, res, next) => payoutController.createCheckoutSession(req, res, next));
router.post("/entities/:id/create-checkout", optionalAuth, publicLimiter, (req, res, next) => payoutController.createCheckoutSession(req, res, next));
router.post("/v1/orders/:orderNumber/capture-payment", authenticateToken, requireTenantAccess, authorize("update", "order"), requireWorkspaceAdmin, (req, res, next) => payoutController.capturePayment(req, res, next));
router.post("/orders/:orderNumber/capture-payment", authenticateToken, requireTenantAccess, authorize("update", "order"), requireWorkspaceAdmin, (req, res, next) => payoutController.capturePayment(req, res, next));
router.post("/v1/webhooks/payments/razorpay", (req, res, next) => payoutController.handleRazorpayWebhook(req, res, next));
router.post("/webhooks/payments/razorpay", (req, res, next) => payoutController.handleRazorpayWebhook(req, res, next));

// Bank Beneficiaries & Penny-Drop Verification
router.get("/v1/entities/:id/payouts/beneficiaries", authenticateToken, requireTenantAccess, authorize("read", "billing", withEntity), (req, res, next) => payoutController.listBeneficiaries(req, res, next));
router.get("/entities/:id/payouts/beneficiaries", authenticateToken, requireTenantAccess, authorize("read", "billing", withEntity), (req, res, next) => payoutController.listBeneficiaries(req, res, next));
router.post("/v1/entities/:id/payouts/beneficiaries", authenticateToken, requireTenantAccess, authorize("manage", "billing", withEntity), requireWorkspaceAdmin, (req, res, next) => payoutController.addBeneficiary(req, res, next));
router.post("/entities/:id/payouts/beneficiaries", authenticateToken, requireTenantAccess, authorize("manage", "billing", withEntity), requireWorkspaceAdmin, (req, res, next) => payoutController.addBeneficiary(req, res, next));
router.post("/v1/payouts/beneficiaries/:id/verify-penny-drop", authenticateToken, requireTenantAccess, authorize("manage", "billing"), requireWorkspaceAdmin, (req, res, next) => payoutController.verifyPennyDrop(req, res, next));
router.post("/payouts/beneficiaries/:id/verify-penny-drop", authenticateToken, requireTenantAccess, authorize("manage", "billing"), requireWorkspaceAdmin, (req, res, next) => payoutController.verifyPennyDrop(req, res, next));

// Payout Summary & Ledger Settlements
router.get("/v1/entities/:id/payouts/summary", authenticateToken, requireTenantAccess, authorize("read", "billing", withEntity), (req, res, next) => payoutController.getPayoutSummary(req, res, next));
router.get("/entities/:id/payouts/summary", authenticateToken, requireTenantAccess, authorize("read", "billing", withEntity), (req, res, next) => payoutController.getPayoutSummary(req, res, next));
router.post("/v1/entities/:id/payouts/request-instant", authenticateToken, requireTenantAccess, authorize("manage", "billing", withEntity), requireWorkspaceAdmin, (req, res, next) => payoutController.triggerInstantPayout(req, res, next));
router.post("/entities/:id/payouts/request-instant", authenticateToken, requireTenantAccess, authorize("manage", "billing", withEntity), requireWorkspaceAdmin, (req, res, next) => payoutController.triggerInstantPayout(req, res, next));
router.get("/v1/entities/:id/payouts/ledger", authenticateToken, requireTenantAccess, authorize("read", "billing", withEntity), (req, res, next) => payoutController.getPayoutLedger(req, res, next));
router.get("/entities/:id/payouts/ledger", authenticateToken, requireTenantAccess, authorize("read", "billing", withEntity), (req, res, next) => payoutController.getPayoutLedger(req, res, next));

export default router;