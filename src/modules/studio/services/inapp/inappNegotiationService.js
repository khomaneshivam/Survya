import { db, internalEventBus } from "../../../../shared/index.js";
import unifiedCatalogService from "../universal/unifiedCatalogService.js";
import inappRuntimeService from "./inappRuntimeService.js";
import inappSseManager from "./inappSseManager.js";
import { crmPipelineService } from "../../../crm-inbox/index.js";

/**
 * Interactive Rate Discussion & Negotiation Engine
 */

function resolveNegotiationTaxRate(tenantId, propertyId, unitPrice, fallbackTaxRate = 12) {
  try {
    if (propertyId) {
      const rules = db.prepare(`
        SELECT percentage, min_slab_rate, max_slab_rate
        FROM hospitality_tax_rules
        WHERE property_id = ? AND tenant_id = ? AND is_active = 1
        ORDER BY min_slab_rate ASC
      `).all(propertyId, tenantId);
      const matched = rules.find(
        (tr) => unitPrice >= Number(tr.min_slab_rate || 0) && unitPrice <= Number(tr.max_slab_rate ?? 99999999)
      );
      if (matched) return Number(matched.percentage || fallbackTaxRate);
      return Number(unitPrice) > 7500 ? 18 : 12;
    }
  } catch (_) {}
  return Number(fallbackTaxRate || 12);
}

function generateNegRefCode() {
  return `NEG-${Math.random().toString(36).substring(2, 6).toUpperCase()}${Date.now().toString().slice(-4)}`;
}

