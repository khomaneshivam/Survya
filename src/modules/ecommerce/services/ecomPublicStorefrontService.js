import { db } from "../../../shared/index.js";
import { getOrCreateStore, listAttributes } from "./ecomStoreService.js";
import catalogService from "./ecomCatalogService.js";
import pricingEngine from "./ecomPricingEngine.js";
import cartCheckoutService from "./ecomCartCheckoutService.js";
import fulfillmentService from "./ecomOrderFulfillmentService.js";
import paymentService from "./ecomPaymentService.js";
import invoiceService from "./ecomInvoiceService.js";
import returnsService from "./ecomReturnsService.js";

function resolveExperienceAndStore(slug) {
  const exp = db.prepare(`
    SELECT * FROM inapp_experiences
    WHERE slug = ? AND COALESCE(delete_status, 0) = 0
    LIMIT 1
  `).get(slug);
  if (exp) {
    const tenantId = Number(exp.tenant_id || 1);
    const store = getOrCreateStore(tenantId, { entityId: exp.business_entity_id || null });
    return { tenantId, experience: exp, store };
  }

  // Fallback: direct store_slug match in ecom_stores
  const storeRow = db.prepare(`
    SELECT * FROM ecom_stores WHERE store_slug = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1
  `).get(slug);
  if (!storeRow) {
    const err = new Error(`Storefront '${slug}' not found.`);
    err.statusCode = 404;
    throw err;
  }
  const tenantId = Number(storeRow.tenant_id || 1);
  const store = getOrCreateStore(tenantId, { storeId: storeRow.id });
  return { tenantId, experience: null, store };
}

function getStorefrontOverview(slug, query = {}) {
  const { tenantId, store } = resolveExperienceAndStore(slug);
  const products = catalogService.listProducts(tenantId, store.id, {
    search: query.search || "",
    categoryId: query.categoryId || null,
    activeOnly: true
  });
  const categories = db.prepare(`
    SELECT * FROM catalog_categories WHERE entity_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC
  `).all(store.entity_id);
  const attributes = listAttributes(tenantId, store.id);
  const activePromos = pricingEngine.listPromotions(tenantId, store.id, { activeOnly: true })
    .filter((p) => p.code)
    .map((p) => ({ code: p.code, title: p.title, discountType: p.discount_type, discountValue: p.discount_value, minCartAmount: p.min_cart_amount }));

  // Record storefront view event
  try {
    db.prepare(`
      INSERT INTO ecom_store_events (tenant_id, store_id, event_type, session_token, chat_link_id, utm_source, utm_campaign, wa_agent_id)
      VALUES (?, ?, 'VIEW_STORE', ?, ?, ?, ?, ?)
    `).run(
      tenantId,
      store.id,
      query.sessionToken || null,
      query.chatLinkId || query.chat_link_id || null,
      query.utm_source || null,
      query.utm_campaign || null,
      query.wa_agent_id || null
    );
  } catch (_) {}

  return {
    store: {
      id: store.id,
      storeSlug: store.store_slug,
      storeName: store.store_name,
      legalName: store.legal_name,
      stateCode: store.state_code,
      currency: store.currency,
      allowCod: store.allow_cod,
      codFee: store.cod_fee,
      codMaxAmount: store.cod_max_amount,
      allowStorePickup: store.allow_store_pickup,
      flatShippingFee: store.flat_shipping_fee,
      freeShippingThreshold: store.free_shipping_threshold,
      returnWindowDays: store.return_window_days,
      supportPhone: store.support_phone,
      supportEmail: store.support_email,
      storePolicies: store.storePolicies
    },
    categories,
    attributes,
    products,
    activePromos
  };
}

function getOrCreatePublicCart(slug, params = {}) {
  const { tenantId, store } = resolveExperienceAndStore(slug);
  return cartCheckoutService.getOrCreateCart(tenantId, store.id, params);
}

function updatePublicCartItem(slug, params = {}) {
  const { tenantId, store } = resolveExperienceAndStore(slug);
  const cart = cartCheckoutService.upsertCartItem(
    tenantId,
    store.id,
    {
      cartToken: params.cartToken || null,
      sessionToken: params.sessionToken || null,
      customerPhone: params.customerPhone || null,
      customerName: params.customerName || null,
      attribution: params.attribution || null
    },
    {
      catalogItemId: params.catalogItemId || params.itemId,
      variantId: params.variantId,
      quantity: params.quantity,
      replaceQty: Boolean(params.replaceQty)
    }
  );
  try {
    db.prepare(`
      INSERT INTO ecom_store_events (tenant_id, store_id, event_type, session_token, catalog_item_id, variant_id)
      VALUES (?, ?, 'ADD_TO_CART', ?, ?, ?)
    `).run(tenantId, store.id, params.sessionToken || cart.cart_token, params.catalogItemId || null, params.variantId || null);
  } catch (_) {}
  return cart;
}

