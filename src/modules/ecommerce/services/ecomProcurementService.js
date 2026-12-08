import { db } from "../../../shared/index.js";
import { cryptoUtil } from "../../../shared/index.js";
import { getOrCreateStore, parseJsonSafe, slugify, ensureDefaultWarehouse } from "./ecomStoreService.js";
import { postStockMovement } from "./ecomInventoryService.js";

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

function generateDocNumber(prefix, tenantId) {
  const yyyy = new Date().getUTCFullYear();
  const rand = Math.floor(1000 + Math.random() * 9000);
  const t = Date.now().toString().slice(-4);
  return `${prefix}-${yyyy}-T${tenantId}-${rand}${t}`.slice(0, 46);
}

/**
 * SUPPLIERS / VENDORS
 */
function listSuppliers(tenantId = 1, storeId = null, { search = "" } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });
  let sql = `
    SELECT * FROM ecom_suppliers
    WHERE tenant_id = ? AND store_id = ? AND COALESCE(delete_status, 0) = 0
  `;
  const params = [numericTenantId, store.id];
  if (search) {
    const q = `%${String(search).trim()}%`;
    sql += " AND (name LIKE ? OR supplier_code LIKE ? OR gstin LIKE ? OR phone LIKE ?)";
    params.push(q, q, q, q);
  }
  sql += " ORDER BY id DESC";
  return db.prepare(sql).all(...params).map((s) => ({
    ...s,
    address: parseJsonSafe(s.address_json, {}),
    bank_details_encrypted: undefined,
    hasBankDetails: Boolean(s.bank_details_encrypted)
  }));
}

function createSupplier(tenantId = 1, storeId, data = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId, actorUserId });
  const name = String(data.name || "").trim();
  if (!name) {
    const err = new Error("Supplier name is required.");
    err.statusCode = 400;
    throw err;
  }
  const code = String(data.supplier_code || `SUP-${slugify(name).toUpperCase().replace(/-/g, "").slice(0, 8)}-${Date.now().toString().slice(-4)}`).slice(0, 48);
  const bankEnc = data.bankDetails ? cryptoUtil.encrypt(JSON.stringify(data.bankDetails)) : null;

  const ins = db.prepare(`
    INSERT INTO ecom_suppliers (
      tenant_id, store_id, supplier_code, name, contact_name, phone, email, gstin,
      state_code, payment_terms_days, address_json, bank_details_encrypted, opening_balance,
      status, delete_status, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 0, ?)
  `).run(
    numericTenantId,
    store.id,
    code,
    name,
    data.contact_name || null,
    data.phone || null,
    data.email || null,
    data.gstin || null,
    String(data.state_code || store.state_code || "MH").toUpperCase(),
    Number(data.payment_terms_days ?? 30),
    JSON.stringify(data.address || {}),
    bankEnc,
    Number(data.opening_balance || 0),
    String(actorUserId)
  );
  return db.prepare("SELECT * FROM ecom_suppliers WHERE id = ?").get(ins.lastInsertRowid);
}

function updateSupplier(tenantId = 1, supplierId, data = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const existing = db.prepare(`
    SELECT * FROM ecom_suppliers WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
  `).get(supplierId, numericTenantId);
  if (!existing) {
    const err = new Error("Supplier not found.");
    err.statusCode = 404;
    throw err;
  }
  const bankEnc = data.bankDetails !== undefined
    ? (data.bankDetails ? cryptoUtil.encrypt(JSON.stringify(data.bankDetails)) : null)
    : existing.bank_details_encrypted;

  db.prepare(`
    UPDATE ecom_suppliers
    SET name = ?,
        contact_name = ?,
        phone = ?,
        email = ?,
        gstin = ?,
        state_code = ?,
        payment_terms_days = ?,
        address_json = ?,
        bank_details_encrypted = ?,
        status = ?
    WHERE id = ? AND tenant_id = ?
  `).run(
    data.name ?? existing.name,
    data.contact_name !== undefined ? data.contact_name : existing.contact_name,
    data.phone !== undefined ? data.phone : existing.phone,
    data.email !== undefined ? data.email : existing.email,
    data.gstin !== undefined ? data.gstin : existing.gstin,
    data.state_code ? String(data.state_code).toUpperCase() : existing.state_code,
    data.payment_terms_days !== undefined ? Number(data.payment_terms_days) : existing.payment_terms_days,
    data.address !== undefined ? JSON.stringify(data.address) : existing.address_json,
    bankEnc,
    data.status ? String(data.status).toUpperCase() : existing.status,
    supplierId,
    numericTenantId
  );
  return db.prepare("SELECT * FROM ecom_suppliers WHERE id = ?").get(supplierId);
}

