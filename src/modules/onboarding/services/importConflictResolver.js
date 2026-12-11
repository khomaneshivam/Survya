/**
 * Multi-Source Merge, Field-Level Diff Preview & Conflict Resolution Engine
 * Implements default precedence (Existing Live > Manual > Spreadsheet > Website > AI Draft)
 * while enforcing Google licensing exclusions and explicit sensitive-field approvals.
 */
import { db, writeAuditLog } from "../../../shared/index.js";
import {
  assertSessionOwnership,
  saveSessionProposal,
  computeLiveConfigHash,
  transitionSetupState,
  SETUP_STATES
} from "./setupSessionService.js";
import { validateSetupConfiguration } from "./businessConfigValidator.js";
import { evaluateSourceFieldPolicy, sanitizeForAuditLog, SOURCE_TYPES } from "./sourcePolicyService.js";

const DEFAULT_PRECEDENCE = Object.freeze({
  EXISTING_APPROVED: 1,
  MANUAL: 2,
  XLSX: 3,
  CSV: 3,
  WEBSITE: 4,
  TEMPLATE: 5,
  AI: 5,
  GOOGLE_PLACES: 99
});

function parseJsonSafe(raw, fallback = null) {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw;
  try { return JSON.parse(raw); } catch (_) { return fallback; }
}

/**
 * Generates or refreshes field-level diff preview, multi-source conflict records,
 * and summary metrics (`new`, `updated`, `unchanged`, `duplicate`, `conflicting`, `invalid`, `missingRequired`).
 */
