import test from "node:test";
import assert from "node:assert/strict";
import { createEcomTestEnvironment } from "./helpers/ecomMockDb.js";
import { ecomStoreService as storeService } from "../src/modules/ecommerce/index.js";
import { ecomCatalogService as catalogService } from "../src/modules/ecommerce/index.js";
import { ecomInventoryService as inventoryService } from "../src/modules/ecommerce/index.js";
import { eventBus as bus } from "../src/modules/workflows/index.js";

const env = createEcomTestEnvironment();
env.install();


const store = storeService.getOrCreateStore(2, { entityId: 20 });
const whMain = store.defaultWarehouse;
const whDelhi = storeService.createWarehouse(2, store.id, { code: "WH-DEL", name: "Delhi Hub", state_code: "DL" });

const ceramic = catalogService.createProduct(2, store.id, {
  title: "Stoneware Vase",
  sku: "VASE-01",
  base_price: 900,
  cost_price: 400,
  opening_stock: 10,
  warehouse_id: whMain.id
});
const variantId = ceramic.variants[0].id;

test("T31: Opening stock creates immutable ledger entry and exact balance valuation", () => {
  const bals = inventoryService.getInventoryBalances(2, store.id, { warehouseId: whMain.id });
  const vBal = bals.find((b) => Number(b.variant_id) === Number(variantId));
  assert.equal(vBal.on_hand_qty, 10);
  assert.equal(vBal.available_qty, 10);
  assert.equal(vBal.total_valuation, 4000);
});

test("T32: Stock adjustment IN/OUT updates balances and records before/after quantities", async () => {
  const r1 = await inventoryService.postStockMovement(2, {
    storeId: store.id,
    warehouseId: whMain.id,
    variantId,
    movementType: "ADJUSTMENT_IN",
    quantity: 5,
    reason: "Cycle count gain",
    idempotencyKey: "ADJ_IN_1"
  });
  assert.equal(r1.movement.before_on_hand, 10);
  assert.equal(r1.movement.after_on_hand, 15);
  assert.equal(r1.balance.available_qty, 15);
});

test("T33: Duplicate idempotencyKey returns original movement without double-counting stock", async () => {
  const rDup = await inventoryService.postStockMovement(2, {
    storeId: store.id,
    warehouseId: whMain.id,
    variantId,
    movementType: "ADJUSTMENT_IN",
    quantity: 5,
    idempotencyKey: "ADJ_IN_1"
  });
  assert.equal(rDup.idempotent, true);
  assert.equal(rDup.balance.on_hand_qty, 15);
});

test("T34: Damaged write-off decreases sellable on_hand and increments damaged_qty", async () => {
  const dmg = await inventoryService.postStockMovement(2, {
    storeId: store.id,
    warehouseId: whMain.id,
    variantId,
    movementType: "DAMAGED_WRITE_OFF",
    quantity: 2,
    reason: "Shelf breakage"
  });
  assert.equal(dmg.balance.on_hand_qty, 13);
  assert.equal(dmg.balance.damaged_qty, 2);
});

test("T35: Atomic inter-warehouse stock transfer moves units and preserves unit cost", async () => {
  const trf = await inventoryService.transferStock(2, {
    storeId: store.id,
    fromWarehouseId: whMain.id,
    toWarehouseId: whDelhi.id,
    variantId,
    quantity: 4,
    reason: "North stock replenishment"
  });
  assert.equal(trf.fromBalance.on_hand_qty, 9);
  assert.equal(trf.toBalance.on_hand_qty, 4);
  assert.equal(trf.toBalance.moving_avg_cost, 400);
});

