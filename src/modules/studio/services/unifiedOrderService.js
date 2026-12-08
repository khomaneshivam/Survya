import { db } from "../../../shared/index.js";

function round2(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

function resolveTaxRate(catalogItem) {
  if (catalogItem.master_tax_rate !== null && catalogItem.master_tax_rate !== undefined) {
    return Number(catalogItem.master_tax_rate);
  }
  if (catalogItem.gst_percent !== null && catalogItem.gst_percent !== undefined && Number(catalogItem.gst_percent) > 0) {
    return Number(catalogItem.gst_percent);
  }
  if (catalogItem.tax_rate !== null && catalogItem.tax_rate !== undefined && Number(catalogItem.tax_rate) > 0) {
    return Number(catalogItem.tax_rate);
  }
  return Number(catalogItem.gst_percent || catalogItem.tax_rate || 0);
}

/**
 * Generates human-friendly unique order number: ORD-2026-9281
 */
function generateOrderNumber() {
  const yyyy = new Date().getFullYear();
  const rand = Math.floor(1000 + Math.random() * 9000);
  const time = Date.now().toString().slice(-3);
  return `ORD-${yyyy}-${rand}${time}`.slice(0, 20);
}

function createOrder(data, tenantId = 1) {
  if (!data.entity_id || !data.customer_name || !data.customer_phone || !Array.isArray(data.items) || data.items.length === 0) {
    throw new Error("Missing required order parameters: entity_id, customer_name, customer_phone, items");
  }

  const entity = db.prepare("SELECT * FROM business_entities WHERE id = ?").get(data.entity_id);
  if (!entity) throw new Error("Entity not found");

  const orderNumber = data.order_number || generateOrderNumber();

  let subtotal = 0;
  let taxTotal = 0;

  // Validate and compute items
  const preparedItems = [];
  for (const it of data.items) {
    const catalogItem = db.prepare(`
      SELECT i.*, mt.tax_rate as master_tax_rate
      FROM catalog_items i
      LEFT JOIN master_tax_slabs mt ON mt.id = i.master_tax_slab_id AND COALESCE(mt.delete_status, 0) = 0
      WHERE i.id = ? AND COALESCE(i.delete_status, 0) = 0
    `).get(it.item_id);
    if (!catalogItem) throw new Error(`Catalog item #${it.item_id} not found`);

    if (catalogItem.is_sold_out_today || Number(catalogItem.is_sold_out || 0) === 1 || Number(catalogItem.active_status ?? 1) === 0 || Number(catalogItem.is_active ?? 1) === 0) {
      throw new Error(`Item '${catalogItem.title}' is currently marked sold-out/unavailable`);
    }

    let unitPrice = catalogItem.base_price;
    let variantTitle = null;

    if (it.variant_id) {
      const variant = db.prepare("SELECT * FROM catalog_item_variants WHERE id = ? AND item_id = ?").get(it.variant_id, it.item_id);
      if (variant) {
        variantTitle = variant.title;
        unitPrice = variant.override_base_price !== null ? variant.override_base_price : (catalogItem.base_price + (variant.price_delta || 0));
      } else if (catalogItem.variants_json) {
        try {
          const varList = typeof catalogItem.variants_json === 'string' ? JSON.parse(catalogItem.variants_json) : catalogItem.variants_json;
          const matched = Array.isArray(varList) ? varList.find(v => String(v.id) === String(it.variant_id) || String(v.sku) === String(it.variant_id)) : null;
          if (matched) {
            variantTitle = matched.title || matched.name;
            unitPrice = matched.override_base_price !== undefined ? Number(matched.override_base_price) : (matched.price !== undefined ? Number(matched.price) : (catalogItem.base_price + (Number(matched.price_delta) || 0)));
          }
        } catch (_) {}
      }
    }

    const qty = Math.max(1, parseInt(it.quantity, 10) || 1);
    const tracksInventory = Number(catalogItem.track_inventory || 0) === 1 || Number(catalogItem.inventory_tracking || 0) === 1;
    if (tracksInventory) {
      const availStock = Number(catalogItem.stock_qty ?? catalogItem.stock_quantity ?? 0) - Number(catalogItem.reserved_qty || 0);
      if (availStock < qty) {
        throw new Error(`Insufficient stock for '${catalogItem.title}' (available: ${Math.max(0, availStock)}, requested: ${qty})`);
      }
    }

    const taxRate = resolveTaxRate(catalogItem);
    const isTaxInclusive = Boolean(catalogItem.is_tax_inclusive);
    let itemSubtotal;
    let itemTax;
    let itemTotal;

    if (isTaxInclusive) {
      itemTotal = round2(unitPrice * qty);
      itemTax = round2(itemTotal - (itemTotal / (1 + (taxRate / 100))));
      itemSubtotal = round2(itemTotal - itemTax);
    } else {
      itemSubtotal = round2(unitPrice * qty);
      itemTax = round2(itemSubtotal * (taxRate / 100));
      itemTotal = round2(itemSubtotal + itemTax);
    }

    subtotal = round2(subtotal + itemSubtotal);
    taxTotal = round2(taxTotal + itemTax);

    preparedItems.push({
      item_id: catalogItem.id,
      variant_id: it.variant_id || null,
      item_title: catalogItem.title,
      variant_title: variantTitle,
      quantity: qty,
      unit_price: unitPrice,
      tax_rate: taxRate,
      is_tax_inclusive: isTaxInclusive ? 1 : 0,
      tax_amount: itemTax,
      total_price: itemTotal,
      special_instructions: it.special_instructions || null
    });
  }

  const rawDiscount = parseFloat(data.discount_total || 0);
  const discountTotal = Number.isFinite(rawDiscount) && rawDiscount > 0 ? round2(rawDiscount) : 0;
  
  // Optional pre-tax prorated discount adjustment if requested
  if (data.discount_pre_tax && discountTotal > 0 && subtotal > 0) {
    taxTotal = 0;
    subtotal = 0;
    for (const pit of preparedItems) {
      const itemRatio = pit.unit_price * pit.quantity;
      const proratedItemDiscount = round2((itemRatio / (subtotal || itemRatio)) * discountTotal);
      const discountedItemBase = Math.max(0, itemRatio - proratedItemDiscount);
      pit.tax_amount = round2(discountedItemBase * (pit.tax_rate / 100));
      pit.total_price = round2(discountedItemBase + pit.tax_amount);
      subtotal = round2(subtotal + discountedItemBase);
      taxTotal = round2(taxTotal + pit.tax_amount);
    }
  }

  const grandTotal = Math.max(0, round2(subtotal + taxTotal - (data.discount_pre_tax ? 0 : discountTotal)));

  const orderStmt = db.prepare(`
    INSERT INTO unified_orders (
      tenant_id, entity_id, order_number, domain, customer_name, customer_phone,
      customer_email, source, link_id, check_in_date, check_out_date,
      table_number, appointment_slot, shipping_address_json,
      subtotal, tax_total, discount_total, grand_total, currency,
      order_status, payment_status, payment_method, notes, metadata_json
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, 'INR',
      'PENDING', 'UNPAID', ?, ?, ?
    )
  `);

  const info = orderStmt.run(
    tenantId,
    entity.id,
    orderNumber,
    entity.domain,
    data.customer_name.trim(),
    data.customer_phone.trim(),
    data.customer_email || null,
    data.source || 'CHAT_LINK',
    data.link_id || null,
    data.check_in_date || null,
    data.check_out_date || null,
    data.table_number || null,
    data.appointment_slot || null,
    data.shipping_address ? JSON.stringify(data.shipping_address) : null,
    subtotal,
    taxTotal,
    discountTotal,
    grandTotal,
    data.payment_method || 'UPI_INTENT',
    data.notes || null,
    JSON.stringify(data.metadata || {})
  );

  const orderId = info.lastInsertRowid;

  let hasTaxCols = false;
  try {
    const uoiCols = db.prepare("DESCRIBE unified_order_items").all().map(c => c.Field);
    hasTaxCols = uoiCols.includes("tax_rate") && uoiCols.includes("is_tax_inclusive");
  } catch (_) {}

  const itemStmt = hasTaxCols
    ? db.prepare(`
        INSERT INTO unified_order_items (
          order_id, item_id, variant_id, item_title, variant_title,
          quantity, unit_price, tax_rate, is_tax_inclusive, tax_amount, total_price, special_instructions
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
    : db.prepare(`
        INSERT INTO unified_order_items (
          order_id, item_id, variant_id, item_title, variant_title,
          quantity, unit_price, tax_amount, total_price, special_instructions
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

  for (const pit of preparedItems) {
    if (hasTaxCols) {
      itemStmt.run(
        orderId, pit.item_id, pit.variant_id, pit.item_title, pit.variant_title,
        pit.quantity, pit.unit_price, pit.tax_rate, pit.is_tax_inclusive, pit.tax_amount, pit.total_price, pit.special_instructions
      );
    } else {
      itemStmt.run(
        orderId, pit.item_id, pit.variant_id, pit.item_title, pit.variant_title,
        pit.quantity, pit.unit_price, pit.tax_amount, pit.total_price, pit.special_instructions
      );
    }
  }

  return getOrderById(orderId);
}

function getOrderById(id) {
  const order = db.prepare(`
    SELECT o.*, e.name as entity_name, e.city as entity_city
    FROM unified_orders o
    LEFT JOIN business_entities e ON o.entity_id = e.id
    WHERE o.id = ?
  `).get(id);

  if (!order) return null;
  order.items = db.prepare("SELECT * FROM unified_order_items WHERE order_id = ?").all(id);
  return order;
}

function getOrderByNumber(orderNumber) {
  const order = db.prepare(`
    SELECT o.*, e.name as entity_name, e.city as entity_city
    FROM unified_orders o
    LEFT JOIN business_entities e ON o.entity_id = e.id
    WHERE o.order_number = ?
  `).get(orderNumber);

  if (!order) return null;
  order.items = db.prepare("SELECT * FROM unified_order_items WHERE order_id = ?").all(order.id);
  return order;
}

function listOrders(entityId, options = {}) {
  let query = "SELECT * FROM unified_orders WHERE entity_id = ?";
  const params = [entityId];

  if (options.status) {
    query += " AND order_status = ?";
    params.push(options.status.toUpperCase());
  }
  if (options.paymentStatus) {
    query += " AND payment_status = ?";
    params.push(options.paymentStatus.toUpperCase());
  }
  if (options.search) {
    query += " AND (order_number LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)";
    const term = `%${options.search}%`;
    params.push(term, term, term);
  }

  query += " ORDER BY created_at DESC, id DESC";

  const limit = parseInt(options.limit || 50, 10);
  const offset = parseInt(options.offset || 0, 10);
  query += " LIMIT ? OFFSET ?";
  params.push(limit, offset);

  const orders = db.prepare(query).all(...params);
  const getItemsStmt = db.prepare("SELECT * FROM unified_order_items WHERE order_id = ?");

  return orders.map(o => ({
    ...o,
    items: getItemsStmt.all(o.id)
  }));
}

function updateOrderStatus(id, newStatus, notes = null) {
  const order = getOrderById(id);
  if (!order) throw new Error("Order not found");

  const validStatuses = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'DELIVERED', 'COMPLETED', 'CANCELLED'];
  const cleanStatus = newStatus.toUpperCase();
  if (!validStatuses.includes(cleanStatus)) {
    throw new Error(`Invalid order status '${cleanStatus}'`);
  }

  db.prepare(`
    UPDATE unified_orders
    SET order_status = ?,
        notes = CASE WHEN ? IS NOT NULL THEN ? ELSE notes END,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(cleanStatus, notes, notes, id);

  return getOrderById(id);
}

export {
  createOrder,
  getOrderById,
  getOrderByNumber,
  listOrders,
  updateOrderStatus
};

export default {
  createOrder,
  getOrderById,
  getOrderByNumber,
  listOrders,
  updateOrderStatus
};