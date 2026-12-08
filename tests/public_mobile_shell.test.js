import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { __setMockDatabase, __setMockAsyncPool } from "../src/shared/index.js";
import { inappRuntimeService, inappNegotiationService } from "../src/modules/studio/index.js";
import { whatsappCommandController } from "../src/modules/whatsapp/index.js";

const currentFilename = fileURLToPath(import.meta.url);
const currentDirname = path.dirname(currentFilename);
const ROOT = path.resolve(currentDirname, "..");

/**
 * Offline In-Memory Harness for Public Mobile App Shell (/x/:slug) backend APIs.
 * Zero production DB connections, zero live Meta API sends (isSimulation: true).
 */
function createMobileShellTestHarness() {
  const tables = {
    tenants: [
      { id: 1, name: "KonkanTrip Hospitality", slug: "konkantrip", timezone: "Asia/Kolkata", is_sandbox: 1 }
    ],
    properties: [
      {
        id: 1,
        tenant_id: 1,
        name: "KonkanTrip Beach Resort",
        description: "Beachfront cottages & family stays",
        address: "Alibaug Beach Road",
        city: "Alibaug",
        state: "Maharashtra",
        country: "India",
        phone: "919307382030",
        email: "stay@konkantrip.example.com",
        latitude: 18.6414,
        longitude: 72.8722,
        check_in_time: "14:00",
        check_out_time: "11:00",
        logo_url: "https://cdn.example.com/konkan-logo.png",
        cover_image_url: "https://cdn.example.com/konkan-cover.jpg",
        gallery_json: JSON.stringify([
          {
            id: "prop_1",
            image_url: "https://cdn.example.com/konkan-cover.jpg",
            caption: "Beachfront Lawn & Palms",
            category: "Resort & Amenities",
            is_primary: true
          },
          {
            id: "prop_2",
            image_url: "https://cdn.example.com/konkan-sunset.jpg",
            caption: "Sunset Deck",
            category: "Surroundings",
            is_primary: false
          }
        ]),
        currency: "INR",
        publication_status: "PUBLISHED",
        delete_status: 0,
        active_status: 1
      }
    ],
    business_entities: [
      {
        id: 10,
        tenant_id: 1,
        domain: "HOSPITALITY",
        name: "KonkanTrip Beach Resort",
        settings_json: JSON.stringify({ property_id: 1 }),
        active_status: 1,
        delete_status: 0
      }
    ],
    inapp_experiences: [
      {
        id: 1,
        tenant_id: 1,
        slug: "konkantrip-beach-resort-concierge",
        name: "KonkanTrip Beach Resort Concierge",
        domain_type: "HOSPITALITY",
        business_entity_id: 10,
        crm_pipeline_id: null,
        entry_screen_key: "welcome",
        theme_json: JSON.stringify({
          primaryColor: "#0F766E",
          secondaryColor: "#F8FAFC",
          accentColor: "#14B8A6",
          logoUrl: "https://cdn.example.com/konkan-logo.png",
          coverImageUrl: "https://cdn.example.com/konkan-cover.jpg",
          trustBadges: ["Beachfront", "Direct Rate", "Instant Confirm", "4.9â˜… Rated"]
        }),
        features_json: JSON.stringify({ enableRateDiscussion: true }),
        business_hours_json: "{}",
        goal_type: "BOOKING_CONFIRMED",
        goal_config_json: "{}",
        status: "PUBLISHED",
        published_version_id: null,
        active_status: 1,
        delete_status: 0
      }
    ],
    inapp_screens: [
      {
        id: 11,
        tenant_id: 1,
        experience_id: 1,
        screen_key: "welcome",
        title: "Welcome",
        subtitle: "Explore rooms & check dates",
        screen_type: "CATALOG_EXPLORER",
        config_json: "{}",
        navigation_rules_json: JSON.stringify({ next: "confirmation" }),
        display_order: 1,
        active_status: 1,
        delete_status: 0
      },
      {
        id: 13,
        tenant_id: 1,
        experience_id: 1,
        screen_key: "intake_form",
        title: "Guest Details",
        subtitle: "Required preferences",
        screen_type: "DYNAMIC_FORM",
        config_json: "{}",
        navigation_rules_json: JSON.stringify({ next: "confirmation" }),
        display_order: 2,
        active_status: 1,
        delete_status: 0
      },
      {
        id: 12,
        tenant_id: 1,
        experience_id: 1,
        screen_key: "confirmation",
        title: "Confirmed",
        subtitle: "Reservation logged",
        screen_type: "CONFIRMATION",
        config_json: JSON.stringify({ isTerminal: true }),
        navigation_rules_json: "{}",
        display_order: 3,
        active_status: 1,
        delete_status: 0
      }
    ],
    inapp_form_fields: [
      {
        id: 901,
        tenant_id: 1,
        screen_id: 13,
        field_key: "special_request",
        label: "Special Request",
        field_type: "TEXT",
        is_required: 1,
        validation_rules_json: "{}",
        display_order: 1,
        active_status: 1,
        delete_status: 0
      }
    ],
    inapp_sessions: [],
    inapp_rate_negotiations: [
      {
        id: 77,
        tenant_id: 1,
        experience_id: 1,
        session_id: 1,
        reference_code: "NEG-77",
        room_type_id: 101,
        item_title: "Couple Room",
        quantity: 1,
        base_unit_price: 3000,
        customer_offer_price: 2700,
        approved_final_price: 2700,
        status: "AUTO_APPROVED",
        valid_until: new Date(Date.now() + 30 * 60000).toISOString(),
        active_status: 1,
        delete_status: 0,
        created_at: new Date().toISOString()
      }
    ],
    room_types: [
      {
        id: 101,
        tenant_id: 1,
        property_id: 1,
        name: "Couple Room",
        room_code: "COUPLE",
        base_rate: 3000,
        description: "AC Cottage overlooking palms",
        allow_rate_discussion: 0,
        primary_image_url: "https://cdn.example.com/couple-1.jpg",
        active: 1,
        status: "ACTIVE"
      },
      {
        id: 102,
        tenant_id: 1,
        property_id: 1,
        name: "Family Room",
        room_code: "FAMILY",
        base_rate: 4000,
        bed_type: "2 Queen Beds",
        view_type: "Pool View",
        description: "Spacious cottage for 4 guests",
        allow_rate_discussion: 1,
        min_floor_price: 3600,
        max_auto_discount_pct: 10,
        primary_image_url: "https://cdn.example.com/family-1.jpg",
        active: 1,
        status: "ACTIVE"
      },
      {
        id: 103,
        tenant_id: 1,
        property_id: 1,
        name: "Luxury Rooms",
        room_code: "LUXURY",
        base_rate: 5000,
        description: "Pooled category inventory suite (zero physical room keys)",
        allow_rate_discussion: 0,
        primary_image_url: "https://cdn.example.com/luxury-1.jpg",
        active: 1,
        status: "ACTIVE"
      }
    ],
    hospitality_physical_rooms: [
      { id: 1, tenant_id: 1, property_id: 1, room_type_id: 101, operational_status: "READY" },
      { id: 2, tenant_id: 1, property_id: 1, room_type_id: 101, operational_status: "READY" },
      { id: 3, tenant_id: 1, property_id: 1, room_type_id: 102, operational_status: "READY" },
      { id: 4, tenant_id: 1, property_id: 1, room_type_id: 102, operational_status: "READY" }
    ],
    room_inventory_daily: [
      { id: 1, tenant_id: 1, room_type_id: 101, inventory_date: "2026-12-20", total_rooms: 2, blocked_qty: 0, out_of_service_qty: 0, allocated_qty: 0, is_closed: 1, base_rate: 3000 }
    ],
    hospitality_inventory_blocks: [
      { id: 1, tenant_id: 1, property_id: 1, room_type_id: 101, start_date: "2026-12-21", end_date: "2026-12-21", blocked_qty: 2, status: "ACTIVE" }
    ],
    hospitality_rate_plans: [
      { id: 1, tenant_id: 1, property_id: 1, name: "Room Only", code: "EP", meal_plan: "EP", description: "Flexible stay", is_active: 1 },
      { id: 2, tenant_id: 1, property_id: 1, name: "Bed & Breakfast", code: "CP", meal_plan: "CP", description: "Includes morning breakfast", is_active: 1 }
    ],
    hospitality_tax_rules: [
      { id: 1, tenant_id: 1, property_id: 1, percentage: 12, min_slab_rate: 0, max_slab_rate: 7500, is_active: 1 }
    ],
    hospitality_facilities: [
      { id: 1, tenant_id: 1, property_id: 1, name: "Private Beach Access", category: "RECREATION", is_active: 1 },
      { id: 2, tenant_id: 1, property_id: 1, name: "Free Wi-Fi", category: "ESSENTIALS", is_active: 1 }
    ],
    hospitality_policies: [
      { id: 1, tenant_id: 1, property_id: 1, policy_type: "CHECKIN", title: "Check-In", content: "2:00 PM check-in with photo ID." }
    ],
    hospitality_faqs: [
      { id: 1, tenant_id: 1, property_id: 1, category: "TIMINGS", question: "What are check-in hours?", answer: "Check-in starts at 2:00 PM.", display_order: 1, is_active: 1 }
    ],
    catalog_addon_groups: [
      { id: 1, tenant_id: 1, name: "Stay Extras", title: "Stay Extras", delete_status: 0 }
    ],
    catalog_addons: [
      { id: 501, tenant_id: 1, group_id: 1, name: "Airport Ferry Transfer", description: "Mandwa jetty pickup", price: 600, price_mode: "FIXED", gst_percent: 12, max_quantity: 4, is_available: 1, delete_status: 0, display_order: 1 }
    ],
    hospitality_room_images: [
      { id: 801, tenant_id: 1, room_type_id: 101, image_url: "https://cdn.example.com/couple-1.jpg", caption: "Couple Cottage Exterior", is_primary: 1, display_order: 1 },
      { id: 802, tenant_id: 1, room_type_id: 101, image_url: "https://cdn.example.com/couple-balcony.jpg", caption: "Private Balcony", is_primary: 0, display_order: 2 }
    ],
    catalog_items: [],
    catalog_availability_slots: [],
    booking_enquiries: [],
    quotes: [],
    universal_transactions: [],
    business_goal_outcomes: [],
    crm_pipelines: [{ id: 1, tenant_id: 1, industry_type: "BOOKING", stages_json: "[]", delete_status: 0 }],
    crm_records: [],
    contacts: [],
    customer_replies: [],
    waba_phone_numbers: [],
    email_notification_logs: [],
    ai_knowledge_sources: [],
    audit_logs: [],
    team_members: [],
    tenant_commands: [
      { id: 1, tenant_id: 1, keyword: "/today", audience: "STAFF", action_type: "STAFF_TODAY", is_active: 1, delete_status: 0, aliases_json: "[]" }
    ],
    users: [
      { id: "usr_owner_1", tenant_id: 1, name: "Shivam Khomane", email: "shivam@konkantrip.example.com", phone: "9307382030", role: "OWNER", status: "ACTIVE" }
    ]
  };

  let seq = 1000;

  const mockDb = {
    exec() {
      return { changes: 0 };
    },
    prepare(sql) {
      const norm = sql.replace(/\s+/g, " ").trim();
      return {
        all(...params) {
          if (norm.includes("FROM inapp_screens WHERE experience_id = ?")) {
            return tables.inapp_screens.filter((s) => Number(s.experience_id) === Number(params[0]));
          }
          if (norm.includes("FROM inapp_form_fields")) {
            return tables.inapp_form_fields.filter((f) => Number(f.screen_id) === Number(params[0]));
          }
          if (norm.includes("FROM hospitality_policies")) return tables.hospitality_policies;
          if (norm.includes("FROM hospitality_facilities")) return tables.hospitality_facilities;
          if (norm.includes("FROM hospitality_rate_plans")) return tables.hospitality_rate_plans;
          if (norm.includes("FROM hospitality_faqs")) return tables.hospitality_faqs;
          if (norm.includes("FROM hospitality_tax_rules")) return tables.hospitality_tax_rules;
          if (norm.includes("FROM hospitality_room_images")) {
            return (tables.hospitality_room_images || []).filter(
              (img) => Number(img.room_type_id) === Number(params[0]) && Number(img.tenant_id) === Number(params[1] ?? img.tenant_id)
            );
          }
          if (norm.includes("FROM room_types") && !norm.includes("WHERE id = ?")) return tables.room_types;
          if (norm.includes("FROM catalog_addons a")) {
            return tables.catalog_addons.map((a) => ({ ...a, group_name: "Stay Extras", group_title: "Stay Extras" }));
          }
          if (norm.includes("FROM catalog_addons WHERE id IN")) {
            return tables.catalog_addons.filter((a) => params.map(Number).includes(a.id));
          }
          if (norm.includes("FROM universal_transactions")) {
            return tables.universal_transactions.filter((t) => Number(t.tenant_id) === Number(params[0]));
          }
          if (norm.includes("FROM inapp_rate_negotiations")) {
            return tables.inapp_rate_negotiations.filter((n) => Number(n.session_id) === Number(params[0]));
          }
          if (norm.includes("FROM tenant_commands")) {
            return (tables.tenant_commands || []).filter((c) => Number(c.tenant_id) === Number(params[0]));
          }
          if (norm.includes("FROM team_members")) {
            return (tables.team_members || []).filter((m) => Number(m.tenant_id) === Number(params[0]));
          }
          if (norm.includes("FROM users u")) {
            return (tables.users || []).filter((u) => Number(u.tenant_id) === Number(params[1] || params[0]));
          }
          return [];
        },
        get(...params) {
          if (norm.includes("FROM inapp_experiences WHERE slug = ?")) {
            return tables.inapp_experiences.find((e) => e.slug === params[0]) || null;
          }
          if (norm.includes("FROM inapp_experiences WHERE id = ?")) {
            return tables.inapp_experiences.find((e) => Number(e.id) === Number(params[0])) || null;
          }
          if (norm.includes("FROM business_entities WHERE id = ?")) {
            return tables.business_entities.find((b) => Number(b.id) === Number(params[0])) || null;
          }
          if (norm.includes("SELECT COUNT(*) as cnt FROM room_types")) {
            return { cnt: tables.room_types.filter((r) => Number(r.property_id) === Number(params[1] || params[0]) && Number(r.active ?? 1) === 1).length };
          }
          if (norm.includes("SELECT COUNT(*) as c FROM room_types WHERE property_id = ?")) {
            return { c: tables.room_types.filter((r) => Number(r.property_id) === Number(params[0])).length };
          }
          if (norm.includes("FROM properties p JOIN room_types rt")) {
            const activePropIds = new Set(tables.room_types.map((r) => Number(r.property_id)));
            return tables.properties.find((p) => activePropIds.has(Number(p.id))) || null;
          }
          if (norm.includes("FROM properties WHERE id = ?")) {
            return tables.properties.find((p) => Number(p.id) === Number(params[0])) || null;
          }
          if (norm.includes("FROM properties")) {
            return tables.properties[0] || null;
          }
          if (norm.includes("FROM room_types rt")) {
            const rt = tables.room_types.find((r) => Number(r.id) === Number(params[0]) && Number(r.tenant_id) === Number(params[1])) || null;
            if (!rt) return null;
            const prop = tables.properties.find((p) => Number(p.id) === Number(rt.property_id));
            return { ...rt, property_name: prop?.name || null, property_currency: prop?.currency || "INR" };
          }
          if (norm.includes("FROM room_types WHERE id = ?")) {
            return tables.room_types.find((r) => Number(r.id) === Number(params[0])) || null;
          }
          if (norm.includes("FROM room_types WHERE tenant_id = ? AND LOWER(name)")) {
            return tables.room_types.find(
              (r) => Number(r.tenant_id) === Number(params[0]) && String(r.name || "").toLowerCase() === String(params[1] || "").toLowerCase()
            ) || null;
          }
          if (norm.includes("FROM hospitality_physical_rooms")) {
            const physRows = params.length >= 2
              ? tables.hospitality_physical_rooms.filter((r) => Number(r.room_type_id) === Number(params[1]))
              : tables.hospitality_physical_rooms;
            return { total_phys: physRows.length, oos_phys: 0 };
          }
          if (norm.includes("FROM room_inventory_daily")) {
            return tables.room_inventory_daily.find(
              (d) => Number(d.room_type_id) === Number(params[0]) && d.inventory_date === params[1]
            ) || null;
          }
          if (norm.includes("FROM hospitality_inventory_blocks")) {
            const blk = tables.hospitality_inventory_blocks
              .filter((b) => b.start_date <= params[3] && b.end_date >= params[4])
              .reduce((sum, b) => sum + Number(b.blocked_qty || 0), 0);
            return { total_dynamic_blocked: blk };
          }
          if (norm.includes("FROM booking_enquiries")) {
            return { booked_count: 0 };
          }
          if (norm.includes("FROM inapp_rate_negotiations WHERE id = ?")) {
            return tables.inapp_rate_negotiations.find((n) => Number(n.id) === Number(params[0])) || null;
          }
          if (norm.includes("FROM inapp_sessions WHERE session_token = ?")) {
            return tables.inapp_sessions.find((s) => s.session_token === params[0]) || null;
          }
          if (norm.includes("FROM inapp_sessions WHERE id = ?")) {
            return tables.inapp_sessions.find((s) => Number(s.id) === Number(params[0])) || null;
          }
          if (norm.includes("FROM hospitality_rate_plans")) {
            return tables.hospitality_rate_plans.find((r) => Number(r.id) === Number(params[0])) || tables.hospitality_rate_plans[0] || null;
          }
          if (norm.includes("FROM business_goal_outcomes")) return null;
          if (norm.includes("FROM universal_transactions WHERE")) {
            return tables.universal_transactions.find((t) => t.reference_code === params[1]) || null;
          }
          if (norm.includes("FROM contacts WHERE")) return null;
          if (norm.includes("FROM tenants WHERE")) return tables.tenants[0];
          if (norm.includes("FROM catalog_addons a")) {
            const foundAddon = tables.catalog_addons.find(
              (a) => Number(a.tenant_id) === Number(params[0]) && Number(a.id) === Number(params[1]) && Number(a.delete_status || 0) === 0
            );
            return foundAddon ? { ...foundAddon, group_title: "Stay Extras", master_tax_rate: null } : null;
          }
          if (norm.includes("FROM catalog_items")) return null;
          return null;
        },
        run(...params) {
          if (norm.startsWith("INSERT INTO inapp_sessions")) {
            const id = ++seq;
            tables.inapp_sessions.push({
              id,
              tenant_id: params[0],
              experience_id: params[1],
              session_token: params[2],
              visitor_phone: params[3],
              visitor_name: params[4],
              visitor_email: null,
              current_screen_key: params[5],
              navigation_stack_json: params[6],
              state_data_json: params[7],
              transcript_json: params[8],
              demo_mode: params[9],
              channel_owner: "SURVYA",
              goal_status: "PENDING",
              optimistic_lock_version: 1,
              status: "ACTIVE",
              delete_status: 0
            });
            return { changes: 1, lastInsertRowid: id };
          }
          if (norm.startsWith("UPDATE inapp_sessions SET current_screen_key = ?")) {
            const sessId = Number(params[params.length - 2]);
            const sess = tables.inapp_sessions.find((s) => Number(s.id) === sessId);
            if (!sess) return { changes: 0 };
            sess.current_screen_key = params[0];
            sess.navigation_stack_json = params[1];
            sess.state_data_json = params[2];
            sess.transcript_json = params[3];
            sess.visitor_phone = params[4] || sess.visitor_phone;
            sess.visitor_name = params[5] || sess.visitor_name;
            sess.goal_status = params[9];
            sess.optimistic_lock_version += 1;
            return { changes: 1 };
          }
          if (norm.startsWith("INSERT INTO business_goal_outcomes")) {
            const id = ++seq;
            tables.business_goal_outcomes.push({
              id,
              tenant_id: params[0],
              experience_id: params[1],
              reference_code: params[10],
              monetary_value: params[11]
            });
            return { changes: 1, lastInsertRowid: id };
          }
          if (norm.startsWith("INSERT INTO universal_transactions")) {
            const id = ++seq;
            tables.universal_transactions.push({
              id,
              tenant_id: params[0],
              reference_code: params[1],
              transaction_type: params[2],
              master_status_tag_code: params[3],
              customer_phone: params[4],
              customer_name: params[5],
              customer_email: params[6],
              inapp_session_id: params[9],
              service_date: params[10],
              service_end_date: params[11],
              subtotal_amount: params[13],
              tax_amount: params[14],
              grand_total: params[15],
              addons_amount: 0,
              discount_amount: 0,
              currency: params[18] || "INR",
              payment_status: "UNPAID",
              fulfillment_status: params[19] || "CONFIRMED",
              metadata_json: params[21] || JSON.stringify({ selectedItemTitle: "Couple Room", negotiationId: 77 }),
              created_at: new Date().toISOString()
            });
            return { changes: 1, lastInsertRowid: id };
          }
          if (norm.startsWith("UPDATE universal_transactions SET addons_amount = ?")) {
            const txn = tables.universal_transactions.find((t) => t.reference_code === params[3]);
            if (txn) {
              txn.addons_amount = params[0];
              txn.discount_amount = params[1];
            }
            return { changes: txn ? 1 : 0 };
          }
          return { changes: 1, lastInsertRowid: ++seq };
        }
      };
    }
  };

  // Mock async transactional pool cleanly for reserveUnifiedInventory()
  const mockPool = {
    async getConnection() {
      return {
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        async query(sql, params = []) {
          const norm = sql.replace(/\s+/g, " ").trim();
          if (norm.includes("FROM room_types WHERE id = ?")) {
            return [[tables.room_types.find((r) => Number(r.id) === Number(params[0]))]];
          }
          if (norm.includes("FROM hospitality_physical_rooms")) {
            const count = tables.hospitality_physical_rooms.filter((r) => Number(r.room_type_id) === Number(params[1])).length;
            return [[{ total_phys: count, oos_phys: 0 }]];
          }
          if (norm.includes("FROM room_inventory_daily")) {
            return [[tables.room_inventory_daily.find((d) => Number(d.room_type_id) === Number(params[0]) && d.inventory_date === params[1]) || null]];
          }
          if (norm.includes("FROM hospitality_inventory_blocks")) {
            const blk = tables.hospitality_inventory_blocks
              .filter((b) => Number(b.room_type_id) === Number(params[1]) && b.start_date <= params[3] && b.end_date >= params[4])
              .reduce((sum, b) => sum + Number(b.blocked_qty || 0), 0);
            return [[{ total_blocked: blk }]];
          }
          if (norm.includes("FROM booking_enquiries")) {
            return [[{ booked_count: 0 }]];
          }
          return [[]];
        }
      };
    }
  };

  __setMockDatabase({ db: mockDb, getDb: () => mockDb, initializeDatabase: () => {}, getSetting: () => "false" });
  __setMockAsyncPool(() => mockPool);

  return { tables, mockDb };
}

