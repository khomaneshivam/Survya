import { db } from "../../../shared/index.js";
import { assertModuleEntitled } from "../../../shared/index.js";
import { getOrCreateStore, slugify, parseJsonSafe, ensureDefaultWarehouse } from "./ecomStoreService.js";

/**
 * Syncs authoritative `ecom_product_variants` back into `catalog_items.variants_json`
 * and `catalog_item_variants` so legacy WhatsApp flows & universal catalog lookups
 * remain 100% consistent without manual duplication.
 */
function syncVariantSummariesToCatalogItem(tenantId, catalogItemId) {
  const variants = db.prepare(`
    SELECT * FROM ecom_product_variants
    WHERE tenant_id = ? AND catalog_item_id = ? AND COALESCE(delete_status, 0) = 0
    ORDER BY is_default DESC, id ASC
  `).all(Number(tenantId) || 1, catalogItemId);

  const balances = db.prepare(`
    SELECT variant_id,
           SUM(on_hand_qty) AS total_on_hand,
           SUM(reserved_qty) AS total_reserved,
           SUM(available_qty) AS total_available
    FROM ecom_inventory_balances
    WHERE tenant_id = ? AND catalog_item_id = ?
    GROUP BY variant_id
  `).all(Number(tenantId) || 1, catalogItemId);

  const balMap = new Map(balances.map((b) => [Number(b.variant_id), b]));

  let aggregateOnHand = 0;
  let aggregateReserved = 0;

  const variantsJsonPayload = variants.map((v) => {
    const b = balMap.get(Number(v.id));
    const onHand = b ? Number(b.total_on_hand || 0) : 0;
    const reserved = b ? Number(b.total_reserved || 0) : 0;
    const available = Math.max(0, onHand - reserved);
    aggregateOnHand += onHand;
    aggregateReserved += reserved;
    return {
      variantId: v.id,
      sku: v.sku,
      name: v.title,
      price: Number(v.selling_price || 0),
      compareAtPrice: v.compare_at_price !== null && v.compare_at_price !== undefined ? Number(v.compare_at_price) : null,
      stock: available,
      onHand,
      reserved,
      options: parseJsonSafe(v.option_values_json, {}),
      imageUrl: v.image_url || null
    };
  });

  const activeAvailable = Math.max(0, aggregateOnHand - aggregateReserved);
  const hasVariants = variants.length > 1 || variants.some((v) => Object.keys(parseJsonSafe(v.option_values_json, {})).length > 0);

  db.prepare(`
    UPDATE catalog_items
    SET variants_json = ?,
        has_variants = ?,
        stock_qty = ?,
        stock_quantity = ?,
        reserved_qty = ?,
        is_sold_out = CASE WHEN COALESCE(track_inventory, 1) = 1 AND ? <= 0 THEN 1 ELSE 0 END,
        is_sold_out_today = CASE WHEN COALESCE(track_inventory, 1) = 1 AND ? <= 0 THEN 1 ELSE 0 END,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND tenant_id = ?
  `).run(
    JSON.stringify(variantsJsonPayload),
    hasVariants ? 1 : 0,
    aggregateOnHand,
    aggregateOnHand,
    aggregateReserved,
    activeAvailable,
    activeAvailable,
    catalogItemId,
    Number(tenantId) || 1
  );

  return variantsJsonPayload;
}

/**
 * List Store Products with variants, category, tax slab, media, and stock summary.
 */
