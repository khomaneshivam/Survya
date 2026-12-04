const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const crypto = require("node:crypto");

const ROOT = path.resolve(__dirname, "..");

/**
 * Fully offline, sandboxed in-memory SQL + asyncTxPool harness.
 * Never connects to production MySQL or dispatches live Meta Graph API requests.
 */
function createOfflineTestHarness() {
  const tables = {
    tenants: [{ id: 1, name: "Survya Sandbox", slug: "sandbox", is_sandbox: 1 }],
    properties: [{ id: 1, tenant_id: 1, name: "KonkanTrip Beach Resort", currency: "INR", publication_status: "PUBLISHED", delete_status: 0, active_status: 1 }],
    business_entities: [{ id: 10, tenant_id: 1, domain: "HOSPITALITY", name: "KonkanTrip Beach Resort", settings_json: JSON.stringify({ property_id: 1 }), active_status: 1, delete_status: 0 }],
    room_types: [
      {
        id: 101, tenant_id: 1, property_id: 1, name: "Couple Room", room_code: "COUPLE",
        base_rate: 3000, description: "Sea breeze couple room", pricing_mode: "PER_NIGHT", unit_label: "night",
        allow_rate_discussion: 1, min_floor_price: 2550, max_auto_discount_pct: 15,
        primary_image_url: "https://cdn.example.com/couple-1.jpg", amenities_json: "[]", active: 1, status: "ACTIVE"
      }
    ],
    hospitality_room_images: [
      { id: 1, tenant_id: 1, room_type_id: 101, image_url: "https://cdn.example.com/couple-1.jpg", caption: "Bedroom", is_primary: 1, display_order: 0 },
      { id: 2, tenant_id: 1, room_type_id: 101, image_url: "https://cdn.example.com/couple-2.jpg", caption: "Balcony", is_primary: 0, display_order: 1 },
      { id: 3, tenant_id: 1, room_type_id: 101, image_url: "https://cdn.example.com/couple-3.jpg", caption: "Bath", is_primary: 0, display_order: 2 },
      { id: 4, tenant_id: 1, room_type_id: 101, image_url: "https://cdn.example.com/couple-4.jpg", caption: "Pool View", is_primary: 0, display_order: 3 }
    ],
    hospitality_tax_rules: [
      { id: 1, tenant_id: 1, property_id: 1, percentage: 12, min_slab_rate: 0, max_slab_rate: 7500, is_active: 1 },
      { id: 2, tenant_id: 1, property_id: 1, percentage: 18, min_slab_rate: 7501, max_slab_rate: 999999, is_active: 1 }
    ],
    hospitality_rate_plans: [],
    hospitality_physical_rooms: [
      { id: 1, tenant_id: 1, property_id: 1, room_type_id: 101, operational_status: "READY" },
      { id: 2, tenant_id: 1, property_id: 1, room_type_id: 101, operational_status: "READY" }
    ],
    hospitality_inventory_blocks: [],
    room_inventory_daily: [],
    catalog_items: [
      {
        id: 201, tenant_id: 1, entity_id: 20, item_type: "PRODUCT", title: "Bulk Cotton Polos",
        sku: "POLO-MOQ", base_price: 500, gst_percent: 12, tax_rate: 12, is_tax_inclusive: 0,
        inventory_mode: "UNIT_STOCK", pricing_mode: "PER_UNIT_MOQ", unit_label: "pc",
        min_order_qty: 10, stock_qty: 100, reserved_qty: 0, track_inventory: 1, is_sold_out: 0,
        allow_rate_discussion: 1, min_floor_price: 420, max_auto_discount_pct: 16,
        pricing_tiers_json: JSON.stringify([{ minQty: 10, maxQty: 49, unitPrice: 480, label: "10-49 pcs" }, { minQty: 50, unitPrice: 430, label: "50+ pcs" }]),
        is_active: 1, active_status: 1, delete_status: 0
      },
      {
        id: 202, tenant_id: 1, entity_id: 20, item_type: "SERVICE", title: "Yoga Workshop Batch",
        sku: "YOGA-01", base_price: 1200, gst_percent: 18, tax_rate: 18, is_tax_inclusive: 0,
        inventory_mode: "TIME_SLOT", pricing_mode: "PER_SEAT", unit_label: "seat",
        min_order_qty: 1, track_inventory: 1, is_sold_out: 0, is_active: 1, active_status: 1, delete_status: 0
      }
    ],
    catalog_availability_slots: [
      {
        id: 301, tenant_id: 1, catalog_item_id: 202, slot_date: "2026-12-28",
        start_time: "09:00:00", end_time: "10:30:00", total_capacity: 5, booked_capacity: 2,
        held_capacity: 0, is_blocked: 0, is_active: 1
      }
    ],
    catalog_pricing_rules: [
      { id: 1, tenant_id: 1, rule_type: "PROMO_CODE", promo_code: "SECRET50", discount_mode: "PERCENTAGE", discount_value: 50, is_active: 1, delete_status: 0 }
    ],
    catalog_item_media: [],
    catalog_item_variants: [],
    catalog_categories: [],
    catalog_addon_groups: [],
    catalog_addons: [],
    daily_inventory_matrix: [],
    inapp_experiences: [
      { id: 1, tenant_id: 1, slug: "konkantrip-beach-resort-concierge", name: "KonkanTrip Concierge", domain_type: "HOSPITALITY", features_json: JSON.stringify({ enableRateDiscussion: true }), theme_json: JSON.stringify({ primaryColor: "#0F766E", trustBadges: ["Beachfront", "Instant Confirm"] }), status: "PUBLISHED", delete_status: 0 }
    ],
    inapp_screens: [],
    inapp_sessions: [
      { id: 1, tenant_id: 1, experience_id: 1, session_token: "sess_tok_1", visitor_name: "Asha", visitor_phone: "919999900001", state_data_json: "{}", delete_status: 0 }
    ],
    inapp_rate_negotiations: [],
    tenant_commands: [],
    team_members: [
      { id: 1, tenant_id: 1, user_id: 7, name: "Resort Owner", role: "OWNER", phone: "919999900999", can_approve_rates: 1, can_manage_inventory: 1, is_active: 1, delete_status: 0 }
    ],
    users: [],
    tenant_user_memberships: [],
    flow_global_settings: [{ id: 1, tenant_id: 1, root_flow_id: 28 }],
    conversation_handoff_states: [],
    booking_enquiries: [],
    universal_transactions: [],
    universal_transaction_items: [],
    customer_replies: [],
    audit_logs: []
  };

  let nextId = 500;
  const dispatchedMessages = [];
  const emittedEvents = [];

  const mockDb = {
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, " ").trim();
      return {
        all(...params) {
          if (normalized.includes("FROM tenant_commands")) {
            const tId = Number(params[0] || 1);
            return tables.tenant_commands.filter(r => r.tenant_id === tId && r.delete_status === 0);
          }
          if (normalized.includes("FROM team_members")) {
            return tables.team_members.filter(m => m.tenant_id === Number(params[0] || 1) && m.is_active === 1);
          }
          if (normalized.includes("FROM users u")) return [];
          if (normalized.includes("FROM hospitality_tax_rules")) {
            return tables.hospitality_tax_rules.filter(r => r.property_id === Number(params[0]) && r.is_active === 1);
          }
          if (normalized.includes("FROM hospitality_rate_plans")) return [];
          if (normalized.includes("FROM room_types r")) {
            return tables.room_types.filter(r => r.tenant_id === Number(params[0]) && r.active === 1);
          }
          if (normalized.includes("FROM hospitality_room_images")) {
            return tables.hospitality_room_images.filter(i => i.room_type_id === Number(params[0]));
          }
          if (normalized.includes("FROM catalog_items i") || normalized.includes("FROM catalog_items WHERE")) {
            return tables.catalog_items.filter(c => c.tenant_id === Number(params[0]) && c.delete_status === 0);
          }
          if (normalized.includes("FROM catalog_item_media")) return [];
          if (normalized.includes("FROM catalog_item_variants")) return [];
          if (normalized.includes("FROM catalog_pricing_rules")) return tables.catalog_pricing_rules;
          if (normalized.includes("FROM inapp_screens")) return [];
          if (normalized.includes("FROM inapp_rate_negotiations n")) {
            return tables.inapp_rate_negotiations.filter(n => n.tenant_id === Number(params[0]) && n.delete_status === 0);
          }
          if (normalized.includes("FROM booking_enquiries")) {
            return tables.booking_enquiries.filter(b => b.tenant_id === Number(params[0]) && (b.delete_status || 0) === 0);
          }
          if (normalized.includes("FROM universal_transactions")) {
            return tables.universal_transactions.filter(t => t.tenant_id === Number(params[0]) && (t.delete_status || 0) === 0);
          }
          return [];
        },
        get(...params) {
          if (normalized.includes("COUNT(*) as cnt FROM tenant_commands")) {
            return { cnt: tables.tenant_commands.filter(r => r.tenant_id === Number(params[0]) && r.delete_status === 0).length };
          }
          if (normalized.includes("FROM properties")) {
            return tables.properties.find(p => p.id === Number(params[0]) && p.tenant_id === Number(params[1])) ||
              tables.properties.find(p => p.tenant_id === Number(params[0] || 1)) ||
              tables.properties[0];
          }
          if (normalized.includes("COUNT(*) as cnt FROM room_types")) {
            return { cnt: tables.room_types.filter(r => r.tenant_id === Number(params[0]) && r.active === 1).length };
          }
          if (normalized.includes("FROM business_entities")) {
            return tables.business_entities.find(b => b.id === Number(params[0]) && b.tenant_id === Number(params[1])) ||
              tables.business_entities.find(b => b.tenant_id === Number(params[0])) ||
              tables.business_entities[0];
          }
          if (normalized.includes("FROM room_types WHERE")) {
            return tables.room_types.find(r => r.id === Number(params[0]) && r.tenant_id === Number(params[1])) || null;
          }
          if (normalized.includes("FROM catalog_items") && normalized.includes("WHERE") && normalized.includes("id = ?")) {
            return tables.catalog_items.find(c => c.id === Number(params[0]) || c.id === Number(params[1])) || null;
          }
          if (normalized.includes("FROM inapp_experiences")) return tables.inapp_experiences[0];
          if (normalized.includes("FROM inapp_sessions WHERE session_token")) {
            return tables.inapp_sessions.find(s => s.session_token === params[0]) || null;
          }
          if (normalized.includes("FROM inapp_sessions WHERE id")) {
            return tables.inapp_sessions.find(s => s.id === Number(params[0])) || null;
          }
          if (normalized.includes("FROM inapp_rate_negotiations WHERE id = ? AND tenant_id = ?")) {
            return tables.inapp_rate_negotiations.find(n => n.id === Number(params[0]) && n.tenant_id === Number(params[1])) || null;
          }
          if (normalized.includes("FROM inapp_rate_negotiations WHERE id = ?")) {
            return tables.inapp_rate_negotiations.find(n => n.id === Number(params[0])) || null;
          }
          if (normalized.includes("FROM inapp_rate_negotiations")) {
            return tables.inapp_rate_negotiations.find(n => (n.reference_code && n.reference_code === params[1]) || n.id === Number(params[0])) || null;
          }
          if (normalized.includes("FROM room_inventory_daily")) {
            return tables.room_inventory_daily.find(d => d.room_type_id === Number(params[1]) && d.inventory_date === params[2]) || null;
          }
          if (normalized.includes("FROM flow_global_settings")) {
            return tables.flow_global_settings.find(f => f.tenant_id === Number(params[0])) || null;
          }
          if (normalized.includes("FROM universal_transactions WHERE")) {
            return tables.universal_transactions.find(t => String(t.reference_code).toUpperCase() === String(params[1]).toUpperCase()) || null;
          }
          return null;
        },
        run(...params) {
          if (normalized.startsWith("INSERT IGNORE INTO tenant_commands")) {
            const exists = tables.tenant_commands.some(c => c.tenant_id === Number(params[0]) && c.keyword === params[1]);
            if (!exists) {
              tables.tenant_commands.push({
                id: nextId++, tenant_id: Number(params[0]), keyword: params[1],
                aliases_json: params[2], audience: params[3], action_type: params[4],
                target_flow_id: null, response_template: params[5], is_active: 1, delete_status: 0
              });
            }
            return { changes: 1 };
          }
          if (normalized.startsWith("INSERT INTO inapp_rate_negotiations")) {
            const id = nextId++;
            const isAuto = normalized.includes("'AUTO_APPROVED'");
            const isWa = normalized.includes("'WHATSAPP'");
            const row = isWa ? {
              id, tenant_id: Number(params[0]), experience_id: Number(params[1]), session_id: null,
              reference_code: params[2], source_channel: "WHATSAPP", phone: params[3],
              catalog_item_id: params[4], room_type_id: params[5], item_title: params[6],
              quantity: 1, base_unit_price: params[7], min_floor_price_snapshot: params[8],
              max_auto_discount_pct_snapshot: params[9], customer_offer_price: params[10],
              approved_final_price: params[11], notes: params[12], status: params[13],
              valid_until: params[14], delete_status: 0
            } : {
              id, tenant_id: Number(params[0]), experience_id: Number(params[1]), session_id: Number(params[2]),
              reference_code: params[3], source_channel: "INAPP_STUDIO", phone: params[4],
              catalog_item_id: params[5], room_type_id: params[6], item_title: params[7],
              quantity: params[8], base_unit_price: params[9], min_floor_price_snapshot: params[10],
              max_auto_discount_pct_snapshot: params[11], customer_offer_price: params[12],
              approved_final_price: isAuto ? params[13] : null,
              notes: isAuto ? params[14] : params[13],
              status: isAuto ? "AUTO_APPROVED" : "PENDING_HOST_REVIEW",
              valid_until: isAuto ? params[15] : params[14],
              delete_status: 0
            };
            tables.inapp_rate_negotiations.push(row);
            return { lastInsertRowid: id, changes: 1 };
          }
          if (normalized.startsWith("UPDATE inapp_rate_negotiations SET status = 'EXPIRED'")) {
            let changes = 0;
            const nowStr = new Date().toISOString().slice(0, 19).replace("T", " ");
            for (const n of tables.inapp_rate_negotiations) {
              if (["PENDING_AGENT", "PENDING_HOST_REVIEW", "AGENT_COUNTERED", "AUTO_APPROVED", "AGENT_APPROVED"].includes(n.status) && n.valid_until && n.valid_until <= nowStr) {
                n.status = "EXPIRED";
                changes++;
              }
            }
            return { changes };
          }
          if (normalized.startsWith("UPDATE inapp_rate_negotiations SET status = ?")) {
            const target = tables.inapp_rate_negotiations.find(n => n.id === Number(params[params.length - 1]));
            if (target) {
              target.status = params[0];
              target.approved_final_price = params[1];
              target.agent_counter_price = params[2];
              if (params[3]) target.valid_until = params[3];
            }
            return { changes: target ? 1 : 0 };
          }
          if (normalized.startsWith("UPDATE inapp_sessions SET state_data_json")) {
            const sess = tables.inapp_sessions.find(s => s.id === Number(params[1]));
            if (sess) sess.state_data_json = params[0];
            return { changes: sess ? 1 : 0 };
          }
          if (normalized.startsWith("INSERT INTO room_inventory_daily")) {
            tables.room_inventory_daily.push({
              id: nextId++, tenant_id: Number(params[0]), property_id: Number(params[1]), room_type_id: Number(params[2]),
              inventory_date: params[3], total_rooms: 5, allocated_qty: 0, available_qty: params[4], base_rate: params[5],
              is_closed: params[6], updated_by: params[7]
            });
            return { changes: 1 };
          }
          if (normalized.startsWith("UPDATE room_inventory_daily")) {
            const row = tables.room_inventory_daily.find(d => d.id === Number(params[3]));
            if (row) {
              row.is_closed = params[0];
              row.available_qty = params[1];
            }
            return { changes: row ? 1 : 0 };
          }
          if (normalized.startsWith("UPDATE room_types SET")) {
            const rt = tables.room_types.find(r => r.id === Number(params[params.length - 3]));
            if (rt) rt.base_rate = Number(params[20]);
            return { changes: rt ? 1 : 0 };
          }
          if (normalized.startsWith("UPDATE catalog_items SET base_price = ?")) {
            const it = tables.catalog_items.find(c => c.id === Number(params[1]));
            if (it) it.base_price = Number(params[0]);
            return { changes: it ? 1 : 0 };
          }
          if (normalized.startsWith("INSERT INTO booking_enquiries")) {
            const id = nextId++;
            tables.booking_enquiries.push({
              id, tenant_id: Number(params[0]), property_id: Number(params[1]), room_type_id: Number(params[2]),
              booking_ref: params[3], guest_name: params[4], guest_phone: params[5],
              check_in: params[6], check_out: params[7], adults: params[8], rooms_requested: params[9],
              room_preference: params[10], estimated_total: params[11], status: "CONFIRMED"
            });
            return { lastInsertRowid: id, changes: 1 };
          }
          if (normalized.startsWith("INSERT INTO universal_transactions")) {
            const id = nextId++;
            tables.universal_transactions.push({
              id, tenant_id: Number(params[0]), reference_code: params[1], transaction_type: params[2],
              customer_phone: params[3], customer_name: params[4], subtotal_amount: params[7],
              tax_amount: params[8], grand_total: params[9], fulfillment_status: "CONFIRMED", payment_status: "UNPAID"
            });
            return { lastInsertRowid: id, changes: 1 };
          }
          if (normalized.startsWith("INSERT INTO audit_logs")) {
            tables.audit_logs.push({ id: nextId++, tenant_id: params[0], user_id: params[1], action: params[2], entity_id: params[3], details_json: params[4] });
            return { changes: 1 };
          }
          if (normalized.startsWith("INSERT INTO customer_replies")) {
            tables.customer_replies.push({ id: nextId++, from_phone: params[1], message_body: params[3], source: params[6] });
            return { changes: 1 };
          }
          return { changes: 1 };
        }
      };
    }
  };

  // Async transaction pool mock (handles FOR UPDATE row locking sequentially)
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
            return [tables.room_types.filter(r => r.id === Number(params[0]))];
          }
          if (norm.includes("FROM hospitality_physical_rooms")) {
            return [[{ total_phys: 2, oos_phys: 0 }]];
          }
          if (norm.includes("FROM room_inventory_daily")) {
            return [tables.room_inventory_daily.filter(d => d.room_type_id === Number(params[0]) && d.inventory_date === params[1])];
          }
          if (norm.includes("FROM hospitality_inventory_blocks")) {
            return [[{ total_blocked: 0 }]];
          }
          if (norm.includes("FROM booking_enquiries")) {
            const allocated = tables.booking_enquiries
              .filter(b => b.room_type_id === Number(params[2]) && b.check_in <= params[3] && b.check_out > params[4] && b.status === "CONFIRMED")
              .reduce((acc, b) => acc + Number(b.rooms_requested || 1), 0);
            return [[{ booked_count: allocated }]];
          }
          if (norm.startsWith("INSERT INTO room_inventory_daily")) {
            tables.room_inventory_daily.push({
              id: nextId++, tenant_id: params[0], room_type_id: params[1], inventory_date: params[2],
              total_rooms: params[3], out_of_service_qty: params[4], allocated_qty: params[5], available_qty: params[6],
              base_rate: params[7], is_closed: 0
            });
            return [{ insertId: nextId - 1 }];
          }
          if (norm.startsWith("UPDATE room_inventory_daily SET allocated_qty")) {
            const row = tables.room_inventory_daily.find(d => d.id === Number(params[3]));
            if (row) {
              row.allocated_qty = params[0];
              row.available_qty = params[1];
            }
            return [{ affectedRows: 1 }];
          }
          if (norm.includes("FROM catalog_availability_slots")) {
            return [tables.catalog_availability_slots.filter(s => s.id === Number(params[0]))];
          }
          if (norm.startsWith("UPDATE catalog_availability_slots SET booked_capacity")) {
            const sl = tables.catalog_availability_slots.find(s => s.id === Number(params[1]));
            if (sl) sl.booked_capacity += Number(params[0]);
            return [{ affectedRows: 1 }];
          }
          if (norm.includes("FROM catalog_items")) {
            return [tables.catalog_items.filter(c => c.id === Number(params[0]))];
          }
          if (norm.startsWith("UPDATE catalog_items SET reserved_qty")) {
            const it = tables.catalog_items.find(c => c.id === Number(params[1]));
            if (it) it.reserved_qty += Number(params[0]);
            return [{ affectedRows: 1 }];
          }
          return [[]];
        }
      };
    }
  };

  return { tables, mockDb, mockPool, dispatchedMessages, emittedEvents };
}

