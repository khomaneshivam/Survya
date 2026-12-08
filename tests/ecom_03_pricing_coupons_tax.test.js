import test from "node:test";
import assert from "node:assert/strict";
import { createEcomTestEnvironment } from "./helpers/ecomMockDb.js";
import { ecomStoreService as storeService } from "../src/modules/ecommerce/index.js";
import { ecomCatalogService as catalogService } from "../src/modules/ecommerce/index.js";
import { ecomPricingEngine as pricingEngine } from "../src/modules/ecommerce/index.js";
import { universalPricingService } from "../src/modules/studio/index.js";

const env = createEcomTestEnvironment();
env.install();


const store = storeService.getOrCreateStore(2, { entityId: 20 });
storeService.updateStore(2, store.id, {
  state_code: "MH",
  flat_shipping_fee: 80,
  free_shipping_threshold: 1500,
  allow_cod: true,
  cod_fee: 40,
  cod_max_amount: 3000
});

const pExcl = catalogService.createProduct(2, store.id, {
  title: "Brass Oil Lamp",
  sku: "LAMP-01",
  base_price: 1000,
  gst_percent: 12,
  is_tax_inclusive: false,
  min_order_qty: 1,
  pricing_tiers: [
    { minQty: 5, unitPrice: 850 },
    { minQty: 10, unitPrice: 750 }
  ],
  opening_stock: 100
});

const pIncl = catalogService.createProduct(2, store.id, {
  title: "Sandalwood Soap",
  sku: "SOAP-01",
  base_price: 224,
  gst_percent: 12,
  is_tax_inclusive: true,
  min_order_qty: 2,
  opening_stock: 50
});

test("T21: Server pricing ignores tampered client prices and uses catalog base price", () => {
  const quote = pricingEngine.calculateStoreQuote(2, {
    storeId: store.id,
    items: [{ catalogItemId: pExcl.id, variantId: pExcl.variants[0].id, quantity: 1, unitPrice: 1 }],
    buyerStateCode: "MH"
  });
  assert.equal(quote.rawPreTaxSubtotal, 1000);
  assert.equal(quote.taxTotal, 120);
  assert.equal(quote.shippingFee, 80); // below 1500 free-shipping threshold
  assert.equal(quote.grandTotal, 1200);
});

test("T22: Wholesale / quantity tier pricing activates cleanly at qty >= 5", () => {
  const quote = pricingEngine.calculateStoreQuote(2, {
    storeId: store.id,
    items: [{ catalogItemId: pExcl.id, variantId: pExcl.variants[0].id, quantity: 5 }],
    buyerStateCode: "MH"
  });
  assert.equal(quote.items[0].unitPrice, 850);
  assert.equal(quote.rawPreTaxSubtotal, 4250);
  assert.equal(quote.shippingFee, 0); // >= 1500 threshold
});

test("T23: MOQ violation throws 400 MOQ_VIOLATION", () => {
  assert.throws(
    () => pricingEngine.calculateStoreQuote(2, {
      storeId: store.id,
      items: [{ catalogItemId: pIncl.id, quantity: 1 }] // min_order_qty = 2
    }),
    (err) => err.code === "MOQ_VIOLATION" && err.statusCode === 400
  );
});

test("T24: Percentage promo code calculates discount with max_discount_cap enforcement", () => {
  pricingEngine.createPromotion(2, store.id, {
    code: "FEST20",
    title: "20% Off Up to ₹250",
    discount_type: "PERCENTAGE",
    discount_value: 20,
    min_cart_amount: 500,
    max_discount_cap: 250
  });
  const quote = pricingEngine.calculateStoreQuote(2, {
    storeId: store.id,
    items: [{ catalogItemId: pExcl.id, quantity: 2 }], // preTax = 2000; 20% = 400 -> capped at 250
    couponCode: "FEST20",
    buyerStateCode: "MH"
  });
  assert.equal(quote.discountTotal, 250);
  assert.equal(quote.taxableSubtotal, 1750);
  assert.equal(quote.taxTotal, 210); // 12% of 1750
});