/**
 * PURCHASE ORDERS
 */
function listPurchaseOrders(tenantId = 1, storeId = null, { status = null } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });
  let sql = `
    SELECT po.*, s.name AS supplier_name, w.name AS warehouse_name
    FROM ecom_purchase_orders po
    LEFT JOIN ecom_suppliers s ON s.id = po.supplier_id
    LEFT JOIN ecom_warehouses w ON w.id = po.warehouse_id
    WHERE po.tenant_id = ? AND po.store_id = ? AND COALESCE(po.delete_status, 0) = 0
  `;
  const params = [numericTenantId, store.id];
  if (status) {
    sql += " AND po.status = ?";
    params.push(String(status).toUpperCase());
  }
  sql += " ORDER BY po.id DESC";
  const rows = db.prepare(sql).all(...params);
  return rows.map((po) => ({
    ...po,
    items: db.prepare("SELECT * FROM ecom_purchase_order_items WHERE purchase_order_id = ? ORDER BY id ASC").all(po.id)
  }));
}

function getPurchaseOrderById(tenantId = 1, poId) {
  const numericTenantId = Number(tenantId) || 1;
  const po = db.prepare(`
    SELECT po.*, s.name AS supplier_name, s.gstin AS supplier_gstin, w.name AS warehouse_name
    FROM ecom_purchase_orders po
    LEFT JOIN ecom_suppliers s ON s.id = po.supplier_id
    LEFT JOIN ecom_warehouses w ON w.id = po.warehouse_id
    WHERE po.id = ? AND po.tenant_id = ? AND COALESCE(po.delete_status, 0) = 0
  `).get(poId, numericTenantId);
  if (!po) {
    const err = new Error("Purchase order not found.");
    err.statusCode = 404;
    throw err;
  }
  const items = db.prepare("SELECT * FROM ecom_purchase_order_items WHERE purchase_order_id = ? ORDER BY id ASC").all(po.id);
  const receipts = db.prepare("SELECT * FROM ecom_goods_receipts WHERE purchase_order_id = ? ORDER BY id DESC").all(po.id);
  return { ...po, items, receipts };
}

