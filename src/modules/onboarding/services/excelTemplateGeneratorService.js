/**
 * Dynamic Industry-Specific Excel Template Generator
 * Builds downloadable multi-sheet XLSX workbooks aligned with Survya's live domain schemas.
 */
import XLSX from "xlsx";
import { escapeCsvFormulaCell, neutralizeFormulaText } from "../../../shared/index.js";

const TEMPLATE_DEFINITIONS = {
  RETAIL_ECOM: {
    domain: "RETAIL_ECOM",
    title: "Complete E-Commerce Store Setup Template",
    filename: "survya-ecommerce-store-template.xlsx",
    schemaVersion: "1.0.0",
    rulesSummary: [
      ["Template Name", "Survya E-Commerce Store Setup (Template A)"],
      ["Schema Version", "1.0.0"],
      ["Supported Import Modes", "CREATE_STORE, ADD_PRODUCTS, UPDATE_PRODUCTS, OPENING_STOCK, STOCK_ADJUSTMENT, PRICE_UPDATE, SUPPLIERS"],
      ["Required Identifiers", "product_code (Products), variant_sku (Variants & Inventory), category_code (Categories), warehouse_code (Warehouses)"],
      ["Date Format Rule", "Strictly ISO YYYY-MM-DD (e.g., 2026-12-31). Ambiguous numeric dates like 03/04/2026 are rejected unless configured explicitly."],
      ["Currency & Units Rule", "Currency: INR / USD / AED (default INR). Decimal precision max 2 decimals; prices & stock must be >= 0."],
      ["Leading Zeros Rule", "Prefix SKU, Barcode, Phone, Postal Code cells with leading zeros in TEXT format (e.g., 004512). Survya preserves leading zeros strictly."],
      ["Formulas Policy", "Do NOT enter Excel formulas (=SUM, =VLOOKUP, =HYPERLINK). Formula cells are rejected as untrusted input."],
      ["Inventory Integrity", "Opening inventory posts OPENING_STOCK ledger movements idempotently; it never overwrites existing live physical stock balances."]
    ],
    sheets: [
      {
        name: "Store",
        columns: ["store_code", "store_name", "business_category", "description", "phone", "email", "website", "address", "city", "state", "postal_code", "country", "currency", "timezone", "tax_inclusive_default"],
        required: ["store_code", "store_name"],
        sample: ["STR-MAIN", "Aurum Artisan Jewellery", "Jewellery", "Handcrafted hallmark gold-plated jewellery store", "919820012345", "care@example.com", "https://example.com", "14 MG Road", "Pune", "Maharashtra", "411001", "India", "INR", "Asia/Kolkata", "false"]
      },
      {
        name: "Categories",
        columns: ["category_code", "category_name", "parent_category_code", "description", "sort_order", "is_active"],
        required: ["category_code", "category_name"],
        sample: ["CAT-RING", "Rings & Bands", "", "Traditional and contemporary rings", "1", "true"]
      },
      {
        name: "Products",
        columns: ["product_code", "product_name", "category_code", "brand", "description", "product_type", "unit_of_measurement", "gst_percent", "hsn_sac_code", "inventory_tracking", "active_status"],
        required: ["product_code", "product_name"],
        sample: ["PRD-001", "Royal Kundan Ring", "CAT-RING", "Aurum", "Handcrafted 22K plated adjustable ring", "PHYSICAL", "pcs", "3", "7117", "UNIT_STOCK", "true"]
      },
      {
        name: "Variants",
        columns: ["product_code", "variant_sku", "barcode", "variant_title", "size", "color", "material", "weight_grams", "variant_attributes_json", "purchase_cost", "selling_price", "wholesale_price", "mrp_price", "reorder_level"],
        required: ["product_code", "variant_sku", "selling_price"],
        sample: ["PRD-001", "SKU-0041", "000890123456", "Free Size / Gold", "Free Size", "Gold", "Brass Alloy", "18", "{\"finish\":\"matte\"}", "650", "1499", "1100", "1999", "5"]
      },
      {
        name: "ProductAttributes",
        columns: ["attribute_code", "attribute_name", "input_type", "options_csv", "is_filterable"],
        required: ["attribute_code", "attribute_name"],
        sample: ["attr_size", "Size", "SELECT", "Free Size,S,M,L", "true"]
      },
      {
        name: "ProductImages",
        columns: ["product_code", "variant_sku", "image_url", "is_primary", "sort_order"],
        required: ["product_code", "image_url"],
        sample: ["PRD-001", "SKU-0041", "https://example.com/images/ring.jpg", "true", "0"]
      },
      {
        name: "Pricing",
        columns: ["variant_sku", "selling_price", "mrp_price", "wholesale_min_qty", "wholesale_unit_price", "gst_percent", "tax_inclusive"],
        required: ["variant_sku", "selling_price"],
        sample: ["SKU-0041", "1499", "1999", "10", "1100", "3", "false"]
      },
      {
        name: "Inventory",
        columns: ["sku", "warehouse_code", "opening_quantity", "unit_cost", "batch_number", "expiry_date", "stock_condition", "effective_date", "adjustment_reason"],
        required: ["sku", "warehouse_code", "opening_quantity"],
        sample: ["SKU-0041", "WH-MAIN", "25", "650", "B-2026-01", "", "NEW", "2026-12-01", "Initial physical count"]
      },
      {
        name: "Warehouses",
        columns: ["warehouse_code", "warehouse_name", "state_code", "city", "is_default", "is_active"],
        required: ["warehouse_code", "warehouse_name"],
        sample: ["WH-MAIN", "Pune Flagship Warehouse", "MH", "Pune", "true", "true"]
      },
      {
        name: "Suppliers",
        columns: ["supplier_code", "supplier_name", "contact_name", "phone", "email", "gstin", "state_code", "payment_terms_days"],
        required: ["supplier_code", "supplier_name"],
        sample: ["SUP-JAIPUR-01", "Rajputana Craft Guild", "Rohan Verma", "919811100001", "orders@supplier.example.com", "08ABCDE1234F1Z5", "RJ", "30"]
      },
      {
        name: "Shipping",
        columns: ["flat_shipping_fee", "free_shipping_threshold", "allow_cod", "cod_fee", "cod_max_amount", "allow_store_pickup"],
        required: ["flat_shipping_fee"],
        sample: ["75", "1500", "true", "40", "10000", "true"]
      },
      {
        name: "Policies",
        columns: ["policy_type", "title", "content", "return_window_days"],
        required: ["policy_type", "title", "content"],
        sample: ["RETURN", "7-Day Return & Exchange Policy", "Unused items in original tamper-evident box can be returned within 7 days.", "7"]
      },
      {
        name: "FAQs",
        columns: ["category", "question", "answer", "sort_order"],
        required: ["question", "answer"],
        sample: ["SHIPPING", "How long does delivery take?", "Standard orders dispatch within 24 business hours and deliver in 3-5 days.", "1"]
      }
    ]
  },

  HOSPITALITY: {
    domain: "HOSPITALITY",
    title: "Hospitality Property Setup Template",
    filename: "survya-hospitality-property-template.xlsx",
    schemaVersion: "1.0.0",
    rulesSummary: [
      ["Template Name", "Survya Hospitality Business Setup (Template B)"],
      ["Schema Version", "1.0.0"],
      ["Pricing Governance", "Room base_tariff and seasonal rates must be explicitly specified (> 0). Unpriced categories are blocked from publication rather than assigned default rates."],
      ["Date Format Rule", "Strictly ISO YYYY-MM-DD (e.g., 2026-12-20)."]
    ],
    sheets: [
      {
        name: "Property",
        columns: ["property_name", "property_type", "description", "address", "city", "state", "postal_code", "country", "phone", "email", "website", "check_in_time", "check_out_time", "currency", "timezone"],
        required: ["property_name"],
        sample: ["Konkan Cove Boutique Stay", "RESORT", "Boutique coastal getaway", "Beach Road", "Dapoli", "Maharashtra", "415712", "India", "919820098200", "stay@example.com", "https://example.com", "13:00", "11:00", "INR", "Asia/Kolkata"]
      },
      {
        name: "RoomTypes",
        columns: ["room_code", "room_category", "description", "room_size_sqft", "bed_type", "max_adults", "max_children", "number_of_rooms", "base_tariff", "extra_adult_price", "extra_child_price", "gst_percent"],
        required: ["room_code", "room_category", "base_tariff"],
        sample: ["RM-SEA", "Sea View Cottage", "Private veranda cottage facing shoreline", "420", "1 King Bed", "2", "2", "6", "5500", "1200", "600", "12"]
      },
      {
        name: "RoomInventory",
        columns: ["room_code", "inventory_date", "total_rooms", "available_qty", "base_rate"],
        required: ["room_code", "inventory_date", "available_qty"],
        sample: ["RM-SEA", "2026-12-20", "6", "6", "5500"]
      },
      {
        name: "RatePlans",
        columns: ["plan_code", "plan_name", "meal_plan", "description", "is_refundable", "cancellation_policy"],
        required: ["plan_code", "plan_name"],
        sample: ["CP-FLEX", "Bed & Breakfast (CP)", "CP", "Includes coastal breakfast", "true", "Free cancellation up to 48 hours prior to check-in."]
      },
      {
        name: "SeasonalRates",
        columns: ["room_code", "season_name", "start_date", "end_date", "seasonal_rate", "weekend_tariff"],
        required: ["room_code", "season_name", "start_date", "end_date", "seasonal_rate"],
        sample: ["RM-SEA", "Peak Winter Week", "2026-12-24", "2026-12-31", "7500", "6500"]
      },
      {
        name: "Facilities",
        columns: ["category", "name", "description", "is_featured"],
        required: ["category", "name"],
        sample: ["Property", "Complimentary Beachfront Parking", "Secure on-site guest parking", "true"]
      },
      {
        name: "PropertyImages",
        columns: ["room_code", "image_url", "caption", "is_primary", "sort_order"],
        required: ["image_url"],
        sample: ["RM-SEA", "https://example.com/rooms/sea-cottage.jpg", "Sea View Cottage Front", "true", "0"]
      },
      {
        name: "Policies",
        columns: ["policy_type", "title", "content"],
        required: ["policy_type", "title", "content"],
        sample: ["CANCELLATION", "Cancellation Policy", "100% refund 48 hours prior to check-in; 1 night retention within 48h."]
      },
      {
        name: "FAQs",
        columns: ["category", "question", "answer", "display_order"],
        required: ["question", "answer"],
        sample: ["CHECKIN", "What are check-in timings?", "Standard check-in starts at 1:00 PM and check-out is at 11:00 AM.", "1"]
      },
      {
        name: "Contacts",
        columns: ["contact_role", "contact_name", "phone", "email"],
        required: ["contact_role", "phone"],
        sample: ["RESERVATIONS_DESK", "Front Office", "919820098200", "desk@example.com"]
      }
    ]
  },

  RESTAURANT_FOOD: {
    domain: "RESTAURANT_FOOD",
    title: "Restaurant & Cloud Kitchen Setup Template",
    filename: "survya-restaurant-menu-template.xlsx",
    schemaVersion: "1.0.0",
    rulesSummary: [
      ["Template Name", "Survya Restaurant Menu Setup (Template C)"],
      ["Schema Version", "1.0.0"],
      ["Note", "Items provision into catalog_items under RESTAURANT_FOOD domain."]
    ],
    sheets: [
      {
        name: "Restaurant",
        columns: ["restaurant_name", "phone", "email", "address", "city", "state", "currency", "timezone"],
        required: ["restaurant_name"],
        sample: ["Malvan Spice Kitchen", "919820055511", "orders@example.com", "FC Road", "Pune", "Maharashtra", "INR", "Asia/Kolkata"]
      },
      {
        name: "MenuCategories",
        columns: ["category_code", "category_name", "sort_order"],
        required: ["category_code", "category_name"],
        sample: ["CAT-THALI", "Signature Thalis", "1"]
      },
      {
        name: "MenuItems",
        columns: ["item_code", "item_name", "category_code", "description", "dietary_flag", "selling_price", "gst_percent", "prep_time_minutes"],
        required: ["item_code", "item_name", "selling_price"],
        sample: ["DISH-SURMAI", "Konkani Surmai Thali", "CAT-THALI", "Kingfish fry, curry, solkadhi, bhakri", "NON_VEG", "480", "5", "20"]
      },
      {
        name: "Variants",
        columns: ["item_code", "variant_sku", "variant_title", "selling_price"],
        required: ["item_code", "variant_sku", "selling_price"],
        sample: ["DISH-SURMAI", "DISH-SURMAI-FULL", "Full Portion", "480"]
      },
      {
        name: "Pricing",
        columns: ["item_code", "selling_price", "gst_percent"],
        required: ["item_code", "selling_price"],
        sample: ["DISH-SURMAI", "480", "5"]
      },
      {
        name: "OperatingHours",
        columns: ["day", "open_time", "close_time"],
        required: ["day", "open_time", "close_time"],
        sample: ["Monday", "11:00", "23:00"]
      },
      {
        name: "Delivery",
        columns: ["allow_pickup", "allow_local_delivery", "flat_delivery_fee", "free_delivery_above"],
        required: ["allow_pickup"],
        sample: ["true", "true", "40", "499"]
      },
      {
        name: "Policies",
        columns: ["policy_type", "title", "content"],
        required: ["policy_type", "content"],
        sample: ["ORDERING", "Order Preparation", "Freshly prepared per order; customizations accepted before kitchen dispatch."]
      },
      {
        name: "FAQs",
        columns: ["category", "question", "answer"],
        required: ["question", "answer"],
        sample: ["DIETARY", "Are Jain options available?", "Selected vegetarian dishes can be prepared Jain-style upon request."]
      }
    ]
  },

  SALON_WELLNESS: {
    domain: "SALON_WELLNESS",
    title: "Service Business Setup Template",
    filename: "survya-service-business-template.xlsx",
    schemaVersion: "1.0.0",
    rulesSummary: [
      ["Template Name", "Survya Service Business Setup (Template D)"],
      ["Schema Version", "1.0.0"],
      ["Capability Notice", "EmployeesOrResources sheet is informational/unsupported for automated staff shift calendar allocation unless master_resources is configured."]
    ],
    sheets: [
      {
        name: "Business",
        columns: ["business_name", "category", "phone", "email", "address", "city", "state", "currency", "timezone"],
        required: ["business_name"],
        sample: ["Serene Wellness Studio", "SALON_WELLNESS", "919820044422", "care@example.com", "Bandra West", "Mumbai", "Maharashtra", "INR", "Asia/Kolkata"]
      },
      {
        name: "ServiceCategories",
        columns: ["category_code", "category_name", "sort_order"],
        required: ["category_code", "category_name"],
        sample: ["CAT-THERAPY", "Wellness Therapies", "1"]
      },
      {
        name: "Services",
        columns: ["service_code", "service_name", "category_code", "description", "duration_minutes", "selling_price", "gst_percent"],
        required: ["service_code", "service_name", "selling_price"],
        sample: ["SVC-AROMA", "Aromatherapy Session (60m)", "CAT-THERAPY", "Relaxing essential oil session", "60", "2200", "18"]
      },
      {
        name: "Pricing",
        columns: ["service_code", "selling_price", "gst_percent"],
        required: ["service_code", "selling_price"],
        sample: ["SVC-AROMA", "2200", "18"]
      },
      {
        name: "Locations",
        columns: ["location_code", "name", "city", "state", "phone"],
        required: ["location_code", "name"],
        sample: ["LOC-BANDRA", "Bandra Studio", "Mumbai", "Maharashtra", "919820044422"]
      },
      {
        name: "EmployeesOrResources",
        columns: ["resource_code", "resource_name", "role_or_specialty", "unsupported_notice"],
        required: ["resource_code", "resource_name"],
        sample: ["RES-01", "Senior Therapist", "Aromatherapy", "UNSUPPORTED_SHIFT_CALENDAR_METADATA_ONLY"]
      },
      {
        name: "OperatingHours",
        columns: ["day", "open_time", "close_time"],
        required: ["day", "open_time", "close_time"],
        sample: ["Tuesday", "10:00", "20:00"]
      },
      {
        name: "FAQs",
        columns: ["category", "question", "answer"],
        required: ["question", "answer"],
        sample: ["APPOINTMENTS", "How far in advance should I book?", "Weekend slots fill quickly; booking 24 hours ahead is recommended."]
      },
      {
        name: "LeadQualification",
        columns: ["question_key", "label", "required"],
        required: ["question_key", "label"],
        sample: ["preferred_slot", "Preferred Time Window", "true"]
      }
    ]
  }
};

