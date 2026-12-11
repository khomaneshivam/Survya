import crypto from "node:crypto";
import { db } from "../../../../shared/index.js";
import universalPricingService from "../universal/universalPricingService.js";
import emailNotificationService from "./emailNotificationService.js";
import { enquiryService, contactCrmService } from "../../../crm-inbox/index.js";
// quotationService imported above
import { hospitalityPricingService, quotationService } from "../../../hospitality/index.js";
import { calculatePublicQuote, resolveLinkedPropertyForExperience } from "../inapp/inappRuntimeService.js";

const GOAL_EVENT_MAP = Object.freeze({
  LEAD_QUALIFICATION: "LeadQualified",
  BOOKING_REQUESTED: "BookingRequested",
  BOOKING_CONFIRMED: "BookingConfirmed",
  APPOINTMENT_CONFIRMED: "AppointmentConfirmed",
  ORDER_PLACED: "OrderPlaced",
  QUOTATION_REQUESTED: "QuotationRequested",
  QUOTATION_ACCEPTED: "QuotationAccepted",
  PROPERTY_ENQUIRY: "LeadQualified",
  REGISTRATION_COMPLETED: "RegistrationCompleted",
  PAYMENT_VERIFIED: "PaymentVerified",
  DEAL_CLOSED: "DealClosed"
});

/**
 * Resolves customer identity (phone, name, email) across standard keys,
 * DYNAMIC_FORM keys (whatsapp_phone, full_name), and explicit crmFieldMapping metadata.
 */
function resolveIdentityFromState(stateData = {}, session = null, formFields = []) {
  const safeState = stateData && typeof stateData === "object" ? stateData : {};
  let mappedPhone = null;
  let mappedName = null;
  let mappedEmail = null;

  if (Array.isArray(formFields)) {
    for (const f of formFields) {
      const key = f?.fieldKey || f?.field_key;
      const mapping = String(f?.crmFieldMapping || f?.crm_field_mapping || "").trim().toLowerCase();
      if (!key || !mapping) continue;
      const val = safeState[key];
      if (val === undefined || val === null || String(val).trim() === "") continue;

      if (!mappedPhone && /(phone|whatsapp|mobile)/i.test(mapping)) {
        mappedPhone = String(val).trim();
      } else if (!mappedName && /(name|guest_name|full_name|contact_name)/i.test(mapping)) {
        mappedName = String(val).trim();
      } else if (!mappedEmail && /email/i.test(mapping)) {
        mappedEmail = String(val).trim();
      }
    }
  }

  const rawPhone =
    mappedPhone ||
    safeState.whatsapp_phone ||
    safeState.phone ||
    safeState.contact_phone ||
    safeState.guest_phone ||
    safeState.mobile ||
    safeState.phone_number ||
    session?.visitor_phone ||
    null;

  const rawName =
    mappedName ||
    safeState.full_name ||
    safeState.name ||
    safeState.contact_name ||
    safeState.guest_name ||
    session?.visitor_name ||
    null;

  const rawEmail =
    mappedEmail ||
    safeState.email ||
    safeState.contact_email ||
    safeState.guest_email ||
    session?.visitor_email ||
    null;

  return {
    phone: rawPhone ? String(rawPhone).trim() : null,
    name: rawName ? String(rawName).trim() : null,
    email: rawEmail ? String(rawEmail).trim() : null
  };
}

function resolveStayDates(stateData = {}) {
  const checkIn =
    stateData.check_in_date ||
    stateData.check_in ||
    stateData.date_range?.start ||
    stateData.date_range?.checkIn ||
    null;
  const checkOut =
    stateData.check_out_date ||
    stateData.check_out ||
    stateData.date_range?.end ||
    stateData.date_range?.checkOut ||
    null;
  let nights = 1;
  if (checkIn && checkOut) {
    const diffMs = new Date(checkOut) - new Date(checkIn);
    const parsed = Math.round(diffMs / (1000 * 60 * 60 * 24));
    if (Number.isFinite(parsed) && parsed > 0) nights = parsed;
  }
  return { checkIn, checkOut, nights };
}