function createPurchaseOrder(tenantId = 1, storeId, data = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId, actorUserId });
  const supplier = db.prepare(`
    SELECT * FROM ecom_suppliers WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
  `).get(data.supplier_id, numericTenantId);
  if (!supplier) {
    const err = new Error("Supplier not found.");
    err.statusCode = 404;
    throw err;
  }

  const wh = data.warehouse_id
    ? db.prepare("SELECT * FROM ecom_warehouses WHERE id = ? AND tenant_id = ?").get(data.warehouse_id, numericTenantId)
    : ensureDefaultWarehouse(numericTenantId, store.id, store.state_code);
  if (!wh) throw new Error("Warehouse not found");

  if (!Array.isArray(data.items) || data.items.length === 0) {
    const err = new Error("Purchase order requires at least one item.");
    err.statusCode = 400;
    throw err;
  }

  let subtotal = 0;
  let taxTotal = 0;
  const preparedLines = [];

  for (const raw of data.items) {
    const variant = db.prepare(`
      SELECT v.*, ci.title AS product_title
      FROM ecom_product_variants v
      JOIN catalog_items ci ON ci.id = v.catalog_item_id
      WHERE v.id = ? AND v.tenant_id = ? AND COALESCE(v.delete_status, 0) = 0
    `).get(raw.variant_id || raw.variantId, numericTenantId);
    if (!variant) {
      const err = new Error(`Variant #${raw.variant_id || raw.variantId} not found.`);
      err.statusCode = 404;
      throw err;
    }
    const qty = Math.max(1, parseInt(raw.ordered_qty ?? raw.quantity ?? 1, 10));
    const unitCost = Math.max(0, Number(raw.unit_cost ?? variant.cost_price ?? 0));
    const taxRate = Math.max(0, Number(raw.tax_rate ?? 0));
    const lineSub = round2(qty * unitCost);
    const lineTax = round2((lineSub * taxRate) / 100);
    subtotal = round2(subtotal + lineSub);
    taxTotal = round2(taxTotal + lineTax);
    preparedLines.push({
      catalog_item_id: variant.catalog_item_id,
      variant_id: variant.id,
      sku: variant.sku,
      title: `${variant.product_title} (${variant.title})`,
      ordered_qty: qty,
      unit_cost: unitCost,
      tax_rate: taxRate,
      tax_amount: lineTax,
      line_total: round2(lineSub + lineTax)
    });
  }

  const freightCost = Math.max(0, Number(data.freight_cost || 0));
  const otherCost = Math.max(0, Number(data.other_cost || 0));
  const grandTotal = round2(subtotal + taxTotal + freightCost + otherCost);
  const poNumber = data.po_number || generateDocNumber("PO", numericTenantId);
  const status = String(data.status || "SENT").toUpperCase();
  const orderDate = data.order_date || new Date().toISOString().slice(0, 10);

  const insPo = db.prepare(`
    INSERT INTO ecom_purchase_orders (
      tenant_id, store_id, supplier_id, warehouse_id, po_number, status, order_date, expected_date,
      subtotal, tax_total, freight_cost, other_cost, grand_total, notes, delete_status, created_by, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).run(
    numericTenantId, store.id, supplier.id, wh.id, poNumber, status, orderDate, data.expected_date || null,
    subtotal, taxTotal, freightCost, otherCost, grandTotal, data.notes || null, String(actorUserId), String(actorUserId)
  );
  const poId = Number(insPo.lastInsertRowid);

  for (const line of preparedLines) {
    db.prepare(`
      INSERT INTO ecom_purchase_order_items (
        tenant_id, purchase_order_id, catalog_item_id, variant_id, sku, title,
        ordered_qty, received_qty, unit_cost, tax_rate, tax_amount, line_total
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `).run(
      numericTenantId, poId, line.catalog_item_id, line.variant_id, line.sku, line.title,
      line.ordered_qty, line.unit_cost, line.tax_rate, line.tax_amount, line.line_total
    );

    if (status !== "DRAFT" && status !== "CANCELLED") {
      db.prepare(`
        UPDATE ecom_inventory_balances
        SET incoming_qty = incoming_qty + ?
        WHERE tenant_id = ? AND variant_id = ? AND warehouse_id = ?
      `).run(line.ordered_qty, numericTenantId, line.variant_id, wh.id);
    }
  }

  return getPurchaseOrderById(numericTenantId, poId);
}

/**
 * Receive Goods (Partial or Full GRN) -> Updates Warehouse Stock, Capitalizes Landed Cost,
 * Recalculates Moving-Average Cost (MAC), and Updates PO Received Status.
 */
async function receiveGoodsAgainstPo(tenantId = 1, poId, data = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const po = getPurchaseOrderById(numericTenantId, poId);
  if (["CANCELLED", "CLOSED"].includes(po.status)) {
    const err = new Error(`Cannot receive goods on a ${po.status} purchase order.`);
    err.statusCode = 400;
    throw err;
  }

  const linesInput = Array.isArray(data.items) && data.items.length > 0
    ? data.items
    : po.items
      .filter((i) => Number(i.received_qty) < Number(i.ordered_qty))
      .map((i) => ({ purchase_order_item_id: i.id, variant_id: i.variant_id, received_qty: Number(i.ordered_qty) - Number(i.received_qty) }));

  if (linesInput.length === 0) {
    const err = new Error("All items on this purchase order have already been received.");
    err.statusCode = 400;
    throw err;
  }

  const freightAlloc = Math.max(0, Number(data.freight_allocated || 0));
  const otherAlloc = Math.max(0, Number(data.other_charges_allocated || 0));
  const extraCharges = freightAlloc + otherAlloc;

  let baseValue = 0;
  const validated = [];
  for (const inp of linesInput) {
    const poItem = po.items.find((i) =>
      (inp.purchase_order_item_id && Number(i.id) === Number(inp.purchase_order_item_id)) ||
      Number(i.variant_id) === Number(inp.variant_id)
    );
    if (!poItem) {
      const err = new Error(`PO line for variant #${inp.variant_id} not found.`);
      err.statusCode = 404;
      throw err;
    }
    const rQty = Math.max(0, parseInt(inp.received_qty || 0, 10));
    const rejQty = Math.max(0, parseInt(inp.rejected_qty || 0, 10));
    if (rQty <= 0 && rejQty <= 0) continue;
    const remaining = Number(poItem.ordered_qty) - Number(poItem.received_qty);
    if (rQty > remaining) {
      const err = new Error(`Received quantity (${rQty}) exceeds pending PO quantity (${remaining}) for SKU ${poItem.sku}.`);
      err.statusCode = 400;
      throw err;
    }
    const unitCost = inp.unit_cost !== undefined ? Number(inp.unit_cost) : Number(poItem.unit_cost || 0);
    baseValue = round2(baseValue + rQty * unitCost);
    validated.push({ poItem, rQty, rejQty, unitCost });
  }

  if (validated.length === 0) {
    const err = new Error("No valid received quantities provided.");
    err.statusCode = 400;
    throw err;
  }

  const grnNumber = data.grn_number || generateDocNumber("GRN", numericTenantId);
  const receivedDate = data.received_date || new Date().toISOString().slice(0, 10);
  const totalValue = round2(baseValue + extraCharges);

  const grnIns = db.prepare(`
    INSERT INTO ecom_goods_receipts (
      tenant_id, store_id, supplier_id, purchase_order_id, warehouse_id, grn_number,
      received_date, freight_allocated, other_charges_allocated, total_value, notes, received_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    numericTenantId, po.store_id, po.supplier_id, po.id, po.warehouse_id, grnNumber,
    receivedDate, freightAlloc, otherAlloc, totalValue, data.notes || null, String(actorUserId)
  );
  const grnId = Number(grnIns.lastInsertRowid);

  for (const row of validated) {
    const shareExtra = baseValue > 0 ? (row.rQty * row.unitCost / baseValue) * extraCharges : 0;
    const landedUnitCost = row.rQty > 0 ? round2(row.unitCost + shareExtra / row.rQty) : row.unitCost;
    const lineTotalCost = round2(row.rQty * landedUnitCost);

    db.prepare(`
      INSERT INTO ecom_goods_receipt_items (
        tenant_id, goods_receipt_id, purchase_order_item_id, catalog_item_id, variant_id,
        received_qty, rejected_qty, unit_cost, landed_unit_cost, total_cost
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      numericTenantId, grnId, row.poItem.id, row.poItem.catalog_item_id, row.poItem.variant_id,
      row.rQty, row.rejQty, row.unitCost, landedUnitCost, lineTotalCost
    );

    if (row.rQty > 0) {
      await postStockMovement(numericTenantId, {
        storeId: po.store_id,
        warehouseId: po.warehouse_id,
        variantId: row.poItem.variant_id,
        movementType: "PURCHASE_RECEIPT",
        quantity: row.rQty,
        unitCost: landedUnitCost,
        referenceType: "GRN",
        referenceId: String(grnId),
        reason: `GRN ${grnNumber} (PO ${po.po_number})`,
        idempotencyKey: `GRN_${grnId}_POI_${row.poItem.id}`,
        actorUserId
      });

      db.prepare(`
        UPDATE ecom_purchase_order_items
        SET received_qty = received_qty + ?
        WHERE id = ?
      `).run(row.rQty, row.poItem.id);

      db.prepare(`
        UPDATE ecom_inventory_balances
        SET incoming_qty = GREATEST(0, incoming_qty - ?)
        WHERE tenant_id = ? AND variant_id = ? AND warehouse_id = ?
      `).run(row.rQty, numericTenantId, row.poItem.variant_id, po.warehouse_id);
    }
  }

  // Recompute PO completion status
  const updatedItems = db.prepare("SELECT * FROM ecom_purchase_order_items WHERE purchase_order_id = ?").all(po.id);
  const allReceived = updatedItems.every((i) => Number(i.received_qty) >= Number(i.ordered_qty));
  const anyReceived = updatedItems.some((i) => Number(i.received_qty) > 0);
  const nextStatus = allReceived ? "RECEIVED" : (anyReceived ? "PARTIALLY_RECEIVED" : po.status);

  db.prepare(`
    UPDATE ecom_purchase_orders SET status = ?, updated_by = ? WHERE id = ? AND tenant_id = ?
  `).run(nextStatus, String(actorUserId), po.id, numericTenantId);

  return {
    grn: db.prepare("SELECT * FROM ecom_goods_receipts WHERE id = ?").get(grnId),
    purchaseOrder: getPurchaseOrderById(numericTenantId, po.id)
  };
}

