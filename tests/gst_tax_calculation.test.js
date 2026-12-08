import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/shared/index.js";
import { createOrder } from "../src/modules/studio/index.js";

describe("GST Tax Slab and Pricing Calculation Engine", () => {
  let testEntityId;
  let foodItemId;
  let taxInclusiveItemId;
  let variantItemId;
  let variantItemId_varId;

  before(async () => {
    // Ensure test business entity exists
    const entity = db.prepare("SELECT id FROM business_entities WHERE id = 2 OR domain = 'DINING' LIMIT 1").get();
    testEntityId = entity?.id || 1;

    // Check master_tax_slabs are populated
    const slab5 = db.prepare("SELECT * FROM master_tax_slabs WHERE slab_code = 'SLAB_5' LIMIT 1").get();
    assert.ok(slab5, "SLAB_5 should exist");
    assert.equal(slab5.tax_rate, 5.0);

    // Create a mock food item with 5% GST
    const ins1 = db.prepare(`
      INSERT INTO catalog_items (
        tenant_id, entity_id, item_type, title, slug, sku,
        base_price, tax_rate, gst_percent, master_tax_slab_id, is_tax_inclusive,
        stock_qty, track_inventory, is_active, delete_status
      ) VALUES (1, ?, 'FOOD', 'Test Malvani Thali', 'test-malvani-thali', 'TEST-THALI-01', 500, 5, 5, ?, 0, 50, 1, 1, 0)
    `).run(testEntityId, slab5.id);
    foodItemId = ins1.lastInsertRowid;

    // Create a tax-inclusive item (MRP 1050 with 5% inclusive tax)
    const ins2 = db.prepare(`
      INSERT INTO catalog_items (
        tenant_id, entity_id, item_type, title, slug, sku,
        base_price, tax_rate, gst_percent, master_tax_slab_id, is_tax_inclusive,
        stock_qty, track_inventory, is_active, delete_status
      ) VALUES (1, ?, 'FOOD', 'Test Inclusive Buffet', 'test-inclusive-buffet', 'TEST-BUFFET-01', 1050, 5, 5, ?, 1, 50, 1, 1, 0)
    `).run(testEntityId, slab5.id);
    taxInclusiveItemId = ins2.lastInsertRowid;

    // Create an item with variant (380 base + 150 variant delta)
    const ins3 = db.prepare(`
      INSERT INTO catalog_items (
        tenant_id, entity_id, item_type, title, slug, sku,
        base_price, tax_rate, gst_percent, master_tax_slab_id, is_tax_inclusive,
        stock_qty, track_inventory, is_active, delete_status
      ) VALUES (1, ?, 'FOOD', 'Test Pizza Special', 'test-pizza-special', 'TEST-PIZZA-01', 380, 5, 5, ?, 0, 50, 1, 1, 0)
    `).run(testEntityId, slab5.id);
    variantItemId = ins3.lastInsertRowid;

    const insVar = db.prepare(`
      INSERT INTO catalog_item_variants (tenant_id, item_id, title, sku, price_delta)
      VALUES (1, ?, 'Large 14-inch', 'TEST-PIZZA-LRG', 150)
    `).run(variantItemId);
    variantItemId_varId = insVar.lastInsertRowid;
  });

  after(() => {
    try {
      if (foodItemId) db.prepare("DELETE FROM catalog_items WHERE id = ?").run(foodItemId);
      if (taxInclusiveItemId) db.prepare("DELETE FROM catalog_items WHERE id = ?").run(taxInclusiveItemId);
      if (variantItemId) {
        db.prepare("DELETE FROM catalog_item_variants WHERE item_id = ?").run(variantItemId);
        db.prepare("DELETE FROM catalog_items WHERE id = ?").run(variantItemId);
      }
    } catch (_) {}
  });

  test("1. Tax precedence: calculates 5% GST correctly on food items", async () => {
    const order = createOrder({
      entity_id: testEntityId,
      customer_name: "Rahul Verma",
      customer_phone: "919876543210",
      items: [{ item_id: foodItemId, quantity: 2 }]
    }, 1);

    assert.equal(order.subtotal, 1000);
    assert.equal(order.tax_total, 50);
    assert.equal(order.grand_total, 1050);
    assert.equal(order.items[0].unit_price, 500);
    assert.equal(order.items[0].tax_amount, 50);
  });

  test("2. Variant pricing and GST calculation: 2x Large Pizza (380 + 150 = 530 each) gives 1060 subtotal, 53 GST, 1113 grand total", async () => {
    const order = createOrder({
      entity_id: testEntityId,
      customer_name: "Sneha Patil",
      customer_phone: "919822334455",
      items: [{ item_id: variantItemId, variant_id: variantItemId_varId, quantity: 2 }]
    }, 1);

    assert.equal(order.subtotal, 1060);
    assert.equal(order.tax_total, 53);
    assert.equal(order.grand_total, 1113);
    assert.equal(order.items[0].unit_price, 530);
    assert.equal(order.items[0].tax_amount, 53);
    assert.equal(order.items[0].total_price, 1113);
  });

  test("3. Tax-inclusive pricing: 1050 total with 5% inclusive GST extracts 1000 subtotal and 50 GST", async () => {
    const order = createOrder({
      entity_id: testEntityId,
      customer_name: "Amit Sharma",
      customer_phone: "919833445566",
      items: [{ item_id: taxInclusiveItemId, quantity: 1 }]
    }, 1);

    assert.equal(order.grand_total, 1050);
    assert.equal(order.subtotal, 1000);
    assert.equal(order.tax_total, 50);
  });

  test("4. Legacy items: fallback to tax_rate when gst_percent is 0", async () => {
    // Insert item where gst_percent is 0 but tax_rate is 5
    const ins = db.prepare(`
      INSERT INTO catalog_items (
        tenant_id, entity_id, item_type, title, slug, sku,
        base_price, tax_rate, gst_percent, master_tax_slab_id, is_tax_inclusive,
        stock_qty, track_inventory, is_active, delete_status
      ) VALUES (1, ?, 'FOOD', 'Legacy Drink', 'legacy-drink', 'LEG-01', 200, 5, 0, NULL, 0, 50, 1, 1, 0)
    `).run(testEntityId);
    const legacyId = ins.lastInsertRowid;

    try {
      const order = createOrder({
        entity_id: testEntityId,
        customer_name: "Legacy Tester",
        customer_phone: "919811223344",
        items: [{ item_id: legacyId, quantity: 1 }]
      }, 1);

      assert.equal(order.subtotal, 200);
      assert.equal(order.tax_total, 10);
      assert.equal(order.grand_total, 210);
    } finally {
      db.prepare("DELETE FROM catalog_items WHERE id = ?").run(legacyId);
    }
  });

  test("5. Pre-tax prorated discount: reduces taxable base and recalculates tax", async () => {
    const order = createOrder({
      entity_id: testEntityId,
      customer_name: "Discount Customer",
      customer_phone: "919844556677",
      items: [{ item_id: foodItemId, quantity: 2 }], // 1000 base
      discount_total: 100,
      discount_pre_tax: true
    }, 1);

    // 1000 - 100 discount = 900 taxable base
    // 5% GST on 900 = 45
    // Grand total = 945
    assert.equal(order.subtotal, 900);
    assert.equal(order.tax_total, 45);
    assert.equal(order.grand_total, 945);
  });
});