function resolveAuthoritativeTotal(tenantId, experience, stateData = {}) {
  // Never trust client-submitted price/total fields — compute server-side!
  const itemId = Number(stateData.selectedItemId || stateData.catalog_item_id || 0);
  const qty = Math.max(1, Number(stateData.quantity || 1));
  const guests = Math.max(1, Number(stateData.number_of_guests ?? stateData.guests ?? stateData.adults ?? 2));
  const { checkIn, checkOut, nights } = resolveStayDates(stateData);

  if (itemId > 0) {
    try {
      // calculatePublicQuote imported at module top
      const unifiedQuote = experience?.slug
        ? calculatePublicQuote(experience.slug, {
            itemId,
            roomTypeId: experience?.domain_type === "HOSPITALITY" ? itemId : null,
            offeringId: itemId,
            addOns: Array.isArray(stateData.addOns)
              ? stateData.addOns
              : (Array.isArray(stateData.selectedAddons) ? stateData.selectedAddons : []),
            items: Array.isArray(stateData.selectedItems) && stateData.selectedItems.length > 0 ? stateData.selectedItems : undefined,
            checkIn: checkIn || null,
            checkOut: checkOut || null,
            nights,
            adults: guests,
            rooms: qty,
            quantity: qty,
            ratePlanId: stateData.ratePlanId || stateData.rate_plan_id || null,
            mealPlan: stateData.mealPlan || stateData.meal_plan || null,
            promoCode: stateData.promo_code || null
          })
        : null;
      if (unifiedQuote && Number(unifiedQuote.grandTotal) > 0) {
        return {
          grandTotal: Number(unifiedQuote.grandTotal) || 0,
          currency: unifiedQuote.currency || "INR",
          breakdown: {
            ...unifiedQuote,
            subtotal: Number(unifiedQuote.netSubtotal ?? unifiedQuote.itemsSubtotal ?? 0),
            taxAmount: Number(unifiedQuote.totalGst ?? 0),
            taxPercent: Number(unifiedQuote.taxPercent ?? unifiedQuote.gstPercent ?? 0)
          }
        };
      }
    } catch (_) {
      // Fallback below if unified pricing lookup fails
    }

    const item = db.prepare("SELECT base_price, tax_rate FROM catalog_items WHERE id = ? AND tenant_id = ?").get(itemId, tenantId);
    if (item) {
      const sub = Number(item.base_price || 0) * qty;
      const tax = Number(((sub * Number(item.tax_rate || 0)) / 100).toFixed(2));
      return { grandTotal: sub + tax, currency: "INR", breakdown: { subtotal: sub, taxAmount: tax, grandTotal: sub + tax } };
    }
  }

  // Fallback for negotiated / quote-based experiences without an explicit catalog item ID
  const stateDealAmount = Number(
    stateData.negotiatedPrice ??
    stateData.quote_total ??
    stateData.dealValue ??
    stateData.deal_value ??
    stateData.budget ??
    0
  );
  if (Number.isFinite(stateDealAmount) && stateDealAmount > 0) {
    return {
      grandTotal: Number(stateDealAmount.toFixed(2)),
      currency: "INR",
      breakdown: { subtotal: Number(stateDealAmount.toFixed(2)), taxAmount: 0, grandTotal: Number(stateDealAmount.toFixed(2)), nights }
    };
  }

  return { grandTotal: 0, currency: "INR", breakdown: null };
}

/**
 * Completes an experience Business Goal idempotently, records domain outcome,
 * updates session goal status, and enqueues durable business email notifications.
 */
