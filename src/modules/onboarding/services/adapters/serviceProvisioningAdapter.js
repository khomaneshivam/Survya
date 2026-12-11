/**
 * Service Business Provisioning Adapter (Salon/Wellness, Clinic/Health, Real Estate, Education)
 * Provisions DRAFT business entity, service categories, service catalog items, master locations,
 * policies, draft AI FAQs, and flags unsupported per-staff shift roster sections cleanly without
 * fabricating fake calendars or availability.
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
    .slice(0, 64) || "service";
}

export async function applyServiceProposal({
  tenantId,
  domain = "SALON_WELLNESS",
  setupSessionId,
  importJobId,
  proposalData = {},
  importMode = "ATOMIC",
  actorUserId = "admin"
} = {}) {
  void setupSessionId;
  void importJobId;
  const tid = Number(tenantId);
  const resolvedDomain = String(domain || "SALON_WELLNESS").toUpperCase();
  const mode = String(importMode || "ATOMIC").toUpperCase();
  const changes = [];
  const skippedItems = [];
  const configurationBlockers = [...(proposalData.unsupportedSections || [])];

  const bizInfo = proposalData.property || proposalData.identity || {};
  const tenant = db.prepare("SELECT name, primary_contact_phone, primary_contact_email FROM tenants WHERE id = ?").get(tid);

  let entity = db.prepare(`
    SELECT * FROM business_entities
    WHERE tenant_id = ? AND UPPER(domain) = ? AND COALESCE(delete_status, 0) = 0
    ORDER BY id ASC LIMIT 1
  `).get(tid, resolvedDomain);

  const settingsPayload = {
    operatingHours: proposalData.operatingHours || [],
    policies: proposalData.policies || [],
    onboardingStatus: "DRAFT"
  };

  if (!entity) {
    entity = catalogService.createEntity(
      {
        domain: resolvedDomain,
        name: bizInfo.business_name || bizInfo.name || tenant?.name || `Business ${tid}`,
        phone_e164: String(bizInfo.phone || proposalData.contacts?.phone || tenant?.primary_contact_phone || "910000000000"),
        email: bizInfo.email || proposalData.contacts?.email || tenant?.primary_contact_email || null,
        city: bizInfo.city || "Mumbai",
        state: bizInfo.state || "Maharashtra",
        currency: bizInfo.currency || "INR",
        timezone: bizInfo.timezone || "Asia/Kolkata",
        status: "DRAFT",
        settings: settingsPayload
      },
      tid,
      actorUserId
    );
    recordChange(changes, { targetTable: "business_entities", targetRecordId: entity.id, changeType: "CREATED", afterSnapshot: { id: entity.id, name: entity.name } });
  } else {
    entity = catalogService.updateEntity(entity.id, {
      name: bizInfo.business_name || bizInfo.name || entity.name,
      settings: settingsPayload
    });
    recordChange(changes, { targetTable: "business_entities", targetRecordId: entity.id, changeType: "UPDATED", afterSnapshot: { id: entity.id, name: entity.name } });
  }

  // Ensure DRAFT Experience
  let expRow = db.prepare(`
    SELECT * FROM inapp_experiences WHERE tenant_id = ? AND business_entity_id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1
  `).get(tid, entity.id);
  if (!expRow) {
    let baseSlug = slugify(`${entity.name}-booking`);
    if (db.prepare("SELECT id FROM inapp_experiences WHERE slug = ?").get(baseSlug)) {
      baseSlug = `${baseSlug}-${tid}`.slice(0, 120);
    }
    const expIns = db.prepare(`
      INSERT INTO inapp_experiences (
        tenant_id, slug, name, domain_type, studio_mode, goal_type,
        business_entity_id, entry_screen_key, theme_json, features_json,
        status, active_status, delete_status, created_by, updated_by
      ) VALUES (?, ?, ?, ?, 'GUIDED', 'APPOINTMENT_BOOKING', ?, 'explore', ?, ?, 'DRAFT', 1, 0, ?, ?)
    `).run(tid, baseSlug, entity.name, resolvedDomain, entity.id, JSON.stringify({ primaryColor: "#0F766E" }), JSON.stringify({ enableLeadQualification: true }), String(actorUserId), String(actorUserId));
    expRow = db.prepare("SELECT * FROM inapp_experiences WHERE id = ?").get(expIns.lastInsertRowid);
    recordChange(changes, { targetTable: "inapp_experiences", targetRecordId: expRow.id, changeType: "CREATED", afterSnapshot: { id: expRow.id, slug: expRow.slug, status: "DRAFT" } });
  }

  // Service Categories
  const catMap = new Map();
  for (const ec of catalogService.getCategories(entity.id)) {
    catMap.set(String(ec.slug || "").toUpperCase(), ec.id);
    catMap.set(String(ec.name || "").toUpperCase(), ec.id);
  }
  for (const sc of Array.isArray(proposalData.categories) ? proposalData.categories : []) {
    const code = String(sc.category_code || sc.category_name).trim();
    const name = String(sc.category_name || sc.category_code).trim();
    if (!name) continue;
    if (!catMap.has(code.toUpperCase()) && !catMap.has(name.toUpperCase())) {
      const created = catalogService.createCategory(entity.id, { name, slug: slugify(code) }, tid);
      catMap.set(code.toUpperCase(), created.id);
      catMap.set(name.toUpperCase(), created.id);
      recordChange(changes, { targetTable: "catalog_categories", targetRecordId: created.id, changeType: "CREATED", afterSnapshot: { id: created.id, name } });
    }
  }

  // Service Items
  const existingServices = db.prepare("SELECT * FROM catalog_items WHERE tenant_id = ? AND entity_id = ? AND COALESCE(delete_status, 0) = 0").all(tid, entity.id);
  const existingKeys = new Set(existingServices.map((s) => String(s.sku || s.title).toUpperCase()));
  let createdServicesCount = 0;

  for (const sv of Array.isArray(proposalData.services) ? proposalData.services : []) {
    if (mode === "PARTIAL" && sv.__valid === false) {
      skippedItems.push({ entityType: "SERVICE", key: sv.service_code || sv.service_name, reason: "Failed row validation" });
      continue;
    }
    const sCode = String(sv.service_code || "").trim();
    const sName = String(sv.service_name || "").trim();
    if (!sName || existingKeys.has(sCode.toUpperCase()) || existingKeys.has(sName.toUpperCase())) continue;

    const catId = sv.category_code ? (catMap.get(String(sv.category_code).toUpperCase()) || null) : null;
    const createdSvc = catalogService.createItem(
      entity.id,
      {
        title: sName,
        sku: sCode || null,
        category_id: catId,
        item_type: "SERVICE",
        description: sv.description || null,
        duration_minutes: Number(sv.duration_minutes || 60),
        base_price: Number(sv.selling_price ?? 0),
        gst_percent: Number(sv.gst_percent || 18),
        pricing_mode: "PER_SLOT",
        unit_label: "session"
      },
      tid
    );
    createdServicesCount += 1;
    existingKeys.add(sCode.toUpperCase() || sName.toUpperCase());
    recordChange(changes, { targetTable: "catalog_items", targetRecordId: createdSvc.id, changeType: "CREATED", afterSnapshot: { id: createdSvc.id, title: createdSvc.title, base_price: createdSvc.base_price } });
  }

  // Master Locations
  for (const loc of Array.isArray(proposalData.locations) ? proposalData.locations : []) {
    const locCode = String(loc.location_code || slugify(loc.name)).trim();
    const locName = String(loc.name || "").trim();
    if (!locName) continue;
    const exists = db.prepare("SELECT id FROM master_locations WHERE tenant_id = ? AND location_code = ? AND delete_status = 0 LIMIT 1").get(tid, locCode);
    if (!exists) {
      const lIns = db.prepare(`
        INSERT INTO master_locations (tenant_id, location_code, name, city, state, phone_e164, created_by, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(tid, locCode, locName, loc.city || null, loc.state || null, loc.phone || null, actorUserId, actorUserId);
      recordChange(changes, { targetTable: "master_locations", targetRecordId: lIns.lastInsertRowid, changeType: "CREATED", afterSnapshot: { location_code: locCode, name: locName } });
    }
  }

  // Draft FAQs
  for (const fq of Array.isArray(proposalData.faqs) ? proposalData.faqs : []) {
    if (!fq.question || !fq.answer) continue;
    const exists = db.prepare("SELECT id FROM ai_knowledge_sources WHERE tenant_id = ? AND LOWER(title) = LOWER(?) AND delete_status = 0 LIMIT 1").get(tid, fq.question.trim());
    if (!exists) {
      const fIns = db.prepare(`
        INSERT INTO ai_knowledge_sources (tenant_id, title, source_type, content_text, tags_json, active_status, delete_status, created_by, updated_by)
        VALUES (?, ?, 'ONBOARDING_FAQ_DRAFT', ?, '["service","onboarding"]', 0, 0, ?, ?)
      `).run(tid, fq.question.trim(), fq.answer.trim(), actorUserId, actorUserId);
      recordChange(changes, { targetTable: "ai_knowledge_sources", targetRecordId: fIns.lastInsertRowid, changeType: "CREATED", afterSnapshot: { title: fq.question.trim() } });
    }
  }

  return {
    domain: resolvedDomain,
    entityId: entity.id,
    experienceId: expRow?.id || null,
    appliedChangesCount: changes.length,
    createdServicesCount,
    configurationBlockers,
    skippedItems,
    changes
  };
}

export default {
  applyServiceProposal
};