test("Mobile Shell PWA Manifest, Enriched Experience Metadata, and Live December Availability Calendar", () => {
  createMobileShellTestHarness();
  // inappRuntimeService imported at module top

  // 1. Verify PWA Manifest
  const manifest = inappRuntimeService.getExperienceManifest("konkantrip-beach-resort-concierge");
  assert.equal(manifest.name, "KonkanTrip Beach Resort Concierge");
  assert.equal(manifest.start_url, "/x/konkantrip-beach-resort-concierge");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.theme_color, "#0F766E");
  assert.equal(manifest.background_color, "#FFFFFF");
  assert.equal(manifest.icons[0].src, "https://cdn.example.com/konkan-logo.png");

  // 2. Verify Experience Metadata Enrichment (Rate Discussion enabled per experience features_json + ratePlan surcharge_pct)
  const expPayload = inappRuntimeService.getPublicExperience("konkantrip-beach-resort-concierge");
  assert.equal(expPayload.experience.pricingMode, "PER_NIGHT");
  assert.equal(expPayload.experience.features.enableRateDiscussion, true);
  assert.equal(expPayload.ratePlans.length, 2);
  assert.equal(expPayload.ratePlans[1].surcharge_pct, 15);
  assert.equal(expPayload.addOns.length, 1);
  assert.equal(expPayload.faqs.length, 1);
  assert.match(expPayload.linkedProperty.directionsUrl, /google\.com\/maps/);

  // 3. Verify Live Availability Flags Blocked & Closed Dates as soldOut
  const avail = inappRuntimeService.getPublicAvailability("konkantrip-beach-resort-concierge", {
    startDate: "2026-12-19",
    endDate: "2026-12-22",
    roomTypeId: 101,
    quantity: 1
  });
  assert.equal(avail.mode, "PER_NIGHT");
  const byDate = Object.fromEntries(avail.days.map((d) => [d.date, d]));
  assert.equal(byDate["2026-12-19"].soldOut, false);
  assert.equal(byDate["2026-12-20"].soldOut, true);
  assert.equal(byDate["2026-12-21"].soldOut, true);
  assert.equal(byDate["2026-12-22"].soldOut, false);
});

