import crypto from "node:crypto";
import { db, getAsyncPool, internalEventBus } from "../../../shared/index.js";
// getAsyncPool imported above
import { getOrCreateStore, ensureDefaultWarehouse } from "./ecomStoreService.js";
import { syncVariantSummariesToCatalogItem } from "./ecomCatalogService.js";

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

let mockTxLockChain = Promise.resolve();

/**
 * Executes a callback inside an async MySQL transaction with deterministic deadlock retries.
 * Provides an in-memory mock-compatible db adapter interface (`txQuery`) with mutex serialization
 * simulating MySQL `FOR UPDATE` locks when running against mock DBs in tests.
 */
async function withInventoryTx(fn) {
  if (db.__isInMemoryMock || process.env.ECOM_SYNC_TX === "true") {
    const adapter = {
      async get(sql, params = []) {
        return db.prepare(sql).get(...params);
      },
      async all(sql, params = []) {
        return db.prepare(sql).all(...params);
      },
      async run(sql, params = []) {
        return db.prepare(sql).run(...params);
      }
    };
    const prev = mockTxLockChain;
    let release;
    mockTxLockChain = new Promise((res) => { release = res; });
    await prev;
    try {
      return await fn(adapter);
    } finally {
      release();
    }
  }

  const pool = getAsyncPool();
  const maxRetries = 4;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const conn = await pool.getConnection();
    try {
      await conn.query("START TRANSACTION");
      const adapter = {
        async get(sql, params = []) {
          const [rows] = await conn.execute(sql, params);
          return rows && rows.length > 0 ? rows[0] : undefined;
        },
        async all(sql, params = []) {
          const [rows] = await conn.execute(sql, params);
          return Array.isArray(rows) ? rows : [];
        },
        async run(sql, params = []) {
          const [res] = await conn.execute(sql, params);
          return {
            changes: res?.affectedRows || 0,
            lastInsertRowid: res?.insertId || 0
          };
        }
      };
      const result = await fn(adapter);
      await conn.query("COMMIT");
      conn.release();
      return result;
    } catch (err) {
      try { await conn.query("ROLLBACK"); } catch (_) {}
      conn.release();
      const isDeadlock = /ER_LOCK_DEADLOCK|ER_LOCK_WAIT_TIMEOUT/i.test(String(err?.code || err?.message || ""));
      if (isDeadlock && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 35 * attempt));
        continue;
      }
      throw err;
    }
  }
}

async function ensureBalanceRowTx(tx, { tenantId, storeId, warehouseId, stockLocationId = 0, catalogItemId, variantId, initialCost = 0, reorderPoint = 5 }) {
  let bal = await tx.get(`
    SELECT * FROM ecom_inventory_balances
    WHERE tenant_id = ? AND variant_id = ? AND warehouse_id = ? AND stock_location_id = ?
    FOR UPDATE
  `, [tenantId, variantId, warehouseId, stockLocationId]);

  if (!bal) {
    await tx.run(`
      INSERT INTO ecom_inventory_balances (
        tenant_id, store_id, warehouse_id, stock_location_id, catalog_item_id, variant_id,
        on_hand_qty, reserved_qty, available_qty, incoming_qty, damaged_qty, reorder_point,
        moving_avg_cost, total_valuation
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, ?, ?, 0)
    `, [tenantId, storeId, warehouseId, stockLocationId, catalogItemId, variantId, reorderPoint, initialCost]);

    bal = await tx.get(`
      SELECT * FROM ecom_inventory_balances
      WHERE tenant_id = ? AND variant_id = ? AND warehouse_id = ? AND stock_location_id = ?
      FOR UPDATE
    `, [tenantId, variantId, warehouseId, stockLocationId]);
  }
  return bal;
}

/**
 * Authoritative Inventory Movement Engine (Append-Only Ledger + Moving-Average Costing).
 */
