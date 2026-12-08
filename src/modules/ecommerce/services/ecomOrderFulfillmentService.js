import crypto from "node:crypto";
import { db, internalEventBus } from "../../../shared/index.js";
import { getOrCreateStore, parseJsonSafe, ensureDefaultWarehouse } from "./ecomStoreService.js";
import { commitHoldToSaleIssue, releaseHoldToken, postStockMovement } from "./ecomInventoryService.js";
import invoiceService from "./ecomInvoiceService.js";

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

const VALID_STAGE_TRANSITIONS = Object.freeze({
  PENDING_PAYMENT: ["CONFIRMED", "CANCELLED"],
  COD_PENDING: ["CONFIRMED", "PACKED", "CANCELLED"],
  CONFIRMED: ["PACKED", "PARTIALLY_SHIPPED", "SHIPPED", "DELIVERED", "CANCELLED"],
  PACKED: ["READY_FOR_PICKUP", "PARTIALLY_SHIPPED", "SHIPPED", "DELIVERED", "CANCELLED"],
  READY_FOR_PICKUP: ["PARTIALLY_SHIPPED", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  PARTIALLY_SHIPPED: ["SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  SHIPPED: ["IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "RTO"],
  IN_TRANSIT: ["OUT_FOR_DELIVERY", "DELIVERED", "RTO"],
  OUT_FOR_DELIVERY: ["DELIVERED", "RTO"],
  DELIVERED: ["COMPLETED", "RETURNED"],
  COMPLETED: ["RETURNED"],
  RTO: ["CANCELLED", "RETURNED"],
  CANCELLED: [],
  RETURNED: []
});

function stageToLegacyFulfillmentStatus(stage) {
  if (["DELIVERED", "COMPLETED"].includes(stage)) return "COMPLETED";
  if (["PACKED", "READY_FOR_PICKUP", "PARTIALLY_SHIPPED", "SHIPPED", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(stage)) {
    return "IN_PROGRESS";
  }
  if (stage === "CANCELLED" || stage === "RTO" || stage === "RETURNED") return "CANCELLED";
  if (["CONFIRMED", "COD_PENDING"].includes(stage)) return "CONFIRMED";
  return "PENDING";
}

function listOrders(tenantId = 1, storeId = null, filters = {}) {
  const numericTenantId = Number(tenantId) || 1;
  let sql = `
    SELECT * FROM universal_transactions
    WHERE tenant_id = ? AND transaction_type = 'ORDER' AND COALESCE(delete_status, 0) = 0
  `;
  const params = [numericTenantId];

  if (storeId) {
    sql += " AND store_id = ?";
    params.push(Number(storeId));
  }
  if (filters.stage) {
    sql += " AND UPPER(COALESCE(fulfillment_stage, fulfillment_status)) = ?";
    params.push(String(filters.stage).toUpperCase());
  }
  if (filters.paymentStatus) {
    sql += " AND UPPER(payment_status) = ?";
    params.push(String(filters.paymentStatus).toUpperCase());
  }
  if (filters.customerPhone) {
    sql += " AND customer_phone LIKE ?";
    params.push(`%${String(filters.customerPhone).replace(/\D/g, "")}%`);
  }
  if (filters.search) {
    const q = `%${String(filters.search).trim()}%`;
    sql += " AND (reference_code LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)";
    params.push(q, q, q);
  }

  sql += " ORDER BY id DESC LIMIT ? OFFSET ?";
  const limit = Math.min(200, Math.max(1, Number(filters.limit || 50)));
  const offset = Math.max(0, Number(filters.offset || 0));
  params.push(limit, offset);

  const orders = db.prepare(sql).all(...params);
  if (orders.length === 0) return [];

  const orderIds = orders.map((o) => o.id);
  const ph = orderIds.map(() => "?").join(",");
  const allItems = db.prepare(`SELECT * FROM universal_transaction_items WHERE transaction_id IN (${ph}) ORDER BY id ASC`).all(...orderIds);

  return orders.map((o) => ({
    ...o,
    shippingAddress: parseJsonSafe(o.shipping_address_json, {}),
    attribution: parseJsonSafe(o.attribution_json, {}),
    items: allItems.filter((i) => Number(i.transaction_id) === Number(o.id))
  }));
}

function getOrderDetail(tenantId = 1, orderIdOrRef) {
  const numericTenantId = Number(tenantId) || 1;
  const order = db.prepare(`
    SELECT * FROM universal_transactions
    WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
      AND (id = ? OR reference_code = ?)
    LIMIT 1
  `).get(numericTenantId, orderIdOrRef, String(orderIdOrRef));
  if (!order) {
    const err = new Error("Order not found.");
    err.statusCode = 404;
    throw err;
  }

  const items = db.prepare("SELECT * FROM universal_transaction_items WHERE transaction_id = ? ORDER BY id ASC").all(order.id);
  const shipments = db.prepare("SELECT * FROM ecom_shipments WHERE transaction_id = ? AND tenant_id = ? ORDER BY id DESC").all(order.id, numericTenantId);
  const payments = db.prepare("SELECT * FROM ecom_payment_attempts WHERE transaction_id = ? AND tenant_id = ? ORDER BY id DESC").all(order.id, numericTenantId);
  const returns = db.prepare("SELECT * FROM ecom_returns WHERE transaction_id = ? AND tenant_id = ? ORDER BY id DESC").all(order.id, numericTenantId);
  const invoice = db.prepare("SELECT * FROM ecom_sales_invoices WHERE transaction_id = ? AND tenant_id = ?").get(order.id, numericTenantId);

  return {
    ...order,
    shippingAddress: parseJsonSafe(order.shipping_address_json, {}),
    billingAddress: parseJsonSafe(order.billing_address_json, {}),
    attribution: parseJsonSafe(order.attribution_json, {}),
    items,
    shipments: shipments.map((s) => ({
      ...s,
      items: db.prepare("SELECT * FROM ecom_shipment_items WHERE shipment_id = ?").all(s.id)
    })),
    payments,
    returns,
    invoice: invoice || null
  };
}

/**
 * Ensures reserved stock on an order is committed permanently to SALE_ISSUE once,
 * recording exact Moving-Average COGS on order & line items.
 */
async function ensureStockIssuedForOrder(tenantId, order, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  if (order.hold_id) {
    const activeHolds = db.prepare(`
      SELECT COUNT(*) AS cnt FROM catalog_inventory_holds
      WHERE tenant_id = ? AND hold_token = ? AND status = 'ACTIVE'
    `).get(numericTenantId, order.hold_id)?.cnt || 0;

    if (Number(activeHolds) > 0) {
      const issued = await commitHoldToSaleIssue(numericTenantId, order.store_id, order.hold_id, order.id, actorUserId);
      let cogsTotal = 0;
      for (const iss of issued) {
        cogsTotal = round2(cogsTotal + iss.unitCostCogs * iss.quantity);
        db.prepare(`
          UPDATE universal_transaction_items
          SET unit_cost_cogs = ?
          WHERE transaction_id = ? AND variant_id = ?
        `).run(iss.unitCostCogs, order.id, iss.variantId);
      }
      db.prepare("UPDATE universal_transactions SET cogs_total = ? WHERE id = ?").run(cogsTotal, order.id);
      return cogsTotal;
    }
  }
  return Number(order.cogs_total || 0);
}

/**
 * Transition order stage safely, committing stock if target reaches store.stock_deduction_stage
 * or restoring stock cleanly on cancellation.
 */
async function transitionOrderStage(tenantId = 1, orderIdOrRef, nextStageRaw, { notes = null, actorUserId = "system" } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const order = getOrderDetail(numericTenantId, orderIdOrRef);
  const currentStage = String(order.fulfillment_stage || "PENDING_PAYMENT").toUpperCase();
  const nextStage = String(nextStageRaw || "").toUpperCase();

  if (currentStage === nextStage) return order;

  const allowedNext = VALID_STAGE_TRANSITIONS[currentStage] || [];
  if (!allowedNext.includes(nextStage)) {
    const err = new Error(`Invalid order stage transition from '${currentStage}' to '${nextStage}'.`);
    err.statusCode = 400;
    err.code = "INVALID_STATE_TRANSITION";
    throw err;
  }

  const store = getOrCreateStore(numericTenantId, { storeId: order.store_id, actorUserId });
  const deductionStage = String(store.stock_deduction_stage || "CONFIRMED").toUpperCase();

  // Trigger stock issue when reaching configured deduction milestone
  if (
    (deductionStage === "CONFIRMED" && nextStage === "CONFIRMED") ||
    (deductionStage === "PACKED" && ["PACKED", "SHIPPED"].includes(nextStage)) ||
    (deductionStage === "SHIPPED" && ["SHIPPED", "PARTIALLY_SHIPPED", "DELIVERED"].includes(nextStage))
  ) {
    await ensureStockIssuedForOrder(numericTenantId, order, actorUserId);
  }

  // Release holds or restock already issued units when cancelled
  if (nextStage === "CANCELLED") {
    const activeHolds = order.hold_id
      ? db.prepare("SELECT COUNT(*) AS cnt FROM catalog_inventory_holds WHERE tenant_id = ? AND hold_token = ? AND status = 'ACTIVE'").get(numericTenantId, order.hold_id)?.cnt || 0
      : 0;

    if (Number(activeHolds) > 0) {
      await releaseHoldToken(numericTenantId, order.hold_id, actorUserId);
    } else {
      // Check if SALE_ISSUE occurred for this order and reverse via ADJUSTMENT_IN if not already reversed
      const issuedMoves = db.prepare(`
        SELECT variant_id, ABS(quantity_delta) AS qty, unit_cost, warehouse_id
        FROM ecom_inventory_movements
        WHERE tenant_id = ? AND reference_type = 'ORDER' AND reference_id = ? AND movement_type = 'SALE_ISSUE'
      `).all(numericTenantId, String(order.id));
      for (const m of issuedMoves) {
        await postStockMovement(numericTenantId, {
          storeId: order.store_id,
          warehouseId: m.warehouse_id,
          variantId: m.variant_id,
          movementType: "ADJUSTMENT_IN",
          quantity: m.qty,
          unitCost: m.unit_cost,
          referenceType: "ORDER_CANCEL",
          referenceId: String(order.id),
          reason: `Order ${order.reference_code} cancelled`,
          idempotencyKey: `CANCEL_RESTOCK_${order.id}_${m.variant_id}`,
          actorUserId
        });
      }
    }
  }

  const legacyStatus = stageToLegacyFulfillmentStatus(nextStage);
  db.prepare(`
    UPDATE universal_transactions
    SET fulfillment_stage = ?,
        fulfillment_status = ?,
        notes = COALESCE(?, notes),
        updated_by = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND tenant_id = ?
  `).run(nextStage, legacyStatus, notes, String(actorUserId), order.id, numericTenantId);

  // Auto-generate sequential Sales Tax Invoice upon confirmation if not issued yet
  if (nextStage === "CONFIRMED") {
    try {
      // invoiceService imported at module top
      invoiceService.issueSalesInvoiceForOrder(numericTenantId, order.id);
    } catch (_) {}
  }

  // Emit workflow event
  try {
    // Dispatch domain events via internalEventBus
    if (nextStage === "CONFIRMED") {
      await internalEventBus.emitDomainEventAsync("order.confirmed", { tenantId: numericTenantId, transactionId: order.id, referenceCode: order.reference_code, storeId: order.store_id, customerPhone: order.customer_phone, grandTotal: order.grand_total });
    } else if (nextStage === "SHIPPED") {
      await internalEventBus.emitDomainEventAsync("order.shipped", { tenantId: numericTenantId, transactionId: order.id, referenceCode: order.reference_code, storeId: order.store_id, customerPhone: order.customer_phone });
    } else if (nextStage === "DELIVERED" || nextStage === "COMPLETED") {
      await internalEventBus.emitDomainEventAsync("order.delivered", { tenantId: numericTenantId, transactionId: order.id, referenceCode: order.reference_code, storeId: order.store_id, customerPhone: order.customer_phone });
    }
  } catch (_) {}

  return getOrderDetail(numericTenantId, order.id);
}

/**
 * Create Full or Partial Shipment + Assign Courier & AWB Tracking.
 */
async function createShipment(tenantId = 1, orderIdOrRef, data = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const order = getOrderDetail(numericTenantId, orderIdOrRef);
  if (["CANCELLED", "RETURNED"].includes(String(order.fulfillment_stage || "").toUpperCase())) {
    const err = new Error(`Cannot create shipment for a ${order.fulfillment_stage} order.`);
    err.statusCode = 400;
    throw err;
  }

  const wh = data.warehouse_id
    ? db.prepare("SELECT * FROM ecom_warehouses WHERE id = ? AND tenant_id = ?").get(data.warehouse_id, numericTenantId)
    : ensureDefaultWarehouse(numericTenantId, order.store_id);

  // Ensure stock is issued cleanly at latest before shipping
  await ensureStockIssuedForOrder(numericTenantId, order, actorUserId);

  const reqLines = Array.isArray(data.items) && data.items.length > 0
    ? data.items
    : order.items
      .filter((i) => Number(i.fulfilled_qty || 0) < Number(i.quantity))
      .map((i) => ({ transactionItemId: i.id, variantId: i.variant_id, quantity: Number(i.quantity) - Number(i.fulfilled_qty || 0) }));

  if (reqLines.length === 0) {
    const err = new Error("All line items on this order have already been shipped.");
    err.statusCode = 400;
    throw err;
  }

  const verifiedLines = [];
  for (const rl of reqLines) {
    const txnItem = order.items.find((i) =>
      (rl.transactionItemId && Number(i.id) === Number(rl.transactionItemId)) ||
      Number(i.variant_id) === Number(rl.variantId)
    );
    if (!txnItem) {
      const err = new Error("Order line item not found for shipment.");
      err.statusCode = 404;
      throw err;
    }
    const shipQty = Math.max(1, parseInt(rl.quantity || 1, 10));
    const remaining = Number(txnItem.quantity) - Number(txnItem.fulfilled_qty || 0);
    if (shipQty > remaining) {
      const err = new Error(`Cannot ship ${shipQty} units for ${txnItem.item_title}; only ${remaining} remaining.`);
      err.statusCode = 400;
      throw err;
    }
    verifiedLines.push({ txnItem, shipQty });
  }

  const shipNumber = data.shipment_number || `SHP-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const shipStatus = String(data.status || (data.awb_number ? "SHIPPED" : "PACKED")).toUpperCase();

  const ins = db.prepare(`
    INSERT INTO ecom_shipments (
      tenant_id, store_id, transaction_id, warehouse_id, shipment_number, status,
      courier_name, awb_number, tracking_url, shipping_cost, weight_grams, notes,
      packed_at, shipped_at, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?, ?)
  `).run(
    numericTenantId,
    order.store_id,
    order.id,
    wh.id,
    shipNumber,
    shipStatus,
    data.courier_name || null,
    data.awb_number || null,
    data.tracking_url || null,
    Number(data.shipping_cost || 0),
    Number(data.weight_grams || 0),
    data.notes || null,
    shipStatus === "SHIPPED" ? new Date().toISOString().slice(0, 19).replace("T", " ") : null,
    String(actorUserId)
  );
  const shipmentId = Number(ins.lastInsertRowid);

  for (const vl of verifiedLines) {
    db.prepare(`
      INSERT INTO ecom_shipment_items (tenant_id, shipment_id, transaction_item_id, variant_id, quantity)
      VALUES (?, ?, ?, ?, ?)
    `).run(numericTenantId, shipmentId, vl.txnItem.id, vl.txnItem.variant_id || 0, vl.shipQty);

    db.prepare(`
      UPDATE universal_transaction_items
      SET fulfilled_qty = fulfilled_qty + ?
      WHERE id = ?
    `).run(vl.shipQty, vl.txnItem.id);
  }

  // Derive overall order fulfillment stage from line items
  const refreshedItems = db.prepare("SELECT * FROM universal_transaction_items WHERE transaction_id = ?").all(order.id);
  const allFulfilled = refreshedItems.every((i) => Number(i.fulfilled_qty || 0) >= Number(i.quantity));
  const nextOrderStage = shipStatus === "PACKED"
    ? "PACKED"
    : (allFulfilled ? "SHIPPED" : "PARTIALLY_SHIPPED");

  db.prepare(`
    UPDATE universal_transactions
    SET fulfillment_stage = ?, fulfillment_status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND tenant_id = ?
  `).run(nextOrderStage, stageToLegacyFulfillmentStatus(nextOrderStage), String(actorUserId), order.id, numericTenantId);

  if (nextOrderStage === "SHIPPED") {
    try {
      await internalEventBus.emitDomainEventAsync("order.shipped", {
        tenantId: numericTenantId,
        transactionId: order.id,
        referenceCode: order.reference_code,
        shipmentNumber: shipNumber,
        courierName: data.courier_name || null,
        awbNumber: data.awb_number || null,
        customerPhone: order.customer_phone
      });
    } catch (_) {}
  }

  return {
    shipment: db.prepare("SELECT * FROM ecom_shipments WHERE id = ?").get(shipmentId),
    order: getOrderDetail(numericTenantId, order.id)
  };
}

async function updateShipmentStatus(tenantId = 1, shipmentId, data = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const ship = db.prepare("SELECT * FROM ecom_shipments WHERE id = ? AND tenant_id = ?").get(shipmentId, numericTenantId);
  if (!ship) {
    const err = new Error("Shipment not found.");
    err.statusCode = 404;
    throw err;
  }

  const nextStatus = String(data.status || ship.status).toUpperCase();
  const nowStr = new Date().toISOString().slice(0, 19).replace("T", " ");

  db.prepare(`
    UPDATE ecom_shipments
    SET status = ?,
        courier_name = COALESCE(?, courier_name),
        awb_number = COALESCE(?, awb_number),
        tracking_url = COALESCE(?, tracking_url),
        shipped_at = CASE WHEN ? = 'SHIPPED' AND shipped_at IS NULL THEN ? ELSE shipped_at END,
        delivered_at = CASE WHEN ? = 'DELIVERED' AND delivered_at IS NULL THEN ? ELSE delivered_at END,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND tenant_id = ?
  `).run(
    nextStatus,
    data.courier_name || null,
    data.awb_number || null,
    data.tracking_url || null,
    nextStatus, nowStr,
    nextStatus, nowStr,
    shipmentId,
    numericTenantId
  );

  // Sync parent order stage if all items delivered
  if (["SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "RTO"].includes(nextStatus)) {
    const order = getOrderDetail(numericTenantId, ship.transaction_id);
    const allItemsShipped = order.items.every((i) => Number(i.fulfilled_qty || 0) >= Number(i.quantity));
    const targetOrderStage = nextStatus === "DELIVERED" && allItemsShipped
      ? "DELIVERED"
      : (nextStatus === "SHIPPED" && !allItemsShipped ? "PARTIALLY_SHIPPED" : nextStatus);

    db.prepare(`
      UPDATE universal_transactions
      SET fulfillment_stage = ?, fulfillment_status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND tenant_id = ?
    `).run(targetOrderStage, stageToLegacyFulfillmentStatus(targetOrderStage), String(actorUserId), order.id, numericTenantId);

    if (nextStatus === "DELIVERED") {
      try {
        await internalEventBus.emitDomainEventAsync("order.delivered", {
          tenantId: numericTenantId,
          transactionId: order.id,
          referenceCode: order.reference_code,
          customerPhone: order.customer_phone
        });
      } catch (_) {}
    }
  }

  return {
    shipment: db.prepare("SELECT * FROM ecom_shipments WHERE id = ?").get(shipmentId),
    order: getOrderDetail(numericTenantId, ship.transaction_id)
  };
}

export {
  VALID_STAGE_TRANSITIONS,
  listOrders,
  getOrderDetail,
  ensureStockIssuedForOrder,
  transitionOrderStage,
  createShipment,
  updateShipmentStatus
};

export default {
  VALID_STAGE_TRANSITIONS,
  listOrders,
  getOrderDetail,
  ensureStockIssuedForOrder,
  transitionOrderStage,
  createShipment,
  updateShipmentStatus
};