function recordGoalCompletion({
  tenantId = 1,
  experience,
  session = null,
  stateData = {},
  goalTypeOverride = null,
  eventNameOverride = null,
  referenceCode = null,
  idempotencyKey = null
} = {}) {
  const numericTenantId = Number(tenantId) || Number(experience?.tenant_id) || 1;
  if (!experience || !experience.id) {
    throw new Error("experience is required for goal completion");
  }

  // Strictly block side effects in isolated demo mode
  if (session?.demo_mode || stateData?.demoMode) {
    return {
      completed: true,
      demoMode: true,
      eventName: GOAL_EVENT_MAP[experience.goal_type || "LEAD_QUALIFICATION"] || "LeadQualified",
      referenceCode: `DEMO-${crypto.randomBytes(3).toString("hex").toUpperCase()}`
    };
  }

  const goalType = String(goalTypeOverride || experience.goal_type || "LEAD_QUALIFICATION").toUpperCase();
  const eventName = eventNameOverride || GOAL_EVENT_MAP[goalType] || "LeadQualified";
  const cleanIdempotency = String(
    idempotencyKey
    || (session?.id ? `goal_sess_${session.id}_${eventName}` : `goal_exp_${experience.id}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`)
  );

  const existing = db.prepare("SELECT * FROM business_goal_outcomes WHERE idempotency_key = ?").get(cleanIdempotency);
  if (existing) {
    return {
      completed: true,
      deduplicated: true,
      outcomeId: existing.id,
      eventName: existing.event_name,
      referenceCode: existing.reference_code,
      monetaryValue: Number(existing.monetary_value || 0)
    };
  }

  const pricing = resolveAuthoritativeTotal(numericTenantId, experience, stateData);
  const finalRef = referenceCode
    || stateData.referenceCode
    || stateData.transaction_ref
    || `SRV-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

  const identity = resolveIdentityFromState(stateData, session, stateData._formFields || []);
  const customerPhone = identity.phone || null;
  const customerName = identity.name || "Customer";
  const customerEmail = identity.email || null;
  const { checkIn, checkOut, nights } = resolveStayDates(stateData);

  const summary = {
    selectedItemTitle: stateData.selectedItemTitle || null,
    quantity: Number(stateData.quantity || 1),
    nights,
    checkIn: checkIn || null,
    checkOut: checkOut || null,
    selectedSlot: stateData.selected_slot || null,
    selectedDate: stateData.selected_date || null,
    breakdown: pricing.breakdown || null
  };

  const ins = db.prepare(`
    INSERT INTO business_goal_outcomes (
      tenant_id, experience_id, session_id, flow_session_id,
      goal_type, event_name, idempotency_key,
      customer_phone, customer_name, customer_email,
      summary_json, reference_code, monetary_value, currency, status, achieved_at
    ) VALUES (
      ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, 'COMPLETED', UTC_TIMESTAMP()
    )
  `).run(
    numericTenantId,
    experience.id,
    session?.id || null,
    session?.flow_session_id || null,
    goalType,
    eventName,
    cleanIdempotency,
    customerPhone,
    customerName,
    customerEmail,
    JSON.stringify(summary),
    finalRef,
    pricing.grandTotal,
    pricing.currency
  );

  const outcomeId = ins.lastInsertRowid;

  if (session?.id) {
    db.prepare(`
      UPDATE inapp_sessions
      SET goal_status = 'COMPLETED',
          status = 'COMPLETED',
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(session.id);
  }

  // Enqueue durable email notification (respects tenant settings & experience goal_config_json)
  let expRecipients = [];
  try {
    const gCfg = typeof experience.goal_config_json === "string"
      ? JSON.parse(experience.goal_config_json || "{}")
      : (experience.goal_config_json || {});
    if (Array.isArray(gCfg.notifyEmails)) expRecipients = gCfg.notifyEmails;
  } catch (_) {}

  const emailRes = emailNotificationService.enqueueGoalEmailNotification({
    tenantId: numericTenantId,
    experienceId: experience.id,
    goalOutcomeId: outcomeId,
    eventName,
    idempotencyKey: `email_${cleanIdempotency}`,
    explicitRecipients: expRecipients,
    payload: {
      experienceName: experience.name,
      referenceCode: finalRef,
      customerName,
      customerPhone,
      customerEmail,
      selectedItemTitle: stateData.selectedItemTitle || null,
      datesSummary: checkIn ? `${checkIn} to ${checkOut || ""}` : (stateData.selected_date || null),
      monetaryValue: pricing.grandTotal,
      currency: pricing.currency
    }
  });

  // Downstream sync into CRM Contacts, Booking Enquiries, Quotes, and Orders & Bookings
  const rawAttr = (stateData?.attribution && typeof stateData.attribution === "object") ? stateData.attribution : {};
  const attrUtmSource = String(rawAttr.utm_source || rawAttr.utmSource || stateData?.utm_source || stateData?.utmSource || session?.utm_source || "").trim() || null;
  const attrUtmMedium = String(rawAttr.utm_medium || rawAttr.utmMedium || stateData?.utm_medium || stateData?.utmMedium || session?.utm_medium || "").trim() || null;
  const attrUtmCampaign = String(rawAttr.utm_campaign || rawAttr.utmCampaign || stateData?.utm_campaign || stateData?.utmCampaign || session?.utm_campaign || "").trim() || null;
  const attrUtmContent = String(rawAttr.utm_content || rawAttr.utmContent || stateData?.utm_content || stateData?.utmContent || session?.utm_content || "").trim() || null;
  const resolvedSourceChannel = attrUtmSource === "google_maps" ? "GOOGLE_MAPS" : "IN_APP";

  if (!session?.demo_mode && !stateData?.demoMode && customerPhone) {
    try {
      contactCrmService.upsertAndEnrichContact(numericTenantId, {
        phone: customerPhone,
        name: customerName,
        email: customerEmail,
        source: resolvedSourceChannel,
        attribution: {
          utm_source: attrUtmSource,
          utm_medium: attrUtmMedium,
          utm_campaign: attrUtmCampaign,
          utm_content: attrUtmContent
        }
      });
    } catch (contactErr) {
      console.warn("[businessGoalService] Contact upsert warning:", contactErr.message);
    }

    const isHospitalityOrBooking =
      String(experience.domain_type || "").toUpperCase() === "HOSPITALITY" ||
      ["BOOKING_REQUESTED", "BOOKING_CONFIRMED", "QUOTATION_REQUESTED", "QUOTATION_ACCEPTED", "PROPERTY_ENQUIRY"].includes(goalType);

    if (isHospitalityOrBooking) {
      try {
        const selectedRoomId = Number(stateData.selectedItemId || 0) || null;
        let propId = null;
        if (selectedRoomId) {
          const rtRow = db.prepare("SELECT property_id FROM room_types WHERE id = ? AND tenant_id = ?").get(selectedRoomId, numericTenantId);
          if (rtRow?.property_id) propId = rtRow.property_id;
        }
        if (!propId && experience.business_entity_id) {
          // resolveLinkedPropertyForExperience imported at module top
          propId = resolveLinkedPropertyForExperience(numericTenantId, experience.business_entity_id)?.id || null;
        }
        if (!propId) {
          const propRow = db.prepare("SELECT id FROM properties WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id ASC LIMIT 1").get(numericTenantId);
          propId = propRow?.id || 1;
        }

        const today = new Date();
        const tmrw = new Date(today);
        tmrw.setDate(tmrw.getDate() + 1);
        const dayAfter = new Date(today);
        dayAfter.setDate(dayAfter.getDate() + 2);
        const effCheckIn = checkIn || tmrw.toISOString().split("T")[0];
        const effCheckOut = (checkOut && checkOut > effCheckIn) ? checkOut : dayAfter.toISOString().split("T")[0];

        const multiSelected = Array.isArray(stateData.selectedItems) && stateData.selectedItems.length > 0
          ? stateData.selectedItems
          : null;
        const totalRoomsReq = multiSelected
          ? multiSelected.reduce((sum, it) => sum + Math.max(1, Number(it.quantity || 1)), 0)
          : Math.max(1, Number(stateData.quantity || 1));

        const enq = enquiryService.createEnquiry(numericTenantId, {
          property_id: propId,
          phone: customerPhone,
          guest_name: customerName,
          email: customerEmail,
          check_in: effCheckIn,
          check_out: effCheckOut,
          adults: Math.max(1, Number(stateData.number_of_guests ?? stateData.guests ?? stateData.adults ?? 2)),
          rooms_requested: totalRoomsReq,
          room_type_id: selectedRoomId || multiSelected?.[0]?.roomTypeId || null,
          room_preference: stateData.selectedItemTitle || null,
          flow_session_id: session?.id ? `inapp_${session.id}` : null,
          notes: `Survya In-App Experience (${experience.name}) [Ref: ${finalRef}]`,
          utm_source: attrUtmSource,
          utm_medium: attrUtmMedium,
          utm_campaign: attrUtmCampaign,
          utm_content: attrUtmContent,
          source_channel: resolvedSourceChannel
        }, "inapp_studio");

        if (enq?.id && pricing.grandTotal > 0 && (!enq.quotes || enq.quotes.length === 0)) {
          const sub = Number(pricing.breakdown?.subtotal || pricing.grandTotal);
          const tax = Number(pricing.breakdown?.taxAmount || 0);
          const quoteLineItems = multiSelected
            ? multiSelected.map((it) => ({
                room_type_id: it.roomTypeId || it.id || selectedRoomId,
                description: `${it.title || stateData.selectedItemTitle || "Stay"} (${nights} night${nights === 1 ? "" : "s"})`,
                quantity: Math.max(1, Number(it.quantity || 1)),
                nights,
                unit_rate: Number(it.unitPrice || (Number(it.lineSubtotal || sub) / Math.max(1, nights * Math.max(1, Number(it.quantity || 1))))),
                amount: Number(it.lineSubtotal || sub)
              }))
            : [{
                room_type_id: selectedRoomId,
                description: `${stateData.selectedItemTitle || "Stay"} (${nights} night${nights === 1 ? "" : "s"})`,
                quantity: totalRoomsReq,
                nights,
                unit_rate: Number((sub / Math.max(1, nights)).toFixed(2)),
                amount: sub
              }];

          const quote = quotationService.createQuote(numericTenantId, enq.id, {
            currency: pricing.currency || "INR",
            items: quoteLineItems,
            tax_total: tax,
            notes: `Auto-generated from In-App Experience (${finalRef})`
          }, "inapp_studio");

          const targetQuoteStatus = goalType === "BOOKING_CONFIRMED" ? "ACCEPTED" : "SENT";
          const targetEnqStatus = goalType === "BOOKING_CONFIRMED" ? "CONFIRMED" : "QUOTED";
          db.prepare("UPDATE quotes SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(targetQuoteStatus, quote.id);
          enquiryService.updateEnquiry(numericTenantId, enq.id, { status: targetEnqStatus }, "inapp_studio");
        } else if (enq?.id && goalType === "BOOKING_CONFIRMED" && enq.status !== "CONFIRMED") {
          enquiryService.updateEnquiry(numericTenantId, enq.id, { status: "CONFIRMED" }, "inapp_studio");
        }
      } catch (enqErr) {
        console.warn("[businessGoalService] Downstream enquiry/booking sync warning:", enqErr.message);
      }
    }

    // Also persist an idempotent record in universal_transactions so Orders & Bookings (#transactions) always reflects In-App completions
    try {
      const inappSessionId = session?.id ? String(session.id) : null;
      const existingTxn = db.prepare(`
        SELECT id FROM universal_transactions
        WHERE tenant_id = ? AND delete_status = 0
          AND (reference_code = ? OR (inapp_session_id IS NOT NULL AND inapp_session_id = ?))
        LIMIT 1
      `).get(numericTenantId, finalRef, inappSessionId);

      if (!existingTxn) {
        const cleanDigits = String(customerPhone).replace(/\D/g, "") || String(customerPhone);
        const txnType = isHospitalityOrBooking
          ? (goalType === "QUOTATION_REQUESTED" ? "QUOTE" : "BOOKING")
          : (goalType === "APPOINTMENT_CONFIRMED" ? "APPOINTMENT" : (goalType === "ORDER_PLACED" ? "ORDER" : "QUOTE"));
        const subAmt = Number(pricing.breakdown?.subtotal ?? pricing.grandTotal ?? 0);
        const taxAmt = Number(pricing.breakdown?.taxAmount ?? 0);
        const grandAmt = Number(pricing.grandTotal ?? (subAmt + taxAmt));
        const fulfillmentStatus = ["BOOKING_CONFIRMED", "APPOINTMENT_CONFIRMED", "ORDER_PLACED", "DEAL_CLOSED"].includes(goalType)
          ? "CONFIRMED"
          : "NEW";

        const txnRes = db.prepare(`
          INSERT INTO universal_transactions (
            tenant_id, reference_code, transaction_type, source_channel,
            master_status_tag_code,
            customer_phone, customer_name, customer_email,
            crm_record_id, flow_session_id, inapp_session_id,
            service_date, service_end_date, service_slot_time,
            subtotal_amount, addons_amount, discount_amount, tax_amount, grand_total,
            deposit_due, amount_paid, balance_due, currency,
            payment_status, fulfillment_status, notes, metadata_json,
            attribution_json, utm_source, utm_medium, utm_campaign, utm_content,
            active_status, delete_status, created_by, updated_by,
            created_at, updated_at
          ) VALUES (
            ?, ?, ?, 'IN_APP',
            ?,
            ?, ?, ?,
            ?, ?, ?,
            ?, ?, ?,
            ?, 0, 0, ?, ?,
            ?, 0, ?, ?,
            'UNPAID', ?, ?, ?,
            ?, ?, ?, ?, ?,
            1, 0, 'inapp_studio', 'inapp_studio',
            UTC_TIMESTAMP(), UTC_TIMESTAMP()
          )
        `).run(
          numericTenantId,
          finalRef,
          txnType,
          fulfillmentStatus,
          cleanDigits,
          customerName,
          customerEmail,
          session?.crm_record_id || stateData.crmRecordId || stateData.crm_record_id || null,
          session?.flow_session_id || null,
          inappSessionId,
          checkIn || stateData.selected_date || null,
          checkOut || null,
          stateData.selected_slot || null,
          subAmt,
          taxAmt,
          grandAmt,
          grandAmt,
          grandAmt,
          pricing.currency || "INR",
          fulfillmentStatus,
          `Survya In-App Experience (${experience.name}) [Ref: ${finalRef}]`,
          JSON.stringify({
            experienceId: experience.id,
            experience_id: experience.id,
            inapp_session_id: inappSessionId ? Number(inappSessionId) : null,
            slug: experience.slug,
            goalType,
            nights,
            selectedItemTitle: stateData.selectedItemTitle || null,
            selectedItems: Array.isArray(stateData.selectedItems) ? stateData.selectedItems : undefined,
            mealPlan: stateData.mealPlan || null,
            ratePlanId: stateData.ratePlanId || null
          }),
          JSON.stringify({
            utm_source: attrUtmSource,
            utm_medium: attrUtmMedium,
            utm_campaign: attrUtmCampaign,
            utm_content: attrUtmContent
          }),
          attrUtmSource,
          attrUtmMedium,
          attrUtmCampaign,
          attrUtmContent
        );

        if (txnRes?.lastInsertRowid && resolvedSourceChannel !== "IN_APP") {
          try {
            db.prepare("UPDATE universal_transactions SET source_channel = ? WHERE id = ?")
              .run(resolvedSourceChannel, txnRes.lastInsertRowid);
          } catch (_) {}
        }

        const txnItemsSource = Array.isArray(stateData.selectedItems) && stateData.selectedItems.length > 0
          ? stateData.selectedItems
          : [{
              id: Number(stateData.selectedItemId || 0) || null,
              title: stateData.selectedItemTitle || (isHospitalityOrBooking ? `${experience.name} Stay` : experience.name),
              quantity: Math.max(1, Number(stateData.quantity || 1)),
              unitPrice: Number((subAmt / Math.max(1, nights)).toFixed(2)),
              taxRate: (subAmt > 0 && taxAmt > 0)
                ? Number(((taxAmt / subAmt) * 100).toFixed(2))
                : Number(pricing.breakdown?.taxPercent ?? pricing.breakdown?.tax_percent ?? 0) || 0,
              taxAmount: taxAmt,
              lineTotal: grandAmt
            }];

        if (txnRes?.lastInsertRowid) {
          for (const line of txnItemsSource) {
            db.prepare(`
              INSERT INTO universal_transaction_items (
                tenant_id, transaction_id, catalog_item_id, item_title,
                inventory_mode, quantity, duration_units, unit_label,
                unit_price, tax_percent, tax_amount, line_total, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
            `).run(
              numericTenantId,
              txnRes.lastInsertRowid,
              Number(line.id || line.roomTypeId || stateData.selectedItemId || 0) || null,
              line.title || stateData.selectedItemTitle || experience.name,
              isHospitalityOrBooking ? "DATE_RANGE" : "UNIT_STOCK",
              Math.max(1, Number(line.quantity || 1)),
              nights,
              isHospitalityOrBooking ? "night" : "unit",
              Number(line.unitPrice || 0),
              Number(line.taxRate ?? line.gstPercent ?? 0),
              Number(line.taxAmount ?? line.gstAmount ?? 0),
              Number(line.lineTotal ?? grandAmt)
            );
          }
        }
      }
    } catch (txnErr) {
      console.warn("[businessGoalService] universal_transactions sync warning:", txnErr.message);
    }
  }

  return {
    completed: true,
    outcomeId,
    goalType,
    eventName,
    referenceCode: finalRef,
    monetaryValue: pricing.grandTotal,
    currency: pricing.currency,
    emailNotification: emailRes
  };
}

function listGoalOutcomes(tenantId = 1, { experienceId = null, limit = 50 } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  let sql = `
    SELECT b.*, e.name as experience_name, e.slug as experience_slug
    FROM business_goal_outcomes b
    JOIN inapp_experiences e ON e.id = b.experience_id
    WHERE b.tenant_id = ?
  `;
  const params = [numericTenantId];
  const numericExpId = Number(experienceId);
  if (experienceId && Number.isFinite(numericExpId) && numericExpId > 0) {
    sql += " AND b.experience_id = ?";
    params.push(numericExpId);
  }
  sql += " ORDER BY b.id DESC LIMIT ?";
  params.push(Math.max(1, Math.min(200, Number(limit) || 50)));
  return db.prepare(sql).all(...params);
}

export {
  GOAL_EVENT_MAP,
  resolveIdentityFromState,
  resolveStayDates,
  resolveAuthoritativeTotal,
  recordGoalCompletion,
  listGoalOutcomes
};

export default {
  GOAL_EVENT_MAP,
  resolveIdentityFromState,
  resolveStayDates,
  resolveAuthoritativeTotal,
  recordGoalCompletion,
  listGoalOutcomes
};