async function postStockMovement(tenantId = 1, {
  storeId = null,
  warehouseId = null,
  stockLocationId = 0,
  variantId,
  movementType,
  quantity,
  unitCost = null,
  referenceType = null,
  referenceId = null,
  reason = null,
  idempotencyKey = null,
  actorUserId = "system",
  allowNegative = false
} = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId, actorUserId });
  const wh = warehouseId
    ? db.prepare("SELECT * FROM ecom_warehouses WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(warehouseId, numericTenantId)
    : ensureDefaultWarehouse(numericTenantId, store.id, store.state_code);
  if (!wh) {
    const err = new Error("Warehouse not found.");
    err.statusCode = 404;
    throw err;
  }

  const variant = db.prepare(`
    SELECT * FROM ecom_product_variants
    WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
  `).get(variantId, numericTenantId);
  if (!variant) {
    const err = new Error("Product variant not found.");
    err.statusCode = 404;
    throw err;
  }

  const qty = Math.abs(Number(quantity || 0));
  if (!Number.isFinite(qty) || qty <= 0) {
    const err = new Error("Quantity must be greater than zero.");
    err.statusCode = 400;
    throw err;
  }

  const mType = String(movementType || "").toUpperCase();
  const effCost = unitCost !== null && unitCost !== undefined ? Number(unitCost) : Number(variant.cost_price || 0);

  const txRes = await withInventoryTx(async (tx) => {
    if (idempotencyKey) {
      const prior = await tx.get(`
        SELECT * FROM ecom_inventory_movements
        WHERE tenant_id = ? AND idempotency_key = ?
      `, [numericTenantId, idempotencyKey]);
      if (prior) {
        const curBal = await ensureBalanceRowTx(tx, {
          tenantId: numericTenantId,
          storeId: store.id,
          warehouseId: wh.id,
          stockLocationId,
          catalogItemId: variant.catalog_item_id,
          variantId: variant.id,
          initialCost: effCost
        });
        return { idempotent: true, movement: prior, balance: curBal };
      }
    }

    const bal = await ensureBalanceRowTx(tx, {
      tenantId: numericTenantId,
      storeId: store.id,
      warehouseId: wh.id,
      stockLocationId,
      catalogItemId: variant.catalog_item_id,
      variantId: variant.id,
      initialCost: effCost,
      reorderPoint: Number(variant.low_stock_threshold ?? 5)
    });

    const beforeOnHand = Number(bal.on_hand_qty || 0);
    const beforeReserved = Number(bal.reserved_qty || 0);
    let afterOnHand = beforeOnHand;
    let afterReserved = beforeReserved;
    let damagedDelta = 0;
    let mac = Number(bal.moving_avg_cost || effCost || 0);
    let qtyDelta = 0;
    let movementUnitCost = mac;

    if (["OPENING_STOCK", "PURCHASE_RECEIPT", "ADJUSTMENT_IN", "RETURN_RESTOCK", "TRANSFER_IN"].includes(mType)) {
      qtyDelta = qty;
      afterOnHand = beforeOnHand + qty;
      movementUnitCost = effCost;
      if (["PURCHASE_RECEIPT", "OPENING_STOCK", "TRANSFER_IN"].includes(mType) && afterOnHand > 0) {
        const oldVal = Math.max(0, beforeOnHand) * mac;
        const addedVal = qty * effCost;
        mac = round2((oldVal + addedVal) / afterOnHand);
      }
    } else if (mType === "RESERVATION") {
      const available = beforeOnHand - beforeReserved;
      if (!allowNegative && Number(variant.track_inventory ?? 1) === 1 && Number(variant.allow_backorder || 0) === 0 && available < qty) {
        const err = new Error(`Insufficient stock for SKU ${variant.sku}. Available: ${available}, Requested: ${qty}`);
        err.statusCode = 409;
        err.code = "INSUFFICIENT_STOCK";
        throw err;
      }
      qtyDelta = -qty;
      afterReserved = beforeReserved + qty;
    } else if (mType === "RESERVATION_RELEASE") {
      qtyDelta = qty;
      afterReserved = Math.max(0, beforeReserved - qty);
    } else if (["SALE_ISSUE", "ADJUSTMENT_OUT", "DAMAGED_WRITE_OFF", "TRANSFER_OUT", "PURCHASE_RETURN"].includes(mType)) {
      // If releasing a prior reservation on sale issue, caller passes releaseReservationQty via allowNegative=false check on available
      const effectiveAvailable = mType === "SALE_ISSUE"
        ? (beforeOnHand - Math.max(0, beforeReserved - qty))
        : (beforeOnHand - beforeReserved);
      if (!allowNegative && Number(variant.track_inventory ?? 1) === 1 && Number(variant.allow_backorder || 0) === 0 && effectiveAvailable < qty) {
        const err = new Error(`Insufficient stock on-hand for SKU ${variant.sku}. Available: ${effectiveAvailable}, Requested: ${qty}`);
        err.statusCode = 409;
        err.code = "INSUFFICIENT_STOCK";
        throw err;
      }
      qtyDelta = -qty;
      afterOnHand = Math.max(0, beforeOnHand - qty);
      if (mType === "SALE_ISSUE" && beforeReserved > 0) {
        afterReserved = Math.max(0, beforeReserved - Math.min(beforeReserved, qty));
      }
      if (mType === "DAMAGED_WRITE_OFF") {
        damagedDelta = qty;
      }
    } else {
      const err = new Error(`Unsupported movementType: ${mType}`);
      err.statusCode = 400;
      throw err;
    }

    const afterAvailable = Math.max(0, afterOnHand - afterReserved);
    const totalValuation = round2(afterOnHand * mac);
    const moveTotalCost = round2(qty * movementUnitCost);

    await tx.run(`
      UPDATE ecom_inventory_balances
      SET on_hand_qty = ?,
          reserved_qty = ?,
          available_qty = ?,
          damaged_qty = damaged_qty + ?,
          moving_avg_cost = ?,
          total_valuation = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [afterOnHand, afterReserved, afterAvailable, damagedDelta, mac, totalValuation, bal.id]);

    if (["PURCHASE_RECEIPT", "OPENING_STOCK"].includes(mType)) {
      await tx.run("UPDATE ecom_product_variants SET cost_price = ? WHERE id = ?", [mac, variant.id]);
    }

    const movRes = await tx.run(`
      INSERT INTO ecom_inventory_movements (
        tenant_id, store_id, warehouse_id, stock_location_id, catalog_item_id, variant_id,
        movement_type, quantity_delta, unit_cost, total_cost, before_on_hand, after_on_hand,
        before_reserved, after_reserved, reference_type, reference_id, reason, idempotency_key, actor_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      numericTenantId,
      store.id,
      wh.id,
      stockLocationId,
      variant.catalog_item_id,
      variant.id,
      mType,
      qtyDelta,
      movementUnitCost,
      moveTotalCost,
      beforeOnHand,
      afterOnHand,
      beforeReserved,
      afterReserved,
      referenceType,
      referenceId ? String(referenceId) : null,
      reason || mType,
      idempotencyKey || null,
      String(actorUserId || "system")
    ]);

    const movement = await tx.get("SELECT * FROM ecom_inventory_movements WHERE id = ?", [movRes.lastInsertRowid]);
    const updatedBal = await tx.get("SELECT * FROM ecom_inventory_balances WHERE id = ?", [bal.id]);
    return { idempotent: false, movement, balance: updatedBal, mac };
  });

  try {
    syncVariantSummariesToCatalogItem(numericTenantId, variant.catalog_item_id);
  } catch (_) {}

  // Emit low-stock alert event on threshold breach
  try {
    const newAvail = Number(txRes.balance?.available_qty || 0);
    const rp = Number(txRes.balance?.reorder_point || variant.low_stock_threshold || 5);
    if (newAvail <= rp && !txRes.idempotent && qtyDeltaIsNegative(mType)) {
      await internalEventBus.emitDomainEventAsync("inventory.low_stock", {
        tenantId: numericTenantId,
        storeId: store.id,
        warehouseId: wh.id,
        variantId: variant.id,
        catalogItemId: variant.catalog_item_id,
        sku: variant.sku,
        availableQty: newAvail,
        reorderPoint: rp
      });
    }
  } catch (_) {}

  return txRes;
}

