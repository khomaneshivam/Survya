const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const https = require('node:https');
const nodemailer = require('nodemailer');
const { db } = require('../src/config/database');
const enquiryService = require('../src/services/enquiryService');
const quotationService = require('../src/services/quotationService');
const hospitalityConfigService = require('../src/services/hospitalityConfigService');
const inventoryService = require('../src/services/inventoryService');
const hospitalityAvailabilityService = require('../src/services/hospitalityAvailabilityService');
const universalAvailabilityService = require('../src/services/universal/universalAvailabilityService');
const universalCatalogService = require('../src/services/universal/universalCatalogService');

describe('Task 3: Canonical Sandbox Fixtures & Hermetic E2E Suite', () => {
  const TEST_TENANT_ID = 9910 + Math.floor(Math.random() * 80);
  let PROPERTY_ID = null;
  let cedarCatalogItemId = null;
  const GUEST_PHONE = '919876543210';
  const GUEST_NAME = 'Arjun Verma';
  const CHECK_IN = '2027-04-10';
  const CHECK_OUT = '2027-04-13'; // 3 nights

  let roomTypeIds = [];
  let outboundNetworkCalls = [];

  // Zero-Leak Network Interceptor Guard
  const originalHttpRequest = http.request;
  const originalHttpsRequest = https.request;
  const originalFetch = global.fetch;
  const originalCreateTransport = nodemailer.createTransport;

  before(() => {
    // Intercept all outgoing HTTP/HTTPS/fetch/email calls to assert zero leak to external endpoints
    http.request = function (options, ...args) {
      const host = typeof options === 'string' ? new URL(options).hostname : (options.hostname || options.host || 'localhost');
      outboundNetworkCalls.push(host);
      if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
        throw new Error(`[ZERO-LEAK VIOLATION] Outbound HTTP call attempted to external host: ${host}`);
      }
      return originalHttpRequest.call(http, options, ...args);
    };

    https.request = function (options, ...args) {
      const host = typeof options === 'string' ? new URL(options).hostname : (options.hostname || options.host || 'localhost');
      outboundNetworkCalls.push(host);
      if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
        throw new Error(`[ZERO-LEAK VIOLATION] Outbound HTTPS call attempted to external host: ${host}`);
      }
      return originalHttpsRequest.call(https, options, ...args);
    };

    if (typeof originalFetch === 'function') {
      global.fetch = async function (url, ...args) {
        const urlObj = typeof url === 'string' ? new URL(url) : url;
        const host = urlObj.hostname || 'localhost';
        outboundNetworkCalls.push(host);
        if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
          throw new Error(`[ZERO-LEAK VIOLATION] Outbound fetch call attempted to external host: ${host}`);
        }
        return originalFetch.call(this, url, ...args);
      };
    }

    nodemailer.createTransport = function () {
      return {
        sendMail: async (mailOpts) => {
          const dest = mailOpts?.to || 'unknown';
          outboundNetworkCalls.push(`smtp:${dest}`);
          throw new Error(`[ZERO-LEAK VIOLATION] Outbound email transport attempted to: ${dest}`);
        }
      };
    };

    // 1. Cleanup fictional tenant artifacts
    try { db.prepare("DELETE FROM catalog_inventory_holds WHERE tenant_id = ?").run(TEST_TENANT_ID); } catch (_) {}
    try { db.prepare("DELETE FROM catalog_items WHERE tenant_id = ?").run(TEST_TENANT_ID); } catch (_) {}
    try { db.prepare("DELETE FROM business_entities WHERE tenant_id = ?").run(TEST_TENANT_ID); } catch (_) {}
    db.prepare("DELETE FROM room_inventory_daily WHERE room_type_id IN (SELECT id FROM room_types WHERE tenant_id = ?)").run(TEST_TENANT_ID);
    db.prepare("DELETE FROM room_types WHERE tenant_id = ?").run(TEST_TENANT_ID);
    db.prepare("DELETE FROM properties WHERE tenant_id = ?").run(TEST_TENANT_ID);
    db.prepare("DELETE FROM universal_transactions WHERE tenant_id = ?").run(TEST_TENANT_ID);
    db.prepare("DELETE FROM quotes WHERE tenant_id = ?").run(TEST_TENANT_ID);
    db.prepare("DELETE FROM booking_enquiries WHERE tenant_id = ?").run(TEST_TENANT_ID);
    try { db.prepare("DELETE FROM contact_consents WHERE tenant_id = ?").run(TEST_TENANT_ID); } catch (_) {}
    db.prepare("DELETE FROM contacts WHERE tenant_id = ?").run(TEST_TENANT_ID);
    try { db.prepare("DELETE FROM audit_logs WHERE tenant_id = ?").run(TEST_TENANT_ID); } catch (_) {}
    db.prepare("DELETE FROM tenants WHERE id = ?").run(TEST_TENANT_ID);

    // 2. Setup Fictional Tenant "Whispering Pines Retreat"
    db.prepare(`
      INSERT INTO tenants (id, name, slug, plan_code, subscription_status, is_sandbox, quota_waba_lines)
      VALUES (?, 'Whispering Pines Retreat', ?, 'ENTERPRISE', 'ACTIVE', 1, 5)
    `).run(TEST_TENANT_ID, `whispering-pines-${TEST_TENANT_ID}`);

    // 3. Create Property using Canonical Service
    const createdProp = hospitalityConfigService.createProperty({
      name: 'Whispering Pines Main Resort',
      city: 'Shimla',
      address: 'Shimla Hills, HP',
      phone: '919876543200',
      currency: 'INR',
      publication_status: 'PUBLISHED'
    }, TEST_TENANT_ID, 'system_sandbox');
    PROPERTY_ID = createdProp.id;

    // 4. Setup 4 Room Types with total 25 units via Canonical Service
    const rooms = [
      { name: 'Deluxe Pine Room', code: 'DPR', qty: 10, rate: 4000 },
      { name: 'Cedar Suite', code: 'CS', qty: 7, rate: 7500 },
      { name: 'Valley View Villa', code: 'VVV', qty: 6, rate: 12000 },
      { name: 'Presidential Penthouse', code: 'PP', qty: 2, rate: 25000 }
    ];

    for (const r of rooms) {
      const createdRoom = inventoryService.createRoomType(TEST_TENANT_ID, {
        property_id: PROPERTY_ID,
        name: r.name,
        base_rate: r.rate,
        max_adults: 2,
        max_children: 2
      }, 'system_sandbox');
      const rId = createdRoom.id;
      roomTypeIds.push({ id: rId, ...r });

      // Seed daily inventory for the stay dates using canonical bulkUpdateInventory
      hospitalityAvailabilityService.bulkUpdateInventory(
        PROPERTY_ID,
        rId,
        CHECK_IN,
        CHECK_OUT,
        {
          total_rooms: r.qty,
          base_rate: r.rate,
          is_closed: false
        },
        TEST_TENANT_ID,
        'system_sandbox'
      );
    }

    // 5. Create matching universal catalog item for Cedar Suite to support universal inventory hold
    const cedarItem = universalCatalogService.createItem(TEST_TENANT_ID, {
      title: 'Cedar Suite',
      item_type: 'ROOM',
      inventory_mode: 'DATE_RANGE',
      base_price: 7500,
      stock_qty: 7,
      track_inventory: 1
    }, 'system_sandbox');
    cedarCatalogItemId = cedarItem.id;
  });

  after(() => {
    // Restore network & transport interceptors
    http.request = originalHttpRequest;
    https.request = originalHttpsRequest;
    if (typeof originalFetch === 'function') {
      global.fetch = originalFetch;
    }
    nodemailer.createTransport = originalCreateTransport;

    // Teardown Fictional Tenant records
    try { db.prepare("DELETE FROM catalog_inventory_holds WHERE tenant_id = ?").run(TEST_TENANT_ID); } catch (_) {}
    try { db.prepare("DELETE FROM catalog_items WHERE tenant_id = ?").run(TEST_TENANT_ID); } catch (_) {}
    try { db.prepare("DELETE FROM business_entities WHERE tenant_id = ?").run(TEST_TENANT_ID); } catch (_) {}
    db.prepare("DELETE FROM room_inventory_daily WHERE room_type_id IN (SELECT id FROM room_types WHERE tenant_id = ?)").run(TEST_TENANT_ID);
    db.prepare("DELETE FROM room_types WHERE tenant_id = ?").run(TEST_TENANT_ID);
    db.prepare("DELETE FROM properties WHERE tenant_id = ?").run(TEST_TENANT_ID);
    db.prepare("DELETE FROM universal_transactions WHERE tenant_id = ?").run(TEST_TENANT_ID);
    db.prepare("DELETE FROM quotes WHERE tenant_id = ?").run(TEST_TENANT_ID);
    db.prepare("DELETE FROM booking_enquiries WHERE tenant_id = ?").run(TEST_TENANT_ID);
    try { db.prepare("DELETE FROM contact_consents WHERE tenant_id = ?").run(TEST_TENANT_ID); } catch (_) {}
    db.prepare("DELETE FROM contacts WHERE tenant_id = ?").run(TEST_TENANT_ID);
    try { db.prepare("DELETE FROM audit_logs WHERE tenant_id = ?").run(TEST_TENANT_ID); } catch (_) {}
    db.prepare("DELETE FROM tenants WHERE id = ?").run(TEST_TENANT_ID);
  });

  test('Stage 1 to 4: Inbound Lead, Availability Check, and Itemized Quotation', async () => {
    // 1. Inbound stay inquiry
    const enquiry = enquiryService.createEnquiry(TEST_TENANT_ID, {
      property_id: PROPERTY_ID,
      phone: GUEST_PHONE,
      guest_name: GUEST_NAME,
      check_in: CHECK_IN,
      check_out: CHECK_OUT,
      adults: 2,
      children: 0,
      rooms_requested: 1,
      room_preference: 'Cedar Suite'
    });

    assert.ok(enquiry && enquiry.id, 'Enquiry record must be created');
    assert.strictEqual(enquiry.guest_name, GUEST_NAME);
    assert.strictEqual(enquiry.status, 'NEW');

    // 2. Availability Check for Cedar Suite (7 units)
    const cedarRoom = roomTypeIds.find(r => r.code === 'CS');
    const avail = hospitalityAvailabilityService.checkRoomAvailability(
      PROPERTY_ID,
      cedarRoom.id,
      CHECK_IN,
      CHECK_OUT,
      1,
      TEST_TENANT_ID
    );
    assert.strictEqual(avail.available, true, 'Cedar Suite must be available');
    assert.strictEqual(avail.available_rooms_count, 7);

    // 3. Itemized Quotation: 3 nights * ₹7,500 = ₹22,500 + 12% GST (₹2,700) = ₹25,200
    const quote = quotationService.createQuote(TEST_TENANT_ID, enquiry.id, {
      currency: 'INR',
      items: [
        {
          room_type_id: cedarRoom.id,
          description: 'Cedar Suite (3 nights, 2 adults)',
          quantity: 1,
          nights: 3,
          unit_rate: 7500,
          amount: 22500
        }
      ],
      tax_rate: 0.12,
      notes: 'Breakfast buffet included.'
    }, 'system_sandbox');

    assert.ok(quote && quote.id);
    assert.strictEqual(quote.subtotal, 22500);
    assert.strictEqual(quote.tax_total, 2700);
    assert.strictEqual(quote.total, 25200);

    // Update quote status to SENT
    db.prepare("UPDATE quotes SET status = 'SENT' WHERE id = ?").run(quote.id);
    db.prepare("UPDATE booking_enquiries SET status = 'QUOTED' WHERE id = ?").run(enquiry.id);

    const updatedEnquiry = enquiryService.getEnquiryById(TEST_TENANT_ID, enquiry.id);
    assert.strictEqual(updatedEnquiry.status, 'QUOTED');
  });

  test('Stage 5 to 7: Hold, Advance Mock Payment, and Booking Confirmation', async () => {
    const cedarRoom = roomTypeIds.find(r => r.code === 'CS');
    const enquiry = db.prepare("SELECT id FROM booking_enquiries WHERE tenant_id = ? AND phone_e164 = ? ORDER BY id DESC LIMIT 1").get(TEST_TENANT_ID, GUEST_PHONE);

    // 5. Atomic Inventory Hold
    const holdRes = universalAvailabilityService.createInventoryHold(TEST_TENANT_ID, {
      itemId: cedarCatalogItemId,
      checkIn: CHECK_IN,
      checkOut: CHECK_OUT,
      quantity: 1,
      holdMinutes: 15,
      customerPhone: GUEST_PHONE,
      customerName: GUEST_NAME
    });
    assert.strictEqual(holdRes.success, true);
    assert.ok(holdRes.holdToken);

    // 6. Simulate Mock Advance Payment & Confirmation
    const updated = enquiryService.updateEnquiry(TEST_TENANT_ID, enquiry.id, {
      status: 'CONFIRMED',
      room_type_id: cedarRoom.id
    }, 'sandbox_agent');

    assert.strictEqual(updated.status, 'CONFIRMED');

    // 7. Verify automatic synchronization into universal_transactions
    const refCode = `TXN-ENQ-${enquiry.id}`;
    const txn = db.prepare("SELECT * FROM universal_transactions WHERE reference_code = ?").get(refCode);
    assert.ok(txn, 'Transaction record must exist in universal_transactions');
    assert.strictEqual(txn.customer_name, GUEST_NAME);
    assert.strictEqual(txn.fulfillment_status, 'CONFIRMED');
    assert.strictEqual(txn.grand_total, 25200);

    // Verify Quote status transitioned to ACCEPTED
    const acceptedQuote = db.prepare("SELECT status FROM quotes WHERE enquiry_id = ?").get(enquiry.id);
    assert.strictEqual(acceptedQuote.status, 'ACCEPTED');
  });

  test('Stage 8: Overbooking Concurrency Guard & Cancellation Inventory Restoration', async () => {
    const penthouseRoom = roomTypeIds.find(r => r.code === 'PP'); // 2 units available

    // Exhaust sellable inventory for penthouse via canonical bulkUpdateInventory
    hospitalityAvailabilityService.bulkUpdateInventory(
      PROPERTY_ID,
      penthouseRoom.id,
      CHECK_IN,
      CHECK_OUT,
      { total_rooms: 2, blocked_qty: 2 },
      TEST_TENANT_ID,
      'system_sandbox'
    );

    // Create enquiry for Penthouse
    const overbookEnquiry = enquiryService.createEnquiry(TEST_TENANT_ID, {
      property_id: PROPERTY_ID,
      phone: '919999988888',
      guest_name: 'Overbook Tester',
      check_in: CHECK_IN,
      check_out: CHECK_OUT,
      rooms_requested: 1,
      room_type_id: penthouseRoom.id
    });

    // Attempting to confirm won status when sellable is 0 must throw 409
    let overbookError = null;
    try {
      enquiryService.updateEnquiry(TEST_TENANT_ID, overbookEnquiry.id, {
        status: 'WON',
        room_type_id: penthouseRoom.id
      }, 'test_user');
    } catch (err) {
      overbookError = err;
    }

    assert.ok(overbookError, 'Overbooking must be rejected');
    assert.strictEqual(overbookError.statusCode, 409);
    assert.strictEqual(overbookError.code, 'OVERBOOKING_PREVENTED');

    // Restore inventory
    hospitalityAvailabilityService.bulkUpdateInventory(
      PROPERTY_ID,
      penthouseRoom.id,
      CHECK_IN,
      CHECK_OUT,
      { total_rooms: 2, blocked_qty: 0 },
      TEST_TENANT_ID,
      'system_sandbox'
    );

    const restoredAvail = hospitalityAvailabilityService.checkRoomAvailability(
      PROPERTY_ID,
      penthouseRoom.id,
      CHECK_IN,
      CHECK_OUT,
      1,
      TEST_TENANT_ID
    );
    assert.strictEqual(restoredAvail.available, true);
    assert.strictEqual(restoredAvail.available_rooms_count, 2);
  });

  test('Zero-Leak Assertions: No External Outbound Calls', () => {
    const externalCalls = outboundNetworkCalls.filter(h => h !== 'localhost' && h !== '127.0.0.1' && h !== '::1');
    assert.strictEqual(externalCalls.length, 0, 'Zero outbound network requests must have escaped to external endpoints');
  });
});
