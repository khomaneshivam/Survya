/**
 * Hospitality Provisioning Adapter
 * Translates an approved onboarding proposal into DRAFT Property, Room Categories,
 * Explicit Rate Plans, Seasonal Rates, Room Inventory, Facilities, Policies, FAQs, and Draft Concierge Experience
 * using existing `hospitalityConfigService` & `catalogService` without inventing tariffs or auto-publishing.
 */
import { db } from "../../../../shared/index.js";
import { hospitalityConfigService } from "../../../hospitality/index.js";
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
    .slice(0, 64) || "stay";
}

export async function applyHospitalityProposal({
  tenantId,
  setupSessionId,
  importJobId,
  proposalData = {},
  importMode = "ATOMIC",
  actorUserId = "admin"
} = {}) {
  void importJobId;
  void setupSessionId;
  const tid = Number(tenantId);
  const mode = String(importMode || "ATOMIC").toUpperCase();
  const changes = [];
  const skippedItems = [];
  const createdRoomIds = [];

  const validRooms = (Array.isArray(proposalData.rooms) ? proposalData.rooms : []).filter((r) => {
    const rate = Number(r.base_tariff ?? r.base_rate ?? 0);
    if (!Number.isFinite(rate) || rate <= 0) {
      if (mode === "PARTIAL") {
        skippedItems.push({ entityType: "ROOM_TYPE", key: r.room_code || r.room_category, reason: "Missing positive base_tariff (> 0)" });
        return false;
      }
      const err = new Error(`Room '${r.room_category || r.room_code || "Unnamed"}' has missing or non-positive base_tariff. Survya never invents room prices.`);
      err.statusCode = 400;
      err.code = "INVALID_ROOM_TARIFF";
      throw err;
    }
    if (mode === "PARTIAL" && r.__valid === false) {
      skippedItems.push({ entityType: "ROOM_TYPE", key: r.room_code || r.room_category, reason: "Failed row validation" });
      return false;
    }
    return true;
  });

  const propInput = proposalData.property || proposalData.identity || {};
  const existingProp = db.prepare(`
    SELECT * FROM properties WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id ASC LIMIT 1
  `).get(tid);

  let propertyRow;
  if (!existingProp) {
    const tenant = db.prepare("SELECT name, primary_contact_phone, primary_contact_email FROM tenants WHERE id = ?").get(tid);
    const propName = propInput.property_name || propInput.name || tenant?.name || `Property ${tid}`;
    propertyRow = hospitalityConfigService.createProperty(
      {
        name: propName,
        description: propInput.description || null,
        property_type: propInput.property_type || "RESORT",
        email: propInput.email || proposalData.contacts?.email || tenant?.primary_contact_email || null,
        phone: propInput.phone || proposalData.contacts?.phone || tenant?.primary_contact_phone || null,
        website: propInput.website || null,
        address: propInput.address || null,
        city: propInput.city || null,
        state: propInput.state || null,
        postal_code: propInput.postal_code || null,
        country: propInput.country || "India",
        check_in_time: propInput.check_in_time || "14:00",
        check_out_time: propInput.check_out_time || "11:00",
        currency: propInput.currency || "INR",
        timezone: propInput.timezone || "Asia/Kolkata",
        publication_status: "DRAFT"
      },
      tid,
      actorUserId
    );
    recordChange(changes, {
      targetTable: "properties",
      targetRecordId: propertyRow.id,
      changeType: "CREATED",
      afterSnapshot: { id: propertyRow.id, name: propertyRow.name, publication_status: propertyRow.publication_status }
    });
  } else {
    const beforeSnap = { id: existingProp.id, name: existingProp.name, city: existingProp.city, check_in_time: existingProp.check_in_time };
    propertyRow = hospitalityConfigService.updateProperty(
      existingProp.id,
      {
        name: propInput.property_name || propInput.name || existingProp.name,
        description: propInput.description ?? existingProp.description,
        phone: propInput.phone ?? proposalData.contacts?.phone ?? existingProp.phone,
        email: propInput.email ?? proposalData.contacts?.email ?? existingProp.email,
        website: propInput.website ?? existingProp.website,
        address: propInput.address ?? existingProp.address,
        city: propInput.city ?? existingProp.city,
        state: propInput.state ?? existingProp.state,
        check_in_time: propInput.check_in_time ?? existingProp.check_in_time,
        check_out_time: propInput.check_out_time ?? existingProp.check_out_time
      },
      tid,
      actorUserId,
      true
    );
    recordChange(changes, {
      targetTable: "properties",
      targetRecordId: propertyRow.id,
      changeType: "UPDATED",
      beforeSnapshot: beforeSnap,
      afterSnapshot: { id: propertyRow.id, name: propertyRow.name, publication_status: propertyRow.publication_status }
    });
  }

  // Ensure business_entity exists and linked DRAFT inapp_experiences row is created (never PUBLISHED!)
  const linkedEntity = catalogService.syncPropertyToBusinessEntity(propertyRow, tid, actorUserId);
  let draftExpId = null;
  if (linkedEntity?.id) {
    const existingExp = db.prepare(`
      SELECT * FROM inapp_experiences
      WHERE tenant_id = ? AND business_entity_id = ? AND COALESCE(delete_status, 0) = 0
      ORDER BY id ASC LIMIT 1
    `).get(tid, linkedEntity.id);
    if (!existingExp) {
      let baseSlug = slugify(`${propertyRow.name}-concierge`);
      if (db.prepare("SELECT id FROM inapp_experiences WHERE slug = ?").get(baseSlug)) {
        baseSlug = `${baseSlug}-${tid}`.slice(0, 120);
      }
      const insExp = db.prepare(`
        INSERT INTO inapp_experiences (
          tenant_id, slug, name, domain_type, studio_mode, goal_type,
          business_entity_id, entry_screen_key, theme_json, features_json,
          status, active_status, delete_status, created_by, updated_by
        ) VALUES (?, ?, ?, 'HOSPITALITY', 'GUIDED', 'BOOKING_CHECKOUT', ?, 'explore', ?, ?, 'DRAFT', 1, 0, ?, ?)
      `).run(
        tid,
        baseSlug,
        `${propertyRow.name} Concierge`,
        linkedEntity.id,
        JSON.stringify({ primaryColor: "#0F766E" }),
        JSON.stringify({ enableAvailabilityCheck: true, enableRateDiscussion: false }),
        String(actorUserId),
        String(actorUserId)
      );
      draftExpId = Number(insExp.lastInsertRowid);
      recordChange(changes, {
        targetTable: "inapp_experiences",
        targetRecordId: draftExpId,
        changeType: "CREATED",
        afterSnapshot: { id: draftExpId, slug: baseSlug, status: "DRAFT" }
      });
    } else {
      draftExpId = existingExp.id;
    }
  }

  // Provision Room Categories with strict explicit tariff guard
  const roomByCode = new Map();
  const existingRooms = db.prepare("SELECT * FROM room_types WHERE tenant_id = ? AND property_id = ?").all(tid, propertyRow.id);
  for (const er of existingRooms) {
    if (er.room_code) roomByCode.set(String(er.room_code).toUpperCase(), er);
    roomByCode.set(String(er.name || "").toUpperCase(), er);
  }

  let createdRoomsCount = 0;
  let updatedRoomsCount = 0;
  for (const rt of validRooms) {
    const rCode = String(rt.room_code || "").trim();
    const rName = String(rt.room_category || rt.name || rCode).trim();
    const existing = roomByCode.get(rCode.toUpperCase()) || roomByCode.get(rName.toUpperCase());

    if (!existing) {
      const created = hospitalityConfigService.createRoomCategory(
        propertyRow.id,
        {
          name: rName,
          room_code: rCode || null,
          description: rt.description || "",
          room_size: Number(rt.room_size_sqft || 350),
          bed_type: rt.bed_type || "1 King Bed",
          max_adults: Number(rt.max_adults || 2),
          max_children: Number(rt.max_children || 1),
          max_occupancy: Number(rt.max_adults || 2) + Number(rt.max_children || 1),
          base_rate: Number(rt.base_tariff ?? rt.base_rate),
          extra_adult_price: Number(rt.extra_adult_price || 0),
          extra_child_price: Number(rt.extra_child_price || 0),
          requireExplicitRate: true
        },
        tid,
        actorUserId
      );
      createdRoomsCount += 1;
      createdRoomIds.push(created.id);
      roomByCode.set(rCode.toUpperCase() || rName.toUpperCase(), created);
      roomByCode.set(rName.toUpperCase(), created);
      recordChange(changes, {
        targetTable: "room_types",
        targetRecordId: created.id,
        changeType: "CREATED",
        afterSnapshot: { id: created.id, name: created.name, room_code: created.room_code, base_rate: created.base_rate }
      });
    } else if (!rt.__skipRateUpdate && Number(existing.base_rate) !== Number(rt.base_tariff ?? rt.base_rate)) {
      const beforeSnap = { id: existing.id, name: existing.name, base_rate: existing.base_rate };
      const updated = hospitalityConfigService.updateRoomCategory(
        existing.id,
        propertyRow.id,
        {
          base_rate: Number(rt.base_tariff ?? rt.base_rate),
          description: rt.description ?? existing.description
        },
        tid,
        actorUserId
      );
      updatedRoomsCount += 1;
      recordChange(changes, {
        targetTable: "room_types",
        targetRecordId: existing.id,
        changeType: "UPDATED",
        beforeSnapshot: beforeSnap,
        afterSnapshot: { id: updated.id, base_rate: updated.base_rate }
      });
    }
  }

  // Sync explicit Rate Plans
  for (const rp of Array.isArray(proposalData.ratePlans) ? proposalData.ratePlans : []) {
    const code = String(rp.plan_code || "").trim().toUpperCase();
    const name = String(rp.plan_name || code).trim();
    if (!code || !name) continue;
    const existingRp = db.prepare(`
      SELECT id FROM hospitality_rate_plans WHERE tenant_id = ? AND property_id = ? AND UPPER(code) = ? LIMIT 1
    `).get(tid, propertyRow.id, code);
    if (!existingRp) {
      const rIns = db.prepare(`
        INSERT INTO hospitality_rate_plans (
          tenant_id, property_id, name, code, meal_plan, description, cancellation_policy, is_refundable, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(tid, propertyRow.id, name, code, String(rp.meal_plan || "EP").toUpperCase(), rp.description || "", rp.cancellation_policy || "", rp.is_refundable === "false" || rp.is_refundable === false ? 0 : 1);
      recordChange(changes, { targetTable: "hospitality_rate_plans", targetRecordId: rIns.lastInsertRowid, changeType: "CREATED", afterSnapshot: { code, name } });
    }
  }

  // Sync explicit Room Inventory rows (never fabricating unavailable date counts)
  for (const ri of Array.isArray(proposalData.roomInventory) ? proposalData.roomInventory : []) {
    const rm = roomByCode.get(String(ri.room_code || "").toUpperCase());
    if (!rm || !ri.inventory_date) continue;
    const existingInv = db.prepare(`
      SELECT id, available_qty, base_rate FROM room_inventory_daily
      WHERE tenant_id = ? AND room_type_id = ? AND inventory_date = ? LIMIT 1
    `).get(tid, rm.id, ri.inventory_date);
    if (!existingInv) {
      const iIns = db.prepare(`
        INSERT INTO room_inventory_daily (tenant_id, room_type_id, inventory_date, available_qty, base_rate, is_closed, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, 0, ?, CURRENT_TIMESTAMP)
      `).run(tid, rm.id, ri.inventory_date, Number(ri.available_qty), Number(ri.base_rate || rm.base_rate), actorUserId);
      recordChange(changes, { targetTable: "room_inventory_daily", targetRecordId: iIns.lastInsertRowid, changeType: "CREATED", afterSnapshot: { room_type_id: rm.id, inventory_date: ri.inventory_date, available_qty: ri.available_qty } });
    }
  }

  // Sync Seasonal Rates
  for (const sr of Array.isArray(proposalData.seasonalRates) ? proposalData.seasonalRates : []) {
    const rm = roomByCode.get(String(sr.room_code || "").toUpperCase());
    if (!rm || !sr.season_name || !(Number(sr.seasonal_rate) > 0)) continue;
    const existingSr = db.prepare(`
      SELECT id FROM hospitality_seasonal_rates
      WHERE tenant_id = ? AND property_id = ? AND room_type_id = ? AND season_name = ? AND start_date = ? LIMIT 1
    `).get(tid, propertyRow.id, rm.id, sr.season_name, sr.start_date);
    if (!existingSr) {
      const srIns = db.prepare(`
        INSERT INTO hospitality_seasonal_rates (
          tenant_id, property_id, room_type_id, season_name, start_date, end_date, price, priority, active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)
      `).run(tid, propertyRow.id, rm.id, sr.season_name, sr.start_date, sr.end_date, Number(sr.seasonal_rate));
      recordChange(changes, { targetTable: "hospitality_seasonal_rates", targetRecordId: srIns.lastInsertRowid, changeType: "CREATED", afterSnapshot: { season_name: sr.season_name, price: sr.seasonal_rate } });
    }
  }

  // Sync Facilities via authoritative syncFacilities
  let facilitiesCount = 0;
  if (Array.isArray(proposalData.facilities) && proposalData.facilities.length > 0) {
    const syncedFac = await hospitalityConfigService.syncFacilities(propertyRow.id, proposalData.facilities, tid, actorUserId);
    facilitiesCount = syncedFac.length;
    for (const f of syncedFac) {
      recordChange(changes, { targetTable: "hospitality_facilities", targetRecordId: f.id, changeType: "SYNCED", afterSnapshot: { id: f.id, name: f.name } });
    }
  }

  // Sync Policies & FAQs + draft ai_knowledge_sources (inactive until publish)
  let policiesCount = 0;
  for (const pol of Array.isArray(proposalData.policies) ? proposalData.policies : []) {
    if (!pol.policy_type || !pol.content) continue;
    const up = hospitalityConfigService.upsertPolicy(propertyRow.id, pol, tid);
    policiesCount += 1;
    recordChange(changes, { targetTable: "hospitality_policies", targetRecordId: up.id, changeType: "UPSERTED", afterSnapshot: { policy_type: up.policy_type } });
  }

  let faqsCount = 0;
  const existingFaqs = new Set(
    hospitalityConfigService.listFaqs(propertyRow.id, tid).map((f) => String(f.question || "").trim().toLowerCase())
  );
  for (const fq of Array.isArray(proposalData.faqs) ? proposalData.faqs : []) {
    const q = String(fq.question || "").trim();
    const a = String(fq.answer || "").trim();
    if (!q || !a || existingFaqs.has(q.toLowerCase())) continue;
    const createdFaq = hospitalityConfigService.createFaq(propertyRow.id, {
      question: q,
      answer: a,
      category: fq.category || "General",
      display_order: Number(fq.display_order || 0)
    }, tid);
    existingFaqs.add(q.toLowerCase());
    faqsCount += 1;
    recordChange(changes, { targetTable: "hospitality_faqs", targetRecordId: createdFaq.id, changeType: "CREATED", afterSnapshot: { question: q } });
  }

  // Property gallery / room photos
  for (const img of Array.isArray(proposalData.propertyImages) ? proposalData.propertyImages : []) {
    if (!img.image_url) continue;
    const rm = img.room_code ? roomByCode.get(String(img.room_code).toUpperCase()) : null;
    if (rm) {
      try {
        hospitalityConfigService.addRoomImage(rm.id, propertyRow.id, { url: img.image_url, caption: img.caption || "", is_primary: img.is_primary === "true" || img.is_primary === true }, tid, actorUserId);
      } catch (_) {}
    } else {
      try {
        hospitalityConfigService.addPropertyGalleryImage(propertyRow.id, { url: img.image_url, caption: img.caption || "", is_primary: img.is_primary === "true" || img.is_primary === true }, tid, actorUserId);
      } catch (_) {}
    }
  }

  return {
    domain: "HOSPITALITY",
    propertyId: propertyRow.id,
    entityId: linkedEntity?.id || null,
    experienceId: draftExpId,
    publicationStatus: propertyRow.publication_status,
    appliedChangesCount: changes.length,
    createdRoomsCount,
    updatedRoomsCount,
    facilitiesCount,
    policiesCount,
    faqsCount,
    skippedItems,
    changes
  };
}

export default {
  applyHospitalityProposal
};
