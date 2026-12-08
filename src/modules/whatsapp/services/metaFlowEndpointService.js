import { db } from "../../../shared/index.js";
import { unifiedCatalogService } from "../../studio/index.js";
import { sendTextMessage } from "./metaWhatsAppService.js";
import broadcastEngine from "./broadcastEngine.js";

function resolveReceiptUrl(refCode) {
  const baseUrl = String(process.env.PUBLIC_APP_URL || "https://app.sarvya.com").replace(/\/+$/, "");
  return `${baseUrl}/api/v1/public/receipt/${encodeURIComponent(refCode)}`;
}

function generateReferenceCode(prefix = "SRV") {
  return `${prefix}-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}-${Date.now().toString().slice(-3)}`;
}

function resolveTenantContext(payload = {}) {
  const data = payload.data || {};
  let tenantId = Number(data.tenant_id || payload.tenant_id || 0) || null;
  let propertyId = Number(data.property_id || payload.property_id || 0) || null;
  let entityId = Number(data.entity_id || payload.entity_id || 0) || null;
  let flowSessionPhone = null;

  if (payload.flow_token) {
    try {
      const flowTok = db.prepare("SELECT tenant_id, clean_phone FROM flow_tokens WHERE token = ? LIMIT 1").get(payload.flow_token);
      if (flowTok) {
        tenantId = tenantId || Number(flowTok.tenant_id || 1);
        flowSessionPhone = flowTok.clean_phone || null;
      }
    } catch (_) {}

    try {
      const sess = db.prepare(`
        SELECT tenant_id, property_id, sender_phone
        FROM conversation_flow_sessions
        WHERE id = ? OR session_key = ?
        ORDER BY id DESC LIMIT 1
      `).get(payload.flow_token, payload.flow_token);
      if (sess) {
        tenantId = tenantId || Number(sess.tenant_id || 1);
        propertyId = propertyId || (sess.property_id ? Number(sess.property_id) : null);
        flowSessionPhone = flowSessionPhone || sess.sender_phone || null;
      }
    } catch (_) {}
  }

  if (!tenantId && propertyId) {
    try {
      const pRow = db.prepare("SELECT tenant_id FROM properties WHERE id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1").get(propertyId);
      if (pRow) tenantId = Number(pRow.tenant_id || 1);
    } catch (_) {}
  }

  return {
    tenantId: tenantId || 1,
    propertyId,
    entityId,
    flowSessionPhone
  };
}

/**
 * Meta WhatsApp Flows Data API v4.0 Endpoint Processor
 * Handles ping, INIT, multi-domain validation, live calculateUnifiedQuote,
 * atomic reserveUnifiedInventory, transaction/booking creation, #inbox logging, & WA confirmation.
 */