test("Mobile Shell Standard Tariff Quote (+ Add-Ons + GST), Today Date Support, Past Date Block & Activity Timeline", async () => {
  const { tables } = createMobileShellTestHarness();
  // inappRuntimeService imported at module top
  const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const tom = new Date(Date.now() + 86400000);
  const tomorrowStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(tom);

  // 1. Standard list quote (₹3000 Couple Room) from today + Airport Ferry (₹600)
  const listQuote = inappRuntimeService.calculatePublicQuote("konkantrip-beach-resort-concierge", {
    offeringId: 101,
    checkIn: todayStr,
    checkOut: tomorrowStr,
    quantity: 1,
    adults: 2,
    ratePlanId: 1,
    addOns: [{ addonId: 501, id: 501, quantity: 1 }]
  });

  assert.equal(listQuote.itemsSubtotal, 3000);
  assert.equal(listQuote.negotiatedSavings, 0);
  assert.equal(listQuote.addonsSubtotal, 600);
  assert.equal(listQuote.netSubtotal, 3600);
  assert.ok(listQuote.grandTotal > 3600);

  // 1a. Approved negotiationId adjusts subtotal and computes negotiatedSavings cleanly
  const negQuote = inappRuntimeService.calculatePublicQuote("konkantrip-beach-resort-concierge", {
    offeringId: 101,
    checkIn: todayStr,
    checkOut: tomorrowStr,
    quantity: 1,
    adults: 2,
    ratePlanId: 1,
    addOns: [{ addonId: 501, id: 501, quantity: 1 }],
    negotiationId: 77
  });
  assert.equal(negQuote.itemsSubtotal, 2700);
  assert.equal(negQuote.negotiatedSavings, 300);

  // 1b. Multi-night stay returns accurate nights count (2 nights × ₹4000 = ₹8000)
  const dayAfterStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + 2 * 86400000));
  const twoNightQuote = inappRuntimeService.calculatePublicQuote("konkantrip-beach-resort-concierge", {
    offeringId: 102,
    checkIn: todayStr,
    checkOut: dayAfterStr,
    quantity: 1,
    adults: 2,
    ratePlanId: 1
  });
  assert.equal(twoNightQuote.nights, 2);
  assert.equal(twoNightQuote.itemsSubtotal, 8000);

  // 1b. Past dates must be rejected cleanly with statusCode 400
  await assert.rejects(
    async () => inappRuntimeService.completePublicBooking("konkantrip-beach-resort-concierge", {
      offeringId: 101,
      checkIn: "2020-01-01",
      checkOut: "2020-01-02",
      quantity: 1,
      guestName: "Shivam",
      guestPhone: "919307382030",
      isSimulation: true
    }),
    (err) => err.statusCode === 400 && /Past dates/i.test(err.message)
  );

  // 2. Complete Checkout Booking starting from TODAY cleanly in simulation mode (zero WhatsApp API calls)
  const booking = await inappRuntimeService.completePublicBooking("konkantrip-beach-resort-concierge", {
    offeringId: 101,
    checkIn: todayStr,
    checkOut: tomorrowStr,
    quantity: 1,
    adults: 2,
    ratePlanId: 1,
    addOns: [{ addonId: 501, id: 501, quantity: 1 }],
    guestName: "Shivam",
    guestPhone: "919307382030",
    isSimulation: true
  });

  assert.equal(booking.success, true);
  assert.ok(booking.referenceCode);
  assert.match(booking.receiptUrl, /^\/api\/v1\/public\/receipt\//);
  assert.equal(tables.business_goal_outcomes.length, 1);
  assert.equal(tables.universal_transactions.length, 1);

  // 3. Verify Returning-Guest Activity returns 3-step timeline & receipt URL
  const activity = inappRuntimeService.getVisitorActivity("konkantrip-beach-resort-concierge", {
    sessionToken: booking.sessionToken
  });
  assert.equal(activity.items.length >= 1, true);
  const firstTxn = activity.items[0];
  assert.equal(firstTxn.referenceCode, booking.referenceCode);
  assert.equal(firstTxn.timeline.length, 3);
  assert.equal(firstTxn.timeline[0].done, true);
  assert.equal(firstTxn.timeline[1].done, true);
  assert.equal(firstTxn.timeline[2].done, true);
  assert.equal(firstTxn.receiptUrl, booking.receiptUrl);
});

