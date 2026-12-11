import { db } from "../../../shared/index.js";
import { assertModuleEntitled } from "../../../shared/index.js";

function slugify(text) {
  let clean = String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  const doubled = clean.match(/^([a-z0-9]{5,})-?\1$/);
  if (doubled) clean = doubled[1];
  return clean;
}

function parseJsonSafe(raw, fallback = null) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function hydrateStore(row) {
  if (!row) return null;
  const storefrontTheme = parseJsonSafe(row.storefront_theme_json, {});
  const brandColor = row.brand_color || storefrontTheme?.primaryColor || "#0F766E";
  const logoUrl = row.logo_url || storefrontTheme?.logoUrl || null;
  const bannerUrl = row.banner_url || storefrontTheme?.coverImageUrl || null;
  return {
    ...row,
    brand_color: brandColor,
    logo_url: logoUrl,
    banner_url: bannerUrl,
    storefrontSlug: row.storefront_slug || row.store_slug || row.store_slug,
    address: parseJsonSafe(row.address_json, {}),
    storePolicies: parseJsonSafe(row.store_policies_json, {}),
    deliveryZones: parseJsonSafe(row.delivery_zones_json, []),
    storefrontTheme: {
      ...storefrontTheme,
      primaryColor: brandColor,
      logoUrl,
      coverImageUrl: bannerUrl
    },
    tax_inclusive_default: Number(row.tax_inclusive_default || 0) === 1,
    allow_cod: Number(row.allow_cod ?? 1) === 1,
    allow_store_pickup: Number(row.allow_store_pickup ?? 1) === 1,
    allow_backorder_default: Number(row.allow_backorder_default || 0) === 1,
    is_active: Number(row.is_active ?? 1) === 1
  };
}

/**
 * Ensures every retail/ecommerce store has a live, PUBLISHED inapp_experiences record
 * synced with its store_slug, branding, and checkout settings so Open Storefront never 404s.
 */
