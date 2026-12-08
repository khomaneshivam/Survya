import { db } from "../../../../shared/index.js";
import { getAsyncPool } from "../../../../shared/index.js";
import { hospitalityAvailabilityService } from "../../../hospitality/index.js";
import { hospitalityPricingService } from "../../../hospitality/index.js";
import universalPricingService from "./universalPricingService.js";
import { ecomPricingEngine } from "../../../ecommerce/index.js";

const DEMO_HOSPITALITY_TITLES = [
  "Oceanfront Private Pool Villa",
  "Garden Jacuzzi Cottage",
  "Deluxe Sea-Breeze Suite"
];

const DEMO_HOSPITALITY_SLUGS = [
  "oceanfront-private-pool-villa",
  "garden-jacuzzi-cottage",
  "deluxe-sea-breeze-suite"
];

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function normalizeDateYmd(input) {
  if (!input) return null;
  const str = String(input).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function resolveDefaultStayDates(checkInInput, checkOutInput, nightsFallback = 1) {
  let checkIn = normalizeDateYmd(checkInInput);
  let checkOut = normalizeDateYmd(checkOutInput);

  if (!checkIn) {
    const tmrw = new Date();
    tmrw.setUTCDate(tmrw.getUTCDate() + 1);
    checkIn = tmrw.toISOString().split("T")[0];
  }
  if (!checkOut || checkOut <= checkIn) {
    const d = new Date(`${checkIn}T00:00:00Z`);
    const safeNights = Math.max(1, Number(nightsFallback) || 1);
    d.setUTCDate(d.getUTCDate() + safeNights);
    checkOut = d.toISOString().split("T")[0];
  }
  return { checkIn, checkOut };
}

/**
 * Resolves the property associated with a tenant or business entity (for Hospitality tenants).
 * Distinguishes Hospitality entities from Dining/Cafe entities so Cafe items remain untouched.
 */
function resolveHospitalityProperty(tenantId = 1, { propertyId = null, entityId = null } = {}) {
  const numericTenantId = Number(tenantId) || 1;

  if (propertyId) {
    const explicitProp = db.prepare(`
      SELECT * FROM properties
      WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
      LIMIT 1
    `).get(Number(propertyId), numericTenantId);
    if (explicitProp) return explicitProp;
  }

  if (entityId) {
    const entity = db.prepare(`
      SELECT * FROM business_entities
      WHERE id = ? AND tenant_id = ?
      LIMIT 1
    `).get(Number(entityId), numericTenantId);

    if (entity) {
      const entityDomain = String(entity.domain || "").toUpperCase();
      if (entityDomain && entityDomain !== "HOSPITALITY") {
        return null;
      }
      const settings = safeJsonParse(entity.settings_json, {});
      if (settings?.property_id) {
        const linked = db.prepare(`
          SELECT * FROM properties
          WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
          LIMIT 1
        `).get(Number(settings.property_id), numericTenantId);
        if (linked) return linked;
      }
      if (entity.name) {
        const byName = db.prepare(`
          SELECT * FROM properties
          WHERE tenant_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) AND COALESCE(delete_status, 0) = 0
          LIMIT 1
        `).get(numericTenantId, entity.name);
        if (byName) return byName;
      }
    }
  }

  return db.prepare(`
    SELECT * FROM properties
    WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
    ORDER BY CASE WHEN publication_status = 'PUBLISHED' THEN 0 ELSE 1 END, id ASC
    LIMIT 1
  `).get(numericTenantId) || null;
}

/**
 * Checks whether active hospitality room categories exist for this tenant/property.
 */
function isHospitalityInventoryActive(tenantId = 1, { propertyId = null, entityId = null } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const prop = resolveHospitalityProperty(numericTenantId, { propertyId, entityId });
  if (!prop) return { active: false, property: null, roomsCount: 0 };

  const countRow = db.prepare(`
    SELECT COUNT(*) as cnt
    FROM room_types
    WHERE tenant_id = ? AND property_id = ? AND active = 1 AND COALESCE(status, 'ACTIVE') != 'ARCHIVED'
  `).get(numericTenantId, prop.id);

  const roomsCount = Number(countRow?.cnt || 0);
  return {
    active: roomsCount > 0,
    property: prop,
    roomsCount
  };
}

/**
 * Archives/deactivates hardcoded HOSPITALITY blueprint demo villas if real room_types exist
 * and the catalog_items row is NOT linked to any real room_type.
 */
function archiveStaleHospitalityDemoItems(tenantId = 1) {
  const numericTenantId = Number(tenantId) || 1;
  const realRoomCount = Number(db.prepare(`
    SELECT COUNT(*) as cnt
    FROM room_types
    WHERE tenant_id = ? AND active = 1 AND COALESCE(status, 'ACTIVE') != 'ARCHIVED'
  `).get(numericTenantId)?.cnt || 0);

  if (realRoomCount === 0) {
    return { archivedCount: 0, skipped: true };
  }

  const realRoomIds = new Set(
    db.prepare(`
      SELECT id FROM room_types
      WHERE tenant_id = ? AND active = 1 AND COALESCE(status, 'ACTIVE') != 'ARCHIVED'
    `).all(numericTenantId).map(r => Number(r.id))
  );

  const candidates = db.prepare(`
    SELECT id, title, slug, attributes_json
    FROM catalog_items
    WHERE tenant_id = ? AND delete_status = 0 AND is_active = 1
      AND (
        title IN (${DEMO_HOSPITALITY_TITLES.map(() => "?").join(", ")})
        OR slug IN (${DEMO_HOSPITALITY_SLUGS.map(() => "?").join(", ")})
      )
  `).all(numericTenantId, ...DEMO_HOSPITALITY_TITLES, ...DEMO_HOSPITALITY_SLUGS);

  let archivedCount = 0;
  for (const row of candidates) {
    const attrs = safeJsonParse(row.attributes_json, {});
    const linkedRoomId = Number(attrs?.room_type_id || 0);
    if (linkedRoomId > 0 && realRoomIds.has(linkedRoomId)) {
      continue;
    }
    db.prepare(`
      UPDATE catalog_items
      SET is_active = 0, active_status = 0, delete_status = 1, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND tenant_id = ?
    `).run(row.id, numericTenantId);
    archivedCount++;
  }

  return { archivedCount, skipped: false };
}

function resolveRoomTaxRate(tenantId, propertyId, baseRate, taxRulesCache = null) {
  const numericRate = Number(baseRate || 0);
  const rules = taxRulesCache || (propertyId
    ? db.prepare(`
        SELECT percentage, min_slab_rate, max_slab_rate
        FROM hospitality_tax_rules
        WHERE property_id = ? AND tenant_id = ? AND is_active = 1
        ORDER BY min_slab_rate ASC
      `).all(propertyId, tenantId)
    : []);

  const matched = rules.find(
    (tr) => numericRate >= Number(tr.min_slab_rate || 0) && numericRate <= Number(tr.max_slab_rate ?? 99999999)
  );
  if (matched) return Number(matched.percentage || 0);
  return numericRate > 7500 ? 18 : 12;
}

function getSyncedCatalogItemMap(tenantId, entityId = null) {
  let sql = `
    SELECT id, entity_id, category_id, title, is_sold_out, is_sold_out_today, sort_order, attributes_json
    FROM catalog_items
    WHERE tenant_id = ? AND delete_status = 0
  `;
  const params = [tenantId];
  if (entityId) {
    sql += " AND entity_id = ?";
    params.push(Number(entityId));
  }
  const rows = db.prepare(sql).all(...params);
  const byRoomId = new Map();
  for (const r of rows) {
    const attrs = safeJsonParse(r.attributes_json, {});
    const rtId = Number(attrs?.room_type_id || 0);
    if (rtId > 0) {
      byRoomId.set(rtId, r);
    }
  }
  return byRoomId;
}

/**
 * Ensures every active hospitality room_type has a corresponding synced catalog_items row
 * so #catalog 86-toggles, categories, and foreign keys stay in sync.
 */
function ensureRoomCatalogSync(tenantId, roomRow, entityId = null) {
  try {
    let targetEntityId = entityId;
    if (!targetEntityId) {
      const entity = db.prepare(`
        SELECT id FROM business_entities
        WHERE tenant_id = ? AND UPPER(COALESCE(domain, '')) = 'HOSPITALITY'
        ORDER BY CASE WHEN JSON_EXTRACT(settings_json, '$.property_id') = ? THEN 0 ELSE 1 END, id ASC
        LIMIT 1
      `).get(tenantId, Number(roomRow.property_id || 1));
      targetEntityId = entity?.id || null;
    }
    if (!targetEntityId) return null;

    const existing = db.prepare(`
      SELECT id FROM catalog_items
      WHERE tenant_id = ? AND delete_status = 0
        AND (JSON_EXTRACT(attributes_json, '$.room_type_id') = ? OR title = ?)
      ORDER BY CASE WHEN JSON_EXTRACT(attributes_json, '$.room_type_id') = ? THEN 0 ELSE 1 END, id ASC
      LIMIT 1
    `).get(tenantId, Number(roomRow.id), roomRow.name, Number(roomRow.id));

    const gstPct = resolveRoomTaxRate(tenantId, roomRow.property_id, roomRow.base_rate);
    const mergedAttrs = JSON.stringify({
      room_type_id: Number(roomRow.id),
      property_id: Number(roomRow.property_id || 1)
    });

    if (existing) {
      db.prepare(`
        UPDATE catalog_items
        SET title = ?, base_price = ?, description = COALESCE(NULLIF(?, ''), description),
            image_url = ?, gst_percent = ?, tax_rate = ?,
            max_adults = ?, max_children = ?, bed_type = COALESCE(?, bed_type),
            inventory_mode = 'DATE_RANGE', is_active = 1, active_status = 1, delete_status = 0,
            attributes_json = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND tenant_id = ?
      `).run(
        roomRow.name,
        Number(roomRow.base_rate || 0),
        roomRow.description || "",
        roomRow.primary_image_url || null,
        gstPct,
        gstPct,
        Number(roomRow.max_adults || 2),
        Number(roomRow.max_children || 1),
        roomRow.bed_type || null,
        mergedAttrs,
        existing.id,
        tenantId
      );
      return existing.id;
    }

    const baseSlug = String(roomRow.name || `room-${roomRow.id}`)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || `room-${roomRow.id}`;

    const res = db.prepare(`
      INSERT INTO catalog_items (
        tenant_id, entity_id, item_type, category_name, title, slug, sku,
        description, image_url, base_price, gst_percent, tax_rate,
        inventory_mode, max_adults, max_children, bed_type,
        is_active, active_status, delete_status, attributes_json,
        created_at, updated_at
      ) VALUES (
        ?, ?, 'ROOM', 'Rooms & Villas', ?, ?, ?,
        ?, ?, ?, ?, ?,
        'DATE_RANGE', ?, ?, ?,
        1, 1, 0, ?,
        CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )
    `).run(
      tenantId,
      targetEntityId,
      roomRow.name,
      `${baseSlug}-${roomRow.id}`,
      roomRow.room_code || `RM-${roomRow.id}`,
      roomRow.description || "",
      roomRow.primary_image_url || null,
      Number(roomRow.base_rate || 0),
      gstPct,
      gstPct,
      Number(roomRow.max_adults || 2),
      Number(roomRow.max_children || 1),
      roomRow.bed_type || "Queen Bed",
      mergedAttrs
    );
    return Number(res.lastInsertRowid);
  } catch (_) {
    return null;
  }
}

/**
 * Canonical single source of truth for offerings across #inventory, #catalog, Survya Studio, and WhatsApp Flows.
 * - For Hospitality tenants with active room_types, reads directly from Hospitality Inventory tables.
 * - For all other tenants/entities, reads from catalog_items in the exact same normalized schema.
 */
function getUnifiedOfferings(tenantId = 1, options = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const propertyIdOpt = options.propertyId ? Number(options.propertyId) : null;
  const entityIdOpt = options.entityId ? Number(options.entityId) : null;

  const hospScope = isHospitalityInventoryActive(numericTenantId, {
    propertyId: propertyIdOpt,
    entityId: entityIdOpt
  });

  if (hospScope.active && hospScope.property) {
    const prop = hospScope.property;
    archiveStaleHospitalityDemoItems(numericTenantId);

    const taxRules = db.prepare(`
      SELECT percentage, min_slab_rate, max_slab_rate
      FROM hospitality_tax_rules
      WHERE property_id = ? AND tenant_id = ? AND is_active = 1
      ORDER BY min_slab_rate ASC
    `).all(prop.id, numericTenantId);

    const ratePlans = db.prepare(`
      SELECT id, name, code, meal_plan, description, is_refundable
      FROM hospitality_rate_plans
      WHERE property_id = ? AND tenant_id = ? AND is_active = 1
      ORDER BY id ASC
    `).all(prop.id, numericTenantId);

    let sql = `
      SELECT r.*, p.name as property_name, p.currency as property_currency
      FROM room_types r
      LEFT JOIN properties p ON p.id = r.property_id
      WHERE r.tenant_id = ? AND r.property_id = ? AND r.active = 1 AND COALESCE(r.status, 'ACTIVE') != 'ARCHIVED'
    `;
    const params = [numericTenantId, prop.id];

    const search = options.search || options.query;
    if (search && String(search).trim()) {
      const term = `%${String(search).trim()}%`;
      sql += " AND (r.name LIKE ? OR r.description LIKE ? OR r.room_code LIKE ?)";
      params.push(term, term, term);
    }
    if (options.minPrice !== undefined && options.minPrice !== null && options.minPrice !== "" && !isNaN(Number(options.minPrice))) {
      sql += " AND r.base_rate >= ?";
      params.push(Number(options.minPrice));
    }
    if (options.maxPrice !== undefined && options.maxPrice !== null && options.maxPrice !== "" && !isNaN(Number(options.maxPrice)) && Number(options.maxPrice) > 0) {
      sql += " AND r.base_rate <= ?";
      params.push(Number(options.maxPrice));
    }
    if (options.guests !== undefined && options.guests !== null && Number(options.guests) > 0) {
      sql += " AND COALESCE(r.max_occupancy, r.max_adults, 2) >= ?";
      params.push(Number(options.guests));
    }

    if (options.sort === "price_asc") {
      sql += " ORDER BY r.base_rate ASC, r.id ASC";
    } else if (options.sort === "price_desc") {
      sql += " ORDER BY r.base_rate DESC, r.id ASC";
    } else {
      sql += " ORDER BY r.id ASC";
    }

    const rows = db.prepare(sql).all(...params);
    const getImagesStmt = db.prepare(`
      SELECT id, image_url, caption, alt_text, is_primary, display_order
      FROM hospitality_room_images
      WHERE room_type_id = ? AND tenant_id = ?
      ORDER BY is_primary DESC, display_order ASC, id ASC
    `);

    const syncedMap = getSyncedCatalogItemMap(numericTenantId, entityIdOpt);
    const checkIn = normalizeDateYmd(options.checkIn);
    const checkOut = normalizeDateYmd(options.checkOut);
    const hasDates = Boolean(checkIn && checkOut && checkOut > checkIn);
    const todayStr = new Date().toISOString().split("T")[0];

    let mapped = rows.map((r) => {
      const rawImages = getImagesStmt.all(r.id, numericTenantId);
      const images = [];

      const primaryFromGallery = rawImages.find(img => Number(img.is_primary) === 1)?.image_url || rawImages[0]?.image_url || null;
      const resolvedPrimaryImage = r.primary_image_url || primaryFromGallery || null;

      if (resolvedPrimaryImage) {
        images.push({
          url: resolvedPrimaryImage,
          caption: r.name,
          alt: r.name,
          isPrimary: true
        });
      }
      for (const img of rawImages) {
        if (img.image_url && !images.some(ex => ex.url === img.image_url)) {
          images.push({
            id: img.id,
            url: img.image_url,
            caption: img.caption || r.name,
            alt: img.alt_text || r.name,
            isPrimary: Number(img.is_primary) === 1
          });
        }
      }

      let syncedItem = syncedMap.get(Number(r.id));
      if (!syncedItem && !options.readOnlySync) {
        const syncedId = ensureRoomCatalogSync(numericTenantId, { ...r, primary_image_url: resolvedPrimaryImage }, entityIdOpt);
        if (syncedId) {
          syncedItem = { id: syncedId, entity_id: entityIdOpt, is_sold_out: 0, is_sold_out_today: 0 };
        }
      }

      let availableUnits = 5;
      let availabilityStatus = "AVAILABLE";
      try {
        if (hasDates) {
          const availRes = hospitalityAvailabilityService.checkRoomAvailability(prop.id, r.id, checkIn, checkOut, 1, numericTenantId);
          availableUnits = Number(availRes.available_rooms_count || 0);
          availabilityStatus = availRes.status || (availableUnits > 0 ? "AVAILABLE" : "UNAVAILABLE");
        } else {
          const daily = hospitalityAvailabilityService.getDailyRoomAvailability(prop.id, r.id, todayStr, numericTenantId);
          availableUnits = Number(daily.sellable ?? 5);
          availabilityStatus = daily.status || "AVAILABLE";
        }
      } catch (_) {}

      const isSoldOut = Boolean(syncedItem?.is_sold_out || syncedItem?.is_sold_out_today || availableUnits <= 0);
      const gstPercent = resolveRoomTaxRate(numericTenantId, prop.id, r.base_rate, taxRules);
      const basePrice = Number(r.base_rate || 0);
      const amenities = safeJsonParse(r.amenities_json, []);
      const allowRateDiscussion = r.allow_rate_discussion !== undefined && r.allow_rate_discussion !== null
        ? Number(r.allow_rate_discussion) === 1
        : false;
      const maxAutoDiscountPct = r.max_auto_discount_pct !== undefined && r.max_auto_discount_pct !== null
        ? Number(r.max_auto_discount_pct)
        : 15;
      const explicitFloor = r.min_floor_price !== undefined && r.min_floor_price !== null
        ? Number(r.min_floor_price)
        : null;
      const minFloorPrice = explicitFloor !== null
        ? explicitFloor
        : Math.round(basePrice * (1 - maxAutoDiscountPct / 100));
      const pricingMode = String(r.pricing_mode || "PER_NIGHT").toUpperCase();
      const unitLabel = r.unit_label || "night";
      const pricingTiers = safeJsonParse(r.pricing_tiers_json, []);
      const minOrderQty = Math.max(1, Number(r.min_order_qty || 1));

      return {
        id: Number(r.id),
        code: r.room_code || `RM-${r.id}`,
        room_type_id: Number(r.id),
        catalog_item_id: syncedItem?.id ? Number(syncedItem.id) : null,
        entity_id: entityIdOpt || syncedItem?.entity_id || null,
        property_id: Number(prop.id),
        property_name: prop.name,
        title: r.name,
        name: r.name,
        slug: `${String(r.name || `room-${r.id}`).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}-${r.id}`,
        sku: r.room_code || `RM-${r.id}`,
        bed_type: r.bed_type || null,
        view_type: r.view_type || null,
        max_occupancy: Number(r.max_occupancy || r.max_adults || 2),
        description: r.description || "",
        shortDescription: r.description || `${r.bed_type || "Luxury Stay"} • ${r.view_type || "Resort View"}`,
        short_description: r.description || `${r.bed_type || "Luxury Stay"} • ${r.view_type || "Resort View"}`,
        item_type: "ROOM",
        pricingMode,
        pricing_mode: pricingMode,
        unitLabel,
        unit_label: unitLabel,
        category_id: syncedItem?.category_id || "rooms",
        categoryId: "rooms",
        category_name: "Rooms & Villas",
        categoryName: "Rooms & Villas",
        image_url: resolvedPrimaryImage,
        primary_image_url: resolvedPrimaryImage,
        primaryImageUrl: resolvedPrimaryImage,
        images: images.map((im, idx) => ({ ...im, sortOrder: idx })),
        base_price: basePrice,
        basePrice,
        price: basePrice,
        minFloorPrice,
        min_floor_price: minFloorPrice,
        maxAutoDiscountPct,
        max_auto_discount_pct: maxAutoDiscountPct,
        allowRateDiscussion,
        allow_rate_discussion: allowRateDiscussion ? 1 : 0,
        pricingTiers,
        pricing_tiers: pricingTiers,
        minOrderQty,
        min_order_qty: minOrderQty,
        gst_percent: gstPercent,
        tax_rate: gstPercent,
        taxRate: gstPercent,
        taxSlab: { percent: gstPercent, inclusive: false },
        currency: r.property_currency || prop.currency || "INR",
        inventory_mode: "DATE_RANGE",
        max_adults: Number(r.max_adults || 2),
        maxAdults: Number(r.max_adults || 2),
        max_children: Number(r.max_children || 1),
        maxChildren: Number(r.max_children || 1),
        max_occupancy: Number(r.max_occupancy || r.max_adults || 3),
        bed_type: r.bed_type || "Queen Bed",
        bedType: r.bed_type || "Queen Bed",
        room_size: r.room_size || null,
        roomSize: r.room_size || null,
        size_unit: r.size_unit || "sq_ft",
        sizeUnit: r.size_unit || "sq_ft",
        view_type: r.view_type || null,
        amenities,
        rate_plans: ratePlans,
        available_units: availableUnits,
        availability_status: availabilityStatus,
        availability: {
          availableUnits,
          status: availabilityStatus,
          isSoldOut
        },
        is_sold_out_today: isSoldOut ? 1 : 0,
        is_sold_out: isSoldOut ? 1 : 0,
        isSoldOutToday: isSoldOut ? 1 : 0,
        is_active: 1,
        variants: [],
        source: "HOSPITALITY_INVENTORY"
      };
    });

    if (options.inStockOnly) {
      mapped = mapped.filter(item => item.available_units > 0 && !item.is_sold_out);
    }

    const limit = options.limit ? Math.max(1, Math.min(200, Number(options.limit))) : mapped.length;
    const offset = options.offset ? Math.max(0, Number(options.offset)) : 0;
    const sliced = mapped.slice(offset, offset + (limit || mapped.length));

    return {
      source: "HOSPITALITY_INVENTORY",
      propertyId: prop.id,
      propertyName: prop.name,
      offerings: sliced,
      items: sliced,
      count: sliced.length,
      totalCount: mapped.length
    };
  }

  // Non-hospitality (or Hospitality tenant before any room_types configured) -> catalog_items
  let sql = `
    SELECT i.*, c.name as cat_rel_name,
           mc.name as master_category_name, mu.unit_symbol as master_unit_symbol,
           mt.tax_rate as master_tax_rate, ml.name as master_location_name
    FROM catalog_items i
    LEFT JOIN catalog_categories c ON c.id = i.category_id
    LEFT JOIN master_categories mc ON mc.id = i.master_category_id AND mc.delete_status = 0
    LEFT JOIN master_units mu ON mu.id = i.master_unit_id AND mu.delete_status = 0
    LEFT JOIN master_tax_slabs mt ON mt.id = i.master_tax_slab_id AND mt.delete_status = 0
    LEFT JOIN master_locations ml ON ml.id = i.master_location_id AND ml.delete_status = 0
    WHERE i.tenant_id = ? AND COALESCE(i.delete_status, 0) = 0 AND i.is_active = 1 AND COALESCE(i.active_status, 1) = 1
  `;
  const sqlParams = [numericTenantId];

  if (entityIdOpt) {
    sql += " AND i.entity_id = ?";
    sqlParams.push(entityIdOpt);
  }
  if (options.categoryId) {
    sql += " AND (i.category_id = ? OR i.master_category_id = ?)";
    sqlParams.push(Number(options.categoryId), Number(options.categoryId));
  }
  if (options.category && String(options.category).trim()) {
    const cat = String(options.category).trim();
    sql += " AND (i.category_name = ? OR c.name = ? OR mc.name = ?)";
    sqlParams.push(cat, cat, cat);
  }
  if (options.itemType) {
    sql += " AND UPPER(i.item_type) = ?";
    sqlParams.push(String(options.itemType).trim().toUpperCase());
  }
  if (options.inventoryMode) {
    sql += " AND i.inventory_mode = ?";
    sqlParams.push(options.inventoryMode);
  }
  const search = options.search || options.query;
  if (search && String(search).trim()) {
    const term = `%${String(search).trim()}%`;
    sql += " AND (i.title LIKE ? OR i.sku LIKE ? OR i.description LIKE ? OR i.short_description LIKE ?)";
    sqlParams.push(term, term, term, term);
  }
  if (options.minPrice !== undefined && options.minPrice !== null && options.minPrice !== "" && !isNaN(Number(options.minPrice))) {
    sql += " AND i.base_price >= ?";
    sqlParams.push(Number(options.minPrice));
  }
  if (options.maxPrice !== undefined && options.maxPrice !== null && options.maxPrice !== "" && !isNaN(Number(options.maxPrice)) && Number(options.maxPrice) > 0) {
    sql += " AND i.base_price <= ?";
    sqlParams.push(Number(options.maxPrice));
  }
  if (options.inStockOnly) {
    sql += " AND (i.track_inventory = 0 OR (i.stock_qty - i.reserved_qty) > 0) AND COALESCE(i.is_sold_out, 0) = 0 AND COALESCE(i.is_sold_out_today, 0) = 0";
  }

  if (options.sort === "price_asc") {
    sql += " ORDER BY i.base_price ASC, i.id ASC";
  } else if (options.sort === "price_desc") {
    sql += " ORDER BY i.base_price DESC, i.id ASC";
  } else {
    sql += " ORDER BY i.sort_order ASC, i.id ASC";
  }

  const limit = Math.max(1, Math.min(200, Number(options.limit) || 100));
  const offset = Math.max(0, Number(options.offset) || 0);
  sql += " LIMIT ? OFFSET ?";
  sqlParams.push(limit, offset);

  const rows = db.prepare(sql).all(...sqlParams);
  const getMediaStmt = db.prepare(`
    SELECT media_url, caption, is_primary, sort_order
    FROM catalog_item_media
    WHERE tenant_id = ? AND catalog_item_id = ? AND delete_status = 0
    ORDER BY is_primary DESC, sort_order ASC, id ASC
  `);
  const getVarStmt = db.prepare("SELECT * FROM catalog_item_variants WHERE item_id = ? AND is_active = 1");

  const mapped = rows.map((item) => {
    const rawMedia = getMediaStmt.all(numericTenantId, item.id);
    const images = [];
    if (item.image_url) {
      images.push({ url: item.image_url, caption: item.title, alt: item.title, isPrimary: true });
    }
    for (const m of rawMedia) {
      if (m.media_url && !images.some(ex => ex.url === m.media_url)) {
        images.push({ url: m.media_url, caption: m.caption || item.title, alt: item.title, isPrimary: m.is_primary === 1 });
      }
    }
    const taxRate = item.master_tax_rate !== null && item.master_tax_rate !== undefined
      ? Number(item.master_tax_rate)
      : Number(item.gst_percent || item.tax_rate || 0);
    const availableUnits = item.track_inventory
      ? Math.max(0, Number(item.stock_qty || 0) - Number(item.reserved_qty || 0))
      : Number(item.stock_quantity || 20);

    const basePrice = Number(item.base_price || 0);
    const pricingMode = String(
      item.pricing_mode ||
      (item.inventory_mode === "DATE_RANGE"
        ? "PER_NIGHT"
        : item.inventory_mode === "TIME_SLOT"
        ? "PER_SLOT"
        : item.inventory_mode === "QUOTE_SERVICE"
        ? "CUSTOM_QUOTE"
        : "PER_UNIT_MOQ")
    ).toUpperCase();
    const unitLabel = item.unit_label || item.master_unit_symbol || (
      pricingMode === "PER_NIGHT" ? "night" :
      pricingMode === "PER_SEAT" ? "seat" :
      pricingMode === "PER_SLOT" ? "slot" :
      pricingMode === "CUSTOM_QUOTE" ? "project" : "unit"
    );
    const maxAutoDiscountPct = item.max_auto_discount_pct !== undefined && item.max_auto_discount_pct !== null
      ? Number(item.max_auto_discount_pct)
      : 15;
    const rawFloor = item.min_floor_price ?? item.auto_approve_min_price ?? item.hard_floor_price ?? null;
    const minFloorPrice = rawFloor !== null && rawFloor !== undefined
      ? Number(rawFloor)
      : Math.round(basePrice * (1 - maxAutoDiscountPct / 100));
    const pricingTiers = safeJsonParse(item.pricing_tiers_json, []);
    const minOrderQty = Math.max(1, Number(item.min_order_qty || 1));
    const allowRateDiscussion = item.allow_rate_discussion !== undefined && item.allow_rate_discussion !== null
      ? Number(item.allow_rate_discussion) === 1
      : false;
    const isSoldOut = Boolean(item.is_sold_out_today || item.is_sold_out || (item.track_inventory && availableUnits <= 0));

    return {
      ...item,
      id: Number(item.id),
      code: item.sku || `ITEM-${item.id}`,
      catalog_item_id: Number(item.id),
      name: item.title,
      shortDescription: item.short_description || item.description || "",
      pricingMode,
      pricing_mode: pricingMode,
      unitLabel,
      unit_label: unitLabel,
      price: basePrice,
      basePrice,
      minFloorPrice,
      min_floor_price: minFloorPrice,
      maxAutoDiscountPct,
      max_auto_discount_pct: maxAutoDiscountPct,
      allowRateDiscussion,
      allow_rate_discussion: allowRateDiscussion ? 1 : 0,
      pricingTiers,
      pricing_tiers: pricingTiers,
      minOrderQty,
      min_order_qty: minOrderQty,
      gst_percent: taxRate,
      tax_rate: taxRate,
      taxRate,
      taxSlab: { percent: taxRate, inclusive: Boolean(item.is_tax_inclusive) },
      category_name: item.cat_rel_name || item.master_category_name || item.category_name || "General",
      categoryName: item.cat_rel_name || item.master_category_name || item.category_name || "General",
      categoryId: item.category_id || item.master_category_id || "all",
      image_url: images[0]?.url || item.image_url || null,
      primary_image_url: images[0]?.url || item.image_url || null,
      primaryImageUrl: images[0]?.url || item.image_url || null,
      images: images.map((im, idx) => ({ ...im, sortOrder: idx })),
      available_units: availableUnits,
      availability: {
        availableUnits,
        status: isSoldOut ? "UNAVAILABLE" : "AVAILABLE",
        isSoldOut
      },
      isSoldOutToday: isSoldOut ? 1 : 0,
      variants: getVarStmt.all(item.id).length ? getVarStmt.all(item.id) : safeJsonParse(item.variants_json, []),
      source: "CATALOG_ITEMS"
    };
  });

  return {
    source: "CATALOG_ITEMS",
    propertyId: null,
    offerings: mapped,
    items: mapped,
    count: mapped.length,
    totalCount: mapped.length
  };
}

/**
 * Parses numeric or prefixed offering references such as "room_2", "rt_2", "item_12", or "2".
 */
function parseOfferingIdRef(idOrRef) {
  if (idOrRef === undefined || idOrRef === null || idOrRef === "") {
    return { kindPrefix: null, numericId: 0, raw: "" };
  }
  const raw = String(idOrRef).trim();
  if (/^\d+$/.test(raw)) {
    return { kindPrefix: null, numericId: Number(raw), raw };
  }
  const roomMatch = raw.match(/^(?:room|rt|roomtype|category)[_-]?(\d+)$/i);
  if (roomMatch) {
    return { kindPrefix: "ROOM", numericId: Number(roomMatch[1]), raw };
  }
  const itemMatch = raw.match(/^(?:item|cat|catalog)[_-]?(\d+)$/i);
  if (itemMatch) {
    return { kindPrefix: "ITEM", numericId: Number(itemMatch[1]), raw };
  }
  const trailingDigits = raw.match(/(\d+)$/);
  return { kindPrefix: null, numericId: trailingDigits ? Number(trailingDigits[1]) : 0, raw };
}

/**
 * Resolves a single unified offering by ID or prefixed reference (e.g., 2, "room_2", "item_12", room_code/slug).
 */
function getUnifiedOfferingById(tenantId = 1, idOrRef, options = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const parsed = parseOfferingIdRef(idOrRef);
  const numId = parsed.numericId;
  const rawStr = parsed.raw;
  if (!numId && !rawStr) return null;

  const res = getUnifiedOfferings(numericTenantId, options);
  const exact = res.offerings.find((o) => {
    if (numId > 0) {
      if (parsed.kindPrefix === "ROOM" && Number(o.room_type_id || o.id) === numId) return true;
      if (parsed.kindPrefix === "ITEM" && Number(o.catalog_item_id || o.id) === numId) return true;
      if (Number(o.id) === numId || Number(o.catalog_item_id) === numId || Number(o.room_type_id) === numId) return true;
    }
    if (rawStr && (String(o.code || "").toLowerCase() === rawStr.toLowerCase() || String(o.slug || "").toLowerCase() === rawStr.toLowerCase())) {
      return true;
    }
    return false;
  });
  if (exact) return exact;

  // Fallback direct lookup in room_types (pooled or unlinked property scope)
  if (numId > 0 && parsed.kindPrefix !== "ITEM") {
    const directRoom = db.prepare(`
      SELECT rt.*, p.name as property_name, p.currency as property_currency
      FROM room_types rt
      LEFT JOIN properties p ON p.id = rt.property_id
      WHERE rt.id = ? AND rt.tenant_id = ? AND COALESCE(rt.active, 1) = 1 AND COALESCE(rt.status, 'ACTIVE') != 'ARCHIVED'
      LIMIT 1
    `).get(numId, numericTenantId);
    if (directRoom) {
      const directBase = Number(directRoom.base_rate || 0);
      const directMaxPct = directRoom.max_auto_discount_pct !== undefined && directRoom.max_auto_discount_pct !== null
        ? Number(directRoom.max_auto_discount_pct)
        : 15;
      const directFloor = directRoom.min_floor_price !== undefined && directRoom.min_floor_price !== null
        ? Number(directRoom.min_floor_price)
        : Math.round(directBase * (1 - directMaxPct / 100));
      const directAllowRate = directRoom.allow_rate_discussion !== undefined && directRoom.allow_rate_discussion !== null
        ? Number(directRoom.allow_rate_discussion) === 1
        : false;
      return {
        id: Number(directRoom.id),
        room_type_id: Number(directRoom.id),
        property_id: Number(directRoom.property_id || 1),
        property_name: directRoom.property_name || null,
        title: directRoom.name,
        name: directRoom.name,
        description: directRoom.description || "",
        shortDescription: directRoom.description || `${directRoom.bed_type || "Luxury Stay"} • ${directRoom.view_type || "Resort View"}`,
        price: directBase,
        basePrice: directBase,
        base_price: directBase,
        allowRateDiscussion: directAllowRate,
        allow_rate_discussion: directAllowRate ? 1 : 0,
        minFloorPrice: directFloor,
        min_floor_price: directFloor,
        maxAutoDiscountPct: directMaxPct,
        currency: directRoom.property_currency || "INR",
        source: "HOSPITALITY_INVENTORY"
      };
    }
  }

  // Fallback direct lookup in catalog_items (e.g., if entityId wasn't scoped)
  if (numId > 0) {
    const item = db.prepare(`
      SELECT i.*, c.name as category_name
      FROM catalog_items i
      LEFT JOIN catalog_categories c ON c.id = i.category_id
      WHERE i.id = ? AND i.tenant_id = ? AND COALESCE(i.delete_status, 0) = 0
      LIMIT 1
    `).get(numId, numericTenantId);

    if (item) {
      const linkedRtId = Number(safeJsonParse(item.attributes_json, {})?.room_type_id || 0);
      return {
        ...item,
        room_type_id: linkedRtId > 0 ? linkedRtId : undefined,
        source: linkedRtId > 0 ? "HOSPITALITY_INVENTORY" : "CATALOG_ITEMS"
      };
    }
  }

  return null;
}

/**
 * Canonical quotation calculator across Hospitality Inventory and Universal Catalog Items.
 */
/**
 * Resolves a booking/quote item entry to a Hospitality room_types row if applicable.
 */
function resolveRoomTypeForEntry(entry = {}, numericTenantId = 1, options = {}) {
  const roomRef = entry?.roomTypeId || entry?.room_type_id || entry?.roomCategoryId || entry?.room_category_id || null;
  const parsedRoomRef = parseOfferingIdRef(roomRef);
  if (parsedRoomRef.numericId > 0) {
    const directRoom = db.prepare(`
      SELECT * FROM room_types
      WHERE id = ? AND tenant_id = ? AND COALESCE(active, 1) = 1 AND COALESCE(status, 'ACTIVE') != 'ARCHIVED'
      LIMIT 1
    `).get(parsedRoomRef.numericId, numericTenantId);
    if (directRoom) return directRoom;
  }

  const targetRaw = entry?.offeringId || entry?.itemId || entry?.catalogItemId || entry?.resourceId || roomRef || null;
  const parsedTarget = parseOfferingIdRef(targetRaw);
  const targetId = parsedTarget.numericId;
  if (!targetId && !parsedTarget.raw) return null;

  // Prefer unified offering resolution first (prevents room_types vs catalog_items ID collisions & handles prefixed refs)
  const unifiedMatch = getUnifiedOfferingById(numericTenantId, targetRaw, options);
  if (unifiedMatch && Number(unifiedMatch.room_type_id || 0) > 0) {
    const rt = db.prepare(`
      SELECT * FROM room_types
      WHERE id = ? AND tenant_id = ? AND COALESCE(active, 1) = 1 AND COALESCE(status, 'ACTIVE') != 'ARCHIVED'
      LIMIT 1
    `).get(Number(unifiedMatch.room_type_id), numericTenantId);
    if (rt) return rt;
  }

  if (targetId > 0 && parsedTarget.kindPrefix !== "ITEM") {
    const byTarget = db.prepare(`
      SELECT * FROM room_types
      WHERE id = ? AND tenant_id = ? AND COALESCE(active, 1) = 1 AND COALESCE(status, 'ACTIVE') != 'ARCHIVED'
      LIMIT 1
    `).get(targetId, numericTenantId);
    if (byTarget) return byTarget;
  }

  if (targetId > 0) {
    const catRow = db.prepare(`
      SELECT title, attributes_json FROM catalog_items
      WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
      LIMIT 1
    `).get(targetId, numericTenantId);
    const linkedRtId = Number(safeJsonParse(catRow?.attributes_json, {})?.room_type_id || 0);
    if (linkedRtId > 0) {
      const rt = db.prepare(`
        SELECT * FROM room_types
        WHERE id = ? AND tenant_id = ? AND COALESCE(active, 1) = 1 AND COALESCE(status, 'ACTIVE') != 'ARCHIVED'
        LIMIT 1
      `).get(linkedRtId, numericTenantId);
      if (rt) return rt;
    }
    if (catRow?.title) {
      const byTitle = db.prepare(`
        SELECT * FROM room_types
        WHERE tenant_id = ? AND LOWER(name) = LOWER(?) AND COALESCE(active, 1) = 1
        LIMIT 1
      `).get(numericTenantId, catRow.title);
      if (byTitle) return byTitle;
    }
  }
  return null;
}

function calculateUnifiedQuote(tenantId = 1, payload = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const rawItemsInput = Array.isArray(payload.items) && payload.items.length > 0
    ? payload.items
    : [{
        roomTypeId: payload.roomTypeId || payload.room_type_id || null,
        offeringId: payload.offeringId || payload.itemId || payload.catalogItemId || null,
        itemId: payload.itemId || payload.offeringId || payload.catalogItemId || null,
        quantity: Math.max(1, Number(payload.rooms || payload.quantity || 1)),
        ratePlanId: payload.ratePlanId || payload.rate_plan_id || null,
        mealPlan: payload.mealPlan || payload.meal_plan || null
      }];

  const resolvedRooms = [];
  for (const entry of rawItemsInput) {
    const matchedRoom = resolveRoomTypeForEntry(entry, numericTenantId);
    if (matchedRoom) {
      resolvedRooms.push({
        room: matchedRoom,
        qty: Math.max(1, Number(entry.quantity || entry.rooms || payload.rooms || payload.quantity || 1)),
        ratePlanId: entry.ratePlanId || entry.rate_plan_id || payload.ratePlanId || payload.rate_plan_id || null,
        mealPlan: entry.mealPlan || entry.meal_plan || payload.mealPlan || payload.meal_plan || null
      });
    }
  }

  if (resolvedRooms.length > 0) {
    const firstRoom = resolvedRooms[0].room;
    const propertyId = Number(payload.propertyId || firstRoom.property_id || 1);
    const { checkIn, checkOut } = resolveDefaultStayDates(
      payload.checkIn || payload.check_in || payload.checkInDate,
      payload.checkOut || payload.check_out || payload.checkOutDate,
      payload.nights || 1
    );
    const adults = Math.max(1, Number(payload.adults || payload.guests || 2));
    const children = Math.max(0, Number(payload.children || 0));

    let itemsSubtotal = 0;
    let roomsTaxTotal = 0;
    let totalRoomsQty = 0;
    let resolvedNights = 1;
    let currency = "INR";
    let firstAvailability = null;
    let firstDailyBreakdown = [];
    const lineItems = [];

    for (const entry of resolvedRooms) {
      const { room, qty } = entry;
      const roomPropId = Number(payload.propertyId || room.property_id || 1);
      let ratePlanId = entry.ratePlanId;
      if (!ratePlanId && entry.mealPlan) {
        const rp = db.prepare(`
          SELECT id FROM hospitality_rate_plans
          WHERE property_id = ? AND tenant_id = ? AND UPPER(meal_plan) = ? AND is_active = 1
          LIMIT 1
        `).get(roomPropId, numericTenantId, String(entry.mealPlan).trim().toUpperCase());
        if (rp?.id) ratePlanId = rp.id;
      }

      const hQuote = hospitalityPricingService.calculateQuote({
        propertyId: roomPropId,
        roomTypeId: room.id,
        ratePlanId,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        adults,
        children,
        rooms: qty,
        tenantId: numericTenantId
      });

      const summary = hQuote.pricing_summary || {};
      const lineSub = Number(summary.subtotal_before_tax || 0);
      const lineTaxPct = Number(summary.taxes?.tax_percent || resolveRoomTaxRate(numericTenantId, roomPropId, room.base_rate));
      const lineTaxAmt = Number(summary.taxes?.total_tax || 0);
      const nights = Number(hQuote.reservation_specs?.nights || hQuote.stay?.nights || hQuote.daily_breakdown?.length || 1);

      resolvedNights = nights;
      currency = summary.currency || currency;
      itemsSubtotal += lineSub;
      roomsTaxTotal += lineTaxAmt;
      totalRoomsQty += qty;
      if (!firstAvailability && hQuote.availability) firstAvailability = hQuote.availability;
      if (firstDailyBreakdown.length === 0 && Array.isArray(hQuote.daily_breakdown)) {
        firstDailyBreakdown = hQuote.daily_breakdown;
      }

      lineItems.push({
        id: Number(room.id),
        roomTypeId: Number(room.id),
        title: room.name,
        unitPrice: Number(room.base_rate || 0),
        quantity: qty,
        nights,
        ratePlanId: ratePlanId || null,
        mealPlan: entry.mealPlan || null,
        taxRate: lineTaxPct,
        gstPercent: lineTaxPct,
        taxAmount: lineTaxAmt,
        gstAmount: lineTaxAmt,
        lineSubtotal: lineSub,
        lineTotal: Math.round((lineSub + lineTaxAmt) * 100) / 100
      });
    }

    itemsSubtotal = Math.round(itemsSubtotal * 100) / 100;
    roomsTaxTotal = Math.round(roomsTaxTotal * 100) / 100;

    // Process optional catalog addOns if any were supplied
    let addonsSubtotal = 0;
    let addonsGstTotal = 0;
    const processedAddons = [];
    const rawAddons = Array.isArray(payload.addOns) ? payload.addOns : [];
    if (rawAddons.length > 0) {
      const addonCalc = universalPricingService.calculateCartQuote(numericTenantId, {
        items: [],
        addOns: rawAddons,
        checkIn,
        checkOut,
        promoCode: null
      });
      addonsSubtotal = Number(addonCalc.addonsSubtotal || 0);
      addonsGstTotal = Number(addonCalc.addonsGstTotal || 0);
      if (Array.isArray(addonCalc.addOns)) processedAddons.push(...addonCalc.addOns);
    }

    const combinedSubtotal = Math.round((itemsSubtotal + addonsSubtotal) * 100) / 100;
    const combinedGst = Math.round((roomsTaxTotal + addonsGstTotal) * 100) / 100;
    const combinedGrand = Math.round((combinedSubtotal + combinedGst) * 100) / 100;
    const effectiveTaxPct = itemsSubtotal > 0
      ? Math.round(((roomsTaxTotal / itemsSubtotal) * 100) * 100) / 100
      : Number(lineItems[0]?.gstPercent || 12);

    const receiptQuote = {
      items: lineItems,
      addOns: processedAddons,
      promoCode: null,
      promoDiscount: 0,
      netSubtotal: combinedSubtotal,
      totalGst: combinedGst,
      grandTotal: combinedGrand,
      currency
    };

    return {
      source: "HOSPITALITY_PRICING",
      propertyId,
      roomTypeId: Number(firstRoom.id),
      checkIn,
      checkOut,
      nights: resolvedNights,
      totalQuantity: totalRoomsQty,
      items: lineItems,
      addOns: processedAddons,
      itemsSubtotal,
      addonsSubtotal,
      netSubtotal: combinedSubtotal,
      taxPercent: effectiveTaxPct,
      gstPercent: effectiveTaxPct,
      totalGst: combinedGst,
      grandTotal: combinedGrand,
      currency,
      availability: firstAvailability,
      dailyBreakdown: firstDailyBreakdown,
      receiptText: universalPricingService.formatWhatsAppReceipt(receiptQuote)
    };
  }

  const mappedItems = rawItemsInput.map((entry) => ({
    ...entry,
    itemId: entry.itemId || entry.offeringId || entry.catalogItemId || entry.id || null,
    catalogItemId: entry.catalogItemId || entry.itemId || entry.offeringId || entry.id || null,
    variantId: entry.variantId || null,
    variantSku: entry.variantSku || null,
    quantity: Math.max(1, Number(entry.quantity || payload.quantity || 1))
  })).filter((entry) => entry.itemId);

  const isExplicitRetailDomain = ["RETAIL", "RETAIL_ECOM", "ECOMMERCE", "B2B_WHOLESALE"].includes(
    String(payload.domainType || "").toUpperCase()
  );
  if (mappedItems.length > 0 && (isExplicitRetailDomain || payload.storeId || payload.deliveryType || payload.paymentMethod || payload.shippingPincode)) {
    try {
      const storeRow = db.prepare(`
        SELECT id FROM ecom_stores
        WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
        ORDER BY id ASC LIMIT 1
      `).get(numericTenantId);
      if (storeRow?.id) {
        // ecomPricingEngine imported at module top
        const ecomQuote = ecomPricingEngine.calculateStoreQuote(numericTenantId, {
          storeId: payload.storeId || storeRow.id,
          items: mappedItems,
          couponCode: payload.couponCode || payload.promoCode || null,
          deliveryType: payload.deliveryType || "SHIPPING",
          paymentMethod: payload.paymentMethod || "ONLINE",
          buyerStateCode: payload.buyerStateCode || null,
          shippingPincode: payload.shippingPincode || null,
          customerPhone: payload.customerPhone || null
        });
        const totalQuantity = ecomQuote.items.reduce((sum, l) => sum + Math.max(1, Number(l.quantity || 1)), 0);
        const uniqueTaxes = [...new Set(ecomQuote.items.map((l) => Number(l.taxPercent || 0)))];
        const effectiveTaxPct = uniqueTaxes.length === 1
          ? uniqueTaxes[0]
          : (ecomQuote.taxableSubtotal > 0 ? Math.round((ecomQuote.taxTotal / ecomQuote.taxableSubtotal) * 10000) / 100 : 0);

        return {
          source: "ECOM_PRICING",
          pricingMode: "PER_UNIT_MOQ",
          customQuoteRequired: false,
          storeId: ecomQuote.storeId,
          totalQuantity,
          items: ecomQuote.items.map((l) => ({
            ...l,
            id: l.catalogItemId,
            itemId: l.catalogItemId,
            gstPercent: l.taxPercent,
            taxRate: l.taxPercent,
            gstAmount: l.taxAmount,
            lineSubtotal: l.preTaxAmount
          })),
          itemsSubtotal: ecomQuote.rawPreTaxSubtotal,
          addonsSubtotal: 0,
          discountTotal: ecomQuote.discountTotal,
          promoDiscount: ecomQuote.discountTotal,
          promoCode: ecomQuote.couponCode,
          couponCode: ecomQuote.couponCode,
          couponError: ecomQuote.couponError,
          appliedPromo: ecomQuote.appliedPromo,
          freeShippingApplied: ecomQuote.freeShippingApplied,
          netSubtotal: ecomQuote.taxableSubtotal,
          taxableSubtotal: ecomQuote.taxableSubtotal,
          taxPercent: effectiveTaxPct,
          gstPercent: effectiveTaxPct,
          cgstTotal: ecomQuote.cgstTotal,
          sgstTotal: ecomQuote.sgstTotal,
          igstTotal: ecomQuote.igstTotal,
          totalGst: ecomQuote.taxTotal,
          shippingFee: ecomQuote.shippingFee,
          codFee: ecomQuote.codFee,
          grandTotal: ecomQuote.grandTotal,
          currency: ecomQuote.currency || "INR"
        };
      }
    } catch (ecomErr) {
      if (ecomErr.code === "MOQ_VIOLATION" || ecomErr.code === "COD_DISABLED" || ecomErr.code === "COD_LIMIT_EXCEEDED") {
        throw ecomErr;
      }
    }
  }

  // Fallback to Universal Pricing Service for catalog_items
  const sanitizedPayload = {
    ...payload,
    items: mappedItems.length > 0 ? mappedItems : payload.items,
    promoCode: payload.promoCode || payload.couponCode || null
  };
  const cartQuote = universalPricingService.calculateCartQuote(numericTenantId, sanitizedPayload);
  const firstProcessed = cartQuote.items?.[0] || null;
  const totalQuantity = Array.isArray(cartQuote.items)
    ? cartQuote.items.reduce((sum, it) => sum + Math.max(1, Number(it.quantity || 1)), 0)
    : Math.max(1, Number(payload.quantity || 1));
  return {
    source: "UNIVERSAL_PRICING",
    pricingMode: firstProcessed?.pricingMode || payload.pricingMode || "PER_UNIT_MOQ",
    customQuoteRequired: firstProcessed?.pricingMode === "CUSTOM_QUOTE",
    totalQuantity,
    ...cartQuote
  };
}

/**
 * Atomic inventory reservation across both WhatsApp and Survya Studio using getAsyncPool() + MySQL transaction.
 * Locks row inventory with FOR UPDATE to prevent double-booking across concurrent requests (supports single or multi-room carts).
 */
async function reserveUnifiedInventory(tenantId = 1, bookingPayload = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const rawItemsInput = Array.isArray(bookingPayload.items) && bookingPayload.items.length > 0
    ? bookingPayload.items
    : [{
        roomTypeId: bookingPayload.roomTypeId || bookingPayload.room_type_id || null,
        itemId: bookingPayload.itemId || bookingPayload.catalogItemId || bookingPayload.offeringId || null,
        slotId: bookingPayload.slotId || bookingPayload.slot_id || null,
        quantity: Math.max(1, Number(bookingPayload.quantity || bookingPayload.rooms || 1))
      }];

  // Aggregate rooms by room_type_id so concurrent/multi-room checks validate full demand safely
  const roomRequestsMap = new Map();
  const catalogRequests = [];

  const lookupOptions = {
    propertyId: bookingPayload.propertyId || null,
    entityId: bookingPayload.entityId || null
  };

  for (const entry of rawItemsInput) {
    const qty = Math.max(1, Number(entry.quantity || entry.rooms || bookingPayload.quantity || bookingPayload.rooms || 1));
    const matchedRoom = resolveRoomTypeForEntry(entry, numericTenantId, lookupOptions);
    if (matchedRoom) {
      const prev = roomRequestsMap.get(matchedRoom.id);
      if (prev) {
        prev.quantity += qty;
      } else {
        roomRequestsMap.set(matchedRoom.id, { room: matchedRoom, quantity: qty });
      }
    } else {
      const targetItemIdRaw = entry.itemId || entry.catalogItemId || entry.offeringId || entry.resourceId || null;
      const slotId = entry.slotId || entry.slot_id || bookingPayload.slotId || bookingPayload.slot_id || null;
      if (targetItemIdRaw || slotId) {
        catalogRequests.push({ targetItemIdRaw, slotId, quantity: qty });
      }
    }
  }

  const roomRequests = Array.from(roomRequestsMap.values());
  const pool = getAsyncPool();
  const maxAttempts = 4;
  let attempt = 0;

  while (attempt < maxAttempts) {
    attempt++;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      if (roomRequests.length > 0) {
        const { checkIn, checkOut } = resolveDefaultStayDates(
          bookingPayload.checkIn || bookingPayload.checkInDate || bookingPayload.check_in,
          bookingPayload.checkOut || bookingPayload.checkOutDate || bookingPayload.check_out,
          bookingPayload.nights || 1
        );
        const nights = hospitalityAvailabilityService.getDatesInRange(checkIn, checkOut, false);
        const reservations = [];

        for (const reqRoom of roomRequests) {
          const resolvedRoom = reqRoom.room;
          const reqQty = reqRoom.quantity;
          const propId = Number(resolvedRoom.property_id || bookingPayload.propertyId || 1);

          const [roomRows] = await conn.query(
            `SELECT id, name, base_rate, status FROM room_types WHERE id = ? AND property_id = ? AND tenant_id = ? FOR UPDATE`,
            [resolvedRoom.id, propId, numericTenantId]
          );
          const lockedRoom = roomRows?.[0];
          if (!lockedRoom || lockedRoom.status === "ARCHIVED") {
            const err = new Error("Selected room category is unavailable.");
            err.statusCode = 404;
            err.code = "ROOM_NOT_FOUND";
            throw err;
          }

          const [physRows] = await conn.query(
            `SELECT
               COUNT(*) as total_phys,
               SUM(CASE WHEN operational_status IN ('MAINTENANCE', 'OUT_OF_SERVICE') THEN 1 ELSE 0 END) as oos_phys
             FROM hospitality_physical_rooms
             WHERE property_id = ? AND room_type_id = ? AND tenant_id = ? FOR UPDATE`,
            [propId, lockedRoom.id, numericTenantId]
          );
          const physicalTotal = Number(physRows?.[0]?.total_phys || 0);
          const physicalOos = Number(physRows?.[0]?.oos_phys || 0);
          const defaultTotal = physicalTotal > 0 ? physicalTotal : 5;

          for (const dateStr of nights) {
            const [dailyRows] = await conn.query(
              `SELECT * FROM room_inventory_daily
               WHERE room_type_id = ? AND inventory_date = ? AND tenant_id = ?
               LIMIT 1 FOR UPDATE`,
              [lockedRoom.id, dateStr, numericTenantId]
            );
            const daily = dailyRows?.[0] || null;

            const [blockRows] = await conn.query(
              `SELECT COALESCE(SUM(blocked_qty), 0) as total_blocked
               FROM hospitality_inventory_blocks
               WHERE property_id = ? AND room_type_id = ? AND tenant_id = ?
                 AND status = 'ACTIVE' AND start_date <= ? AND end_date >= ? FOR UPDATE`,
              [propId, lockedRoom.id, numericTenantId, dateStr, dateStr]
            );
            const extraBlocked = Number(blockRows?.[0]?.total_blocked || 0);

            const [bookedRows] = await conn.query(
              `SELECT COALESCE(SUM(rooms_requested), 0) as booked_count
               FROM booking_enquiries
               WHERE tenant_id = ? AND property_id = ? AND room_type_id = ?
                 AND check_in <= ? AND check_out > ?
                 AND status IN ('CONFIRMED', 'WON')
                 AND COALESCE(delete_status, 0) = 0 FOR UPDATE`,
              [numericTenantId, propId, lockedRoom.id, dateStr, dateStr]
            );
            const confirmedBookings = Number(bookedRows?.[0]?.booked_count || 0);

            const totalRooms = daily && daily.total_rooms != null ? Number(daily.total_rooms) : defaultTotal;
            const baseBlocked = daily ? Number(daily.blocked_qty || 0) : 0;
            const oosQty = (daily ? Number(daily.out_of_service_qty || 0) : 0) + physicalOos;
            const isClosed = daily && Number(daily.is_closed || 0) === 1;
            const dailyAllocated = daily ? Number(daily.allocated_qty || 0) : 0;
            const effectiveAllocated = Math.max(dailyAllocated, confirmedBookings);

            const sellable = isClosed
              ? 0
              : Math.max(0, totalRooms - baseBlocked - extraBlocked - oosQty - effectiveAllocated);

            if (sellable < reqQty) {
              const err = new Error(
                `Overbooking prevented: ${lockedRoom.name} has ${sellable} unit(s) available on ${dateStr} (requested ${reqQty}).`
              );
              err.statusCode = 409;
              err.code = "OVERBOOKING_PREVENTED";
              throw err;
            }

            const nextAllocated = effectiveAllocated + reqQty;
            const nextAvailable = Math.max(0, totalRooms - baseBlocked - extraBlocked - oosQty - nextAllocated);

            if (daily) {
              await conn.query(
                `UPDATE room_inventory_daily
                 SET allocated_qty = ?, available_qty = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?`,
                [nextAllocated, nextAvailable, bookingPayload.userId || "unified_catalog", daily.id]
              );
            } else {
              await conn.query(
                `INSERT INTO room_inventory_daily (
                   tenant_id, room_type_id, inventory_date, total_rooms, blocked_qty,
                   out_of_service_qty, allocated_qty, available_qty, base_rate, is_closed, updated_by, updated_at
                 ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 0, ?, CURRENT_TIMESTAMP)`,
                [
                  numericTenantId,
                  lockedRoom.id,
                  dateStr,
                  totalRooms,
                  physicalOos,
                  nextAllocated,
                  nextAvailable,
                  Number(lockedRoom.base_rate || 0),
                  bookingPayload.userId || "unified_catalog"
                ]
              );
            }
          }

          reservations.push({
            propertyId: propId,
            roomTypeId: Number(lockedRoom.id),
            roomName: lockedRoom.name,
            quantity: reqQty
          });
        }

        await conn.commit();
        const totalQty = reservations.reduce((sum, r) => sum + r.quantity, 0);
        const summaryRoomName = reservations.length === 1
          ? reservations[0].roomName
          : reservations.map((r) => `${r.quantity}x ${r.roomName}`).join(", ");
        return {
          success: true,
          source: "HOSPITALITY_INVENTORY",
          propertyId: reservations[0].propertyId,
          roomTypeId: reservations[0].roomTypeId,
          roomName: summaryRoomName,
          checkIn,
          checkOut,
          quantity: totalQty,
          nightsCount: nights.length,
          reservations
        };
      }

      // Non-hospitality catalog_items / PER_SEAT / PER_SLOT / PER_UNIT_MOQ / CUSTOM_QUOTE reservation
      const catalogResults = [];
      for (const reqItem of catalogRequests) {
        const { slotId, targetItemIdRaw, quantity } = reqItem;
        if (slotId) {
          const [slotRows] = await conn.query(
            `SELECT id, catalog_item_id, slot_date, start_time, total_capacity, booked_capacity, held_capacity, is_blocked
             FROM catalog_availability_slots
             WHERE id = ? AND tenant_id = ? AND is_active = 1 FOR UPDATE`,
            [Number(slotId), numericTenantId]
          );
          const slot = slotRows?.[0];
          if (!slot || Number(slot.is_blocked) === 1) {
            const err = new Error("Selected session/slot is unavailable or blocked.");
            err.statusCode = 409;
            err.code = "SLOT_UNAVAILABLE";
            throw err;
          }
          const remaining = Number(slot.total_capacity || 0) - Number(slot.booked_capacity || 0) - Number(slot.held_capacity || 0);
          if (remaining < quantity) {
            const err = new Error(`Overbooking prevented: only ${Math.max(0, remaining)} seat(s)/slot(s) left.`);
            err.statusCode = 409;
            err.code = "OVERBOOKING_PREVENTED";
            throw err;
          }
          await conn.query(
            `UPDATE catalog_availability_slots
             SET booked_capacity = booked_capacity + ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [quantity, slot.id]
          );
          catalogResults.push({
            source: "CATALOG_AVAILABILITY_SLOTS",
            slotId: Number(slot.id),
            itemId: Number(targetItemIdRaw || slot.catalog_item_id || 0) || null,
            slotDate: slot.slot_date,
            startTime: slot.start_time,
            quantity
          });
          continue;
        }

        if (targetItemIdRaw) {
          const parsedCatalogRef = parseOfferingIdRef(targetItemIdRaw);
          const catalogNumericId = parsedCatalogRef.numericId || Number(targetItemIdRaw);
          const [itemRows] = catalogNumericId > 0
            ? await conn.query(
                `SELECT id, title, pricing_mode, min_order_qty, track_inventory, stock_qty, reserved_qty, is_sold_out
                 FROM catalog_items
                 WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0 FOR UPDATE`,
                [catalogNumericId, numericTenantId]
              )
            : [[]];
          const item = itemRows?.[0];
          if (!item) {
            console.error("[unifiedCatalogService] Offering/catalog reservation lookup failed:", {
              slug: bookingPayload.slug || null,
              tenantId: numericTenantId,
              domainType: bookingPayload.domainType || null,
              receivedItemId: targetItemIdRaw,
              businessEntityId: bookingPayload.entityId || null
            });
            const err = new Error("Selected offering or room category was not found.");
            err.statusCode = 404;
            throw err;
          }
          if (Number(item.is_sold_out) === 1) {
            const err = new Error(`'${item.title}' is currently marked sold out.`);
            err.statusCode = 409;
            err.code = "OUT_OF_STOCK";
            throw err;
          }
          const moq = Math.max(1, Number(item.min_order_qty || 1));
          if (String(item.pricing_mode || "").toUpperCase() === "PER_UNIT_MOQ" && quantity < moq) {
            const err = new Error(`Minimum order quantity for '${item.title}' is ${moq}.`);
            err.statusCode = 400;
            err.code = "MOQ_NOT_MET";
            throw err;
          }
          if (Number(item.track_inventory) === 1 && String(item.pricing_mode || "").toUpperCase() !== "CUSTOM_QUOTE") {
            const avail = Math.max(0, Number(item.stock_qty || 0) - Number(item.reserved_qty || 0));
            if (avail < quantity) {
              const err = new Error(`Insufficient stock for '${item.title}' (available: ${avail}, requested: ${quantity}).`);
              err.statusCode = 409;
              err.code = "OUT_OF_STOCK";
              throw err;
            }
            await conn.query(
              `UPDATE catalog_items SET reserved_qty = reserved_qty + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
              [quantity, item.id]
            );
          }
          catalogResults.push({
            source: "CATALOG_ITEMS",
            itemId: Number(item.id),
            title: item.title,
            pricingMode: item.pricing_mode || "PER_UNIT_MOQ",
            quantity
          });
        }
      }

      if (catalogResults.length > 0) {
        await conn.commit();
        const totalQty = catalogResults.reduce((sum, r) => sum + Number(r.quantity || 1), 0);
        return {
          success: true,
          ...catalogResults[0],
          quantity: totalQty,
          reservations: catalogResults
        };
      }

      await conn.commit();
      return { success: true, skipped: true, reason: "no_target_item_specified" };
    } catch (err) {
      try {
        await conn.rollback();
      } catch (_) {}
      const msg = String(err?.message || "");
      const isDeadlock = err?.code === "ER_LOCK_DEADLOCK" || err?.errno === 1213 || msg.includes("Deadlock found");
      if (isDeadlock && attempt < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, 40 * attempt));
        continue;
      }
      throw err;
    } finally {
      conn.release();
    }
  }
}

export {
  DEMO_HOSPITALITY_TITLES,
  DEMO_HOSPITALITY_SLUGS,
  isHospitalityInventoryActive,
  resolveHospitalityProperty,
  archiveStaleHospitalityDemoItems,
  getUnifiedOfferings,
  getUnifiedOfferingById,
  calculateUnifiedQuote,
  reserveUnifiedInventory
};

export default {
  DEMO_HOSPITALITY_TITLES,
  DEMO_HOSPITALITY_SLUGS,
  isHospitalityInventoryActive,
  resolveHospitalityProperty,
  archiveStaleHospitalityDemoItems,
  getUnifiedOfferings,
  getUnifiedOfferingById,
  calculateUnifiedQuote,
  reserveUnifiedInventory
};