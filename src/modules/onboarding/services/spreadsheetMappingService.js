/**
 * Spreadsheet Column Mapping Service
 * Deterministic synonym matching + ambiguity guards + optional AI suggestion + reusable templates.
 */
import { db } from "../../../shared/index.js";

const CURRENT_SCHEMA_VERSION = "1.0.0";

const STANDARD_TARGETS = Object.freeze({
  RETAIL_ECOM: [
    { key: "store_code", label: "Store Code", dataType: "string" },
    { key: "store_name", label: "Store Name", dataType: "string" },
    { key: "category_code", label: "Category Code", dataType: "string" },
    { key: "category_name", label: "Category Name", dataType: "string" },
    { key: "product_code", label: "Product Code", dataType: "string" },
    { key: "product_name", label: "Product Name", dataType: "string" },
    { key: "brand", label: "Brand", dataType: "string" },
    { key: "description", label: "Description", dataType: "string" },
    { key: "unit_of_measurement", label: "Unit of Measurement", dataType: "string" },
    { key: "gst_percent", label: "GST Rate (%)", dataType: "decimal" },
    { key: "hsn_sac_code", label: "HSN/SAC Code", dataType: "string" },
    { key: "variant_sku", label: "SKU", dataType: "string" },
    { key: "barcode", label: "Barcode", dataType: "string" },
    { key: "variant_title", label: "Variant Title", dataType: "string" },
    { key: "selling_price", label: "Selling Price", dataType: "decimal" },
    { key: "purchase_cost", label: "Purchase Cost", dataType: "decimal" },
    { key: "wholesale_price", label: "Wholesale Price", dataType: "decimal" },
    { key: "mrp_price", label: "MRP / Compare-At Price", dataType: "decimal" },
    { key: "weight_grams", label: "Weight (g)", dataType: "decimal" },
    { key: "reorder_level", label: "Reorder Level", dataType: "integer" },
    { key: "warehouse_code", label: "Warehouse Code", dataType: "string" },
    { key: "opening_quantity", label: "Opening Quantity", dataType: "integer" },
    { key: "unit_cost", label: "Inventory Unit Cost", dataType: "decimal" },
    { key: "adjustment_reason", label: "Adjustment Reason", dataType: "string" },
    { key: "effective_date", label: "Effective Date", dataType: "date" },
    { key: "expiry_date", label: "Expiry Date", dataType: "date" },
    { key: "image_url", label: "Image URL", dataType: "url" },
    { key: "active_status", label: "Active Status", dataType: "boolean" }
  ],
  HOSPITALITY: [
    { key: "property_name", label: "Property Name", dataType: "string" },
    { key: "room_code", label: "Room Code", dataType: "string" },
    { key: "room_category", label: "Room Category", dataType: "string" },
    { key: "base_tariff", label: "Base Tariff", dataType: "decimal" },
    { key: "max_adults", label: "Max Adults", dataType: "integer" },
    { key: "max_children", label: "Max Children", dataType: "integer" },
    { key: "number_of_rooms", label: "Room Count", dataType: "integer" },
    { key: "gst_percent", label: "GST Rate (%)", dataType: "decimal" }
  ]
});