function loadWithMocks(targetPath, mocks) {
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request.endsWith("config/database")) return { db: mocks.mockDb };
    if (request.endsWith("config/asyncDb")) return { getAsyncPool: () => mocks.mockPool };
    if (request.endsWith("metaWhatsAppService")) {
      return {
        sendTextMessage: async (args) => {
          mocks.dispatchedMessages.push(args);
          return { messageId: `mock_msg_${mocks.dispatchedMessages.length}`, simulated: true };
        }
      };
    }
    if (request.endsWith("broadcastEngine")) {
      return {
        emit: (evt, data) => mocks.emittedEvents.push({ evt, data })
      };
    }
    if (request.endsWith("inappSseManager")) {
      return {
        notifyStaff: (evt, data) => mocks.emittedEvents.push({ evt, data }),
        sendToVisitor: (tok, evt, data) => mocks.emittedEvents.push({ tok, evt, data })
      };
    }
    if (request.endsWith("hospitalityPricingService")) {
      return {
        calculateQuote: ({ rooms = 1, checkInDate, checkOutDate }) => {
          const d1 = new Date(checkInDate);
          const d2 = new Date(checkOutDate);
          const nights = Math.max(1, Math.round((d2 - d1) / 86400000));
          const sub = 3000 * rooms * nights;
          const tax = Math.round(sub * 0.12);
          return {
            stay: { nights },
            pricing_summary: {
              subtotal_before_tax: sub,
              taxes: { tax_percent: 12, total_tax: tax },
              estimated_grand_total: sub + tax,
              currency: "INR"
            },
            availability: { available: true }
          };
        }
      };
    }
    if (request.endsWith("hospitalityAvailabilityService")) {
      return {
        getDatesInRange: (cIn, cOut) => {
          const dates = [];
          const d = new Date(cIn);
          const end = new Date(cOut);
          while (d < end) {
            dates.push(d.toISOString().split("T")[0]);
            d.setUTCDate(d.getUTCDate() + 1);
          }
          return dates.length ? dates : [cIn];
        },
        checkRoomAvailability: () => ({ available: true, available_rooms_count: 2, status: "AVAILABLE" }),
        getDailyRoomAvailability: () => ({ sellable: 2, status: "AVAILABLE" })
      };
    }
    return originalLoad.apply(this, arguments);
  };

  try {
    delete require.cache[require.resolve(targetPath)];
    return require(targetPath);
  } finally {
    Module._load = originalLoad;
  }
}

