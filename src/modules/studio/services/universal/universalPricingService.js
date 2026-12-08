import { db } from "../../../../shared/index.js";
import { masterCacheService } from "../../../../shared/index.js";

/**
 * Universal Multi-Sector Dynamic Pricing & Quotation Engine
 * Evaluates variants, bulk tiers, weekend/seasonal surges, promo codes,
 * add-ons by price mode, master tax slabs/units, and GST itemization.
 */

function formatCurrency(amount, currency = "INR") {
  const num = Number(amount) || 0;
  if (currency === "INR") {
    return `₹${num.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  }
  return `${currency} ${num.toFixed(2)}`;
}

/**
 * Helper to get master tax slab details with cache
 */
function getMasterTaxSlab(tenantId, slabId) {
  if (!slabId) return null;
  const cached = masterCacheService.get(tenantId, "master_tax_slabs");
  if (cached?.byId && cached.byId[slabId]) {
    return cached.byId[slabId];
  }
  return db.prepare("SELECT * FROM master_tax_slabs WHERE tenant_id = ? AND id = ? AND delete_status = 0").get(tenantId, slabId);
}

/**
 * Helper to get master unit details with cache
 */
function getMasterUnit(tenantId, unitId) {
  if (!unitId) return null;
  const cached = masterCacheService.get(tenantId, "master_units");
  if (cached?.byId && cached.byId[unitId]) {
    return cached.byId[unitId];
  }
  return db.prepare("SELECT * FROM master_units WHERE tenant_id = ? AND id = ? AND delete_status = 0").get(tenantId, unitId);
}

/**
 * Calculates a complete deterministic quotation for cart items and add-ons
 */
function calculateCartQuote(tenantId = 1, options = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const fallbackItemId = options.itemId || options.offeringId || options.catalogItemId || options.id || null;
  const rawItems = Array.isArray(options.items)
    ? options.items
    : (fallbackItemId
      ? [{
          itemId: fallbackItemId,
          offeringId: options.offeringId || fallbackItemId,
          catalogItemId: options.catalogItemId || fallbackItemId,
          variantId: options.variantId || null,
          variantSku: options.variantSku || null,
          quantity: options.quantity || 1
        }]
      : []);
  const rawAddons = Array.isArray(options.addOns) ? options.addOns : (options.addonId ? [{ addonId: options.addonId, quantity: 1 }] : []);
  const promoCode = options.promoCode ? String(options.promoCode).trim().toUpperCase() : null;

  // Calculate nights if date range
  let nights = 1;
  if (options.checkIn && options.checkOut) {
    const d1 = new Date(options.checkIn);
    const d2 = new Date(options.checkOut);
    const diff = Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
    nights = Math.max(1, diff || 1);
  }

  // Active pricing rules
  const activeRules = db.prepare(`
    SELECT * FROM catalog_pricing_rules
    WHERE tenant_id = ? AND is_active = 1 AND delete_status = 0
    ORDER BY priority DESC, id ASC
  `).all(numericTenantId);

  // 1. Process Items
  let itemsSubtotal = 0;
  let itemsGstTotal = 0;
  const processedItems = [];

  for (const raw of rawItems) {
    const resolvedItemId = Number(raw.itemId || raw.offeringId || raw.catalogItemId || raw.id);
    if (!resolvedItemId) continue;
    const item = db.prepare(`
      SELECT i.*, mc.name as master_category_name, mu.name as master_unit_name, mu.unit_symbol as master_unit_symbol,
             mt.tax_rate as master_tax_rate, mt.cgst_rate, mt.sgst_rate, mt.igst_rate
      FROM catalog_items i
      LEFT JOIN master_categories mc ON mc.id = i.master_category_id AND mc.delete_status = 0
      LEFT JOIN master_units mu ON mu.id = i.master_unit_id AND mu.delete_status = 0
      LEFT JOIN master_tax_slabs mt ON mt.id = i.master_tax_slab_id AND mt.delete_status = 0
      WHERE i.tenant_id = ? AND i.id = ? AND i.delete_status = 0
    `).get(numericTenantId, resolvedItemId);

    if (!item) continue;

    const rawQty = Math.max(1, Number(raw.quantity) || 1);
    const minOrderQty = Math.max(1, Number(item.min_order_qty) || 1);
    const qty = rawQty;
    let moqWarning = null;
    if (qty < minOrderQty) {
      moqWarning = `Minimum order quantity is ${minOrderQty}`;
    }

    const pricingMode = String(
      raw.pricingMode ||
      item.pricing_mode ||
      (item.inventory_mode === "DATE_RANGE"
        ? "PER_NIGHT"
        : item.inventory_mode === "TIME_SLOT"
        ? "PER_SLOT"
        : item.inventory_mode === "QUOTE_SERVICE"
        ? "CUSTOM_QUOTE"
        : "PER_UNIT_MOQ")
    ).toUpperCase();
    const unitLabel = item.unit_label || item.master_unit_symbol || (
      pricingMode === "PER_NIGHT" ? "night" :
      pricingMode === "PER_SEAT" ? "seat" :
      pricingMode === "PER_SLOT" ? "slot" :
      pricingMode === "CUSTOM_QUOTE" ? "project" : "unit"
    );

    let unitBasePrice = Number(raw.customPrice !== undefined ? raw.customPrice : item.base_price) || 0;
    let variantName = null;

    // Apply per-item tiered MOQ pricing slabs if PER_UNIT_MOQ or tiers configured (and no custom negotiated price)
    let matchedTier = null;
    if (raw.customPrice === undefined && item.pricing_tiers_json) {
      let tiers = [];
      try {
        tiers = typeof item.pricing_tiers_json === "string"
          ? JSON.parse(item.pricing_tiers_json || "[]")
          : (Array.isArray(item.pricing_tiers_json) ? item.pricing_tiers_json : []);
      } catch (_) {}
      if (Array.isArray(tiers) && tiers.length > 0) {
        const sortedTiers = [...tiers]
          .map(t => ({
            minQty: Number(t.minQty ?? t.min_qty ?? 1) || 1,
            maxQty: t.maxQty !== undefined && t.maxQty !== null && t.maxQty !== "" ? Number(t.maxQty) : Infinity,
            unitPrice: t.unitPrice !== undefined ? Number(t.unitPrice) : (t.price !== undefined ? Number(t.price) : null),
            discountPct: t.discountPct !== undefined ? Number(t.discountPct) : (t.discount_pct !== undefined ? Number(t.discount_pct) : null),
            label: t.label || null
          }))
          .sort((a, b) => b.minQty - a.minQty);
        matchedTier = sortedTiers.find(t => qty >= t.minQty && qty <= t.maxQty) || null;
        if (matchedTier) {
          if (matchedTier.unitPrice !== null && !Number.isNaN(matchedTier.unitPrice)) {
            unitBasePrice = matchedTier.unitPrice;
          } else if (matchedTier.discountPct !== null && matchedTier.discountPct > 0) {
            unitBasePrice = Math.max(0, Math.round((unitBasePrice * (1 - matchedTier.discountPct / 100)) * 100) / 100);
          }
        }
      }
    }

    // Check variant override if variantId or sku passed
    if (raw.variantId) {
      try {
        const ecomVar = db.prepare(`
          SELECT id, sku, title, selling_price FROM ecom_product_variants
          WHERE id = ? AND catalog_item_id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
          LIMIT 1
        `).get(Number(raw.variantId), item.id, numericTenantId);
        if (ecomVar) {
          if (ecomVar.selling_price !== undefined && ecomVar.selling_price !== null) {
            unitBasePrice = Number(ecomVar.selling_price);
          }
          variantName = ecomVar.title || ecomVar.sku;
        }
      } catch (_) {}
    } else if (raw.variantSku) {
      let variants = [];
      try {
        variants = typeof item.variants_json === "string" ? JSON.parse(item.variants_json || "[]") : (item.variants_json || []);
      } catch (_) {}
      const matchedVariant = variants.find(v => v.sku === raw.variantSku);
      if (matchedVariant) {
        if (matchedVariant.price !== undefined) unitBasePrice = Number(matchedVariant.price);
        variantName = matchedVariant.name || matchedVariant.sku;
      }
    }

    // Check PER_SLOT / PER_SEAT slot override_price if slotId provided
    if ((pricingMode === "PER_SLOT" || pricingMode === "PER_SEAT") && raw.customPrice === undefined && (raw.slotId || options.slotId)) {
      try {
        const slot = db.prepare(`
          SELECT override_price FROM catalog_availability_slots
          WHERE id = ? AND tenant_id = ? LIMIT 1
        `).get(Number(raw.slotId || options.slotId), numericTenantId);
        if (slot && slot.override_price !== null && Number(slot.override_price) > 0) {
          unitBasePrice = Number(slot.override_price);
        }
      } catch (_) {}
    }

    // Multiply by nights if inventory_mode is DATE_RANGE or pricing_mode is PER_NIGHT
    const lineNights = (item.inventory_mode === "DATE_RANGE" || pricingMode === "PER_NIGHT") ? nights : 1;
    let lineRawSubtotal = pricingMode === "CUSTOM_QUOTE" && raw.customPrice === undefined
      ? 0
      : (unitBasePrice * qty * lineNights);

    // Apply item-specific dynamic rules (bulk tier, weekend surge, seasonal)
    let itemDiscountAmount = 0;
    let ruleAppliedTitle = null;

    for (const rule of activeRules) {
      if (rule.catalog_item_id && rule.catalog_item_id !== item.id) continue;
      if (rule.master_category_id && rule.master_category_id !== item.master_category_id) continue;

      let criteria = {};
      try {
        criteria = typeof rule.criteria_json === "string" ? JSON.parse(rule.criteria_json || "{}") : (rule.criteria_json || {});
      } catch (_) {}

      // Bulk tier check
      if (rule.rule_type === "BULK_TIER") {
        const minQty = Number(criteria.minQuantity || criteria.min_quantity) || 0;
        if (minQty > 0 && qty >= minQty) {
          if (rule.discount_mode === "PERCENTAGE") {
            const disc = (lineRawSubtotal * Number(rule.discount_value)) / 100;
            itemDiscountAmount = Math.max(itemDiscountAmount, disc);
            ruleAppliedTitle = rule.title;
          } else if (rule.discount_mode === "FIXED_AMOUNT") {
            itemDiscountAmount = Math.max(itemDiscountAmount, Number(rule.discount_value));
            ruleAppliedTitle = rule.title;
          }
        }
      }

      // Weekend surge check
      if (rule.rule_type === "WEEKEND_SURGE") {
        const checkDate = options.date || options.checkIn || new Date().toISOString();
        const dayName = new Date(checkDate).toLocaleDateString("en-US", { weekday: "long" }).toUpperCase();
        const targetDays = Array.isArray(criteria.days) ? criteria.days.map(d => String(d).toUpperCase()) : ["FRIDAY", "SATURDAY", "SUNDAY"];
        if (targetDays.includes(dayName)) {
          const factor = Number(rule.discount_value);
          const surgeAmount = (lineRawSubtotal * factor) / 100;
          lineRawSubtotal -= surgeAmount; // If factor is -15, minus -15 adds 15%
          ruleAppliedTitle = rule.title;
        }
      }

      // Seasonal rule check
      if (rule.rule_type === "SEASONAL") {
        const checkDateStr = (options.date || options.checkIn || new Date().toISOString()).split("T")[0];
        const sDate = rule.start_date || rule.date_from;
        const eDate = rule.end_date || rule.date_to;
        if (sDate && eDate && checkDateStr >= sDate && checkDateStr <= eDate) {
          const factor = Number(rule.discount_value);
          if (rule.discount_mode === "PERCENTAGE") {
            const disc = (lineRawSubtotal * factor) / 100;
            itemDiscountAmount = Math.max(itemDiscountAmount, disc);
            ruleAppliedTitle = rule.title;
          }
        }
      }
    }

    const lineFinalSubtotal = Math.max(0, lineRawSubtotal - itemDiscountAmount);
    const resolvedGstPercent = item.master_tax_rate !== null && item.master_tax_rate !== undefined
      ? Number(item.master_tax_rate)
      : (Number(item.gst_percent || item.tax_rate) || 0);

    const isTaxInclusive = Boolean(item.is_tax_inclusive);
    let lineSubtotalAmount;
    let lineGst;
    let lineTotalAmount;

    if (isTaxInclusive) {
      lineTotalAmount = Math.round(lineFinalSubtotal * 100) / 100;
      lineGst = Math.round((lineTotalAmount - (lineTotalAmount / (1 + (resolvedGstPercent / 100)))) * 100) / 100;
      lineSubtotalAmount = Math.round((lineTotalAmount - lineGst) * 100) / 100;
    } else {
      lineSubtotalAmount = Math.round(lineFinalSubtotal * 100) / 100;
      lineGst = Math.round(((lineSubtotalAmount * resolvedGstPercent) / 100) * 100) / 100;
      lineTotalAmount = Math.round((lineSubtotalAmount + lineGst) * 100) / 100;
    }

    itemsSubtotal += lineSubtotalAmount;
    itemsGstTotal += lineGst;
    const roundedLineGst = lineGst;
    const lineTotal = lineTotalAmount;

    processedItems.push({
      id: item.id,
      itemId: item.id,
      title: item.title,
      pricingMode,
      unitLabel,
      minOrderQty,
      moqValid: !moqWarning,
      moqWarning,
      matchedTier,
      variantSku: raw.variantSku || null,
      variantName,
      unitPrice: unitBasePrice,
      unitSymbol: item.master_unit_symbol || unitLabel || null,
      quantity: qty,
      nights: lineNights,
      taxRate: resolvedGstPercent,
      gstPercent: resolvedGstPercent,
      taxAmount: roundedLineGst,
      gstAmount: roundedLineGst,
      ruleApplied: ruleAppliedTitle || (matchedTier ? (matchedTier.label || `Bulk Tier (${matchedTier.minQty}+ qty)`) : null),
      ruleDiscountAmount: itemDiscountAmount,
      lineSubtotal: Math.round(lineFinalSubtotal * 100) / 100,
      lineTotal
    });
  }

  // 2. Process Add-Ons
  let addonsSubtotal = 0;
  let addonsGstTotal = 0;
  const processedAddons = [];

  for (const raw of rawAddons) {
    const addon = db.prepare(`
      SELECT a.*, g.title as group_title, mt.tax_rate as master_tax_rate
      FROM catalog_addons a
      JOIN catalog_addon_groups g ON g.id = a.group_id
      LEFT JOIN master_tax_slabs mt ON mt.id = a.master_tax_slab_id AND mt.delete_status = 0
      WHERE a.tenant_id = ? AND a.id = ? AND a.delete_status = 0 AND a.active_status = 1
    `).get(numericTenantId, raw.addonId);

    if (!addon) continue;

    const qty = Math.max(1, Number(raw.quantity) || 1);
    let addonPrice = Number(addon.price) || 0;
    let lineCost = 0;

    // Price mode
    if (addon.price_mode === "FIXED") {
      lineCost = addonPrice * qty;
    } else if (addon.price_mode === "PER_UNIT") {
      const totalItemQty = processedItems.reduce((acc, i) => acc + i.quantity, 0) || 1;
      lineCost = addonPrice * qty * totalItemQty;
    } else if (addon.price_mode === "PER_NIGHT_OR_SLOT") {
      lineCost = addonPrice * qty * nights;
    } else if (addon.price_mode === "PERCENTAGE") {
      lineCost = (itemsSubtotal * addonPrice) / 100;
    }

    const resolvedGstPercent = addon.master_tax_rate !== null && addon.master_tax_rate !== undefined
      ? Number(addon.master_tax_rate)
      : (Number(addon.gst_percent) || 0);

    const lineGst = (lineCost * resolvedGstPercent) / 100;

    addonsSubtotal += lineCost;
    addonsGstTotal += lineGst;
    const roundedAddonGst = Math.round(lineGst * 100) / 100;
    const addonLineTotal = Math.round((lineCost + lineGst) * 100) / 100;

    processedAddons.push({
      id: addon.id,
      addonId: addon.id,
      name: addon.name,
      groupTitle: addon.group_title,
      priceMode: addon.price_mode,
      price: addonPrice,
      unitPrice: addonPrice,
      quantity: qty,
      taxRate: resolvedGstPercent,
      gstPercent: resolvedGstPercent,
      taxAmount: roundedAddonGst,
      gstAmount: roundedAddonGst,
      lineSubtotal: Math.round(lineCost * 100) / 100,
      lineTotal: addonLineTotal
    });
  }

  // 3. Evaluate Promo-Code rules (PROMO_CODE in catalog_pricing_rules OR ecom_promotions)
  let promoDiscount = 0;
  let promoRuleTitle = null;
  if (promoCode && String(promoCode).trim()) {
    const cleanPromo = String(promoCode).trim().toUpperCase();
    const nowStr = new Date().toISOString().slice(0, 10);
    const matchingRule = db.prepare(`
      SELECT * FROM catalog_pricing_rules
      WHERE tenant_id = ?
        AND rule_type = 'PROMO_CODE'
        AND UPPER(COALESCE(promo_code, '')) = ?
        AND COALESCE(is_active, 1) = 1
        AND COALESCE(active_status, 1) = 1
        AND COALESCE(delete_status, 0) = 0
      LIMIT 1
    `).get(numericTenantId, cleanPromo);

    if (matchingRule) {
      const startOk = !matchingRule.start_date || String(matchingRule.start_date) <= nowStr;
      const endOk = !matchingRule.end_date || String(matchingRule.end_date) >= nowStr;
      if (startOk && endOk && itemsSubtotal >= Number(matchingRule.min_order_amount || 0)) {
        promoRuleTitle = matchingRule.title || matchingRule.name || cleanPromo;
        const val = Number(matchingRule.discount_value || 0);
        if (String(matchingRule.discount_mode || "PERCENTAGE").toUpperCase() === "FIXED_AMOUNT") {
          promoDiscount = Math.min(itemsSubtotal, Math.round(val * 100) / 100);
        } else {
          promoDiscount = Math.round(((itemsSubtotal * val) / 100) * 100) / 100;
        }
        if (matchingRule.max_discount_amount && Number(matchingRule.max_discount_amount) > 0) {
          promoDiscount = Math.min(promoDiscount, Number(matchingRule.max_discount_amount));
        }
      }
    } else {
      try {
        const ecomPromo = db.prepare(`
          SELECT * FROM ecom_promotions
          WHERE tenant_id = ? AND UPPER(COALESCE(code, '')) = ? AND is_active = 1 AND COALESCE(delete_status, 0) = 0
          LIMIT 1
        `).get(numericTenantId, cleanPromo);
        if (ecomPromo && itemsSubtotal >= Number(ecomPromo.min_cart_amount || 0)) {
          promoRuleTitle = ecomPromo.title || cleanPromo;
          const val = Number(ecomPromo.discount_value || 0);
          promoDiscount = String(ecomPromo.discount_type || "PERCENTAGE").toUpperCase() === "FIXED_AMOUNT"
            ? Math.min(itemsSubtotal, Math.round(val * 100) / 100)
            : Math.round(((itemsSubtotal * val) / 100) * 100) / 100;
          if (ecomPromo.max_discount_cap && Number(ecomPromo.max_discount_cap) > 0) {
            promoDiscount = Math.min(promoDiscount, Number(ecomPromo.max_discount_cap));
          }
        }
      } catch (_) {}
    }
  }

  // 4. Totals
  const netSubtotal = Math.max(0, Math.round((itemsSubtotal + addonsSubtotal - promoDiscount) * 100) / 100);
  const discountRatio = (itemsSubtotal + addonsSubtotal) > 0
    ? Math.max(0, 1 - promoDiscount / (itemsSubtotal + addonsSubtotal))
    : 1;
  const totalGst = Math.round(((itemsGstTotal + addonsGstTotal) * discountRatio) * 100) / 100;
  const grandTotal = Math.round((netSubtotal + totalGst) * 100) / 100;

  // 5. Deposit calculation (if requested or configured)
  let depositDueNow = null;
  let balanceDueLater = null;
  if (options.depositPercent !== undefined && options.depositPercent !== null && Number(options.depositPercent) > 0) {
    const pct = Math.min(100, Math.max(1, Number(options.depositPercent)));
    depositDueNow = Math.round((grandTotal * pct) / 100);
    balanceDueLater = Math.max(0, grandTotal - depositDueNow);
  } else if (options.depositAmount !== undefined && options.depositAmount !== null && Number(options.depositAmount) > 0) {
    depositDueNow = Math.min(grandTotal, Math.round(Number(options.depositAmount)));
    balanceDueLater = Math.max(0, grandTotal - depositDueNow);
  }

  const uniqueTaxRates = [...new Set(processedItems.map((p) => Number(p.gstPercent ?? p.taxRate ?? 0)))];
  const topGstPercent = uniqueTaxRates.length === 1
    ? uniqueTaxRates[0]
    : (netSubtotal > 0 ? Math.round((totalGst / netSubtotal) * 10000) / 100 : 0);

  return {
    items: processedItems,
    addOns: processedAddons,
    promoCode: promoCode || null,
    promoRuleTitle,
    promoDiscount,
    itemsSubtotal,
    addonsSubtotal,
    netSubtotal,
    gstPercent: topGstPercent,
    taxPercent: topGstPercent,
    totalGst,
    grandTotal,
    depositDueNow,
    balanceDueLater,
    nights: options.checkIn && options.checkOut ? nights : null,
    currency: options.currency || "INR",
    receiptText: formatWhatsAppReceipt({
      items: processedItems,
      addOns: processedAddons,
      promoDiscount,
      promoCode,
      netSubtotal,
      totalGst,
      grandTotal,
      depositDueNow,
      balanceDueLater,
      currency: options.currency || "INR"
    })
  };
}

/**
 * Formats a clean, high-conversion WhatsApp receipt string
 */
function formatWhatsAppReceipt(quote = {}) {
  const cur = quote.currency || "INR";
  const lines = ["📋 *Order & Booking Summary*"];
  lines.push("━━━━━━━━━━━━━━━━━━━━");

  // Items
  for (const item of (quote.items || [])) {
    const unitStr = item.unitSymbol ? ` ${item.unitSymbol}` : "";
    const qtyStr = item.quantity > 1 ? ` (x${item.quantity}${unitStr})` : (item.unitSymbol ? ` (1 ${item.unitSymbol})` : "");
    const nightStr = item.nights > 1 ? ` for ${item.nights} nights` : "";
    const variantStr = item.variantName ? ` [${item.variantName}]` : "";
    lines.push(`• *${item.title}*${variantStr}${qtyStr}${nightStr}: ${formatCurrency(item.lineSubtotal, cur)}`);
  }

  // Add-Ons
  if (Array.isArray(quote.addOns) && quote.addOns.length > 0) {
    lines.push("\n*Selected Add-Ons:*");
    for (const addon of quote.addOns) {
      lines.push(`  + ${addon.name}: ${formatCurrency(addon.lineSubtotal, cur)}`);
    }
  }

  // Promo
  if (quote.promoDiscount > 0) {
    lines.push(`\n🎟️ Promo (${quote.promoCode}): -${formatCurrency(quote.promoDiscount, cur)}`);
  }

  lines.push("━━━━━━━━━━━━━━━━━━━━");
  lines.push(`Subtotal: ${formatCurrency(quote.netSubtotal, cur)}`);
  lines.push(`Taxes & GST: ${formatCurrency(quote.totalGst, cur)}`);
  lines.push(`*Grand Total: ${formatCurrency(quote.grandTotal, cur)}*`);

  if (quote.depositDueNow !== null && quote.depositDueNow !== undefined) {
    lines.push("────────────────────");
    lines.push(`⚡ *Deposit Due Now: ${formatCurrency(quote.depositDueNow, cur)}*`);
    lines.push(`Remaining Balance (At Check-in/Delivery): ${formatCurrency(quote.balanceDueLater, cur)}`);
  }

  return lines.join("\n");
}

const __exported = {
  calculateQuote: calculateCartQuote,
  calculateCartQuote,
  formatWhatsAppReceipt,
  formatCurrency
};
export default __exported;