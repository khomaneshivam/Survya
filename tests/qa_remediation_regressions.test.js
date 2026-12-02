const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { db, initializeDatabase, getSetting, setSetting } = require("../src/config/database");
const config = require("../src/config/env");
const webhookService = require("../src/services/webhookService");
const webhookController = require("../src/controllers/webhookController");
const metaWhatsAppService = require("../src/services/metaWhatsAppService");
const enquiryService = require("../src/services/enquiryService");
const quotationService = require("../src/services/quotationService");
const universalFulfillmentService = require("../src/services/universal/universalFulfillmentService");
const hospitalityConfigService = require("../src/services/hospitalityConfigService");
const studioAnalyticsService = require("../src/services/studio/studioAnalyticsService");
const catalogService = require("../src/services/catalogService");
const inappExperienceService = require("../src/services/inapp/inappExperienceService");
const inappRuntimeService = require("../src/services/inapp/inappRuntimeService");
const { closeTestResources } = require("./helpers/testFixtures");

describe("QA P0-P2 Remediation Regressions", () => {
  let tenantId;
  let propertyId;

  before(() => {
    initializeDatabase();
    const slug = `qa_reg_${Date.now()}`;
    const tRes = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json)
      VALUES ('QA Regression Resort', ?, 'ACTIVE', 'GROWTH', 'HOSPITALITY', '["HOSPITALITY"]')
    `).run(slug);
    tenantId = Number(tRes.lastInsertRowid);

    db.prepare(`
      INSERT INTO business_entities (tenant_id, name, domain, active)
      VALUES (?, 'QA Regression Resort', 'HOSPITALITY', 1)
    `).run(tenantId);

    const prop = hospitalityConfigService.createProperty({
      name: "QA Regression Property",
      city: "Goa"
    }, tenantId, "qa_suite");
    propertyId = prop.id;
  });

  after(async () => {
    try {
      db.prepare("DELETE FROM business_goal_outcomes WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM inapp_sessions WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM inapp_form_fields WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM inapp_screens WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM inapp_experiences WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM universal_transaction_items WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM universal_transactions WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM quotes WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM booking_enquiries WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM catalog_items WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM hospitality_tax_rules WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM hospitality_rate_plans WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM hospitality_facilities WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM hospitality_room_images WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM hospitality_policies WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM room_types WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM properties WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM business_entities WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM customer_replies WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM contacts WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM tenants WHERE id = ?").run(tenantId);
    } catch (_) {}
    await closeTestResources();
  });

  test("1. Virtual inapp_<id> thread history & mark-read preserve prefix instead of stripping to digits", () => {
    const virtualPhone = `inapp_${Date.now() % 100000}`;
    db.prepare(`
      INSERT INTO customer_replies (
        tenant_id, wa_message_id, from_phone, customer_name, message_type, message_body, source, is_read, received_at
      ) VALUES (?, ?, ?, 'QA Guest', 'text', 'Started In-App Experience: Resort', 'IN_APP', 0, UTC_TIMESTAMP())
    `).run(tenantId, `wa_inapp_${Date.now()}`, virtualPhone);

    const hist = webhookService.getConversationMessages({ phone: virtualPhone, tenantId });
    assert.ok(hist.total >= 1, "Virtual inapp_<id> messages must load");
    assert.ok(hist.messages.some((m) => m.from_phone === virtualPhone));

    const markRes = webhookService.markConversationAsRead(virtualPhone, tenantId);
    assert.equal(markRes.updated, 1);
  });

  test("2. Hospitality overview checks active GST tax rules and syncs room_types into catalog_items", () => {
    const room = hospitalityConfigService.createRoomCategory(propertyId, {
      name: "Ocean Suite QA",
      room_code: "OS-QA",
      base_rate: 6200,
      max_adults: 2
    }, tenantId, "qa_suite");

    const linkedItem = db.prepare(`
      SELECT * FROM catalog_items
      WHERE tenant_id = ? AND JSON_EXTRACT(attributes_json, '$.room_type_id') = ?
    `).get(tenantId, room.id);
    assert.ok(linkedItem, "Creating a room category should sync a DATE_RANGE catalog_items row");
    assert.equal(linkedItem.title, "Ocean Suite QA");
    assert.equal(Number(linkedItem.base_price), 6200);

    const overviewBefore = hospitalityConfigService.getSetupOverview(propertyId, tenantId);
    assert.equal(overviewBefore.checks.tax_rules.passed, true, "Newly created property should have active GST tax rules");

    db.prepare("DELETE FROM hospitality_tax_rules WHERE property_id = ? AND tenant_id = ?").run(propertyId, tenantId);
    const overviewEmpty = hospitalityConfigService.getSetupOverview(propertyId, tenantId);
    assert.equal(overviewEmpty.checks.tax_rules.passed, false, "GST readiness check must reflect empty tax rules");
  });

  test("3. Empty-item TXN-ENQ-* receipt synthesizes line items & paired stays are not double-counted in revenue or transactions", () => {
    const room = hospitalityConfigService.createRoomCategory(propertyId, {
      name: "Family Villa QA",
      base_rate: 4000,
      max_adults: 4
    }, tenantId, "qa_suite");

    const enq = enquiryService.createEnquiry(tenantId, {
      property_id: propertyId,
      phone: "919876543211",
      guest_name: "Asha QA",
      check_in: "2027-01-10",
      check_out: "2027-01-11",
      room_type_id: room.id,
      room_preference: "Family Villa QA"
    }, "qa_suite");

    quotationService.createQuote(tenantId, enq.id, {
      currency: "INR",
      items: [{
        room_type_id: room.id,
        description: "Family Villa QA (1 night)",
        quantity: 1,
        nights: 1,
        unit_rate: 4000,
        amount: 4000
      }],
      tax_total: 480
    }, "qa_suite");

    enquiryService.updateEnquiry(tenantId, enq.id, { status: "CONFIRMED" }, "qa_suite");
    const refCode = `TXN-ENQ-${enq.id}`;
    const txn = universalFulfillmentService.getTransactionByRef(tenantId, refCode);
    assert.ok(txn, "TXN-ENQ record must exist");
    assert.ok(Array.isArray(txn.items) && txn.items.length >= 1, "Line items must be populated");

    // Simulate legacy empty items table row and confirm receipt synthesis still renders line items
    db.prepare("DELETE FROM universal_transaction_items WHERE transaction_id = ?").run(txn.id);
    const refetched = universalFulfillmentService.getTransactionByRef(tenantId, refCode);
    assert.ok(refetched.items.length >= 1, "Fallback synthesis must populate line items when DB items table is empty");
    const html = universalFulfillmentService.generatePrintableReceiptHtml(refetched, [], { name: "QA Resort" });
    assert.match(html, /Family Villa QA/);

    // Simulate paired SRV transaction referencing same enquiry & ensure Dashboard does not double-count
    db.prepare(`
      INSERT INTO universal_transactions (
        tenant_id, reference_code, transaction_type, source_channel,
        customer_phone, customer_name, service_date, service_end_date,
        subtotal_amount, tax_amount, grand_total, deposit_due, amount_paid, balance_due,
        currency, payment_status, fulfillment_status, metadata_json,
        active_status, delete_status, created_at, updated_at
      ) VALUES (
        ?, 'SRV-2027-QA001', 'BOOKING', 'IN_APP',
        '919876543211', 'Asha QA', '2027-01-10', '2027-01-11',
        4000, 480, 4480, 0, 4480, 0,
        'INR', 'PAID', 'CONFIRMED', ?, 1, 0, UTC_TIMESTAMP(), UTC_TIMESTAMP()
      )
    `).run(tenantId, JSON.stringify({ enquiry_id: enq.id, room_type_name: "Family Villa QA" }));

    const listed = universalFulfillmentService.listTransactions(tenantId, { limit: 20 });
    assert.equal(listed.data.length, 1, "Paired TXN-ENQ and SRV stay must deduplicate in listTransactions");
    assert.equal(listed.data[0].reference_code, "SRV-2027-QA001");

    const summary = enquiryService.getDashboardSummary(tenantId, null);
    assert.equal(summary.counts.WON_COMBINED, 1, "CONFIRMED enquiry should be included in combined won count");
    assert.equal(summary.financial.won_revenue, 4480, "Paired quote + TXN-ENQ + SRV stay must not triple-count ₹4,480 into ₹13,440");
  });

  test("4. Public receipt derives 12% GST when stored item row has tax_percent = 0 with tax > 0", () => {
    const txnRes = db.prepare(`
      INSERT INTO universal_transactions (
        tenant_id, reference_code, transaction_type, source_channel,
        customer_phone, customer_name, service_date, service_end_date,
        subtotal_amount, tax_amount, grand_total, deposit_due, amount_paid, balance_due,
        currency, payment_status, fulfillment_status, metadata_json,
        active_status, delete_status, created_at, updated_at
      ) VALUES (
        ?, 'SRV-114254-QA', 'BOOKING', 'IN_APP',
        '919876543299', 'Rohan QA', '2027-02-01', '2027-02-02',
        4000, 480, 4480, 0, 4480, 0,
        'INR', 'PAID', 'CONFIRMED', ?, 1, 0, UTC_TIMESTAMP(), UTC_TIMESTAMP()
      )
    `).run(tenantId, JSON.stringify({ room_type_name: "Konkan Resort Stay" }));

    db.prepare(`
      INSERT INTO universal_transaction_items (
        tenant_id, transaction_id, item_title,
        inventory_mode, quantity, duration_units, unit_label,
        unit_price, tax_percent, tax_amount, line_total, created_at
      ) VALUES (?, ?, 'Konkan Resort Stay', 'DATE_RANGE', 1, 1, 'night', 4000, 0, 480, 4480, UTC_TIMESTAMP())
    `).run(tenantId, txnRes.lastInsertRowid);

    const fetched = universalFulfillmentService.getTransactionByRef(tenantId, "SRV-114254-QA");
    assert.ok(fetched, "SRV-114254-QA receipt must load");
    assert.equal(fetched.items[0].tax_percent, 12, "Stored item with tax_percent=0 and tax=480 on 4000 must derive 12%");

    const html = universalFulfillmentService.generatePrintableReceiptHtml(fetched, fetched.items, { name: "Konkan Resort" });
    assert.match(html, />12%</, "Rendered receipt HTML must display 12% GST column");
  });

  test("5. Dashboard Confirmed Revenue deduplicates legacy unlinked TXN-ENQ-* + SRV-* pairs for the same guest and stay", () => {
    const beforeRevenue = enquiryService.getDashboardSummary(tenantId, null).financial.won_revenue;

    const room = hospitalityConfigService.createRoomCategory(propertyId, {
      name: "Seaside Cottage QA",
      base_rate: 4000,
      max_adults: 2
    }, tenantId, "qa_suite");

    const enq = enquiryService.createEnquiry(tenantId, {
      property_id: propertyId,
      phone: "919800001234",
      guest_name: "Meera QA",
      check_in: "2027-03-15",
      check_out: "2027-03-16",
      room_type_id: room.id,
      room_preference: "Seaside Cottage QA"
    }, "qa_suite");

    quotationService.createQuote(tenantId, enq.id, {
      currency: "INR",
      items: [{
        room_type_id: room.id,
        description: "Seaside Cottage QA (1 night)",
        quantity: 1,
        nights: 1,
        unit_rate: 4000,
        amount: 4000
      }],
      tax_total: 480
    }, "qa_suite");

    enquiryService.updateEnquiry(tenantId, enq.id, { status: "CONFIRMED" }, "qa_suite");

    // Simulate legacy unlinked SRV-* row without enquiry_id metadata or inapp_session_id
    db.prepare(`
      INSERT INTO universal_transactions (
        tenant_id, reference_code, transaction_type, source_channel,
        customer_phone, customer_name, service_date, service_end_date,
        subtotal_amount, tax_amount, grand_total, deposit_due, amount_paid, balance_due,
        currency, payment_status, fulfillment_status, metadata_json,
        active_status, delete_status, created_at, updated_at
      ) VALUES (
        ?, 'SRV-114254-PAIR', 'BOOKING', 'IN_APP',
        '919800001234', 'Meera QA', '2027-03-15', '2027-03-16',
        4000, 480, 4480, 0, 4480, 0,
        'INR', 'PAID', 'CONFIRMED', ?, 1, 0, UTC_TIMESTAMP(), UTC_TIMESTAMP()
      )
    `).run(tenantId, JSON.stringify({ room_type_name: "Seaside Cottage QA" }));

    const afterRevenue = enquiryService.getDashboardSummary(tenantId, null).financial.won_revenue;
    assert.equal(afterRevenue - beforeRevenue, 4480, "Unlinked TXN-ENQ-* + SRV-* pair must increase won_revenue by ₹4,480, not ₹8,960");
  });

  test("6. Studio Analytics reports live launches, completed goals, and IN_APP revenue including unlinked SRV-* bookings", () => {
    const expRes = db.prepare(`
      INSERT INTO inapp_experiences (
        tenant_id, slug, name, domain_type, status, active_status, delete_status
      ) VALUES (?, ?, 'QA Studio Analytics Resort', 'HOSPITALITY', 'PUBLISHED', 1, 0)
    `).run(tenantId, `qa-analytics-${Date.now()}`);
    const expId = Number(expRes.lastInsertRowid);

    db.prepare(`
      INSERT INTO inapp_sessions (
        tenant_id, experience_id, session_token, visitor_name, status, demo_mode, goal_status, delete_status, created_at, last_activity_at
      ) VALUES (?, ?, ?, 'QA Visitor', 'ACTIVE', 0, 'PENDING', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `).run(tenantId, expId, `tok_${Date.now()}`);

    const analytics = studioAnalyticsService.getStudioAnalytics(tenantId, { days: 30 });
    assert.ok(analytics.funnel.chatLaunches >= 1, "Live In-App sessions must increment chatLaunches");
    assert.ok(analytics.funnel.goalsCompleted >= 1, "Completed IN_APP transactions must increment goalsCompleted");
    assert.ok(analytics.funnel.totalAttributedRevenue >= 4480, "Confirmed IN_APP transactions must contribute to totalAttributedRevenue");
  });

  test("7. Saving resort facilities brings property readiness from 90% to 100% and persists Published amenities", () => {
    const resort = hospitalityConfigService.createProperty({
      name: "KonkanTrip Beach Resort",
      address: "Tarkarli Beach Road",
      city: "Malvan",
      phone: "919822001122",
      cover_image_url: "/uploads/konkan-cover.jpg",
      publication_status: "PUBLISHED"
    }, tenantId, "qa_suite");

    const room = hospitalityConfigService.createRoomCategory(resort.id, {
      name: "Sea View Cottage",
      base_rate: 4000,
      max_adults: 2
    }, tenantId, "qa_suite");

    db.prepare(`
      INSERT INTO hospitality_room_images (tenant_id, property_id, room_type_id, image_url, is_primary)
      VALUES (?, ?, ?, '/uploads/cottage.jpg', 1)
    `).run(tenantId, resort.id, room.id);

    db.prepare(`
      INSERT INTO hospitality_rate_plans (tenant_id, property_id, name, code, meal_plan, is_active)
      VALUES (?, ?, 'CP Breakfast Plan', 'CP-KONKAN', 'CP', 1)
    `).run(tenantId, resort.id);

    hospitalityConfigService.upsertPolicy(resort.id, {
      policy_type: "CHECKIN_CHECKOUT",
      title: "Check-in & Check-out",
      content: "Check-in 2:00 PM, Check-out 11:00 AM"
    }, tenantId);
    hospitalityConfigService.upsertPolicy(resort.id, {
      policy_type: "CANCELLATION",
      title: "Cancellation Policy",
      content: "Free cancellation 48h prior"
    }, tenantId);

    const beforeOverview = hospitalityConfigService.getSetupOverview(resort.id, tenantId);
    assert.equal(beforeOverview.completeness_score, 90, "Without facilities, configured resort must sit at 90% readiness");
    assert.equal(beforeOverview.checks.facilities.passed, false);

    const savedFacilities = hospitalityConfigService.syncFacilities(resort.id, [
      { name: "Beachfront Access", category: "Recreation & Outdoors" },
      { name: "Free Wi-Fi", category: "Connectivity & Comfort" },
      { name: "Free On-Site Parking", category: "Transport & Parking" },
      { name: "Infinity Pool", category: "Recreation & Outdoors" }
    ], tenantId, "qa_suite");

    assert.equal(savedFacilities.length, 4);

    const afterOverview = hospitalityConfigService.getSetupOverview(resort.id, tenantId);
    assert.equal(afterOverview.metrics.facilities, 4);
    assert.equal(afterOverview.checks.facilities.passed, true);
    assert.equal(afterOverview.completeness_score, 100, "Saving 3+ amenities must bring KonkanTrip Beach Resort to 100% readiness");
  });

  test("8. Studio Linked Catalog / Business Entity includes Hospitality properties and /x/:slug resolves linked rooms & policies", () => {
    const entities = catalogService.listEntities(tenantId);
    const konkanEnt = entities.find((e) => e.name === "KonkanTrip Beach Resort");
    assert.ok(konkanEnt, "Hospitality property KonkanTrip Beach Resort must appear in Studio entity list");
    assert.equal(konkanEnt.domain, "HOSPITALITY");
    assert.ok(Number(konkanEnt.property_id) > 0, "Synced Hospitality entity must track source property_id");

    const expSlug = `konkan-qa-${Date.now()}`;
    const exp = inappExperienceService.createExperience({
      name: "KonkanTrip Concierge",
      slug: expSlug,
      domain_type: "HOSPITALITY",
      status: "PUBLISHED",
      business_entity_id: null
    }, tenantId, "qa_suite");

    const updated = inappExperienceService.updateExperience(exp.id, {
      business_entity_id: konkanEnt.id
    }, tenantId, "qa_suite");
    assert.equal(Number(updated.business_entity_id), Number(konkanEnt.id), "Selected business_entity_id must persist on experience");

    const pubExp = inappRuntimeService.getPublicExperience(expSlug);
    assert.ok(pubExp.linkedProperty, "Public experience metadata must resolve linkedProperty");
    assert.equal(pubExp.linkedProperty.name, "KonkanTrip Beach Resort");
    assert.ok(pubExp.linkedProperty.policies.length >= 2, "Linked property policies must load for /x/:slug");
    assert.ok(pubExp.linkedProperty.facilities.length >= 4, "Linked property facilities must load for /x/:slug");

    const catalog = inappRuntimeService.getCatalogItems(expSlug, {});
    assert.ok(catalog.items.some((it) => it.name === "Sea View Cottage"), "/x/:slug catalog must return rooms from KonkanTrip Beach Resort");
    const cottage = catalog.items.find((it) => it.name === "Sea View Cottage");
    assert.equal(cottage.taxRate, 12, "Linked room <= ₹7,500 should resolve 12% GST slab");
  });

  test("9. DYNAMIC_FORM chat bubble strictly formats submitted screen fields without echoing prior steps", async () => {
    const expSlug = `scoped-form-${Date.now()}`;
    const exp = inappExperienceService.createExperience({
      name: "Scoped Form Resort",
      slug: expSlug,
      domain_type: "HOSPITALITY",
      status: "PUBLISHED",
      entry_screen_key: "dates_step"
    }, tenantId, "qa_suite");

    const datesScr = inappExperienceService.createScreen(exp.id, {
      screen_key: "dates_step",
      title: "Select Dates",
      screen_type: "DYNAMIC_FORM",
      navigation_rules_json: { next: "guest_details" },
      display_order: 1
    }, tenantId, "qa_suite");
    inappExperienceService.createFormField(datesScr.id, {
      field_key: "check_in_date",
      label: "Check-In",
      input_type: "DATE",
      display_order: 1
    }, tenantId, "qa_suite");
    inappExperienceService.createFormField(datesScr.id, {
      field_key: "check_out_date",
      label: "Check-Out",
      input_type: "DATE",
      display_order: 2
    }, tenantId, "qa_suite");

    const guestScr = inappExperienceService.createScreen(exp.id, {
      screen_key: "guest_details",
      title: "Guest Details",
      screen_type: "DYNAMIC_FORM",
      navigation_rules_json: { next: "confirmation" },
      display_order: 2
    }, tenantId, "qa_suite");
    inappExperienceService.createFormField(guestScr.id, {
      field_key: "full_name",
      label: "Full Name",
      input_type: "TEXT",
      display_order: 1
    }, tenantId, "qa_suite");
    inappExperienceService.createFormField(guestScr.id, {
      field_key: "whatsapp_phone",
      label: "WhatsApp Phone",
      input_type: "PHONE",
      display_order: 2
    }, tenantId, "qa_suite");
    inappExperienceService.createFormField(guestScr.id, {
      field_key: "email",
      label: "Email",
      input_type: "EMAIL",
      display_order: 3
    }, tenantId, "qa_suite");

    inappExperienceService.createScreen(exp.id, {
      screen_key: "confirmation",
      title: "All Set",
      screen_type: "CONFIRMATION",
      display_order: 3
    }, tenantId, "qa_suite");

    const sess = inappRuntimeService.startOrResumeSession(expSlug, { demoMode: true });
    await inappRuntimeService.navigateSession(expSlug, {
      sessionToken: sess.sessionToken,
      fromScreenKey: "dates_step",
      action: "NEXT",
      formValues: { check_in_date: "2027-04-01", check_out_date: "2027-04-03" }
    });

    const nav2 = await inappRuntimeService.navigateSession(expSlug, {
      sessionToken: sess.sessionToken,
      fromScreenKey: "guest_details",
      action: "NEXT",
      formValues: {
        check_in_date: "2027-04-01",
        full_name: "Priya Sharma",
        whatsapp_phone: "919822334455",
        email: "priya@example.com"
      }
    });

    const guestTurn = nav2.transcript.find((t) => t.role === "customer" && t.screenKey === "guest_details");
    assert.ok(guestTurn, "Customer transcript turn for guest_details must exist");
    assert.match(guestTurn.summary, /Priya Sharma/);
    assert.match(guestTurn.summary, /919822334455/);
    assert.match(guestTurn.summary, /priya@example\.com/);
    assert.doesNotMatch(guestTurn.summary, /2027-04-01/, "Guest details bubble must not echo earlier check-in date");
    assert.deepEqual(Object.keys(guestTurn.payload).sort(), ["email", "full_name", "whatsapp_phone"]);
  });

  test("10. Webhook verification prioritizes process.env.META_APP_SECRET over stale db_settings secret", () => {
    const origEnv = process.env.META_APP_SECRET;
    const origConfig = config.META_APP_SECRET;
    const origDb = typeof getSetting === "function" ? getSetting("META_APP_SECRET") : null;

    const envSecret = "11112222333344445555666677778888";
    const staleDbSecret = "aaaabbbbccccddddeeeeffff00009999";

    try {
      setSetting("META_APP_SECRET", staleDbSecret);
      process.env.META_APP_SECRET = envSecret;
      config.META_APP_SECRET = envSecret;

      const resolved = metaWhatsAppService.resolveMetaAppSecret();
      assert.equal(resolved.source, "process_env");
      assert.equal(resolved.appSecret, envSecret);
      assert.equal(resolved.conflict, true);

      const rawBody = Buffer.from(JSON.stringify({ object: "whatsapp_business_account", entry: [] }));
      const validSig = "sha256=" + crypto.createHmac("sha256", envSecret).update(rawBody).digest("hex");
      const staleSig = "sha256=" + crypto.createHmac("sha256", staleDbSecret).update(rawBody).digest("hex");

      assert.equal(
        webhookController.verifyMetaSignature({ headers: { "x-hub-signature-256": validSig }, rawBody, body: {} }),
        true,
        "Webhook signed with process.env.META_APP_SECRET must verify despite conflicting db_settings"
      );
      assert.equal(
        webhookController.verifyMetaSignature({ headers: { "x-hub-signature-256": staleSig }, rawBody, body: {} }),
        false,
        "Webhook signed with stale db_settings secret must be rejected when .env secret is set"
      );
    } finally {
      if (origEnv === undefined) delete process.env.META_APP_SECRET;
      else process.env.META_APP_SECRET = origEnv;
      config.META_APP_SECRET = origConfig;
      setSetting("META_APP_SECRET", origDb || null);
    }
  });

  test("7. Saving resort facilities brings property readiness from 90% to 100% and persists Published amenities", () => {
    const resort = hospitalityConfigService.createProperty({
      name: "KonkanTrip Beach Resort",
      address: "Tarkarli Beach Road",
      city: "Malvan",
      phone: "919822001122",
      cover_image_url: "/uploads/konkan-cover.jpg",
      publication_status: "PUBLISHED"
    }, tenantId, "qa_suite");

    const room = hospitalityConfigService.createRoomCategory(resort.id, {
      name: "Sea View Cottage",
      base_rate: 4000,
      max_adults: 2
    }, tenantId, "qa_suite");

    db.prepare(`
      INSERT INTO hospitality_room_images (tenant_id, property_id, room_type_id, image_url, is_primary)
      VALUES (?, ?, ?, '/uploads/cottage.jpg', 1)
    `).run(tenantId, resort.id, room.id);

    db.prepare(`
      INSERT INTO hospitality_rate_plans (tenant_id, property_id, name, code, meal_plan, is_active)
      VALUES (?, ?, 'CP Breakfast Plan', 'CP-KONKAN', 'CP', 1)
    `).run(tenantId, resort.id);

    hospitalityConfigService.upsertPolicy(resort.id, {
      policy_type: "CHECKIN_CHECKOUT",
      title: "Check-in & Check-out",
      content: "Check-in 2:00 PM, Check-out 11:00 AM"
    }, tenantId);
    hospitalityConfigService.upsertPolicy(resort.id, {
      policy_type: "CANCELLATION",
      title: "Cancellation Policy",
      content: "Free cancellation 48h prior"
    }, tenantId);

    const beforeOverview = hospitalityConfigService.getSetupOverview(resort.id, tenantId);
    assert.equal(beforeOverview.completeness_score, 90, "Without facilities, configured resort must sit at 90% readiness");
    assert.equal(beforeOverview.checks.facilities.passed, false);

    const savedFacilities = hospitalityConfigService.syncFacilities(resort.id, [
      { name: "Beachfront Access", category: "Recreation & Outdoors" },
      { name: "Free Wi-Fi", category: "Connectivity & Comfort" },
      { name: "Free On-Site Parking", category: "Transport & Parking" },
      { name: "Infinity Pool", category: "Recreation & Outdoors" }
    ], tenantId, "qa_suite");

    assert.equal(savedFacilities.length, 4);

    const afterOverview = hospitalityConfigService.getSetupOverview(resort.id, tenantId);
    assert.equal(afterOverview.metrics.facilities, 4);
    assert.equal(afterOverview.checks.facilities.passed, true);
    assert.equal(afterOverview.completeness_score, 100, "Saving 3+ amenities must bring KonkanTrip Beach Resort to 100% readiness");
  });

  test("8. Studio Linked Catalog / Business Entity includes Hospitality properties and /x/:slug resolves linked rooms & policies", () => {
    const entities = catalogService.listEntities(tenantId);
    const konkanEnt = entities.find((e) => e.name === "KonkanTrip Beach Resort");
    assert.ok(konkanEnt, "Hospitality property KonkanTrip Beach Resort must appear in Studio entity list");
    assert.equal(konkanEnt.domain, "HOSPITALITY");
    assert.ok(Number(konkanEnt.property_id) > 0, "Synced Hospitality entity must track source property_id");

    const expSlug = `konkan-qa-${Date.now()}`;
    const exp = inappExperienceService.createExperience({
      name: "KonkanTrip Concierge",
      slug: expSlug,
      domain_type: "HOSPITALITY",
      status: "PUBLISHED",
      business_entity_id: null
    }, tenantId, "qa_suite");

    const updated = inappExperienceService.updateExperience(exp.id, {
      business_entity_id: konkanEnt.id
    }, tenantId, "qa_suite");
    assert.equal(Number(updated.business_entity_id), Number(konkanEnt.id), "Selected business_entity_id must persist on experience");

    const pubExp = inappRuntimeService.getPublicExperience(expSlug);
    assert.ok(pubExp.linkedProperty, "Public experience metadata must resolve linkedProperty");
    assert.equal(pubExp.linkedProperty.name, "KonkanTrip Beach Resort");
    assert.ok(pubExp.linkedProperty.policies.length >= 2, "Linked property policies must load for /x/:slug");
    assert.ok(pubExp.linkedProperty.facilities.length >= 4, "Linked property facilities must load for /x/:slug");

    const catalog = inappRuntimeService.getCatalogItems(expSlug, {});
    assert.ok(catalog.items.some((it) => it.name === "Sea View Cottage"), "/x/:slug catalog must return rooms from KonkanTrip Beach Resort");
    const cottage = catalog.items.find((it) => it.name === "Sea View Cottage");
    assert.equal(cottage.taxRate, 12, "Linked room <= ₹7,500 should resolve 12% GST slab");
  });

  test("9. DYNAMIC_FORM chat bubble strictly formats submitted screen fields without echoing prior steps", async () => {
    const expSlug = `scoped-form-${Date.now()}`;
    const exp = inappExperienceService.createExperience({
      name: "Scoped Form Resort",
      slug: expSlug,
      domain_type: "HOSPITALITY",
      status: "PUBLISHED",
      entry_screen_key: "dates_step"
    }, tenantId, "qa_suite");

    const datesScr = inappExperienceService.createScreen(exp.id, {
      screen_key: "dates_step",
      title: "Select Dates",
      screen_type: "DYNAMIC_FORM",
      navigation_rules_json: { next: "guest_details" },
      display_order: 1
    }, tenantId, "qa_suite");
    inappExperienceService.createFormField(datesScr.id, {
      field_key: "check_in_date",
      label: "Check-In",
      input_type: "DATE",
      display_order: 1
    }, tenantId, "qa_suite");
    inappExperienceService.createFormField(datesScr.id, {
      field_key: "check_out_date",
      label: "Check-Out",
      input_type: "DATE",
      display_order: 2
    }, tenantId, "qa_suite");

    const guestScr = inappExperienceService.createScreen(exp.id, {
      screen_key: "guest_details",
      title: "Guest Details",
      screen_type: "DYNAMIC_FORM",
      navigation_rules_json: { next: "confirmation" },
      display_order: 2
    }, tenantId, "qa_suite");
    inappExperienceService.createFormField(guestScr.id, {
      field_key: "full_name",
      label: "Full Name",
      input_type: "TEXT",
      display_order: 1
    }, tenantId, "qa_suite");
    inappExperienceService.createFormField(guestScr.id, {
      field_key: "whatsapp_phone",
      label: "WhatsApp Phone",
      input_type: "PHONE",
      display_order: 2
    }, tenantId, "qa_suite");
    inappExperienceService.createFormField(guestScr.id, {
      field_key: "email",
      label: "Email",
      input_type: "EMAIL",
      display_order: 3
    }, tenantId, "qa_suite");

    inappExperienceService.createScreen(exp.id, {
      screen_key: "confirmation",
      title: "All Set",
      screen_type: "CONFIRMATION",
      display_order: 3
    }, tenantId, "qa_suite");

    const sess = inappRuntimeService.startOrResumeSession(expSlug, { demoMode: true });
    await inappRuntimeService.navigateSession(expSlug, {
      sessionToken: sess.sessionToken,
      fromScreenKey: "dates_step",
      action: "NEXT",
      formValues: { check_in_date: "2027-04-01", check_out_date: "2027-04-03" }
    });

    const nav2 = await inappRuntimeService.navigateSession(expSlug, {
      sessionToken: sess.sessionToken,
      fromScreenKey: "guest_details",
      action: "NEXT",
      formValues: {
        check_in_date: "2027-04-01",
        full_name: "Priya Sharma",
        whatsapp_phone: "919822334455",
        email: "priya@example.com"
      }
    });

    const guestTurn = nav2.transcript.find((t) => t.role === "customer" && t.screenKey === "guest_details");
    assert.ok(guestTurn, "Customer transcript turn for guest_details must exist");
    assert.match(guestTurn.summary, /Priya Sharma/);
    assert.match(guestTurn.summary, /919822334455/);
    assert.match(guestTurn.summary, /priya@example\.com/);
    assert.doesNotMatch(guestTurn.summary, /2027-04-01/, "Guest details bubble must not echo earlier check-in date");
    assert.deepEqual(Object.keys(guestTurn.payload).sort(), ["email", "full_name", "whatsapp_phone"]);
  });

  test("10. Webhook verification prioritizes process.env.META_APP_SECRET over stale db_settings secret", () => {
    const origEnv = process.env.META_APP_SECRET;
    const origConfig = config.META_APP_SECRET;
    const origDb = typeof getSetting === "function" ? getSetting("META_APP_SECRET") : null;

    const envSecret = "11112222333344445555666677778888";
    const staleDbSecret = "aaaabbbbccccddddeeeeffff00009999";

    try {
      setSetting("META_APP_SECRET", staleDbSecret);
      process.env.META_APP_SECRET = envSecret;
      config.META_APP_SECRET = envSecret;

      const resolved = metaWhatsAppService.resolveMetaAppSecret();
      assert.equal(resolved.source, "process_env");
      assert.equal(resolved.appSecret, envSecret);
      assert.equal(resolved.conflict, true);

      const rawBody = Buffer.from(JSON.stringify({ object: "whatsapp_business_account", entry: [] }));
      const validSig = "sha256=" + crypto.createHmac("sha256", envSecret).update(rawBody).digest("hex");
      const staleSig = "sha256=" + crypto.createHmac("sha256", staleDbSecret).update(rawBody).digest("hex");

      assert.equal(
        webhookController.verifyMetaSignature({ headers: { "x-hub-signature-256": validSig }, rawBody, body: {} }),
        true,
        "Webhook signed with process.env.META_APP_SECRET must verify despite conflicting db_settings"
      );
      assert.equal(
        webhookController.verifyMetaSignature({ headers: { "x-hub-signature-256": staleSig }, rawBody, body: {} }),
        false,
        "Webhook signed with stale db_settings secret must be rejected when .env secret is set"
      );
    } finally {
      if (origEnv === undefined) delete process.env.META_APP_SECRET;
      else process.env.META_APP_SECRET = origEnv;
      config.META_APP_SECRET = origConfig;
      setSetting("META_APP_SECRET", origDb || null);
    }
  });
});
