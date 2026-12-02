const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { db, initializeDatabase } = require("../src/config/database");
const unifiedCatalogService = require("../src/services/universal/unifiedCatalogService");
const universalCatalogService = require("../src/services/universal/universalCatalogService");
const catalogService = require("../src/services/catalogService");
const catalogController = require("../src/controllers/catalogController");
const inappExperienceController = require("../src/controllers/inappExperienceController");
const hospitalityConfigService = require("../src/services/hospitalityConfigService");
const metaWhatsAppService = require("../src/services/metaWhatsAppService");
const inappRuntimeService = require("../src/services/inapp/inappRuntimeService");
const studioAnalyticsService = require("../src/services/studio/studioAnalyticsService");
const conversationFlowEngine = require("../src/services/conversationFlowEngine");
const conversationFlowService = require("../src/services/conversationFlowService");
const webhookService = require("../src/services/webhookService");
const { closeTestResources } = require("./helpers/testFixtures");

describe("Unified Catalog Single Source of Truth & WhatsApp CTA URL Studio Sync", () => {
  const suffix = Date.now();
  let tenantId;
  let propertyId;
  let hospEntityId;
  let diningEntityId;
  let coupleRoomId;
  let luxuryRoomId;
  let experienceId;
  let experienceSlug;
  let flowId;
  const phoneNumberId = `888222${suffix}`;
  const customerPhone = "919999901234"; // Sandbox test prefix
  const origFetch = globalThis.fetch;

  before(() => {
    initializeDatabase();

    // 1. Provision isolated tenant + property + entities
    const tRes = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json)
      VALUES ('KonkanTrip Unified Test', ?, 'ACTIVE', 'ENTERPRISE', 'HOSPITALITY', '["HOSPITALITY", "DINING"]')
    `).run(`konkantrip_unified_${suffix}`);
    tenantId = Number(tRes.lastInsertRowid);

    const pRes = db.prepare(`
      INSERT INTO properties (tenant_id, name, city, cover_image_url, status, publication_status)
      VALUES (?, 'KonkanTrip Beach Resort', 'Alibaug', 'https://cdn.example/konkan-cover.jpg', 'ACTIVE', 'PUBLISHED')
    `).run(tenantId);
    propertyId = Number(pRes.lastInsertRowid);

    const entHosp = db.prepare(`
      INSERT INTO business_entities (
        tenant_id, domain, name, slug, phone_e164, city, status, settings_json
      ) VALUES (?, 'HOSPITALITY', 'KonkanTrip Beach Resort', ?, '919999900099', 'Alibaug', 'ACTIVE', ?)
    `).run(tenantId, `konkantrip-ent-${suffix}`, JSON.stringify({ property_id: propertyId }));
    hospEntityId = Number(entHosp.lastInsertRowid);

    const entDining = db.prepare(`
      INSERT INTO business_entities (
        tenant_id, domain, name, slug, phone_e164, city, status, settings_json
      ) VALUES (?, 'DINING', 'Konkan Wave Cafe', ?, '919999900098', 'Alibaug', 'ACTIVE', '{}')
    `).run(tenantId, `konkan-cafe-${suffix}`);
    diningEntityId = Number(entDining.lastInsertRowid);

    db.prepare(`
      INSERT INTO catalog_items (
        tenant_id, entity_id, item_type, category_name, title, slug, base_price, gst_percent, is_active, active_status, delete_status
      ) VALUES (?, ?, 'FOOD', 'Beverages', 'Kokum Cooler', ?, 180, 5, 1, 1, 0)
    `).run(tenantId, diningEntityId, `kokum-cooler-${suffix}`);

    // 2. Seed stale Hospitality demo villas that MUST be suppressed once real room_types exist
    for (const [idx, title] of unifiedCatalogService.DEMO_HOSPITALITY_TITLES.entries()) {
      db.prepare(`
        INSERT INTO catalog_items (
          tenant_id, entity_id, item_type, category_name, title, slug, base_price, gst_percent, is_active, active_status, delete_status
        ) VALUES (?, ?, 'ROOM', 'Rooms & Villas', ?, ?, ?, 18, 1, 1, 0)
      `).run(tenantId, hospEntityId, title, `${unifiedCatalogService.DEMO_HOSPITALITY_SLUGS[idx]}-${suffix}`, 14500 - idx * 3000);
    }

    // 3. Create real Hospitality rooms + 1 physical room for Couple Room to verify atomic overbooking prevention
    const r1 = hospitalityConfigService.createRoomCategory(propertyId, {
      name: "Couple Room",
      room_code: "CPL-101",
      base_rate: 3000,
      max_adults: 2,
      max_children: 1,
      description: "Cozy garden-facing couple suite"
    }, tenantId, "test");
    coupleRoomId = Number(r1.id);

    db.prepare(`
      INSERT INTO hospitality_physical_rooms (tenant_id, property_id, room_type_id, room_number, operational_status)
      VALUES (?, ?, ?, '101', 'CLEAN')
    `).run(tenantId, propertyId, coupleRoomId);

    const r2 = hospitalityConfigService.createRoomCategory(propertyId, {
      name: "Luxury Suite",
      room_code: "LUX-201",
      base_rate: 8500,
      max_adults: 3,
      max_children: 2,
      description: "Sea-view luxury suite"
    }, tenantId, "test");
    luxuryRoomId = Number(r2.id);

    // 4. Published Studio Experience (welcome -> catalog -> dates -> guest_details -> booking_confirm -> confirmation)
    experienceSlug = `konkantrip-beach-resort-concierge-${suffix}`;
    const expRes = db.prepare(`
      INSERT INTO inapp_experiences (
        tenant_id, name, slug, domain_type, studio_mode, goal_type, business_entity_id,
        entry_screen_key, theme_json, status, active_status, delete_status
      ) VALUES (
        ?, 'KonkanTrip Beach Resort Concierge', ?, 'HOSPITALITY', 'GUIDED', 'BOOKING_CONFIRMED', ?,
        'catalog', ?, 'PUBLISHED', 1, 0
      )
    `).run(tenantId, experienceSlug, hospEntityId, JSON.stringify({ coverImageUrl: "https://cdn.example/konkan-cover.jpg" }));
    experienceId = Number(expRes.lastInsertRowid);

    const insScreen = db.prepare(`
      INSERT INTO inapp_screens (
        experience_id, screen_key, screen_type, title, subtitle, next_screen_key, display_order, config_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const sCat = insScreen.run(experienceId, "catalog", "CATALOG", "Choose Your Room", "Live tariff", "guest_details", 1, JSON.stringify({ componentType: "catalog_browser" }));
    const sGuest = insScreen.run(experienceId, "guest_details", "DYNAMIC_FORM", "Guest Details", "Confirm your contact details", "confirmation", 2, JSON.stringify({ componentType: "requirement_collection" }));
    insScreen.run(experienceId, "confirmation", "CONFIRMATION", "Booking Confirmed", "Voucher sent on WhatsApp", null, 3, JSON.stringify({ componentType: "success_receipt", isTerminal: true }));

    void sCat;
    const insField = db.prepare(`
      INSERT INTO inapp_form_fields (
        screen_id, field_key, label, input_type, validation_rules_json, crm_field_mapping, display_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insField.run(Number(sGuest.lastInsertRowid), "full_name", "Full Name", "TEXT", JSON.stringify({ required: true }), "name", 1);
    insField.run(Number(sGuest.lastInsertRowid), "whatsapp_phone", "WhatsApp Number", "PHONE", JSON.stringify({ required: true }), "phone", 2);
    insField.run(Number(sGuest.lastInsertRowid), "check_in_date", "Check-in Date", "DATE", JSON.stringify({ required: true }), "check_in", 3);
    insField.run(Number(sGuest.lastInsertRowid), "check_out_date", "Check-out Date", "DATE", JSON.stringify({ required: true }), "check_out", 4);

    // 5. Seed active WABA line + Flow #28-style Welcome -> Book a Stay -> OPEN_INAPP_EXPERIENCE + CATALOG_BROWSER fallback
    db.prepare(`
      INSERT INTO waba_phone_numbers (
        id, tenant_id, display_name, phone_number, phone_number_id, waba_id,
        quality_rating, status, is_active, active_status, is_default, registered_by, access_token
      ) VALUES (?, ?, 'KonkanTrip WA', '+91 93073 82030', ?, ?, 'GREEN', 'ACTIVE', 1, 1, 1, 'system', 'EAA_MOCK_VALID_TOKEN_000000000000000000000000099')
    `).run(`line_kt_${suffix}`, tenantId, phoneNumberId, `WABA_KT_${suffix}`);

    const flowNodes = [
      {
        id: "node_trigger",
        type: "TRIGGER_WHATSAPP",
        title: "Inbound WhatsApp Message",
        config: { triggerType: "KEYWORD_MATCH", keywords: ["hi", "hello"], matchType: "CONTAINS" }
      },
      {
        id: "node_welcome",
        type: "SEND_MESSAGE",
        title: "Welcome & Options",
        config: {
          messageType: "BUTTONS",
          text: "Welcome to KonkanTrip Beach Resort!",
          options: [
            { id: "opt_survya", title: "Book a Stay", value: "SURVYA" },
            { id: "opt_browse", title: "Browse on WhatsApp", value: "WHATSAPP" }
          ]
        }
      },
      {
        id: "node_open_survya",
        type: "OPEN_INAPP_EXPERIENCE",
        title: "Open in Survya Studio",
        config: {
          experienceSlug,
          buttonLabel: "Book a Stay",
          messageText: "Tap Book a Stay to browse live rooms & receive instant receipt on WhatsApp.",
          waitForCompletion: true
        }
      },
      {
        id: "node_catalog",
        type: "CATALOG_BROWSER",
        title: "Browse Offerings",
        config: { entityId: hospEntityId, pageSize: 5 }
      }
    ];
    const flowTransitions = [
      { id: "t1", source: "node_trigger", target: "node_welcome", sourceHandle: "default" },
      { id: "t2", source: "node_welcome", target: "node_open_survya", sourceHandle: "opt_survya", optionId: "opt_survya" },
      { id: "t3", source: "node_welcome", target: "node_catalog", sourceHandle: "opt_browse", optionId: "opt_browse" }
    ];

    const fRes = db.prepare(`
      INSERT INTO conversation_flows (
        uuid, tenant_id, phone_number_id, name, category, flow_role, trigger_type,
        status, is_default, priority, created_at, updated_at
      ) VALUES (?, ?, ?, 'KonkanTrip Beach Resort Flow', 'HOSPITALITY', 'MAIN', 'KEYWORD_MATCH', 'PUBLISHED', 1, 100, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `).run(crypto.randomUUID(), tenantId, phoneNumberId);
    flowId = Number(fRes.lastInsertRowid);

    const vRes = db.prepare(`
      INSERT INTO conversation_flow_versions (
        flow_id, version_number, status, nodes_json, transitions_json, variables_json, published_at, created_at
      ) VALUES (?, 1, 'PUBLISHED', ?, ?, '{}', UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `).run(flowId, JSON.stringify(flowNodes), JSON.stringify(flowTransitions));
    const versionId = Number(vRes.lastInsertRowid);

    db.prepare(`
      UPDATE conversation_flows SET published_version_id = ?, current_draft_version_id = ? WHERE id = ?
    `).run(versionId, versionId, flowId);
  });

  after(async () => {
    globalThis.fetch = origFetch;
    await closeTestResources();
  });

  test("A1: Unified catalog omits stale demo villas, reads real Hospitality rooms with Indian GST slabs, and keeps non-hospitality entity separate", () => {
    const unified = unifiedCatalogService.getUnifiedOfferings(tenantId, { entityId: hospEntityId });
    assert.equal(unified.source, "HOSPITALITY_INVENTORY");
    const titles = unified.offerings.map((o) => o.title);
    assert.ok(titles.includes("Couple Room"));
    assert.ok(titles.includes("Luxury Suite"));
    for (const demoTitle of unifiedCatalogService.DEMO_HOSPITALITY_TITLES) {
      assert.ok(!titles.includes(demoTitle), `Stale demo villa '${demoTitle}' must be archived & excluded`);
    }

    const catalogItemsView = catalogService.getItems(hospEntityId);
    assert.equal(catalogItemsView.length, 2);

    const flowSearch = universalCatalogService.searchCatalog(tenantId, { entityId: hospEntityId, query: "Couple" });
    assert.equal(flowSearch.length, 1);
    assert.equal(flowSearch[0].title, "Couple Room");

    // Non-hospitality dining entity keeps its own catalog_items intact
    const diningItems = catalogService.getItems(diningEntityId);
    assert.equal(diningItems.length, 1);
    assert.equal(diningItems[0].title, "Kokum Cooler");

    // Pricing slabs: <= ₹7500 -> 12% GST, > ₹7500 -> 18% GST
    const q1 = unifiedCatalogService.calculateUnifiedQuote(tenantId, {
      roomTypeId: coupleRoomId,
      propertyId,
      checkIn: "2027-04-10",
      checkOut: "2027-04-11",
      adults: 2,
      rooms: 1
    });
    assert.equal(q1.taxPercent, 12);
    assert.equal(q1.netSubtotal, 3000);
    assert.equal(q1.totalGst, 360);
    assert.equal(q1.grandTotal, 3360);

    const q2 = unifiedCatalogService.calculateUnifiedQuote(tenantId, {
      roomTypeId: luxuryRoomId,
      propertyId,
      checkIn: "2027-04-10",
      checkOut: "2027-04-11",
      adults: 2,
      rooms: 1
    });
    assert.equal(q2.taxPercent, 18);
    assert.equal(q2.totalGst, 1530);
    assert.equal(q2.grandTotal, 10030);
  });

  test("A2: Room image updates in Hospitality Inventory sync live across #catalog and Studio /x/:slug", () => {
    hospitalityConfigService.addRoomImage(propertyId, coupleRoomId, {
      image_url: "https://cdn.example/couple-room-v1.jpg",
      is_primary: true
    }, tenantId, "test");

    const secondImg = hospitalityConfigService.addRoomImage(propertyId, coupleRoomId, {
      image_url: "https://cdn.example/couple-room-v2.jpg",
      is_primary: false
    }, tenantId, "test");

    let catList = catalogService.getItems(hospEntityId);
    let coupleCat = catList.find((i) => i.title === "Couple Room");
    assert.equal(coupleCat.primary_image_url, "https://cdn.example/couple-room-v1.jpg");

    hospitalityConfigService.setPrimaryImage(secondImg.id, coupleRoomId, tenantId, "test");

    catList = catalogService.getItems(hospEntityId);
    coupleCat = catList.find((i) => i.title === "Couple Room");
    assert.equal(coupleCat.primary_image_url, "https://cdn.example/couple-room-v2.jpg");

    const studioCat = inappRuntimeService.getCatalogItems(experienceSlug);
    const studioCouple = studioCat.items.find((i) => i.title === "Couple Room");
    assert.equal(studioCouple.primaryImageUrl, "https://cdn.example/couple-room-v2.jpg");
  });

  test("B1: metaWhatsAppService.sendInteractiveCtaUrl formats valid Meta cta_url payload (mocked fetch)", async () => {
    let capturedUrl = null;
    let capturedPayload = null;
    globalThis.fetch = async (url, init) => {
      capturedUrl = url;
      capturedPayload = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ messages: [{ id: "wamid.mock_cta_001" }] })
      };
    };

    const res = await metaWhatsAppService.sendInteractiveCtaUrl({
      to: "919876543210",
      bodyText: "Tap Book a Stay to choose rooms inside Survya.",
      displayText: "Book a Stay",
      url: "https://app.survya.com/x/konkantrip-beach-resort-concierge?token=ct_abc.sig",
      headerMediaUrl: "https://cdn.example/konkan-cover.jpg",
      footerText: "KonkanTrip Concierge",
      customCredentials: {
        phoneNumberId: "1510764325447375",
        token: "EAA_MOCK_NON_SANDBOX_VALID_TOKEN_000000000000000000000000001",
        isSimulation: false
      }
    });

    assert.equal(res.success, true);
    assert.equal(res.messageId, "wamid.mock_cta_001");
    assert.ok(capturedUrl.endsWith("/1510764325447375/messages"));
    assert.equal(capturedPayload.type, "interactive");
    assert.equal(capturedPayload.interactive.type, "cta_url");
    assert.equal(capturedPayload.interactive.header.type, "image");
    assert.equal(capturedPayload.interactive.header.image.link, "https://cdn.example/konkan-cover.jpg");
    assert.equal(capturedPayload.interactive.action.name, "cta_url");
    assert.equal(capturedPayload.interactive.action.parameters.display_text, "Book a Stay");
    assert.ok(capturedPayload.interactive.action.parameters.url.includes("?token=ct_abc.sig"));
  });

  test("B2 + A3: WhatsApp Book a Stay -> cta_url ?token= -> Studio pre-fill & atomic confirmation prevents double-booking and syncs receipt to WhatsApp thread", async () => {
    // 1. Customer says Hi
    const turn1 = await conversationFlowEngine.processTurn({
      senderPhone: customerPhone,
      userInput: "Hi",
      phoneNumberId,
      tenantId,
      propertyId,
      context: { tenantId, propertyId, customerName: "Aarav Deshmukh" }
    });
    assert.equal(turn1.handled, true);
    assert.equal(turn1.currentNodeId, "node_welcome");

    // 2. Customer taps "Book a Stay" (opt_survya) -> OPEN_INAPP_EXPERIENCE generates CTA_URL with ?token=
    const turn2 = await conversationFlowEngine.processTurn({
      senderPhone: customerPhone,
      userInput: "Book a Stay",
      userPayload: { id: "opt_survya", title: "Book a Stay" },
      phoneNumberId,
      tenantId,
      propertyId,
      context: { tenantId, propertyId, customerName: "Aarav Deshmukh" }
    });
    assert.equal(turn2.handled, true);
    assert.equal(turn2.currentNodeId, "node_open_survya");
    assert.equal(turn2.replyInteractive?.type, "CTA_URL");
    assert.equal(turn2.replyInteractive?.displayText, "Book a Stay");
    assert.ok(turn2.replyInteractive?.url.includes(`/x/${experienceSlug}?token=`));

    const parsedUrl = new URL(turn2.replyInteractive.url);
    const signedToken = parsedUrl.searchParams.get("token");
    assert.ok(signedToken && signedToken.startsWith("ct_"));

    // 3. Studio redeems ?token= and verifies Guest Details pre-fill fields are present
    const redeemed = inappRuntimeService.redeemContinuation(experienceSlug, signedToken);
    assert.ok(redeemed.sessionToken);
    assert.equal(redeemed.stateData.whatsapp_phone, customerPhone);
    assert.equal(redeemed.stateData.full_name, "Aarav Deshmukh");

    // 4. Customer selects Couple Room on catalog screen
    const step1 = await inappRuntimeService.navigateSession(experienceSlug, {
      sessionToken: redeemed.sessionToken,
      fromScreenKey: "catalog",
      action: "NEXT",
      targetScreenKey: "guest_details",
      selectedItemId: coupleRoomId
    });
    assert.equal(step1.currentScreenKey, "guest_details");

    // 5. Customer confirms booking on Step 5 (transitions to terminal confirmation screen)
    const step2 = await inappRuntimeService.navigateSession(experienceSlug, {
      sessionToken: redeemed.sessionToken,
      fromScreenKey: "guest_details",
      action: "SUBMIT_ORDER",
      targetScreenKey: "confirmation",
      formValues: {
        full_name: "Aarav Deshmukh",
        whatsapp_phone: customerPhone,
        check_in_date: "2027-05-10",
        check_out_date: "2027-05-11"
      }
    });
    assert.equal(step2.goalStatus, "COMPLETED");
    assert.ok(step2.goalOutcome?.referenceCode);
    assert.equal(step2.goalOutcome.monetaryValue, 3360);

    // 6. Dispatch WhatsApp confirmation + receipt URL (sandbox mode skips live fetch)
    const waConf = await inappRuntimeService.dispatchWhatsappConfirmation(redeemed.sessionToken, step2, { isSimulation: true });
    assert.equal(waConf.success, true);
    assert.ok(waConf.body.includes(step2.goalOutcome.referenceCode));
    assert.ok(waConf.body.includes(`/api/v1/public/receipt/${step2.goalOutcome.referenceCode}`));

    // 7. Return to WhatsApp URL is provided cleanly
    const sw = inappRuntimeService.switchChannelOwner(experienceSlug, {
      sessionToken: redeemed.sessionToken,
      targetChannel: "WHATSAPP"
    });
    assert.equal(sw.channelOwner, "WHATSAPP");
    assert.ok(sw.whatsappReturnUrl && sw.whatsappReturnUrl.startsWith("https://wa.me/"));

    // 8. Studio Analytics incremented cleanly
    const analytics = studioAnalyticsService.getStudioAnalytics(tenantId, { days: 30 });
    assert.ok(analytics.funnel.waLinkClicks >= 1);
    assert.ok(analytics.funnel.chatLaunches >= 1);
    assert.ok(analytics.funnel.goalsCompleted >= 1);
    assert.ok(analytics.funnel.totalAttributedRevenue >= 3360);

    // 9. Overbooking Prevention (Couple Room only has 1 physical unit -> 2nd booking for overlapping dates must throw 409)
    const secondSess = inappRuntimeService.startOrResumeSession(experienceSlug, {
      contactPhone: "919999905555",
      contactName: "Second Guest"
    });
    await inappRuntimeService.navigateSession(experienceSlug, {
      sessionToken: secondSess.sessionToken,
      fromScreenKey: "catalog",
      action: "NEXT",
      targetScreenKey: "guest_details",
      selectedItemId: coupleRoomId
    });
    await assert.rejects(
      () => inappRuntimeService.navigateSession(experienceSlug, {
        sessionToken: secondSess.sessionToken,
        fromScreenKey: "guest_details",
        action: "SUBMIT_ORDER",
        targetScreenKey: "confirmation",
        formValues: {
          full_name: "Second Guest",
          whatsapp_phone: "919999905555",
          check_in_date: "2027-05-10",
          check_out_date: "2027-05-11"
        }
      }),
      (err) => {
        assert.equal(err.statusCode, 409);
        assert.equal(err.code, "OVERBOOKING_PREVENTED");
        return true;
      }
    );
  });

  test("B3: Flow Builder CTA_URL validation, SEND_MESSAGE CTA_URL mode, Konkantrip Flow #28 migration & Inbox logging", async () => {
    // 1. Validate CTA_URL node rules (reject invalid http:// URL or >20 char buttonLabel)
    const invalidValidation = conversationFlowService.validateFlowGraph([
      { id: "n1", type: "TRIGGER_WHATSAPP", config: { triggerType: "INBOUND_ANY" } },
      { id: "n2", type: "CTA_URL", config: { bodyText: "Gallery", buttonLabel: "This label is over twenty characters", url: "http://insecure.example" } }
    ], [{ source: "n1", target: "n2" }]);
    assert.equal(invalidValidation.isValid, false);
    assert.ok(invalidValidation.errors.some(e => /20-character/i.test(e)));
    assert.ok(invalidValidation.errors.some(e => /https:\/\//i.test(e)));

    const validValidation = conversationFlowService.validateFlowGraph([
      { id: "n1", type: "TRIGGER_WHATSAPP", config: { triggerType: "INBOUND_ANY" } },
      {
        id: "n2",
        type: "CTA_URL",
        config: {
          headerImageUrl: "https://cdn.example/gallery.jpg",
          bodyText: "Explore our Sea-View & Luxury Rooms inside WhatsApp:",
          footerText: "Konkantrip Beach Resort",
          buttonLabel: "View Rooms",
          url: "https://konkantripbeachresort.com/visitors-gallery/"
        }
      },
      {
        id: "n3",
        type: "SEND_MESSAGE",
        config: {
          messageType: "CTA_URL",
          bodyText: "Read verified guest reviews on MakeMyTrip:",
          footerText: "Konkantrip Beach Resort",
          buttonLabel: "Read Reviews",
          url: "https://www.makemytrip.com/hotels/review-of-konkantrip_beach_resort-details-dapoli.html"
        }
      }
    ], [
      { source: "n1", target: "n2" },
      { source: "n2", target: "n3" }
    ]);
    assert.equal(validValidation.isValid, true);

    // 2. Seed a pre-upgrade Konkantrip Flow mimicking Flow #28 ("View Rooms Gallery" & "Guest Reviews Link")
    const legacyNodes = [
      {
        id: "node_trigger",
        type: "TRIGGER_WHATSAPP",
        config: { triggerType: "KEYWORD_MATCH", keywords: ["konkan28"], matchType: "CONTAINS" }
      },
      {
        id: "node_welcome",
        type: "SEND_MESSAGE",
        title: "Welcome & Options",
        config: {
          messageType: "BUTTONS",
          text: "Welcome to Konkantrip Beach Resort!",
          options: [
            { id: "opt_survya", title: "Make Enquiry", value: "ENQUIRY" },
            { id: "opt_gallery", title: "View Rooms", value: "GALLERY" },
            { id: "opt_reviews", title: "Read Reviews", value: "REVIEWS" }
          ]
        }
      },
      {
        id: "node_gallery",
        type: "SEND_MESSAGE",
        title: "View Rooms Gallery",
        config: { messageType: "TEXT", text: "See our gallery: https://konkantripbeachresort.com/visitors-gallery/" }
      },
      {
        id: "node_reviews",
        type: "SEND_MESSAGE",
        title: "Guest Reviews Link",
        config: { messageType: "TEXT", text: "Guest reviews: https://www.makemytrip.com/hotels/review-of-konkantrip_beach_resort-details-dapoli.html" }
      }
    ];
    const legacyTransitions = [
      { id: "lt1", source: "node_trigger", target: "node_welcome", sourceHandle: "default" },
      { id: "lt2", source: "node_welcome", target: "node_gallery", sourceHandle: "opt_gallery", optionId: "opt_gallery" },
      { id: "lt3", source: "node_welcome", target: "node_reviews", sourceHandle: "opt_reviews", optionId: "opt_reviews" }
    ];

    const ktFlowRes = db.prepare(`
      INSERT INTO conversation_flows (
        uuid, tenant_id, phone_number_id, name, category, flow_role, trigger_type,
        status, is_default, priority, created_at, updated_at
      ) VALUES (?, ?, ?, 'Konkantrip Beach Resort - Hospitality & Resorts Flow', 'HOSPITALITY', 'MAIN', 'KEYWORD_MATCH', 'PUBLISHED', 0, 120, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `).run(crypto.randomUUID(), tenantId, phoneNumberId);
    const ktFlowId = Number(ktFlowRes.lastInsertRowid);

    const ktVerRes = db.prepare(`
      INSERT INTO conversation_flow_versions (
        flow_id, version_number, status, nodes_json, transitions_json, variables_json, published_at, created_at
      ) VALUES (?, 1, 'PUBLISHED', ?, ?, '{}', UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `).run(ktFlowId, JSON.stringify(legacyNodes), JSON.stringify(legacyTransitions));
    const ktVerId = Number(ktVerRes.lastInsertRowid);
    db.prepare("UPDATE conversation_flows SET published_version_id = ?, current_draft_version_id = ? WHERE id = ?").run(ktVerId, ktVerId, ktFlowId);

    // Run idempotent schema migration & verify both nodes converted to CTA_URL
    initializeDatabase();

    const upgradedVer = db.prepare("SELECT nodes_json FROM conversation_flow_versions WHERE id = ?").get(ktVerId);
    const upgradedNodes = JSON.parse(upgradedVer.nodes_json);
    const galleryNode = upgradedNodes.find(n => n.id === "node_gallery");
    const reviewsNode = upgradedNodes.find(n => n.id === "node_reviews");

    assert.equal(galleryNode.type, "CTA_URL");
    assert.equal(galleryNode.config.buttonLabel, "View Rooms");
    assert.equal(galleryNode.config.url, "https://konkantripbeachresort.com/visitors-gallery/");

    assert.equal(reviewsNode.type, "CTA_URL");
    assert.equal(reviewsNode.config.buttonLabel, "Read Reviews");
    assert.equal(reviewsNode.config.url, "https://www.makemytrip.com/hotels/review-of-konkantrip_beach_resort-details-dapoli.html");

    // 3. Dispatch View Rooms Gallery through webhookService & verify Meta cta_url + #inbox log
    const guestPhone = "919999904321"; // Sandbox prefix -> no real Meta HTTP call
    const rawVal = { metadata: { phone_number_id: phoneNumberId, display_phone_number: "+91 93073 82030" } };
    const m1 = { id: `wamid_k1_${suffix}`, from: guestPhone, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "konkan28" } };
    const s1 = webhookService.saveCustomerReply(m1, [{ wa_id: guestPhone, profile: { name: "Rohan" } }], rawVal);
    await webhookService.processConversationalFlow(s1.reply, m1, rawVal);

    const m2 = {
      id: `wamid_k2_${suffix}`,
      from: guestPhone,
      timestamp: String(Math.floor(Date.now() / 1000)),
      type: "interactive",
      interactive: { type: "button_reply", button_reply: { id: "opt_gallery", title: "View Rooms" } }
    };
    const s2 = webhookService.saveCustomerReply(m2, [{ wa_id: guestPhone, profile: { name: "Rohan" } }], rawVal);
    const flowExec = await webhookService.processConversationalFlow(s2.reply, m2, rawVal);
    assert.equal(flowExec.success, true);

    const inboxRow = db.prepare(`
      SELECT message_body, reply_text, source
      FROM customer_replies
      WHERE tenant_id = ? AND from_phone = ? AND message_type = 'outbound'
      ORDER BY id DESC LIMIT 1
    `).get(tenantId, guestPhone);
    assert.ok(inboxRow, "Outbound CTA_URL reply should be recorded in #inbox");
    assert.ok(inboxRow.reply_text.includes("[View Rooms]"));
    assert.ok(inboxRow.reply_text.includes("https://konkantripbeachresort.com/visitors-gallery/"));
  });

  test("A4: Hospitality tenant with 0 pre-existing business_entities rows auto-populates #catalog & Studio dropdowns and surfaces all rooms", async () => {
    const mockRes = () => ({
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; return this; }
    });

    // Provision a fresh hospitality tenant (no manual business_entities rows)
    const t4Res = db.prepare(`
      INSERT INTO tenants (name, slug, status, plan_code, primary_domain, allowed_domains_json)
      VALUES ('KonkanTrip Tenant 4', ?, 'ACTIVE', 'ENTERPRISE', 'HOSPITALITY', '["HOSPITALITY"]')
    `).run(`konkantrip_t4_${suffix}`);
    const t4Id = Number(t4Res.lastInsertRowid);

    const p4 = hospitalityConfigService.createProperty({
      name: "KonkanTrip Beach Resort",
      city: "Dapoli",
      phone: "919307382030",
      publication_status: "DRAFT"
    }, t4Id, "owner_t4");

    // Delete any synced entity temporarily to simulate an un-synced legacy tenant row
    db.prepare("DELETE FROM business_entities WHERE tenant_id = ?").run(t4Id);

    const couple = hospitalityConfigService.createRoomCategory(p4.id, {
      name: "Couple Room",
      base_rate: 3000,
      max_adults: 2,
      primary_image_url: "https://cdn.example/t4-couple.jpg"
    }, t4Id, "owner_t4");
    hospitalityConfigService.createRoomCategory(p4.id, {
      name: "Family Rooms",
      base_rate: 4000,
      max_adults: 4,
      primary_image_url: "https://cdn.example/t4-family.jpg"
    }, t4Id, "owner_t4");
    hospitalityConfigService.createRoomCategory(p4.id, {
      name: "Luxury Rooms",
      base_rate: 5000,
      max_adults: 3,
      primary_image_url: "https://cdn.example/t4-luxury.jpg"
    }, t4Id, "owner_t4");
    void couple;

    hospitalityConfigService.publishProperty(p4.id, t4Id, "owner_t4", true);

    // 1. /api/v1/entities & /api/commerce/entities both populate KonkanTrip Beach Resort
    const ownerUser = { id: "owner_t4", tenant_id: t4Id, role: "ADMIN", workspace_role: "OWNER" };
    const entRes = mockRes();
    await catalogController.listEntities({ user: ownerUser, query: {} }, entRes);
    assert.equal(entRes.statusCode, 200);
    assert.equal(entRes.body.success, true);
    assert.ok(entRes.body.entities.length >= 1);
    const linkedEntity = entRes.body.entities.find(e => e.name === "KonkanTrip Beach Resort");
    assert.ok(linkedEntity, "KonkanTrip Beach Resort must appear in entities dropdown");
    assert.equal(linkedEntity.property_id, p4.id);

    // 2. #catalog /api/v1/entities/:id/items surfaces all 3 Hospitality room categories
    const itemsRes = mockRes();
    await catalogController.listItems({ user: ownerUser, params: { id: linkedEntity.id }, query: {} }, itemsRes);
    assert.equal(itemsRes.statusCode, 200);
    assert.equal(itemsRes.body.success, true);
    assert.equal(itemsRes.body.items.length, 3);
    assert.deepEqual(
      itemsRes.body.items.map(i => ({ title: i.title, price: i.base_price })),
      [
        { title: "Couple Room", price: 3000 },
        { title: "Family Rooms", price: 4000 },
        { title: "Luxury Rooms", price: 5000 }
      ]
    );

    // 3. Survya Studio Branding & Connections saves & retains business_entity_id across reloads
    const createExpRes = mockRes();
    await inappExperienceController.createExperience({
      user: ownerUser,
      body: { name: "KonkanTrip Beach Resort Concierge", domain_type: "HOSPITALITY", slug: `kt4-concierge-${suffix}` }
    }, createExpRes);
    assert.equal(createExpRes.statusCode, 201);
    const createdExpId = createExpRes.body.data.id;

    const updRes = mockRes();
    await inappExperienceController.updateExperience({
      user: ownerUser,
      params: { id: createdExpId },
      body: { business_entity_id: linkedEntity.id }
    }, updRes);
    assert.equal(updRes.statusCode, 200);
    assert.equal(updRes.body.data.business_entity_id, linkedEntity.id);

    const getExpRes = mockRes();
    await inappExperienceController.getExperience({
      user: ownerUser,
      params: { id: createdExpId }
    }, getExpRes);
    assert.equal(getExpRes.statusCode, 200);
    assert.equal(getExpRes.body.data.business_entity_id, linkedEntity.id);
  });
});
