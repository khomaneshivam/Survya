import { db } from "../../../shared/index.js";
import { getOrCreateStore, parseJsonSafe } from "./ecomStoreService.js";

function round2(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

/**
 * Promotion & Coupon CRUD
 */
function listPromotions(tenantId = 1, storeId = null, { activeOnly = false } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });
  let sql = `
    SELECT * FROM ecom_promotions
    WHERE tenant_id = ? AND store_id = ? AND COALESCE(delete_status, 0) = 0
  `;
  if (activeOnly) {
    sql += " AND is_active = 1";
  }
  sql += " ORDER BY id DESC";
  return db.prepare(sql).all(numericTenantId, store.id).map((p) => ({
    ...p,
    applicableCategoryIds: parseJsonSafe(p.applicable_category_ids_json, []),
    applicableItemIds: parseJsonSafe(p.applicable_item_ids_json, [])
  }));
}

function createPromotion(tenantId = 1, storeId, data = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });
  const title = String(data.title || data.code || "Store Promo").trim();
  const code = data.code ? String(data.code).trim().toUpperCase() : null;
  const promoType = String(data.promo_type || (code ? "COUPON" : "AUTO_CART")).toUpperCase();
  const discountType = String(data.discount_type || "PERCENTAGE").toUpperCase();
  const discountValue = Math.max(0, Number(data.discount_value || 0));

  if (code) {
    const dup = db.prepare(`
      SELECT id FROM ecom_promotions
      WHERE tenant_id = ? AND store_id = ? AND UPPER(code) = UPPER(?) AND COALESCE(delete_status, 0) = 0
    `).get(numericTenantId, store.id, code);
    if (dup) {
      const err = new Error(`Promo code '${code}' already exists.`);
      err.statusCode = 409;
      throw err;
    }
  }

  const res = db.prepare(`
    INSERT INTO ecom_promotions (
      tenant_id, store_id, code, title, promo_type, discount_type, discount_value,
      min_cart_amount, max_discount_cap, usage_limit_total, usage_limit_per_customer,
      used_count, applicable_category_ids_json, applicable_item_ids_json,
      starts_at, ends_at, is_active, delete_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 0)
  `).run(
    numericTenantId,
    store.id,
    code,
    title,
    promoType,
    discountType,
    discountValue,
    Math.max(0, Number(data.min_cart_amount || 0)),
    data.max_discount_cap !== undefined && data.max_discount_cap !== null ? Number(data.max_discount_cap) : null,
    data.usage_limit_total !== undefined && data.usage_limit_total !== null ? Number(data.usage_limit_total) : null,
    data.usage_limit_per_customer !== undefined && data.usage_limit_per_customer !== null ? Number(data.usage_limit_per_customer) : null,
    data.applicableCategoryIds ? JSON.stringify(data.applicableCategoryIds) : null,
    data.applicableItemIds ? JSON.stringify(data.applicableItemIds) : null,
    data.starts_at || null,
    data.ends_at || null,
    data.is_active === false ? 0 : 1
  );

  return db.prepare("SELECT * FROM ecom_promotions WHERE id = ?").get(res.lastInsertRowid);
}

function updatePromotion(tenantId = 1, promoId, data = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const existing = db.prepare(`
    SELECT * FROM ecom_promotions WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
  `).get(promoId, numericTenantId);
  if (!existing) {
    const err = new Error("Promotion not found.");
    err.statusCode = 404;
    throw err;
  }

  db.prepare(`
    UPDATE ecom_promotions
    SET title = ?,
        discount_type = ?,
        discount_value = ?,
        min_cart_amount = ?,
        max_discount_cap = ?,
        usage_limit_total = ?,
        usage_limit_per_customer = ?,
        starts_at = ?,
        ends_at = ?,
        is_active = ?
    WHERE id = ? AND tenant_id = ?
  `).run(
    data.title ?? existing.title,
    data.discount_type ? String(data.discount_type).toUpperCase() : existing.discount_type,
    data.discount_value !== undefined ? Number(data.discount_value) : existing.discount_value,
    data.min_cart_amount !== undefined ? Number(data.min_cart_amount) : existing.min_cart_amount,
    data.max_discount_cap !== undefined ? data.max_discount_cap : existing.max_discount_cap,
    data.usage_limit_total !== undefined ? data.usage_limit_total : existing.usage_limit_total,
    data.usage_limit_per_customer !== undefined ? data.usage_limit_per_customer : existing.usage_limit_per_customer,
    data.starts_at !== undefined ? data.starts_at : existing.starts_at,
    data.ends_at !== undefined ? data.ends_at : existing.ends_at,
    data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active,
    promoId,
    numericTenantId
  );

  return db.prepare("SELECT * FROM ecom_promotions WHERE id = ?").get(promoId);
}

