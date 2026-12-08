import test from "node:test";
import assert from "node:assert/strict";
import { createEcomTestEnvironment } from "./helpers/ecomMockDb.js";
import { ecomBlueprintService as blueprintService } from "../src/modules/ecommerce/index.js";
import { ecomCatalogService as catalogService } from "../src/modules/ecommerce/index.js";
import { ecomCartCheckoutService as cartCheckoutService } from "../src/modules/ecommerce/index.js";
import { ecomPaymentService as paymentService } from "../src/modules/ecommerce/index.js";
import { ecomAnalyticsService as analyticsService } from "../src/modules/ecommerce/index.js";
import { ecomProcurementService as procurementService } from "../src/modules/ecommerce/index.js";
import { ecomPublicStorefrontService as storefrontService } from "../src/modules/ecommerce/index.js";
import { getNodeDefinition } from "../src/modules/workflows/index.js";
import { eventBus } from "../src/modules/workflows/index.js";

const env = createEcomTestEnvironment();
env.install();


let demoInfo = null;
let sampleOrder = null;

test("T61: Demo E-Commerce Suite Seeder provisions store, SKUs, promos, storefront & 5 workflows cleanly", async () => {
  demoInfo = await blueprintService.seedDemoEcommerceSuite(2, { storeName: "Verdant Living Co." }, "owner_1");
  assert.ok(demoInfo.productsCount >= 3);
  assert.equal(demoInfo.seededWorkflowsCount, 5);
  assert.ok(demoInfo.storefrontSlug);
  // Ensure Tenant 1 Hospitality entity was completely untouched
  const hospEntity = env.tables.business_entities.find((b) => b.tenant_id === 1);
  assert.equal(hospEntity.domain, "HOSPITALITY");
});

test("T62: Public storefront overview exposes products, attributes, promos & logs VIEW_STORE event", () => {
  const overview = storefrontService.getStorefrontOverview(demoInfo.storefrontSlug, {
    utm_source: "whatsapp",
    utm_campaign: "launch",
    chat_link_id: "lnk_store"
  });
  assert.equal(overview.store.storeName, "Verdant Living Co.");
  assert.ok(overview.products.length >= 3);
  assert.ok(overview.activePromos.some((p) => p.code === "WELCOME10"));
  assert.ok(env.tables.ecom_store_events.some((e) => e.event_type === "VIEW_STORE" && e.utm_source === "whatsapp"));
});

test("T63: Storefront public cart -> coupon -> checkout -> simulated payment capture E2E", async () => {
  const prod = catalogService.listProducts(2, demoInfo.store.id, {})[0];
  const var1 = prod.variants[0];
  const res = await storefrontService.checkoutPublicStorefront(demoInfo.storefrontSlug, {
    customerName: "Priya Nair",
    customerPhone: "919811223344",
    paymentMethod: "ONLINE",
    deliveryType: "SHIPPING",
    shippingAddress: { line1: "42 Pali Hill", city: "Mumbai", stateCode: "MH", pincode: "400050" },
    couponCode: "WELCOME10",
    items: [{ catalogItemId: prod.id, variantId: var1.id, quantity: 2 }],
    attribution: { utm_source: "whatsapp", chat_link_id: "lnk_store" }
  });
  sampleOrder = res.order;
  assert.ok(res.order.discount_amount > 0);
  const cap = await storefrontService.verifyPublicPayment(demoInfo.storefrontSlug, {
    orderReference: res.order.reference_code,
    isSimulation: true
  });
  assert.equal(cap.data ? cap.data.order.payment_status : cap.order.payment_status, "PAID");
});

test("T64: Expenses CRUD & True Net Profit BI (Revenue - COGS - Expenses) calculates accurately", () => {
  analyticsService.createExpense(2, demoInfo.store.id, {
    category: "MARKETING_ADS",
    title: "Click-to-WhatsApp Ad Spend",
    amount: 500,
    gst_input_amount: 90
  });
  const bi = analyticsService.getSalesAndProfitReport(2, demoInfo.store.id, {});
  assert.equal(bi.orderCount, 1);
  assert.equal(bi.totalExpenses, 500);
  assert.ok(bi.cogsTotal > 0);
  assert.equal(Math.round((bi.grossProfit - 500) * 100) / 100, bi.netProfit);
});

test("T65: GST Tax Register aggregates Output CGST/SGST and subtracts Purchase/Expense ITC", () => {
  const sups = procurementService.listSuppliers(2, demoInfo.store.id);
  procurementService.createPurchaseInvoice(2, demoInfo.store.id, {
    supplier_id: sups[0].id,
    vendor_invoice_number: "KAG-001",
    subtotal: 2000,
    cgst_amount: 120,
    sgst_amount: 120
  });
  const gst = analyticsService.getGstTaxReport(2, demoInfo.store.id, {});
  assert.ok(gst.outputTax.total > 0);
  assert.equal(gst.inputTaxCredit.purchaseGst, 240);
  assert.equal(gst.inputTaxCredit.expenseGst, 90);
  assert.equal(gst.inputTaxCredit.total, 330);
});