function listProducts(tenantId = 1, storeId = null, filters = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });

  let sql = `
    SELECT ci.*,
           cc.name AS category_name,
           mts.tax_rate AS master_tax_rate,
           mts.cgst_rate,
           mts.sgst_rate,
           mts.igst_rate
    FROM catalog_items ci
    LEFT JOIN catalog_categories cc ON cc.id = ci.category_id
    LEFT JOIN master_tax_slabs mts ON mts.id = ci.master_tax_slab_id
    WHERE ci.tenant_id = ?
      AND ci.entity_id = ?
      AND COALESCE(ci.delete_status, 0) = 0
  `;
  const params = [numericTenantId, store.entity_id];

  if (filters.categoryId) {
    sql += " AND ci.category_id = ?";
    params.push(Number(filters.categoryId));
  }
  if (filters.search) {
    const q = `%${String(filters.search).trim()}%`;
    sql += " AND (ci.title LIKE ? OR ci.sku LIKE ? OR ci.brand LIKE ? OR ci.short_description LIKE ?)";
    params.push(q, q, q, q);
  }
  if (filters.activeOnly) {
    sql += " AND COALESCE(ci.active_status, 1) = 1 AND COALESCE(ci.is_active, 1) = 1";
  }

  sql += " ORDER BY ci.sort_order ASC, ci.id DESC";
  const items = db.prepare(sql).all(...params);
  if (items.length === 0) return [];

  const itemIds = items.map((i) => i.id);
  const placeholders = itemIds.map(() => "?").join(",");

  const variants = db.prepare(`
    SELECT * FROM ecom_product_variants
    WHERE tenant_id = ? AND catalog_item_id IN (${placeholders}) AND COALESCE(delete_status, 0) = 0
    ORDER BY is_default DESC, id ASC
  `).all(numericTenantId, ...itemIds);

  const balances = db.prepare(`
    SELECT variant_id, warehouse_id, on_hand_qty, reserved_qty, available_qty, incoming_qty, damaged_qty, reorder_point, moving_avg_cost
    FROM ecom_inventory_balances
    WHERE tenant_id = ? AND catalog_item_id IN (${placeholders})
  `).all(numericTenantId, ...itemIds);

  const media = db.prepare(`
    SELECT * FROM catalog_item_media
    WHERE tenant_id = ? AND catalog_item_id IN (${placeholders}) AND COALESCE(delete_status, 0) = 0
    ORDER BY is_primary DESC, display_order ASC, id ASC
  `).all(numericTenantId, ...itemIds);

  return items.map((item) => {
    const itemVariants = variants
      .filter((v) => Number(v.catalog_item_id) === Number(item.id))
      .map((v) => {
        const varBals = balances.filter((b) => Number(b.variant_id) === Number(v.id));
        const onHand = varBals.reduce((s, b) => s + Number(b.on_hand_qty || 0), 0);
        const reserved = varBals.reduce((s, b) => s + Number(b.reserved_qty || 0), 0);
        const available = varBals.reduce((s, b) => s + Number(b.available_qty || 0), 0);
        return {
          ...v,
          options: parseJsonSafe(v.option_values_json, {}),
          wholesaleTiers: parseJsonSafe(v.wholesale_tiers_json, []),
          dimensions: parseJsonSafe(v.dimensions_json, {}),
          stockSummary: { onHand, reserved, available },
          warehouseBalances: varBals
        };
      });

    const itemMedia = media.filter((m) => Number(m.catalog_item_id) === Number(item.id));
    return {
      ...item,
      pricingTiers: parseJsonSafe(item.pricing_tiers_json, []),
      attributes: parseJsonSafe(item.attributes_json, {}),
      dimensions: parseJsonSafe(item.dimensions_json, {}),
      variants: itemVariants,
      media: itemMedia,
      effectiveTaxRate: item.master_tax_rate ?? item.gst_percent ?? item.tax_rate ?? 0
    };
  });
}

function getProductById(tenantId = 1, productId, storeId = null) {
  const numericTenantId = Number(tenantId) || 1;
  const products = listProducts(numericTenantId, storeId, {});
  const found = products.find((p) => Number(p.id) === Number(productId));
  if (!found) {
    const err = new Error("Product not found.");
    err.statusCode = 404;
    throw err;
  }
  return found;
}

/**
 * Create Store Product + initial default/matrix variants + zeroed warehouse balances (or opening stock).
 */
