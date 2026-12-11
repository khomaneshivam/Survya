import crypto from "node:crypto";
import { db, internalEventBus } from "../../../shared/index.js";
import { getOrCreateStore, parseJsonSafe, ensureDefaultWarehouse } from "./ecomStoreService.js";
import { calculateStoreQuote } from "./ecomPricingEngine.js";
import { reserveOrderItems, commitHoldToSaleIssue, releaseHoldToken } from "./ecomInventoryService.js";
import paymentService from "./ecomPaymentService.js";
import { contactCrmService } from "../../crm-inbox/index.js";

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

function generateOrderRef(tenantId = 1) {
  const yyyy = new Date().getUTCFullYear();
  const tPad = String(Number(tenantId) || 1).padStart(2, "0");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  const ms = Date.now().toString().slice(-4);
  return `ORD-${yyyy}-${tPad}${rand}${ms}`.slice(0, 38);
}

/**
 * Resolve or create a persistent customer Cart keyed by cartToken or sessionToken.
 */
function getOrCreateCart(tenantId = 1, storeId = null, {
  cartToken = null,
  sessionToken = null,
  customerPhone = null,
  customerName = null,
  customerEmail = null,
  attribution = null
} = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });

  let cart = null;
  if (cartToken) {
    cart = db.prepare(`
      SELECT * FROM ecom_carts
      WHERE tenant_id = ? AND store_id = ? AND cart_token = ? AND status = 'ACTIVE'
    `).get(numericTenantId, store.id, cartToken);
  }
  if (!cart && sessionToken) {
    cart = db.prepare(`
      SELECT * FROM ecom_carts
      WHERE tenant_id = ? AND store_id = ? AND session_token = ? AND status = 'ACTIVE'
      ORDER BY id DESC LIMIT 1
    `).get(numericTenantId, store.id, sessionToken);
  }

  if (!cart) {
    const newToken = cartToken || `ECART-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
    const ins = db.prepare(`
      INSERT INTO ecom_carts (
        tenant_id, store_id, cart_token, session_token, customer_phone, customer_name, customer_email,
        attribution_json, status, last_activity_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', UTC_TIMESTAMP())
    `).run(
      numericTenantId,
      store.id,
      newToken,
      sessionToken || null,
      customerPhone ? String(customerPhone).replace(/\D/g, "") : null,
      customerName || null,
      customerEmail || null,
      attribution ? JSON.stringify(attribution) : null
    );
    cart = db.prepare("SELECT * FROM ecom_carts WHERE id = ?").get(ins.lastInsertRowid);
  } else if (customerPhone || customerName || attribution) {
    const existingAttr = parseJsonSafe(cart.attribution_json, {});
    const mergedAttr = attribution ? { ...existingAttr, ...attribution } : existingAttr;
    db.prepare(`
      UPDATE ecom_carts
      SET customer_phone = COALESCE(?, customer_phone),
          customer_name = COALESCE(?, customer_name),
          customer_email = COALESCE(?, customer_email),
          attribution_json = ?,
          last_activity_at = UTC_TIMESTAMP()
      WHERE id = ?
    `).run(
      customerPhone ? String(customerPhone).replace(/\D/g, "") : null,
      customerName || null,
      customerEmail || null,
      JSON.stringify(mergedAttr),
      cart.id
    );
    cart = db.prepare("SELECT * FROM ecom_carts WHERE id = ?").get(cart.id);
  }

  return hydrateCartWithQuote(numericTenantId, store.id, cart);
}

function hydrateCartWithQuote(tenantId, storeId, cart) {
  const items = db.prepare(`
    SELECT ci.*, v.sku, v.title AS variant_title, v.selling_price, v.image_url AS variant_image,
           p.title AS product_title, p.image_url AS product_image
    FROM ecom_cart_items ci
    JOIN ecom_product_variants v ON v.id = ci.variant_id
    JOIN catalog_items p ON p.id = ci.catalog_item_id
    WHERE ci.cart_id = ?
    ORDER BY ci.id ASC
  `).all(cart.id);

  let quote = null;
  if (items.length > 0) {
    const addr = parseJsonSafe(cart.shipping_address_json, {});
    quote = calculateStoreQuote(tenantId, {
      storeId,
      items: items.map((i) => ({
        catalogItemId: i.catalog_item_id,
        variantId: i.variant_id,
        quantity: i.quantity
      })),
      couponCode: cart.coupon_code,
      deliveryType: cart.delivery_type || "SHIPPING",
      buyerStateCode: addr?.stateCode || addr?.state_code || null,
      shippingPincode: addr?.pincode || addr?.postalCode || null,
      customerPhone: cart.customer_phone
    });
  }

  return {
    ...cart,
    shippingAddress: parseJsonSafe(cart.shipping_address_json, {}),
    attribution: parseJsonSafe(cart.attribution_json, {}),
    items,
    quote
  };
}

function upsertCartItem(tenantId = 1, storeId = null, cartIdentifier = {}, { catalogItemId, variantId, quantity = 1, replaceQty = false } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });
  const cartState = getOrCreateCart(numericTenantId, store.id, cartIdentifier);
  const qty = parseInt(quantity || 1, 10);

  let resolvedVariant = variantId
    ? db.prepare("SELECT * FROM ecom_product_variants WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(variantId, numericTenantId)
    : null;
  if (!resolvedVariant && catalogItemId) {
    resolvedVariant = db.prepare(`
      SELECT * FROM ecom_product_variants
      WHERE catalog_item_id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
      ORDER BY is_default DESC, id ASC LIMIT 1
    `).get(catalogItemId, numericTenantId);
  }
  if (!resolvedVariant) {
    const err = new Error("Product variant not found.");
    err.statusCode = 404;
    throw err;
  }

  const existingLine = db.prepare(`
    SELECT * FROM ecom_cart_items WHERE cart_id = ? AND variant_id = ?
  `).get(cartState.id, resolvedVariant.id);

  const nextQty = replaceQty ? qty : (Number(existingLine?.quantity || 0) + qty);

  if (nextQty <= 0) {
    if (existingLine) {
      db.prepare("DELETE FROM ecom_cart_items WHERE id = ?").run(existingLine.id);
    }
  } else {
    // Soft availability check
    const bal = db.prepare(`
      SELECT COALESCE(SUM(available_qty), 0) AS total_avail
      FROM ecom_inventory_balances
      WHERE tenant_id = ? AND variant_id = ?
    `).get(numericTenantId, resolvedVariant.id);
    if (Number(resolvedVariant.track_inventory ?? 1) === 1 && Number(resolvedVariant.allow_backorder || 0) === 0) {
      if (Number(bal?.total_avail || 0) < nextQty) {
        const err = new Error(`Only ${Number(bal?.total_avail || 0)} unit(s) available for ${resolvedVariant.sku}.`);
        err.statusCode = 409;
        err.code = "INSUFFICIENT_STOCK";
        throw err;
      }
    }

    db.prepare(`
      INSERT INTO ecom_cart_items (tenant_id, cart_id, catalog_item_id, variant_id, quantity, unit_price_snapshot)
      VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        quantity = VALUES(quantity),
        unit_price_snapshot = VALUES(unit_price_snapshot),
        updated_at = CURRENT_TIMESTAMP
    `).run(numericTenantId, cartState.id, resolvedVariant.catalog_item_id, resolvedVariant.id, nextQty, resolvedVariant.selling_price);
  }

  db.prepare("UPDATE ecom_carts SET last_activity_at = UTC_TIMESTAMP() WHERE id = ?").run(cartState.id);
  const refreshed = db.prepare("SELECT * FROM ecom_carts WHERE id = ?").get(cartState.id);
  return hydrateCartWithQuote(numericTenantId, store.id, refreshed);
}

function updateCartCheckoutMeta(tenantId = 1, storeId = null, cartToken, { couponCode, deliveryType, shippingAddress, customerPhone, customerName, customerEmail } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });
  const cart = db.prepare(`
    SELECT * FROM ecom_carts WHERE tenant_id = ? AND store_id = ? AND cart_token = ? AND status = 'ACTIVE'
  `).get(numericTenantId, store.id, cartToken);
  if (!cart) {
    const err = new Error("Active cart not found.");
    err.statusCode = 404;
    throw err;
  }

  db.prepare(`
    UPDATE ecom_carts
    SET coupon_code = ?,
        delivery_type = ?,
        shipping_address_json = ?,
        customer_phone = COALESCE(?, customer_phone),
        customer_name = COALESCE(?, customer_name),
        customer_email = COALESCE(?, customer_email),
        last_activity_at = UTC_TIMESTAMP()
    WHERE id = ?
  `).run(
    couponCode !== undefined ? (couponCode ? String(couponCode).trim().toUpperCase() : null) : cart.coupon_code,
    deliveryType ? String(deliveryType).toUpperCase() : cart.delivery_type,
    shippingAddress !== undefined ? JSON.stringify(shippingAddress) : cart.shipping_address_json,
    customerPhone ? String(customerPhone).replace(/\D/g, "") : null,
    customerName || null,
    customerEmail || null,
    cart.id
  );

  const refreshed = db.prepare("SELECT * FROM ecom_carts WHERE id = ?").get(cart.id);
  return hydrateCartWithQuote(numericTenantId, store.id, refreshed);
}

/**
 * Upserts Contact record quietly during checkout (CRM sync).
 */
function ensureContactForCheckout(tenantId, { name, phone, email, source = "INAPP_STORE", attribution = null }) {
  try {
    const contact = contactCrmService.upsertAndEnrichContact(tenantId, {
      phone,
      name,
      email: email || null,
      source,
      attribution
    });
    if (contact?.id) return Number(contact.id);
  } catch (_) {}
  try {
    let contact = db.prepare(`
      SELECT id FROM contacts WHERE tenant_id = ? AND phone_e164 = ? LIMIT 1
    `).get(tenantId, phone);
    if (!contact) {
      const ins = db.prepare(`
        INSERT INTO contacts (tenant_id, phone_e164, name, email, source)
        VALUES (?, ?, ?, ?, ?)
      `).run(tenantId, phone, name, email || null, source);
      return Number(ins.lastInsertRowid);
    }
    db.prepare("UPDATE contacts SET name = COALESCE(?, name), email = COALESCE(?, email) WHERE id = ?")
      .run(name, email || null, contact.id);
    return Number(contact.id);
  } catch (_) {
    return null;
  }
}

/**
 * Authoritative Checkout:
 * 1. Recomputes quote server-side (prices, tiers, promos, GST CGST/SGST/IGST split, shipping, COD fee).
 * 2. Reserves inventory atomically with FOR UPDATE locking (`409 INSUFFICIENT_STOCK` on race).
 * 3. Persists order in `universal_transactions` & `universal_transaction_items`.
 * 4. Creates `ecom_payment_attempts` row + handles COD vs Online Razorpay/UPI initialization.
 */
async function checkoutOrder(tenantId = 1, storeId = null, payload = {}, actorUserId = "customer") {
  let effectiveStoreId = storeId;
  let effectivePayload = payload;
  let effectiveActor = actorUserId;
  if (storeId && typeof storeId === "object" && !Array.isArray(storeId)) {
    effectivePayload = storeId;
    effectiveStoreId = storeId.storeId ?? null;
    if (typeof payload === "string") effectiveActor = payload;
  }
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId: effectiveStoreId, actorUserId: effectiveActor });
  payload = effectivePayload;
  actorUserId = effectiveActor;
  const wh = payload.warehouseId
    ? db.prepare("SELECT * FROM ecom_warehouses WHERE id = ? AND tenant_id = ?").get(payload.warehouseId, numericTenantId)
    : ensureDefaultWarehouse(numericTenantId, store.id, store.state_code);
  if (!wh) throw new Error("Warehouse not found");

  const customerName = String(payload.customerName || payload.name || "").trim();
  const cleanPhone = String(payload.customerPhone || payload.phone || "").replace(/\D/g, "");
  const customerEmail = payload.customerEmail || payload.email || null;
  if (!customerName || cleanPhone.length < 8) {
    const err = new Error("Valid customer name and phone number are required.");
    err.statusCode = 400;
    throw err;
  }

  let cartRecord = null;
  let requestedItems = Array.isArray(payload.items) ? payload.items : [];
  if (payload.cartToken) {
    cartRecord = db.prepare(`
      SELECT * FROM ecom_carts WHERE tenant_id = ? AND store_id = ? AND cart_token = ? AND status = 'ACTIVE'
    `).get(numericTenantId, store.id, payload.cartToken);
    if (!cartRecord) {
      const err = new Error("Active cart not found.");
      err.statusCode = 404;
      throw err;
    }
    if (requestedItems.length === 0) {
      requestedItems = db.prepare("SELECT * FROM ecom_cart_items WHERE cart_id = ?").all(cartRecord.id).map((i) => ({
        catalogItemId: i.catalog_item_id,
        variantId: i.variant_id,
        quantity: i.quantity
      }));
    }
  }

  if (requestedItems.length === 0) {
    const err = new Error("Cannot checkout an empty order.");
    err.statusCode = 400;
    throw err;
  }

  const deliveryType = String(payload.deliveryType || cartRecord?.delivery_type || "SHIPPING").toUpperCase();
  const shippingAddress = payload.shippingAddress || parseJsonSafe(cartRecord?.shipping_address_json, {});
  if (deliveryType === "SHIPPING" && (!shippingAddress?.line1 && !shippingAddress?.address && !shippingAddress?.street)) {
    const err = new Error("Shipping address is required for doorstep delivery.");
    err.statusCode = 400;
    err.code = "ADDRESS_REQUIRED";
    throw err;
  }

  const paymentMethod = String(payload.paymentMethod || "ONLINE").toUpperCase();
  const couponCode = payload.couponCode !== undefined ? payload.couponCode : cartRecord?.coupon_code;
  const buyerStateCode = shippingAddress?.stateCode || shippingAddress?.state_code || payload.buyerStateCode || store.state_code;

  // 1. Server-Authoritative Pricing
  const quote = calculateStoreQuote(numericTenantId, {
    storeId: store.id,
    items: requestedItems,
    couponCode,
    deliveryType,
    paymentMethod,
    buyerStateCode,
    shippingPincode: shippingAddress?.pincode || shippingAddress?.postalCode,
    customerPhone: cleanPhone
  });

  if (couponCode && quote.couponError) {
    const err = new Error(quote.couponError);
    err.statusCode = 400;
    err.code = "INVALID_COUPON";
    throw err;
  }

  const referenceCode = generateOrderRef(numericTenantId);

  // 2. Atomic Inventory Hold across all variant lines
  const holdResult = await reserveOrderItems(
    numericTenantId,
    store.id,
    quote.items.map((i) => ({
      catalogItemId: i.catalogItemId,
      variantId: i.variantId,
      quantity: i.quantity
    })),
    {
      warehouseId: wh.id,
      cartId: cartRecord?.id || null,
      customerPhone: cleanPhone,
      customerName,
      holdMinutes: 20,
      referenceId: referenceCode,
      actorUserId
    }
  );

  let transactionId = null;
  try {
    const rawCartAttr = parseJsonSafe(cartRecord?.attribution_json, {});
    const nestedAttr = (payload.attribution && typeof payload.attribution === "object") ? payload.attribution : {};
    const resolvedAttr = {
      utm_source: String(nestedAttr.utm_source || nestedAttr.utmSource || payload.utm_source || payload.utmSource || rawCartAttr.utm_source || rawCartAttr.utmSource || "").trim() || null,
      utm_medium: String(nestedAttr.utm_medium || nestedAttr.utmMedium || payload.utm_medium || payload.utmMedium || rawCartAttr.utm_medium || rawCartAttr.utmMedium || "").trim() || null,
      utm_campaign: String(nestedAttr.utm_campaign || nestedAttr.utmCampaign || payload.utm_campaign || payload.utmCampaign || rawCartAttr.utm_campaign || rawCartAttr.utmCampaign || "").trim() || null,
      utm_content: String(nestedAttr.utm_content || nestedAttr.utmContent || payload.utm_content || payload.utmContent || rawCartAttr.utm_content || rawCartAttr.utmContent || "").trim() || null
    };
    const attribution = resolvedAttr;

    const contactId = ensureContactForCheckout(numericTenantId, {
      name: customerName,
      phone: cleanPhone,
      email: customerEmail,
      source: resolvedAttr.utm_source === "google_maps" ? "GOOGLE_MAPS" : (payload.orderSource || "INAPP_STORE"),
      attribution: resolvedAttr
    });

    const isCod = paymentMethod === "COD";
    const initialFulfillmentStatus = isCod ? "CONFIRMED" : "PENDING";
    const initialFulfillmentStage = isCod ? "COD_PENDING" : "PENDING_PAYMENT";
    const initialPayStatus = isCod ? "COD_PENDING" : "UNPAID";

    const txnIns = db.prepare(`
      INSERT INTO universal_transactions (
        tenant_id, store_id, warehouse_id, reference_code, transaction_type, source_channel, order_source,
        delivery_type, shipping_address_json, billing_address_json, customer_phone, customer_name, customer_email,
        inapp_session_id, hold_id, subtotal_amount, discount_amount, tax_amount, cgst_total, sgst_total, igst_total,
        shipping_fee, cod_fee, coupon_code, grand_total, deposit_due, amount_paid, balance_due, currency,
        payment_status, fulfillment_status, fulfillment_stage, notes, metadata_json, attribution_json,
        utm_source, utm_medium, utm_campaign, utm_content,
        created_by, updated_by
      ) VALUES (?, ?, ?, ?, 'ORDER', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      numericTenantId,
      store.id,
      wh.id,
      referenceCode,
      String(payload.sourceChannel || (resolvedAttr.utm_source === "google_maps" ? "GOOGLE_MAPS" : "INAPP_STUDIO")),
      String(payload.orderSource || "INAPP_STORE"),
      deliveryType,
      JSON.stringify(shippingAddress || {}),
      JSON.stringify(payload.billingAddress || shippingAddress || {}),
      cleanPhone,
      customerName,
      customerEmail,
      payload.inappSessionId || null,
      holdResult.holdToken,
      quote.rawPreTaxSubtotal,
      quote.discountTotal,
      quote.taxTotal,
      quote.cgstTotal,
      quote.sgstTotal,
      quote.igstTotal,
      quote.shippingFee,
      quote.codFee,
      quote.couponCode,
      quote.grandTotal,
      quote.grandTotal,
      quote.grandTotal,
      quote.currency,
      initialPayStatus,
      initialFulfillmentStatus,
      initialFulfillmentStage,
      payload.notes || null,
      JSON.stringify({ contactId, taxSplitType: quote.taxSplitType }),
      JSON.stringify(attribution || {}),
      resolvedAttr.utm_source,
      resolvedAttr.utm_medium,
      resolvedAttr.utm_campaign,
      resolvedAttr.utm_content,
      String(actorUserId),
      String(actorUserId)
    );

    transactionId = Number(txnIns.lastInsertRowid);

    for (const line of quote.items) {
      db.prepare(`
        INSERT INTO universal_transaction_items (
          tenant_id, transaction_id, catalog_item_id, variant_id, variant_sku,
          item_title, variant_label, inventory_mode, quantity, duration_units, unit_label,
          unit_price, unit_cost_cogs, hsn_sac_code, discount_amount,
          tax_percent, tax_amount, cgst_amount, sgst_amount, igst_amount, line_total
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'UNIT_STOCK', ?, 1, 'unit', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        numericTenantId,
        transactionId,
        line.catalogItemId,
        line.variantId,
        line.sku,
        line.title,
        line.variantTitle,
        line.quantity,
        line.unitPrice,
        line.hsnSacCode,
        line.discountAmount,
        line.taxPercent,
        line.taxAmount,
        line.cgstAmount,
        line.sgstAmount,
        line.igstAmount,
        line.lineTotal
      );
    }

    // Track coupon redemption count atomically
    if (quote.appliedPromo) {
      db.prepare(`
        INSERT INTO ecom_coupon_redemptions (tenant_id, promotion_id, transaction_id, customer_phone, discount_applied)
        VALUES (?, ?, ?, ?, ?)
      `).run(numericTenantId, quote.appliedPromo.id, transactionId, cleanPhone, quote.discountTotal);
      db.prepare("UPDATE ecom_promotions SET used_count = used_count + 1 WHERE id = ?").run(quote.appliedPromo.id);
    }

    // If store deducts stock on confirmation & order is COD (auto-confirmed), commit hold to SALE_ISSUE immediately
    if (isCod && String(store.stock_deduction_stage).toUpperCase() === "CONFIRMED") {
      const issued = await commitHoldToSaleIssue(numericTenantId, store.id, holdResult.holdToken, transactionId, actorUserId);
      let cogsTotal = 0;
      for (const iss of issued) {
        const lineCogs = round2(iss.unitCostCogs * iss.quantity);
        cogsTotal = round2(cogsTotal + lineCogs);
        db.prepare(`
          UPDATE universal_transaction_items
          SET unit_cost_cogs = ?
          WHERE transaction_id = ? AND variant_id = ?
        `).run(iss.unitCostCogs, transactionId, iss.variantId);
      }
      db.prepare("UPDATE universal_transactions SET cogs_total = ? WHERE id = ?").run(cogsTotal, transactionId);
    }

    // Mark cart converted
    if (cartRecord) {
      db.prepare("UPDATE ecom_carts SET status = 'CONVERTED', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(cartRecord.id);
    }

    // Create initial payment attempt & link/UPI intent
    // paymentService imported at module top
    const paymentInit = paymentService.initiateOrderPayment(numericTenantId, store.id, transactionId, {
      paymentMethod,
      amount: quote.grandTotal
    });

    // Record storefront attribution event
    try {
      db.prepare(`
        INSERT INTO ecom_store_events (
          tenant_id, store_id, event_type, session_token, transaction_id,
          chat_link_id, utm_source, utm_medium, utm_campaign, wa_agent_id, monetary_value
        ) VALUES (?, ?, 'ORDER_COMPLETED', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        numericTenantId,
        store.id,
        payload.sessionToken || cartRecord?.session_token || null,
        transactionId,
        attribution?.chatLinkId || attribution?.chat_link_id || null,
        attribution?.utm_source || attribution?.utmSource || null,
        attribution?.utm_medium || attribution?.utmMedium || null,
        attribution?.utm_campaign || attribution?.utmCampaign || null,
        attribution?.wa_agent_id || attribution?.waAgentId || null,
        quote.grandTotal
      );
    } catch (_) {}

    // Emit eventBus topic
    try {
      await internalEventBus.emitDomainEventAsync("order.created", {
        tenantId: numericTenantId,
        transactionId,
        referenceCode,
        storeId: store.id,
        customerPhone: cleanPhone,
        customerName,
        paymentMethod,
        grandTotal: quote.grandTotal,
        fulfillmentStage: initialFulfillmentStage
      });
    } catch (_) {}

    const order = db.prepare("SELECT * FROM universal_transactions WHERE id = ?").get(transactionId);
    const orderItems = db.prepare("SELECT * FROM universal_transaction_items WHERE transaction_id = ?").all(transactionId);

    return {
      order,
      items: orderItems,
      quote,
      hold: holdResult,
      payment: paymentInit
    };
  } catch (err) {
    // Rollback hold on failure before transaction persisted
    if (!transactionId) {
      try {
        // releaseHoldToken imported at module top
        await releaseHoldToken(numericTenantId, holdResult.holdToken, actorUserId);
      } catch (_) {}
    }
    throw err;
  }
}

/**
 * Mark stale active carts as ABANDONED for workflow automation follow-up.
 */
function findAbandonedCarts(tenantId = null, { idleMinutes = 45 } = {}) {
  const cutoff = new Date(Date.now() - Number(idleMinutes || 45) * 60 * 1000)
    .toISOString().slice(0, 19).replace("T", " ");
  let sql = `
    SELECT c.*,
           (SELECT COUNT(*) FROM ecom_cart_items ci WHERE ci.cart_id = c.id) AS item_count
    FROM ecom_carts c
    WHERE c.status = 'ACTIVE'
      AND c.abandoned_nudge_sent = 0
      AND c.last_activity_at < ?
      AND c.customer_phone IS NOT NULL
  `;
  const params = [cutoff];
  if (tenantId) {
    sql += " AND c.tenant_id = ?";
    params.push(Number(tenantId));
  }
  return db.prepare(sql).all(...params).filter((c) => Number(c.item_count || 0) > 0);
}

export {
  getOrCreateCart,
  upsertCartItem,
  updateCartCheckoutMeta,
  checkoutOrder,
  findAbandonedCarts
};

export default {
  getOrCreateCart,
  upsertCartItem,
  updateCartCheckoutMeta,
  checkoutOrder,
  findAbandonedCarts
};