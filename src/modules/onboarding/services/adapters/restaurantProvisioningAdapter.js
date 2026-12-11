/**
 * Restaurant & Food Provisioning Adapter
 * Provisions DRAFT business entity, menu categories, menu items, pricing/variants,
 * delivery & operating hours metadata, policies, draft AI FAQs, and a DRAFT storefront experience.
 */
import { db } from "../../../../shared/index.js";
import { catalogService } from "../../../studio/index.js";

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

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "menu";
}

export async function applyRestaurantProposal({
  tenantId,
  setupSessionId,
  importJobId,
  proposalData = {},
  importMode = "ATOMIC",
  actorUserId = "admin"
} = {}) {
  void setupSessionId;
  void importJobId;
  const tid = Number(tenantId);
  const mode = String(importMode || "ATOMIC").toUpperCase();
  const changes = [];
  const skippedItems = [];

  const restInfo = proposalData.property || proposalData.identity || {};
  const tenant = db.prepare("SELECT name, primary_contact_phone, primary_contact_email FROM tenants WHERE id = ?").get(tid);

  let entity = db.prepare(`
    SELECT * FROM business_entities
    WHERE tenant_id = ? AND UPPER(domain) = 'RESTAURANT_FOOD' AND COALESCE(delete_status, 0) = 0
    ORDER BY id ASC LIMIT 1
  `).get(tid);

  const restSettings = {
    operatingHours: proposalData.operatingHours || [],
    delivery: proposalData.delivery || null,
    policies: proposalData.policies || [],
    onboardingStatus: "DRAFT"
  };

  if (!entity) {
    entity = catalogService.createEntity(
      {
        domain: "RESTAURANT_FOOD",
        name: restInfo.restaurant_name || restInfo.name || tenant?.name || `Restaurant ${tid}`,
        phone_e164: String(restInfo.phone || proposalData.contacts?.phone || tenant?.primary_contact_phone || "910000000000"),
        email: restInfo.email || proposalData.contacts?.email || tenant?.primary_contact_email || null,
        city: restInfo.city || "Mumbai",
        state: restInfo.state || "Maharashtra",
        currency: restInfo.currency || "INR",
        timezone: restInfo.timezone || "Asia/Kolkata",
        status: "DRAFT",
        settings: restSettings
      },
      tid,
      actorUserId
    );
    recordChange(changes, { targetTable: "business_entities", targetRecordId: entity.id, changeType: "CREATED", afterSnapshot: { id: entity.id, name: entity.name } });
  } else {
    entity = catalogService.updateEntity(entity.id, {
      name: restInfo.restaurant_name || restInfo.name || entity.name,
      settings: restSettings
    });
    recordChange(changes, { targetTable: "business_entities", targetRecordId: entity.id, changeType: "UPDATED", afterSnapshot: { id: entity.id, name: entity.name } });
  }

  // Ensure DRAFT Storefront Experience (never auto-published!)
  let expRow = db.prepare(`
    SELECT * FROM inapp_experiences WHERE tenant_id = ? AND business_entity_id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1
  `).get(tid, entity.id);
  if (!expRow) {
    let baseSlug = slugify(`${entity.name}-menu`);
    if (db.prepare("SELECT id FROM inapp_experiences WHERE slug = ?").get(baseSlug)) {
      baseSlug = `${baseSlug}-${tid}`.slice(0, 120);
    }
    const expIns = db.prepare(`
      INSERT INTO inapp_experiences (
        tenant_id, slug, name, domain_type, studio_mode, goal_type,
        business_entity_id, entry_screen_key, theme_json, features_json,
        status, active_status, delete_status, created_by, updated_by
      ) VALUES (?, ?, ?, 'RESTAURANT_FOOD', 'GUIDED', 'ORDER_CHECKOUT', ?, 'explore', ?, ?, 'DRAFT', 1, 0, ?, ?)
    `).run(tid, baseSlug, entity.name, entity.id, JSON.stringify({ primaryColor: "#EA580C" }), JSON.stringify({ enableCart: true }), String(actorUserId), String(actorUserId));
    expRow = db.prepare("SELECT * FROM inapp_experiences WHERE id = ?").get(expIns.lastInsertRowid);
    recordChange(changes, { targetTable: "inapp_experiences", targetRecordId: expRow.id, changeType: "CREATED", afterSnapshot: { id: expRow.id, slug: expRow.slug, status: "DRAFT" } });
  }

  // Menu Categories
  const catMap = new Map();
  for (const ec of catalogService.getCategories(entity.id)) {
    catMap.set(String(ec.slug || "").toUpperCase(), ec.id);
    catMap.set(String(ec.name || "").toUpperCase(), ec.id);
  }
  for (const mc of Array.isArray(proposalData.menuCategories) ? proposalData.menuCategories : []) {
    const code = String(mc.category_code || mc.category_name).trim();
    const name = String(mc.category_name || mc.category_code).trim();
    if (!name) continue;
    const hit = catMap.get(code.toUpperCase()) || catMap.get(name.toUpperCase());
    if (!hit) {
      const created = catalogService.createCategory(entity.id, { name, slug: slugify(code), sort_order: Number(mc.sort_order || 0) }, tid);
      catMap.set(code.toUpperCase(), created.id);
      catMap.set(name.toUpperCase(), created.id);
      recordChange(changes, { targetTable: "catalog_categories", targetRecordId: created.id, changeType: "CREATED", afterSnapshot: { id: created.id, name } });
    }
  }

  // Menu Items
  const existingItems = db.prepare("SELECT * FROM catalog_items WHERE tenant_id = ? AND entity_id = ? AND COALESCE(delete_status, 0) = 0").all(tid, entity.id);
  const itemBySkuOrTitle = new Map();
  existingItems.forEach((it) => {
    if (it.sku) itemBySkuOrTitle.set(String(it.sku).toUpperCase(), it);
    itemBySkuOrTitle.set(String(it.title || "").toUpperCase(), it);
  });

  let createdItemsCount = 0;
  for (const mi of Array.isArray(proposalData.menuItems) ? proposalData.menuItems : []) {
    if (mode === "PARTIAL" && mi.__valid === false) {
      skippedItems.push({ entityType: "MENU_ITEM", key: mi.item_code || mi.item_name, reason: "Failed row validation" });
      continue;
    }
    const itemCode = String(mi.item_code || "").trim();
    const itemName = String(mi.item_name || "").trim();
    if (!itemName) continue;
    const catId = mi.category_code ? (catMap.get(String(mi.category_code).toUpperCase()) || null) : null;
    const childVariants = (Array.isArray(proposalData.variants) ? proposalData.variants : []).filter(
      (v) => itemCode && String(v.product_code || v.item_code || "").toUpperCase() === itemCode.toUpperCase()
    );

    const existing = (itemCode && itemBySkuOrTitle.get(itemCode.toUpperCase())) || itemBySkuOrTitle.get(itemName.toUpperCase());
    if (!existing) {
      const createdItem = catalogService.createItem(
        entity.id,
        {
          title: itemName,
          sku: itemCode || null,
          category_id: catId,
          item_type: "MENU_ITEM",
          description: mi.description || null,
          dietary_flag: mi.dietary_flag || "NONE",
          prep_time_minutes: Number(mi.prep_time_minutes || 15),
          base_price: Number(mi.selling_price ?? 0),
          gst_percent: Number(mi.gst_percent || 5),
          pricing_mode: "PER_UNIT_MOQ",
          unit_label: "plate",
          variants: childVariants.map((cv) => ({
            title: cv.variant_title,
            sku: cv.variant_sku,
            override_base_price: cv.selling_price ?? mi.selling_price
          }))
        },
        tid
      );
      createdItemsCount += 1;
      recordChange(changes, { targetTable: "catalog_items", targetRecordId: createdItem.id, changeType: "CREATED", afterSnapshot: { id: createdItem.id, title: createdItem.title, base_price: createdItem.base_price } });
    }
  }

  // Draft FAQs -> ai_knowledge_sources (inactive until published)
  for (const fq of Array.isArray(proposalData.faqs) ? proposalData.faqs : []) {
    if (!fq.question || !fq.answer) continue;
    const exists = db.prepare("SELECT id FROM ai_knowledge_sources WHERE tenant_id = ? AND LOWER(title) = LOWER(?) AND delete_status = 0 LIMIT 1").get(tid, fq.question.trim());
    if (!exists) {
      const fIns = db.prepare(`
        INSERT INTO ai_knowledge_sources (tenant_id, title, source_type, content_text, tags_json, active_status, delete_status, created_by, updated_by)
        VALUES (?, ?, 'ONBOARDING_FAQ_DRAFT', ?, '["restaurant","onboarding"]', 0, 0, ?, ?)
      `).run(tid, fq.question.trim(), fq.answer.trim(), actorUserId, actorUserId);
      recordChange(changes, { targetTable: "ai_knowledge_sources", targetRecordId: fIns.lastInsertRowid, changeType: "CREATED", afterSnapshot: { title: fq.question.trim() } });
    }
  }

  return {
    domain: "RESTAURANT_FOOD",
    entityId: entity.id,
    experienceId: expRow?.id || null,
    appliedChangesCount: changes.length,
    createdItemsCount,
    skippedItems,
    changes
  };
}

export default {
  applyRestaurantProposal
};