export function buildMergePreviewProposal({
  customerId,
  setupId,
  importMode = "ATOMIC",
  operationMode = "CREATE_STORE",
  strictCategoryRef = false,
  strictWarehouseRef = true,
  declaredDateFormat = "YYYY-MM-DD",
  precedenceConfig = null,
  actorUser = null
} = {}) {
  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;
  void precedenceConfig;

  const validationRes = validateSetupConfiguration({
    customerId: tid,
    setupId: sid,
    importMode,
    operationMode,
    strictCategoryRef,
    strictWarehouseRef,
    declaredDateFormat,
    actorUser
  });
  const norm = validationRes.normalized;

  // Load any previously saved permitted Website/Manual/AI source extracts cleanly
  const websiteSource = db.prepare(`
    SELECT * FROM business_import_sources
    WHERE tenant_id = ? AND setup_session_id = ? AND source_type = 'WEBSITE' AND status = 'ACTIVE'
    ORDER BY id DESC LIMIT 1
  `).get(tid, sid);
  const websiteData = websiteSource ? parseJsonSafe(websiteSource.ephemeral_payload_json, {}) : {};

  // Check prior manual proposal values if any
  const priorPropRow = session.active_proposal_id
    ? db.prepare("SELECT * FROM business_import_proposals WHERE id = ? AND tenant_id = ?").get(session.active_proposal_id, tid)
    : null;
  const priorPropData = priorPropRow ? parseJsonSafe(priorPropRow.proposal_json, {}) : {};

  // Load existing live tenant operational records for non-destructive comparison
  const liveStore = db.prepare("SELECT * FROM ecom_stores WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id ASC LIMIT 1").get(tid);
  const liveProp = db.prepare("SELECT * FROM properties WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id ASC LIMIT 1").get(tid);
  const liveVariants = db.prepare("SELECT * FROM ecom_product_variants WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").all(tid);
  const liveVariantBySku = new Map(liveVariants.map((v) => [String(v.sku || "").toUpperCase(), v]));
  const liveBalances = db.prepare("SELECT variant_id, SUM(on_hand_qty) as on_hand_qty FROM ecom_inventory_balances WHERE tenant_id = ? GROUP BY variant_id").all(tid);
  const liveStockByVarId = new Map(liveBalances.map((b) => [Number(b.variant_id), Number(b.on_hand_qty || 0)]));
  const liveRooms = db.prepare("SELECT * FROM room_types WHERE tenant_id = ? AND COALESCE(active, 1) = 1").all(tid);
  const liveRoomByCodeOrName = new Map();
  for (const r of liveRooms) {
    if (r.room_code) liveRoomByCodeOrName.set(String(r.room_code).toUpperCase(), r);
    liveRoomByCodeOrName.set(String(r.name).toUpperCase(), r);
  }

  const diffRows = [];
  const conflicts = [];
  const summary = {
    newCount: 0,
    updateCount: 0,
    unchangedCount: 0,
    duplicateCount: validationRes.errors.filter((e) => /DUPLICATE/.test(e.error_code)).length,
    conflictCount: 0,
    invalidCount: validationRes.blockingErrorsCount,
    missingRequiredCount: validationRes.errors.filter((e) => e.error_code === "REQUIRED_FIELD_MISSING" || e.error_code === "REQUIRED_COLUMN_MISSING").length
  };

  // Merge identity across permitted sources (Manual -> Spreadsheet Store/Property -> Website)
  const incomingIdentity = {
    ...(websiteData?.identity || {}),
    ...(norm.store || norm.property || {}),
    ...(priorPropData?.identity || {})
  };
  // Never absorb GOOGLE_PLACES directly as permanent identity!
  if (incomingIdentity.sourceType === SOURCE_TYPES.GOOGLE_PLACES) {
    const policy = evaluateSourceFieldPolicy(SOURCE_TYPES.GOOGLE_PLACES, "displayName");
    if (!policy.permanentStorage) delete incomingIdentity.storeName;
  }

  const bizName = incomingIdentity.store_name || incomingIdentity.storeName || incomingIdentity.property_name || incomingIdentity.name || null;
  if (bizName) {
    const curBizName = liveStore?.store_name || liveProp?.name || null;
    if (curBizName && curBizName !== bizName && websiteData?.identity?.name && norm.store?.store_name && websiteData.identity.name !== norm.store.store_name) {
      conflicts.push({
        entityKind: "identity",
        entityKey: "business_name",
        fieldName: "businessName",
        existingValue: curBizName,
        candidates: [
          { sourceType: "EXISTING_APPROVED", value: curBizName, verified: true },
          { sourceType: "XLSX", value: norm.store.store_name, verified: false },
          { sourceType: "WEBSITE", value: websiteData.identity.name, verified: false }
        ],
        isSensitiveField: true
      });
    }
    diffRows.push({
      field: "identity.businessName",
      currentValue: curBizName,
      proposedValue: bizName,
      source: norm.store ? "XLSX" : (priorPropData?.identity ? "MANUAL" : "WEBSITE"),
      validationStatus: "VALID",
      recommendedAction: curBizName === bizName ? "UNCHANGED" : (curBizName ? "REVIEW_CONFLICT" : "ACCEPT_INCOMING"),
      decision: curBizName === bizName ? "KEEP_EXISTING" : (curBizName ? "UNRESOLVED" : "ACCEPT_INCOMING"),
      sensitive: false
    });
  }

  // Evaluate variants / pricing / stock comparisons & website conflicts
  const websiteProductsBySku = new Map(
    (Array.isArray(websiteData?.products) ? websiteData.products : [])
      .filter((p) => p?.sku)
      .map((p) => [String(p.sku).toUpperCase(), p])
  );

  for (const v of norm.variants) {
    if (v.__valid === false) continue;
    const skuKey = String(v.sku || "").toUpperCase();
    const existingVar = liveVariantBySku.get(skuKey);
    const webProd = websiteProductsBySku.get(skuKey);

    if (!existingVar) {
      summary.newCount += 1;
      diffRows.push({
        field: `variant[${v.sku}].selling_price`,
        entityKind: "variant",
        entityKey: v.sku,
        currentValue: null,
        proposedValue: v.selling_price,
        source: norm.store ? "XLSX" : "CSV",
        validationStatus: v.selling_price !== null ? "VALID" : "INVALID",
        recommendedAction: "ACCEPT_INCOMING",
        decision: "ACCEPT_INCOMING",
        sensitive: true
      });
    } else {
      const existingPrice = Number(existingVar.selling_price);
      const incomingPrice = Number(v.selling_price);
      const webPrice = webProd?.price !== undefined && webProd?.price !== null ? Number(webProd.price) : null;

      if (existingPrice !== incomingPrice || (webPrice !== null && webPrice !== incomingPrice)) {
        summary.conflictCount += 1;
        summary.updateCount += 1;
        const candidates = [
          { sourceType: "EXISTING_APPROVED", value: existingPrice, verified: true },
          { sourceType: "XLSX", value: incomingPrice, verified: false }
        ];
        if (webPrice !== null) {
          candidates.push({ sourceType: "WEBSITE", value: webPrice, verified: false });
        }
        conflicts.push({
          entityKind: "variant",
          entityKey: v.sku,
          fieldName: "selling_price",
          existingValue: existingPrice,
          candidates,
          isSensitiveField: true
        });
        diffRows.push({
          field: `variant[${v.sku}].selling_price`,
          entityKind: "variant",
          entityKey: v.sku,
          currentValue: existingPrice,
          proposedValue: incomingPrice,
          source: "XLSX",
          validationStatus: "CONFLICT",
          recommendedAction: "RESOLVE_CONFLICT",
          decision: "UNRESOLVED",
          sensitive: true
        });
      } else {
        summary.unchangedCount += 1;
        diffRows.push({
          field: `variant[${v.sku}].selling_price`,
          entityKind: "variant",
          entityKey: v.sku,
          currentValue: existingPrice,
          proposedValue: incomingPrice,
          source: "EXISTING_APPROVED",
          validationStatus: "VALID",
          recommendedAction: "UNCHANGED",
          decision: "KEEP_EXISTING",
          sensitive: false
        });
      }
    }
  }

  // Evaluate inventory rows against live stock balances (never silently replace live stock!)
  for (const inv of norm.inventory) {
    if (inv.__valid === false) continue;
    const existingVar = liveVariantBySku.get(String(inv.sku || "").toUpperCase());
    if (existingVar) {
      const currentOnHand = liveStockByVarId.get(Number(existingVar.id)) ?? 0;
      if (currentOnHand > 0 && norm.operationMode !== "STOCK_ADJUSTMENT" && currentOnHand !== Number(inv.opening_quantity)) {
        summary.conflictCount += 1;
        conflicts.push({
          entityKind: "inventory",
          entityKey: inv.sku,
          fieldName: "opening_quantity",
          existingValue: currentOnHand,
          candidates: [
            { sourceType: "EXISTING_APPROVED", value: currentOnHand, verified: true },
            { sourceType: "XLSX", value: Number(inv.opening_quantity), verified: false }
          ],
          isSensitiveField: true
        });
        diffRows.push({
          field: `inventory[${inv.sku}].opening_quantity`,
          entityKind: "inventory",
          entityKey: inv.sku,
          currentValue: currentOnHand,
          proposedValue: Number(inv.opening_quantity),
          source: "XLSX",
          validationStatus: "CONFLICT",
          recommendedAction: "KEEP_EXISTING",
          decision: "UNRESOLVED",
          sensitive: true
        });
      }
    }
  }

  // Evaluate hospitality rooms
  for (const rt of norm.rooms) {
    if (rt.__valid === false) continue;
    const key = String(rt.room_code || rt.room_category || "").toUpperCase();
    const existingRoom = liveRoomByCodeOrName.get(key);
    if (!existingRoom) {
      summary.newCount += 1;
    } else if (Number(existingRoom.base_rate) !== Number(rt.base_tariff)) {
      summary.conflictCount += 1;
      conflicts.push({
        entityKind: "room_type",
        entityKey: rt.room_code,
        fieldName: "base_tariff",
        existingValue: Number(existingRoom.base_rate),
        candidates: [
          { sourceType: "EXISTING_APPROVED", value: Number(existingRoom.base_rate), verified: true },
          { sourceType: "XLSX", value: Number(rt.base_tariff), verified: false }
        ],
        isSensitiveField: true
      });
    } else {
      summary.unchangedCount += 1;
    }
  }

  const proposalPayload = {
    operationMode: norm.operationMode,
    importMode: norm.importMode,
    identity: incomingIdentity,
    contacts: priorPropData?.contacts || websiteData?.contacts || {},
    store: norm.store || priorPropData?.store || null,
    categories: norm.categories?.length ? norm.categories : (priorPropData?.categories || []),
    products: norm.products?.length ? norm.products : (priorPropData?.products || []),
    variants: norm.variants?.length ? norm.variants : (priorPropData?.variants || []),
    imagesByKey: norm.imagesByKey || priorPropData?.imagesByKey || {},
    inventory: norm.inventory?.length ? norm.inventory : (priorPropData?.inventory || []),
    warehouses: norm.warehouses?.length ? norm.warehouses : (priorPropData?.warehouses || []),
    suppliers: norm.suppliers?.length ? norm.suppliers : (priorPropData?.suppliers || []),
    shipping: norm.shipping || priorPropData?.shipping || null,
    policies: norm.policies?.length ? norm.policies : (priorPropData?.policies || websiteData?.policies || []),
    faqs: norm.faqs?.length ? norm.faqs : (priorPropData?.faqs || websiteData?.faqs || []),
    property: norm.property || priorPropData?.property || null,
    rooms: norm.rooms?.length ? norm.rooms : (priorPropData?.rooms || []),
    roomInventory: norm.roomInventory?.length ? norm.roomInventory : (priorPropData?.roomInventory || []),
    ratePlans: norm.ratePlans?.length ? norm.ratePlans : (priorPropData?.ratePlans || []),
    seasonalRates: norm.seasonalRates?.length ? norm.seasonalRates : (priorPropData?.seasonalRates || []),
    propertyImages: norm.propertyImages?.length ? norm.propertyImages : (priorPropData?.propertyImages || []),
    facilities: norm.facilities?.length ? norm.facilities : (priorPropData?.facilities || []),
    menuCategories: norm.menuCategories?.length ? norm.menuCategories : (priorPropData?.menuCategories || []),
    menuItems: norm.menuItems?.length ? norm.menuItems : (priorPropData?.menuItems || []),
    services: norm.services?.length ? norm.services : (priorPropData?.services || []),
    locations: norm.locations?.length ? norm.locations : (priorPropData?.locations || []),
    operatingHours: norm.operatingHours?.length ? norm.operatingHours : (priorPropData?.operatingHours || []),
    delivery: norm.delivery || priorPropData?.delivery || null,
    unsupportedSections: norm.unsupportedSections || [],
    diffRows
  };

  const savedProposal = saveSessionProposal({
    tenantId: tid,
    setupSessionId: sid,
    proposal: proposalPayload,
    summary,
    status: "REVIEWED",
    actorUserId: actorUser?.id || "admin"
  });

  // Insert persisted conflict rows for this proposal
  const insConf = db.prepare(`
    INSERT INTO business_import_conflicts (
      tenant_id, setup_session_id, proposal_id, entity_kind, entity_key, field_name,
      existing_value_json, candidates_json, is_sensitive_field, resolution_action
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'UNRESOLVED')
  `);
  for (const c of conflicts) {
    insConf.run(
      tid,
      sid,
      savedProposal.id,
      c.entityKind,
      c.entityKey,
      c.fieldName,
      JSON.stringify(c.existingValue ?? null),
      JSON.stringify(c.candidates || []),
      c.isSensitiveField ? 1 : 0
    );
  }

  const persistedConflicts = db.prepare(`
    SELECT * FROM business_import_conflicts WHERE tenant_id = ? AND proposal_id = ? ORDER BY id ASC
  `).all(tid, savedProposal.id);

  return {
    proposal: savedProposal,
    summary,
    diffRows,
    conflicts: persistedConflicts,
    validation: validationRes
  };
}