test("T36: Checkout reservation hold locks stock and releaseHoldToken restores availability", async () => {
  const hold = await inventoryService.reserveOrderItems(2, store.id, [{ variantId, quantity: 3 }], {
    warehouseId: whMain.id,
    customerPhone: "919988776655"
  });
  const afterHold = inventoryService.getInventoryBalances(2, store.id, { warehouseId: whMain.id })[0];
  assert.equal(afterHold.on_hand_qty, 9);
  assert.equal(afterHold.reserved_qty, 3);
  assert.equal(afterHold.available_qty, 6);

  await inventoryService.releaseHoldToken(2, hold.holdToken);
  const afterRel = inventoryService.getInventoryBalances(2, store.id, { warehouseId: whMain.id })[0];
  assert.equal(afterRel.reserved_qty, 0);
  assert.equal(afterRel.available_qty, 9);
});

test("T37: Requesting more than available stock fails with 409 INSUFFICIENT_STOCK and rolls back", async () => {
  await assert.rejects(
    () => inventoryService.reserveOrderItems(2, store.id, [{ variantId, quantity: 99 }], { warehouseId: whMain.id }),
    (err) => err.code === "INSUFFICIENT_STOCK" && err.statusCode === 409
  );
  const bal = inventoryService.getInventoryBalances(2, store.id, { warehouseId: whMain.id })[0];
  assert.equal(bal.available_qty, 9);
});

test("T38: Parallel concurrency checkouts serialize safely and prevent oversell below zero", async () => {
  // Currently 9 available in whMain. Launch 4 parallel requests for 4 units each (only 2 can succeed = 8 sold, 1 left)
  const results = await Promise.allSettled([
    inventoryService.reserveOrderItems(2, store.id, [{ variantId, quantity: 4 }], { warehouseId: whMain.id }),
    inventoryService.reserveOrderItems(2, store.id, [{ variantId, quantity: 4 }], { warehouseId: whMain.id }),
    inventoryService.reserveOrderItems(2, store.id, [{ variantId, quantity: 4 }], { warehouseId: whMain.id }),
    inventoryService.reserveOrderItems(2, store.id, [{ variantId, quantity: 4 }], { warehouseId: whMain.id })
  ]);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");
  assert.equal(fulfilled.length, 2);
  assert.equal(rejected.length, 2);

  const bal = inventoryService.getInventoryBalances(2, store.id, { warehouseId: whMain.id })[0];
  assert.equal(bal.reserved_qty, 8);
  assert.equal(bal.available_qty, 1);

  // Release both holds for downstream commit test
  for (const r of fulfilled) {
    await inventoryService.releaseHoldToken(2, r.value.holdToken);
  }
});

test("T39: Committing hold to SALE_ISSUE deducts on_hand & reserved permanently", async () => {
  const hold = await inventoryService.reserveOrderItems(2, store.id, [{ variantId, quantity: 2 }], { warehouseId: whMain.id });
  const issued = await inventoryService.commitHoldToSaleIssue(2, store.id, hold.holdToken, 7001);
  assert.equal(issued[0].unitCostCogs, 400);
  const bal = inventoryService.getInventoryBalances(2, store.id, { warehouseId: whMain.id })[0];
  assert.equal(bal.on_hand_qty, 7);
  assert.equal(bal.reserved_qty, 0);
  assert.equal(bal.available_qty, 7);
});

test("T40: Dropping below reorder point emits inventory.low_stock workflow event", async () => {
  const emitted = [];
  // bus imported at module top
  const origEmit = bus.emitEvent;
  bus.emitEvent = async (tId, evt, payload) => { emitted.push({ tId, evt, payload }); return []; };
  try {
    // 7 available; threshold is 5; take out 3 => 4 remaining <= 5
    await inventoryService.postStockMovement(2, {
      storeId: store.id,
      warehouseId: whMain.id,
      variantId,
      movementType: "ADJUSTMENT_OUT",
      quantity: 3,
      reason: "Stock shrink check"
    });
    assert.ok(emitted.some((e) => e.evt === "inventory.low_stock" && e.payload.availableQty === 4));
  } finally {
    bus.emitEvent = origEmit;
  }
});