function createProduct(tenantId = 1, storeId, data = {}, { actorUserId = "system", isPlatformAdmin = false } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId, actorUserId });

  const ent = assertModuleEntitled(numericTenantId, "ecom_catalog_variants", { isPlatformAdmin });
  const maxProducts = ent.modules?.ecom_catalog_variants?.quotaLimit;
  if (maxProducts !== null && maxProducts !== undefined) {
    const count = db.prepare(`
      SELECT COUNT(*) AS cnt FROM catalog_items
      WHERE tenant_id = ? AND entity_id = ? AND COALESCE(delete_status, 0) = 0
    `).get(numericTenantId, store.entity_id)?.cnt || 0;
    if (Number(count) >= Number(maxProducts)) {
      const err = new Error(`Product catalog limit (${maxProducts}) reached for ${ent.planCode} plan.`);
      err.statusCode = 403;
      err.code = "PRODUCT_QUOTA_REACHED";
      throw err;
    }
  }

  const title = String(data.title || "").trim();
  if (!title) {
    const err = new Error("Product title is required.");
    err.statusCode = 400;
    throw err;
  }

  const basePrice = Number(data.base_price ?? data.selling_price ?? 0);
  if (isNaN(basePrice) || basePrice < 0) {
    const err = new Error("Valid non-negative base_price is required.");
    err.statusCode = 400;
    throw err;
  }

  // Optional category auto-create by name
  let categoryId = data.category_id ? Number(data.category_id) : null;
  if (!categoryId && data.category_name) {
    const catName = String(data.category_name).trim();
    const existingCat = db.prepare(`
      SELECT id FROM catalog_categories
      WHERE entity_id = ? AND LOWER(name) = LOWER(?) LIMIT 1
    `).get(store.entity_id, catName);
    if (existingCat) {
      categoryId = existingCat.id;
    } else {
      const cRes = db.prepare(`
        INSERT INTO catalog_categories (tenant_id, entity_id, name, slug, is_active)
        VALUES (?, ?, ?, ?, 1)
      `).run(numericTenantId, store.entity_id, catName, slugify(catName) || `cat-${Date.now()}`);
      categoryId = cRes.lastInsertRowid;
    }
  }

  const baseSku = String(data.sku || `${slugify(title).toUpperCase().replace(/-/g, "").slice(0, 8)}-${Date.now().toString().slice(-4)}`).trim();
  const productSlug = `${slugify(title) || "item"}-${Date.now().toString().slice(-5)}`;
  const taxRate = Number(data.gst_percent ?? data.tax_rate ?? 0);

  const ins = db.prepare(`
    INSERT INTO catalog_items (
      tenant_id, entity_id, category_id, item_type, title, slug, sku, brand,
      short_description, description, image_url, base_price, mrp_price, cost_price,
      tax_rate, gst_percent, is_tax_inclusive, master_tax_slab_id, hsn_sac_code,
      inventory_mode, pricing_mode, unit_label, min_order_qty, pricing_tiers_json,
      track_inventory, stock_qty, stock_quantity, reorder_point, reorder_qty,
      weight_grams, dimensions_json, shipping_class, is_returnable, return_window_days,
      is_sold_out, is_sold_out_today, active_status, is_active, delete_status, created_by, updated_by
    ) VALUES (?, ?, ?, 'PRODUCT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'UNIT_STOCK', 'PER_UNIT_MOQ', ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, 1, 0, ?, ?)
  `).run(
    numericTenantId,
    store.entity_id,
    categoryId,
    title,
    productSlug,
    baseSku,
    data.brand || null,
    data.short_description || null,
    data.description || null,
    data.image_url || null,
    basePrice,
    data.mrp_price !== undefined ? Number(data.mrp_price) : (data.compare_at_price ?? null),
    Number(data.cost_price || 0),
    taxRate,
    taxRate,
    data.is_tax_inclusive ? 1 : (store.tax_inclusive_default ? 1 : 0),
    data.master_tax_slab_id || null,
    data.hsn_sac_code || null,
    data.unit_label || "unit",
    Math.max(1, Number(data.min_order_qty || 1)),
    data.pricing_tiers ? JSON.stringify(data.pricing_tiers) : null,
    data.track_inventory === false ? 0 : 1,
    Number(data.reorder_point ?? store.low_stock_threshold_default ?? 5),
    Number(data.reorder_qty || 20),
    Number(data.weight_grams || 0),
    JSON.stringify(data.dimensions || {}),
    String(data.shipping_class || "STANDARD").toUpperCase(),
    data.is_returnable === false ? 0 : 1,
    data.return_window_days !== undefined ? Number(data.return_window_days) : store.return_window_days,
    String(actorUserId),
    String(actorUserId)
  );

  const itemId = Number(ins.lastInsertRowid);
  const defaultWh = ensureDefaultWarehouse(numericTenantId, store.id, store.state_code);

  // Add gallery image to catalog_item_media if image_url provided
  if (data.image_url) {
    db.prepare(`
      INSERT INTO catalog_item_media (tenant_id, catalog_item_id, media_type, media_url, image_url, is_primary, display_order, sort_order)
      VALUES (?, ?, 'IMAGE', ?, ?, 1, 0, 0)
    `).run(numericTenantId, itemId, data.image_url, data.image_url);
  }
  if (Array.isArray(data.gallery)) {
    data.gallery.forEach((url, idx) => {
      const cleanUrl = typeof url === "string" ? url : url?.image_url || url?.media_url;
      if (!cleanUrl || cleanUrl === data.image_url) return;
      db.prepare(`
        INSERT INTO catalog_item_media (tenant_id, catalog_item_id, media_type, media_url, image_url, is_primary, display_order, sort_order)
        VALUES (?, ?, 'IMAGE', ?, ?, 0, ?, ?)
      `).run(numericTenantId, itemId, cleanUrl, cleanUrl, idx + 1, idx + 1);
    });
  }

  const rawVariants = Array.isArray(data.variants) && data.variants.length > 0
    ? data.variants
    : [{
        sku: baseSku,
        barcode: data.barcode || null,
        title: data.variant_title || "Default",
        options: data.options || {},
        selling_price: basePrice,
        compare_at_price: data.compare_at_price ?? data.mrp_price ?? null,
        cost_price: Number(data.cost_price || 0),
        opening_stock: Number(data.opening_stock ?? data.stock_qty ?? 0),
        warehouse_id: data.warehouse_id || defaultWh.id,
        is_default: true
      }];

  for (let i = 0; i < rawVariants.length; i++) {
    const v = rawVariants[i];
    createVariant(numericTenantId, store.id, itemId, {
      ...v,
      is_default: v.is_default ?? (i === 0),
      skipSync: true
    }, actorUserId);
  }

  syncVariantSummariesToCatalogItem(numericTenantId, itemId);
  return getProductById(numericTenantId, itemId, store.id);
}