/**
 * Applies administrator conflict resolutions, field overrides, and explicit sensitive-field approvals.
 */
export function resolveProposalDecisions({
  customerId,
  setupId,
  expectedProposalVersion = null,
  resolutions = [],
  fieldOverrides = {},
  approveSensitiveFields = false,
  adminUser = null,
  ipAddress = null
} = {}) {
  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;

  const propRow = session.active_proposal_id
    ? db.prepare("SELECT * FROM business_import_proposals WHERE id = ? AND tenant_id = ?").get(session.active_proposal_id, tid)
    : null;
  if (!propRow) {
    const err = new Error("No active proposal found for this setup session. Run validate/preview first.");
    err.statusCode = 404;
    throw err;
  }

  if (expectedProposalVersion && Number(expectedProposalVersion) !== Number(propRow.proposal_version)) {
    const err = new Error(`Proposal version mismatch (expected v${expectedProposalVersion}, current v${propRow.proposal_version}).`);
    err.statusCode = 409;
    err.code = "CONCURRENT_MODIFICATION";
    throw err;
  }

  // Enforce freshness against current live operational config hash
  const currentLiveHash = computeLiveConfigHash(tid);
  if (propRow.base_state_hash !== currentLiveHash) {
    db.prepare("UPDATE business_import_proposals SET status = 'STALE' WHERE id = ? AND tenant_id = ?").run(propRow.id, tid);
    const err = new Error("Underlying business configuration changed after preview generation. Re-validate before approving.");
    err.statusCode = 409;
    err.code = "STALE_PREVIEW";
    throw err;
  }

  const proposalData = parseJsonSafe(propRow.proposal_json, {});
  const validActions = new Set(["KEEP_EXISTING", "ACCEPT_INCOMING", "EDIT_VALUE", "IGNORE", "RESOLVE_LATER"]);

  for (const resItem of Array.isArray(resolutions) ? resolutions : []) {
    const conf = db.prepare(`
      SELECT * FROM business_import_conflicts WHERE id = ? AND tenant_id = ? AND proposal_id = ?
    `).get(resItem.conflictId, tid, propRow.id);
    if (!conf) continue;

    const action = String(resItem.action || "KEEP_EXISTING").toUpperCase();
    if (!validActions.has(action)) {
      const err = new Error(`Invalid resolution action '${action}'.`);
      err.statusCode = 400;
      throw err;
    }

    let resolvedVal = conf.existing_value_json ? JSON.parse(conf.existing_value_json) : null;
    let resolvedSource = "EXISTING_APPROVED";
    if (action === "ACCEPT_INCOMING") {
      const cands = parseJsonSafe(conf.candidates_json, []);
      const targetCand = resItem.sourceType
        ? cands.find((c) => c.sourceType === resItem.sourceType)
        : cands.find((c) => c.sourceType !== "EXISTING_APPROVED");
      resolvedVal = targetCand ? targetCand.value : resItem.value;
      resolvedSource = targetCand?.sourceType || "XLSX";
    } else if (action === "EDIT_VALUE") {
      resolvedVal = resItem.editedValue ?? resItem.value;
      resolvedSource = SOURCE_TYPES.MANUAL;
    } else if (action === "IGNORE") {
      resolvedVal = null;
      resolvedSource = "IGNORED";
    }

    db.prepare(`
      UPDATE business_import_conflicts
      SET resolution_action = ?,
          resolved_value_json = ?,
          resolved_source_type = ?,
          resolved_by = ?,
          resolved_at = UTC_TIMESTAMP()
      WHERE id = ? AND tenant_id = ?
    `).run(action, JSON.stringify(resolvedVal), resolvedSource, String(adminUser?.id || "admin"), conf.id, tid);

    // Apply approved conflict resolution back onto proposalData
    if (conf.entity_kind === "variant" && conf.field_name === "selling_price") {
      const targetVar = (proposalData.variants || []).find((v) => String(v.sku).toUpperCase() === String(conf.entity_key).toUpperCase());
      if (targetVar) {
        targetVar.__resolutionAction = action;
        if (action === "ACCEPT_INCOMING" || action === "EDIT_VALUE") {
          targetVar.selling_price = Number(resolvedVal);
        } else if (action === "KEEP_EXISTING" || action === "IGNORE") {
          targetVar.__skipSellingPriceUpdate = true;
        }
      }
    } else if (conf.entity_kind === "inventory" && conf.field_name === "opening_quantity") {
      const targetInv = (proposalData.inventory || []).find((i) => String(i.sku).toUpperCase() === String(conf.entity_key).toUpperCase());
      if (targetInv) {
        targetInv.__resolutionAction = action;
        if (action === "KEEP_EXISTING" || action === "IGNORE") {
          targetInv.__skipInventoryUpdate = true;
        } else if (action === "EDIT_VALUE") {
          targetInv.opening_quantity = Number(resolvedVal);
        }
      }
    } else if (conf.entity_kind === "room_type" && conf.field_name === "base_tariff") {
      const targetRoom = (proposalData.rooms || []).find((r) => String(r.room_code).toUpperCase() === String(conf.entity_key).toUpperCase());
      if (targetRoom) {
        targetRoom.__resolutionAction = action;
        if (action === "KEEP_EXISTING" || action === "IGNORE") {
          targetRoom.__skipRateUpdate = true;
        } else if (action === "ACCEPT_INCOMING" || action === "EDIT_VALUE") {
          targetRoom.base_tariff = Number(resolvedVal);
        }
      }
    }
  }

  if (fieldOverrides && typeof fieldOverrides === "object") {
    proposalData.identity = { ...(proposalData.identity || {}), ...(fieldOverrides.identity || {}) };
    proposalData.contacts = { ...(proposalData.contacts || {}), ...(fieldOverrides.contacts || {}) };
    if (Array.isArray(fieldOverrides.policies)) proposalData.policies = fieldOverrides.policies;
    if (Array.isArray(fieldOverrides.faqs)) proposalData.faqs = fieldOverrides.faqs;
  }

  const remainingUnresolved = Number(
    db.prepare(`
      SELECT COUNT(*) as c FROM business_import_conflicts
      WHERE tenant_id = ? AND proposal_id = ? AND resolution_action IN ('UNRESOLVED', 'RESOLVE_LATER')
    `).get(tid, propRow.id)?.c || 0
  );

  const nextStatus = remainingUnresolved === 0 && approveSensitiveFields ? "APPROVED" : "REVIEWED";
  db.prepare(`
    UPDATE business_import_proposals
    SET proposal_json = ?,
        status = ?,
        approved_by = CASE WHEN ? = 'APPROVED' THEN ? ELSE approved_by END,
        approved_at = CASE WHEN ? = 'APPROVED' THEN UTC_TIMESTAMP() ELSE approved_at END,
        updated_at = UTC_TIMESTAMP()
    WHERE id = ? AND tenant_id = ?
  `).run(JSON.stringify(proposalData), nextStatus, nextStatus, String(adminUser?.id || "admin"), nextStatus, propRow.id, tid);

  if (approveSensitiveFields) {
    db.prepare(`
      INSERT INTO business_import_approvals (
        tenant_id, setup_session_id, proposal_id, approval_scope, approved_hash, decision, notes, actor_user_id, actor_ip
      ) VALUES (?, ?, ?, 'SENSITIVE_FIELDS', ?, 'APPROVED', ?, ?, ?)
    `).run(
      tid,
      sid,
      propRow.id,
      propRow.base_state_hash,
      "Administrator explicitly confirmed sensitive pricing/stock/policy values",
      String(adminUser?.id || "admin"),
      ipAddress
    );
  }

  if (nextStatus === "APPROVED") {
    transitionSetupState(tid, sid, SETUP_STATES.APPROVED, {
      actorUserId: adminUser?.id || "admin",
      ipAddress,
      auditAction: "ONBOARDING_PROPOSAL_APPROVED",
      auditMeta: sanitizeForAuditLog({ proposalId: propRow.id, proposalVersion: propRow.proposal_version })
    });
  } else {
    writeAuditLog(db, {
      tenantId: tid,
      actorUserId: adminUser?.id || null,
      action: "ONBOARDING_CONFLICTS_UPDATED",
      entityType: "SETUP_SESSION",
      entityId: sid,
      metadata: { proposalId: propRow.id, remainingUnresolved },
      ipAddress
    });
  }

  return {
    proposalId: propRow.id,
    proposalVersion: propRow.proposal_version,
    status: nextStatus,
    remainingUnresolved,
    conflicts: db.prepare("SELECT * FROM business_import_conflicts WHERE tenant_id = ? AND proposal_id = ? ORDER BY id ASC").all(tid, propRow.id)
  };
}

export default {
  DEFAULT_PRECEDENCE,
  buildMergePreviewProposal,
  resolveProposalDecisions
};