function syncStorefrontExperience(tenantId = 1, storeRow, actorUserId = "system", options = {}) {
  if (!storeRow) return null;
  const numericTenantId = Number(tenantId) || 1;
  const hydrated = storeRow.storefrontTheme ? storeRow : hydrateStore(storeRow);
  const desiredSlug = slugify(hydrated.store_slug || hydrated.store_name || `store-${numericTenantId}`) || `store-${numericTenantId}`;
  const requestedDraft =
    String(options?.initialStatus || "").toUpperCase() === "DRAFT" ||
    String(storeRow?.onboarding_status || "").toUpperCase() === "DRAFT";

  try {
    let existingExp = null;
    if (hydrated.entity_id) {
      existingExp = db.prepare(`
        SELECT * FROM inapp_experiences
        WHERE tenant_id = ? AND business_entity_id = ?
          AND UPPER(domain_type) IN ('RETAIL_ECOM', 'B2B_WHOLESALE', 'RETAIL', 'ECOMMERCE')
          AND COALESCE(delete_status, 0) = 0
        ORDER BY id ASC LIMIT 1
      `).get(numericTenantId, hydrated.entity_id);
    }
    if (!existingExp) {
      existingExp = db.prepare(`
        SELECT * FROM inapp_experiences
        WHERE tenant_id = ? AND slug = ? AND COALESCE(delete_status, 0) = 0
        LIMIT 1
      `).get(numericTenantId, desiredSlug);
    }

    // Resolve slug conflict with another experience owned by someone else
    let finalSlug = desiredSlug;
    const conflict = db.prepare(`
      SELECT id FROM inapp_experiences
      WHERE slug = ? AND id != ? AND COALESCE(delete_status, 0) = 0
      LIMIT 1
    `).get(finalSlug, existingExp?.id || 0);
    if (conflict) {
      finalSlug = `${desiredSlug}-${numericTenantId}`.slice(0, 120);
    }

    const existingTheme = parseJsonSafe(existingExp?.theme_json, {});
    const existingFeatures = parseJsonSafe(existingExp?.features_json, {});
    const themeObj = {
      ...existingTheme,
      ...(hydrated.storefrontTheme || {}),
      primaryColor: hydrated.brand_color || existingTheme?.primaryColor || "#0F766E",
      secondaryColor: existingTheme?.secondaryColor || "#F8FAFC",
      accentColor: existingTheme?.accentColor || "#14B8A6",
      borderRadius: existingTheme?.borderRadius || "14px",
      ...(hydrated.logo_url ? { logoUrl: hydrated.logo_url } : {}),
      ...(hydrated.banner_url ? { coverImageUrl: hydrated.banner_url } : {})
    };
    const featuresObj = {
      ...existingFeatures,
      enableCart: true,
      enableCoupons: true,
      enableCod: hydrated.allow_cod !== false,
      allowStorePickup: hydrated.allow_store_pickup !== false,
      flatShippingFee: Number(hydrated.flat_shipping_fee || 0),
      freeShippingThreshold: hydrated.free_shipping_threshold ?? null,
      codFee: Number(hydrated.cod_fee || 0),
      taxInclusiveDefault: Boolean(hydrated.tax_inclusive_default),
      enableGuestCheckout: true
    };

    if (existingExp) {
      const nextExpStatus = requestedDraft && existingExp.status !== "PUBLISHED"
        ? "DRAFT"
        : (requestedDraft ? "DRAFT" : "PUBLISHED");
      db.prepare(`
        UPDATE inapp_experiences
        SET slug = ?,
            name = ?,
            domain_type = 'RETAIL_ECOM',
            business_entity_id = COALESCE(business_entity_id, ?),
            entry_screen_key = CASE WHEN entry_screen_key IS NULL OR entry_screen_key = '' THEN 'explore' ELSE entry_screen_key END,
            theme_json = ?,
            features_json = ?,
            status = ?,
            active_status = 1,
            delete_status = 0,
            updated_by = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        finalSlug,
        hydrated.store_name || existingExp.name || "Online Store",
        hydrated.entity_id || null,
        JSON.stringify(themeObj),
        JSON.stringify(featuresObj),
        nextExpStatus,
        String(actorUserId || "system"),
        existingExp.id
      );
      if (hydrated.id) {
        try {
          db.prepare("UPDATE ecom_stores SET storefront_experience_id = ? WHERE id = ? AND tenant_id = ?").run(existingExp.id, hydrated.id, numericTenantId);
        } catch (_) {}
      }
      return db.prepare("SELECT * FROM inapp_experiences WHERE id = ?").get(existingExp.id);
    }

    const createExpStatus = requestedDraft ? "DRAFT" : "PUBLISHED";
    const insExp = db.prepare(`
      INSERT INTO inapp_experiences (
        tenant_id, slug, name, domain_type, studio_mode, goal_type,
        business_entity_id, entry_screen_key, theme_json, features_json,
        status, active_status, delete_status, created_by, updated_by
      ) VALUES (?, ?, ?, 'RETAIL_ECOM', 'GUIDED', 'ORDER_CHECKOUT', ?, 'explore', ?, ?, ?, 1, 0, ?, ?)
    `).run(
      numericTenantId,
      finalSlug,
      hydrated.store_name || "Online Store",
      hydrated.entity_id || null,
      JSON.stringify(themeObj),
      JSON.stringify(featuresObj),
      createExpStatus,
      String(actorUserId || "system"),
      String(actorUserId || "system")
    );
    const createdExp = db.prepare("SELECT * FROM inapp_experiences WHERE id = ?").get(insExp.lastInsertRowid);
    if (createdExp?.id && hydrated.id) {
      try {
        db.prepare("UPDATE ecom_stores SET storefront_experience_id = ? WHERE id = ? AND tenant_id = ?").run(createdExp.id, hydrated.id, numericTenantId);
      } catch (_) {}
    }
    if (createdExp?.id) {
      try {
        const scrCount = db.prepare("SELECT COUNT(*) as c FROM inapp_screens WHERE experience_id = ? AND delete_status = 0").get(createdExp.id)?.c || 0;
        if (Number(scrCount) === 0) {
          db.prepare(`
            INSERT INTO inapp_screens (
              tenant_id, experience_id, screen_key, title, subtitle, screen_type,
              display_order, config_json, navigation_rules_json, active_status, delete_status, created_by, updated_by
            ) VALUES (?, ?, 'explore', ?, 'Browse catalog & place your order', 'CATALOG_EXPLORER', 1, '{}', '{}', 1, 0, ?, ?)
          `).run(numericTenantId, createdExp.id, hydrated.store_name || "Shop Catalog", String(actorUserId || "system"), String(actorUserId || "system"));
        }
      } catch (_) {}
    }
    return createdExp;
  } catch (err) {
    console.warn("[syncStorefrontExperience]", err?.message || err);
    return null;
  }
}

function ensureDefaultWarehouse(tenantId, storeId, stateCode = "MH") {
  const numericTenantId = Number(tenantId) || 1;
  let wh = db.prepare(`
    SELECT * FROM ecom_warehouses
    WHERE tenant_id = ? AND store_id = ? AND COALESCE(delete_status, 0) = 0
    ORDER BY is_default DESC, priority_order ASC, id ASC LIMIT 1
  `).get(numericTenantId, storeId);

  if (!wh) {
    const res = db.prepare(`
      INSERT INTO ecom_warehouses (tenant_id, store_id, code, name, state_code, is_default, priority_order, is_active, delete_status)
      VALUES (?, ?, 'WH-MAIN', 'Main Warehouse', ?, 1, 1, 1, 0)
    `).run(numericTenantId, storeId, stateCode || "MH");
    wh = db.prepare("SELECT * FROM ecom_warehouses WHERE id = ?").get(res.lastInsertRowid);
  }
  return wh;
}

/**
 * Resolves the tenant's primary E-Commerce Store (or by storeId / entityId),
 * auto-provisioning one from business_entities if a RETAIL_ECOM/B2B entity exists.
 */
function getOrCreateStore(tenantId = 1, { storeId = null, entityId = null, actorUserId = "system", onboardingStatus = null } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const requestedInitialStatus = String(onboardingStatus || "").toUpperCase() === "DRAFT" ? "DRAFT" : null;

  if (storeId) {
    const row = db.prepare(`
      SELECT * FROM ecom_stores
      WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
    `).get(storeId, numericTenantId);
    if (!row) {
      const err = new Error("Store not found.");
      err.statusCode = 404;
      throw err;
    }
    const wh = ensureDefaultWarehouse(numericTenantId, row.id, row.state_code);
    const syncedExp = syncStorefrontExperience(numericTenantId, row, actorUserId);
    const hydrated = hydrateStore(row);
    const storefrontSlug = syncedExp?.slug || hydrated.store_slug;
    return { ...hydrated, storefrontSlug, defaultWarehouse: wh };
  }

  let existing = null;
  if (entityId) {
    existing = db.prepare(`
      SELECT * FROM ecom_stores
      WHERE entity_id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
      LIMIT 1
    `).get(entityId, numericTenantId);
  }
  if (!existing) {
    existing = db.prepare(`
      SELECT * FROM ecom_stores
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
      ORDER BY id ASC LIMIT 1
    `).get(numericTenantId);
  }
  if (existing) {
    const wh = ensureDefaultWarehouse(numericTenantId, existing.id, existing.state_code);
    const syncedExp = syncStorefrontExperience(numericTenantId, existing, actorUserId);
    const hydrated = hydrateStore(existing);
    const storefrontSlug = syncedExp?.slug || hydrated.store_slug;
    return { ...hydrated, storefrontSlug, defaultWarehouse: wh };
  }

  // Locate or create a RETAIL_ECOM business_entity
  let entity = entityId
    ? db.prepare("SELECT * FROM business_entities WHERE id = ? AND tenant_id = ?").get(entityId, numericTenantId)
    : db.prepare(`
        SELECT * FROM business_entities
        WHERE tenant_id = ? AND UPPER(domain) IN ('RETAIL_ECOM', 'B2B_WHOLESALE')
          AND COALESCE(delete_status, 0) = 0
        ORDER BY id ASC LIMIT 1
      `).get(numericTenantId);

  if (!entity) {
    const tenant = db.prepare("SELECT id, name, slug FROM tenants WHERE id = ?").get(numericTenantId);
    const storeName = tenant?.name ? `${tenant.name} Store` : `Store ${numericTenantId}`;
    const entitySlug = `${slugify(storeName) || "store"}-${numericTenantId}-${Date.now().toString().slice(-4)}`;
    const insEnt = db.prepare(`
      INSERT INTO business_entities (
        tenant_id, domain, name, legal_name, slug, phone_e164, city, state, country_code, currency, status, user_id
      ) VALUES (?, 'RETAIL_ECOM', ?, ?, ?, '910000000000', 'Mumbai', 'Maharashtra', 'IN', 'INR', 'ACTIVE', ?)
    `).run(numericTenantId, storeName, storeName, entitySlug, String(actorUserId));
    entity = db.prepare("SELECT * FROM business_entities WHERE id = ?").get(insEnt.lastInsertRowid);
  }

  const baseSlug = slugify(entity.slug || entity.name || `store-${numericTenantId}`) || `store-${numericTenantId}`;
  const conflict = db.prepare("SELECT id FROM ecom_stores WHERE store_slug = ?").get(baseSlug);
  const uniqueSlug = conflict ? `${baseSlug}-${numericTenantId}-${Date.now().toString().slice(-4)}` : baseSlug;

  const insStore = db.prepare(`
    INSERT INTO ecom_stores (
      tenant_id, entity_id, store_slug, store_name, legal_name, gstin, state_code, state_name,
      currency, tax_inclusive_default, allow_cod, cod_fee, allow_store_pickup,
      flat_shipping_fee, free_shipping_threshold, return_window_days, invoice_prefix,
      next_invoice_seq, stock_deduction_stage, costing_method, support_phone, support_email,
      onboarding_status, created_by, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, 'MH', ?, ?, 0, 1, 0, 1, 49, 999, 7, 'INV', 1, 'CONFIRMED', 'MOVING_AVG', ?, ?, ?, ?, ?)
  `).run(
    numericTenantId,
    entity.id,
    uniqueSlug,
    entity.name || "Online Store",
    entity.legal_name || entity.name || "Online Store",
    entity.tax_identifier || null,
    entity.state || "Maharashtra",
    entity.currency || "INR",
    entity.phone_e164 || null,
    entity.email || null,
    requestedInitialStatus || "ACTIVE",
    String(actorUserId),
    String(actorUserId)
  );

  const created = db.prepare("SELECT * FROM ecom_stores WHERE id = ?").get(insStore.lastInsertRowid);
  const wh = ensureDefaultWarehouse(numericTenantId, created.id, created.state_code);
  const syncedExp = syncStorefrontExperience(numericTenantId, created, actorUserId, { initialStatus: requestedInitialStatus || undefined });
  const hydrated = hydrateStore(created);
  return { ...hydrated, storefrontSlug: syncedExp?.slug || hydrated.store_slug, defaultWarehouse: wh };
}

function listStores(tenantId = 1) {
  const numericTenantId = Number(tenantId) || 1;
  const rows = db.prepare(`
    SELECT * FROM ecom_stores
    WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
    ORDER BY id ASC
  `).all(numericTenantId);
  return rows.map(hydrateStore);
}

function updateStore(tenantId = 1, storeId, data = {}, actorUserId = "system") {
  const store = getOrCreateStore(tenantId, { storeId, actorUserId });
  const numericTenantId = Number(tenantId) || 1;

  const nextStage = data.stock_deduction_stage
    ? String(data.stock_deduction_stage).toUpperCase()
    : store.stock_deduction_stage;
  if (!["CONFIRMED", "PACKED", "SHIPPED"].includes(nextStage)) {
    const err = new Error("stock_deduction_stage must be CONFIRMED, PACKED, or SHIPPED.");
    err.statusCode = 400;
    throw err;
  }

  let nextStoreSlug = store.store_slug;
  if (data.store_slug !== undefined && data.store_slug !== null) {
    const normalized = slugify(data.store_slug);
    if (!normalized || normalized.length < 3) {
      const err = new Error("Storefront URL slug must be at least 3 alphanumeric characters.");
      err.statusCode = 400;
      throw err;
    }
    const slugConflict = db.prepare(`
      SELECT id FROM ecom_stores
      WHERE store_slug = ? AND id != ? AND COALESCE(delete_status, 0) = 0
      LIMIT 1
    `).get(normalized, store.id);
    if (slugConflict) {
      const err = new Error(`Storefront slug "${normalized}" is already in use by another store.`);
      err.statusCode = 409;
      throw err;
    }
    const expConflict = db.prepare(`
      SELECT id FROM inapp_experiences
      WHERE slug = ? AND tenant_id != ? AND COALESCE(delete_status, 0) = 0
      LIMIT 1
    `).get(normalized, numericTenantId);
    if (expConflict) {
      const err = new Error(`Storefront URL "/x/${normalized}" is already reserved by another workspace.`);
      err.statusCode = 409;
      throw err;
    }
    nextStoreSlug = normalized;
  }

  const nextBrandColor = String(data.brand_color ?? data.storefrontTheme?.primaryColor ?? store.brand_color ?? "#0F766E").trim() || "#0F766E";
  const nextLogoUrl = data.logo_url !== undefined ? (String(data.logo_url || "").trim() || null) : (data.storefrontTheme?.logoUrl !== undefined ? (data.storefrontTheme.logoUrl || null) : store.logo_url);
  const nextBannerUrl = data.banner_url !== undefined ? (String(data.banner_url || "").trim() || null) : (data.storefrontTheme?.coverImageUrl !== undefined ? (data.storefrontTheme.coverImageUrl || null) : store.banner_url);
  const mergedTheme = {
    ...(store.storefrontTheme || {}),
    ...(data.storefrontTheme || {}),
    primaryColor: nextBrandColor,
    ...(nextLogoUrl !== undefined ? { logoUrl: nextLogoUrl } : {}),
    ...(nextBannerUrl !== undefined ? { coverImageUrl: nextBannerUrl } : {})
  };

  db.prepare(`
    UPDATE ecom_stores
    SET store_slug = ?,
        store_name = ?,
        legal_name = ?,
        gstin = ?,
        state_code = ?,
        state_name = ?,
        currency = ?,
        tax_inclusive_default = ?,
        allow_cod = ?,
        cod_fee = ?,
        cod_max_amount = ?,
        allow_store_pickup = ?,
        flat_shipping_fee = ?,
        free_shipping_threshold = ?,
        return_window_days = ?,
        invoice_prefix = ?,
        stock_deduction_stage = ?,
        costing_method = ?,
        allow_backorder_default = ?,
        low_stock_threshold_default = ?,
        support_phone = ?,
        support_email = ?,
        logo_url = ?,
        banner_url = ?,
        brand_color = ?,
        address_json = ?,
        store_policies_json = ?,
        delivery_zones_json = ?,
        storefront_theme_json = ?,
        updated_by = ?
    WHERE id = ? AND tenant_id = ?
  `).run(
    nextStoreSlug,
    data.store_name ?? store.store_name,
    data.legal_name ?? store.legal_name,
    data.gstin !== undefined ? data.gstin : store.gstin,
    data.state_code ? String(data.state_code).toUpperCase().trim() : store.state_code,
    data.state_name ?? store.state_name,
    data.currency ?? store.currency,
    data.tax_inclusive_default !== undefined ? (data.tax_inclusive_default ? 1 : 0) : (store.tax_inclusive_default ? 1 : 0),
    data.allow_cod !== undefined ? (data.allow_cod ? 1 : 0) : (store.allow_cod ? 1 : 0),
    data.cod_fee !== undefined ? Number(data.cod_fee || 0) : Number(store.cod_fee || 0),
    data.cod_max_amount !== undefined ? (data.cod_max_amount === null ? null : Number(data.cod_max_amount)) : store.cod_max_amount,
    data.allow_store_pickup !== undefined ? (data.allow_store_pickup ? 1 : 0) : (store.allow_store_pickup ? 1 : 0),
    data.flat_shipping_fee !== undefined ? Number(data.flat_shipping_fee || 0) : Number(store.flat_shipping_fee || 0),
    data.free_shipping_threshold !== undefined ? (data.free_shipping_threshold === null ? null : Number(data.free_shipping_threshold)) : store.free_shipping_threshold,
    data.return_window_days !== undefined ? Math.max(0, Number(data.return_window_days || 0)) : store.return_window_days,
    data.invoice_prefix ?? store.invoice_prefix,
    nextStage,
    data.costing_method ? String(data.costing_method).toUpperCase() : store.costing_method,
    data.allow_backorder_default !== undefined ? (data.allow_backorder_default ? 1 : 0) : (store.allow_backorder_default ? 1 : 0),
    data.low_stock_threshold_default !== undefined ? Math.max(0, Number(data.low_stock_threshold_default || 5)) : store.low_stock_threshold_default,
    data.support_phone !== undefined ? data.support_phone : store.support_phone,
    data.support_email !== undefined ? data.support_email : store.support_email,
    nextLogoUrl,
    nextBannerUrl,
    nextBrandColor,
    JSON.stringify(data.address ?? store.address ?? {}),
    JSON.stringify(data.storePolicies ?? store.storePolicies ?? {}),
    JSON.stringify(data.deliveryZones ?? store.deliveryZones ?? []),
    JSON.stringify(mergedTheme),
    String(actorUserId),
    store.id,
    numericTenantId
  );

  // Sync core merchant branding back to linked business_entity cleanly
  try {
    db.prepare(`
      UPDATE business_entities
      SET name = ?, legal_name = ?, tax_identifier = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND tenant_id = ?
    `).run(
      data.store_name ?? store.store_name,
      data.legal_name ?? store.legal_name,
      data.gstin !== undefined ? data.gstin : store.gstin,
      store.entity_id,
      numericTenantId
    );
  } catch (_) {}

  return getOrCreateStore(numericTenantId, { storeId: store.id, actorUserId });
}

/**
 * Warehouse & Bin Location Management
 */
function listWarehouses(tenantId = 1, storeId = null) {
  const store = getOrCreateStore(tenantId, { storeId });
  const warehouses = db.prepare(`
    SELECT * FROM ecom_warehouses
    WHERE tenant_id = ? AND store_id = ? AND COALESCE(delete_status, 0) = 0
    ORDER BY is_default DESC, priority_order ASC, id ASC
  `).all(Number(tenantId) || 1, store.id);

  const bins = db.prepare(`
    SELECT * FROM ecom_stock_locations
    WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
    ORDER BY bin_code ASC
  `).all(Number(tenantId) || 1);

  return warehouses.map((wh) => ({
    ...wh,
    address: parseJsonSafe(wh.address_json, {}),
    is_default: Number(wh.is_default || 0) === 1,
    is_active: Number(wh.is_active ?? 1) === 1,
    bins: bins.filter((b) => Number(b.warehouse_id) === Number(wh.id))
  }));
}

function createWarehouse(tenantId = 1, storeId, data = {}, { isPlatformAdmin = false } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });

  const ent = assertModuleEntitled(numericTenantId, "ecom_inventory", { isPlatformAdmin });
  const maxWh = ent.modules?.ecom_inventory?.quotaLimit;
  if (maxWh !== null && maxWh !== undefined) {
    const currentCount = db.prepare(`
      SELECT COUNT(*) AS cnt FROM ecom_warehouses
      WHERE tenant_id = ? AND store_id = ? AND COALESCE(delete_status, 0) = 0
    `).get(numericTenantId, store.id)?.cnt || 0;
    if (Number(currentCount) >= Number(maxWh)) {
      const err = new Error(`Warehouse limit (${maxWh}) reached on ${ent.planCode} plan.`);
      err.statusCode = 403;
      err.code = "WAREHOUSE_QUOTA_REACHED";
      throw err;
    }
  }

  const name = String(data.name || "").trim();
  const code = String(data.code || slugify(name).toUpperCase().replace(/-/g, "_")).trim().slice(0, 48);
  if (!name || !code) {
    const err = new Error("Warehouse name and code are required.");
    err.statusCode = 400;
    throw err;
  }

  if (data.is_default) {
    db.prepare("UPDATE ecom_warehouses SET is_default = 0 WHERE tenant_id = ? AND store_id = ?")
      .run(numericTenantId, store.id);
  }

  const res = db.prepare(`
    INSERT INTO ecom_warehouses (
      tenant_id, store_id, master_location_id, code, name, state_code, address_json,
      is_default, priority_order, is_active, delete_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)
  `).run(
    numericTenantId,
    store.id,
    data.master_location_id || null,
    code,
    name,
    String(data.state_code || store.state_code || "MH").toUpperCase(),
    JSON.stringify(data.address || {}),
    data.is_default ? 1 : 0,
    Number(data.priority_order || 10)
  );

  return db.prepare("SELECT * FROM ecom_warehouses WHERE id = ?").get(res.lastInsertRowid);
}

function createStockLocationBin(tenantId = 1, warehouseId, { binCode, label = "" } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const wh = db.prepare(`
    SELECT * FROM ecom_warehouses WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
  `).get(warehouseId, numericTenantId);
  if (!wh) {
    const err = new Error("Warehouse not found.");
    err.statusCode = 404;
    throw err;
  }
  const cleanCode = String(binCode || "").trim().toUpperCase().slice(0, 64);
  if (!cleanCode) {
    const err = new Error("Bin code is required.");
    err.statusCode = 400;
    throw err;
  }
  const res = db.prepare(`
    INSERT INTO ecom_stock_locations (tenant_id, warehouse_id, bin_code, label, is_active, delete_status)
    VALUES (?, ?, ?, ?, 1, 0)
  `).run(numericTenantId, wh.id, cleanCode, label || cleanCode);
  return db.prepare("SELECT * FROM ecom_stock_locations WHERE id = ?").get(res.lastInsertRowid);
}

/**
 * Store Attribute Definitions (Size, Color, Fabric, Weight, Storage, Flavor, etc.)
 */
function listAttributes(tenantId = 1, storeId = null) {
  const store = getOrCreateStore(tenantId, { storeId });
  const rows = db.prepare(`
    SELECT * FROM ecom_attribute_definitions
    WHERE tenant_id = ? AND store_id = ? AND COALESCE(delete_status, 0) = 0
    ORDER BY sort_order ASC, id ASC
  `).all(Number(tenantId) || 1, store.id);
  return rows.map((r) => ({
    ...r,
    options: parseJsonSafe(r.options_json, [])
  }));
}

function upsertAttribute(tenantId = 1, storeId, data = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const store = getOrCreateStore(numericTenantId, { storeId });
  const name = String(data.name || "").trim();
  const code = String(data.code || slugify(name).replace(/-/g, "_")).toLowerCase().slice(0, 64);
  if (!name || !code) {
    const err = new Error("Attribute name and code are required.");
    err.statusCode = 400;
    throw err;
  }
  const options = Array.isArray(data.options) ? data.options : [];
  db.prepare(`
    INSERT INTO ecom_attribute_definitions (tenant_id, store_id, code, name, input_type, options_json, is_filterable, sort_order, delete_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    ON DUPLICATE KEY UPDATE
      name = VALUES(name),
      input_type = VALUES(input_type),
      options_json = VALUES(options_json),
      is_filterable = VALUES(is_filterable),
      sort_order = VALUES(sort_order),
      delete_status = 0
  `).run(
    numericTenantId,
    store.id,
    code,
    name,
    String(data.input_type || "SELECT").toUpperCase(),
    JSON.stringify(options),
    data.is_filterable === false ? 0 : 1,
    Number(data.sort_order || 0)
  );
  return listAttributes(numericTenantId, store.id).find((a) => a.code === code);
}

export {
  slugify,
  parseJsonSafe,
  syncStorefrontExperience,
  getOrCreateStore,
  listStores,
  updateStore,
  listWarehouses,
  createWarehouse,
  createStockLocationBin,
  ensureDefaultWarehouse,
  listAttributes,
  upsertAttribute
};

export default {
  slugify,
  parseJsonSafe,
  syncStorefrontExperience,
  getOrCreateStore,
  listStores,
  updateStore,
  listWarehouses,
  createWarehouse,
  createStockLocationBin,
  ensureDefaultWarehouse,
  listAttributes,
  upsertAttribute
};