test("Multi-Room Quote Calculation, Atomic Multi-Room Reservation & Overbooking Protection", async () => {
  createMobileShellTestHarness();
  // inappRuntimeService imported at module top
  const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const tom = new Date(Date.now() + 86400000);
  const tomorrowStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(tom);

  // 1. Multi-room quote: 2x Couple Room (₹3,000 each = ₹6,000) + 1x Family Room (₹4,000) = ₹10,000 + 12% GST = ₹11,200
  const multiQuote = inappRuntimeService.calculatePublicQuote("konkantrip-beach-resort-concierge", {
    items: [
      { offeringId: 101, roomTypeId: 101, quantity: 2 },
      { offeringId: 102, roomTypeId: 102, quantity: 1 }
    ],
    checkIn: todayStr,
    checkOut: tomorrowStr,
    adults: 6
  });

  assert.equal(multiQuote.items.length, 2);
  assert.equal(multiQuote.totalQuantity, 3);
  assert.equal(multiQuote.itemsSubtotal, 10000);
  assert.equal(multiQuote.totalGst, 1200);
  assert.equal(multiQuote.grandTotal, 11200);

  // 2. Atomic multi-room checkout succeeds cleanly in simulation mode
  const multiBooking = await inappRuntimeService.completePublicBooking("konkantrip-beach-resort-concierge", {
    items: [
      { offeringId: 101, roomTypeId: 101, quantity: 2 },
      { offeringId: 102, roomTypeId: 102, quantity: 1 }
    ],
    checkIn: todayStr,
    checkOut: tomorrowStr,
    adults: 6,
    guestName: "Shivam Group",
    guestPhone: "919307382030",
    isSimulation: true
  });

  assert.equal(multiBooking.success, true);
  assert.equal(multiBooking.reservationDetails.quantity, 3);
  assert.equal(multiBooking.reservationDetails.reservations.length, 2);
  assert.match(multiBooking.reservationDetails.roomName, /Couple Room/);
  assert.match(multiBooking.reservationDetails.roomName, /Family Room/);

  // 3. Overbooking prevented atomically if any room in cart exceeds available inventory (2 physical rooms max)
  await assert.rejects(
    async () => inappRuntimeService.completePublicBooking("konkantrip-beach-resort-concierge", {
      items: [
        { offeringId: 101, roomTypeId: 101, quantity: 1 },
        { offeringId: 102, roomTypeId: 102, quantity: 5 }
      ],
      checkIn: todayStr,
      checkOut: tomorrowStr,
      guestName: "Overbook Check",
      guestPhone: "919307382030",
      isSimulation: true
    }),
    (err) => err.statusCode === 409 && err.code === "OVERBOOKING_PREVENTED"
  );
});

