const crypto = require("crypto");
const { db } = require("../../config/database");
const storeService = require("./ecomStoreService");
const catalogService = require("./ecomCatalogService");
const pricingEngine = require("./ecomPricingEngine");
const procurementService = require("./ecomProcurementService");

const ECOM_WORKFLOW_TEMPLATES = [
  {
    key: "ecom_store_concierge",
    name: "E-Com: WhatsApp Storefront & Product Concierge",
    trigger_type: "KEYWORD_MATCH",
    keywords: ["shop", "catalog", "store", "buy", "products"],
    nodes: [
      { id: "n1", type: "TRIGGER_WHATSAPP", title: "Shop Keyword Trigger" },
      { id: "n2", type: "ECOM_STOREFRONT_LINK", title: "Build Attributed Store URL", config: { utmSource: "whatsapp", utmCampaign: "concierge" } },
      { id: "n3", type: "SEND_WHATSAPP", title: "Send Storefront Link", config: { message: "Welcome to our store! Browse live stock & checkout here: {{$vars.storefront_url}}" } }
    ]
  },
  {
    key: "ecom_abandoned_cart_recovery",
    name: "E-Com: Abandoned Cart Recovery (1h Follow-Up)",
    trigger_type: "EVENT_BUS",
    event_name: "cart.abandoned",
    nodes: [
      { id: "n1", type: "TRIGGER_EVENT", title: "Cart Abandoned Event", config: { eventName: "cart.abandoned" } },
      { id: "n2", type: "ECOM_STOREFRONT_LINK", title: "Store Checkout Link", config: { utmSource: "whatsapp", utmCampaign: "cart_recovery" } },
      { id: "n3", type: "SEND_WHATSAPP", title: "Send Recovery Nudge", config: { message: "You left items in your cart! Complete checkout with WELCOME10: {{$vars.storefront_url}}" } }
    ]
  },
  {
    key: "ecom_cod_order_verification",
    name: "E-Com: COD Order Confirmation",
    trigger_type: "EVENT_BUS",
    event_name: "order.created",
    nodes: [
      { id: "n1", type: "TRIGGER_EVENT", title: "Order Created", config: { eventName: "order.created" } },
      { id: "n2", type: "IF", title: "Check COD Order", config: { expression: "$trigger.paymentMethod == 'COD'" } },
      { id: "n3", type: "SEND_WHATSAPP", title: "Send COD Confirm Message", config: { message: "Order {{$trigger.referenceCode}} (₹{{$trigger.grandTotal}} COD) confirmed! We are packing it shortly." } }
    ]
  },
  {
    key: "ecom_order_shipped_alert",
    name: "E-Com: Shipment & AWB Tracking Alert",
    trigger_type: "EVENT_BUS",
    event_name: "order.shipped",
    nodes: [
      { id: "n1", type: "TRIGGER_EVENT", title: "Order Shipped Event", config: { eventName: "order.shipped" } },
      { id: "n2", type: "SEND_WHATSAPP", title: "Dispatch Tracking Update", config: { message: "Great news! Order {{$trigger.referenceCode}} shipped via {{$trigger.courierName || 'Courier'}} (AWB: {{$trigger.awbNumber || 'Pending'}})." } }
    ]
  },
  {
    key: "ecom_low_stock_alert",
    name: "E-Com: Low Stock Reorder Alert (Internal)",
    trigger_type: "EVENT_BUS",
    event_name: "inventory.low_stock",
    nodes: [
      { id: "n1", type: "TRIGGER_EVENT", title: "Low Stock Threshold Reached", config: { eventName: "inventory.low_stock" } },
      { id: "n2", type: "SEND_EMAIL", title: "Notify Inventory Manager", config: { subject: "Low Stock Alert: {{$trigger.sku}}", text: "SKU {{$trigger.sku}} dropped to {{$trigger.availableQty}} units (reorder point: {{$trigger.reorderPoint}})." } }
    ]
  }
];

/**
 * Seeds a complete, realistic D2C E-Commerce Store ("Verdant Living Co.")
 * alongside multi-warehouse inventory, variant SKUs, promos, supplier, storefront PWA & 5 workflows.
 */