function resolveTierUnitPrice(variant, catalogItem, qty) {
  let unitPrice = Number(variant?.selling_price ?? catalogItem.base_price ?? 0);
  const tiers = parseJsonSafe(variant?.wholesale_tiers_json, null)
    || parseJsonSafe(catalogItem?.pricing_tiers_json, null)
    || [];
  if (Array.isArray(tiers) && tiers.length > 0) {
    const matched = tiers
      .filter((t) => qty >= Number(t.minQty || 0) && (!t.maxQty || qty <= Number(t.maxQty)))
      .sort((a, b) => Number(b.minQty || 0) - Number(a.minQty || 0))[0];
    if (matched) {
      if (matched.unitPrice !== undefined && matched.unitPrice !== null) {
        unitPrice = Number(matched.unitPrice);
      } else if (matched.discountPct !== undefined) {
        unitPrice = round2(unitPrice * (1 - Number(matched.discountPct) / 100));
      }
    }
  }
  return round2(Math.max(0, unitPrice));
}

function validatePromoEligibility(promo, { subtotalBeforeDiscount, customerPhone, lines }) {
  if (!promo || Number(promo.is_active) === 0 || Number(promo.delete_status) === 1) {
    return { valid: false, reason: "Promo code is inactive or expired." };
  }
  const nowMs = Date.now();
  if (promo.starts_at && new Date(promo.starts_at).getTime() > nowMs) {
    return { valid: false, reason: "Promotion has not started yet." };
  }
  if (promo.ends_at && new Date(promo.ends_at).getTime() < nowMs) {
    return { valid: false, reason: "Promo code has expired." };
  }
  if (promo.usage_limit_total !== null && promo.usage_limit_total !== undefined) {
    if (Number(promo.used_count || 0) >= Number(promo.usage_limit_total)) {
      return { valid: false, reason: "Promo code redemption limit reached." };
    }
  }
  if (customerPhone && promo.usage_limit_per_customer !== null && promo.usage_limit_per_customer !== undefined) {
    const cleanPhone = String(customerPhone).replace(/\D/g, "");
    const usedByCust = db.prepare(`
      SELECT COUNT(*) AS cnt FROM ecom_coupon_redemptions
      WHERE promotion_id = ? AND customer_phone = ?
    `).get(promo.id, cleanPhone)?.cnt || 0;
    if (Number(usedByCust) >= Number(promo.usage_limit_per_customer)) {
      return { valid: false, reason: "You have already used this promo code the maximum allowed times." };
    }
  }

  const eligibleItemIds = parseJsonSafe(promo.applicable_item_ids_json, []);
  const eligibleCatIds = parseJsonSafe(promo.applicable_category_ids_json, []);
  let eligibleSubtotal = 0;

  for (const line of lines) {
    const itemOk = !Array.isArray(eligibleItemIds) || eligibleItemIds.length === 0 || eligibleItemIds.map(Number).includes(Number(line.catalogItemId));
    const catOk = !Array.isArray(eligibleCatIds) || eligibleCatIds.length === 0 || eligibleCatIds.map(Number).includes(Number(line.categoryId));
    if (itemOk && catOk) {
      eligibleSubtotal += Number(line.preTaxAmount || 0);
    }
  }

  if (eligibleSubtotal <= 0) {
    return { valid: false, reason: "Promo code does not apply to items in your cart." };
  }
  if (subtotalBeforeDiscount < Number(promo.min_cart_amount || 0)) {
    return { valid: false, reason: `Minimum order value of ₹${promo.min_cart_amount} required for this promo.` };
  }

  return { valid: true, eligibleSubtotal };
}

/**
 * Authoritative Server-Side Pricing Engine for E-Commerce Storefronts & ERP Orders.
 * Never trusts client-supplied unit prices, discounts, shipping fees, or taxes.
 */
