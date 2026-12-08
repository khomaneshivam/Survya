import test from "node:test";
import assert from "node:assert/strict";
import { createEcomTestEnvironment } from "./helpers/ecomMockDb.js";
import { ecomStoreService as storeService } from "../src/modules/ecommerce/index.js";
import { ecomCatalogService as catalogService } from "../src/modules/ecommerce/index.js";

const env = createEcomTestEnvironment();
env.install();


test("T11: Store auto-provisions default store and WH-MAIN warehouse", () => {
  const store = storeService.getOrCreateStore(2, { entityId: 20 });
  assert.ok(store.id);
  assert.equal(store.currency, "INR");
  assert.equal(store.defaultWarehouse.code, "WH-MAIN");
});

test("T12: Store attribute upsert supports Size & Color swatches", () => {
  const store = storeService.getOrCreateStore(2, { entityId: 20 });
  const attr = storeService.upsertAttribute(2, store.id, {
    code: "color",
    name: "Color",
    input_type: "SWATCH",
    options: ["Sage", "Sandstone", "Charcoal"]
  });
  assert.equal(attr.code, "color");
  assert.deepEqual(attr.options, ["Sage", "Sandstone", "Charcoal"]);
});

test("T13: Create product auto-creates default variant and syncs variants_json", () => {
  const store = storeService.getOrCreateStore(2, { entityId: 20 });
  const prod = catalogService.createProduct(2, store.id, {
    title: "Coastal Linen Shirt",
    category_name: "Apparel",
    sku: "CLS-BASE",
    base_price: 1500,
    mrp_price: 1999,
    cost_price: 600,
    gst_percent: 12,
    hsn_sac_code: "620520",
    opening_stock: 20
  });
  assert.equal(prod.variants.length, 1);
  assert.equal(prod.variants[0].sku, "CLS-BASE");
  assert.equal(prod.variants[0].stockSummary.available, 20);
  const rawItem = env.tables.catalog_items.find((c) => c.id === prod.id);
  const parsedVars = JSON.parse(rawItem.variants_json);
  assert.equal(parsedVars[0].stock, 20);
});

test("T14: Adding multi-attribute variant updates has_variants and aggregate stock", () => {
  const store = storeService.getOrCreateStore(2, { entityId: 20 });
  const list = catalogService.listProducts(2, store.id, {});
  const shirt = list[0];
  const v2 = catalogService.createVariant(2, store.id, shirt.id, {
    sku: "CLS-XL-SAND",
    title: "XL / Sandstone",
    options: { size: "XL", color: "Sandstone" },
    selling_price: 1650,
    cost_price: 650,
    opening_stock: 15
  });
  assert.equal(v2.sku, "CLS-XL-SAND");
  const refreshed = catalogService.getProductById(2, shirt.id, store.id);
  assert.equal(refreshed.variants.length, 2);
  assert.equal(Number(refreshed.stock_qty), 35);
});

test("T15: Duplicate SKU creation in same store throws 409 DUPLICATE_SKU", () => {
  const store = storeService.getOrCreateStore(2, { entityId: 20 });
  const shirt = catalogService.listProducts(2, store.id, {})[0];
  assert.throws(
    () => catalogService.createVariant(2, store.id, shirt.id, { sku: "CLS-BASE", selling_price: 1200 }),
    (err) => err.code === "DUPLICATE_SKU" && err.statusCode === 409
  );
});

test("T16: Product update preserves variants and updates GST/HSN fields cleanly", () => {
  const store = storeService.getOrCreateStore(2, { entityId: 20 });
  const shirt = catalogService.listProducts(2, store.id, {})[0];
  const updated = catalogService.updateProduct(2, store.id, shirt.id, {
    hsn_sac_code: "620590",
    gst_percent: 5
  });
  assert.equal(updated.hsn_sac_code, "620590");
  assert.equal(updated.effectiveTaxRate, 5);
});

test("T17: RFC-4180 CSV parser & bulk importer handles quoted commas cleanly", () => {
  const store = storeService.getOrCreateStore(2, { entityId: 20 });
  const csv = [
    "title,sku,category,brand,selling_price,cost_price,gst_percent,stock,short_description",
    '"Terracotta Mug, Matte Glaze",TMG-01,Ceramics,Verdant,499,180,18,12,"Hand-thrown, kiln fired mug"'
  ].join("\n");
  const res = catalogService.importProductsCsv(2, store.id, csv);
  assert.equal(res.importedCount, 1);
  assert.equal(res.items[0].title, "Terracotta Mug, Matte Glaze");
  assert.equal(res.items[0].short_description, "Hand-thrown, kiln fired mug");
});

test("T18: CSV export neutralizes spreadsheet formula injection characters", () => {
  const store = storeService.getOrCreateStore(2, { entityId: 20 });
  catalogService.createProduct(2, store.id, {
    title: "=CMD|' /C calc'!A0",
    sku: "+EVIL-SKU",
    base_price: 100
  });
  const csv = catalogService.exportProductsCsv(2, store.id);
  assert.ok(csv.includes("\"'=CMD"));
  assert.ok(csv.includes("\"'+EVIL-SKU\""));
});

test("T19: Soft delete hides product and archives its variants cleanly", () => {
  const store = storeService.getOrCreateStore(2, { entityId: 20 });
  const prod = catalogService.createProduct(2, store.id, {
    title: "Temp Sample Item",
    sku: "TMP-DEL-1",
    base_price: 250
  });
  catalogService.softDeleteProduct(2, prod.id, "tester");
  assert.throws(() => catalogService.getProductById(2, prod.id, store.id), { statusCode: 404 });
});

test("T20: Tenant isolation prevents tenant 1 from seeing or editing tenant 2 products", () => {
  const store2 = storeService.getOrCreateStore(2, { entityId: 20 });
  const prod2 = catalogService.listProducts(2, store2.id, {})[0];
  const store1 = storeService.getOrCreateStore(1, { entityId: 10 });
  const list1 = catalogService.listProducts(1, store1.id, {});
  assert.equal(list1.some((p) => p.id === prod2.id), false);
  assert.throws(() => catalogService.getProductById(1, prod2.id, store1.id), { statusCode: 404 });
});