export function normalizeTemplateDomain(rawDomain = "RETAIL_ECOM") {
  const up = String(rawDomain || "RETAIL_ECOM").trim().toUpperCase();
  if (["RETAIL", "ECOMMERCE", "E_COMMERCE", "RETAIL_ECOM", "B2B_WHOLESALE"].includes(up)) return "RETAIL_ECOM";
  if (["HOSPITALITY", "RESORT", "HOTEL", "HOMESTAY", "VILLA"].includes(up)) return "HOSPITALITY";
  if (["RESTAURANT", "RESTAURANT_FOOD", "FOOD", "DINING", "CAFE"].includes(up)) return "RESTAURANT_FOOD";
  return "SALON_WELLNESS";
}

export function listTemplateCatalog() {
  return Object.values(TEMPLATE_DEFINITIONS).map((def) => ({
    domain: def.domain,
    title: def.title,
    filename: def.filename,
    schemaVersion: def.schemaVersion,
    sheets: def.sheets.map((s) => ({
      name: s.name,
      columns: s.columns,
      required: s.required
    }))
  }));
}

export function generateTemplateWorkbookBuffer(domainCode = "RETAIL_ECOM") {
  const key = normalizeTemplateDomain(domainCode);
  const def = TEMPLATE_DEFINITIONS[key];
  const wb = XLSX.utils.book_new();

  // Build README sheet explaining rules, formats, required fields
  const readmeRows = [
    ["Field / Rule", "Details & Requirements"],
    ...def.rulesSummary.map(([k, v]) => [neutralizeFormulaText(k), neutralizeFormulaText(v)]),
    ["", ""],
    ["Worksheet Name", "Required Columns | All Columns"]
  ];
  for (const s of def.sheets) {
    readmeRows.push([
      s.name,
      `Required: [${s.required.join(", ")}] | Columns: ${s.columns.join(", ")}`
    ]);
  }
  const readmeSheet = XLSX.utils.aoa_to_sheet(readmeRows);
  XLSX.utils.book_append_sheet(wb, readmeSheet, "README");

  for (const s of def.sheets) {
    const safeSample = (s.sample || []).map((v) => neutralizeFormulaText(v));
    const ws = XLSX.utils.aoa_to_sheet([s.columns, safeSample]);
    XLSX.utils.book_append_sheet(wb, ws, s.name);
  }

  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return {
    domain: def.domain,
    filename: def.filename,
    schemaVersion: def.schemaVersion,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    sheets: ["README", ...def.sheets.map((s) => s.name)],
    buffer
  };
}