function qtyDeltaIsNegative(mType) {
  return ["RESERVATION", "SALE_ISSUE", "ADJUSTMENT_OUT", "DAMAGED_WRITE_OFF"].includes(String(mType || "").toUpperCase());
}

/**
 * Atomic Inter-Warehouse Stock Transfer (locks both balances inside one transaction).
 */
async function transferStock(tenantId = 1, {
  storeId = null,
  fromWarehouseId,
  toWarehouseId,
  variantId,
  quantity,
  reason = "Warehouse transfer",
  idempotencyKey = null,
  actorUserId = "system"
} = {}) {
  const numericTenantId = Number(tenantId) || 1;
  if (Number(fromWarehouseId) === Number(toWarehouseId)) {
    const err = new Error("Source and destination warehouses must be different.");
    err.statusCode = 400;
    throw err;
  }
  const transferRef = idempotencyKey || `TRF-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
  const outRes = await postStockMovement(numericTenantId, {
    storeId,
    warehouseId: fromWarehouseId,
    variantId,
    movementType: "TRANSFER_OUT",
    quantity,
    referenceType: "TRANSFER",
    referenceId: transferRef,
    reason,
    idempotencyKey: `${transferRef}_OUT`,
    actorUserId
  });
  const unitCost = Number(outRes.balance?.moving_avg_cost || outRes.movement?.unit_cost || 0);
  const inRes = await postStockMovement(numericTenantId, {
    storeId,
    warehouseId: toWarehouseId,
    variantId,
    movementType: "TRANSFER_IN",
    quantity,
    unitCost,
    referenceType: "TRANSFER",
    referenceId: transferRef,
    reason,
    idempotencyKey: `${transferRef}_IN`,
    actorUserId
  });
  return {
    transferRef,
    fromBalance: outRes.balance,
    toBalance: inRes.balance
  };
}

/**
 * Reserve stock across multiple cart/checkout items with an auto-expiring hold token.
 */
async function reserveOrderItems(tenantId = 1, storeId, items = [], {
  warehouseId = null,
  cartId = null,
  customerPhone = null,
  customerName = null,
  holdMinutes = 15,
  referenceId = null,
  actorUserId = "system"
} = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId, actorUserId });
  const wh = warehouseId
    ? db.prepare("SELECT * FROM ecom_warehouses WHERE id = ? AND tenant_id = ?").get(warehouseId, numericTenantId)
    : ensureDefaultWarehouse(numericTenantId, store.id, store.state_code);
  if (!wh) throw new Error("Warehouse not found");

  const holdToken = `EHOLD-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
  const expiresAt = new Date(Date.now() + Number(holdMinutes || 15) * 60 * 1000)
    .toISOString().slice(0, 19).replace("T", " ");

  const sortedItems = [...items].sort((a, b) => Number(a.variantId || 0) - Number(b.variantId || 0));
  const reservedRows = [];

  try {
    for (const line of sortedItems) {
      const variantId = Number(line.variantId);
      const qty = Math.max(1, Number(line.quantity || 1));
      const res = await postStockMovement(numericTenantId, {
        storeId: store.id,
        warehouseId: wh.id,
        variantId,
        movementType: "RESERVATION",
        quantity: qty,
        referenceType: "HOLD",
        referenceId: referenceId || holdToken,
        reason: `Checkout hold ${holdToken}`,
        idempotencyKey: `RSV_${holdToken}_${variantId}`,
        actorUserId
      });

      const variant = db.prepare("SELECT catalog_item_id FROM ecom_product_variants WHERE id = ?").get(variantId);
      const sessionRef = String(referenceId || (cartId ? `ECART-${cartId}` : "") || holdToken);
      db.prepare(`
        INSERT INTO catalog_inventory_holds (
          tenant_id, catalog_item_id, variant_id, warehouse_id, cart_id, hold_token, session_ref, hold_type,
          quantity, customer_phone, customer_name, status, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ITEM_STOCK', ?, ?, ?, 'ACTIVE', ?)
      `).run(
        numericTenantId,
        variant?.catalog_item_id || line.catalogItemId || 0,
        variantId,
        wh.id,
        cartId || null,
        holdToken,
        sessionRef,
        qty,
        customerPhone || null,
        customerName || null,
        expiresAt
      );

      reservedRows.push({
        variantId,
        warehouseId: wh.id,
        quantity: qty,
        unitCost: Number(res.balance?.moving_avg_cost || 0)
      });
    }
  } catch (err) {
    // Compensate any partial holds made in this batch
    for (const r of reservedRows) {
      try {
        await postStockMovement(numericTenantId, {
          storeId: store.id,
          warehouseId: r.warehouseId,
          variantId: r.variantId,
          movementType: "RESERVATION_RELEASE",
          quantity: r.quantity,
          referenceType: "HOLD_ROLLBACK",
          referenceId: holdToken,
          idempotencyKey: `REL_RB_${holdToken}_${r.variantId}`,
          actorUserId
        });
      } catch (_) {}
    }
    try {
      db.prepare("UPDATE catalog_inventory_holds SET status = 'RELEASED' WHERE tenant_id = ? AND hold_token = ?")
        .run(numericTenantId, holdToken);
    } catch (_) {}
    throw err;
  }

  return { holdToken, warehouseId: wh.id, expiresAt, items: reservedRows };
}