const DETERMINISTIC_ALIASES = new Map([
  ["item name", { targetField: "product_name", dataType: "string" }],
  ["product name", { targetField: "product_name", dataType: "string" }],
  ["product title", { targetField: "product_name", dataType: "string" }],
  ["title", { targetField: "product_name", dataType: "string" }],
  ["item title", { targetField: "product_name", dataType: "string" }],
  ["product code", { targetField: "product_code", dataType: "string" }],
  ["item code", { targetField: "product_code", dataType: "string" }],
  ["article no", { targetField: "variant_sku", dataType: "string" }],
  ["article number", { targetField: "variant_sku", dataType: "string" }],
  ["sku", { targetField: "variant_sku", dataType: "string" }],
  ["variant sku", { targetField: "variant_sku", dataType: "string" }],
  ["sku code", { targetField: "variant_sku", dataType: "string" }],
  ["barcode", { targetField: "barcode", dataType: "string" }],
  ["ean", { targetField: "barcode", dataType: "string" }],
  ["upc", { targetField: "barcode", dataType: "string" }],
  ["category", { targetField: "category_name", dataType: "string" }],
  ["category name", { targetField: "category_name", dataType: "string" }],
  ["category code", { targetField: "category_code", dataType: "string" }],
  ["brand", { targetField: "brand", dataType: "string" }],
  ["description", { targetField: "description", dataType: "string" }],
  ["unit", { targetField: "unit_of_measurement", dataType: "string" }],
  ["uom", { targetField: "unit_of_measurement", dataType: "string" }],
  ["unit of measurement", { targetField: "unit_of_measurement", dataType: "string" }],
  ["selling rate", { targetField: "selling_price", dataType: "decimal" }],
  ["selling price", { targetField: "selling_price", dataType: "decimal" }],
  ["sale price", { targetField: "selling_price", dataType: "decimal" }],
  ["retail price", { targetField: "selling_price", dataType: "decimal" }],
  ["base price", { targetField: "selling_price", dataType: "decimal" }],
  ["purchase cost", { targetField: "purchase_cost", dataType: "decimal" }],
  ["cost price", { targetField: "purchase_cost", dataType: "decimal" }],
  ["buying price", { targetField: "purchase_cost", dataType: "decimal" }],
  ["cogs", { targetField: "purchase_cost", dataType: "decimal" }],
  ["wholesale price", { targetField: "wholesale_price", dataType: "decimal" }],
  ["mrp", { targetField: "mrp_price", dataType: "decimal" }],
  ["mrp price", { targetField: "mrp_price", dataType: "decimal" }],
  ["gst", { targetField: "gst_percent", dataType: "decimal" }],
  ["gst %", { targetField: "gst_percent", dataType: "decimal" }],
  ["gst percent", { targetField: "gst_percent", dataType: "decimal" }],
  ["tax rate", { targetField: "gst_percent", dataType: "decimal" }],
  ["hsn", { targetField: "hsn_sac_code", dataType: "string" }],
  ["hsn code", { targetField: "hsn_sac_code", dataType: "string" }],
  ["hsn sac code", { targetField: "hsn_sac_code", dataType: "string" }],
  ["qty", { targetField: "opening_quantity", dataType: "integer" }],
  ["quantity", { targetField: "opening_quantity", dataType: "integer" }],
  ["stock", { targetField: "opening_quantity", dataType: "integer" }],
  ["opening quantity", { targetField: "opening_quantity", dataType: "integer" }],
  ["opening stock", { targetField: "opening_quantity", dataType: "integer" }],
  ["warehouse", { targetField: "warehouse_code", dataType: "string" }],
  ["warehouse code", { targetField: "warehouse_code", dataType: "string" }],
  ["unit cost", { targetField: "unit_cost", dataType: "decimal" }],
  ["reorder level", { targetField: "reorder_level", dataType: "integer" }],
  ["image", { targetField: "image_url", dataType: "url" }],
  ["image url", { targetField: "image_url", dataType: "url" }],
  ["photo url", { targetField: "image_url", dataType: "url" }],
  ["weight", { targetField: "weight_grams", dataType: "decimal" }],
  ["weight grams", { targetField: "weight_grams", dataType: "decimal" }],
  ["effective date", { targetField: "effective_date", dataType: "date" }],
  ["expiry date", { targetField: "expiry_date", dataType: "date" }],
  ["adjustment reason", { targetField: "adjustment_reason", dataType: "string" }],
  ["color", { targetField: "variant_attribute", attributeKey: "Color", dataType: "string" }],
  ["colour", { targetField: "variant_attribute", attributeKey: "Color", dataType: "string" }],
  ["size", { targetField: "variant_attribute", attributeKey: "Size", dataType: "string" }],
  ["material", { targetField: "variant_attribute", attributeKey: "Material", dataType: "string" }]
]);