function updateProduct(tenantId = 1, storeId, productId, data = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const existing = getProductById(numericTenantId, productId, storeId);

  const taxRate = data.gst_percent ?? data.tax_rate ?? existing.gst_percent ?? existing.tax_rate ?? 0;

  db.prepare(`
    UPDATE catalog_items
    SET category_id = ?,
        title = ?,
        brand = ?,
        short_description = ?,
        description = ?,
        image_url = ?,
        base_price = ?,
        mrp_price = ?,
        cost_price = ?,
        tax_rate = ?,
        gst_percent = ?,
        is_tax_inclusive = ?,
        master_tax_slab_id = ?,
        hsn_sac_code = ?,
        min_order_qty = ?,
        pricing_tiers_json = ?,
        track_inventory = ?,
        reorder_point = ?,
        reorder_qty = ?,
        weight_grams = ?,
        shipping_class = ?,
        is_returnable = ?,
        return_window_days = ?,
        active_status = ?,
        is_active = ?,
        updated_by = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND tenant_id = ?
  `).run(
    data.category_id !== undefined ? data.category_id : existing.category_id,
    data.title ?? existing.title,
    data.brand !== undefined ? data.brand : existing.brand,
    data.short_description !== undefined ? data.short_description : existing.short_description,
    data.description !== undefined ? data.description : existing.description,
    data.image_url !== undefined ? data.image_url : existing.image_url,
    data.base_price !== undefined ? Number(data.base_price) : existing.base_price,
    data.mrp_price !== undefined ? data.mrp_price : existing.mrp_price,
    data.cost_price !== undefined ? Number(data.cost_price) : existing.cost_price,
    Number(taxRate),
    Number(taxRate),
    data.is_tax_inclusive !== undefined ? (data.is_tax_inclusive ? 1 : 0) : existing.is_tax_inclusive,
    data.master_tax_slab_id !== undefined ? data.master_tax_slab_id : existing.master_tax_slab_id,
    data.hsn_sac_code !== undefined ? data.hsn_sac_code : existing.hsn_sac_code,
    data.min_order_qty !== undefined ? Math.max(1, Number(data.min_order_qty)) : (existing.min_order_qty || 1),
    data.pricing_tiers !== undefined ? JSON.stringify(data.pricing_tiers) : existing.pricing_tiers_json,
    data.track_inventory !== undefined ? (data.track_inventory ? 1 : 0) : existing.track_inventory,
    data.reorder_point !== undefined ? Number(data.reorder_point) : (existing.reorder_point ?? 5),
    data.reorder_qty !== undefined ? Number(data.reorder_qty) : (existing.reorder_qty ?? 20),
    data.weight_grams !== undefined ? Number(data.weight_grams) : (existing.weight_grams ?? 0),
    data.shipping_class ?? existing.shipping_class ?? "STANDARD",
    data.is_returnable !== undefined ? (data.is_returnable ? 1 : 0) : (existing.is_returnable ?? 1),
    data.return_window_days !== undefined ? data.return_window_days : existing.return_window_days,
    data.active_status !== undefined ? (data.active_status ? 1 : 0) : (existing.active_status ?? 1),
    data.active_status !== undefined ? (data.active_status ? 1 : 0) : (existing.is_active ?? 1),
    String(actorUserId),
    existing.id,
    numericTenantId
  );

  // Sync product gallery/media URLs when provided
  if (Array.isArray(data.gallery)) {
    const cleanUrls = data.gallery
      .map((entry) => (typeof entry === "string" ? entry : entry?.image_url || entry?.media_url || entry?.url || "").trim())
      .filter(Boolean);
    db.prepare(`
      UPDATE catalog_item_media
      SET delete_status = 1, active_status = 0, updated_at = CURRENT_TIMESTAMP
      WHERE tenant_id = ? AND catalog_item_id = ? AND COALESCE(delete_status, 0) = 0
    `).run(numericTenantId, existing.id);

    const primaryUrl = data.image_url !== undefined ? data.image_url : (cleanUrls[0] || null);
    const orderedUrls = primaryUrl
      ? [primaryUrl, ...cleanUrls.filter((u) => u !== primaryUrl)]
      : cleanUrls;

    for (let idx = 0; idx < orderedUrls.length; idx++) {
      db.prepare(`
        INSERT INTO catalog_item_media (tenant_id, catalog_item_id, media_type, media_url, image_url, is_primary, display_order, sort_order)
        VALUES (?, ?, 'IMAGE', ?, ?, ?, ?, ?)
      `).run(numericTenantId, existing.id, orderedUrls[idx], orderedUrls[idx], idx === 0 ? 1 : 0, idx, idx);
    }
    db.prepare("UPDATE catalog_items SET image_url = ?, gallery_json = ? WHERE id = ? AND tenant_id = ?")
      .run(primaryUrl || null, JSON.stringify(orderedUrls), existing.id, numericTenantId);
  } else if (data.image_url !== undefined) {
    const cleanImg = String(data.image_url || "").trim() || null;
    if (cleanImg) {
      const existsMedia = db.prepare(`
        SELECT id FROM catalog_item_media
        WHERE tenant_id = ? AND catalog_item_id = ? AND (media_url = ? OR image_url = ?) AND COALESCE(delete_status, 0) = 0
        LIMIT 1
      `).get(numericTenantId, existing.id, cleanImg, cleanImg);
      if (!existsMedia) {
        db.prepare(`
          UPDATE catalog_item_media SET is_primary = 0
          WHERE tenant_id = ? AND catalog_item_id = ? AND COALESCE(delete_status, 0) = 0
        `).run(numericTenantId, existing.id);
        db.prepare(`
          INSERT INTO catalog_item_media (tenant_id, catalog_item_id, media_type, media_url, image_url, is_primary, display_order, sort_order)
          VALUES (?, ?, 'IMAGE', ?, ?, 1, 0, 0)
        `).run(numericTenantId, existing.id, cleanImg, cleanImg);
      } else {
        db.prepare(`
          UPDATE catalog_item_media SET is_primary = CASE WHEN id = ? THEN 1 ELSE 0 END
          WHERE tenant_id = ? AND catalog_item_id = ? AND COALESCE(delete_status, 0) = 0
        `).run(existsMedia.id, numericTenantId, existing.id);
      }
    }
  }

  return getProductById(numericTenantId, existing.id, storeId);
}

