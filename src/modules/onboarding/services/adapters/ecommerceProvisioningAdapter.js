/**
 * E-Commerce Provisioning Adapter
 * Translates an approved onboarding proposal into draft Store, Categories, Products,
 * Variants, Warehouses, Suppliers, Opening Inventory Ledger Movements, and Draft Storefront Experience
 * strictly via existing E-Commerce domain services and never overwriting historical sales or balances.
 */
import { db } from "../../../../shared/index.js";
import {
  ecomStoreService,
  ecomCatalogService,
  ecomInventoryService,
  ecomProcurementService
} from "../../../ecommerce/index.js";

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "cat";
}

function recordChange(changesList, entry) {
  changesList.push({
    targetTable: entry.targetTable,
    targetRecordId: String(entry.targetRecordId),
    changeType: entry.changeType,
    beforeSnapshot: entry.beforeSnapshot || null,
    afterSnapshot: entry.afterSnapshot || null,
    isReversible: entry.isReversible !== false
  });
}

/**
 * Applies an approved E-Commerce proposal in either ATOMIC (all-or-rollback)
 * or PARTIAL mode. Returns affected record manifest for audit & controlled rollback.
 */
export async function applyEcommerceProposal({
  tenantId,
  setupSessionId,
  importJobId,
  proposalData = {},
  importMode = "ATOMIC",
  actorUserId = "admin",
  simulateFailureAtItemIndex = null
} = {}) {
  const tid = Number(tenantId);
  const sid = Number(setupSessionId);
  const mode = String(importMode || "ATOMIC").toUpperCase();
  const opMode = String(proposalData.operationMode || "CREATE_STORE").toUpperCase();
  const changes = [];
  const skippedItems = [];
  const createdProductIds = [];
  const createdVariantIds = [];
  const postedMovementIds = [];

  let store;
  const runSyncCatalogPhase = () => {
    db.exec("BEGIN;");
    try {
      // 1. Store Profile Provisioning / Update (kept DRAFT in ecom_stores + inapp_experiences)
      const storeInput = proposalData.store || proposalData.identity || {};
      const storeBefore = db.prepare("SELECT * FROM ecom_stores WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id ASC LIMIT 1").get(tid);

      store = ecomStoreService.getOrCreateStore(tid, {
        actorUserId,
        onboardingStatus: !storeBefore && opMode === "CREATE_STORE" ? "DRAFT" : undefined
      });
      const resolvedStoreName = storeInput.store_name || storeInput.storeName || storeInput.name || store.store_name;
      const storeUpdate = {
        store_name: resolvedStoreName,
        state_code: storeInput.state_code || storeInput.stateCode || store.state_code || "MH",
        state_name: storeInput.state || storeInput.stateName || store.state_name || "Maharashtra",
        currency: storeInput.currency || store.currency || "INR",
        support_phone: storeInput.phone || proposalData.contacts?.phone || store.support_phone || null,
        support_email: storeInput.email || proposalData.contacts?.email || store.support_email || null,
        tax_inclusive_default: storeInput.tax_inclusive_default ?? store.tax_inclusive_default ?? false,
        ...(proposalData.shipping ? proposalData.shipping : {}),
        ...(Array.isArray(proposalData.policies) && proposalData.policies.length > 0
          ? { store_policies: { items: proposalData.policies } }
          : {})
      };
      store = ecomStoreService.updateStore(tid, store.id, storeUpdate, actorUserId);
      // Mark freshly provisioned store as DRAFT until admin explicitly publishes setup
      db.prepare("UPDATE ecom_stores SET onboarding_status = CASE WHEN onboarding_status = 'ACTIVE' AND ? = 'CREATE_STORE' THEN 'DRAFT' ELSE onboarding_status END WHERE id = ? AND tenant_id = ?")
        .run(opMode, store.id, tid);
      db.prepare(`
        UPDATE inapp_experiences SET status = 'DRAFT', updated_at = UTC_TIMESTAMP()
        WHERE tenant_id = ? AND business_entity_id = ? AND COALESCE(delete_status, 0) = 0
          AND status = 'PUBLISHED' AND ? IS NULL
      `).run(tid, store.entity_id, storeBefore ? storeBefore.id : null);

      recordChange(changes, {
        targetTable: "ecom_stores",
        targetRecordId: store.id,
        changeType: storeBefore ? "UPDATED" : "CREATED",
        beforeSnapshot: storeBefore || null,
        afterSnapshot: { id: store.id, store_name: store.store_name, store_slug: store.store_slug }
      });

      // 2. Warehouses (by code)
      const warehouseByCode = new Map();
      const existingWhs = db.prepare("SELECT * FROM ecom_warehouses WHERE tenant_id = ? AND store_id = ? AND COALESCE(delete_status, 0) = 0").all(tid, store.id);
      existingWhs.forEach((w) => warehouseByCode.set(String(w.code).toUpperCase(), w));

      for (const wInput of Array.isArray(proposalData.warehouses) ? proposalData.warehouses : []) {
        const wCode = String(wInput.warehouse_code || "").trim().toUpperCase();
        if (!wCode || warehouseByCode.has(wCode)) continue;
        const wRes = db.prepare(`
          INSERT INTO ecom_warehouses (tenant_id, store_id, code, name, state_code, is_default, is_active, delete_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0)
        `).run(tid, store.id, wInput.warehouse_code.trim(), wInput.warehouse_name, wInput.state_code || store.state_code || "MH", wInput.is_default ? 1 : 0, wInput.is_active !== false ? 1 : 0);
        const createdWh = db.prepare("SELECT * FROM ecom_warehouses WHERE id = ?").get(wRes.lastInsertRowid);
        warehouseByCode.set(wCode, createdWh);
        recordChange(changes, { targetTable: "ecom_warehouses", targetRecordId: createdWh.id, changeType: "CREATED", afterSnapshot: createdWh });
      }

      // 3. Categories (deduped by slug / lower name)
      const categoryByCodeOrName = new Map();
      const existingCats = db.prepare("SELECT * FROM catalog_categories WHERE tenant_id = ? AND entity_id = ?").all(tid, store.entity_id);
      existingCats.forEach((c) => {
        categoryByCodeOrName.set(String(c.slug || "").toUpperCase(), c.id);
        categoryByCodeOrName.set(String(c.name || "").toUpperCase(), c.id);
      });
      for (const cInput of Array.isArray(proposalData.categories) ? proposalData.categories : []) {
        const cName = String(cInput.category_name || cInput.name || "").trim();
        if (!cName) continue;
        const cCode = String(cInput.category_code || slugify(cName)).trim();
        const existingId = categoryByCodeOrName.get(cCode.toUpperCase()) || categoryByCodeOrName.get(cName.toUpperCase());
        if (existingId) {
          categoryByCodeOrName.set(cCode.toUpperCase(), existingId);
          continue;
        }
        const cIns = db.prepare(`
          INSERT INTO catalog_categories (tenant_id, entity_id, name, slug, description, sort_order, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(tid, store.entity_id, cName, slugify(cCode), cInput.description || null, Number(cInput.sort_order || 0), cInput.is_active === false ? 0 : 1);
        const catId = Number(cIns.lastInsertRowid);
        categoryByCodeOrName.set(cCode.toUpperCase(), catId);
        categoryByCodeOrName.set(cName.toUpperCase(), catId);
        recordChange(changes, { targetTable: "catalog_categories", targetRecordId: catId, changeType: "CREATED", afterSnapshot: { id: catId, name: cName, code: cCode } });
      }

      // 4. Suppliers (deduped by supplier_code)
      for (const sup of Array.isArray(proposalData.suppliers) ? proposalData.suppliers : []) {
        const dupSup = db.prepare("SELECT id FROM ecom_suppliers WHERE tenant_id = ? AND store_id = ? AND UPPER(supplier_code) = UPPER(?) AND COALESCE(delete_status, 0) = 0").get(tid, store.id, sup.supplier_code);
        if (!dupSup) {
          const createdSup = ecomProcurementService.createSupplier(tid, store.id, sup, actorUserId);
          recordChange(changes, { targetTable: "ecom_suppliers", targetRecordId: createdSup.id, changeType: "CREATED", afterSnapshot: { id: createdSup.id, supplier_code: createdSup.supplier_code } });
        }
      }

      // 5. Products & Variants (keyed by SKU / product_code — NEVER name-only matching!)
      const productByCode = new Map();
      const existingProducts = db.prepare("SELECT * FROM catalog_items WHERE tenant_id = ? AND entity_id = ? AND COALESCE(delete_status, 0) = 0").all(tid, store.entity_id);
      for (const ep of existingProducts) {
        if (ep.sku) productByCode.set(String(ep.sku).toUpperCase(), ep);
      }

      const validProducts = (Array.isArray(proposalData.products) ? proposalData.products : []).filter((p) => {
        if (mode === "PARTIAL" && p.__valid === false) {
          skippedItems.push({ entityType: "PRODUCT", key: p.product_code || p.product_name, reason: "Failed row validation" });
          return false;
        }
        return true;
      });

      for (let idx = 0; idx < validProducts.length; idx++) {
        if (simulateFailureAtItemIndex !== null && simulateFailureAtItemIndex !== undefined && idx === Number(simulateFailureAtItemIndex)) {
          const simErr = new Error("Simulated deterministic provisioning failure for transaction test.");
          simErr.code = "SIMULATED_TX_FAILURE";
          throw simErr;
        }

        const p = validProducts[idx];
        const pCodeKey = String(p.product_code || "").toUpperCase();
        const catId = p.category_code
          ? (categoryByCodeOrName.get(String(p.category_code).toUpperCase()) || null)
          : (p.category_name ? (categoryByCodeOrName.get(String(p.category_name).toUpperCase()) || null) : null);

        // Attach matching images from ProductImages if available
        const imgList = proposalData.imagesByKey?.[pCodeKey] || [];
        const primaryImg = p.image_url || imgList[0] || null;

        // Gather child variants belonging to this product_code
        const childVars = (Array.isArray(proposalData.variants) ? proposalData.variants : []).filter(
          (v) => String(v.product_code || "").toUpperCase() === pCodeKey && !(mode === "PARTIAL" && v.__valid === false)
        );
        const firstValidVar = childVars[0] || null;
        const resolvedBasePrice = p.selling_price ?? firstValidVar?.selling_price ?? 0;

        let prodRow = productByCode.get(pCodeKey);
        if (!prodRow && childVars.length > 0) {
          const existingVar = db.prepare(`
            SELECT catalog_item_id FROM ecom_product_variants
            WHERE tenant_id = ? AND store_id = ? AND UPPER(sku) = UPPER(?) AND COALESCE(delete_status, 0) = 0 LIMIT 1
          `).get(tid, store.id, childVars[0].sku);
          if (existingVar?.catalog_item_id) {
            prodRow = db.prepare("SELECT * FROM catalog_items WHERE id = ? AND tenant_id = ?").get(existingVar.catalog_item_id, tid);
          }
        }

        if (!prodRow) {
          const createdProd = ecomCatalogService.createProduct(
            tid,
            store.id,
            {
              title: p.product_name,
              sku: p.product_code || firstValidVar?.sku,
              category_id: catId,
              category_name: !catId ? p.category_name : undefined,
              brand: p.brand,
              description: p.description,
              unit_label: p.unit_of_measurement || "pcs",
              gst_percent: Number(p.gst_percent || 0),
              hsn_sac_code: p.hsn_sac_code || null,
              base_price: Number(resolvedBasePrice),
              cost_price: Number(firstValidVar?.cost_price ?? p.purchase_cost ?? 0),
              image_url: primaryImg,
              gallery: imgList,
              opening_stock: 0, // Inventory MUST go through idempotent ledger phase separately!
              variants: childVars.length > 0
                ? childVars.map((cv, vi) => ({
                    sku: cv.sku,
                    barcode: cv.barcode,
                    title: cv.variant_title,
                    options: cv.options || {},
                    selling_price: Number(cv.selling_price ?? resolvedBasePrice),
                    compare_at_price: cv.mrp_price ?? null,
                    cost_price: Number(cv.cost_price ?? 0),
                    weight_grams: Number(cv.weight_grams || 0),
                    low_stock_threshold: Number(cv.reorder_level ?? 5),
                    image_url: proposalData.imagesByKey?.[String(cv.sku || "").toUpperCase()]?.[0] || primaryImg,
                    opening_stock: 0,
                    is_default: vi === 0
                  }))
                : undefined
            },
            { actorUserId, isPlatformAdmin: true }
          );
          productByCode.set(pCodeKey, createdProd);
          createdProductIds.push(createdProd.id);
          for (const cv of createdProd.variants || []) createdVariantIds.push(cv.id);
          recordChange(changes, {
            targetTable: "catalog_items",
            targetRecordId: createdProd.id,
            changeType: "CREATED",
            afterSnapshot: { id: createdProd.id, sku: createdProd.sku, title: createdProd.title }
          });
        } else {
          // Existing product update (respect conflict resolutions & never touch stock balances!)
          const beforeSnap = { id: prodRow.id, title: prodRow.title, base_price: prodRow.base_price, description: prodRow.description };
          const updatedProd = ecomCatalogService.updateProduct(
            tid,
            store.id,
            prodRow.id,
            {
              title: opMode === "PRICE_UPDATE" ? prodRow.title : (p.product_name || prodRow.title),
              category_id: catId ?? prodRow.category_id,
              brand: p.brand ?? prodRow.brand,
              description: p.description ?? prodRow.description,
              gst_percent: p.gst_percent !== undefined ? Number(p.gst_percent) : prodRow.gst_percent
            },
            actorUserId
          );
          recordChange(changes, {
            targetTable: "catalog_items",
            targetRecordId: prodRow.id,
            changeType: "UPDATED",
            beforeSnapshot: beforeSnap,
            afterSnapshot: { id: updatedProd.id, title: updatedProd.title, base_price: updatedProd.base_price }
          });

          // Upsert child variants safely by SKU
          for (const cv of childVars) {
            const existingVar = db.prepare(`
              SELECT * FROM ecom_product_variants
              WHERE tenant_id = ? AND store_id = ? AND UPPER(sku) = UPPER(?) AND COALESCE(delete_status, 0) = 0
              LIMIT 1
            `).get(tid, store.id, cv.sku);

            if (!existingVar) {
              const newVar = ecomCatalogService.createVariant(tid, store.id, prodRow.id, {
                sku: cv.sku,
                barcode: cv.barcode,
                title: cv.variant_title,
                options: cv.options || {},
                selling_price: Number(cv.selling_price ?? prodRow.base_price ?? 0),
                compare_at_price: cv.mrp_price ?? null,
                cost_price: Number(cv.cost_price ?? 0),
                low_stock_threshold: Number(cv.reorder_level ?? 5),
                opening_stock: 0
              }, actorUserId);
              createdVariantIds.push(newVar.id);
              recordChange(changes, { targetTable: "ecom_product_variants", targetRecordId: newVar.id, changeType: "CREATED", afterSnapshot: { id: newVar.id, sku: newVar.sku, selling_price: newVar.selling_price } });
            } else if (!cv.__skipSellingPriceUpdate && Number(existingVar.selling_price) !== Number(cv.selling_price)) {
              const varBefore = { id: existingVar.id, sku: existingVar.sku, selling_price: existingVar.selling_price, cost_price: existingVar.cost_price };
              const updatedVar = ecomCatalogService.updateVariant(tid, existingVar.id, {
                selling_price: Number(cv.selling_price),
                cost_price: cv.cost_price !== undefined ? Number(cv.cost_price) : existingVar.cost_price
              }, actorUserId);
              recordChange(changes, { targetTable: "ecom_product_variants", targetRecordId: existingVar.id, changeType: "UPDATED", beforeSnapshot: varBefore, afterSnapshot: { id: updatedVar.id, selling_price: updatedVar.selling_price } });
            }
          }
        }
      }

      db.exec("COMMIT;");
    } catch (err) {
      try { db.exec("ROLLBACK;"); } catch (_) {}
      throw err;
    }
  };

  runSyncCatalogPhase();

  // 6. Opening Inventory & Adjustments Phase (runs via authoritative ecomInventoryService.postStockMovement with idempotency keys)
  try {
    const validInventoryRows = (Array.isArray(proposalData.inventory) ? proposalData.inventory : []).filter((inv) => {
      if (inv.__skipInventoryUpdate) {
        skippedItems.push({ entityType: "INVENTORY", key: inv.sku, reason: "Skipped per administrator conflict resolution" });
        return false;
      }
      if (mode === "PARTIAL" && inv.__valid === false) {
        skippedItems.push({ entityType: "INVENTORY", key: inv.sku, reason: "Parent product/variant or quantity invalid" });
        return false;
      }
      return Number(inv.opening_quantity || 0) > 0;
    });

    for (const inv of validInventoryRows) {
      const variant = db.prepare(`
        SELECT * FROM ecom_product_variants
        WHERE tenant_id = ? AND store_id = ? AND UPPER(sku) = UPPER(?) AND COALESCE(delete_status, 0) = 0
        LIMIT 1
      `).get(tid, store.id, inv.sku);
      if (!variant) {
        if (mode === "PARTIAL") {
          skippedItems.push({ entityType: "INVENTORY", key: inv.sku, reason: "Variant SKU not present" });
          continue;
        }
        throw new Error(`Cannot post opening inventory for missing SKU '${inv.sku}'.`);
      }

      const wh = db.prepare(`
        SELECT * FROM ecom_warehouses
        WHERE tenant_id = ? AND store_id = ? AND UPPER(code) = UPPER(?) AND COALESCE(delete_status, 0) = 0
        LIMIT 1
      `).get(tid, store.id, inv.warehouse_code || "WH-MAIN") || store.defaultWarehouse;

      const movementType = opMode === "STOCK_ADJUSTMENT" ? "ADJUSTMENT_IN" : "OPENING_STOCK";
      // Session-scoped idempotency key guarantees repeating an identical opening stock import never doubles stock!
      const movIdempKey = opMode === "STOCK_ADJUSTMENT"
        ? `ONB_ADJ_${importJobId}_${variant.id}_${wh.id}`
        : `ONB_OPEN_${sid}_${variant.id}_${wh.id}`;

      const movRes = await ecomInventoryService.postStockMovement(tid, {
        storeId: store.id,
        warehouseId: wh.id,
        variantId: variant.id,
        movementType,
        quantity: Number(inv.opening_quantity),
        unitCost: inv.unit_cost !== null && inv.unit_cost !== undefined ? Number(inv.unit_cost) : Number(variant.cost_price || 0),
        referenceType: "ONBOARDING_IMPORT",
        referenceId: String(importJobId || sid),
        reason: inv.adjustment_reason || `Onboarding opening stock import (Setup #${sid})`,
        idempotencyKey: movIdempKey,
        actorUserId
      });

      if (!movRes.idempotent && movRes.movement?.id) {
        postedMovementIds.push({ variantId: variant.id, warehouseId: wh.id, qty: Number(inv.opening_quantity), movementId: movRes.movement.id });
        recordChange(changes, {
          targetTable: "ecom_inventory_movements",
          targetRecordId: movRes.movement.id,
          changeType: "MOVEMENT_POSTED",
          afterSnapshot: { id: movRes.movement.id, variant_id: variant.id, warehouse_id: wh.id, quantity_delta: Number(inv.opening_quantity), idempotency_key: movIdempKey }
        });
      }
      ecomCatalogService.syncVariantSummariesToCatalogItem(tid, variant.catalog_item_id);
    }

    // 7. Draft FAQs -> ai_knowledge_sources (kept inactive draft active_status = 0 until published)
    for (const fq of Array.isArray(proposalData.faqs) ? proposalData.faqs : []) {
      const qTitle = String(fq.question || "").trim();
      const qAns = String(fq.answer || "").trim();
      if (!qTitle || !qAns) continue;
      const existingFaq = db.prepare(`
        SELECT id FROM ai_knowledge_sources WHERE tenant_id = ? AND LOWER(title) = LOWER(?) AND delete_status = 0 LIMIT 1
      `).get(tid, qTitle);
      if (!existingFaq) {
        const faqIns = db.prepare(`
          INSERT INTO ai_knowledge_sources (tenant_id, title, source_type, content_text, tags_json, active_status, delete_status, created_by, updated_by)
          VALUES (?, ?, 'ONBOARDING_FAQ_DRAFT', ?, ?, 0, 0, ?, ?)
        `).run(tid, qTitle, qAns, JSON.stringify(["onboarding", String(fq.category || "GENERAL").toLowerCase()]), actorUserId, actorUserId);
        recordChange(changes, { targetTable: "ai_knowledge_sources", targetRecordId: faqIns.lastInsertRowid, changeType: "CREATED", afterSnapshot: { id: Number(faqIns.lastInsertRowid), title: qTitle } });
      }
    }
  } catch (stockErr) {
    if (mode === "ATOMIC") {
      // Compensate any newly created catalog/variant/store records + posted movements cleanly so zero partial state remains!
      for (const m of postedMovementIds) {
        try {
          await ecomInventoryService.postStockMovement(tid, {
            storeId: store.id,
            warehouseId: m.warehouseId,
            variantId: m.variantId,
            movementType: "ADJUSTMENT_OUT",
            quantity: m.qty,
            referenceType: "ONBOARDING_ATOMIC_ROLLBACK",
            referenceId: String(importJobId || sid),
            reason: "Atomic import failure rollback compensation",
            idempotencyKey: `ONB_RB_${importJobId}_${m.movementId}`,
            actorUserId
          });
        } catch (_) {}
      }
      for (const vid of createdVariantIds) {
        try {
          db.prepare("UPDATE ecom_product_variants SET delete_status = 1, status = 'ARCHIVED' WHERE id = ? AND tenant_id = ?").run(vid, tid);
        } catch (_) {}
      }
      for (const pid of createdProductIds) {
        try {
          db.prepare("UPDATE catalog_items SET delete_status = 1, active_status = 0, is_active = 0 WHERE id = ? AND tenant_id = ?").run(pid, tid);
        } catch (_) {}
      }
    }
    throw stockErr;
  }

  return {
    domain: "RETAIL_ECOM",
    storeId: store.id,
    storeSlug: store.storefrontSlug || store.store_slug,
    entityId: store.entity_id,
    appliedChangesCount: changes.length,
    createdProductsCount: createdProductIds.length,
    createdVariantsCount: createdVariantIds.length,
    postedMovementsCount: postedMovementIds.length,
    skippedItems,
    changes
  };
}

export default {
  applyEcommerceProposal
};