test("Hospitality Pooled Category Booking (/book) handles prefixed ID (room_103), zero physical keys, and avoids 422", async () => {
  const { tables } = createMobileShellTestHarness();
  // inappRuntimeService imported at module top
  const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const tom = new Date(Date.now() + 86400000);
  const tomorrowStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(tom);

  // Luxury Rooms (id=103) has 0 hospitality_physical_rooms rows (pooled category inventory)
  const pooledBooking = await inappRuntimeService.completePublicBooking("konkantrip-beach-resort-concierge", {
    offeringId: "room_103",
    checkIn: todayStr,
    checkOut: tomorrowStr,
    quantity: 1,
    adults: 2,
    guestName: "Pooled Room Guest",
    guestPhone: "919307382030",
    isSimulation: true
  });

  assert.equal(pooledBooking.success, true);
  assert.ok(pooledBooking.referenceCode);
  assert.equal(pooledBooking.reservationDetails.roomTypeId, 103);
  assert.equal(pooledBooking.reservationDetails.roomName, "Luxury Rooms");
  assert.equal(pooledBooking.quote.grandTotal, 5600);
  assert.equal(tables.universal_transactions.length, 1);

  const activity = inappRuntimeService.getVisitorActivity("konkantrip-beach-resort-concierge", {
    sessionToken: pooledBooking.sessionToken
  });
  assert.equal(activity.items.length >= 1, true);
  assert.equal(activity.items[0].referenceCode, pooledBooking.referenceCode);

  // Resumed session parked on a DYNAMIC_FORM screen with required fields still completes /book without 422
  tables.inapp_sessions.push({
    id: 500,
    tenant_id: 1,
    experience_id: 1,
    session_token: "sess_form_parked_500",
    visitor_phone: "919307382030",
    visitor_name: "Form Parked Guest",
    visitor_email: null,
    current_screen_key: "intake_form",
    navigation_stack_json: JSON.stringify(["welcome", "intake_form"]),
    state_data_json: JSON.stringify({}),
    transcript_json: JSON.stringify([]),
    demo_mode: 0,
    channel_owner: "SURVYA",
    goal_status: "PENDING",
    optimistic_lock_version: 1,
    status: "ACTIVE",
    delete_status: 0
  });

  const resumedFormBooking = await inappRuntimeService.completePublicBooking("konkantrip-beach-resort-concierge", {
    sessionToken: "sess_form_parked_500",
    offeringId: "room_103",
    checkIn: todayStr,
    checkOut: tomorrowStr,
    quantity: 1,
    adults: 2,
    guestName: "Form Parked Guest",
    guestPhone: "919307382030",
    isSimulation: true
  });
  assert.equal(resumedFormBooking.success, true);
  assert.equal(resumedFormBooking.reservationDetails.roomTypeId, 103);

  // Missing/unknown room ref throws 404 (not cryptic 422 Resource not found)
  await assert.rejects(
    async () => inappRuntimeService.completePublicBooking("konkantrip-beach-resort-concierge", {
      offeringId: "room_999999",
      checkIn: todayStr,
      checkOut: tomorrowStr,
      quantity: 1,
      guestName: "Missing Room",
      guestPhone: "919307382030",
      isSimulation: true
    }),
    (err) => err.statusCode === 404 && /not found/i.test(err.message)
  );
});