/**
 * SUPPLIER INVOICES, PAYMENTS & PURCHASE RETURNS
 */
function createPurchaseInvoice(tenantId = 1, storeId, data = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId, actorUserId });
  const supplier = db.prepare("SELECT * FROM ecom_suppliers WHERE id = ? AND tenant_id = ?").get(data.supplier_id, numericTenantId);
  if (!supplier) {
    const err = new Error("Supplier not found.");
    err.statusCode = 404;
    throw err;
  }

  const subtotal = round2(data.subtotal || 0);
  const cgst = round2(data.cgst_amount || 0);
  const sgst = round2(data.sgst_amount || 0);
  const igst = round2(data.igst_amount || 0);
  const taxTotal = round2(data.tax_total !== undefined ? data.tax_total : (cgst + sgst + igst));
  const grandTotal = round2(data.grand_total !== undefined ? data.grand_total : (subtotal + taxTotal));
  const invoiceNumber = String(data.vendor_invoice_number || generateDocNumber("VINV", numericTenantId)).trim();
  const invDate = data.invoice_date || new Date().toISOString().slice(0, 10);

  const ins = db.prepare(`
    INSERT INTO ecom_purchase_invoices (
      tenant_id, store_id, supplier_id, purchase_order_id, goods_receipt_id,
      vendor_invoice_number, invoice_date, due_date, subtotal, cgst_amount, sgst_amount, igst_amount,
      tax_total, grand_total, amount_paid, payment_status, notes, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'UNPAID', ?, ?)
  `).run(
    numericTenantId, store.id, supplier.id, data.purchase_order_id || null, data.goods_receipt_id || null,
    invoiceNumber, invDate, data.due_date || null, subtotal, cgst, sgst, igst,
    taxTotal, grandTotal, data.notes || null, String(actorUserId)
  );
  return db.prepare("SELECT * FROM ecom_purchase_invoices WHERE id = ?").get(ins.lastInsertRowid);
}