export function generateErrorReportBuffer({ errors = [], format = "csv" } = {}) {
  const headers = ["Sheet", "Row", "Column", "Severity", "Error Code", "Explanation", "Raw Value"];
  const fmt = String(format || "csv").toLowerCase();

  if (fmt === "xlsx") {
    const aoa = [
      headers,
      ...errors.map((e) => [
        neutralizeFormulaText(e.sheet_name || e.sheetName || ""),
        Number(e.row_number || e.rowNumber || 0),
        neutralizeFormulaText(e.column_name || e.columnName || ""),
        neutralizeFormulaText(e.severity || "BLOCKING_ERROR"),
        neutralizeFormulaText(e.error_code || e.errorCode || ""),
        neutralizeFormulaText(e.explanation || ""),
        neutralizeFormulaText(e.raw_value_preview || e.rawValuePreview || "")
      ])
    ];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, "ValidationErrors");
    return {
      filename: `onboarding-validation-errors-${Date.now()}.xlsx`,
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: XLSX.write(wb, { type: "buffer", bookType: "xlsx" })
    };
  }

  const lines = [
    headers.map(escapeCsvFormulaCell).join(","),
    ...errors.map((e) =>
      [
        e.sheet_name || e.sheetName || "",
        e.row_number || e.rowNumber || 0,
        e.column_name || e.columnName || "",
        e.severity || "BLOCKING_ERROR",
        e.error_code || e.errorCode || "",
        e.explanation || "",
        e.raw_value_preview || e.rawValuePreview || ""
      ]
        .map(escapeCsvFormulaCell)
        .join(",")
    )
  ];

  return {
    filename: `onboarding-validation-errors-${Date.now()}.csv`,
    mimeType: "text/csv; charset=utf-8",
    buffer: Buffer.from(lines.join("\n"), "utf8")
  };
}

export default {
  TEMPLATE_DEFINITIONS,
  normalizeTemplateDomain,
  listTemplateCatalog,
  generateTemplateWorkbookBuffer,
  generateErrorReportBuffer
};