function softDeleteProduct(tenantId = 1, productId, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  db.prepare(`
    UPDATE catalog_items
    SET delete_status = 1, active_status = 0, is_active = 0, updated_by = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND tenant_id = ?
  `).run(String(actorUserId), productId, numericTenantId);
  db.prepare(`
    UPDATE ecom_product_variants
    SET delete_status = 1, status = 'ARCHIVED', updated_by = ?
    WHERE catalog_item_id = ? AND tenant_id = ?
  `).run(String(actorUserId), productId, numericTenantId);
  return { deleted: true, productId: Number(productId) };
}

function createVariant(tenantId = 1, storeId, productId, data = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId, actorUserId });
  const item = db.prepare(`
    SELECT * FROM catalog_items WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
  `).get(productId, numericTenantId);
  if (!item) {
    const err = new Error("Parent product not found.");
    err.statusCode = 404;
    throw err;
  }

  const sku = String(data.sku || `${item.sku || "SKU"}-${Date.now().toString().slice(-4)}`).trim().toUpperCase();
  const title = String(data.title || Object.values(data.options || {}).join(" / ") || "Standard").trim();
  const sellingPrice = Number(data.selling_price ?? data.price ?? item.base_price ?? 0);
  const costPrice = Number(data.cost_price ?? item.cost_price ?? 0);

  const dupSku = db.prepare(`
    SELECT id FROM ecom_product_variants
    WHERE tenant_id = ? AND store_id = ? AND UPPER(sku) = UPPER(?) AND COALESCE(delete_status, 0) = 0
  `).get(numericTenantId, store.id, sku);
  if (dupSku) {
    const err = new Error(`Variant SKU '${sku}' already exists in this store.`);
    err.statusCode = 409;
    err.code = "DUPLICATE_SKU";
    throw err;
  }

  const ins = db.prepare(`
    INSERT INTO ecom_product_variants (
      tenant_id, store_id, catalog_item_id, sku, barcode, title, option_values_json,
      selling_price, compare_at_price, cost_price, wholesale_tiers_json, weight_grams,
      dimensions_json, track_inventory, allow_backorder, low_stock_threshold,
      image_media_id, image_url, is_default, status, delete_status, created_by, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 0, ?, ?)
  `).run(
    numericTenantId,
    store.id,
    item.id,
    sku,
    data.barcode || null,
    title,
    JSON.stringify(data.options || {}),
    sellingPrice,
    data.compare_at_price !== undefined ? data.compare_at_price : item.mrp_price,
    costPrice,
    data.wholesale_tiers ? JSON.stringify(data.wholesale_tiers) : null,
    Number(data.weight_grams ?? item.weight_grams ?? 0),
    JSON.stringify(data.dimensions || {}),
    data.track_inventory === false ? 0 : (item.track_inventory ?? 1),
    data.allow_backorder ? 1 : (store.allow_backorder_default ? 1 : 0),
    Number(data.low_stock_threshold ?? item.reorder_point ?? 5),
    data.image_media_id || null,
    data.image_url || item.image_url || null,
    data.is_default ? 1 : 0,
    String(actorUserId),
    String(actorUserId)
  );

  const variantId = Number(ins.lastInsertRowid);
  const wh = data.warehouse_id
    ? db.prepare("SELECT * FROM ecom_warehouses WHERE id = ? AND tenant_id = ?").get(data.warehouse_id, numericTenantId)
    : ensureDefaultWarehouse(numericTenantId, store.id, store.state_code);
  const whId = wh?.id || ensureDefaultWarehouse(numericTenantId, store.id, store.state_code).id;

  const openingStock = Math.max(0, Number(data.opening_stock ?? data.stock_qty ?? 0));
  const valuation = Math.round(openingStock * costPrice * 100) / 100;

  db.prepare(`
    INSERT INTO ecom_inventory_balances (
      tenant_id, store_id, warehouse_id, stock_location_id, catalog_item_id, variant_id,
      on_hand_qty, reserved_qty, available_qty, incoming_qty, damaged_qty, reorder_point,
      moving_avg_cost, total_valuation
    ) VALUES (?, ?, ?, 0, ?, ?, ?, 0, ?, 0, 0, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      on_hand_qty = VALUES(on_hand_qty),
      available_qty = VALUES(available_qty),
      moving_avg_cost = VALUES(moving_avg_cost),
      total_valuation = VALUES(total_valuation)
  `).run(
    numericTenantId,
    store.id,
    whId,
    item.id,
    variantId,
    openingStock,
    openingStock,
    Number(data.low_stock_threshold ?? item.reorder_point ?? 5),
    costPrice,
    valuation
  );

  if (openingStock > 0) {
    db.prepare(`
      INSERT INTO ecom_inventory_movements (
        tenant_id, store_id, warehouse_id, stock_location_id, catalog_item_id, variant_id,
        movement_type, quantity_delta, unit_cost, total_cost, before_on_hand, after_on_hand,
        before_reserved, after_reserved, reference_type, reference_id, reason, idempotency_key, actor_user_id
      ) VALUES (?, ?, ?, 0, ?, ?, 'OPENING_STOCK', ?, ?, ?, 0, ?, 0, 0, 'VARIANT', ?, 'Initial opening stock', ?, ?)
    `).run(
      numericTenantId,
      store.id,
      whId,
      item.id,
      variantId,
      openingStock,
      costPrice,
      valuation,
      openingStock,
      String(variantId),
      `OPEN_${variantId}_${whId}`,
      String(actorUserId)
    );
  }

  if (!data.skipSync) {
    syncVariantSummariesToCatalogItem(numericTenantId, item.id);
  }

  return db.prepare("SELECT * FROM ecom_product_variants WHERE id = ?").get(variantId);
}

