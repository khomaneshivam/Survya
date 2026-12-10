import { db } from "../../../shared/index.js";
import { getOrCreateStore } from "./ecomStoreService.js";

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

/**
 * OPERATING EXPENSES CRUD
 */
function listExpenses(tenantId = 1, storeId = null, { category = null, startDate = null, endDate = null } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });
  let sql = `
    SELECT * FROM ecom_expenses
    WHERE tenant_id = ? AND store_id = ? AND COALESCE(delete_status, 0) = 0
  `;
  const params = [numericTenantId, store.id];
  if (category) {
    sql += " AND UPPER(category) = ?";
    params.push(String(category).toUpperCase());
  }
  if (startDate) {
    sql += " AND expense_date >= ?";
    params.push(startDate);
  }
  if (endDate) {
    sql += " AND expense_date <= ?";
    params.push(endDate);
  }
  sql += " ORDER BY expense_date DESC, id DESC";
  return db.prepare(sql).all(...params);
}

function createExpense(tenantId = 1, storeId, data = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId, actorUserId });
  const title = String(data.title || "").trim();
  const amount = round2(data.amount || 0);
  if (!title || amount <= 0) {
    const err = new Error("Expense title and positive amount are required.");
    err.statusCode = 400;
    throw err;
  }
  const ins = db.prepare(`
    INSERT INTO ecom_expenses (
      tenant_id, store_id, category, title, vendor_name, amount, gst_input_amount,
      expense_date, payment_mode, reference_no, notes, delete_status, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    numericTenantId,
    store.id,
    String(data.category || "OTHER").toUpperCase(),
    title,
    data.vendor_name || null,
    amount,
    round2(data.gst_input_amount || 0),
    data.expense_date || new Date().toISOString().slice(0, 10),
    String(data.payment_mode || "BANK_TRANSFER").toUpperCase(),
    data.reference_no || null,
    data.notes || null,
    String(actorUserId)
  );
  return db.prepare("SELECT * FROM ecom_expenses WHERE id = ?").get(ins.lastInsertRowid);
}

function deleteExpense(tenantId = 1, expenseId) {
  const numericTenantId = Number(tenantId) || 1;
  db.prepare("UPDATE ecom_expenses SET delete_status = 1 WHERE id = ? AND tenant_id = ?").run(expenseId, numericTenantId);
  return { deleted: true, expenseId: Number(expenseId) };
}

/**
 * BI: Sales, COGS, Gross Margin, Expenses & Net Profit P&L Summary
 */
function getSalesAndProfitReport(tenantId = 1, storeId = null, { startDate = null, endDate = null } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });

  let sql = `
    SELECT * FROM universal_transactions
    WHERE tenant_id = ? AND store_id = ? AND transaction_type = 'ORDER'
      AND COALESCE(delete_status, 0) = 0
      AND UPPER(COALESCE(fulfillment_stage, '')) NOT IN ('CANCELLED')
  `;
  const params = [numericTenantId, store.id];
  if (startDate) {
    sql += " AND DATE(created_at) >= ?";
    params.push(startDate);
  }
  if (endDate) {
    sql += " AND DATE(created_at) <= ?";
    params.push(endDate);
  }
  const orders = db.prepare(sql).all(...params);

  let grossOrdersRevenue = 0;
  let discountTotal = 0;
  let taxCollected = 0;
  let shippingCollected = 0;
  let cogsTotal = 0;
  let codOrdersCount = 0;
  let prepaidOrdersCount = 0;

  const capturedMethods = new Map();
  try {
    const payRows = db.prepare(`
      SELECT transaction_id, payment_method
      FROM ecom_payment_attempts
      WHERE tenant_id = ? AND store_id = ? AND status = 'CAPTURED'
      ORDER BY id DESC
    `).all(numericTenantId, store.id);
    for (const p of payRows) {
      if (!capturedMethods.has(p.transaction_id)) {
        capturedMethods.set(p.transaction_id, String(p.payment_method || "").toUpperCase());
      }
    }
  } catch (_) {}

  for (const o of orders) {
    grossOrdersRevenue = round2(grossOrdersRevenue + Number(o.grand_total || 0));
    discountTotal = round2(discountTotal + Number(o.discount_amount || 0));
    taxCollected = round2(taxCollected + Number(o.tax_amount || 0));
    shippingCollected = round2(shippingCollected + Number(o.shipping_fee || 0));
    cogsTotal = round2(cogsTotal + Number(o.cogs_total || 0));
    const payStatus = String(o.payment_status || "").toUpperCase();
    const payStage = String(o.fulfillment_stage || "").toUpperCase();
    const capturedMethod = capturedMethods.get(o.id) || "";
    const isCod = payStatus === "COD_PENDING"
      || payStage === "COD_PENDING"
      || capturedMethod === "COD"
      || (payStatus !== "PAID" && payStatus !== "SETTLED" && Number(o.cod_fee || 0) > 0);
    if (isCod) {
      codOrdersCount++;
    } else {
      prepaidOrdersCount++;
    }
  }

  let refundsSql = "SELECT COALESCE(SUM(amount), 0) AS total_refunds FROM ecom_refunds WHERE tenant_id = ? AND store_id = ?";
  const rParams = [numericTenantId, store.id];
  if (startDate) { refundsSql += " AND DATE(processed_at) >= ?"; rParams.push(startDate); }
  if (endDate) { refundsSql += " AND DATE(processed_at) <= ?"; rParams.push(endDate); }
  const totalRefunds = round2(db.prepare(refundsSql).get(...rParams)?.total_refunds || 0);

  const expenses = listExpenses(numericTenantId, store.id, { startDate, endDate });
  const totalExpenses = round2(expenses.reduce((s, e) => s + Number(e.amount || 0), 0));

  const netSalesExclTax = round2(Math.max(0, grossOrdersRevenue - taxCollected - totalRefunds));
  const grossProfit = round2(netSalesExclTax - cogsTotal);
  const netProfit = round2(grossProfit - totalExpenses);
  const orderCount = orders.length;
  const averageOrderValue = orderCount > 0 ? round2(grossOrdersRevenue / orderCount) : 0;

  return {
    storeId: store.id,
    currency: store.currency || "INR",
    orderCount,
    prepaidOrdersCount,
    codOrdersCount,
    averageOrderValue,
    grossOrdersRevenue,
    discountTotal,
    taxCollected,
    shippingCollected,
    totalRefunds,
    netSalesExclTax,
    cogsTotal,
    grossProfit,
    grossMarginPct: netSalesExclTax > 0 ? round2((grossProfit / netSalesExclTax) * 100) : 0,
    totalExpenses,
    netProfit,
    netMarginPct: netSalesExclTax > 0 ? round2((netProfit / netSalesExclTax) * 100) : 0
  };
}

/**
 * BI: Top Products & Category Breakdown
 */
function getProductPerformanceReport(tenantId = 1, storeId = null) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });

  return db.prepare(`
    SELECT uti.catalog_item_id,
           uti.variant_id,
           uti.variant_sku,
           uti.item_title,
           uti.variant_label,
           SUM(uti.quantity) AS units_sold,
           SUM(uti.returned_qty) AS units_returned,
           ROUND(SUM(uti.line_total), 2) AS gross_revenue,
           ROUND(SUM(uti.unit_cost_cogs * uti.quantity), 2) AS total_cogs
    FROM universal_transaction_items uti
    JOIN universal_transactions ut ON ut.id = uti.transaction_id
    WHERE ut.tenant_id = ? AND ut.store_id = ? AND ut.transaction_type = 'ORDER'
      AND COALESCE(ut.delete_status, 0) = 0
      AND UPPER(COALESCE(ut.fulfillment_stage, '')) NOT IN ('CANCELLED')
    GROUP BY uti.catalog_item_id, uti.variant_id, uti.variant_sku, uti.item_title, uti.variant_label
    ORDER BY gross_revenue DESC
    LIMIT 50
  `).all(numericTenantId, store.id).map((r) => ({
    ...r,
    grossProfit: round2(Number(r.gross_revenue || 0) - Number(r.total_cogs || 0))
  }));
}

/**
 * BI: Inventory Valuation, Low-Stock & Slow/Dead-Stock Summary
 */
function getInventoryValuationReport(tenantId = 1, storeId = null) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });

  const balances = db.prepare(`
    SELECT b.*, v.sku, v.title AS variant_title, v.selling_price, ci.title AS product_title, w.name AS warehouse_name
    FROM ecom_inventory_balances b
    JOIN ecom_product_variants v ON v.id = b.variant_id
    JOIN catalog_items ci ON ci.id = b.catalog_item_id
    JOIN ecom_warehouses w ON w.id = b.warehouse_id
    WHERE b.tenant_id = ? AND b.store_id = ? AND COALESCE(v.delete_status, 0) = 0
  `).all(numericTenantId, store.id);

  const totalUnitsOnHand = balances.reduce((s, b) => s + Number(b.on_hand_qty || 0), 0);
  const totalUnitsReserved = balances.reduce((s, b) => s + Number(b.reserved_qty || 0), 0);
  const totalValuation = round2(balances.reduce((s, b) => s + Number(b.total_valuation || 0), 0));
  const retailPotential = round2(balances.reduce((s, b) => s + Number(b.on_hand_qty || 0) * Number(b.selling_price || 0), 0));
  const lowStockItems = balances.filter((b) => Number(b.available_qty || 0) <= Number(b.reorder_point || 5));

  return {
    totalUnitsOnHand,
    totalUnitsReserved,
    totalAvailable: Math.max(0, totalUnitsOnHand - totalUnitsReserved),
    totalValuation,
    retailPotential,
    lowStockCount: lowStockItems.length,
    lowStockItems,
    balances
  };
}

/**
 * BI: GST Tax Summary (Output CGST/SGST/IGST vs Credit Note Reversals vs Purchase ITC)
 */
function getGstTaxReport(tenantId = 1, storeId = null, { startDate = null, endDate = null } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });

  let invSql = "SELECT * FROM ecom_sales_invoices WHERE tenant_id = ? AND store_id = ?";
  const params = [numericTenantId, store.id];
  if (startDate) { invSql += " AND invoice_date >= ?"; params.push(startDate); }
  if (endDate) { invSql += " AND invoice_date <= ?"; params.push(endDate); }
  const invoices = db.prepare(invSql).all(...params);

  let uninvSql = `
    SELECT id, cgst_total, sgst_total, igst_total, tax_amount
    FROM universal_transactions
    WHERE tenant_id = ? AND store_id = ? AND transaction_type = 'ORDER'
      AND COALESCE(delete_status, 0) = 0
      AND UPPER(COALESCE(fulfillment_stage, '')) NOT IN ('CANCELLED', 'RETURNED')
      AND id NOT IN (SELECT transaction_id FROM ecom_sales_invoices WHERE tenant_id = ? AND store_id = ?)
  `;
  const uParams = [numericTenantId, store.id, numericTenantId, store.id];
  if (startDate) { uninvSql += " AND DATE(created_at) >= ?"; uParams.push(startDate); }
  if (endDate) { uninvSql += " AND DATE(created_at) <= ?"; uParams.push(endDate); }
  const uninvoicedOrders = db.prepare(uninvSql).all(...uParams);

  let cnSql = "SELECT * FROM ecom_credit_notes WHERE tenant_id = ? AND store_id = ?";
  const cnParams = [numericTenantId, store.id];
  if (startDate) { cnSql += " AND credit_date >= ?"; cnParams.push(startDate); }
  if (endDate) { cnSql += " AND credit_date <= ?"; cnParams.push(endDate); }
  const creditNotes = db.prepare(cnSql).all(...cnParams);

  let pinvSql = "SELECT * FROM ecom_purchase_invoices WHERE tenant_id = ? AND store_id = ?";
  const pParams = [numericTenantId, store.id];
  if (startDate) { pinvSql += " AND invoice_date >= ?"; pParams.push(startDate); }
  if (endDate) { pinvSql += " AND invoice_date <= ?"; pParams.push(endDate); }
  const purchaseInvoices = db.prepare(pinvSql).all(...pParams);

  const expenses = listExpenses(numericTenantId, store.id, { startDate, endDate });

  let uninvCgst = 0;
  let uninvSgst = 0;
  let uninvIgst = 0;
  for (const u of uninvoicedOrders) {
    const c = Number(u.cgst_total || 0);
    const s = Number(u.sgst_total || 0);
    const ig = Number(u.igst_total || 0);
    if (c + s + ig > 0) {
      uninvCgst += c;
      uninvSgst += s;
      uninvIgst += ig;
    } else if (Number(u.tax_amount || 0) > 0) {
      const half = Number(u.tax_amount) / 2;
      uninvCgst += half;
      uninvSgst += half;
    }
  }
  const uninvoicedOrderTax = round2(uninvCgst + uninvSgst + uninvIgst);

  const invoicedCgst = round2(invoices.reduce((s, i) => s + Number(i.cgst_amount || 0), 0));
  const invoicedSgst = round2(invoices.reduce((s, i) => s + Number(i.sgst_amount || 0), 0));
  const invoicedIgst = round2(invoices.reduce((s, i) => s + Number(i.igst_amount || 0), 0));

  const outCgst = round2(invoicedCgst + uninvCgst - creditNotes.reduce((s, c) => s + Number(c.cgst_amount || 0), 0));
  const outSgst = round2(invoicedSgst + uninvSgst - creditNotes.reduce((s, c) => s + Number(c.sgst_amount || 0), 0));
  const outIgst = round2(invoicedIgst + uninvIgst - creditNotes.reduce((s, c) => s + Number(c.igst_amount || 0), 0));
  const totalOutputGst = round2(outCgst + outSgst + outIgst);

  const inputPurchaseGst = round2(purchaseInvoices.reduce((s, i) => s + Number(i.tax_total || 0), 0));
  const inputExpenseGst = round2(expenses.reduce((s, e) => s + Number(e.gst_input_amount || 0), 0));
  const totalItc = round2(inputPurchaseGst + inputExpenseGst);

  return {
    invoiceCount: invoices.length,
    uninvoicedOrdersCount: uninvoicedOrders.length,
    uninvoicedOrderTax,
    creditNoteCount: creditNotes.length,
    outputTax: {
      cgst: outCgst,
      sgst: outSgst,
      igst: outIgst,
      total: totalOutputGst,
      invoicedTotal: round2(invoicedCgst + invoicedSgst + invoicedIgst),
      uninvoicedTotal: uninvoicedOrderTax
    },
    inputTaxCredit: { purchaseGst: inputPurchaseGst, expenseGst: inputExpenseGst, total: totalItc },
    netGstPayable: round2(totalOutputGst - totalItc)
  };
}

/**
 * BI: WhatsApp Storefront & UTM Attribution Funnel
 */
function getAttributionFunnelReport(tenantId = 1, storeId = null) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });

  const events = db.prepare(`
    SELECT event_type,
           COALESCE(NULLIF(utm_source, ''), 'DIRECT') AS source,
           COALESCE(utm_campaign, '') AS campaign,
           COALESCE(chat_link_id, '') AS chat_link_id,
           COUNT(*) AS event_count,
           ROUND(SUM(monetary_value), 2) AS revenue
    FROM ecom_store_events
    WHERE tenant_id = ? AND store_id = ?
    GROUP BY event_type, source, campaign, chat_link_id
  `).all(numericTenantId, store.id);

  const totalsByEvent = {};
  for (const row of events) {
    totalsByEvent[row.event_type] = (totalsByEvent[row.event_type] || 0) + Number(row.event_count || 0);
  }

  return {
    funnelTotals: {
      storeViews: totalsByEvent.VIEW_STORE || 0,
      productViews: totalsByEvent.VIEW_PRODUCT || 0,
      addToCart: totalsByEvent.ADD_TO_CART || 0,
      checkoutsStarted: totalsByEvent.BEGIN_CHECKOUT || 0,
      ordersCompleted: totalsByEvent.ORDER_COMPLETED || 0
    },
    breakdown: events
  };
}

export {
  listExpenses,
  createExpense,
  deleteExpense,
  getSalesAndProfitReport,
  getProductPerformanceReport,
  getInventoryValuationReport,
  getGstTaxReport,
  getAttributionFunnelReport
};

export default {
  listExpenses,
  createExpense,
  deleteExpense,
  getSalesAndProfitReport,
  getProductPerformanceReport,
  getInventoryValuationReport,
  getGstTaxReport,
  getAttributionFunnelReport
};