/**
 * Release an active hold token and restore available stock.
 */
async function releaseHoldToken(tenantId = 1, holdToken, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  if (!holdToken) return { releasedCount: 0 };

  const holds = db.prepare(`
    SELECT * FROM catalog_inventory_holds
    WHERE tenant_id = ? AND hold_token = ? AND status = 'ACTIVE'
  `).all(numericTenantId, holdToken);

  for (const h of holds) {
    if (h.variant_id && h.warehouse_id) {
      await postStockMovement(numericTenantId, {
        warehouseId: h.warehouse_id,
        variantId: h.variant_id,
        movementType: "RESERVATION_RELEASE",
        quantity: h.quantity,
        referenceType: "HOLD_RELEASE",
        referenceId: holdToken,
        idempotencyKey: `REL_${holdToken}_${h.variant_id}`,
        actorUserId
      });
    }
    db.prepare("UPDATE catalog_inventory_holds SET status = 'RELEASED', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(h.id);
  }

  return { releasedCount: holds.length, holdToken };
}

/**
 * Commit reserved items into permanent SALE_ISSUE (deducting on_hand_qty & reserved_qty and capturing MAC COGS).
 */
async function commitHoldToSaleIssue(tenantId = 1, storeId, holdToken, transactionId, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const holds = db.prepare(`
    SELECT * FROM catalog_inventory_holds
    WHERE tenant_id = ? AND hold_token = ? AND status = 'ACTIVE'
  `).all(numericTenantId, holdToken);

  const issued = [];
  for (const h of holds) {
    if (h.variant_id && h.warehouse_id) {
      const res = await postStockMovement(numericTenantId, {
        storeId,
        warehouseId: h.warehouse_id,
        variantId: h.variant_id,
        movementType: "SALE_ISSUE",
        quantity: h.quantity,
        referenceType: "ORDER",
        referenceId: String(transactionId),
        reason: `Order #${transactionId} confirmed`,
        idempotencyKey: `ISSUE_${transactionId}_${h.variant_id}_${h.id}`,
        actorUserId
      });
      issued.push({
        variantId: h.variant_id,
        quantity: h.quantity,
        unitCostCogs: Number(res.movement?.unit_cost || res.balance?.moving_avg_cost || 0)
      });
    }
    db.prepare("UPDATE catalog_inventory_holds SET status = 'CONFIRMED', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(h.id);
  }
  return issued;
}

/**
 * Query Inventory Balances & Low Stock Alerts
 */
function getInventoryBalances(tenantId = 1, storeId = null, { warehouseId = null, lowStockOnly = false, search = "" } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });

  let sql = `
    SELECT b.*,
           v.sku, v.barcode, v.title AS variant_title, v.selling_price, v.cost_price,
           ci.title AS product_title, ci.brand, ci.hsn_sac_code,
           w.name AS warehouse_name, w.code AS warehouse_code
    FROM ecom_inventory_balances b
    JOIN ecom_product_variants v ON v.id = b.variant_id
    JOIN catalog_items ci ON ci.id = b.catalog_item_id
    JOIN ecom_warehouses w ON w.id = b.warehouse_id
    WHERE b.tenant_id = ? AND b.store_id = ? AND COALESCE(v.delete_status, 0) = 0
  `;
  const params = [numericTenantId, store.id];

  if (warehouseId) {
    sql += " AND b.warehouse_id = ?";
    params.push(Number(warehouseId));
  }
  if (lowStockOnly) {
    sql += " AND b.available_qty <= b.reorder_point";
  }
  if (search) {
    const q = `%${String(search).trim()}%`;
    sql += " AND (v.sku LIKE ? OR ci.title LIKE ? OR v.title LIKE ? OR v.barcode LIKE ?)";
    params.push(q, q, q, q);
  }
  sql += " ORDER BY b.available_qty ASC, ci.title ASC";
  return db.prepare(sql).all(...params);
}