function updateVariant(tenantId = 1, variantId, data = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const existing = db.prepare(`
    SELECT * FROM ecom_product_variants WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
  `).get(variantId, numericTenantId);
  if (!existing) {
    const err = new Error("Variant not found.");
    err.statusCode = 404;
    throw err;
  }

  let nextSku = existing.sku;
  if (data.sku && String(data.sku).trim() !== existing.sku) {
    const cleanSku = String(data.sku).trim().slice(0, 96);
    const conflict = db.prepare(`
      SELECT id FROM ecom_product_variants
      WHERE tenant_id = ? AND store_id = ? AND sku = ? AND id != ? AND COALESCE(delete_status, 0) = 0
      LIMIT 1
    `).get(numericTenantId, existing.store_id, cleanSku, variantId);
    if (conflict) {
      const err = new Error(`SKU "${cleanSku}" already exists in this store.`);
      err.statusCode = 409;
      throw err;
    }
    nextSku = cleanSku;
  }

  let normalizedOptions = existing.option_values_json;
  if (data.options !== undefined) {
    normalizedOptions = JSON.stringify(data.options && typeof data.options === "object" ? data.options : {});
  }

  db.prepare(`
    UPDATE ecom_product_variants
    SET sku = ?,
        title = ?,
        barcode = ?,
        option_values_json = ?,
        selling_price = ?,
        compare_at_price = ?,
        cost_price = ?,
        wholesale_tiers_json = ?,
        weight_grams = ?,
        track_inventory = ?,
        allow_backorder = ?,
        low_stock_threshold = ?,
        image_url = ?,
        status = ?,
        updated_by = ?
    WHERE id = ? AND tenant_id = ?
  `).run(
    nextSku,
    data.title ?? existing.title,
    data.barcode !== undefined ? data.barcode : existing.barcode,
    normalizedOptions,
    data.selling_price !== undefined ? Number(data.selling_price) : existing.selling_price,
    data.compare_at_price !== undefined ? data.compare_at_price : existing.compare_at_price,
    data.cost_price !== undefined ? Number(data.cost_price) : existing.cost_price,
    data.wholesale_tiers !== undefined ? JSON.stringify(data.wholesale_tiers) : existing.wholesale_tiers_json,
    data.weight_grams !== undefined ? Number(data.weight_grams) : existing.weight_grams,
    data.track_inventory !== undefined ? (data.track_inventory ? 1 : 0) : existing.track_inventory,
    data.allow_backorder !== undefined ? (data.allow_backorder ? 1 : 0) : existing.allow_backorder,
    data.low_stock_threshold !== undefined ? Number(data.low_stock_threshold) : existing.low_stock_threshold,
    data.image_url !== undefined ? (String(data.image_url || "").trim() || null) : existing.image_url,
    data.status ? String(data.status).toUpperCase() : existing.status,
    String(actorUserId),
    variantId,
    numericTenantId
  );

  syncVariantSummariesToCatalogItem(numericTenantId, existing.catalog_item_id);
  return db.prepare("SELECT * FROM ecom_product_variants WHERE id = ?").get(variantId);
}

