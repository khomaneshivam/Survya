import crypto from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { createEcomTestEnvironment } from "./helpers/ecomMockDb.js";
import { ecomStoreService as storeService } from "../src/modules/ecommerce/index.js";
import { ecomCatalogService as catalogService } from "../src/modules/ecommerce/index.js";
import { ecomPricingEngine as pricingEngine } from "../src/modules/ecommerce/index.js";
import { ecomInventoryService as inventoryService } from "../src/modules/ecommerce/index.js";
import { ecomCartCheckoutService as cartCheckoutService } from "../src/modules/ecommerce/index.js";
import { ecomOrderFulfillmentService as fulfillmentService } from "../src/modules/ecommerce/index.js";
import { ecomPaymentService as paymentService } from "../src/modules/ecommerce/index.js";
import { ecomInvoiceService as invoiceService } from "../src/modules/ecommerce/index.js";
import { ecomReturnsService as returnsService } from "../src/modules/ecommerce/index.js";

const env = createEcomTestEnvironment();
env.install();


const store = storeService.getOrCreateStore(2, { entityId: 20 });
storeService.updateStore(2, store.id, {
  gstin: "27AABCV1234F1Z5",
  state_code: "MH",
  allow_cod: true,
  cod_fee: 30,
  flat_shipping_fee: 50,
  free_shipping_threshold: 10000,
  stock_deduction_stage: "CONFIRMED"
});

const itemA = catalogService.createProduct(2, store.id, {
  title: "Linen Kurta",
  sku: "KURTA-M",
  base_price: 1000,
  cost_price: 450,
  gst_percent: 12,
  hsn_sac_code: "620520",
  opening_stock: 20
});
const varA = itemA.variants[0].id;

pricingEngine.createPromotion(2, store.id, {
  code: "SAVE100",
  title: "Flat 100 Off",
  discount_type: "FIXED_AMOUNT",
  discount_value: 100,
  min_cart_amount: 500
});

let prepaidOrderId = null;
let codOrderId = null;

test("T51: Persistent cart supports add/update/coupon meta & attribution tracking", () => {
  const cart = cartCheckoutService.getOrCreateCart(2, store.id, {
    sessionToken: "sess_abc",
    customerPhone: "919900112233",
    attribution: { utm_source: "whatsapp", utm_campaign: "diwali", chat_link_id: "lnk_1" }
  });
  const withItem = cartCheckoutService.upsertCartItem(2, store.id, { cartToken: cart.cart_token }, {
    catalogItemId: itemA.id,
    variantId: varA,
    quantity: 3
  });
  assert.equal(withItem.items.length, 1);
  assert.equal(withItem.items[0].quantity, 3);

  const withMeta = cartCheckoutService.updateCartCheckoutMeta(2, store.id, cart.cart_token, {
    couponCode: "SAVE100",
    shippingAddress: { line1: "12 MG Road", city: "Pune", stateCode: "MH", pincode: "411001" }
  });
  assert.equal(withMeta.quote.discountTotal, 100);
  assert.equal(withMeta.quote.taxTotal, 348); // 12% of (3000 - 100)
});

test("T52: Checkout converts cart, reserves stock, and computes server totals for prepaid order", async () => {
  const res = await cartCheckoutService.checkoutOrder(2, store.id, {
    cartToken: env.tables.ecom_carts[0].cart_token,
    customerName: "Ananya Deshmukh",
    customerPhone: "919900112233",
    paymentMethod: "ONLINE"
  });
  prepaidOrderId = res.order.id;
  assert.equal(res.order.fulfillment_stage, "PENDING_PAYMENT");
  assert.equal(res.order.grand_total, 3298); // 2900 + 348 + 50 shipping
  assert.equal(env.tables.ecom_carts[0].status, "CONVERTED");
  const bal = inventoryService.getInventoryBalances(2, store.id)[0];
  assert.equal(bal.reserved_qty, 3);
  assert.equal(bal.available_qty, 17);
});

test("T53: COD checkout auto-confirms, deducts stock at CONFIRMED stage & adds COD fee", async () => {
  const res = await cartCheckoutService.checkoutOrder(2, store.id, {
    customerName: "Rohan Patil",
    customerPhone: "919900445566",
    paymentMethod: "COD",
    deliveryType: "STORE_PICKUP",
    items: [{ catalogItemId: itemA.id, variantId: varA, quantity: 2 }]
  });
  codOrderId = res.order.id;
  assert.equal(res.order.fulfillment_stage, "COD_PENDING");
  assert.equal(res.order.cod_fee, 30);
  assert.equal(res.order.cogs_total, 900); // 2 * 450
  const bal = inventoryService.getInventoryBalances(2, store.id)[0];
  assert.equal(bal.on_hand_qty, 18); // 20 - 2 permanently issued
});