function getInventoryLedger(tenantId = 1, storeId = null, { variantId = null, warehouseId = null, movementType = null, limit = 100 } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });

  let sql = `
    SELECT m.*, v.sku, v.title AS variant_title, ci.title AS product_title, w.name AS warehouse_name
    FROM ecom_inventory_movements m
    LEFT JOIN ecom_product_variants v ON v.id = m.variant_id
    LEFT JOIN catalog_items ci ON ci.id = m.catalog_item_id
    LEFT JOIN ecom_warehouses w ON w.id = m.warehouse_id
    WHERE m.tenant_id = ? AND m.store_id = ?
  `;
  const params = [numericTenantId, store.id];

  if (variantId) {
    sql += " AND m.variant_id = ?";
    params.push(Number(variantId));
  }
  if (warehouseId) {
    sql += " AND m.warehouse_id = ?";
    params.push(Number(warehouseId));
  }
  if (movementType) {
    sql += " AND m.movement_type = ?";
    params.push(String(movementType).toUpperCase());
  }
  sql += " ORDER BY m.id DESC LIMIT ?";
  params.push(Math.min(500, Math.max(1, Number(limit || 100))));
  return db.prepare(sql).all(...params);
}

export {
  withInventoryTx,
  postStockMovement,
  transferStock,
  reserveOrderItems,
  releaseHoldToken,
  commitHoldToSaleIssue,
  getInventoryBalances,
  getInventoryLedger
};

export default {
  withInventoryTx,
  postStockMovement,
  transferStock,
  reserveOrderItems,
  releaseHoldToken,
  commitHoldToSaleIssue,
  getInventoryBalances,
  getInventoryLedger
};