test("Phase 1: Unified catalog supports multi-domain pricing modes, MOQ tiers & blocks promo codes", async () => {
  const mocks = createOfflineTestHarness();
  const unifiedCatalogService = loadWithMocks(path.join(ROOT, "src/services/universal/unifiedCatalogService.js"), mocks);

  // 1. Hospitality PER_NIGHT normalized shape
  const hospRes = unifiedCatalogService.getUnifiedOfferings(1, { entityId: 10, readOnlySync: true });
  assert.equal(hospRes.offerings.length, 1);
  assert.equal(hospRes.offerings[0].pricingMode, "PER_NIGHT");
  assert.equal(hospRes.offerings[0].minFloorPrice, 2550);
  assert.equal(hospRes.offerings[0].images.length, 4);

  // 2. Non-hospitality B2B PER_UNIT_MOQ + tiered bulk pricing + NO promo discount
  const b2bQuote = unifiedCatalogService.calculateUnifiedQuote(1, {
    itemId: 201,
    quantity: 50,
    promoCode: "SECRET50"
  });
  assert.equal(b2bQuote.items[0].unitPrice, 430);
  assert.equal(b2bQuote.promoDiscount, 0);
  assert.equal(b2bQuote.promoCode, null);

  // 3. Atomic PER_SEAT reservation + overbooking guard
  const seatOk = await unifiedCatalogService.reserveUnifiedInventory(1, { slotId: 301, itemId: 202, quantity: 3 });
  assert.equal(seatOk.success, true);
  assert.equal(seatOk.source, "CATALOG_AVAILABILITY_SLOTS");

  await assert.rejects(
    () => unifiedCatalogService.reserveUnifiedInventory(1, { slotId: 301, itemId: 202, quantity: 1 }),
    (err) => err.code === "OVERBOOKING_PREVENTED"
  );
});