/**
 * RFC-4180 aware CSV parser (handles quoted commas and escaped quotes).
 */
function parseCsvRows(csvText) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;
  const text = String(csvText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v !== "")) rows.push(row);
  return rows;
}

function importProductsCsv(tenantId = 1, storeId, csvText, actorUserId = "system") {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    const err = new Error("CSV must include a header row and at least one product row.");
    err.statusCode = 400;
    throw err;
  }

  const headers = rows[0].map((h) => h.toLowerCase().replace(/\s+/g, "_"));
  const col = (r, name) => {
    const idx = headers.indexOf(name);
    return idx >= 0 ? r[idx] : undefined;
  };

  const created = [];
  const errors = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    try {
      const title = col(r, "title") || col(r, "name");
      const sellingPrice = Number(col(r, "selling_price") ?? col(r, "price") ?? 0);
      if (!title || isNaN(sellingPrice) || sellingPrice < 0) {
        errors.push({ row: i + 1, error: "Missing valid title or price" });
        continue;
      }
      const p = createProduct(tenantId, storeId, {
        title,
        sku: col(r, "sku"),
        category_name: col(r, "category"),
        brand: col(r, "brand"),
        base_price: sellingPrice,
        mrp_price: col(r, "mrp") ? Number(col(r, "mrp")) : null,
        cost_price: Number(col(r, "cost_price") || 0),
        gst_percent: Number(col(r, "tax_rate") || col(r, "gst_percent") || 0),
        hsn_sac_code: col(r, "hsn") || col(r, "hsn_sac_code"),
        short_description: col(r, "short_description") || col(r, "description"),
        opening_stock: Number(col(r, "stock") || col(r, "opening_stock") || 0)
      }, { actorUserId });
      created.push(p);
    } catch (e) {
      errors.push({ row: i + 1, error: e.message });
    }
  }

  return { importedCount: created.length, errorCount: errors.length, errors, items: created };
}