const AMBIGUOUS_HEADERS = new Map([
  ["price", ["selling_price", "purchase_cost", "wholesale_price", "mrp_price"]],
  ["rate", ["selling_price", "purchase_cost", "wholesale_price", "base_tariff"]],
  ["amount", ["selling_price", "purchase_cost", "mrp_price"]]
]);

function normalizeHeaderKey(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9%\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseJsonSafe(raw, fallback = []) {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw;
  try { return JSON.parse(raw); } catch (_) { return fallback; }
}

/**
 * Generates deterministic mapping suggestions across parsed sheets, checking saved reusable templates first.
 */
export function buildSuggestedMappings({
  tenantId,
  setupSessionId,
  businessDomain = "RETAIL_ECOM",
  sheets = {}
} = {}) {
  const tid = Number(tenantId);
  const reusableTemplates = db.prepare(`
    SELECT * FROM business_import_mappings
    WHERE (tenant_id = ? OR tenant_id IS NULL)
      AND business_domain = ?
      AND schema_version = ?
      AND is_reusable = 1
    ORDER BY tenant_id DESC, id DESC
  `).all(tid, String(businessDomain).toUpperCase(), CURRENT_SCHEMA_VERSION);

  const mappedSheets = {};

  for (const [sheetName, sheet] of Object.entries(sheets)) {
    if (String(sheetName).toUpperCase() === "README") continue;
    const headers = Array.isArray(sheet.headers) ? sheet.headers : [];

    // Check reusable template match on header intersection
    const matchingTpl = reusableTemplates.find((tpl) => {
      if (tpl.sheet_name && tpl.sheet_name.toLowerCase() === sheetName.toLowerCase()) return true;
      try {
        const parsedHeaders = parseJsonSafe(tpl.source_headers_json, []);
        const tplHeaders = Array.isArray(parsedHeaders) ? parsedHeaders.map((h) => normalizeHeaderKey(h)) : [];
        const incomingNorm = headers.map((h) => normalizeHeaderKey(h));
        const overlap = incomingNorm.filter((h) => tplHeaders.includes(h));
        return overlap.length >= Math.min(2, incomingNorm.length);
      } catch (_) {
        return false;
      }
    });

    const parsedTplRules = matchingTpl ? parseJsonSafe(matchingTpl.mapping_rules_json, []) : [];
    const tplRules = Array.isArray(parsedTplRules) ? parsedTplRules : [];

    const rules = headers.map((rawCol) => {
      const norm = normalizeHeaderKey(rawCol);
      const snake = norm.replace(/\s+/g, "_");

      // 1. Saved reusable template rule
      const savedRule = tplRules.find((r) => normalizeHeaderKey(r.sourceCol) === norm);
      if (savedRule) {
        return {
          ...savedRule,
          sourceCol: rawCol,
          mappingOrigin: "TEMPLATE",
          templateId: matchingTpl.id,
          confirmed: true
        };
      }

      // 2. Ambiguity detection for transactional financial headers like bare "Price" or "Rate"
      if (AMBIGUOUS_HEADERS.has(norm)) {
        return {
          sourceCol: rawCol,
          targetField: null,
          ambiguousOptions: AMBIGUOUS_HEADERS.get(norm),
          dataType: "decimal",
          defaultValue: null,
          attributeKey: null,
          mappingOrigin: "AMBIGUOUS_REVIEW_REQUIRED",
          confirmed: false,
          requiresConfirmation: true,
          warning: `Header '${rawCol}' is ambiguous (${AMBIGUOUS_HEADERS.get(norm).join(" / ")}). Administrator confirmation is required.`
        };
      }

      // 3. Deterministic exact/alias dictionary
      const exactMatch = DETERMINISTIC_ALIASES.get(norm) || DETERMINISTIC_ALIASES.get(snake.replace(/_/g, " "));
      if (exactMatch) {
        return {
          sourceCol: rawCol,
          targetField: exactMatch.targetField,
          attributeKey: exactMatch.attributeKey || null,
          dataType: exactMatch.dataType,
          defaultValue: null,
          mappingOrigin: "DETERMINISTIC",
          confirmed: true,
          requiresConfirmation: false
        };
      }

      // 4. Direct canonical schema column match (e.g. store_code, product_code, variant_sku)
      return {
        sourceCol: rawCol,
        targetField: snake,
        attributeKey: null,
        dataType: "string",
        defaultValue: null,
        mappingOrigin: "DETERMINISTIC_DIRECT",
        confirmed: false,
        requiresConfirmation: false
      };
    });

    mappedSheets[sheetName] = {
      sheetName,
      headers,
      rowCount: sheet.rowCount || 0,
      rules,
      appliedTemplateId: matchingTpl?.id || null
    };
  }

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    businessDomain: String(businessDomain).toUpperCase(),
    availableTargets: STANDARD_TARGETS[businessDomain] || STANDARD_TARGETS.RETAIL_ECOM,
    mappedSheets,
    setupSessionId
  };
}

