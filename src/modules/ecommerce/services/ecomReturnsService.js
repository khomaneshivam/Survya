import crypto from "node:crypto";
import { db, internalEventBus } from "../../../shared/index.js";
import { getOrCreateStore, ensureDefaultWarehouse } from "./ecomStoreService.js";
import { getOrderDetail } from "./ecomOrderFulfillmentService.js";
import { postStockMovement } from "./ecomInventoryService.js";

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

function listReturns(tenantId = 1, storeId = null, { status = null } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  let sql = `
    SELECT r.*, ut.reference_code AS order_reference, ut.customer_name
    FROM ecom_returns r
    JOIN universal_transactions ut ON ut.id = r.transaction_id
    WHERE r.tenant_id = ?
  `;
  const params = [numericTenantId];
  if (storeId) {
    sql += " AND r.store_id = ?";
    params.push(Number(storeId));
  }
  if (status) {
    sql += " AND r.status = ?";
    params.push(String(status).toUpperCase());
  }
  sql += " ORDER BY r.id DESC";
  const rows = db.prepare(sql).all(...params);
  return rows.map((r) => ({
    ...r,
    items: db.prepare("SELECT * FROM ecom_return_items WHERE return_id = ?").all(r.id)
  }));
}

/**
 * Create Customer RMA / Return Request validating return window & remaining returnable quantities.
 */