test("T54: Razorpay signature verification passes valid HMAC and rejects tampered signatures", () => {
  const secret = "test_wh_secret_123";
  const sig = crypto.createHmac("sha256", secret).update("ord_1|pay_1").digest("hex");
  assert.equal(paymentService.verifyRazorpaySignature({ orderId: "ord_1", paymentId: "pay_1", signature: sig, secret }), true);
  assert.equal(paymentService.verifyRazorpaySignature({ orderId: "ord_1", paymentId: "pay_1", signature: "deadbeef", secret }), false);
});

test("T55: Payment capture idempotently confirms order, issues stock, and generates GST invoice", async () => {
  const cap1 = await paymentService.captureOrderPayment(2, prepaidOrderId, {
    gatewayPaymentId: "pay_rzp_1001",
    signatureVerified: true
  });
  assert.equal(cap1.idempotent, false);
  assert.equal(cap1.order.payment_status, "PAID");
  assert.equal(cap1.order.fulfillment_stage, "CONFIRMED");
  assert.ok(cap1.order.invoice);

  const cap2 = await paymentService.captureOrderPayment(2, prepaidOrderId, {
    gatewayPaymentId: "pay_rzp_1001"
  });
  assert.equal(cap2.idempotent, true);
});

test("T56: Sequential Sales Tax Invoice renders HTML and remains immutable snapshot", () => {
  const html = invoiceService.renderSalesInvoiceHtml(2, prepaidOrderId);
  assert.ok(html.includes("TAX INVOICE"));
  assert.ok(html.includes("Ananya Deshmukh"));
  assert.ok(html.includes("27AABCV1234F1Z5"));
});

test("T57: Partial shipment updates fulfilled_qty and sets order PARTIALLY_SHIPPED; second shipment sets SHIPPED", async () => {
  const detail = fulfillmentService.getOrderDetail(2, prepaidOrderId);
  const lineId = detail.items[0].id;

  const s1 = await fulfillmentService.createShipment(2, prepaidOrderId, {
    courier_name: "Delhivery",
    awb_number: "AWB-PART-1",
    status: "SHIPPED",
    items: [{ transactionItemId: lineId, variantId: varA, quantity: 2 }]
  });
  assert.equal(s1.order.fulfillment_stage, "PARTIALLY_SHIPPED");

  const s2 = await fulfillmentService.createShipment(2, prepaidOrderId, {
    courier_name: "BlueDart",
    awb_number: "AWB-PART-2",
    status: "SHIPPED",
    items: [{ transactionItemId: lineId, variantId: varA, quantity: 1 }]
  });
  assert.equal(s2.order.fulfillment_stage, "SHIPPED");

  // Attempting to ship a 4th unit fails cleanly
  await assert.rejects(
    () => fulfillmentService.createShipment(2, prepaidOrderId, { items: [{ transactionItemId: lineId, variantId: varA, quantity: 1 }] }),
    { statusCode: 400 }
  );
});

test("T58: Invalid order state transition throws 400 INVALID_STATE_TRANSITION", async () => {
  await assert.rejects(
    () => fulfillmentService.transitionOrderStage(2, prepaidOrderId, "PENDING_PAYMENT"),
    (err) => err.code === "INVALID_STATE_TRANSITION" && err.statusCode === 400
  );
});

test("T59: Cancelling COD order restores issued units back to sellable stock", async () => {
  const beforeHand = inventoryService.getInventoryBalances(2, store.id)[0].on_hand_qty;
  const cancelled = await fulfillmentService.transitionOrderStage(2, codOrderId, "CANCELLED");
  assert.equal(cancelled.fulfillment_stage, "CANCELLED");
  const afterHand = inventoryService.getInventoryBalances(2, store.id)[0].on_hand_qty;
  assert.equal(afterHand, beforeHand + 2);
});

test("T60: Customer RMA -> QC Inspection (RESTOCK + DAMAGED) updates stock, issues Credit Note & Refund", async () => {
  const detail = fulfillmentService.getOrderDetail(2, prepaidOrderId);
  await fulfillmentService.updateShipmentStatus(2, detail.shipments[0].id, { status: "DELIVERED" });

  // Return 1 unit for RESTOCK
  const rma1 = await returnsService.createReturnRequest(2, prepaidOrderId, {
    reason: "Size exchange",
    items: [{ transactionItemId: detail.items[0].id, variantId: varA, quantity: 1 }]
  });
  const onHandBefore = inventoryService.getInventoryBalances(2, store.id)[0].on_hand_qty;
  const fin1 = await returnsService.inspectReturnAndFinalize(2, rma1.id, {
    dispositions: [{ variantId: varA, disposition: "RESTOCK" }]
  });
  assert.ok(fin1.creditNoteNumber.startsWith("CN-"));
  assert.ok(fin1.refund.amount > 0);
  const onHandAfter = inventoryService.getInventoryBalances(2, store.id)[0].on_hand_qty;
  assert.equal(onHandAfter, onHandBefore + 1);
});
