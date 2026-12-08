import { db } from "../../../shared/index.js";
import { getOrCreateStore, parseJsonSafe } from "./ecomStoreService.js";

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Generates an immutable sequential Sales Tax Invoice snapshot for an order.
 * Idempotent per order: returns existing invoice if already issued.
 */
function issueSalesInvoiceForOrder(tenantId = 1, orderId) {
  const numericTenantId = Number(tenantId) || 1;
  const existing = db.prepare(`
    SELECT * FROM ecom_sales_invoices WHERE transaction_id = ? AND tenant_id = ?
  `).get(orderId, numericTenantId);
  if (existing) {
    return { ...existing, snapshot: parseJsonSafe(existing.snapshot_json, {}) };
  }

  const order = db.prepare(`
    SELECT * FROM universal_transactions WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
  `).get(orderId, numericTenantId);
  if (!order) {
    const err = new Error("Order not found.");
    err.statusCode = 404;
    throw err;
  }

  const store = getOrCreateStore(numericTenantId, { storeId: order.store_id });
  const items = db.prepare("SELECT * FROM universal_transaction_items WHERE transaction_id = ? ORDER BY id ASC").all(order.id);
  const shippingAddr = parseJsonSafe(order.shipping_address_json, {});

  // Reserve next sequential invoice number cleanly
  const seqNum = Number(store.next_invoice_seq || 1);
  const yyyy = new Date().getUTCFullYear();
  const prefix = String(store.invoice_prefix || "INV").trim().toUpperCase();
  const invoiceNumber = `${prefix}-${yyyy}-${String(seqNum).padStart(5, "0")}`;
  db.prepare("UPDATE ecom_stores SET next_invoice_seq = next_invoice_seq + 1 WHERE id = ?").run(store.id);

  const taxableAmount = round2(Math.max(0, Number(order.subtotal_amount || 0) - Number(order.discount_amount || 0)));
  const invoiceDate = new Date().toISOString().slice(0, 10);

  const snapshot = {
    invoiceNumber,
    invoiceDate,
    orderReference: order.reference_code,
    seller: {
      storeName: store.store_name,
      legalName: store.legal_name || store.store_name,
      gstin: store.gstin || null,
      stateCode: store.state_code,
      stateName: store.state_name,
      address: store.address || {}
    },
    buyer: {
      name: order.customer_name,
      phone: order.customer_phone,
      email: order.customer_email,
      gstin: shippingAddr?.gstin || null,
      stateCode: shippingAddr?.stateCode || shippingAddr?.state_code || store.state_code,
      address: shippingAddr
    },
    items: items.map((i) => ({
      title: i.item_title,
      variantLabel: i.variant_label,
      sku: i.variant_sku,
      hsnSacCode: i.hsn_sac_code || null,
      quantity: Number(i.quantity),
      unitPrice: Number(i.unit_price),
      discountAmount: Number(i.discount_amount || 0),
      taxPercent: Number(i.tax_percent || 0),
      cgstAmount: Number(i.cgst_amount || 0),
      sgstAmount: Number(i.sgst_amount || 0),
      igstAmount: Number(i.igst_amount || 0),
      taxAmount: Number(i.tax_amount || 0),
      lineTotal: Number(i.line_total || 0)
    })),
    totals: {
      subtotal: Number(order.subtotal_amount || 0),
      discount: Number(order.discount_amount || 0),
      taxableAmount,
      cgstTotal: Number(order.cgst_total || 0),
      sgstTotal: Number(order.sgst_total || 0),
      igstTotal: Number(order.igst_total || 0),
      taxTotal: Number(order.tax_amount || 0),
      shippingFee: Number(order.shipping_fee || 0),
      codFee: Number(order.cod_fee || 0),
      grandTotal: Number(order.grand_total || 0),
      currency: order.currency || "INR"
    }
  };

  const ins = db.prepare(`
    INSERT INTO ecom_sales_invoices (
      tenant_id, store_id, transaction_id, invoice_number, invoice_date,
      seller_gstin, seller_state_code, buyer_name, buyer_gstin, buyer_state_code,
      taxable_amount, cgst_amount, sgst_amount, igst_amount, shipping_amount, discount_amount,
      grand_total, snapshot_json, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ISSUED')
  `).run(
    numericTenantId,
    store.id,
    order.id,
    invoiceNumber,
    invoiceDate,
    store.gstin || null,
    store.state_code,
    order.customer_name,
    shippingAddr?.gstin || null,
    shippingAddr?.stateCode || shippingAddr?.state_code || store.state_code,
    taxableAmount,
    Number(order.cgst_total || 0),
    Number(order.sgst_total || 0),
    Number(order.igst_total || 0),
    Number(order.shipping_fee || 0),
    Number(order.discount_amount || 0),
    Number(order.grand_total || 0),
    JSON.stringify(snapshot)
  );

  const row = db.prepare("SELECT * FROM ecom_sales_invoices WHERE id = ?").get(ins.lastInsertRowid);
  return { ...row, snapshot };
}

function getSalesInvoiceByOrder(tenantId = 1, orderId) {
  const numericTenantId = Number(tenantId) || 1;
  const existing = db.prepare(`
    SELECT * FROM ecom_sales_invoices WHERE transaction_id = ? AND tenant_id = ?
  `).get(orderId, numericTenantId);
  if (existing) {
    return { ...existing, snapshot: parseJsonSafe(existing.snapshot_json, {}) };
  }
  return issueSalesInvoiceForOrder(numericTenantId, orderId);
}