async function handleFlowAction(payload = {}, options = {}) {
  const action = payload?.action || "ping";
  const screen = payload?.screen || "";
  const data = payload?.data || {};
  const ctx = resolveTenantContext(payload);
  const tenantId = Number(options.tenantId || ctx.tenantId || 1);

  // 1. Health check ping
  if (action === "ping") {
    return {
      version: "3.0",
      data: {
        status: "active"
      }
    };
  }

  // 2. Initial Screen load (INIT)
  if (action === "INIT") {
    const unified = unifiedCatalogService.getUnifiedOfferings(tenantId, {
      propertyId: ctx.propertyId,
      entityId: ctx.entityId,
      readOnlySync: true
    });
    const dynamicOfferings = (unified.offerings || []).map((o) => ({
      id: String(o.id),
      title: `${o.name} - ₹${Number(o.basePrice || 0).toLocaleString("en-IN")}/${o.unitLabel || "unit"}`
    }));

    return {
      version: "3.0",
      screen: screen || "SELECT_OFFERING",
      data: {
        ...data,
        service_status: "online",
        dynamic_offerings: dynamicOfferings,
        dynamic_rooms: dynamicOfferings,
        available_dates: [
          new Date(Date.now() + 86400000).toISOString().split("T")[0],
          new Date(Date.now() + 172800000).toISOString().split("T")[0],
          new Date(Date.now() + 259200000).toISOString().split("T")[0]
        ]
      }
    };
  }

  // 3. Dynamic Data Exchange (Validation -> Live Quote -> Atomic Reservation)
  if (action === "data_exchange") {
    const pricingMode = String(data.pricing_mode || "PER_NIGHT").toUpperCase();
    const checkIn = data.check_in || data.preferred_date || data.start_date || data.slot_date;
    const checkOut = data.check_out || data.end_date;
    const offeringId = Number(data.offering_id || data.room_type_id || data.item_id || 0) || null;
    const slotId = Number(data.slot_id || 0) || null;
    const quantity = Math.max(1, Number(data.quantity || data.rooms || data.seats || 1));
    const guests = Math.max(1, Number(data.guests || data.adults || 2));

    const errorMessages = {};
    if (checkIn) {
      const cin = new Date(checkIn);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (!isNaN(cin.getTime()) && cin < today) {
        errorMessages[data.check_in ? "check_in" : "slot_date"] = "Selected date cannot be in the past";
      }
    }
    if (checkIn && checkOut) {
      const cin = new Date(checkIn);
      const cout = new Date(checkOut);
      if (!isNaN(cin.getTime()) && !isNaN(cout.getTime()) && cout <= cin) {
        errorMessages.check_out = "Check-out date must be strictly after check-in date";
      }
    }

    if (offeringId) {
      const offering = unifiedCatalogService.getUnifiedOfferingById(tenantId, offeringId, {
        propertyId: ctx.propertyId,
        entityId: ctx.entityId,
        readOnlySync: true
      });
      if (offering && String(offering.pricingMode || pricingMode) === "PER_UNIT_MOQ") {
        const moq = Math.max(1, Number(offering.minOrderQty || offering.min_order_qty || 1));
        if (quantity < moq) {
          errorMessages.quantity = `Minimum order quantity is ${moq} ${offering.unitLabel || "units"}`;
        }
      }
    }

    if (Object.keys(errorMessages).length > 0) {
      return {
        version: "3.0",
        screen: screen || "SELECT_OFFERING",
        data: {
          ...data,
          error_messages: errorMessages
        }
      };
    }

    // Step B: Terminal Confirmation & Atomic Reservation
    const isCompleteStep = Boolean(data.complete_booking) || data.action_step === "CONFIRM_BOOKING" || screen === "QUOTE_SUMMARY";
    if (isCompleteStep && offeringId) {
      const customerName = String(data.customer_name || data.guest_name || "WhatsApp Guest").trim();
      const customerPhone = String(data.customer_phone || data.guest_phone || ctx.flowSessionPhone || "").replace(/\D/g, "");

      const quote = unifiedCatalogService.calculateUnifiedQuote(tenantId, {
        propertyId: ctx.propertyId,
        offeringId,
        itemId: offeringId,
        roomTypeId: offeringId,
        slotId,
        checkIn,
        checkOut,
        quantity,
        guests,
        pricingMode
      });

      const reservation = await unifiedCatalogService.reserveUnifiedInventory(tenantId, {
        propertyId: ctx.propertyId || quote.propertyId,
        offeringId,
        itemId: offeringId,
        roomTypeId: quote.roomTypeId || null,
        slotId,
        checkIn: quote.checkIn || checkIn,
        checkOut: quote.checkOut || checkOut,
        quantity,
        customerName,
        customerPhone,
        userId: "meta_flow_endpoint"
      });

      const refCode = generateReferenceCode(reservation.source === "HOSPITALITY_INVENTORY" ? "BK" : "SRV");
      const receiptUrl = resolveReceiptUrl(refCode);
      const grandTotal = Number(quote.grandTotal || 0);
      const subtotal = Number(quote.netSubtotal || quote.itemsSubtotal || grandTotal);
      const taxAmount = Number(quote.totalGst || 0);
      const offeringTitle = quote.items?.[0]?.title || reservation.roomName || reservation.title || "Confirmed Booking";

      // Persist booking_enquiries if Hospitality
      if (reservation.source === "HOSPITALITY_INVENTORY") {
        try {
          db.prepare(`
            INSERT INTO booking_enquiries (
              tenant_id, property_id, room_type_id, booking_ref, guest_name, guest_phone,
              check_in, check_out, adults, rooms_requested, room_preference,
              estimated_total, status, source, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', 'WHATSAPP_FLOW', UTC_TIMESTAMP(), UTC_TIMESTAMP())
          `).run(
            tenantId,
            reservation.propertyId || 1,
            reservation.roomTypeId,
            refCode,
            customerName,
            customerPhone || "0000000000",
            reservation.checkIn || checkIn,
            reservation.checkOut || checkOut,
            guests,
            quantity,
            offeringTitle,
            grandTotal
          );
        } catch (_) {}
      }

      // Persist universal_transactions + line item
      let txnId = null;
      try {
        const txnIns = db.prepare(`
          INSERT INTO universal_transactions (
            tenant_id, reference_code, transaction_type, source_channel,
            customer_phone, customer_name, service_date, service_end_date,
            subtotal_amount, tax_amount, grand_total, balance_due,
            currency, payment_status, fulfillment_status, metadata_json,
            created_by, created_at, updated_at
          ) VALUES (?, ?, ?, 'WHATSAPP_FLOW', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'UNPAID', 'CONFIRMED', ?, 'meta_flow_endpoint', UTC_TIMESTAMP(), UTC_TIMESTAMP())
        `).run(
          tenantId,
          refCode,
          reservation.source === "HOSPITALITY_INVENTORY" ? "BOOKING" : "ORDER",
          customerPhone || "0000000000",
          customerName,
          reservation.checkIn || checkIn || null,
          reservation.checkOut || checkOut || null,
          subtotal,
          taxAmount,
          grandTotal,
          grandTotal,
          quote.currency || "INR",
          JSON.stringify({ reservation, offeringId, quantity, guests })
        );
        txnId = txnIns.lastInsertRowid;

        db.prepare(`
          INSERT INTO universal_transaction_items (
            tenant_id, transaction_id, catalog_item_id, item_title,
            inventory_mode, quantity, unit_price, tax_percent, tax_amount, line_total
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          tenantId,
          txnId,
          offeringId,
          offeringTitle,
          pricingMode,
          quantity,
          Number(quote.items?.[0]?.unitPrice || subtotal),
          Number(quote.items?.[0]?.taxRate || quote.taxPercent || 12),
          taxAmount,
          grandTotal
        );
      } catch (_) {}

      const confirmText = `✅ *Confirmed: ${refCode}*\n*${offeringTitle}* (Qty: ${quantity})\nTotal: *₹${grandTotal.toLocaleString("en-IN")}*\nReceipt: ${receiptUrl}`;

      if (customerPhone) {
        const sender = typeof options.sendTextFn === "function" ? options.sendTextFn : sendTextMessage;
        try {
          await sender({
            to: customerPhone,
            body: confirmText,
            customCredentials: {
              ...(options.phoneNumberId ? { phoneNumberId: options.phoneNumberId } : {}),
              isSimulation: Boolean(options.isSimulation || data.is_simulation || payload.is_simulation)
            }
          });
        } catch (_) {}

        try {
          const nowIso = new Date().toISOString().replace("T", " ").substring(0, 19);
          db.prepare(`
            INSERT INTO customer_replies (
              wa_message_id, from_phone, customer_name, message_type,
              message_body, reply_text, reply_sent_at, reply_status,
              source, is_read, user_id, received_at, tenant_id
            ) VALUES (?, ?, ?, 'outbound', ?, ?, ?, 'AUTO_REPLIED', 'META_FLOW_V4', 1, 'bot', ?, ?)
          `).run(`mflow_${Date.now()}`, customerPhone, customerName, confirmText, confirmText, nowIso, nowIso, tenantId);
        } catch (_) {}

        broadcastEngine.emit("inbox:booking_confirmed", {
          tenantId,
          referenceCode: refCode,
          customerPhone,
          customerName,
          offeringTitle,
          grandTotal
        });
      }

      return {
        version: "3.0",
        screen: "BOOKING_CONFIRMED",
        data: {
          reference_code: refCode,
          receipt_url: receiptUrl,
          grand_total: grandTotal,
          confirmation_message: `Confirmed for ${customerName}! Total: ₹${grandTotal.toLocaleString("en-IN")}. View your receipt: ${receiptUrl}`
        }
      };
    }

    // Step A: Live Quote Calculation & Transition to QUOTE_SUMMARY
    const responseData = {
      ...data,
      verified: true,
      processed_at: new Date().toISOString()
    };

    if (offeringId) {
      const quote = unifiedCatalogService.calculateUnifiedQuote(tenantId, {
        propertyId: ctx.propertyId,
        offeringId,
        itemId: offeringId,
        roomTypeId: offeringId,
        slotId,
        checkIn,
        checkOut,
        quantity,
        guests,
        pricingMode
      });
      responseData.quote_summary = quote.receiptText || `Total: ₹${Number(quote.grandTotal || 0).toLocaleString("en-IN")}`;
      responseData.grand_total = Number(quote.grandTotal || 0);
      responseData.offering_id = String(offeringId);
      responseData.check_in = quote.checkIn || checkIn || "";
      responseData.check_out = quote.checkOut || checkOut || "";
      responseData.quantity = String(quantity);
    }

    const nextScreen = data.action_step === "PREVIEW_QUOTE" ? "QUOTE_SUMMARY" : (screen || "QUOTE_SUMMARY");
    return {
      version: "3.0",
      screen: nextScreen,
      data: responseData
    };
  }

  return {
    version: "3.0",
    data: {
      status: "success",
      message: "Request processed successfully."
    }
  };
}

export {
  handleFlowAction
};

export default {
  handleFlowAction
};