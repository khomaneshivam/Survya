import test from "node:test";
import assert from "node:assert/strict";
import { createEcomTestEnvironment } from "./helpers/ecomMockDb.js";
import { ecomStoreService as storeService } from "../src/modules/ecommerce/index.js";
import { ecomCatalogService as catalogService } from "../src/modules/ecommerce/index.js";
import { unifiedCatalogService } from "../src/modules/studio/index.js";
import { ecomCartCheckoutService as cartCheckoutService } from "../src/modules/ecommerce/index.js";
import { inappRuntimeService } from "../src/modules/studio/index.js";
import { industryBlueprintService } from "../src/modules/studio/index.js";
import { validateComponentTurnInput, COMPONENT_TYPES } from "../src/modules/studio/index.js";

const env = createEcomTestEnvironment();
// Extend offline mock DB with runtime tables used during storefront resolution
env.tables.inapp_screens = [];
env.tables.experience_versions = [];
env.tables.catalog_addons = [];
env.tables.catalog_addon_groups = [];
env.tables.catalog_item_variants = [];
env.tables.ai_knowledge_sources = [];
env.tables.properties = [];
env.install();


const TENANT_ID = 2;

test("T71: Store creation & Storefront URL Slug update auto-provision published /x/:slug without 404 (including -shop fallback)", () => {
  const store = storeService.getOrCreateStore(TENANT_ID, { entityId: 20 });
  assert.ok(store.storefrontSlug);

  // Public runtime loads exact store_slug immediately
  const live = inappRuntimeService.getPublicExperience(store.store_slug);
  assert.equal(live.experience.domainType, "RETAIL_ECOM");
  assert.ok(live.storeConfig);

  // Legacy -shop bookmark also auto-resolves without 404
  const legacyLive = inappRuntimeService.getPublicExperience(`${store.store_slug}-shop`);
  assert.equal(legacyLive.experience.slug, store.store_slug);

  // Update slug + branding in Store Settings -> synced immediately
  const updated = storeService.updateStore(TENANT_ID, store.id, {
    store_slug: "omkar-1gm-gold",
    store_name: "Omkar 1gm Jewellery",
    brand_color: "#7C2D12",
    logo_url: "https://cdn.example.com/logo.png",
    banner_url: "https://cdn.example.com/banner.png",
    flat_shipping_fee: 49,
    free_shipping_threshold: 999
  });
  assert.equal(updated.storefrontSlug, "omkar-1gm-gold");

  const afterUpdate = inappRuntimeService.getPublicExperience("omkar-1gm-gold");
  assert.equal(afterUpdate.experience.name, "Omkar 1gm Jewellery");
  assert.equal(afterUpdate.experience.theme.primaryColor, "#7C2D12");
  assert.equal(afterUpdate.experience.theme.logoUrl, "https://cdn.example.com/logo.png");
  assert.equal(afterUpdate.experience.theme.coverImageUrl, "https://cdn.example.com/banner.png");
  assert.equal(afterUpdate.storeConfig.flatShippingFee, 49);
  assert.equal(afterUpdate.storeConfig.freeShippingThreshold, 999);
});

test("T72: Retail Qty × Price × 18% GST + Shipping Threshold math computes accurately (never 12% or qty=1 bug)", () => {
  const store = storeService.getOrCreateStore(TENANT_ID, { entityId: 20 });
  const hamper = catalogService.createProduct(TENANT_ID, store.id, {
    title: "Artisan Gift Hamper",
    sku: "HAMPER-18",
    base_price: 2499,
    gst_percent: 18,
    opening_stock: 25,
    image_url: "https://cdn.example.com/hamper-1.png",
    gallery: ["https://cdn.example.com/hamper-1.png", "https://cdn.example.com/hamper-2.png"]
  });

  // Quantity = 2 => 4998 subtotal + 18% GST (899.64) + 0 shipping (>= 999)
  const q2 = unifiedCatalogService.calculateUnifiedQuote(TENANT_ID, {
    domainType: "RETAIL_ECOM",
    offeringId: hamper.id,
    quantity: 2,
    deliveryType: "SHIPPING",
    paymentMethod: "ONLINE"
  });

  assert.equal(q2.itemsSubtotal, 4998);
  assert.equal(q2.gstPercent, 18);
  assert.equal(q2.totalGst, 899.64);
  assert.equal(q2.shippingFee, 0);
  assert.equal(q2.grandTotal, 5897.64);

  // Public runtime quote endpoint matches cleanly
  const pubQuote = inappRuntimeService.calculatePublicQuote(store.store_slug, {
    offeringId: hamper.id,
    quantity: 2
  });
  assert.equal(pubQuote.itemsSubtotal, 4998);
  assert.equal(pubQuote.gstPercent, 18);
  assert.equal(pubQuote.totalGst, 899.64);
  assert.equal(pubQuote.grandTotal, 5897.64);

  // Small order below free_shipping_threshold (999) incurs flat_shipping_fee (49)
  const smallProd = catalogService.createProduct(TENANT_ID, store.id, {
    title: "Brass Diya",
    sku: "DIYA-5",
    base_price: 400,
    gst_percent: 5,
    opening_stock: 30
  });
  const qSmall = inappRuntimeService.calculatePublicQuote(store.store_slug, {
    offeringId: smallProd.id,
    quantity: 1
  });
  assert.equal(qSmall.itemsSubtotal, 400);
  assert.equal(qSmall.gstPercent, 5);
  assert.equal(qSmall.totalGst, 20);
  assert.equal(qSmall.shippingFee, 49);
  assert.equal(qSmall.grandTotal, 469);
});

