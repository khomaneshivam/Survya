import { db, isWorkspaceAdmin } from "../../../shared/index.js";
import { inventoryService, hospitalityAvailabilityService } from "../../hospitality/index.js";
// inventoryService imported above

/**
 * Format phone number to clean E.164 without leading '+'
 */
function cleanPhoneNumber(phone) {
  if (!phone) return "";
  let digits = String(phone).replace(/\D/g, "");
  if (digits.length === 10) {
    digits = "91" + digits; // Default India prefix
  }
  return digits;
}

/**
 * Audit log helper
 */
function logAudit(tenantId, userId, action, targetId, details) {
  try {
    db.prepare(`
      INSERT INTO audit_logs (tenant_id, user_id, action, target_id, details, created_at)
      VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(tenantId || 1, userId || null, action, String(targetId || ""), details ? JSON.stringify(details) : null);
  } catch (e) {
    // Non-blocking
  }
}

/**
 * Upsert Contact (PRD PR-004)
 */
function upsertContact(tenantId = 1, phone, name = null, email = null, source = "WHATSAPP") {
  const cleanPhone = cleanPhoneNumber(phone);
  if (!cleanPhone) {
    throw new Error("Valid phone number required for contact upsert.");
  }

  const existing = db.prepare(`
    SELECT * FROM contacts WHERE tenant_id = ? AND phone_e164 = ?
  `).get(tenantId, cleanPhone);

  if (existing) {
    const updatedName = (name && String(name).trim()) || existing.name;
    const updatedEmail = (email && String(email).trim()) || existing.email;
    db.prepare(`
      UPDATE contacts 
      SET name = ?, email = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(updatedName, updatedEmail, existing.id);

    return db.prepare("SELECT * FROM contacts WHERE id = ?").get(existing.id);
  }

  const res = db.prepare(`
    INSERT INTO contacts (tenant_id, phone_e164, name, email, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `).run(tenantId, cleanPhone, name || "WhatsApp Guest", email || null, source);

  const contactId = res.lastInsertRowid;

  // Record consent history
  try {
    db.prepare(`
      INSERT INTO contact_consents (tenant_id, contact_id, purpose, status, source, captured_at)
      VALUES (?, ?, 'BOOKING', 'GRANTED', 'WHATSAPP_INBOUND', CURRENT_TIMESTAMP)
    `).run(tenantId, contactId);
  } catch (e) {}

  return db.prepare("SELECT * FROM contacts WHERE id = ?").get(contactId);
}

/**
 * Create Enquiry (PRD PR-007, PR-008)
 */
function createEnquiry(tenantId = 1, data = {}, userId = "system") {
  const {
    property_id = 1,
    phone,
    guest_name,
    email,
    check_in,
    check_out,
    adults = 2,
    children = 0,
    rooms_requested = 1,
    room_type_id = null,
    room_preference = null,
    preferences = {},
    flow_session_id = null,
    conversation_id = null,
    notes = null
  } = data;

  const cleanPhone = cleanPhoneNumber(phone);
  if (!cleanPhone) {
    throw new Error("Guest phone number is required.");
  }
  if (!check_in || !check_out) {
    throw new Error("Check-in and Check-out dates are required.");
  }

  // PR-008: Date validation - check_out must be later than check_in
  const cin = new Date(check_in);
  const cout = new Date(check_out);
  if (isNaN(cin.getTime()) || isNaN(cout.getTime())) {
    throw new Error("Invalid date format provided for check-in or check-out.");
  }
  if (cout <= cin) {
    throw new Error("Check-out date must be strictly after check-in date.");
  }

  // Idempotency check by flow_session_id (PRD PR-007)
  if (flow_session_id) {
    const existingEnquiry = db.prepare(`
      SELECT * FROM booking_enquiries WHERE tenant_id = ? AND flow_session_id = ?
    `).get(tenantId, flow_session_id);
    if (existingEnquiry) {
      return getEnquiryById(tenantId, existingEnquiry.id); // Return existing enriched enquiry without duplicate creation
    }
  }

  // Upsert Contact
  const contact = upsertContact(tenantId, cleanPhone, guest_name, email, "BOOKING_ENQUIRY");

  const numAdults = Math.max(1, Number(adults) || 1);
  const numChildren = Math.max(0, Number(children) || 0);
  const numRooms = Math.max(1, Number(rooms_requested) || 1);

  // Validate room_type_id if provided
  let validRoomTypeId = null;
  let resolvedPref = room_preference;
  if (room_type_id) {
    const rt = db.prepare("SELECT id, name FROM room_types WHERE tenant_id = ? AND id = ?").get(tenantId, room_type_id);
    if (rt) {
      validRoomTypeId = rt.id;
      if (!resolvedPref) resolvedPref = rt.name;
    }
  }

  const assignedTo = data.assigned_to || (userId && userId !== "system" ? userId : null);

  const res = db.prepare(`
    INSERT INTO booking_enquiries (
      tenant_id, property_id, contact_id, conversation_id, flow_session_id,
      guest_name, phone_e164, check_in, check_out, adults, children,
      rooms_requested, room_type_id, room_preference, preferences_json,
      status, assigned_to, follow_up_at, notes, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      'NEW', ?, NULL, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
  `).run(
    tenantId,
    property_id,
    contact.id,
    conversation_id || null,
    flow_session_id || null,
    guest_name || contact.name || "Guest",
    cleanPhone,
    check_in,
    check_out,
    numAdults,
    numChildren,
    numRooms,
    validRoomTypeId,
    resolvedPref || null,
    preferences ? JSON.stringify(preferences) : null,
    assignedTo,
    notes || null
  );

  const enquiryId = res.lastInsertRowid;
  logAudit(tenantId, userId, "ENQUIRY_CREATED", enquiryId, {
    guest_name,
    phone: cleanPhone,
    check_in,
    check_out,
    flow_session_id
  });

  return getEnquiryById(tenantId, enquiryId);
}

/**
 * List booking enquiries with filtering (PRD Section 8: GET /api/v1/enquiries)
 */
function listEnquiries(tenantId = 1, filters = {}) {
  const { status, search, assigned_to, date_from, date_to, limit = 50, offset = 0, scopedUserId, scopedUserName, isAdmin } = filters;

  let sql = `
    SELECT e.*, 
           c.email as guest_email,
           r.name as room_type_name,
           r.base_rate as room_base_rate,
           u.name as assigned_to_name,
           (SELECT COUNT(*) FROM quotes q WHERE q.enquiry_id = e.id) as quote_count,
           (SELECT q.total FROM quotes q WHERE q.enquiry_id = e.id ORDER BY q.id DESC LIMIT 1) as latest_quote_total,
           (SELECT q.status FROM quotes q WHERE q.enquiry_id = e.id ORDER BY q.id DESC LIMIT 1) as latest_quote_status
    FROM booking_enquiries e
    JOIN contacts c ON e.contact_id = c.id
    LEFT JOIN room_types r ON e.room_type_id = r.id
    LEFT JOIN users u ON e.assigned_to = u.id
    WHERE e.tenant_id = ?
  `;
  const params = [tenantId];
  let countSql = "SELECT COUNT(*) as total FROM booking_enquiries e WHERE e.tenant_id = ?";
  const countParams = [tenantId];

  // Enforce account isolation: non-admins strictly see only enquiries assigned to them
  if (isAdmin === false || (scopedUserId && !isAdmin)) {
    sql += " AND (e.assigned_to = ? OR e.assigned_to = ?)";
    params.push(scopedUserId, scopedUserName || scopedUserId);
    countSql += " AND (e.assigned_to = ? OR e.assigned_to = ?)";
    countParams.push(scopedUserId, scopedUserName || scopedUserId);
  } else if (assigned_to) {
    if (assigned_to === "UNASSIGNED") {
      sql += " AND (e.assigned_to IS NULL OR e.assigned_to = '')";
      countSql += " AND (e.assigned_to IS NULL OR e.assigned_to = '')";
    } else {
      sql += " AND e.assigned_to = ?";
      params.push(assigned_to);
      countSql += " AND e.assigned_to = ?";
      countParams.push(assigned_to);
    }
  }

  if (status && String(status).toUpperCase() !== "ALL") {
    sql += " AND e.status = ?";
    params.push(String(status).toUpperCase());
    countSql += " AND e.status = ?";
    countParams.push(String(status).toUpperCase());
  }

  if (date_from) {
    sql += " AND e.check_in >= ?";
    params.push(date_from);
    countSql += " AND e.check_in >= ?";
    countParams.push(date_from);
  }

  if (date_to) {
    sql += " AND e.check_in <= ?";
    params.push(date_to);
    countSql += " AND e.check_in <= ?";
    countParams.push(date_to);
  }

  if (search && String(search).trim()) {
    const term = `%${String(search).trim()}%`;
    sql += " AND (e.guest_name LIKE ? OR e.phone_e164 LIKE ? OR e.room_preference LIKE ?)";
    params.push(term, term, term);
    countSql += " AND (e.guest_name LIKE ? OR e.phone_e164 LIKE ? OR e.room_preference LIKE ?)";
    countParams.push(term, term, term);
  }

  sql += " ORDER BY e.id DESC LIMIT ? OFFSET ?";
  params.push(Number(limit) || 50, Number(offset) || 0);

  const enquiries = db.prepare(sql).all(...params);
  const total = db.prepare(countSql).get(...countParams)?.total || 0;

  return { total, enquiries };
}

/**
 * Get Enquiry by ID with quotes, contact, and live availability check (PRD Section 8: GET /api/v1/enquiries/{id})
 */
function getEnquiryById(tenantId = 1, id) {
  const enquiry = db.prepare(`
    SELECT e.*, 
           c.email as guest_email,
           r.name as room_type_name,
           r.base_rate as room_base_rate,
           u.name as assigned_to_name
    FROM booking_enquiries e
    JOIN contacts c ON e.contact_id = c.id
    LEFT JOIN room_types r ON e.room_type_id = r.id
    LEFT JOIN users u ON e.assigned_to = u.id
    WHERE e.tenant_id = ? AND e.id = ?
  `).get(tenantId, id);

  if (!enquiry) return null;

  // Fetch all quotes for this enquiry
  const quotes = db.prepare(`
    SELECT q.*, u.name as created_by_name
    FROM quotes q
    LEFT JOIN users u ON q.created_by = u.id
    WHERE q.tenant_id = ? AND q.enquiry_id = ?
    ORDER BY q.id DESC
  `).all(tenantId, id);

  for (const q of quotes) {
    q.items = db.prepare(`
      SELECT * FROM quote_items WHERE quote_id = ? ORDER BY id ASC
    `).all(q.id);
  }

  // Check stay availability against manual room inventory
  const availabilityCheck = inventoryService.checkStayAvailability(
    tenantId,
    enquiry.check_in,
    enquiry.check_out,
    enquiry.room_type_id,
    enquiry.rooms_requested
  );

  // Fetch related customer replies / conversation if available
  const messages = db.prepare(`
    SELECT id, from_phone, customer_name, message_type, message_body, received_at, reply_text, reply_sent_at, reply_status
    FROM customer_replies
    WHERE from_phone = ? OR from_phone = ?
    ORDER BY id ASC
  `).all(enquiry.phone_e164, `+${enquiry.phone_e164}`);

  return {
    ...enquiry,
    quotes,
    availability_check: availabilityCheck,
    conversation_history: messages
  };
}

/**
 * Update Enquiry (PRD PR-014, Section 9.1: Status, assignment, notes, follow-up)
 */
function updateEnquiry(tenantId = 1, id, data = {}, userId = "system") {
  const existing = getEnquiryById(tenantId, id);
  if (!existing) {
    throw new Error("Enquiry not found.");
  }

  const ALLOWED_STATUSES = ["NEW", "QUALIFIED", "QUOTED", "WON", "CONFIRMED", "LOST", "CANCELLED"];
  let newStatus = existing.status;

  if (data.status) {
    const s = String(data.status).toUpperCase();
    if (!ALLOWED_STATUSES.includes(s)) {
      throw new Error(`Invalid status '${data.status}'. Allowed: ${ALLOWED_STATUSES.join(", ")}`);
    }
    // Section 9.1: "Only staff can mark an enquiry Won in Phase 1; require a note or reason if marked Lost."
    if (s === "LOST" && !data.lost_reason && !data.notes && !existing.lost_reason && !existing.notes) {
      throw new Error("A reason or note is required when marking an enquiry as LOST.");
    }
    newStatus = s;
  }

  const assigned_to = data.assigned_to !== undefined ? (data.assigned_to || null) : existing.assigned_to;
  const follow_up_at = data.follow_up_at !== undefined ? (data.follow_up_at || null) : existing.follow_up_at;
  const notes = data.notes !== undefined ? String(data.notes) : existing.notes;
  const lost_reason = data.lost_reason !== undefined ? String(data.lost_reason) : existing.lost_reason;
  const room_type_id = data.room_type_id !== undefined ? Number(data.room_type_id) : existing.room_type_id;

  const isConfirmingNewRoomBooking =
    (newStatus === "WON" || newStatus === "CONFIRMED") &&
    existing.status !== "WON" &&
    existing.status !== "CONFIRMED" &&
    room_type_id &&
    existing.check_in &&
    existing.check_out;

  db.prepare("START TRANSACTION").run();
  try {
    if (isConfirmingNewRoomBooking) {
      db.prepare("SELECT id FROM room_types WHERE id = ? AND tenant_id = ? FOR UPDATE").get(room_type_id, tenantId);
      const hospAvail = hospitalityAvailabilityService;
      const avail = hospAvail.checkRoomAvailability(
        existing.property_id || 1,
        room_type_id,
        existing.check_in,
        existing.check_out,
        existing.rooms_requested || 1,
        tenantId
      );
      if (!avail.available) {
        const err = new Error("Overbooking prevented: Insufficient room availability for selected dates.");
        err.statusCode = 409;
        err.code = "OVERBOOKING_PREVENTED";
        throw err;
      }
    }

    db.prepare(`
      UPDATE booking_enquiries
      SET status = ?, assigned_to = ?, follow_up_at = ?, notes = ?, lost_reason = ?, room_type_id = ?, updated_at = CURRENT_TIMESTAMP
      WHERE tenant_id = ? AND id = ?
    `).run(newStatus, assigned_to, follow_up_at, notes, lost_reason, room_type_id, tenantId, id);

    db.prepare("COMMIT").run();
  } catch (err) {
    try { db.prepare("ROLLBACK").run(); } catch (_) {}
    throw err;
  }

  logAudit(tenantId, userId, "ENQUIRY_UPDATED", id, {
    old_status: existing.status,
    new_status: newStatus,
    assigned_to,
    follow_up_at,
    lost_reason
  });

  if (newStatus === "WON" || newStatus === "CONFIRMED") {
    try {
      syncWonEnquiryToFulfillmentAndCrm(tenantId, id);
    } catch (syncErr) {
      console.warn("[enquiryService] Won enquiry sync warning:", syncErr.message);
    }
  }

  return getEnquiryById(tenantId, id);
}

/**
 * Synchronize a Won or Confirmed enquiry to universal_transactions and CRM fulfillment idempotently.
 */
function syncWonEnquiryToFulfillmentAndCrm(tenantId = 1, enquiryId) {
  const enquiry = getEnquiryById(tenantId, enquiryId);
  if (!enquiry || (enquiry.status !== "WON" && enquiry.status !== "CONFIRMED")) return null;

  const refCode = `TXN-ENQ-${enquiry.id}`;
  const inappSessionMatch = /^inapp_(\d+)$/i.exec(String(enquiry.flow_session_id || "").trim());
  const inappSessionId = inappSessionMatch ? inappSessionMatch[1] : null;
  const srvRefMatch = /\[Ref:\s*(SRV-[A-Z0-9-]+)\]/i.exec(String(enquiry.notes || ""));
  const linkedSrvRef = srvRefMatch ? srvRefMatch[1] : null;

  // Locate either this enquiry's own TXN-ENQ-* row OR an already-created paired SRV-* transaction
  let existingTxn = db.prepare(`
    SELECT * FROM universal_transactions
    WHERE tenant_id = ? AND delete_status = 0 AND reference_code = ?
    LIMIT 1
  `).get(tenantId, refCode);

  if (!existingTxn && (inappSessionId || linkedSrvRef)) {
    existingTxn = db.prepare(`
      SELECT * FROM universal_transactions
      WHERE tenant_id = ? AND delete_status = 0
        AND (
          (? IS NOT NULL AND reference_code = ?)
          OR (? IS NOT NULL AND inapp_session_id = ?)
        )
      ORDER BY id ASC
      LIMIT 1
    `).get(tenantId, linkedSrvRef, linkedSrvRef, inappSessionId, inappSessionId);
  }

  // Get latest quote if any
  const latestQuote = enquiry.quotes && enquiry.quotes.length > 0 ? enquiry.quotes[0] : null;
  const grandTotal = Number(latestQuote?.total || 0);
  const subtotal = Number(latestQuote?.subtotal || grandTotal);
  const tax = Number(latestQuote?.tax_total || latestQuote?.tax || 0);

  // Build authoritative itemized rows from quote or enquiry stay attributes
  const buildTransactionItemsPayload = () => {
    let parsedQuoteItems = [];
    if (latestQuote?.items_json) {
      try {
        const raw = typeof latestQuote.items_json === "string" ? JSON.parse(latestQuote.items_json) : latestQuote.items_json;
        if (Array.isArray(raw)) parsedQuoteItems = raw;
      } catch (_) {}
    }

    let stayNights = 1;
    if (enquiry.check_in && enquiry.check_out) {
      const diff = Math.round((new Date(enquiry.check_out) - new Date(enquiry.check_in)) / 86400000);
      if (diff > 0) stayNights = diff;
    }
    const taxPct = subtotal > 0 && tax > 0 ? Number(((tax / subtotal) * 100).toFixed(2)) : 0;

    if (parsedQuoteItems.length > 0) {
      const totalLineSub = parsedQuoteItems.reduce((s, it) => s + Number(it.amount || (Number(it.quantity || 1) * Number(it.nights || stayNights) * Number(it.unit_rate || 0))), 0);
      return parsedQuoteItems.map((it) => {
        const qty = Math.max(1, Number(it.quantity || 1));
        const nights = Math.max(1, Number(it.nights || stayNights));
        const lineSub = Number(it.amount ?? (qty * nights * Number(it.unit_rate || 0)));
        const unitPrice = Number(it.unit_rate ?? (lineSub / (qty * nights)));
        const ratio = totalLineSub > 0 ? (lineSub / totalLineSub) : (1 / parsedQuoteItems.length);
        const lineTax = Number((tax * ratio).toFixed(2));
        return {
          item_title: it.description || enquiry.room_type_name || enquiry.room_preference || `Stay (${nights} night${nights === 1 ? "" : "s"})`,
          quantity: qty,
          duration_units: nights,
          unit_label: "night",
          unit_price: Number(unitPrice.toFixed(2)),
          tax_percent: taxPct,
          tax_amount: lineTax,
          line_total: Number((lineSub + lineTax).toFixed(2))
        };
      });
    }

    const fallbackTitle = `${enquiry.room_type_name || enquiry.room_preference || "Hospitality Stay"}${stayNights > 0 ? ` (${stayNights} night${stayNights === 1 ? "" : "s"})` : ""}`;
    const roomsQty = Math.max(1, Number(enquiry.rooms_requested || 1));
    const unitRate = subtotal > 0 ? Number((subtotal / (roomsQty * stayNights)).toFixed(2)) : 0;
    return [{
      item_title: fallbackTitle,
      quantity: roomsQty,
      duration_units: stayNights,
      unit_label: "night",
      unit_price: unitRate,
      tax_percent: taxPct,
      tax_amount: tax,
      line_total: grandTotal || Number((subtotal + tax).toFixed(2))
    }];
  };

  if (existingTxn) {
    // Reconcile metadata & ensure paired transaction is linked cleanly without creating duplicates
    try {
      const curMeta = existingTxn.metadata_json
        ? (typeof existingTxn.metadata_json === "string" ? JSON.parse(existingTxn.metadata_json) : existingTxn.metadata_json)
        : {};
      const mergedMeta = {
        ...curMeta,
        enquiry_id: enquiry.id,
        enquiry_ref: refCode,
        room_preference: enquiry.room_preference || curMeta.room_preference || null,
        room_type_id: enquiry.room_type_id || curMeta.room_type_id || null,
        room_type_name: enquiry.room_type_name || curMeta.room_type_name || null
      };
      db.prepare(`
        UPDATE universal_transactions
        SET metadata_json = ?, fulfillment_status = 'CONFIRMED', updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(JSON.stringify(mergedMeta), existingTxn.id);

      const itemCount = Number(db.prepare("SELECT COUNT(*) as c FROM universal_transaction_items WHERE transaction_id = ?").get(existingTxn.id)?.c || 0);
      if (itemCount === 0) {
        const items = buildTransactionItemsPayload();
        for (const item of items) {
          db.prepare(`
            INSERT INTO universal_transaction_items (
              tenant_id, transaction_id, item_title, inventory_mode, quantity,
              duration_units, unit_label, unit_price, tax_percent, tax_amount, line_total, created_at
            ) VALUES (?, ?, ?, 'DATE_RANGE', ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          `).run(
            tenantId, existingTxn.id, item.item_title, item.quantity,
            item.duration_units, item.unit_label, item.unit_price,
            item.tax_percent, item.tax_amount, item.line_total
          );
        }
      }
    } catch (_) {}
  } else {
    try {
      const ins = db.prepare(`
        INSERT INTO universal_transactions (
          tenant_id, reference_code, transaction_type, source_channel,
          customer_phone, customer_name, customer_email,
          inapp_session_id,
          service_date, service_end_date,
          subtotal_amount, tax_amount, grand_total,
          deposit_due, amount_paid, balance_due,
          currency, payment_status, fulfillment_status,
          notes, metadata_json, created_at, updated_at
        ) VALUES (
          ?, ?, 'HOSPITALITY_STAY', 'CRM_ENQUIRY',
          ?, ?, ?,
          ?,
          ?, ?,
          ?, ?, ?,
          0, ?, 0,
          'INR', 'PAID', 'CONFIRMED',
          ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        )
      `).run(
        tenantId,
        refCode,
        enquiry.phone_e164,
        enquiry.guest_name || "Guest",
        enquiry.guest_email || null,
        inappSessionId,
        enquiry.check_in ? String(enquiry.check_in).split("T")[0] : null,
        enquiry.check_out ? String(enquiry.check_out).split("T")[0] : null,
        subtotal,
        tax,
        grandTotal,
        grandTotal,
        enquiry.notes || `Booking confirmed from Enquiry #${enquiry.id}`,
        JSON.stringify({
          enquiry_id: enquiry.id,
          enquiry_ref: refCode,
          room_preference: enquiry.room_preference,
          room_type_id: enquiry.room_type_id,
          room_type_name: enquiry.room_type_name
        })
      );

      if (ins?.lastInsertRowid) {
        const items = buildTransactionItemsPayload();
        for (const item of items) {
          db.prepare(`
            INSERT INTO universal_transaction_items (
              tenant_id, transaction_id, item_title, inventory_mode, quantity,
              duration_units, unit_label, unit_price, tax_percent, tax_amount, line_total, created_at
            ) VALUES (?, ?, ?, 'DATE_RANGE', ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          `).run(
            tenantId, ins.lastInsertRowid, item.item_title, item.quantity,
            item.duration_units, item.unit_label, item.unit_price,
            item.tax_percent, item.tax_amount, item.line_total
          );
        }
      }
    } catch (err) {
      console.warn("[enquiryService] Failed to insert universal_transaction for enquiry:", err.message);
    }
  }

  // Update latest quote to ACCEPTED if it was DRAFT or SENT
  if (latestQuote && (latestQuote.status === "DRAFT" || latestQuote.status === "SENT")) {
    try {
      db.prepare("UPDATE quotes SET status = 'ACCEPTED', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(latestQuote.id);
    } catch (_) {}
  }

  return true;
}

/**
 * Tenant Dashboard Summary (PRD Section 8: GET /api/v1/dashboard/summary)
 */
function getDashboardSummary(tenantId = 1, user = null) {
  // isWorkspaceAdmin imported at module top
  const isNonAdmin = Boolean(user) && !isWorkspaceAdmin(user);
  const userFilterSql = isNonAdmin ? " AND (assigned_to = ? OR assigned_to = ?)" : "";
  const userFilterParams = isNonAdmin ? [user.id, user.name || user.id] : [];

  // Counts by status
  const statuses = ["NEW", "QUALIFIED", "QUOTED", "WON", "CONFIRMED", "LOST", "CANCELLED"];
  const counts = { TOTAL: 0 };
  for (const s of statuses) {
    counts[s] = 0;
  }

  const rows = db.prepare(`
    SELECT status, COUNT(*) as c 
    FROM booking_enquiries 
    WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ${userFilterSql}
    GROUP BY status
  `).all(tenantId, ...userFilterParams);

  let total = 0;
  for (const r of rows) {
    counts[r.status] = r.c;
    total += r.c;
  }
  counts.TOTAL = total;

  // Financial quotation metrics (use LATEST quote per enquiry to prevent multi-quote WON inflation)
  const financialUserFilterSql = isNonAdmin ? " AND (e.assigned_to = ? OR e.assigned_to = ?)" : "";
  const financialUserFilterParams = isNonAdmin ? [user.id, user.name || user.id] : [];
  const financial = db.prepare(`
    SELECT 
      COUNT(q.id) as total_quotes,
      COALESCE(SUM(
        CASE WHEN e.status NOT IN ('CANCELLED', 'LOST')
          AND q.id = (SELECT q2.id FROM quotes q2 WHERE q2.enquiry_id = q.enquiry_id ORDER BY q2.id DESC LIMIT 1)
          AND NOT EXISTS (
            SELECT 1 FROM universal_transactions ut
            WHERE ut.tenant_id = e.tenant_id
              AND COALESCE(ut.delete_status, 0) = 0
              AND ut.payment_status IN ('PAID', 'PARTIALLY_PAID', 'SETTLED')
              AND (
                ut.reference_code = CONCAT('TXN-ENQ-', e.id)
                OR JSON_EXTRACT(ut.metadata_json, '$.enquiry_id') = e.id
                OR (e.flow_session_id IS NOT NULL AND e.flow_session_id = CONCAT('inapp_', ut.inapp_session_id))
                OR (e.notes IS NOT NULL AND e.notes LIKE CONCAT('%[Ref: ', ut.reference_code, ']%'))
                OR (
                  ut.customer_phone IS NOT NULL AND e.phone_e164 IS NOT NULL
                  AND RIGHT(ut.customer_phone, 10) = RIGHT(e.phone_e164, 10)
                  AND SUBSTR(COALESCE(ut.service_date, ''), 1, 10) = SUBSTR(COALESCE(e.check_in, ''), 1, 10)
                  AND ABS(COALESCE(ut.grand_total, 0) - COALESCE(q.total, 0)) < 0.01
                )
              )
          )
        THEN q.total ELSE 0 END
      ), 0) as uninvoiced_pipeline_quotes_value,
      COALESCE(SUM(
        CASE WHEN e.status IN ('WON', 'CONFIRMED')
          AND q.id = (SELECT q2.id FROM quotes q2 WHERE q2.enquiry_id = q.enquiry_id ORDER BY q2.id DESC LIMIT 1)
          AND NOT EXISTS (
            SELECT 1 FROM universal_transactions ut
            WHERE ut.tenant_id = e.tenant_id
              AND COALESCE(ut.delete_status, 0) = 0
              AND ut.payment_status IN ('PAID', 'PARTIALLY_PAID', 'SETTLED')
              AND (
                ut.reference_code = CONCAT('TXN-ENQ-', e.id)
                OR JSON_EXTRACT(ut.metadata_json, '$.enquiry_id') = e.id
                OR (e.flow_session_id IS NOT NULL AND e.flow_session_id = CONCAT('inapp_', ut.inapp_session_id))
                OR (e.notes IS NOT NULL AND e.notes LIKE CONCAT('%[Ref: ', ut.reference_code, ']%'))
                OR (
                  ut.customer_phone IS NOT NULL AND e.phone_e164 IS NOT NULL
                  AND RIGHT(ut.customer_phone, 10) = RIGHT(e.phone_e164, 10)
                  AND SUBSTR(COALESCE(ut.service_date, ''), 1, 10) = SUBSTR(COALESCE(e.check_in, ''), 1, 10)
                  AND ABS(COALESCE(ut.grand_total, 0) - COALESCE(q.total, 0)) < 0.01
                )
              )
          )
        THEN q.total ELSE 0 END
      ), 0) as uninvoiced_quotes_won_revenue,
      COALESCE(AVG(q.total), 0) as avg_quote_value
    FROM quotes q
    JOIN booking_enquiries e ON q.enquiry_id = e.id
    WHERE q.tenant_id = ? AND COALESCE(e.delete_status, 0) = 0 ${financialUserFilterSql}
  `).get(tenantId, ...financialUserFilterParams);

  // Reconcile paid revenue from unique non-duplicate universal_transactions
  let universalPaidRevenue = 0;
  try {
    const utRow = db.prepare(`
      SELECT COALESCE(SUM(GREATEST(COALESCE(ut.amount_paid, 0), CASE WHEN ut.payment_status IN ('PAID', 'SETTLED') THEN COALESCE(ut.grand_total, 0) ELSE 0 END)), 0) as revenue_inr
      FROM universal_transactions ut
      WHERE ut.tenant_id = ? AND COALESCE(ut.delete_status, 0) = 0
        AND ut.payment_status IN ('PAID', 'PARTIALLY_PAID', 'SETTLED')
        AND NOT (
          ut.reference_code LIKE 'TXN-ENQ-%'
          AND EXISTS (
            SELECT 1 FROM universal_transactions srv
            WHERE srv.tenant_id = ut.tenant_id
              AND COALESCE(srv.delete_status, 0) = 0
              AND srv.id <> ut.id
              AND srv.reference_code NOT LIKE 'TXN-ENQ-%'
              AND srv.payment_status IN ('PAID', 'PARTIALLY_PAID', 'SETTLED')
              AND (
                (ut.inapp_session_id IS NOT NULL AND srv.inapp_session_id = ut.inapp_session_id)
                OR (JSON_EXTRACT(ut.metadata_json, '$.enquiry_id') IS NOT NULL AND JSON_EXTRACT(srv.metadata_json, '$.enquiry_id') = JSON_EXTRACT(ut.metadata_json, '$.enquiry_id'))
                OR (
                  ut.crm_record_id IS NOT NULL AND srv.crm_record_id = ut.crm_record_id
                  AND SUBSTR(COALESCE(srv.service_date, ''), 1, 10) = SUBSTR(COALESCE(ut.service_date, ''), 1, 10)
                  AND ABS(COALESCE(srv.grand_total, 0) - COALESCE(ut.grand_total, 0)) < 0.01
                )
                OR EXISTS (
                  SELECT 1 FROM booking_enquiries be
                  WHERE be.tenant_id = ut.tenant_id
                    AND CONCAT('TXN-ENQ-', be.id) = ut.reference_code
                    AND (
                      be.notes LIKE CONCAT('%[Ref: ', srv.reference_code, ']%')
                      OR (be.flow_session_id IS NOT NULL AND srv.inapp_session_id IS NOT NULL AND be.flow_session_id = CONCAT('inapp_', srv.inapp_session_id))
                    )
                )
                OR (
                  ut.customer_phone IS NOT NULL AND srv.customer_phone IS NOT NULL
                  AND RIGHT(ut.customer_phone, 10) = RIGHT(srv.customer_phone, 10)
                  AND SUBSTR(COALESCE(ut.service_date, ''), 1, 10) = SUBSTR(COALESCE(srv.service_date, ''), 1, 10)
                  AND ABS(COALESCE(ut.grand_total, 0) - COALESCE(srv.grand_total, 0)) < 0.01
                )
              )
          )
        )
    `).get(tenantId);
    universalPaidRevenue = Number(utRow?.revenue_inr || 0);
  } catch (_) {}

  const wonRevenueReconciled = Number(((financial?.uninvoiced_quotes_won_revenue || 0) + universalPaidRevenue).toFixed(2));
  const pipelineValueReconciled = Number(((financial?.uninvoiced_pipeline_quotes_value || 0) + universalPaidRevenue).toFixed(2));

  // Conversion rate: (WON + CONFIRMED) / (Total - Cancelled) or 0
  const activeEnquiryBase = (counts.TOTAL - (counts.CANCELLED || 0));
  const wonCountCombined = (counts.WON || 0) + (counts.CONFIRMED || 0);
  counts.WON_COMBINED = wonCountCombined;
  counts.OPEN_PIPELINE = Math.max(
    0,
    (counts.TOTAL || 0) - wonCountCombined - (counts.LOST || 0) - (counts.CANCELLED || 0)
  );
  const conversionRate = activeEnquiryBase > 0 
    ? Number(((wonCountCombined / activeEnquiryBase) * 100).toFixed(1))
    : 0;

  // Upcoming check-ins in IST (YYYY-MM-DD) combining booking_enquiries AND non-duplicate universal_transactions with consistent room labels
  const istNow = new Date(Date.now() + 330 * 60000);
  const todayStr = istNow.toISOString().split("T")[0];
  const enquiryCheckins = db.prepare(`
    SELECT e.id, e.guest_name, e.phone_e164, e.check_in, e.check_out, e.adults, e.children, e.status,
           e.flow_session_id, e.notes,
           COALESCE(NULLIF(r.name, ''), NULLIF(e.room_preference, ''), 'Room Stay') as room_type_name,
           'ENQUIRY' as source_type
    FROM booking_enquiries e
    LEFT JOIN room_types r ON e.room_type_id = r.id
    WHERE e.tenant_id = ? AND COALESCE(e.delete_status, 0) = 0
      AND SUBSTR(e.check_in, 1, 10) >= ? AND e.status NOT IN ('CANCELLED', 'LOST') ${financialUserFilterSql}
    ORDER BY SUBSTR(e.check_in, 1, 10) ASC
    LIMIT 6
  `).all(tenantId, todayStr, ...financialUserFilterParams);

  let txnCheckins = [];
  if (!isNonAdmin) {
    try {
      txnCheckins = db.prepare(`
        SELECT ut.id, ut.customer_name as guest_name, ut.customer_phone as phone_e164,
               ut.service_date as check_in, COALESCE(ut.service_end_date, ut.service_date) as check_out,
               1 as adults, 0 as children, ut.fulfillment_status as status,
               ut.reference_code as ref_code, ut.inapp_session_id, ut.metadata_json,
               COALESCE(
                 NULLIF(JSON_UNQUOTE(JSON_EXTRACT(ut.metadata_json, '$.room_type_name')), 'null'),
                 NULLIF(JSON_UNQUOTE(JSON_EXTRACT(ut.metadata_json, '$.room_preference')), 'null'),
                 (SELECT uti.item_title FROM universal_transaction_items uti WHERE uti.transaction_id = ut.id ORDER BY uti.id ASC LIMIT 1),
                 'Confirmed Stay'
               ) as room_type_name,
               'UNIVERSAL_TXN' as source_type
        FROM universal_transactions ut
        WHERE ut.tenant_id = ? AND COALESCE(ut.delete_status, 0) = 0
          AND ut.service_date IS NOT NULL AND ut.service_date >= ?
          AND ut.fulfillment_status IN ('CONFIRMED', 'PENDING', 'IN_PROGRESS')
        ORDER BY ut.service_date ASC
        LIMIT 8
      `).all(tenantId, todayStr);
    } catch (_) {}
  }

  // Deduplicate transactions that represent the exact same stay already listed in enquiryCheckins (and attach ref_code if matched)
  const enquiryIndexById = new Map(enquiryCheckins.map((e) => [Number(e.id), e]));
  const enquiryIndexByInapp = new Map(
    enquiryCheckins
      .filter((e) => /^inapp_(\d+)$/i.test(String(e.flow_session_id || "")))
      .map((e) => [String(e.flow_session_id).replace(/^inapp_/i, ""), e])
  );
  const dedupedTxnCheckins = [];
  for (const t of txnCheckins) {
    let meta = null;
    try { meta = typeof t.metadata_json === "string" ? JSON.parse(t.metadata_json) : t.metadata_json; } catch (_) {}
    const enqMatch = /^TXN-ENQ-(\d+)$/i.exec(String(t.ref_code || ""));
    const matchedEnq =
      (meta?.enquiry_id && enquiryIndexById.get(Number(meta.enquiry_id))) ||
      (enqMatch && enquiryIndexById.get(Number(enqMatch[1]))) ||
      (t.inapp_session_id && enquiryIndexByInapp.get(String(t.inapp_session_id))) ||
      enquiryCheckins.find((e) => e.notes && t.ref_code && String(e.notes).includes(`[Ref: ${t.ref_code}]`));

    if (matchedEnq) {
      if (!matchedEnq.ref_code && t.ref_code && !String(t.ref_code).startsWith("TXN-ENQ-")) {
        matchedEnq.ref_code = t.ref_code;
      }
      continue;
    }
    if (!String(t.ref_code || "").startsWith("TXN-ENQ-") || !dedupedTxnCheckins.some((x) => x.inapp_session_id && x.inapp_session_id === t.inapp_session_id)) {
      dedupedTxnCheckins.push(t);
    }
  }

  const upcomingCheckins = [...enquiryCheckins, ...dedupedTxnCheckins]
    .sort((a, b) => String(a.check_in || "").localeCompare(String(b.check_in || "")))
    .slice(0, 6);

  // Recent 6 enquiries
  const recentEnquiries = db.prepare(`
    SELECT e.id, e.guest_name, e.phone_e164, e.check_in, e.check_out, e.adults, e.status, e.created_at,
           r.name as room_type_name,
           (SELECT q.total FROM quotes q WHERE q.enquiry_id = e.id ORDER BY q.id DESC LIMIT 1) as quote_amount
    FROM booking_enquiries e
    LEFT JOIN room_types r ON e.room_type_id = r.id
    WHERE e.tenant_id = ? AND COALESCE(e.delete_status, 0) = 0 ${financialUserFilterSql}
    ORDER BY e.id DESC
    LIMIT 6
  `).all(tenantId, ...financialUserFilterParams);

  // Today's room availability snapshot
  const roomTypes = db.prepare(`
    SELECT r.id, r.name, r.base_rate,
           COALESCE(i.available_qty, 5) as today_available_qty,
           COALESCE(i.is_closed, 0) as today_is_closed
    FROM room_types r
    LEFT JOIN room_inventory_daily i ON r.id = i.room_type_id AND i.inventory_date = ?
    WHERE r.tenant_id = ? AND r.active = 1
  `).all(todayStr, tenantId);

  return {
    counts,
    financial: {
      total_quotes: financial?.total_quotes || 0,
      pipeline_value: pipelineValueReconciled,
      won_revenue: wonRevenueReconciled,
      won_count: wonCountCombined,
      quotes_won_revenue: financial?.uninvoiced_quotes_won_revenue || 0,
      universal_paid_revenue: universalPaidRevenue,
      avg_quote_value: Math.round(financial?.avg_quote_value || 0)
    },
    conversion_rate: conversionRate,
    upcoming_checkins: upcomingCheckins,
    recent_enquiries: recentEnquiries,
    room_types: roomTypes
  };
}

export {
  cleanPhoneNumber,
  upsertContact,
  createEnquiry,
  listEnquiries,
  getEnquiryById,
  updateEnquiry,
  getDashboardSummary,
  syncWonEnquiryToFulfillmentAndCrm
};

export default {
  cleanPhoneNumber,
  upsertContact,
  createEnquiry,
  listEnquiries,
  getEnquiryById,
  updateEnquiry,
  getDashboardSummary,
  syncWonEnquiryToFulfillmentAndCrm
};