function updatePublicCartMeta(slug, cartToken, meta = {}) {
  const { tenantId, store } = resolveExperienceAndStore(slug);
  return cartCheckoutService.updateCartCheckoutMeta(tenantId, store.id, cartToken, meta);
}

function validateStorefrontCoupon(slug, body = {}) {
  const { tenantId, store } = resolveExperienceAndStore(slug);
  return pricingEngine.calculateStoreQuote(tenantId, {
    storeId: store.id,
    items: body.items || [],
    couponCode: body.couponCode,
    deliveryType: body.deliveryType || "SHIPPING",
    paymentMethod: body.paymentMethod || "ONLINE",
    buyerStateCode: body.buyerStateCode || null,
    shippingPincode: body.shippingPincode || null,
    customerPhone: body.customerPhone || null
  });
}

async function checkoutPublicStorefront(slug, body = {}) {
  const { tenantId, store } = resolveExperienceAndStore(slug);
  return await cartCheckoutService.checkoutOrder(tenantId, store.id, body, "customer");
}

async function verifyPublicPayment(slug, body = {}) {
  const { tenantId, store } = resolveExperienceAndStore(slug);
  const payConfig = db.prepare("SELECT * FROM merchant_payment_configs WHERE entity_id = ? AND tenant_id = ?").get(store.entity_id, tenantId);
  const isLive = Number(payConfig?.is_live_mode || 0) === 1 && payConfig?.webhook_secret;

  let sigVerified = false;
  if (body.razorpay_order_id && body.razorpay_payment_id && body.razorpay_signature) {
    const secret = payConfig?.webhook_secret || "rzp_test_secret";
    sigVerified = paymentService.verifyRazorpaySignature({
      orderId: body.razorpay_order_id,
      paymentId: body.razorpay_payment_id,
      signature: body.razorpay_signature,
      secret
    });
    if (isLive && !sigVerified) {
      const err = new Error("Invalid payment signature.");
      err.statusCode = 400;
      throw err;
    }
  } else if (body.isSimulation) {
    sigVerified = true;
  }

  return await paymentService.captureOrderPayment(tenantId, body.orderReference || body.orderId, {
    gatewayPaymentId: body.razorpay_payment_id || body.gatewayPaymentId || `sim_pay_${Date.now()}`,
    gatewayOrderId: body.razorpay_order_id || body.gatewayOrderId || null,
    paymentMethod: body.paymentMethod || "ONLINE",
    amount: body.amount || null,
    signatureVerified: sigVerified,
    idempotencyKey: body.idempotencyKey || null,
    rawPayload: body,
    actorUserId: "customer"
  });
}

function trackPublicOrder(slug, orderRef, phone = null) {
  const { tenantId } = resolveExperienceAndStore(slug);
  const detail = fulfillmentService.getOrderDetail(tenantId, orderRef);
  if (phone && String(detail.customer_phone || "").slice(-10) !== String(phone).replace(/\D/g, "").slice(-10)) {
    const err = new Error("Phone number does not match order record.");
    err.statusCode = 403;
    throw err;
  }
  return detail;
}

function getPublicOrderInvoiceHtml(slug, orderRef) {
  const { tenantId } = resolveExperienceAndStore(slug);
  const detail = fulfillmentService.getOrderDetail(tenantId, orderRef);
  return invoiceService.renderSalesInvoiceHtml(tenantId, detail.id);
}

async function submitPublicReturnRequest(slug, orderRef, body = {}) {
  const { tenantId } = resolveExperienceAndStore(slug);
  return await returnsService.createReturnRequest(tenantId, orderRef, {
    ...(body || {}),
    actorUserId: "customer"
  });
}

export {
  resolveExperienceAndStore,
  getStorefrontOverview,
  getOrCreatePublicCart,
  updatePublicCartItem,
  updatePublicCartMeta,
  validateStorefrontCoupon,
  checkoutPublicStorefront,
  verifyPublicPayment,
  trackPublicOrder,
  getPublicOrderInvoiceHtml,
  submitPublicReturnRequest
};

export default {
  resolveExperienceAndStore,
  getStorefrontOverview,
  getOrCreatePublicCart,
  updatePublicCartItem,
  updatePublicCartMeta,
  validateStorefrontCoupon,
  checkoutPublicStorefront,
  verifyPublicPayment,
  trackPublicOrder,
  getPublicOrderInvoiceHtml,
  submitPublicReturnRequest
};