test("T73: Product Edit, Multi-Attribute Variant SKU Edit & Image Gallery sync persist cleanly", () => {
  const store = storeService.getOrCreateStore(TENANT_ID, { entityId: 20 });
  const prod = catalogService.createProduct(TENANT_ID, store.id, {
    title: "Cotton Kurta",
    sku: "KURTA-01",
    base_price: 999,
    gst_percent: 12,
    opening_stock: 15
  });

  const updatedProd = catalogService.updateProduct(TENANT_ID, store.id, prod.id, {
    title: "Organic Cotton Kurta",
    base_price: 1199,
    gst_percent: 5,
    reorder_point: 8,
    image_url: "https://cdn.example.com/kurta-main.png",
    gallery: ["https://cdn.example.com/kurta-main.png", "https://cdn.example.com/kurta-side.png"]
  });
  assert.equal(updatedProd.title, "Organic Cotton Kurta");
  assert.equal(Number(updatedProd.base_price), 1199);
  assert.equal(Number(updatedProd.gst_percent), 5);
  assert.equal(Number(updatedProd.reorder_point), 8);
  assert.equal(updatedProd.media.length, 2);

  const variant = catalogService.createVariant(TENANT_ID, store.id, prod.id, {
    sku: "KURTA-L-NVY",
    title: "L / Navy",
    options: { size: "L", color: "Navy" },
    selling_price: 1249,
    cost_price: 600,
    opening_stock: 12,
    image_url: "https://cdn.example.com/kurta-nvy.png"
  });
  const editedVariant = catalogService.updateVariant(TENANT_ID, variant.id, {
    title: "L / Royal Navy",
    selling_price: 1299,
    options: { size: "L", color: "Royal Navy" },
    image_url: "https://cdn.example.com/kurta-royal.png"
  });
  assert.equal(editedVariant.title, "L / Royal Navy");
  assert.equal(Number(editedVariant.selling_price), 1299);
  assert.equal(editedVariant.image_url, "https://cdn.example.com/kurta-royal.png");
});

test("T74: Multi-SKU Manual Order checkout persists multiple line items and full shipping address", async () => {
  const store = storeService.getOrCreateStore(TENANT_ID, { entityId: 20 });
  const products = catalogService.listProducts(TENANT_ID, store.id);
  const v1 = products[0].variants[0];
  const v2 = products[1].variants[0];

  const result = await cartCheckoutService.checkoutOrder(TENANT_ID, {
    storeId: store.id,
    orderSource: "MANUAL_ADMIN",
    customerName: "Aarav Joshi",
    customerPhone: "919822334455",
    deliveryType: "SHIPPING",
    paymentMethod: "COD",
    shippingAddress: { line1: "42 FC Road", city: "Pune", stateCode: "MH", pincode: "411004" },
    items: [
      { catalogItemId: v1.catalog_item_id, variantId: v1.id, quantity: 1 },
      { catalogItemId: v2.catalog_item_id, variantId: v2.id, quantity: 2 }
    ]
  });

  assert.equal(result.items.length, 2);
  assert.ok(result.order.reference_code);
  assert.equal(result.order.delivery_type, "SHIPPING");
  const holdRows = env.tables.catalog_inventory_holds.filter((h) => h.hold_token === result.hold.holdToken);
  assert.equal(holdRows.length, 2);
  assert.ok(holdRows.every((h) => typeof h.session_ref === "string" && h.session_ref.length > 0));
});

test("T75: Retail Demo chat bubble does not repeat selected product title on subsequent Qty/Address steps & enforces 6-digit PIN", () => {
  const checkFail = validateComponentTurnInput(COMPONENT_TYPES.ADDRESS_COLLECTION, {
    customerName: "Riya",
    customerPhone: "9876543210",
    address: "12 MG Road",
    city: "Pune",
    pincode: "123"
  });
  assert.equal(checkFail.valid, false);
  assert.ok(checkFail.fieldErrors.pincode);

  const checkPass = validateComponentTurnInput(COMPONENT_TYPES.ADDRESS_COLLECTION, {
    customerName: "Riya",
    customerPhone: "9876543210",
    address: "12 MG Road",
    city: "Pune",
    pincode: "411001"
  });
  assert.equal(checkPass.valid, true);

  const started = industryBlueprintService.startInteractiveDemo("retail-store");
  assert.equal(started.catalogItems[0].taxRate, 18);
  assert.ok(String(started.catalogItems[0].imageUrl || "").startsWith("data:image/svg+xml"));

  const step1 = industryBlueprintService.advanceInteractiveDemo(started.demoToken, {
    fromScreenKey: "welcome",
    action: "SELECT_ITEM",
    selectedItemId: 911
  });
  assert.equal(step1.transcript[1].userSummary, "Artisan Gift Hamper");

  const step2 = industryBlueprintService.advanceInteractiveDemo(started.demoToken, {
    fromScreenKey: "quantity",
    action: "NEXT",
    formValues: { quantity: 2 }
  });
  assert.equal(step2.transcript[3].userSummary, "Qty: 2");
  assert.notEqual(step2.transcript[3].userSummary, "Artisan Gift Hamper");

  const step3 = industryBlueprintService.advanceInteractiveDemo(started.demoToken, {
    fromScreenKey: "address",
    action: "NEXT",
    formValues: { customerName: "Riya", customerPhone: "9876543210", address: "12 MG Road", city: "Pune", pincode: "411001" }
  });
  assert.ok(step3.transcript[5].userSummary.includes("411001"));
  assert.notEqual(step3.transcript[5].userSummary, "Artisan Gift Hamper");
});