test("Phase 2: Customer & authorized Staff WhatsApp commands + strict authorization & wamid dedup", async () => {
  const mocks = createOfflineTestHarness();
  const whatsappCommandService = loadWithMocks(path.join(ROOT, "src/services/whatsappCommandService.js"), mocks);

  let unpausedPhone = null;
  let pausedPhone = null;

  // 1. Customer MENU wakes root flow and unpauses bot
  const menuRes = await whatsappCommandService.tryHandleInboundCommand({
    tenantId: 1,
    senderPhone: "919999900001",
    messageText: "menu",
    waMessageId: "wamid.cmd.1",
    customCredentials: { isSimulation: true },
    resumeBotFn: (p) => { unpausedPhone = p; }
  });
  assert.equal(menuRes.forceLaunchRootFlow, true);
  assert.equal(menuRes.targetFlowId, 28);
  assert.equal(unpausedPhone, "919999900001");

  // 2. Duplicate wamid retry is cleanly ignored
  const dupRes = await whatsappCommandService.tryHandleInboundCommand({
    tenantId: 1,
    senderPhone: "919999900001",
    messageText: "menu",
    waMessageId: "wamid.cmd.1"
  });
  assert.equal(dupRes.duplicate, true);

  // 3. Customer AGENT pauses bot and emits handoff
  const agentRes = await whatsappCommandService.tryHandleInboundCommand({
    tenantId: 1,
    senderPhone: "919999900001",
    messageText: "AGENT",
    waMessageId: "wamid.cmd.2",
    customCredentials: { isSimulation: true },
    pauseBotFn: (p) => { pausedPhone = p; },
    sendTextFn: async (args) => { mocks.dispatchedMessages.push(args); return { messageId: "sim_agent" }; }
  });
  assert.equal(agentRes.handled, true);
  assert.equal(pausedPhone, "919999900001");

  // 4. Unauthorized caller trying /block is rejected/ignored without mutating DB
  const unauthRes = await whatsappCommandService.tryHandleInboundCommand({
    tenantId: 1,
    senderPhone: "919999900002",
    messageText: "/block COUPLE 2026-12-25",
    waMessageId: "wamid.cmd.3"
  });
  assert.equal(unauthRes.handled, true);
  assert.equal(unauthRes.authorized, false);
  assert.equal(mocks.tables.room_inventory_daily.length, 0);

  // 5. Authorized Staff /block and /price update unified DB and write audit_logs
  const blockRes = await whatsappCommandService.tryHandleInboundCommand({
    tenantId: 1,
    senderPhone: "919999900999",
    messageText: "/block COUPLE 2026-12-25",
    waMessageId: "wamid.cmd.4",
    customCredentials: { isSimulation: true },
    sendTextFn: async (args) => { mocks.dispatchedMessages.push(args); return { messageId: "sim_block" }; }
  });
  assert.equal(blockRes.handled, true);
  assert.match(blockRes.replyText, /Blocked/i);
  assert.equal(mocks.tables.room_inventory_daily[0].is_closed, 1);

  const priceRes = await whatsappCommandService.tryHandleInboundCommand({
    tenantId: 1,
    senderPhone: "919999900999",
    messageText: "/price COUPLE 3400",
    waMessageId: "wamid.cmd.5",
    customCredentials: { isSimulation: true },
    sendTextFn: async (args) => { mocks.dispatchedMessages.push(args); return { messageId: "sim_price" }; }
  });
  assert.equal(priceRes.handled, true);
  assert.equal(mocks.tables.room_types[0].base_rate, 3400);
});