test("T66: Inventory Valuation & Attribution Funnel BI return accurate SKU & funnel telemetry", () => {
  const val = analyticsService.getInventoryValuationReport(2, demoInfo.store.id);
  assert.ok(val.totalUnitsOnHand > 0);
  assert.ok(val.totalValuation > 0);

  const funnel = analyticsService.getAttributionFunnelReport(2, demoInfo.store.id);
  assert.ok(funnel.funnelTotals.storeViews >= 1);
  assert.ok(funnel.funnelTotals.ordersCompleted >= 1);
});

test("T67: Abandoned Cart detection catches idle carts older than cutoff minutes", () => {
  const cart = cartCheckoutService.getOrCreateCart(2, demoInfo.store.id, {
    customerPhone: "919977665544",
    customerName: "Abhishek"
  });
  const prod = catalogService.listProducts(2, demoInfo.store.id, {})[0];
  cartCheckoutService.upsertCartItem(2, demoInfo.store.id, { cartToken: cart.cart_token }, {
    catalogItemId: prod.id,
    variantId: prod.variants[0].id,
    quantity: 1
  });
  // Backdate last_activity_at 2 hours into past
  const cartRow = env.tables.ecom_carts.find((c) => c.cart_token === cart.cart_token);
  cartRow.last_activity_at = new Date(Date.now() - 120 * 60000).toISOString().slice(0, 19).replace("T", " ");
  const abandoned = cartCheckoutService.findAbandonedCarts(2, { idleMinutes: 45 });
  assert.ok(abandoned.some((c) => c.cart_token === cart.cart_token));
});

test("T68: Store DAG Workflow Nodes (LOOKUP_PRODUCT, APPLY_COUPON, CREATE_ORDER, GET_ORDER_STATUS, STOREFRONT_LINK) execute", async () => {
  const prod = catalogService.listProducts(2, demoInfo.store.id, {})[0];

  const lookupRes = await getNodeDefinition("ECOM_LOOKUP_PRODUCT").execute({ tenantId: 2 }, {}, { searchQuery: prod.title.split(" ")[0] });
  assert.equal(lookupRes.outputPort, "main");

  const linkRes = await getNodeDefinition("ECOM_STOREFRONT_LINK").execute({ tenantId: 2 }, {}, { utmSource: "wa_bot" });
  assert.ok(linkRes.data.storefrontUrl.includes("/x/"));

  const couponRes = await getNodeDefinition("ECOM_APPLY_COUPON").execute(
    { tenantId: 2 },
    { items: [{ catalogItemId: prod.id, variantId: prod.variants[0].id, quantity: 1 }] },
    { couponCode: "WELCOME10" }
  );
  assert.equal(couponRes.outputPort, "main");
  assert.ok(couponRes.data.quote.discountTotal > 0);

  const ordRes = await getNodeDefinition("ECOM_CREATE_ORDER").execute(
    { tenantId: 2 },
    {},
    {
      customerName: "Bot Buyer",
      customerPhone: "919877001122",
      paymentMethod: "COD",
      deliveryType: "STORE_PICKUP",
      items: [{ catalogItemId: prod.id, variantId: prod.variants[0].id, quantity: 1 }]
    }
  );
  assert.equal(ordRes.outputPort, "main");

  const statusRes = await getNodeDefinition("ECOM_GET_ORDER_STATUS").execute({ tenantId: 2 }, {}, { referenceCode: ordRes.data.referenceCode });
  assert.equal(statusRes.outputPort, "main");
  assert.equal(statusRes.data.found, true);
});

test("T69: Fixed SEND_EMAIL core workflow node succeeds in simulation and exports eventBus.emitEvent", async () => {
  assert.equal(typeof eventBus.emitEvent, "function");
  const emailNode = getNodeDefinition("SEND_EMAIL");
  const sim = await emailNode.execute(
    { isSimulation: true, envelope: { $trigger: {}, $tenant: { name: "Verdant" } } },
    {},
    { to: "ops@example.com", subject: "Low Stock", text: "SKU low" }
  );
  assert.equal(sim.outputPort, "main");
  assert.equal(sim.data.simulated, true);
});

test("T70: Order tracking enforces matching customer phone and returns live invoice HTML", () => {
  assert.throws(
    () => storefrontService.trackPublicOrder(demoInfo.storefrontSlug, sampleOrder.reference_code, "910000000000"),
    { statusCode: 403 }
  );
  const tracked = storefrontService.trackPublicOrder(demoInfo.storefrontSlug, sampleOrder.reference_code, "919811223344");
  assert.equal(tracked.reference_code, sampleOrder.reference_code);
  const invHtml = storefrontService.getPublicOrderInvoiceHtml(demoInfo.storefrontSlug, sampleOrder.reference_code);
  assert.ok(invHtml.includes(sampleOrder.reference_code));
});