function escapeCsvFormula(val) {
  const s = String(val ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function exportProductsCsv(tenantId = 1, storeId = null) {
  const products = listProducts(tenantId, storeId, {});
  const header = ["product_id", "title", "category", "brand", "variant_id", "sku", "variant_title", "selling_price", "mrp", "cost_price", "gst_percent", "hsn_code", "on_hand", "reserved", "available"];
  const lines = [header.join(",")];
  for (const p of products) {
    const vars = p.variants?.length ? p.variants : [{ id: "", sku: p.sku, title: "Default", selling_price: p.base_price, compare_at_price: p.mrp_price, cost_price: p.cost_price, stockSummary: { onHand: p.stock_qty, reserved: p.reserved_qty, available: Math.max(0, (p.stock_qty || 0) - (p.reserved_qty || 0)) } }];
    for (const v of vars) {
      lines.push([
        p.id,
        escapeCsvFormula(p.title),
        escapeCsvFormula(p.category_name || ""),
        escapeCsvFormula(p.brand || ""),
        v.id || "",
        escapeCsvFormula(v.sku || ""),
        escapeCsvFormula(v.title || ""),
        Number(v.selling_price || 0),
        v.compare_at_price ?? "",
        Number(v.cost_price || 0),
        Number(p.effectiveTaxRate || 0),
        escapeCsvFormula(p.hsn_sac_code || ""),
        Number(v.stockSummary?.onHand || 0),
        Number(v.stockSummary?.reserved || 0),
        Number(v.stockSummary?.available || 0)
      ].join(","));
    }
  }
  return lines.join("\n");
}

export {
  syncVariantSummariesToCatalogItem,
  listProducts,
  getProductById,
  createProduct,
  updateProduct,
  softDeleteProduct,
  createVariant,
  updateVariant,
  importProductsCsv,
  exportProductsCsv,
  parseCsvRows,
  escapeCsvFormula
};

export default {
  syncVariantSummariesToCatalogItem,
  listProducts,
  getProductById,
  createProduct,
  updateProduct,
  softDeleteProduct,
  createVariant,
  updateVariant,
  importProductsCsv,
  exportProductsCsv,
  parseCsvRows,
  escapeCsvFormula
};