test("T25: Fixed-amount coupon caps discount at eligible subtotal and prevents negative totals", () => {
  pricingEngine.createPromotion(2, store.id, {
    code: "FLAT500",
    title: "₹500 Off",
    discount_type: "FIXED_AMOUNT",
    discount_value: 500,
    min_cart_amount: 100
  });
  const quote = pricingEngine.calculateStoreQuote(2, {
    storeId: store.id,
    items: [{ catalogItemId: pIncl.id, quantity: 2 }], // preTax = 400 (2*200)
    couponCode: "FLAT500"
  });
  assert.equal(quote.discountTotal, 400);
  assert.equal(quote.taxableSubtotal, 0);
  assert.equal(quote.taxTotal, 0);
});

test("T26: FREE_SHIPPING coupon waives shipping fee even below free-shipping threshold", () => {
  pricingEngine.createPromotion(2, store.id, {
    code: "SHIPZERO",
    title: "Free Delivery",
    discount_type: "FREE_SHIPPING",
    discount_value: 0,
    min_cart_amount: 0
  });
  const quote = pricingEngine.calculateStoreQuote(2, {
    storeId: store.id,
    items: [{ catalogItemId: pExcl.id, quantity: 1 }], // 1000 < 1500
    couponCode: "SHIPZERO"
  });
  assert.equal(quote.freeShippingApplied, true);
  assert.equal(quote.shippingFee, 0);
});

test("T27: Intra-state (MH->MH) splits GST into equal CGST+SGST; Inter-state (MH->KA) applies IGST", () => {
  const intra = pricingEngine.calculateStoreQuote(2, {
    storeId: store.id,
    items: [{ catalogItemId: pExcl.id, quantity: 1 }],
    buyerStateCode: "MH"
  });
  assert.equal(intra.taxSplitType, "CGST_SGST");
  assert.equal(intra.cgstTotal, 60);
  assert.equal(intra.sgstTotal, 60);
  assert.equal(intra.igstTotal, 0);

  const inter = pricingEngine.calculateStoreQuote(2, {
    storeId: store.id,
    items: [{ catalogItemId: pExcl.id, quantity: 1 }],
    buyerStateCode: "KA"
  });
  assert.equal(inter.taxSplitType, "IGST");
  assert.equal(inter.cgstTotal, 0);
  assert.equal(inter.sgstTotal, 0);
  assert.equal(inter.igstTotal, 120);
});

test("T28: Tax-inclusive pricing back-calculates base taxable amount and GST accurately", () => {
  const quote = pricingEngine.calculateStoreQuote(2, {
    storeId: store.id,
    items: [{ catalogItemId: pIncl.id, quantity: 2 }], // ₹224 incl 12% GST => ₹200 base + ₹24 GST each
    deliveryType: "STORE_PICKUP"
  });
  assert.equal(quote.rawPreTaxSubtotal, 400);
  assert.equal(quote.taxTotal, 48);
  assert.equal(quote.grandTotal, 448);
});

test("T29: COD fee added cleanly and COD_LIMIT_EXCEEDED enforces store max COD ceiling", () => {
  const codOk = pricingEngine.calculateStoreQuote(2, {
    storeId: store.id,
    items: [{ catalogItemId: pExcl.id, quantity: 1 }],
    paymentMethod: "COD"
  });
  assert.equal(codOk.codFee, 40);
  assert.equal(codOk.grandTotal, 1240);

  assert.throws(
    () => pricingEngine.calculateStoreQuote(2, {
      storeId: store.id,
      items: [{ catalogItemId: pExcl.id, quantity: 3 }], // > 3000 cod_max_amount
      paymentMethod: "COD"
    }),
    (err) => err.code === "COD_LIMIT_EXCEEDED"
  );
});

test("T30: Shared universalPricingService.calculateCartQuote now honors active promo codes", () => {
  const uq = universalPricingService.calculateCartQuote(2, {
    items: [{ itemId: pExcl.id, quantity: 1 }],
    promoCode: "FEST20"
  });
  assert.equal(uq.promoDiscount, 200);
  assert.equal(uq.netSubtotal, 800);
});