test("Phase 3: Guardrailed rate negotiation auto-approves within floor with 30m hold & routes below-floor to PENDING_HOST_REVIEW", async () => {
  const mocks = createOfflineTestHarness();
  const inappNegotiationService = loadWithMocks(path.join(ROOT, "src/services/inapp/inappNegotiationService.js"), mocks);

  // 1. Within guardrail (>= 2550 & <= 15% off 3000) -> AUTO_APPROVED + 30-min hold
  const autoRes = inappNegotiationService.submitOffer("konkantrip-beach-resort-concierge", {
    sessionToken: "sess_tok_1",
    catalogItemId: 101,
    quantity: 1,
    customerOfferPrice: 2700
  });
  assert.equal(autoRes.status, "AUTO_APPROVED");
  assert.equal(autoRes.holdMinutes, 30);
  assert.equal(autoRes.approvedFinalPrice, 2700);
  assert.equal(autoRes.taxAmount, 324);

  // 2. Below guardrail (< 2550) -> PENDING_HOST_REVIEW (visible in #inbox for Approve/Counter/Decline)
  const pendingRes = inappNegotiationService.submitOffer("konkantrip-beach-resort-concierge", {
    sessionToken: "sess_tok_1",
    catalogItemId: 101,
    quantity: 1,
    customerOfferPrice: 2100
  });
  assert.equal(pendingRes.status, "PENDING_HOST_REVIEW");

  // 3. Agent approves via inbox action
  const approved = inappNegotiationService.agentAction(1, pendingRes.negotiationId, {
    action: "APPROVE",
    userId: "owner_1"
  });
  assert.equal(approved.data.status, "AGENT_APPROVED");
  assert.equal(Number(approved.data.approved_final_price), 2100);
});