function calculateStoreQuote(tenantId = 1, {
  storeId = null,
  items = [],
  couponCode = null,
  deliveryType = "SHIPPING",
  paymentMethod = "ONLINE",
  buyerStateCode = null,
  shippingPincode = null,
  customerPhone = null
} = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });

  if (!Array.isArray(items) || items.length === 0) {
    const err = new Error("Cart is empty.");
    err.statusCode = 400;
    throw err;
  }

  const lines = [];
  let rawPreTaxSubtotal = 0;
  let totalWeightGrams = 0;

  for (const reqLine of items) {
    const catalogItemId = Number(reqLine.catalogItemId || reqLine.itemId || reqLine.id);
    const variantId = reqLine.variantId ? Number(reqLine.variantId) : null;
    const qty = Math.max(1, parseInt(reqLine.quantity || 1, 10));

    const item = db.prepare(`
      SELECT ci.*, mts.tax_rate AS master_tax_rate, mts.cgst_rate, mts.sgst_rate, mts.igst_rate
      FROM catalog_items ci
      LEFT JOIN master_tax_slabs mts ON mts.id = ci.master_tax_slab_id
      WHERE ci.id = ? AND ci.tenant_id = ? AND COALESCE(ci.delete_status, 0) = 0
    `).get(catalogItemId, numericTenantId);

    if (!item) {
      const err = new Error(`Product #${catalogItemId} not found.`);
      err.statusCode = 404;
      throw err;
    }

    let variant = null;
    if (variantId) {
      variant = db.prepare(`
        SELECT * FROM ecom_product_variants
        WHERE id = ? AND catalog_item_id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
      `).get(variantId, item.id, numericTenantId);
      if (!variant) {
        const err = new Error(`Variant #${variantId} not found for ${item.title}.`);
        err.statusCode = 404;
        throw err;
      }
    } else {
      variant = db.prepare(`
        SELECT * FROM ecom_product_variants
        WHERE catalog_item_id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
        ORDER BY is_default DESC, id ASC LIMIT 1
      `).get(item.id, numericTenantId);
    }

    const moq = Math.max(1, Number(item.min_order_qty || 1));
    if (qty < moq) {
      const err = new Error(`Minimum order quantity for ${item.title} is ${moq}.`);
      err.statusCode = 400;
      err.code = "MOQ_VIOLATION";
      throw err;
    }

    const effectiveTaxPct = Number(
      item.master_tax_rate !== null && item.master_tax_rate !== undefined
        ? item.master_tax_rate
        : (item.gst_percent || item.tax_rate || 0)
    );
    const isTaxInclusive = Number(item.is_tax_inclusive ?? (store.tax_inclusive_default ? 1 : 0)) === 1;
    const unitListPrice = resolveTierUnitPrice(variant, item, qty);

    const grossLine = round2(unitListPrice * qty);
    const preTaxAmount = isTaxInclusive && effectiveTaxPct > 0
      ? round2(grossLine / (1 + effectiveTaxPct / 100))
      : grossLine;

    rawPreTaxSubtotal = round2(rawPreTaxSubtotal + preTaxAmount);
    totalWeightGrams += Number(variant?.weight_grams ?? item.weight_grams ?? 0) * qty;

    lines.push({
      catalogItemId: item.id,
      categoryId: item.category_id,
      variantId: variant?.id || null,
      sku: variant?.sku || item.sku,
      title: item.title,
      variantTitle: variant?.title || null,
      hsnSacCode: item.hsn_sac_code || null,
      quantity: qty,
      unitPrice: unitListPrice,
      isTaxInclusive,
      taxPercent: effectiveTaxPct,
      preTaxAmount,
      grossLineBeforePromo: grossLine,
      discountAmount: 0
    });
  }

  // Evaluate coupon code if provided
  let appliedPromo = null;
  let couponError = null;
  let discountTotal = 0;
  let freeShippingFromPromo = false;

  if (couponCode && String(couponCode).trim()) {
    const cleanCode = String(couponCode).trim().toUpperCase();
    const promo = db.prepare(`
      SELECT * FROM ecom_promotions
      WHERE tenant_id = ? AND store_id = ? AND UPPER(code) = ? AND COALESCE(delete_status, 0) = 0
      LIMIT 1
    `).get(numericTenantId, store.id, cleanCode);

    const check = validatePromoEligibility(promo, {
      subtotalBeforeDiscount: rawPreTaxSubtotal,
      customerPhone,
      lines
    });

    if (!check.valid) {
      couponError = check.reason;
    } else {
      appliedPromo = promo;
      const dType = String(promo.discount_type || "PERCENTAGE").toUpperCase();
      if (dType === "FREE_SHIPPING") {
        freeShippingFromPromo = true;
      } else if (dType === "FIXED_AMOUNT") {
        discountTotal = Math.min(check.eligibleSubtotal, round2(promo.discount_value));
      } else {
        discountTotal = round2((check.eligibleSubtotal * Number(promo.discount_value || 0)) / 100);
      }
      if (promo.max_discount_cap !== null && promo.max_discount_cap !== undefined) {
        discountTotal = Math.min(discountTotal, round2(promo.max_discount_cap));
      }
    }
  }

  // Prorate discount proportionally across pre-tax line items and compute CGST/SGST vs IGST
  const sellerState = String(store.state_code || "MH").toUpperCase().trim();
  const normalizedBuyerState = buyerStateCode ? String(buyerStateCode).toUpperCase().trim() : sellerState;
  const isInterState = normalizedBuyerState !== sellerState;

  let taxableSubtotal = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;
  let taxTotal = 0;
  let allocatedDiscount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (discountTotal > 0 && rawPreTaxSubtotal > 0) {
      const share = i === lines.length - 1
        ? round2(discountTotal - allocatedDiscount)
        : round2((line.preTaxAmount / rawPreTaxSubtotal) * discountTotal);
      line.discountAmount = Math.min(line.preTaxAmount, Math.max(0, share));
      allocatedDiscount = round2(allocatedDiscount + line.discountAmount);
    }

    line.taxableAmount = round2(Math.max(0, line.preTaxAmount - line.discountAmount));
    const lineTax = round2((line.taxableAmount * line.taxPercent) / 100);

    if (isInterState) {
      line.cgstAmount = 0;
      line.sgstAmount = 0;
      line.igstAmount = lineTax;
    } else {
      const half = round2(lineTax / 2);
      line.cgstAmount = half;
      line.sgstAmount = round2(lineTax - half);
      line.igstAmount = 0;
    }
    line.taxAmount = lineTax;
    line.lineTotal = round2(line.taxableAmount + lineTax);

    taxableSubtotal = round2(taxableSubtotal + line.taxableAmount);
    cgstTotal = round2(cgstTotal + line.cgstAmount);
    sgstTotal = round2(sgstTotal + line.sgstAmount);
    igstTotal = round2(igstTotal + line.igstAmount);
    taxTotal = round2(taxTotal + lineTax);
  }

  // Shipping fee computation
  const delivMode = String(deliveryType || "SHIPPING").toUpperCase();
  let shippingFee = 0;
  if (delivMode !== "STORE_PICKUP" && !freeShippingFromPromo) {
    const freeThresh = store.free_shipping_threshold;
    const orderValForShip = round2(taxableSubtotal + taxTotal);
    if (freeThresh !== null && freeThresh !== undefined && orderValForShip >= Number(freeThresh)) {
      shippingFee = 0;
    } else {
      shippingFee = round2(store.flat_shipping_fee || 0);
      // Optional zone override from deliveryZones
      if (shippingPincode && Array.isArray(store.deliveryZones) && store.deliveryZones.length > 0) {
        const prefix = String(shippingPincode).trim().slice(0, 3);
        const zone = store.deliveryZones.find((z) =>
          (Array.isArray(z.pincodePrefixes) && z.pincodePrefixes.includes(prefix)) ||
          (z.stateCode && String(z.stateCode).toUpperCase() === normalizedBuyerState)
        );
        if (zone && zone.flatFee !== undefined) {
          shippingFee = round2(zone.flatFee);
        }
      }
    }
  }

  // COD fee & eligibility
  const payMode = String(paymentMethod || "ONLINE").toUpperCase();
  let codFee = 0;
  const preCodTotal = round2(taxableSubtotal + taxTotal + shippingFee);
  if (payMode === "COD") {
    if (!store.allow_cod) {
      const err = new Error("Cash on Delivery is currently disabled for this store.");
      err.statusCode = 400;
      err.code = "COD_DISABLED";
      throw err;
    }
    if (store.cod_max_amount && preCodTotal > Number(store.cod_max_amount)) {
      const err = new Error(`Cash on Delivery is limited to orders up to ₹${store.cod_max_amount}.`);
      err.statusCode = 400;
      err.code = "COD_LIMIT_EXCEEDED";
      throw err;
    }
    codFee = round2(store.cod_fee || 0);
  }

  const grandTotal = round2(preCodTotal + codFee);

  return {
    storeId: store.id,
    currency: store.currency || "INR",
    sellerStateCode: sellerState,
    buyerStateCode: normalizedBuyerState,
    taxSplitType: isInterState ? "IGST" : "CGST_SGST",
    items: lines,
    rawPreTaxSubtotal,
    discountTotal: allocatedDiscount,
    appliedPromo: appliedPromo ? { id: appliedPromo.id, code: appliedPromo.code, title: appliedPromo.title, discountType: appliedPromo.discount_type } : null,
    couponCode: appliedPromo?.code || null,
    couponError,
    freeShippingApplied: freeShippingFromPromo,
    taxableSubtotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    taxTotal,
    shippingFee,
    codFee,
    totalWeightGrams,
    grandTotal
  };
}

export {
  listPromotions,
  createPromotion,
  updatePromotion,
  calculateStoreQuote,
  validatePromoEligibility
};

export default {
  listPromotions,
  createPromotion,
  updatePromotion,
  calculateStoreQuote,
  validatePromoEligibility
};