test("Unified Gallery Feed deduplicates photos, tags offeringId/group, and reflects #inventory edits without republishing", () => {
  const { tables } = createMobileShellTestHarness();
  // inappRuntimeService imported at module top

  // 1. Experience payload includes deduplicated galleryPhotos across property + room photos
  const expPayload = inappRuntimeService.getPublicExperience("konkantrip-beach-resort-concierge");
  assert.equal(Array.isArray(expPayload.galleryPhotos), true);

  // Deduplicated: konkan-cover.jpg appears in theme.coverImageUrl AND properties.gallery_json -> count must be 1
  const coverMatches = expPayload.galleryPhotos.filter((p) => p.url === "https://cdn.example.com/konkan-cover.jpg");
  assert.equal(coverMatches.length, 1);
  assert.equal(coverMatches[0].group, "Property & Surroundings");
  assert.equal(coverMatches[0].caption, "Beachfront Lawn & Palms");

  // Couple Room photos deduplicate couple-1.jpg cleanly and attach offeringId=101
  const couplePhotos = expPayload.galleryPhotos.filter((p) => p.group === "Couple Room");
  assert.equal(couplePhotos.length, 2);
  assert.equal(couplePhotos.every((p) => p.offeringId === 101), true);

  // Luxury Rooms + Family Room primary photos present with offeringId
  assert.equal(expPayload.galleryPhotos.some((p) => p.group === "Family Room" && p.offeringId === 102), true);
  assert.equal(expPayload.galleryPhotos.some((p) => p.group === "Luxury Rooms" && p.offeringId === 103), true);

  // 2. Live edits in #inventory (add new property photo + delete room photo) reflect immediately in /gallery
  tables.properties[0].gallery_json = JSON.stringify([
    ...JSON.parse(tables.properties[0].gallery_json),
    {
      id: "prop_live_3",
      image_url: "https://cdn.example.com/live-pool.jpg",
      caption: "Infinity Pool Added Live",
      category: "Resort & Amenities",
      is_primary: false
    }
  ]);
  tables.hospitality_room_images = tables.hospitality_room_images.filter((i) => i.id !== 802);

  const liveFeed = inappRuntimeService.getPublicGallery("konkantrip-beach-resort-concierge");
  assert.equal(liveFeed.galleryPhotos.some((p) => p.url === "https://cdn.example.com/live-pool.jpg"), true);
  assert.equal(liveFeed.galleryPhotos.some((p) => p.url === "https://cdn.example.com/couple-balcony.jpg"), false);
  assert.equal(liveFeed.groups.includes("Property & Surroundings"), true);
  assert.equal(liveFeed.groups.includes("Couple Room"), true);
});