/**
 * Persists confirmed column mappings for a setup session and optionally saves a reusable mapping template.
 */
export function saveConfirmedMappings({
  tenantId,
  setupSessionId,
  businessDomain = "RETAIL_ECOM",
  mappedSheets = {},
  saveAsReusableTemplate = false,
  templateName = null,
  actorUserId = "admin"
} = {}) {
  const tid = Number(tenantId);
  const sid = Number(setupSessionId);
  const savedRecords = [];

  for (const [sheetName, sheetConfig] of Object.entries(mappedSheets)) {
    const rules = Array.isArray(sheetConfig?.rules) ? sheetConfig.rules : [];
    const headers = Array.isArray(sheetConfig?.headers)
      ? sheetConfig.headers
      : rules.map((r) => r.sourceCol);

    const ins = db.prepare(`
      INSERT INTO business_import_mappings (
        tenant_id, setup_session_id, schema_version, template_name, business_domain,
        sheet_name, source_headers_json, mapping_rules_json, is_reusable, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      tid,
      sid,
      CURRENT_SCHEMA_VERSION,
      saveAsReusableTemplate ? (templateName || `${businessDomain} — ${sheetName}`) : null,
      String(businessDomain).toUpperCase(),
      sheetName,
      JSON.stringify(headers),
      JSON.stringify(rules),
      saveAsReusableTemplate ? 1 : 0,
      String(actorUserId || "admin")
    );
    savedRecords.push(db.prepare("SELECT * FROM business_import_mappings WHERE id = ?").get(ins.lastInsertRowid));
  }

  return savedRecords;
}

export function getLatestMappingsForSession(tenantId, setupSessionId) {
  const rows = db.prepare(`
    SELECT * FROM business_import_mappings
    WHERE tenant_id = ? AND setup_session_id = ?
    ORDER BY id DESC
  `).all(Number(tenantId), Number(setupSessionId));

  const bySheet = {};
  for (const row of rows) {
    if (!row.sheet_name || bySheet[row.sheet_name]) continue;
    const rules = parseJsonSafe(row.mapping_rules_json, []);
    const headers = parseJsonSafe(row.source_headers_json, []);
    bySheet[row.sheet_name] = {
      id: row.id,
      sheetName: row.sheet_name,
      schemaVersion: row.schema_version,
      templateName: row.template_name,
      isReusable: Boolean(row.is_reusable),
      headers,
      rules
    };
  }
  return bySheet;
}

export default {
  CURRENT_SCHEMA_VERSION,
  STANDARD_TARGETS,
  buildSuggestedMappings,
  saveConfirmedMappings,
  getLatestMappingsForSession
};