function listCreditNotes(tenantId = 1, storeId = null) {
  const numericTenantId = Number(tenantId) || 1;
  let sql = "SELECT * FROM ecom_credit_notes WHERE tenant_id = ?";
  const params = [numericTenantId];
  if (storeId) {
    sql += " AND store_id = ?";
    params.push(Number(storeId));
  }
  sql += " ORDER BY id DESC LIMIT 100";
  return db.prepare(sql).all(...params).map((cn) => ({
    ...cn,
    snapshot: parseJsonSafe(cn.snapshot_json, {})
  }));
}

/**
 * Generates clean HTML GST Tax Invoice suitable for browser print / PDF download.
 */
function renderSalesInvoiceHtml(tenantId = 1, orderId) {
  const inv = getSalesInvoiceByOrder(tenantId, orderId);
  const s = inv.snapshot || {};
  const linesHtml = (s.items || []).map((item, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td>${escapeHtml(item.title)}${item.variantLabel ? ` (${escapeHtml(item.variantLabel)})` : ""}<br><small>SKU: ${escapeHtml(item.sku || "-")}</small></td>
      <td>${escapeHtml(item.hsnSacCode || "-")}</td>
      <td style="text-align:right">${item.quantity}</td>
      <td style="text-align:right">₹${Number(item.unitPrice).toFixed(2)}</td>
      <td style="text-align:right">₹${Number(item.discountAmount || 0).toFixed(2)}</td>
      <td style="text-align:right">${Number(item.taxPercent || 0)}%</td>
      <td style="text-align:right">₹${Number(item.taxAmount || 0).toFixed(2)}</td>
      <td style="text-align:right"><strong>₹${Number(item.lineTotal || 0).toFixed(2)}</strong></td>
    </tr>
  `).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Tax Invoice ${escapeHtml(inv.invoice_number)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #111827; padding: 32px; max-width: 820px; margin: 0 auto; }
  .header { display: flex; justify-content: space-between; border-bottom: 2px solid #111827; padding-bottom: 16px; margin-bottom: 20px; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
  th, td { border-bottom: 1px solid #E5E7EB; padding: 8px 6px; text-align: left; }
  th { background: #F9FAFB; font-weight: 700; }
  .totals { width: 320px; margin-left: auto; margin-top: 20px; font-size: 13px; }
  .totals div { display: flex; justify-content: space-between; padding: 4px 0; }
  .grand { font-size: 16px; font-weight: 800; border-top: 2px solid #111827; padding-top: 8px; margin-top: 6px; }
</style></head>
<body>
  <div class="header">
    <div>
      <h2 style="margin:0">${escapeHtml(s.seller?.legalName || s.seller?.storeName)}</h2>
      <div>GSTIN: ${escapeHtml(s.seller?.gstin || "Unregistered")} · State: ${escapeHtml(s.seller?.stateCode || "")}</div>
    </div>
    <div style="text-align:right">
      <div style="font-weight:800;font-size:18px">TAX INVOICE</div>
      <div>Invoice No: <strong>${escapeHtml(inv.invoice_number)}</strong></div>
      <div>Order Ref: ${escapeHtml(s.orderReference || "")}</div>
      <div>Date: ${escapeHtml(inv.invoice_date)}</div>
    </div>
  </div>
  <div style="margin-bottom:14px">
    <strong>Bill To / Ship To:</strong> ${escapeHtml(s.buyer?.name || "")} (${escapeHtml(s.buyer?.phone || "")})
    ${s.buyer?.gstin ? `<div>Buyer GSTIN: ${escapeHtml(s.buyer.gstin)}</div>` : ""}
    <div>${escapeHtml(s.buyer?.address?.line1 || s.buyer?.address?.address || "")} ${escapeHtml(s.buyer?.address?.city || "")} ${escapeHtml(s.buyer?.address?.state || "")} ${escapeHtml(s.buyer?.address?.pincode || "")}</div>
  </div>
  <table>
    <thead><tr><th>#</th><th>Item & SKU</th><th>HSN</th><th style="text-align:right">Qty</th><th style="text-align:right">Rate</th><th style="text-align:right">Disc</th><th style="text-align:right">GST%</th><th style="text-align:right">Tax</th><th style="text-align:right">Total</th></tr></thead>
    <tbody>${linesHtml}</tbody>
  </table>
  <div class="totals">
    <div><span>Subtotal (Pre-Tax):</span><span>₹${Number(s.totals?.subtotal || 0).toFixed(2)}</span></div>
    <div><span>Discount:</span><span>-₹${Number(s.totals?.discount || 0).toFixed(2)}</span></div>
    <div><span>CGST:</span><span>₹${Number(s.totals?.cgstTotal || 0).toFixed(2)}</span></div>
    <div><span>SGST:</span><span>₹${Number(s.totals?.sgstTotal || 0).toFixed(2)}</span></div>
    <div><span>IGST:</span><span>₹${Number(s.totals?.igstTotal || 0).toFixed(2)}</span></div>
    <div><span>Shipping & COD:</span><span>₹${(Number(s.totals?.shippingFee || 0) + Number(s.totals?.codFee || 0)).toFixed(2)}</span></div>
    <div class="grand"><span>Grand Total:</span><span>₹${Number(s.totals?.grandTotal || 0).toFixed(2)}</span></div>
  </div>
</body></html>`;
}

export {
  issueSalesInvoiceForOrder,
  getSalesInvoiceByOrder,
  listCreditNotes,
  renderSalesInvoiceHtml
};

export default {
  issueSalesInvoiceForOrder,
  getSalesInvoiceByOrder,
  listCreditNotes,
  renderSalesInvoiceHtml
};