test("QA P1/P2 Regression Guards: Rate Discussion Floor Check, Authorized Owner Phones & Unified Room Descriptions", async () => {
  createMobileShellTestHarness();
  // inappRuntimeService imported at module top
  // inappNegotiationService imported at module top
  // whatsappCommandController imported at module top

  // 1. Every room card includes non-empty shortDescription for UI consistency
  const catalog = inappRuntimeService.getCatalogItems("konkantrip-beach-resort-concierge");
  assert.equal(catalog.items.length, 3);
  for (const item of catalog.items) {
    assert.ok(item.shortDescription && item.shortDescription.length > 0);
  }

  // 2. Rate Discussion: Family Room (allow_rate_discussion=1, min_floor_price=3600) auto-approves >= 3600 & flags < 3600
  const autoRes = inappNegotiationService.submitOffer("konkantrip-beach-resort-concierge", {
    offeringId: 102,
    quantity: 1,
    customerOfferPrice: 3700,
    contactName: "Shivam",
    contactPhone: "919307382030"
  });
  assert.equal(autoRes.success, true);
  assert.equal(autoRes.status, "AUTO_APPROVED");

  const pendingRes = inappNegotiationService.submitOffer("konkantrip-beach-resort-concierge", {
    offeringId: 102,
    sessionToken: autoRes.sessionToken,
    quantity: 1,
    customerOfferPrice: 3100
  });
  assert.equal(pendingRes.success, true);
  assert.equal(pendingRes.status, "PENDING_HOST_REVIEW");

  // 3. Authorized Team Phone Numbers returns workspace OWNER phone from users.phone (users.status ACTIVE)
  let capturedJson = null;
  const mockRes = {
    status() { return this; },
    json(payload) { capturedJson = payload; return payload; }
  };
  await whatsappCommandController.listCommands({ tenantId: 1, query: { includeInactive: "1" } }, mockRes);
  assert.equal(capturedJson.success, true);
  assert.equal(capturedJson.authorizedStaff.length, 1);
  assert.equal(capturedJson.authorizedStaff[0].phone, "9307382030");
  assert.equal(capturedJson.authorizedStaff[0].role, "OWNER");
});

test("DEF-002 Property Location Priority: Active Dapoli property with rooms overrides stale Alibaug entity reference", () => {
  const { tables } = createMobileShellTestHarness();
  // inappRuntimeService imported at module top

  // Simulate stale Property #1 (Alibaug, 0 rooms) referenced by entity, while Property #2 (Dapoli) owns all active room_types
  tables.properties = [
    {
      ...tables.properties[0],
      id: 1,
      city: "Alibaug",
      state: "Maharashtra",
      publication_status: "PUBLISHED"
    },
    {
      ...tables.properties[0],
      id: 2,
      name: "KonkanTrip Beach Resort Dapoli",
      city: "Palande Beach, Dapoli",
      state: "Maharashtra",
      publication_status: "PUBLISHED"
    }
  ];
  tables.room_types = tables.room_types.map((r) => ({ ...r, property_id: 2 }));

  const expPayload = inappRuntimeService.getPublicExperience("konkantrip-beach-resort-concierge");
  assert.equal(expPayload.linkedProperty.id, 2);
  assert.equal(expPayload.linkedProperty.locationLabel, "Palande Beach, Dapoli, Maharashtra");
});
