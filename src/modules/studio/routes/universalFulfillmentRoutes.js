import express from "express";
import crypto from "node:crypto";
const router = express.Router();
import { authenticateToken, requireWorkspaceAdmin, requireTenantAccess, authorize } from "../../../shared/index.js";
import universalFulfillmentService from "../services/universal/universalFulfillmentService.js";
import { db } from "../../../shared/index.js";

/**
 * Universal Fulfillment & Transactions API Routes
 * Mounts at /api/v1/transactions, /api/transactions, and public endpoints
 */

// Helper to get tenantId strictly from authenticated workspace user
function getTenantId(req) {
  const tid = Number(req.user?.tenant_id || req.user?.tenantId);
  if (!Number.isInteger(tid) || tid <= 0) {
    const err = new Error("Authenticated workspace tenant context is required.");
    err.statusCode = 401;
    throw err;
  }
  return tid;
}

// -------------------------------------------------------------
// Authenticated Staff/Admin Endpoints
// -------------------------------------------------------------

/**
 * GET / - List transactions with filters and pagination
 */
router.get("/", authenticateToken, requireTenantAccess, authorize("read", "order"), async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const {
      transaction_type,
      transactionType,
      fulfillment_status,
      fulfillmentStatus,
      payment_status,
      paymentStatus,
      location_id,
      locationId,
      service_date,
      serviceDate,
      search,
      limit = 25,
      offset = 0
    } = req.query;

    const result = universalFulfillmentService.listTransactions(tenantId, {
      transactionType: transactionType || transaction_type,
      fulfillmentStatus: fulfillmentStatus || fulfillment_status,
      paymentStatus: paymentStatus || payment_status,
      locationId: locationId || location_id,
      serviceDate: serviceDate || service_date,
      search,
      limit: Number(limit) || 25,
      offset: Number(offset) || 0
    });

    return res.json({
      success: true,
      ...result
    });
  } catch (err) {
    const code = Number(err.statusCode) || (/insufficient|sold out|expired|not found|unavailable|conflict/i.test(err.message) ? 409 : 500);
    return res.status(code).json({ success: false, message: err.message });
  }
});

/**
 * GET /drawer-context/:phone - Live Commerce Context for Inbox Drawer
 */
router.get("/drawer-context/:phone", authenticateToken, requireTenantAccess, authorize("read", "order"), async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const phone = req.params.phone;
    const context = universalFulfillmentService.getCommerceDrawerContext(tenantId, phone);
    return res.json(context);
  } catch (err) {
    const code = Number(err.statusCode) || (/insufficient|sold out|expired|not found|unavailable|conflict/i.test(err.message) ? 409 : 500);
    return res.status(code).json({ success: false, message: err.message });
  }
});

/**
 * GET /:id - Retrieve single transaction with items
 */
router.get("/:id", authenticateToken, requireTenantAccess, authorize("read", "order"), async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const id = req.params.id;

    // Check if ID is numeric or referenceCode
    const txn = isNaN(Number(id))
      ? universalFulfillmentService.getTransactionByRef(tenantId, id)
      : universalFulfillmentService.getTransactionById(tenantId, Number(id));

    if (!txn) {
      return res.status(404).json({ success: false, message: "Transaction not found" });
    }

    return res.json({
      success: true,
      data: txn
    });
  } catch (err) {
    const code = Number(err.statusCode) || (/insufficient|sold out|expired|not found|unavailable|conflict/i.test(err.message) ? 409 : 500);
    return res.status(code).json({ success: false, message: err.message });
  }
});

/**
 * PATCH /:id/status - Update fulfillment status
 */
