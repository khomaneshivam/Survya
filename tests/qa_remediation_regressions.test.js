const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { db, initializeDatabase } = require("../src/config/database");
const webhookService = require("../src/services/webhookService");
const enquiryService = require("../src/services/enquiryService");
const quotationService = require("../src/services/quotationService");
const universalFulfillmentService = require("../src/services/universal/universalFulfillmentService");
const hospitalityConfigService = require("../src/services/hospitalityConfigService");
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
      db.prepare("DELETE FROM universal_transaction_items WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM universal_transactions WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM quotes WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM booking_enquiries WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM catalog_items WHERE tenant_id = ?").run(tenantId);
      db.prepare("DELETE FROM hospitality_tax_rules WHERE tenant_id = ?").run(tenantId);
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
});