function recordSupplierPayment(tenantId = 1, storeId, data = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId, actorUserId });
  const amount = round2(data.amount || 0);
  if (amount <= 0) {
    const err = new Error("Payment amount must be greater than zero.");
    err.statusCode = 400;
    throw err;
  }

  const payNum = data.payment_number || generateDocNumber("SPAY", numericTenantId);
  const ins = db.prepare(`
    INSERT INTO ecom_supplier_payments (
      tenant_id, store_id, supplier_id, purchase_invoice_id, payment_number,
      amount, payment_mode, reference_no, notes, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    numericTenantId, store.id, data.supplier_id, data.purchase_invoice_id || null, payNum,
    amount, String(data.payment_mode || "BANK_TRANSFER").toUpperCase(), data.reference_no || null,
    data.notes || null, String(actorUserId)
  );

  if (data.purchase_invoice_id) {
    const inv = db.prepare("SELECT * FROM ecom_purchase_invoices WHERE id = ? AND tenant_id = ?").get(data.purchase_invoice_id, numericTenantId);
    if (inv) {
      const nextPaid = round2(Number(inv.amount_paid || 0) + amount);
      const nextPayStatus = nextPaid >= Number(inv.grand_total) ? "PAID" : "PARTIALLY_PAID";
      db.prepare("UPDATE ecom_purchase_invoices SET amount_paid = ?, payment_status = ? WHERE id = ?").run(nextPaid, nextPayStatus, inv.id);
    }
  }

  return db.prepare("SELECT * FROM ecom_supplier_payments WHERE id = ?").get(ins.lastInsertRowid);
}

async function createPurchaseReturn(tenantId = 1, storeId, data = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId, actorUserId });
  const wh = data.warehouse_id
    ? db.prepare("SELECT * FROM ecom_warehouses WHERE id = ? AND tenant_id = ?").get(data.warehouse_id, numericTenantId)
    : ensureDefaultWarehouse(numericTenantId, store.id, store.state_code);
  const qty = Math.max(1, parseInt(data.quantity || 1, 10));
  const unitCost = round2(data.unit_cost || 0);
  const totalAmount = round2(qty * unitCost);
  const dnNum = data.debit_note_number || generateDocNumber("DN", numericTenantId);

  const movRes = await postStockMovement(numericTenantId, {
    storeId: store.id,
    warehouseId: wh.id,
    variantId: data.variant_id,
    movementType: "PURCHASE_RETURN",
    quantity: qty,
    unitCost,
    referenceType: "PURCHASE_RETURN",
    referenceId: dnNum,
    reason: data.reason || "Returned to vendor",
    idempotencyKey: `PRET_${dnNum}_${data.variant_id}`,
    actorUserId
  });

  const ins = db.prepare(`
    INSERT INTO ecom_purchase_returns (
      tenant_id, store_id, supplier_id, purchase_order_id, warehouse_id,
      debit_note_number, variant_id, quantity, unit_cost, total_amount, reason, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    numericTenantId, store.id, data.supplier_id, data.purchase_order_id || null, wh.id,
    dnNum, data.variant_id, qty, unitCost || Number(movRes.movement?.unit_cost || 0),
    totalAmount || Number(movRes.movement?.total_cost || 0), data.reason || "Vendor return", String(actorUserId)
  );

  return db.prepare("SELECT * FROM ecom_purchase_returns WHERE id = ?").get(ins.lastInsertRowid);
}