router.patch("/:id/status", authenticateToken, requireTenantAccess, authorize("update", "order"), requireWorkspaceAdmin, async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    const { status, fulfillmentStatus } = req.body;
    const targetStatus = (fulfillmentStatus || status || "").toUpperCase();

    const allowed = ["PENDING", "CONFIRMED", "IN_PROGRESS", "CHECKED_OUT", "COMPLETED", "CANCELLED", "NO_SHOW"];
    if (!allowed.includes(targetStatus)) {
      return res.status(400).json({
        success: false,
        message: `Invalid fulfillment status. Allowed: ${allowed.join(", ")}`
      });
    }

    const userId = req.user?.id ? `user-${req.user.id}` : "staff";
    const result = await universalFulfillmentService.updateFulfillmentStatus(tenantId, id, targetStatus, userId);

    return res.json(result);
  } catch (err) {
    const code = Number(err.statusCode) || (/insufficient|sold out|expired|not found|unavailable|conflict/i.test(err.message) ? 409 : 500);
    return res.status(code).json({ success: false, message: err.message });
  }
});

/**
 * POST /:id/record-offline-payment - Record offline cash/UPI/POS payment
 */
router.post("/:id/record-offline-payment", authenticateToken, requireTenantAccess, authorize("update", "order"), requireWorkspaceAdmin, async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    const { amount, paymentMethod = "CASH", notes = "" } = req.body;

    if (!amount || Number(amount) <= 0) {
      return res.status(400).json({ success: false, message: "Valid payment amount is required" });
    }

    const userId = req.user?.id ? `user-${req.user.id}` : "staff";
    const result = await universalFulfillmentService.recordOfflinePayment(tenantId, id, {
      amount: Number(amount),
      paymentMethod,
      notes,
      userId
    });

    return res.json(result);
  } catch (err) {
    const code = Number(err.statusCode) || (/insufficient|sold out|expired|not found|unavailable|conflict/i.test(err.message) ? 409 : 500);
    return res.status(code).json({ success: false, message: err.message });
  }
});

/**
 * POST /:id/send-payment-link - Send/resend payment link to customer
 */
router.post("/:id/send-payment-link", authenticateToken, requireTenantAccess, authorize("update", "order"), async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    const txn = universalFulfillmentService.getTransactionById(tenantId, id);

    if (!txn) {
      return res.status(404).json({ success: false, message: "Transaction not found" });
    }

    const paymentLinkUrl = txn.payment_link_url || `/api/v1/public/pay/${txn.reference_code}`;

    // Mock/Simulated WhatsApp message dispatch
    console.log(`[UniversalFulfillment] Dispatched payment link for ${txn.reference_code} to ${txn.customer_phone}: ${paymentLinkUrl} (Mock/Simulated safe)`);

    return res.json({
      success: true,
      message: `Payment link sent to +${txn.customer_phone}`,
      paymentLinkUrl
    });
  } catch (err) {
    const code = Number(err.statusCode) || (/insufficient|sold out|expired|not found|unavailable|conflict/i.test(err.message) ? 409 : 500);
    return res.status(code).json({ success: false, message: err.message });
  }
});

/**
 * POST /quick-link - Generate a payment link on the fly from Inbox drawer
 */
router.post("/quick-link", authenticateToken, requireTenantAccess, authorize("create", "order"), async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { customerPhone, customerName, itemId, quantity = 1, addOnIds = [], amount, title } = req.body;

    if (!customerPhone) {
      return res.status(400).json({ success: false, message: "Customer phone is required" });
    }

    let items = [];
    if (itemId) {
      items = [{ itemId: Number(itemId), quantity: Number(quantity) || 1 }];
    } else {
      // Direct custom amount
      const amt = Number(amount) || 100;
      items = [{
        title: title || "Custom Payment",
        unitPrice: amt,
        quantity: 1,
        inventory_mode: "UNIT_STOCK",
        lineTotal: amt
      }];
    }

    const addOns = (addOnIds || []).map(id => ({ addonId: Number(id), quantity: 1 }));

    const txnRes = await universalFulfillmentService.createTransactionFromQuote({
      tenantId,
      sourceChannel: "INBOX_AGENT",
      customer: { phone: customerPhone, name: customerName },
      cartItems: items,
      addOns,
      userId: req.user?.id ? `user-${req.user.id}` : "agent"
    });

    return res.status(201).json(txnRes);
  } catch (err) {
    const code = Number(err.statusCode) || (/insufficient|sold out|expired|not found|unavailable|conflict/i.test(err.message) ? 409 : 500);
    return res.status(code).json({ success: false, message: err.message });
  }
});

export default router;