function formatUtcTimestampPlusMinutes(minutes = 30) {
  return new Date(Date.now() + Number(minutes) * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");
}

function resolveOfferingForNegotiation(tenantId, domainType, catalogItemId, fallbackBasePrice = 0, options = {}) {
  const numTenantId = Number(tenantId) || 1;
  const entityId = options.entityId ? Number(options.entityId) : null;
  let itemTitle = "Custom Item";
  let baseUnitPrice = 0;
  let taxRate = 12;
  let allowRateDiscussion = true;
  let explicitMinFloor = null;
  let maxAutoDiscountPct = 15;
  let propertyId = options.propertyId ? Number(options.propertyId) : null;
  let roomTypeId = null;
  let resolvedCatalogItemId = catalogItemId ? Number(catalogItemId) : null;

  if (catalogItemId) {
    // 1. Canonical resolution via unifiedCatalogService (prevents ID collision between room_types & catalog_items)
    try {
      // unifiedCatalogService imported at module top
      const unifiedItem = unifiedCatalogService.getUnifiedOfferingById(numTenantId, catalogItemId, {
        entityId,
        propertyId,
        readOnlySync: true
      });
      if (unifiedItem) {
        const isHosp = unifiedItem.source === "HOSPITALITY_INVENTORY" || Boolean(unifiedItem.room_type_id);
        roomTypeId = unifiedItem.room_type_id ? Number(unifiedItem.room_type_id) : (isHosp ? Number(unifiedItem.id) : null);
        resolvedCatalogItemId = unifiedItem.catalog_item_id ? Number(unifiedItem.catalog_item_id) : (!isHosp ? Number(unifiedItem.id) : null);
        propertyId = unifiedItem.property_id ? Number(unifiedItem.property_id) : propertyId;
        itemTitle = unifiedItem.name || unifiedItem.title || itemTitle;
        baseUnitPrice = Number(unifiedItem.basePrice ?? unifiedItem.base_price ?? unifiedItem.base_rate ?? 0);
        taxRate = Number(unifiedItem.taxRate ?? unifiedItem.gst_percent ?? unifiedItem.tax_rate ?? (isHosp ? 12 : 18));
        allowRateDiscussion = unifiedItem.allowRateDiscussion !== undefined
          ? Boolean(unifiedItem.allowRateDiscussion)
          : (unifiedItem.allow_rate_discussion !== undefined ? Number(unifiedItem.allow_rate_discussion) === 1 : true);
        maxAutoDiscountPct = unifiedItem.maxAutoDiscountPct !== undefined && unifiedItem.maxAutoDiscountPct !== null
          ? Number(unifiedItem.maxAutoDiscountPct)
          : 15;
        explicitMinFloor = unifiedItem.minFloorPrice !== undefined && unifiedItem.minFloorPrice !== null
          ? Number(unifiedItem.minFloorPrice)
          : (unifiedItem.min_floor_price !== undefined && unifiedItem.min_floor_price !== null ? Number(unifiedItem.min_floor_price) : null);

        if (baseUnitPrice <= 0 && fallbackBasePrice > 0) baseUnitPrice = Number(fallbackBasePrice);
        return {
          itemTitle,
          baseUnitPrice,
          taxRate,
          allowRateDiscussion,
          explicitMinFloor,
          maxAutoDiscountPct,
          propertyId,
          roomTypeId,
          catalogItemId: resolvedCatalogItemId
        };
      }
    } catch (_) {}

    // 2. Fallback direct lookup scoped strictly by tenant_id
    const room = db.prepare(`
      SELECT * FROM room_types
      WHERE id = ? AND tenant_id = ? AND active = 1 LIMIT 1
    `).get(Number(catalogItemId), numTenantId);

    const catItem = db.prepare(`
      SELECT * FROM catalog_items
      WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1
    `).get(Number(catalogItemId), numTenantId);

    let linkedRoom = room;
    if (!linkedRoom && catItem?.attributes_json) {
      try {
        const attrs = JSON.parse(catItem.attributes_json || "{}");
        if (attrs?.room_type_id) {
          linkedRoom = db.prepare("SELECT * FROM room_types WHERE id = ? AND tenant_id = ? LIMIT 1").get(Number(attrs.room_type_id), numTenantId);
        }
      } catch (_) {}
    }

    if (linkedRoom && (domainType === "HOSPITALITY" || !catItem)) {
      roomTypeId = Number(linkedRoom.id);
      propertyId = Number(linkedRoom.property_id || 1);
      itemTitle = linkedRoom.name;
      baseUnitPrice = Number(linkedRoom.base_rate) || 0;
      taxRate = resolveNegotiationTaxRate(numTenantId, propertyId, baseUnitPrice, 12);
      allowRateDiscussion = linkedRoom.allow_rate_discussion !== undefined ? Number(linkedRoom.allow_rate_discussion) === 1 : true;
      maxAutoDiscountPct = linkedRoom.max_auto_discount_pct !== undefined && linkedRoom.max_auto_discount_pct !== null
        ? Number(linkedRoom.max_auto_discount_pct)
        : 15;
      explicitMinFloor = linkedRoom.min_floor_price !== undefined && linkedRoom.min_floor_price !== null
        ? Number(linkedRoom.min_floor_price)
        : null;
    } else if (catItem) {
      resolvedCatalogItemId = Number(catItem.id);
      itemTitle = catItem.title;
      baseUnitPrice = Number(catItem.base_price) || 0;
      taxRate = Number(catItem.gst_percent || catItem.tax_rate || 18);
      allowRateDiscussion = catItem.allow_rate_discussion !== undefined ? Number(catItem.allow_rate_discussion) === 1 : true;
      maxAutoDiscountPct = catItem.max_auto_discount_pct !== undefined && catItem.max_auto_discount_pct !== null
        ? Number(catItem.max_auto_discount_pct)
        : 15;
      explicitMinFloor = catItem.min_floor_price ?? catItem.auto_approve_min_price ?? catItem.hard_floor_price ?? null;
      if (explicitMinFloor !== null) explicitMinFloor = Number(explicitMinFloor);
    }
  }

  if (baseUnitPrice <= 0 && fallbackBasePrice > 0) {
    baseUnitPrice = Number(fallbackBasePrice);
  }

  return {
    itemTitle,
    baseUnitPrice,
    taxRate,
    allowRateDiscussion,
    explicitMinFloor,
    maxAutoDiscountPct,
    propertyId,
    roomTypeId,
    catalogItemId: resolvedCatalogItemId
  };
}

/**
 * Customer submits a rate offer (Survya Studio WebView / Room Slide-Up Sheet)
 */
function submitOffer(slug, {
  sessionToken,
  offeringId,
  catalogItemId,
  roomTypeId,
  quantity = 1,
  customerOfferPrice,
  notes,
  basePrice,
  contactPhone,
  contactName
} = {}) {
  const { experience, screens, linkedProperty } = inappRuntimeService.getPublicExperience(slug);
  const tenantId = Number(experience.tenantId || experience.tenant_id || 1);
  const entityId = experience.businessEntityId || experience.business_entity_id || null;

  if (experience.features && experience.features.enableRateDiscussion === false) {
    return {
      success: false,
      status: "NEGOTIATION_DISABLED",
      message: "Rate discussion is currently disabled for this experience. Standard tariff applies."
    };
  }

  let session = null;
  if (sessionToken && String(sessionToken).trim()) {
    session = db.prepare(`
      SELECT * FROM inapp_sessions
      WHERE session_token = ? AND experience_id = ? AND delete_status = 0
    `).get(String(sessionToken).trim(), experience.id);
  }
  if (!session) {
    const started = inappRuntimeService.startOrResumeSession(slug, {
      contactPhone: contactPhone || null,
      contactName: contactName || "Guest"
    });
    session = db.prepare(`
      SELECT * FROM inapp_sessions
      WHERE session_token = ? AND experience_id = ? AND delete_status = 0
    `).get(started.sessionToken, experience.id);
  }

  if (!session) {
    const err = new Error("Session expired or invalid. Please refresh.");
    err.statusCode = 401;
    throw err;
  }

  const offer = Number(customerOfferPrice);
  if (isNaN(offer) || offer <= 0) {
    const err = new Error("Valid customer offer price is required");
    err.statusCode = 400;
    throw err;
  }

  const qty = Math.max(1, parseInt(quantity, 10) || 1);
  const targetOfferingId = offeringId || roomTypeId || catalogItemId || null;

  const resolved = resolveOfferingForNegotiation(tenantId, experience.domainType, targetOfferingId, basePrice || 0, {
    entityId,
    propertyId: linkedProperty?.id || null
  });
  const itemTitle = resolved.itemTitle;
  let baseUnitPrice = resolved.baseUnitPrice;
  if (baseUnitPrice <= 0) baseUnitPrice = offer;

  if (!resolved.allowRateDiscussion) {
    return {
      success: false,
      status: "NEGOTIATION_DISABLED",
      itemTitle,
      message: `Rate negotiation is disabled for ${itemTitle}. Standard tariff applies.`
    };
  }

  // Dynamic per-offering guardrails (falls back to screen config if offering didn't specify)
  const negScreen = screens.find(s => s.screenType === "RATE_NEGOTIATION");
  const config = negScreen?.config || experience.features?.negotiationConfig || {};
  const maxAutoDiscountPct = resolved.maxAutoDiscountPct !== undefined && resolved.maxAutoDiscountPct !== null
    ? Number(resolved.maxAutoDiscountPct)
    : Math.max(0, 100 - (Number(config.autoApprovePercent) || 90));
  const minFloorPrice = resolved.explicitMinFloor !== null && resolved.explicitMinFloor !== undefined
    ? Number(resolved.explicitMinFloor)
    : Math.round(baseUnitPrice * (1 - maxAutoDiscountPct / 100));

  const discountPct = baseUnitPrice > 0 ? ((baseUnitPrice - offer) / baseUnitPrice) * 100 : 0;
  const taxRate = resolved.propertyId
    ? resolveNegotiationTaxRate(tenantId, resolved.propertyId, offer, resolved.taxRate)
    : resolved.taxRate;

  const subtotal = offer * qty;
  const taxAmount = Math.round(((subtotal * taxRate) / 100) * 100) / 100;
  const grandTotal = Math.round((subtotal + taxAmount) * 100) / 100;
  const referenceCode = generateNegRefCode();
  const holdValidUntil = formatUtcTimestampPlusMinutes(30); // 30-minute hold window

  // OUTCOME 1: Within Guardrail (>= minFloorPrice when configured, or within maxAutoDiscountPct) -> AUTO_APPROVED + 30-min Hold
  const meetsFloorGuardrail = offer >= minFloorPrice;
  if (meetsFloorGuardrail) {
    const res = db.prepare(`
      INSERT INTO inapp_rate_negotiations (
        tenant_id, experience_id, session_id, reference_code, source_channel, phone,
        catalog_item_id, room_type_id, item_title,
        quantity, base_unit_price, min_floor_price_snapshot, max_auto_discount_pct_snapshot,
        customer_offer_price, approved_final_price,
        notes, status, valid_until, active_status, delete_status,
        created_by, updated_by, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, 'INAPP_STUDIO', ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?,
        ?, 'AUTO_APPROVED', ?, 1, 0,
        'SYSTEM_AUTO_APPROVE', 'SYSTEM_AUTO_APPROVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )
    `).run(
      tenantId,
      experience.id,
      session.id,
      referenceCode,
      session.visitor_phone || null,
      resolved.catalogItemId || null,
      resolved.roomTypeId || null,
      itemTitle,
      qty,
      baseUnitPrice,
      minFloorPrice,
      maxAutoDiscountPct,
      offer,
      offer,
      notes || "Auto-approved by offering guardrail (30-min hold)",
      holdValidUntil
    );

    const negotiationId = res.lastInsertRowid;

    updateSessionNegotiationState(session.id, {
      negotiationId,
      referenceCode,
      negotiationStatus: "AUTO_APPROVED",
      negotiatedItemTitle: itemTitle,
      approvedFinalPrice: offer,
      quantity: qty,
      subtotal,
      taxRate,
      taxAmount,
      grandTotal,
      holdValidUntil
    });

    inappSseManager.notifyStaff("inapp:negotiation", {
      negotiationId,
      referenceCode,
      experienceId: experience.id,
      experienceName: experience.name,
      visitorName: session.visitor_name,
      visitorPhone: session.visitor_phone,
      itemTitle,
      status: "AUTO_APPROVED",
      finalPrice: offer,
      grandTotal,
      validUntil: holdValidUntil
    });

    return {
      success: true,
      sessionToken: session.session_token,
      status: "AUTO_APPROVED",
      negotiationId,
      referenceCode,
      itemTitle,
      baseUnitPrice,
      minFloorPrice,
      customerOfferPrice: offer,
      approvedFinalPrice: offer,
      quantity: qty,
      subtotal,
      taxRate,
      taxAmount,
      gstAmount: taxAmount,
      grandTotal,
      validUntil: holdValidUntil,
      holdMinutes: 30,
      message: "Special rate locked for 30 mins!"
    };
  }

  // OUTCOME 2: Below Guardrail (< minFloorPrice or > maxAutoDiscountPct) -> PENDING_HOST_REVIEW
  const reviewExpiry = formatUtcTimestampPlusMinutes(24 * 60);
  const res = db.prepare(`
    INSERT INTO inapp_rate_negotiations (
      tenant_id, experience_id, session_id, reference_code, source_channel, phone,
      catalog_item_id, room_type_id, item_title,
      quantity, base_unit_price, min_floor_price_snapshot, max_auto_discount_pct_snapshot,
      customer_offer_price, approved_final_price,
      notes, status, valid_until, active_status, delete_status,
      created_by, updated_by, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, 'INAPP_STUDIO', ?,
      ?, ?, ?,
      ?, ?, ?, ?,
      ?, NULL,
      ?, 'PENDING_HOST_REVIEW', ?, 1, 0,
      'VISITOR', 'VISITOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
  `).run(
    tenantId,
    experience.id,
    session.id,
    referenceCode,
    session.visitor_phone || null,
    resolved.catalogItemId || null,
    resolved.roomTypeId || null,
    itemTitle,
    qty,
    baseUnitPrice,
    minFloorPrice,
    maxAutoDiscountPct,
    offer,
    notes || null,
    reviewExpiry
  );

  const negotiationId = res.lastInsertRowid;

  updateSessionNegotiationState(session.id, {
    negotiationId,
    referenceCode,
    negotiationStatus: "PENDING_HOST_REVIEW",
    negotiatedItemTitle: itemTitle,
    customerOfferPrice: offer,
    quantity: qty,
    subtotal,
    taxRate,
    taxAmount,
    grandTotal
  });

  inappSseManager.notifyStaff("inapp:negotiation", {
    negotiationId,
    referenceCode,
    experienceId: experience.id,
    experienceName: experience.name,
    visitorName: session.visitor_name,
    visitorPhone: session.visitor_phone,
    itemTitle,
    baseUnitPrice,
    minFloorPrice,
    customerOfferPrice: offer,
    discountPercent: Math.round(discountPct),
    status: "PENDING_HOST_REVIEW",
    grandTotal
  });

  try {
    // internalEventBus imported at module top
    internalEventBus.emitDomainEvent("negotiation.pending", { tenantId,
      negotiationId,
      referenceCode,
      experienceId: experience.id,
      experienceName: experience.name,
      visitorName: session.visitor_name,
      customerPhone: session.visitor_phone,
      itemTitle,
      baseUnitPrice,
      customerOfferPrice: offer,
      grandTotal
    });
  } catch (_) {}

  return {
    success: true,
    sessionToken: session.session_token,
    status: "PENDING_HOST_REVIEW",
    negotiationId,
    referenceCode,
    itemTitle,
    baseUnitPrice,
    minFloorPrice,
    customerOfferPrice: offer,
    quantity: qty,
    subtotal,
    taxRate,
    taxAmount,
    gstAmount: taxAmount,
    grandTotal,
    message: "Sent to the resort manager for quick review."
  };
}

/**
 * WhatsApp Customer Command: OFFER <amount> (or OFFER <code> <amount>)
 */
function submitWhatsAppOffer(tenantId = 1, senderPhone = "", { offeredPrice, itemCode = null, customerName = "Guest" } = {}) {
  const numTenantId = Number(tenantId) || 1;
  const offer = Number(offeredPrice);
  if (!offer || Number.isNaN(offer) || offer <= 0) {
    return { success: false, message: "Please provide a valid positive amount, e.g. OFFER 2700." };
  }

  const cleanPhone = String(senderPhone || "").replace(/\D/g, "");
  // unifiedCatalogService imported at module top
  const { offerings } = unifiedCatalogService.getUnifiedOfferings(numTenantId, { readOnlySync: true });
  let target = null;
  if (itemCode) {
    const cleanCode = String(itemCode).trim().toLowerCase();
    target = offerings.find(o =>
      String(o.code || "").toLowerCase() === cleanCode ||
      String(o.sku || "").toLowerCase() === cleanCode ||
      String(o.slug || "").toLowerCase() === cleanCode ||
      String(o.name || "").toLowerCase().includes(cleanCode)
    );
    if (!target) {
      const directCat = db.prepare(`
        SELECT * FROM catalog_items
        WHERE tenant_id = ? AND delete_status = 0
          AND (LOWER(COALESCE(slug, '')) = ? OR LOWER(COALESCE(sku, '')) = ? OR LOWER(title) LIKE ?)
        LIMIT 1
      `).get(numTenantId, cleanCode, cleanCode, `%${cleanCode}%`);
      if (directCat) {
        target = {
          id: directCat.id,
          name: directCat.title,
          code: directCat.sku || directCat.slug,
          sku: directCat.sku,
          basePrice: Number(directCat.base_price || 0),
          price: Number(directCat.base_price || 0),
          allowRateDiscussion: Number(directCat.allow_rate_discussion || 0) === 1,
          minFloorPrice: directCat.min_floor_price,
          maxAutoDiscountPct: directCat.max_auto_discount_pct
        };
      } else {
        return {
          success: false,
          status: "NEGOTIATION_DISABLED",
          message: `Offering '${itemCode}' was not found or rate discussion is disabled.`
        };
      }
    }
  }
  if (!target && !itemCode) {
    target = offerings.find(o => o.allowRateDiscussion) || offerings[0] || null;
  }
  if (!target) {
    return { success: false, message: "No active offerings found to place an offer on." };
  }
  if (!target.allowRateDiscussion) {
    return {
      success: false,
      status: "NEGOTIATION_DISABLED",
      message: `Rate discussion is currently disabled for ${target.name}.`
    };
  }

  const baseUnitPrice = Number(target.basePrice || target.price || offer);
  const maxAutoDiscountPct = Number(target.maxAutoDiscountPct ?? 15);
  const minFloorPrice = target.minFloorPrice !== undefined && target.minFloorPrice !== null
    ? Number(target.minFloorPrice)
    : Math.round(baseUnitPrice * (1 - maxAutoDiscountPct / 100));
  const discountPct = baseUnitPrice > 0 ? ((baseUnitPrice - offer) / baseUnitPrice) * 100 : 0;

  let experienceId = 0;
  try {
    const exp = db.prepare(`
      SELECT id FROM inapp_experiences WHERE tenant_id = ? AND delete_status = 0 ORDER BY id ASC LIMIT 1
    `).get(numTenantId);
    experienceId = Number(exp?.id || 0);
  } catch (_) {}

  const referenceCode = generateNegRefCode();
  const isAutoApproved = offer >= minFloorPrice && discountPct <= maxAutoDiscountPct + 0.0001;
  const status = isAutoApproved ? "AUTO_APPROVED" : "PENDING_HOST_REVIEW";
  const validUntil = formatUtcTimestampPlusMinutes(isAutoApproved ? 30 : 24 * 60);

  const res = db.prepare(`
    INSERT INTO inapp_rate_negotiations (
      tenant_id, experience_id, session_id, reference_code, source_channel, phone,
      catalog_item_id, room_type_id, item_title,
      quantity, base_unit_price, min_floor_price_snapshot, max_auto_discount_pct_snapshot,
      customer_offer_price, approved_final_price,
      notes, status, valid_until, active_status, delete_status,
      created_by, updated_by, created_at, updated_at
    ) VALUES (
      ?, ?, NULL, ?, 'WHATSAPP', ?,
      ?, ?, ?,
      1, ?, ?, ?,
      ?, ?,
      ?, ?, ?, 1, 0,
      'WHATSAPP_CUSTOMER', 'WHATSAPP_CUSTOMER', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
  `).run(
    numTenantId,
    experienceId,
    referenceCode,
    cleanPhone,
    target.catalog_item_id || (!target.room_type_id ? target.id : null),
    target.room_type_id || null,
    target.name || target.title,
    baseUnitPrice,
    minFloorPrice,
    maxAutoDiscountPct,
    offer,
    isAutoApproved ? offer : null,
    `WhatsApp offer by ${customerName} (${cleanPhone})`,
    status,
    validUntil
  );

  const negotiation = db.prepare("SELECT * FROM inapp_rate_negotiations WHERE id = ?").get(res.lastInsertRowid);
  inappSseManager.notifyStaff("inapp:negotiation", {
    negotiationId: negotiation.id,
    referenceCode,
    visitorName: customerName,
    visitorPhone: cleanPhone,
    itemTitle: negotiation.item_title,
    baseUnitPrice,
    minFloorPrice,
    customerOfferPrice: offer,
    status
  });

  return {
    success: true,
    status,
    negotiation,
    minFloorPrice,
    holdMinutes: isAutoApproved ? 30 : null
  };
}

/**
 * Retrieve current negotiation state for visitor
 */
function getNegotiation(slug, negotiationId, sessionToken) {
  const { experience } = inappRuntimeService.getPublicExperience(slug);

  const row = db.prepare(`
    SELECT n.*, s.session_token
    FROM inapp_rate_negotiations n
    JOIN inapp_sessions s ON s.id = n.session_id
    WHERE n.id = ? AND n.experience_id = ? AND n.delete_status = 0
  `).get(negotiationId, experience.id);

  if (!row) {
    const err = new Error("Negotiation not found");
    err.statusCode = 404;
    throw err;
  }

  if (sessionToken && row.session_token !== sessionToken.trim()) {
    const err = new Error("Unauthorized to access this negotiation");
    err.statusCode = 403;
    throw err;
  }

  const effectivePrice = Number(row.approved_final_price || row.agent_counter_price || row.customer_offer_price || 0);
  const qty = Number(row.quantity) || 1;
  const subtotal = effectivePrice * qty;
  const resolvedTax = row.room_type_id
    ? resolveNegotiationTaxRate(experience.tenantId || experience.tenant_id || 1, null, effectivePrice, effectivePrice > 7500 ? 18 : 12)
    : 18;
  const taxRate = resolvedTax;
  const taxAmount = Math.round((subtotal * taxRate) / 100);
  const grandTotal = subtotal + taxAmount;

  return {
    id: row.id,
    status: row.status,
    itemTitle: row.item_title,
    baseUnitPrice: Number(row.base_unit_price),
    customerOfferPrice: Number(row.customer_offer_price),
    agentCounterPrice: row.agent_counter_price ? Number(row.agent_counter_price) : null,
    approvedFinalPrice: row.approved_final_price ? Number(row.approved_final_price) : null,
    quantity: qty,
    subtotal,
    taxRate,
    taxAmount,
    gstAmount: taxAmount,
    grandTotal,
    notes: row.notes,
    validUntil: row.valid_until,
    updatedAt: row.updated_at
  };
}

/**
 * Customer responds to negotiation (ACCEPT or COUNTER)
 */
function respondToNegotiation(slug, negotiationId, {
  sessionToken,
  response = "ACCEPT",
  counterPrice,
  notes
} = {}) {
  const current = getNegotiation(slug, negotiationId, sessionToken);
  const { experience } = inappRuntimeService.getPublicExperience(slug);

  if (response === "ACCEPT") {
    const finalPrice = current.agentCounterPrice || current.customerOfferPrice;
    const finalGrandTotal = current.grandTotal;

    db.prepare(`
      UPDATE inapp_rate_negotiations
      SET status = 'ACCEPTED',
          approved_final_price = ?,
          notes = COALESCE(?, notes),
          updated_by = 'VISITOR_ACCEPT',
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(finalPrice, notes || "Offer accepted by customer", negotiationId);

    // If session has linked CRM record, update deal value and mark WON/QUALIFIED
    const session = db.prepare(`
      SELECT s.* FROM inapp_sessions s
      JOIN inapp_rate_negotiations n ON n.session_id = s.id
      WHERE n.id = ?
    `).get(negotiationId);

    if (session?.crm_record_id) {
      try {
        crmPipelineService.updateRecord(session.crm_record_id, {
          dealValue: finalGrandTotal,
          stageKey: "WON"
        }, experience.tenant_id || 1);
      } catch (crmErr) {
        console.warn("[inappNegotiationService] CRM update error:", crmErr.message);
      }
    }

    inappSseManager.notifyStaff("inapp:negotiation", {
      negotiationId,
      status: "ACCEPTED",
      approvedFinalPrice: finalPrice,
      grandTotal: finalGrandTotal
    });

    return {
      success: true,
      status: "ACCEPTED",
      negotiationId,
      approvedFinalPrice: finalPrice,
      grandTotal: finalGrandTotal,
      message: "Rate confirmed and locked! Our team has been notified."
    };
  }

  if (response === "COUNTER") {
    const counterOffer = Number(counterPrice);
    if (isNaN(counterOffer) || counterOffer <= 0) {
      const err = new Error("Valid counter price required");
      err.statusCode = 400;
      throw err;
    }

    db.prepare(`
      UPDATE inapp_rate_negotiations
      SET customer_offer_price = ?,
          status = 'PENDING_AGENT',
          notes = COALESCE(?, notes),
          updated_by = 'VISITOR_COUNTER',
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(counterOffer, notes || null, negotiationId);

    inappSseManager.notifyStaff("inapp:negotiation", {
      negotiationId,
      status: "PENDING_AGENT",
      customerOfferPrice: counterOffer
    });

    return {
      success: true,
      status: "PENDING_AGENT",
      negotiationId,
      customerOfferPrice: counterOffer,
      message: "Your new counter-offer has been sent to our manager."
    };
  }

  const err = new Error("Invalid response type. Must be ACCEPT or COUNTER.");
  err.statusCode = 400;
  throw err;
}

/**
 * AGENT API: List active negotiations for tenant
 */
function listNegotiations(tenantId = 1, { status, experienceId, phone, limit = 50 } = {}) {
  let query = `
    SELECT n.*, e.name as experience_name, e.slug as experience_slug,
           s.session_token, COALESCE(s.visitor_phone, n.phone) as visitor_phone, s.visitor_name, s.visitor_email
    FROM inapp_rate_negotiations n
    LEFT JOIN inapp_experiences e ON e.id = n.experience_id
    LEFT JOIN inapp_sessions s ON s.id = n.session_id
    WHERE n.tenant_id = ? AND n.delete_status = 0
  `;
  const params = [tenantId];

  if (phone) {
    const cleanPhone = String(phone).replace(/\D/g, "");
    const last10 = cleanPhone.length > 10 ? cleanPhone.slice(-10) : cleanPhone;
    query += " AND (s.visitor_phone LIKE ? OR s.visitor_phone = ? OR n.phone LIKE ? OR n.phone = ?)";
    params.push(`%${last10}%`, cleanPhone, `%${last10}%`, cleanPhone);
  }

  if (status && status !== "ALL") {
    query += " AND n.status = ?";
    params.push(status);
  }

  if (experienceId) {
    query += " AND n.experience_id = ?";
    params.push(experienceId);
  }

  query += " ORDER BY n.updated_at DESC LIMIT ?";
  params.push(Number(limit));

  return db.prepare(query).all(...params);
}

/**
 * AGENT API: Agent takes action (APPROVE, COUNTER, REJECT)
 */
function agentAction(tenantId = 1, negotiationId, {
  action = "APPROVE",
  counterPrice,
  agentNote,
  userId = "agent"
} = {}) {
  const row = db.prepare(`
    SELECT n.*, s.session_token, e.slug as experience_slug
    FROM inapp_rate_negotiations n
    LEFT JOIN inapp_experiences e ON e.id = n.experience_id
    LEFT JOIN inapp_sessions s ON s.id = n.session_id
    WHERE n.id = ? AND n.tenant_id = ? AND n.delete_status = 0
  `).get(negotiationId, tenantId);

  if (!row) {
    const err = new Error("Negotiation not found");
    err.statusCode = 404;
    throw err;
  }

  let newStatus = "AGENT_APPROVED";
  let approvedFinalPrice = row.approved_final_price;
  let agentCounterPrice = row.agent_counter_price;
  let validUntil = row.valid_until || null;

  const upperAction = String(action || "APPROVE").toUpperCase();
  if (upperAction === "APPROVE" || upperAction === "ACCEPT") {
    newStatus = "AGENT_APPROVED";
    approvedFinalPrice = row.customer_offer_price;
    validUntil = formatUtcTimestampPlusMinutes(30); // 30-min hold
  } else if (upperAction === "COUNTER") {
    newStatus = "AGENT_COUNTERED";
    agentCounterPrice = Number(counterPrice);
    if (isNaN(agentCounterPrice) || agentCounterPrice <= 0) {
      const err = new Error("Valid counterPrice is required for COUNTER action");
      err.statusCode = 400;
      throw err;
    }
    validUntil = formatUtcTimestampPlusMinutes(30);
  } else if (upperAction === "REJECT" || upperAction === "DECLINE") {
    newStatus = "AGENT_REJECTED";
  }

  db.prepare(`
    UPDATE inapp_rate_negotiations
    SET status = ?,
        approved_final_price = ?,
        agent_counter_price = ?,
        valid_until = COALESCE(?, valid_until),
        notes = COALESCE(?, notes),
        assigned_user_id = COALESCE(?, assigned_user_id),
        updated_by = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    newStatus,
    approvedFinalPrice || null,
    agentCounterPrice || null,
    validUntil,
    agentNote || null,
    userId,
    userId,
    negotiationId
  );

  const updated = db.prepare("SELECT * FROM inapp_rate_negotiations WHERE id = ?").get(negotiationId);

  // Push real-time SSE update directly to customer browser!
  if (row.session_token) {
    inappSseManager.sendToVisitor(row.session_token, "negotiation_updated", {
      negotiationId,
      status: newStatus,
      approvedFinalPrice,
      agentCounterPrice,
      agentNote,
      updatedAt: updated.updated_at
    });
  }

  return {
    success: true,
    data: updated
  };
}

function updateSessionNegotiationState(sessionId, stateUpdate) {
  try {
    const session = db.prepare("SELECT state_data_json FROM inapp_sessions WHERE id = ?").get(sessionId);
    if (!session) return;
    const curState = JSON.parse(session.state_data_json || "{}");
    const merged = { ...curState, ...stateUpdate };
    db.prepare(`
      UPDATE inapp_sessions
      SET state_data_json = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(JSON.stringify(merged), sessionId);
  } catch (err) {
    console.warn("[inappNegotiationService] updateSessionNegotiationState warning:", err.message);
  }
}

export default {
  submitOffer,
  submitWhatsAppOffer,
  getNegotiation,
  respondToNegotiation,
  listNegotiations,
  agentAction,
  createNegotiation: (slugOrOpts, opts = {}) => {
    if (typeof slugOrOpts === "object" && slugOrOpts !== null) {
      return submitOffer(slugOrOpts.slug, slugOrOpts);
    }
    return submitOffer(slugOrOpts, opts);
  },
  agentCounterOffer: (opts = {}) => {
    const res = agentAction(opts.tenantId || 1, opts.negotiationId, {
      action: "COUNTER",
      counterPrice: opts.agentCounterPrice,
      agentNote: opts.notes || opts.agentNote,
      userId: opts.userId || "agent"
    });
    return {
      ...res,
      status: res.data?.status || "AGENT_COUNTERED",
      agentCounterPrice: Number(res.data?.agent_counter_price) || opts.agentCounterPrice
    };
  }
};