function getSupplierPayablesSummary(tenantId = 1, storeId = null) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });
  const suppliers = listSuppliers(numericTenantId, store.id);
  const invoices = db.prepare("SELECT * FROM ecom_purchase_invoices WHERE tenant_id = ? AND store_id = ?").all(numericTenantId, store.id);
  const payments = db.prepare("SELECT * FROM ecom_supplier_payments WHERE tenant_id = ? AND store_id = ?").all(numericTenantId, store.id);

  const summary = suppliers.map((s) => {
    const supInvs = invoices.filter((i) => Number(i.supplier_id) === Number(s.id));
    const supPays = payments.filter((p) => Number(p.supplier_id) === Number(s.id));
    const billed = round2(supInvs.reduce((acc, i) => acc + Number(i.grand_total || 0), 0));
    const paid = round2(supPays.reduce((acc, p) => acc + Number(p.amount || 0), 0));
    return {
      supplierId: s.id,
      supplierCode: s.supplier_code,
      name: s.name,
      totalBilled: billed,
      totalPaid: paid,
      balancePayable: round2(Number(s.opening_balance || 0) + billed - paid),
      openInvoicesCount: supInvs.filter((i) => i.payment_status !== "PAID").length
    };
  });

  return {
    suppliers: summary,
    recentInvoices: invoices.slice(0, 50),
    recentPayments: payments.slice(0, 50)
  };
}

export {
  listSuppliers,
  createSupplier,
  updateSupplier,
  listPurchaseOrders,
  getPurchaseOrderById,
  createPurchaseOrder,
  receiveGoodsAgainstPo,
  createPurchaseInvoice,
  recordSupplierPayment,
  createPurchaseReturn,
  getSupplierPayablesSummary
};

export default {
  listSuppliers,
  createSupplier,
  updateSupplier,
  listPurchaseOrders,
  getPurchaseOrderById,
  createPurchaseOrder,
  receiveGoodsAgainstPo,
  createPurchaseInvoice,
  recordSupplierPayment,
  createPurchaseReturn,
  getSupplierPayablesSummary
};