async function seedDemoEcommerceSuite(tenantId = 1, { storeName = "Verdant Living Co." } = {}, actorUserId = "system") {
  const numericTenantId = Number(tenantId) || 1;
  const store = storeService.getOrCreateStore(numericTenantId, { actorUserId });
  storeService.updateStore(numericTenantId, store.id, {
    store_name: storeName,
    legal_name: `${storeName} Retail Pvt Ltd`,
    gstin: "27AABCV1234F1Z5",
    state_code: "MH",
    state_name: "Maharashtra",
    allow_cod: true,
    cod_fee: 49,
    cod_max_amount: 10000,
    flat_shipping_fee: 79,
    free_shipping_threshold: 999,
    return_window_days: 7,
    stock_deduction_stage: "CONFIRMED",
    costing_method: "MOVING_AVG"
  }, actorUserId);

  const warehouses = storeService.listWarehouses(numericTenantId, store.id);
  const mainWh = warehouses[0];
  let northWh = warehouses.find((w) => w.code === "WH-DEL");
  if (!northWh) {
    try {
      northWh = storeService.createWarehouse(numericTenantId, store.id, {
        code: "WH-DEL",
        name: "North India Hub (Delhi)",
        state_code: "DL",
        priority_order: 2
      }, { isPlatformAdmin: true });
    } catch (_) {}
  }

  // Attributes
  storeService.upsertAttribute(numericTenantId, store.id, {
    code: "size",
    name: "Size",
    input_type: "SELECT",
    options: ["S", "M", "L", "XL", "Standard"]
  });
  storeService.upsertAttribute(numericTenantId, store.id, {
    code: "color",
    name: "Color",
    input_type: "SWATCH",
    options: ["Sage Green", "Sandstone", "Charcoal", "Terracotta"]
  });

  // Seed sample products if store catalog is empty
  const existingProducts = catalogService.listProducts(numericTenantId, store.id, {});
  const seededProducts = [];
  if (existingProducts.length === 0) {
    seededProducts.push(catalogService.createProduct(numericTenantId, store.id, {
      title: "Organic Cotton Resort Shirt",
      category_name: "Apparel",
      brand: "Verdant Apparel",
      sku: "VLC-SHIRT",
      base_price: 1899,
      mrp_price: 2499,
      cost_price: 780,
      gst_percent: 12,
      hsn_sac_code: "620520",
      weight_grams: 320,
      short_description: "Breathable 100% handloom organic cotton shirt in coastal tones.",
      variants: [
        { sku: "VLC-SHIRT-M-SAGE", title: "M / Sage Green", options: { size: "M", color: "Sage Green" }, selling_price: 1899, compare_at_price: 2499, cost_price: 780, opening_stock: 25, warehouse_id: mainWh.id, is_default: true },
        { sku: "VLC-SHIRT-L-SAND", title: "L / Sandstone", options: { size: "L", color: "Sandstone" }, selling_price: 1999, compare_at_price: 2499, cost_price: 800, opening_stock: 18, warehouse_id: mainWh.id }
      ]
    }, { actorUserId, isPlatformAdmin: true }));

    seededProducts.push(catalogService.createProduct(numericTenantId, store.id, {
      title: "Handcrafted Stoneware Coffee Pour-Over Set",
      category_name: "Home & Kitchen",
      brand: "Verdant Ceramics",
      sku: "VLC-CERAMIC",
      base_price: 1450,
      mrp_price: 1850,
      cost_price: 560,
      gst_percent: 18,
      hsn_sac_code: "691200",
      weight_grams: 850,
      short_description: "Matte terracotta glazed dripper and carafe crafted in studio.",
      variants: [
        { sku: "VLC-CER-TERRA", title: "Terracotta", options: { color: "Terracotta" }, selling_price: 1450, compare_at_price: 1850, cost_price: 560, opening_stock: 30, warehouse_id: mainWh.id, is_default: true },
        { sku: "VLC-CER-CHAR", title: "Charcoal", options: { color: "Charcoal" }, selling_price: 1490, compare_at_price: 1850, cost_price: 575, opening_stock: 12, warehouse_id: mainWh.id }
      ]
    }, { actorUserId, isPlatformAdmin: true }));

    seededProducts.push(catalogService.createProduct(numericTenantId, store.id, {
      title: "Cold-Pressed Kokum & Vetiver Body Oil (200ml)",
      category_name: "Botanical Care",
      brand: "Verdant Botanicals",
      sku: "VLC-BOTOIL",
      base_price: 699,
      mrp_price: 899,
      cost_price: 240,
      gst_percent: 18,
      hsn_sac_code: "330499",
      weight_grams: 280,
      short_description: "Slow-infused coastal vetiver and kokum butter body elixir.",
      variants: [
        { sku: "VLC-BOTOIL-200", title: "200ml Glass Bottle", options: { size: "Standard" }, selling_price: 699, compare_at_price: 899, cost_price: 240, opening_stock: 40, warehouse_id: mainWh.id, is_default: true }
      ]
    }, { actorUserId, isPlatformAdmin: true }));
  }

  // Promotions
  const promos = pricingEngine.listPromotions(numericTenantId, store.id);
  if (!promos.some((p) => p.code === "WELCOME10")) {
    pricingEngine.createPromotion(numericTenantId, store.id, {
      code: "WELCOME10",
      title: "10% Welcome Discount",
      discount_type: "PERCENTAGE",
      discount_value: 10,
      min_cart_amount: 500,
      max_discount_cap: 400
    });
  }
  if (!promos.some((p) => p.code === "FREESHIP")) {
    pricingEngine.createPromotion(numericTenantId, store.id, {
      code: "FREESHIP",
      title: "Free Shipping On Any Order",
      discount_type: "FREE_SHIPPING",
      discount_value: 0,
      min_cart_amount: 0
    });
  }

  // Supplier
  const suppliers = procurementService.listSuppliers(numericTenantId, store.id);
  if (suppliers.length === 0) {
    procurementService.createSupplier(numericTenantId, store.id, {
      supplier_code: "SUP-KONKAN-ART",
      name: "Konkan Artisans & Textiles Guild",
      contact_name: "Meera Sawant",
      phone: "919820011223",
      gstin: "27AABCK9876M1Z2",
      state_code: "MH",
      payment_terms_days: 30
    }, actorUserId);
  }

  // Public Storefront inapp_experience for RETAIL_ECOM (creates only if missing)
  let storefrontExp = db.prepare(`
    SELECT * FROM inapp_experiences
    WHERE tenant_id = ? AND UPPER(domain_type) = 'RETAIL_ECOM' AND delete_status = 0
    ORDER BY id ASC LIMIT 1
  `).get(numericTenantId);

  if (!storefrontExp) {
    const slug = `${store.store_slug}-shop`;
    const insExp = db.prepare(`
      INSERT INTO inapp_experiences (
        tenant_id, slug, name, domain_type, studio_mode, goal_type,
        business_entity_id, entry_screen_key, theme_json, features_json, status
      ) VALUES (?, ?, ?, 'RETAIL_ECOM', 'GUIDED', 'ORDER_CHECKOUT', ?, 'explore', ?, ?, 'PUBLISHED')
    `).run(
      numericTenantId,
      slug,
      `${storeName} Storefront`,
      store.entity_id,
      JSON.stringify({ primaryColor: "#0F766E", secondaryColor: "#F8FAFC", accentColor: "#14B8A6", borderRadius: "14px" }),
      JSON.stringify({ enableCart: true, enableCoupons: true, enableCod: true, enableGuestCheckout: true })
    );
    storefrontExp = db.prepare("SELECT * FROM inapp_experiences WHERE id = ?").get(insExp.lastInsertRowid);
  }

  // Seed Store Workflow templates safely (draft/published in conversation_flows without overwriting existing)
  const seededFlows = [];
  for (const tpl of ECOM_WORKFLOW_TEMPLATES) {
    const exists = db.prepare(`
      SELECT id FROM conversation_flows WHERE tenant_id = ? AND name = ? LIMIT 1
    `).get(numericTenantId, tpl.name);
    if (!exists) {
      const flowUuid = crypto.randomUUID();
      const insFlow = db.prepare(`
        INSERT INTO conversation_flows (
          uuid, tenant_id, name, description, category, trigger_type, trigger_keywords_json, status, created_by
        ) VALUES (?, ?, ?, ?, 'ECOMMERCE', ?, ?, 'DRAFT', ?)
      `).run(
        flowUuid,
        numericTenantId,
        tpl.name,
        `Automated Store workflow template (${tpl.key})`,
        tpl.trigger_type,
        JSON.stringify(tpl.keywords || []),
        String(actorUserId)
      );
      const flowId = Number(insFlow.lastInsertRowid);
      const vRes = db.prepare(`
        INSERT INTO conversation_flow_versions (
          flow_id, version_number, status, nodes_json, transitions_json, variables_json
        ) VALUES (?, 1, 'DRAFT', ?, '[]', '{}')
      `).run(flowId, JSON.stringify(tpl.nodes));
      db.prepare("UPDATE conversation_flows SET current_draft_version_id = ? WHERE id = ?").run(vRes.lastInsertRowid, flowId);
      seededFlows.push({ id: flowId, name: tpl.name });
    }
  }

  return {
    store: storeService.getOrCreateStore(numericTenantId, { storeId: store.id }),
    productsCount: catalogService.listProducts(numericTenantId, store.id).length,
    storefrontSlug: storefrontExp?.slug || store.store_slug,
    seededWorkflowsCount: seededFlows.length
  };
}

module.exports = {
  ECOM_WORKFLOW_TEMPLATES,
  seedDemoEcommerceSuite
};
