import test from "node:test";
import assert from "node:assert/strict";
import { createEcomTestEnvironment } from "./helpers/ecomMockDb.js";
import { ecomStoreService as storeService } from "../src/modules/ecommerce/index.js";
import { ecomCatalogService as catalogService } from "../src/modules/ecommerce/index.js";
import { ecomProcurementService as procurementService } from "../src/modules/ecommerce/index.js";
import { ecomInventoryService as inventoryService } from "../src/modules/ecommerce/index.js";

const env = createEcomTestEnvironment();
env.install();


const store = storeService.getOrCreateStore(2, { entityId: 20 });
const wh = store.defaultWarehouse;

const prod = catalogService.createProduct(2, store.id, {
  title: "Woven Cane Lamp",
  sku: "CANE-LAMP",
  base_price: 2200,
  cost_price: 500,
  opening_stock: 10,
  warehouse_id: wh.id
});
const variantId = prod.variants[0].id;
let supId = null;
let poId = null;
let invId = null;

test("T41: Supplier onboarding encrypts bank details and masks secret output", () => {
  const sup = procurementService.createSupplier(2, store.id, {
    supplier_code: "SUP-ART-01",
    name: "Malabar Craft Collective",
    gstin: "27AABCM1111F1Z1",
    state_code: "MH",
    opening_balance: 1000,
    bankDetails: { accountNumber: "123456789012", ifsc: "HDFC0001234" }
  });
  supId = sup.id;
  assert.ok(sup.bank_details_encrypted.startsWith("enc:aes-256-gcm:"));
  const list = procurementService.listSuppliers(2, store.id, {});
  assert.equal(list[0].bank_details_encrypted, undefined);
  assert.equal(list[0].hasBankDetails, true);
});

test("T42: Creating Purchase Order calculates totals and increments incoming_qty", () => {
  const po = procurementService.createPurchaseOrder(2, store.id, {
    supplier_id: supId,
    warehouse_id: wh.id,
    freight_cost: 500,
    items: [{ variant_id: variantId, ordered_qty: 20, unit_cost: 700, tax_rate: 12 }]
  });
  poId = po.id;
  assert.equal(po.status, "SENT");
  assert.equal(po.subtotal, 14000);
  assert.equal(po.tax_total, 1680);
  assert.equal(po.grand_total, 16180);

  const bal = inventoryService.getInventoryBalances(2, store.id, { warehouseId: wh.id })[0];
  assert.equal(bal.incoming_qty, 20);
});

test("T43: Partial Goods Receipt (GRN 1) receives 10 units with freight allocation and updates Moving-Average Cost", async () => {
  // Existing: 10 units @ ₹500 = ₹5,000. Receiving 10 units @ ₹700 + ₹500 freight => ₹750/unit landed = ₹7,500
  // New MAC = (5000 + 7500) / 20 = ₹625
  const res = await procurementService.receiveGoodsAgainstPo(2, poId, {
    freight_allocated: 500,
    items: [{ variant_id: variantId, received_qty: 10, unit_cost: 700 }]
  });
  assert.equal(res.purchaseOrder.status, "PARTIALLY_RECEIVED");
  const bal = inventoryService.getInventoryBalances(2, store.id, { warehouseId: wh.id })[0];
  assert.equal(bal.on_hand_qty, 20);
  assert.equal(bal.incoming_qty, 10);
  assert.equal(bal.moving_avg_cost, 625);
});

test("T44: Final GRN transitions Purchase Order to RECEIVED and zeros incoming_qty", async () => {
  // Receiving remaining 10 units @ ₹700 (no extra freight) => (20*625 + 10*700) / 30 = 19500 / 30 = ₹650
  const res = await procurementService.receiveGoodsAgainstPo(2, poId, {
    items: [{ variant_id: variantId, received_qty: 10, unit_cost: 700 }]
  });
  assert.equal(res.purchaseOrder.status, "RECEIVED");
  const bal = inventoryService.getInventoryBalances(2, store.id, { warehouseId: wh.id })[0];
  assert.equal(bal.on_hand_qty, 30);
  assert.equal(bal.incoming_qty, 0);
  assert.equal(bal.moving_avg_cost, 650);
});

test("T45: Over-receiving beyond ordered PO quantity is rejected with HTTP 400", async () => {
  await assert.rejects(
    () => procurementService.receiveGoodsAgainstPo(2, poId, {
      items: [{ variant_id: variantId, received_qty: 1 }]
    }),
    { statusCode: 400 }
  );
});

test("T46: Exact Moving-Average Cost (₹650) flows into SALE_ISSUE movement on sale", async () => {
  const hold = await inventoryService.reserveOrderItems(2, store.id, [{ variantId, quantity: 2 }], { warehouseId: wh.id });
  const issued = await inventoryService.commitHoldToSaleIssue(2, store.id, hold.holdToken, 8801);
  assert.equal(issued[0].unitCostCogs, 650);
});

test("T47: Vendor Purchase Invoice creates AP obligation with CGST+SGST", () => {
  const pinv = procurementService.createPurchaseInvoice(2, store.id, {
    supplier_id: supId,
    purchase_order_id: poId,
    vendor_invoice_number: "MC-8812",
    subtotal: 14500,
    cgst_amount: 870,
    sgst_amount: 870
  });
  invId = pinv.id;
  assert.equal(pinv.tax_total, 1740);
  assert.equal(pinv.grand_total, 16240);
  assert.equal(pinv.payment_status, "UNPAID");
});

test("T48: Partial supplier payment sets invoice PARTIALLY_PAID, full payment sets PAID", () => {
  procurementService.recordSupplierPayment(2, store.id, {
    supplier_id: supId,
    purchase_invoice_id: invId,
    amount: 6240,
    payment_mode: "BANK_TRANSFER",
    reference_no: "NEFT001"
  });
  let inv = env.tables.ecom_purchase_invoices.find((i) => i.id === invId);
  assert.equal(inv.payment_status, "PARTIALLY_PAID");

  procurementService.recordSupplierPayment(2, store.id, {
    supplier_id: supId,
    purchase_invoice_id: invId,
    amount: 10000,
    payment_mode: "UPI",
    reference_no: "UTR002"
  });
  inv = env.tables.ecom_purchase_invoices.find((i) => i.id === invId);
  assert.equal(inv.payment_status, "PAID");
  assert.equal(inv.amount_paid, 16240);
});

test("T49: Purchase Return creates Debit Note and decrements warehouse stock", async () => {
  const beforeBal = inventoryService.getInventoryBalances(2, store.id, { warehouseId: wh.id })[0].on_hand_qty;
  const dn = await procurementService.createPurchaseReturn(2, store.id, {
    supplier_id: supId,
    purchase_order_id: poId,
    warehouse_id: wh.id,
    variant_id: variantId,
    quantity: 3,
    unit_cost: 650,
    reason: "Minor weave defect returned"
  });
  assert.equal(dn.total_amount, 1950);
  const afterBal = inventoryService.getInventoryBalances(2, store.id, { warehouseId: wh.id })[0].on_hand_qty;
  assert.equal(afterBal, beforeBal - 3);
});

test("T50: Supplier Payables summary reconciles opening balance + billed - paid", () => {
  const ap = procurementService.getSupplierPayablesSummary(2, store.id);
  const row = ap.suppliers.find((s) => s.supplierId === supId);
  // opening 1000 + billed 16240 - paid 16240 = 1000
  assert.equal(row.totalBilled, 16240);
  assert.equal(row.totalPaid, 16240);
  assert.equal(row.balancePayable, 1000);
});
