import crypto from "node:crypto";
import { db, internalEventBus } from "../../../shared/index.js";
import { getOrCreateStore } from "./ecomStoreService.js";
import { transitionOrderStage, getOrderDetail } from "./ecomOrderFulfillmentService.js";

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

/**
 * Initiates a payment attempt for an E-Commerce order (COD, Direct UPI, or Razorpay).
 * Respects sandbox/test keys so zero real charges are invoked automatically in tests/dev.
 */
function initiateOrderPayment(tenantId = 1, storeId, transactionId, { paymentMethod = "ONLINE", amount = null } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });
  const order = db.prepare("SELECT * FROM universal_transactions WHERE id = ? AND tenant_id = ?").get(transactionId, numericTenantId);
  if (!order) {
    const err = new Error("Order not found.");
    err.statusCode = 404;
    throw err;
  }

  const payMethod = String(paymentMethod || "ONLINE").toUpperCase();
  const payAmount = round2(amount ?? order.balance_due ?? order.grand_total);
  const payConfig = db.prepare(`
    SELECT * FROM merchant_payment_configs WHERE entity_id = ? AND tenant_id = ? LIMIT 1
  `).get(store.entity_id, numericTenantId);

  const upiVpa = payConfig?.upi_vpa || `${store.store_slug.replace(/[^a-z0-9]/g, "")}@icici`;
  const upiIntentUri = `upi://pay?pa=${encodeURIComponent(upiVpa)}&pn=${encodeURIComponent(store.store_name)}&tr=${encodeURIComponent(order.reference_code)}&am=${payAmount.toFixed(2)}&cu=${order.currency || "INR"}`;
  const gatewayOrderId = payMethod === "COD" ? null : `rzp_ord_${order.reference_code}_${Date.now().toString().slice(-4)}`;
  const paymentLinkUrl = payMethod === "COD" ? null : `/api/v1/public/x/${store.store_slug}/orders/${order.reference_code}/pay`;
  const status = payMethod === "COD" ? "COD_PENDING" : "INITIATED";

  const idemp = `PAYINIT_${order.id}_${payMethod}_${Date.now()}`;
  const ins = db.prepare(`
    INSERT INTO ecom_payment_attempts (
      tenant_id, store_id, transaction_id, gateway, payment_method, gateway_order_id,
      amount, currency, status, payment_link_url, upi_intent_uri, idempotency_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    numericTenantId,
    store.id,
    order.id,
    payConfig?.gateway_provider || "RAZORPAY",
    payMethod,
    gatewayOrderId,
    payAmount,
    order.currency || "INR",
    status,
    paymentLinkUrl,
    upiIntentUri,
    idemp
  );

  db.prepare(`
    UPDATE universal_transactions
    SET payment_link_url = COALESCE(?, payment_link_url),
        payment_gateway_ref = COALESCE(?, payment_gateway_ref)
    WHERE id = ?
  `).run(paymentLinkUrl, gatewayOrderId, order.id);

  return {
    attemptId: Number(ins.lastInsertRowid),
    paymentMethod: payMethod,
    gatewayOrderId,
    razorpayKeyId: payConfig?.api_key || "rzp_test_mock_sarvya_key",
    amount: payAmount,
    currency: order.currency || "INR",
    upiIntentUri,
    paymentLinkUrl,
    status
  };
}

/**
 * Verifies Razorpay HMAC-SHA256 payment signature or webhook signature.
 */
function verifyRazorpaySignature({ orderId, paymentId, signature, secret }) {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const body = `${orderId}|${paymentId}`;
  const expected = crypto.createHmac("sha256", String(secret)).update(body).digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(String(signature), "utf8"));
  } catch (_) {
    return false;
  }
}

/**
 * Marks payment captured idempotently, updates order payment_status -> PAID,
 * transitions PENDING_PAYMENT -> CONFIRMED (deducting stock & issuing GST invoice).
 */
async function captureOrderPayment(tenantId = 1, orderIdOrRef, {
  gatewayPaymentId = null,
  gatewayOrderId = null,
  paymentMethod = "ONLINE",
  amount = null,
  signatureVerified = false,
  idempotencyKey = null,
  rawPayload = null,
  actorUserId = "system"
} = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const order = getOrderDetail(numericTenantId, orderIdOrRef);

  const effectiveIdemp = idempotencyKey || (gatewayPaymentId ? `CAP_${order.id}_${gatewayPaymentId}` : null);
  if (effectiveIdemp) {
    const existingCap = db.prepare(`
      SELECT * FROM ecom_payment_attempts
      WHERE tenant_id = ? AND idempotency_key = ? AND status = 'CAPTURED'
    `).get(numericTenantId, effectiveIdemp);
    if (existingCap) {
      return { idempotent: true, paymentAttempt: existingCap, order };
    }
  }

  const capAmount = round2(amount ?? order.balance_due ?? order.grand_total);
  if (capAmount <= 0) {
    const err = new Error("Order has zero balance remaining.");
    err.statusCode = 400;
    throw err;
  }

  const ins = db.prepare(`
    INSERT INTO ecom_payment_attempts (
      tenant_id, store_id, transaction_id, gateway, payment_method, gateway_order_id,
      gateway_payment_id, amount, currency, status, signature_verified, idempotency_key,
      raw_payload_json, paid_at
    ) VALUES (?, ?, ?, 'RAZORPAY', ?, ?, ?, ?, ?, 'CAPTURED', ?, ?, ?, UTC_TIMESTAMP())
  `).run(
    numericTenantId,
    order.store_id,
    order.id,
    String(paymentMethod || "ONLINE").toUpperCase(),
    gatewayOrderId || order.payment_gateway_ref || null,
    gatewayPaymentId || `pay_${Date.now()}`,
    capAmount,
    order.currency || "INR",
    signatureVerified ? 1 : 0,
    effectiveIdemp,
    rawPayload ? JSON.stringify(rawPayload) : null
  );

  const nextPaid = round2(Number(order.amount_paid || 0) + capAmount);
  const nextBalance = round2(Math.max(0, Number(order.grand_total) - nextPaid));
  const nextPayStatus = nextBalance <= 0.01 ? "PAID" : "PARTIALLY_PAID";

  db.prepare(`
    UPDATE universal_transactions
    SET amount_paid = ?,
        balance_due = ?,
        payment_status = ?,
        payment_gateway_ref = COALESCE(?, payment_gateway_ref),
        updated_by = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND tenant_id = ?
  `).run(
    nextPaid,
    nextBalance,
    nextPayStatus,
    gatewayPaymentId || null,
    String(actorUserId),
    order.id,
    numericTenantId
  );

  let updatedOrder = getOrderDetail(numericTenantId, order.id);
  const stage = String(updatedOrder.fulfillment_stage || "").toUpperCase();
  if (nextPayStatus === "PAID" && ["PENDING_PAYMENT", "COD_PENDING"].includes(stage)) {
    updatedOrder = await transitionOrderStage(numericTenantId, order.id, "CONFIRMED", {
      notes: "Payment captured",
      actorUserId
    });
  }

  try {
    await internalEventBus.emitDomainEventAsync("payment.captured", {
      tenantId: numericTenantId,
      transactionId: order.id,
      referenceCode: order.reference_code,
      amount: capAmount,
      paymentMethod,
      gatewayPaymentId,
      customerPhone: order.customer_phone
    });
  } catch (_) {}

  return {
    idempotent: false,
    paymentAttempt: db.prepare("SELECT * FROM ecom_payment_attempts WHERE id = ?").get(ins.lastInsertRowid),
    order: updatedOrder
  };
}

export {
  initiateOrderPayment,
  verifyRazorpaySignature,
  captureOrderPayment
};

export default {
  initiateOrderPayment,
  verifyRazorpaySignature,
  captureOrderPayment
};