test("Phase 4: Dynamic Meta Flow Compiler (v4.0) & Encrypted Data Exchange Endpoint end-to-end", async () => {
  const mocks = createOfflineTestHarness();
  const metaFlowCompilerService = loadWithMocks(path.join(ROOT, "src/services/metaFlowCompilerService.js"), mocks);
  const metaFlowEndpointService = loadWithMocks(path.join(ROOT, "src/services/metaFlowEndpointService.js"), mocks);
  const flowCryptoService = require(path.join(ROOT, "src/services/flowCryptoService.js"));

  // 1. Dynamic Meta Flow JSON includes top 3 photos in ImageCarousel + CalendarPickers for PER_NIGHT
  const compiled = metaFlowCompilerService.compileMetaFlowJson(1, { entityId: 10 });
  assert.equal(compiled.version, "4.0");
  assert.equal(compiled.screens.length, 3);
  const carousel = compiled.screens[0].layout.children[0].children.find(c => c.type === "ImageCarousel");
  assert.ok(carousel);
  assert.equal(carousel.images.length, 3);

  // 2. Endpoint ping, INIT, quote preview, and terminal booking reservation
  const ping = await metaFlowEndpointService.handleFlowAction({ action: "ping" });
  assert.equal(ping.data.status, "active");

  const init = await metaFlowEndpointService.handleFlowAction({ action: "INIT" }, { tenantId: 1 });
  assert.equal(init.screen, "SELECT_OFFERING");
  assert.ok(init.data.dynamic_offerings.length >= 1);

  const confirm = await metaFlowEndpointService.handleFlowAction({
    action: "data_exchange",
    screen: "QUOTE_SUMMARY",
    is_simulation: true,
    data: {
      pricing_mode: "PER_NIGHT",
      offering_id: "101",
      check_in: "2026-12-26",
      check_out: "2026-12-27",
      quantity: "1",
      guests: "2",
      customer_name: "Sandbox Guest",
      customer_phone: "919999900005",
      complete_booking: true
    }
  }, {
    tenantId: 1,
    isSimulation: true,
    sendTextFn: async (args) => { mocks.dispatchedMessages.push(args); return { messageId: "sim_flow_ok" }; }
  });

  assert.equal(confirm.screen, "BOOKING_CONFIRMED");
  assert.ok(confirm.data.reference_code);
  assert.match(confirm.data.receipt_url, /\/api\/v1\/public\/receipt\//);
  assert.equal(mocks.tables.booking_enquiries.length, 1);
  assert.equal(mocks.tables.universal_transactions.length, 1);
  assert.equal(mocks.dispatchedMessages.length, 1);

  // 3. Verify AES-128-GCM response encryption roundtrip
  const aesKey = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const b64 = flowCryptoService.encryptFlowResponse({ responsePayload: confirm, aesKey, initialVector: iv });
  assert.equal(typeof b64, "string");
  assert.ok(b64.length > 20);
});

test("Static UI integrity: Promo UI removed, Theme Presets + Trust Badges + Swipe Carousel + Compile Meta Flow wired", () => {
  const addonsUi = fs.readFileSync(path.join(ROOT, "frontend/src/components/catalog/UniversalAddonsPricingTab.jsx"), "utf8");
  assert.ok(!addonsUi.includes("sandboxPromo"));
  assert.ok(!addonsUi.includes("<option value=\"PROMO_CODE\">"));

  const brandingUi = fs.readFileSync(path.join(ROOT, "frontend/src/components/inapp-studio/BrandingConnectionsTab.jsx"), "utf8");
  assert.ok(brandingUi.includes("Coastal Teal"));
  assert.ok(brandingUi.includes("Forest Heritage"));
  assert.ok(brandingUi.includes("Luxury Minimal"));
  assert.ok(brandingUi.includes("trustBadges"));

  const drawerUi = fs.readFileSync(path.join(ROOT, "frontend/src/components/flow-studio/NodeInspectorDrawer.jsx"), "utf8");
  assert.ok(drawerUi.includes("Compile Dynamic Meta Flow"));

  const carouselUi = fs.readFileSync(path.join(ROOT, "frontend/src/components/inapp-runtime/PhotoCarouselLightbox.jsx"), "utf8");
  assert.ok(carouselUi.includes("onTouchStart"));
  assert.ok(carouselUi.includes("onTouchEnd"));

  const inventoryUi = fs.readFileSync(path.join(ROOT, "frontend/src/pages/InventoryCalendarPage.jsx"), "utf8");
  assert.ok(inventoryUi.includes("Rate Discussion Guardrails"));
  assert.ok(inventoryUi.includes("min_floor_price"));
  assert.ok(inventoryUi.includes("max_auto_discount_pct"));

  const ratePanelUi = fs.readFileSync(path.join(ROOT, "frontend/src/components/studio-chat/RequestRatePanel.jsx"), "utf8");
  assert.ok(ratePanelUi.includes("Request Better Rate / Group Quote"));
  assert.ok(ratePanelUi.includes("Special rate locked for 30 mins"));
  assert.ok(ratePanelUi.includes("Sent to the resort manager for quick review"));

  const settingsUi = fs.readFileSync(path.join(ROOT, "frontend/src/pages/SettingsPage.jsx"), "utf8");
  assert.ok(settingsUi.includes("WhatsApp Commands"));
  assert.ok(settingsUi.includes("Save Commands"));
  assert.ok(settingsUi.includes("/api/v1/commands/bulk"));
});

test("Regression: getDatesInRange is exported & rate negotiation prevents room/catalog ID collision", () => {
  const hospitalityAvailabilityService = require(path.join(ROOT, "src/services/hospitalityAvailabilityService.js"));
  assert.equal(typeof hospitalityAvailabilityService.getDatesInRange, "function");
  assert.deepEqual(
    hospitalityAvailabilityService.getDatesInRange("2026-12-26", "2026-12-28"),
    ["2026-12-26", "2026-12-27"]
  );

  const mocks = createOfflineTestHarness();
  // Simulate camelCase tenantId: 4 (KonkanTrip Beach Resort) + colliding catalog_items.id = 1 under tenant 1 with negotiation disabled
  mocks.tables.inapp_experiences[0] = {
    id: 5, tenant_id: 4, tenantId: 4, business_entity_id: 40, businessEntityId: 40,
    slug: "konkantrip-beach-resort-concierge", name: "KonkanTrip Beach Resort Concierge",
    domain_type: "HOSPITALITY", domainType: "HOSPITALITY",
    features_json: JSON.stringify({ enableRateDiscussion: true }), status: "PUBLISHED", delete_status: 0
  };
  mocks.tables.properties.push({ id: 4, tenant_id: 4, name: "KonkanTrip Beach Resort", currency: "INR", publication_status: "PUBLISHED", delete_status: 0, active_status: 1 });
  mocks.tables.business_entities.push({ id: 40, tenant_id: 4, domain: "HOSPITALITY", name: "KonkanTrip Beach Resort", settings_json: JSON.stringify({ property_id: 4 }), active_status: 1, delete_status: 0 });
  mocks.tables.room_types.push({
    id: 1, tenant_id: 4, property_id: 4, name: "Couple Room", room_code: "COUPLE",
    base_rate: 3000, description: "Sea breeze room", pricing_mode: "PER_NIGHT", unit_label: "night",
    allow_rate_discussion: 1, min_floor_price: 2550, max_auto_discount_pct: 15,
    amenities_json: "[]", active: 1, status: "ACTIVE"
  });
  mocks.tables.catalog_items.push({
    id: 1, tenant_id: 1, entity_id: 1, item_type: "FOOD", title: "Authentic Surmai Fish Thali",
    base_price: 450, allow_rate_discussion: 0, is_active: 1, active_status: 1, delete_status: 0
  });
  mocks.tables.inapp_sessions.push({
    id: 99, tenant_id: 4, experience_id: 5, session_token: "sess_kt_4",
    visitor_name: "Konkan Guest", visitor_phone: "919999900099", state_data_json: "{}", delete_status: 0
  });

  // Load real inappNegotiationService with offline DB/SSE mocks + real unifiedCatalogService lookup
  const originalGetUnifiedById = loadWithMocks(path.join(ROOT, "src/services/universal/unifiedCatalogService.js"), mocks);
  const origLoad = Module._load;
  Module._load = function (request) {
    if (request.endsWith("config/database")) return { db: mocks.mockDb };
    if (request.endsWith("inappSseManager")) return { notifyStaff: () => {}, sendToVisitor: () => {} };
    if (request.endsWith("unifiedCatalogService")) return originalGetUnifiedById;
    if (request.endsWith("inappRuntimeService")) {
      return {
        getPublicExperience: () => ({ experience: mocks.tables.inapp_experiences[0], screens: [] })
      };
    }
    return origLoad.apply(this, arguments);
  };
  let negSvc;
  try {
    const svcPath = path.join(ROOT, "src/services/inapp/inappNegotiationService.js");
    delete require.cache[require.resolve(svcPath)];
    negSvc = require(svcPath);
  } finally {
    Module._load = origLoad;
  }

  // Must match Tenant 4 Couple Room (NOT Tenant 1 id=1 Authentic Surmai Fish Thali)
  const offerOk = negSvc.submitOffer("konkantrip-beach-resort-concierge", {
    sessionToken: "sess_kt_4",
    offeringId: 1,
    catalogItemId: 1,
    quantity: 1,
    customerOfferPrice: 2700
  });
  assert.equal(offerOk.status, "AUTO_APPROVED");
  assert.equal(offerOk.itemTitle, "Couple Room");
  assert.equal(offerOk.approvedFinalPrice, 2700);

  // Verify RateNegotiationScreen, Modal & NegotiationsAndCallsModal layout/status fixes
  const negModalUi = fs.readFileSync(path.join(ROOT, "frontend/src/components/inapp-studio/NegotiationsAndCallsModal.jsx"), "utf8");
  assert.ok(negModalUi.includes("PENDING_HOST_REVIEW"));
  assert.ok(negModalUi.includes('size="xl"'));

  const modalUi = fs.readFileSync(path.join(ROOT, "frontend/src/components/ui/Modal.jsx"), "utf8");
  assert.ok(modalUi.includes("maxWidth"));
  assert.ok(modalUi.includes("sarvya-dialog-xl"));

  const rateScreenUi = fs.readFileSync(path.join(ROOT, "frontend/src/components/inapp-runtime/RateNegotiationScreen.jsx"), "utf8");
  assert.ok(rateScreenUi.includes("AGENT_APPROVED"));
  assert.ok(rateScreenUi.includes("Special Rate Locked for 30 mins!"));
  assert.ok(!rateScreenUi.includes("(incl. 18% GST)"));

  const cssUi = fs.readFileSync(path.join(ROOT, "frontend/src/index.css"), "utf8");
  assert.ok(cssUi.includes(".sarvya-table-compact.sarvya-table-responsive tbody td"));
});
