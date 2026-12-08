import { db } from "../db/database.js";

/**
 * Extensible Business-Type Capability Registry.
 * Drives UI terminology, enabled modules, workflow defaults, and public storefront labels
 * without hardcoded per-industry switches across services or pages.
 */
const BUSINESS_TYPES = Object.freeze({
  HOSPITALITY: {
    code: "HOSPITALITY",
    displayName: "Hospitality & Resorts",
    terminology: {
      itemSingular: "Room",
      itemPlural: "Rooms",
      orderSingular: "Booking",
      orderPlural: "Bookings",
      storefrontTitle: "Rooms & Concierge",
      activityTitle: "My Stay",
      unitSingular: "night",
      quantityLabel: "nights"
    },
    modules: {
      hospitalitySuite: true,
      catalogVariants: false,
      multiWarehouseInventory: false,
      procurement: false,
      persistentCart: false,
      shippingLogistics: false,
      returnsRefunds: false,
      couponsPromos: true,
      gstInvoicing: true,
      expensesAccounting: false,
      biReports: true,
      storefrontPwa: true
    },
    defaultStatuses: ["NEW", "PENDING", "CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "COMPLETED", "CANCELLED"],
    defaultWorkflowKey: "hospitality-resort"
  },
  RETAIL_ECOM: {
    code: "RETAIL_ECOM",
    displayName: "E-Commerce Store & Retail",
    terminology: {
      itemSingular: "Product",
      itemPlural: "Products",
      orderSingular: "Order",
      orderPlural: "Orders",
      storefrontTitle: "Store & Catalog",
      activityTitle: "My Orders",
      unitSingular: "item",
      quantityLabel: "items"
    },
    modules: {
      hospitalitySuite: false,
      catalogVariants: true,
      multiWarehouseInventory: true,
      procurement: true,
      persistentCart: true,
      shippingLogistics: true,
      returnsRefunds: true,
      couponsPromos: true,
      gstInvoicing: true,
      expensesAccounting: true,
      biReports: true,
      storefrontPwa: true
    },
    defaultStatuses: [
      "PENDING_PAYMENT",
      "COD_PENDING",
      "CONFIRMED",
      "PACKED",
      "SHIPPED",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "COMPLETED",
      "CANCELLED",
      "RETURNED"
    ],
    defaultWorkflowKey: "retail-store"
  },
  RESTAURANT_FOOD: {
    code: "RESTAURANT_FOOD",
    displayName: "Restaurants & Cloud Kitchens",
    terminology: {
      itemSingular: "Dish",
      itemPlural: "Menu",
      orderSingular: "Order",
      orderPlural: "Orders",
      storefrontTitle: "Digital Menu",
      activityTitle: "My Orders",
      unitSingular: "item",
      quantityLabel: "items"
    },
    modules: {
      hospitalitySuite: false,
      catalogVariants: true,
      multiWarehouseInventory: false,
      procurement: false,
      persistentCart: true,
      shippingLogistics: true,
      returnsRefunds: false,
      couponsPromos: true,
      gstInvoicing: true,
      expensesAccounting: true,
      biReports: true,
      storefrontPwa: true
    },
    defaultStatuses: ["PENDING", "CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERED", "COMPLETED", "CANCELLED"],
    defaultWorkflowKey: "retail-store"
  },
  CLINIC_HEALTH: {
    code: "CLINIC_HEALTH",
    displayName: "Clinics & Healthcare",
    terminology: {
      itemSingular: "Consultation",
      itemPlural: "Services",
      orderSingular: "Appointment",
      orderPlural: "Appointments",
      storefrontTitle: "Book Appointment",
      activityTitle: "My Bookings",
      unitSingular: "slot",
      quantityLabel: "slots"
    },
    modules: {
      hospitalitySuite: false,
      catalogVariants: false,
      multiWarehouseInventory: false,
      procurement: false,
      persistentCart: false,
      shippingLogistics: false,
      returnsRefunds: false,
      couponsPromos: true,
      gstInvoicing: true,
      expensesAccounting: false,
      biReports: true,
      storefrontPwa: true
    },
    defaultStatuses: ["PENDING", "CONFIRMED", "CHECKED_IN", "COMPLETED", "CANCELLED"],
    defaultWorkflowKey: "clinic-appointment"
  },
  SALON_WELLNESS: {
    code: "SALON_WELLNESS",
    displayName: "Salons, Spas & Wellness",
    terminology: {
      itemSingular: "Service",
      itemPlural: "Services",
      orderSingular: "Booking",
      orderPlural: "Bookings",
      storefrontTitle: "Services & Slots",
      activityTitle: "My Bookings",
      unitSingular: "session",
      quantityLabel: "sessions"
    },
    modules: {
      hospitalitySuite: false,
      catalogVariants: true,
      multiWarehouseInventory: false,
      procurement: false,
      persistentCart: true,
      shippingLogistics: false,
      returnsRefunds: false,
      couponsPromos: true,
      gstInvoicing: true,
      expensesAccounting: false,
      biReports: true,
      storefrontPwa: true
    },
    defaultStatuses: ["PENDING", "CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED"],
    defaultWorkflowKey: "service-quotation"
  },
  REAL_ESTATE: {
    code: "REAL_ESTATE",
    displayName: "Real Estate & Tours",
    terminology: {
      itemSingular: "Listing",
      itemPlural: "Listings",
      orderSingular: "Enquiry",
      orderPlural: "Enquiries",
      storefrontTitle: "Properties & Visits",
      activityTitle: "My Visits",
      unitSingular: "visit",
      quantityLabel: "visits"
    },
    modules: {
      hospitalitySuite: false,
      catalogVariants: false,
      multiWarehouseInventory: false,
      procurement: false,
      persistentCart: false,
      shippingLogistics: false,
      returnsRefunds: false,
      couponsPromos: false,
      gstInvoicing: true,
      expensesAccounting: false,
      biReports: true,
      storefrontPwa: true
    },
    defaultStatuses: ["NEW", "SITE_VISIT_SCHEDULED", "NEGOTIATION", "BOOKED", "CLOSED", "LOST"],
    defaultWorkflowKey: "real-estate-enquiry"
  },
  EDUCATION_COACHING: {
    code: "EDUCATION_COACHING",
    displayName: "Education & Coaching",
    terminology: {
      itemSingular: "Course",
      itemPlural: "Batches",
      orderSingular: "Enrollment",
      orderPlural: "Enrollments",
      storefrontTitle: "Courses & Batches",
      activityTitle: "My Enrollments",
      unitSingular: "seat",
      quantityLabel: "seats"
    },
    modules: {
      hospitalitySuite: false,
      catalogVariants: true,
      multiWarehouseInventory: false,
      procurement: false,
      persistentCart: true,
      shippingLogistics: false,
      returnsRefunds: false,
      couponsPromos: true,
      gstInvoicing: true,
      expensesAccounting: false,
      biReports: true,
      storefrontPwa: true
    },
    defaultStatuses: ["PENDING", "CONFIRMED", "ENROLLED", "COMPLETED", "CANCELLED"],
    defaultWorkflowKey: "event-registration"
  },
  B2B_WHOLESALE: {
    code: "B2B_WHOLESALE",
    displayName: "B2B Wholesale & Distribution",
    terminology: {
      itemSingular: "SKU",
      itemPlural: "Wholesale Catalog",
      orderSingular: "Order",
      orderPlural: "Wholesale Orders",
      storefrontTitle: "B2B Trade Portal",
      activityTitle: "My Orders",
      unitSingular: "unit",
      quantityLabel: "units"
    },
    modules: {
      hospitalitySuite: false,
      catalogVariants: true,
      multiWarehouseInventory: true,
      procurement: true,
      persistentCart: true,
      shippingLogistics: true,
      returnsRefunds: true,
      couponsPromos: true,
      gstInvoicing: true,
      expensesAccounting: true,
      biReports: true,
      storefrontPwa: true
    },
    defaultStatuses: ["DRAFT_QUOTE", "PENDING_PAYMENT", "CONFIRMED", "PACKED", "SHIPPED", "DELIVERED", "COMPLETED", "CANCELLED"],
    defaultWorkflowKey: "b2b-lead-qualification"
  }
});

const ALIAS_MAP = Object.freeze({
  ECOMMERCE: "RETAIL_ECOM",
  E_COMMERCE: "RETAIL_ECOM",
  RETAIL: "RETAIL_ECOM",
  STORE: "RETAIL_ECOM",
  ECOM: "RETAIL_ECOM",
  HOMESTAY: "HOSPITALITY",
  HOTEL: "HOSPITALITY",
  RESORT: "HOSPITALITY",
  FOOD: "RESTAURANT_FOOD",
  RESTAURANT: "RESTAURANT_FOOD",
  DINING: "RESTAURANT_FOOD",
  CAFE: "RESTAURANT_FOOD",
  CLINIC: "CLINIC_HEALTH",
  HEALTHCARE: "CLINIC_HEALTH",
  MEDICAL: "CLINIC_HEALTH",
  SALON: "SALON_WELLNESS",
  SPA: "SALON_WELLNESS",
  WELLNESS: "SALON_WELLNESS",
  SERVICES: "SALON_WELLNESS",
  EDUCATION: "EDUCATION_COACHING",
  COACHING: "EDUCATION_COACHING",
  B2B: "B2B_WHOLESALE",
  WHOLESALE: "B2B_WHOLESALE",
  B2B_SALES: "B2B_WHOLESALE"
});

function normalizeBusinessTypeCode(code) {
  const clean = String(code || "HOSPITALITY").trim().toUpperCase();
  if (BUSINESS_TYPES[clean]) return clean;
  if (ALIAS_MAP[clean]) return ALIAS_MAP[clean];
  return "HOSPITALITY";
}

function getBusinessTypeProfile(code) {
  const normalized = normalizeBusinessTypeCode(code);
  try {
    const dbRow = db.prepare("SELECT * FROM business_type_capabilities WHERE domain_code = ? AND is_active = 1").get(normalized);
    if (dbRow) {
      return {
        code: dbRow.domain_code,
        displayName: dbRow.display_name,
        terminology: typeof dbRow.terminology_json === "string" ? JSON.parse(dbRow.terminology_json) : (dbRow.terminology_json || {}),
        modules: typeof dbRow.modules_json === "string" ? JSON.parse(dbRow.modules_json) : (dbRow.modules_json || {}),
        defaultStatuses: typeof dbRow.default_statuses_json === "string" ? JSON.parse(dbRow.default_statuses_json) : (dbRow.default_statuses_json || []),
        defaultWorkflowKey: BUSINESS_TYPES[normalized]?.defaultWorkflowKey || "retail-store"
      };
    }
  } catch (_) {}
  return BUSINESS_TYPES[normalized] || BUSINESS_TYPES.HOSPITALITY;
}

function listBusinessTypeCapabilities() {
  return Object.keys(BUSINESS_TYPES).map((code) => getBusinessTypeProfile(code));
}

function syncBusinessTypeCapabilitiesToDb() {
  try {
    const stmt = db.prepare(`
      INSERT INTO business_type_capabilities (domain_code, display_name, terminology_json, modules_json, default_statuses_json, is_active)
      VALUES (?, ?, ?, ?, ?, 1)
      ON DUPLICATE KEY UPDATE
        display_name = VALUES(display_name),
        terminology_json = VALUES(terminology_json),
        modules_json = VALUES(modules_json),
        default_statuses_json = VALUES(default_statuses_json),
        is_active = 1
    `);
    for (const def of Object.values(BUSINESS_TYPES)) {
      stmt.run(
        def.code,
        def.displayName,
        JSON.stringify(def.terminology),
        JSON.stringify(def.modules),
        JSON.stringify(def.defaultStatuses)
      );
    }
  } catch (_) {
    // Non-fatal in minimal test mocks without business_type_capabilities table
  }
}

export {
  BUSINESS_TYPES,
  normalizeBusinessTypeCode,
  getBusinessTypeProfile,
  listBusinessTypeCapabilities,
  syncBusinessTypeCapabilitiesToDb
};
export default {
  BUSINESS_TYPES,
  normalizeBusinessTypeCode,
  getBusinessTypeProfile,
  listBusinessTypeCapabilities,
  syncBusinessTypeCapabilitiesToDb
};