async function createReturnRequest(tenantId = 1, orderIdOrRef, { items = [], reason = "Customer return", customerNotes = "", actorUserId = "customer" } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const order = getOrderDetail(numericTenantId, orderIdOrRef);

  if (!["DELIVERED", "COMPLETED", "SHIPPED", "PARTIALLY_SHIPPED"].includes(String(order.fulfillment_stage || "").toUpperCase())) {
    const err = new Error(`Returns can only be requested for shipped or delivered orders (current: ${order.fulfillment_stage}).`);
    err.statusCode = 400;
    throw err;
  }

  const reqLines = Array.isArray(items) && items.length > 0
    ? items
    : order.items.map((i) => ({ transactionItemId: i.id, variantId: i.variant_id, quantity: Number(i.quantity) - Number(i.returned_qty || 0) }));

  const validLines = [];
  for (const rl of reqLines) {
    const txnItem = order.items.find((i) =>
      (rl.transactionItemId && Number(i.id) === Number(rl.transactionItemId)) ||
      Number(i.variant_id) === Number(rl.variantId)
    );
    if (!txnItem) {
      const err = new Error("Order line item not found for return.");
      err.statusCode = 404;
      throw err;
    }
    const retQty = Math.max(1, parseInt(rl.quantity || 1, 10));
    const maxReturnable = Number(txnItem.quantity) - Number(txnItem.returned_qty || 0);
    if (retQty > maxReturnable) {
      const err = new Error(`Return quantity (${retQty}) exceeds remaining returnable quantity (${maxReturnable}) for ${txnItem.item_title}.`);
      err.statusCode = 400;
      throw err;
    }
    const perUnitTotal = Number(txnItem.quantity) > 0 ? Number(txnItem.line_total) / Number(txnItem.quantity) : 0;
    validLines.push({
      txnItem,
      retQty,
      refundLineAmount: round2(perUnitTotal * retQty)
    });
  }

  const returnNumber = `RMA-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const totalRefundEstimate = round2(validLines.reduce((s, l) => s + l.refundLineAmount, 0));

  const ins = db.prepare(`
    INSERT INTO ecom_returns (
      tenant_id, store_id, transaction_id, return_number, customer_phone,
      reason, customer_notes, status, refund_amount
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'REQUESTED', ?)
  `).run(
    numericTenantId,
    order.store_id,
    order.id,
    returnNumber,
    order.customer_phone,
    reason || "Customer return",
    customerNotes || null,
    totalRefundEstimate
  );
  const returnId = Number(ins.lastInsertRowid);

  for (const vl of validLines) {
    db.prepare(`
      INSERT INTO ecom_return_items (
        tenant_id, return_id, transaction_item_id, variant_id, quantity, disposition, refund_line_amount
      ) VALUES (?, ?, ?, ?, ?, 'PENDING', ?)
    `).run(numericTenantId, returnId, vl.txnItem.id, vl.txnItem.variant_id || 0, vl.retQty, vl.refundLineAmount);
  }

  try {
    await internalEventBus.emitDomainEventAsync("return.requested", {
      tenantId: numericTenantId,
      returnId,
      returnNumber,
      transactionId: order.id,
      referenceCode: order.reference_code,
      customerPhone: order.customer_phone,
      refundAmount: totalRefundEstimate
    });
  } catch (_) {}

  return listReturns(numericTenantId, order.store_id).find((r) => Number(r.id) === returnId);
}

/**
 * Warehouse QC Inspection -> Restock (RESTOCK) or Write Off (DAMAGED),
 * Issue Sequential Credit Note & Execute Refund Record.
 */
async function inspectReturnAndFinalize(tenantId = 1, returnId, {
  dispositions = [],
  restockingFee = 0,
  refundMode = "ORIGINAL_SOURCE",
  warehouseId = null,
  reject = false,
  actorUserId = "system"
} = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const rma = db.prepare("SELECT * FROM ecom_returns WHERE id = ? AND tenant_id = ?").get(returnId, numericTenantId);
  if (!rma) {
    const err = new Error("Return request not found.");
    err.statusCode = 404;
    throw err;
  }
  if (["REFUNDED", "REJECTED"].includes(rma.status)) {
    const err = new Error(`Return #${rma.return_number} is already finalized (${rma.status}).`);
    err.statusCode = 400;
    throw err;
  }

  if (reject) {
    db.prepare(`
      UPDATE ecom_returns
      SET status = 'REJECTED', inspected_by = ?, inspected_at = UTC_TIMESTAMP()
      WHERE id = ? AND tenant_id = ?
    `).run(String(actorUserId), returnId, numericTenantId);
    return listReturns(numericTenantId, rma.store_id).find((r) => Number(r.id) === Number(returnId));
  }

  const order = getOrderDetail(numericTenantId, rma.transaction_id);
  const store = getOrCreateStore(numericTenantId, { storeId: rma.store_id, actorUserId });
  const wh = warehouseId
    ? db.prepare("SELECT * FROM ecom_warehouses WHERE id = ? AND tenant_id = ?").get(warehouseId, numericTenantId)
    : ensureDefaultWarehouse(numericTenantId, store.id, store.state_code);

  const retItems = db.prepare("SELECT * FROM ecom_return_items WHERE return_id = ?").all(returnId);

  let cnTaxable = 0;
  let cnCgst = 0;
  let cnSgst = 0;
  let cnIgst = 0;
  let cnTotal = 0;

  for (const ri of retItems) {
    const override = dispositions.find((d) =>
      Number(d.returnItemId) === Number(ri.id) || Number(d.variantId) === Number(ri.variant_id)
    );
    const disp = String(override?.disposition || "RESTOCK").toUpperCase();
    const txnItem = order.items.find((i) => Number(i.id) === Number(ri.transaction_item_id));
    const unitCost = Number(txnItem?.unit_cost_cogs || 0);

    if (ri.variant_id) {
      await postStockMovement(numericTenantId, {
        storeId: store.id,
        warehouseId: wh.id,
        variantId: ri.variant_id,
        movementType: disp === "DAMAGED" ? "DAMAGED_WRITE_OFF" : "RETURN_RESTOCK",
        quantity: ri.quantity,
        unitCost,
        referenceType: "RMA",
        referenceId: String(rma.id),
        reason: `RMA ${rma.return_number} (${disp})`,
        idempotencyKey: `RMA_${rma.id}_ITEM_${ri.id}_${disp}`,
        allowNegative: disp === "DAMAGED", // allow damaged tracking even if unit wasn't back in stock
        actorUserId
      });
    }

    db.prepare("UPDATE ecom_return_items SET disposition = ? WHERE id = ?").run(disp, ri.id);
    if (txnItem) {
      db.prepare("UPDATE universal_transaction_items SET returned_qty = returned_qty + ? WHERE id = ?")
        .run(ri.quantity, txnItem.id);

      const ratio = Number(txnItem.quantity) > 0 ? ri.quantity / Number(txnItem.quantity) : 0;
      const lineCgst = round2(Number(txnItem.cgst_amount || 0) * ratio);
      const lineSgst = round2(Number(txnItem.sgst_amount || 0) * ratio);
      const lineIgst = round2(Number(txnItem.igst_amount || 0) * ratio);
      const lineGross = round2(ri.refund_line_amount || Number(txnItem.line_total) * ratio);
      const lineTaxable = round2(Math.max(0, lineGross - lineCgst - lineSgst - lineIgst));

      cnCgst = round2(cnCgst + lineCgst);
      cnSgst = round2(cnSgst + lineSgst);
      cnIgst = round2(cnIgst + lineIgst);
      cnTaxable = round2(cnTaxable + lineTaxable);
      cnTotal = round2(cnTotal + lineGross);
    }
  }

  const netRefund = round2(Math.max(0, cnTotal - Number(restockingFee || 0)));

  // Create Credit Note linked to Sales Invoice
  const salesInv = db.prepare("SELECT * FROM ecom_sales_invoices WHERE transaction_id = ? AND tenant_id = ?").get(order.id, numericTenantId);
  const cnNumber = `CN-${new Date().getUTCFullYear()}-${Date.now().toString().slice(-5)}`;
  const todayStr = new Date().toISOString().slice(0, 10);

  db.prepare(`
    INSERT INTO ecom_credit_notes (
      tenant_id, store_id, sales_invoice_id, transaction_id, return_id,
      credit_note_number, credit_date, taxable_amount, cgst_amount, sgst_amount, igst_amount,
      total_amount, reason, snapshot_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    numericTenantId,
    store.id,
    salesInv?.id || null,
    order.id,
    rma.id,
    cnNumber,
    todayStr,
    cnTaxable,
    cnCgst,
    cnSgst,
    cnIgst,
    netRefund,
    rma.reason,
    JSON.stringify({ creditNoteNumber: cnNumber, returnNumber: rma.return_number, items: retItems, netRefund })
  );

  // Create Refund record when customer paid > 0
  let refundRow = null;
  if (netRefund > 0 && Number(order.amount_paid || 0) > 0) {
    const cappedRefund = Math.min(netRefund, Number(order.amount_paid || 0));
    const refNum = `RFD-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
    const refIns = db.prepare(`
      INSERT INTO ecom_refunds (
        tenant_id, store_id, transaction_id, return_id, refund_number,
        amount, refund_mode, status, reason, processed_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PROCESSED', ?, ?)
    `).run(numericTenantId, store.id, order.id, rma.id, refNum, cappedRefund, String(refundMode).toUpperCase(), rma.reason, String(actorUserId));
    refundRow = db.prepare("SELECT * FROM ecom_refunds WHERE id = ?").get(refIns.lastInsertRowid);
  }

  db.prepare(`
    UPDATE ecom_returns
    SET status = 'REFUNDED',
        refund_amount = ?,
        restocking_fee = ?,
        inspected_by = ?,
        inspected_at = UTC_TIMESTAMP()
    WHERE id = ? AND tenant_id = ?
  `).run(netRefund, Number(restockingFee || 0), String(actorUserId), returnId, numericTenantId);

  // Update order stage if all units returned
  const refreshedLines = db.prepare("SELECT * FROM universal_transaction_items WHERE transaction_id = ?").all(order.id);
  const fullyReturned = refreshedLines.every((l) => Number(l.returned_qty || 0) >= Number(l.quantity));
  if (fullyReturned) {
    db.prepare(`
      UPDATE universal_transactions
      SET fulfillment_stage = 'RETURNED', fulfillment_status = 'CANCELLED', payment_status = CASE WHEN amount_paid > 0 THEN 'REFUNDED' ELSE payment_status END
      WHERE id = ? AND tenant_id = ?
    `).run(order.id, numericTenantId);
  }

  return {
    returnRecord: listReturns(numericTenantId, store.id).find((r) => Number(r.id) === Number(returnId)),
    creditNoteNumber: cnNumber,
    refund: refundRow
  };
}

export {
  listReturns,
  createReturnRequest,
  inspectReturnAndFinalize
};

export default {
  listReturns,
  createReturnRequest,
  inspectReturnAndFinalize
};