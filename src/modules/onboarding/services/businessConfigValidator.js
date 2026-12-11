/**
 * Business Configuration & Spreadsheet Validation Engine
 * Normalizes multi-sheet templates and custom mapped merchant workbooks,
 * enforces domain/reference/financial/date/URL rules, persists row-level errors,
 * and computes Atomic vs Partial eligibility safely.
 */
import {
  db,
  parseExplicitDate,
  neutralizeFormulaText
} from "../../../shared/index.js";
import { getLatestSpreadsheetSource } from "./spreadsheetImportService.js";
import { getLatestMappingsForSession, buildSuggestedMappings } from "./spreadsheetMappingService.js";
import { assertSessionOwnership, transitionSetupState, SETUP_STATES } from "./setupSessionService.js";

const VALID_CURRENCIES = new Set(["INR", "USD", "EUR", "GBP", "AED", "SGD", "AUD"]);
const VALID_GST_RATES = new Set([0, 3, 5, 12, 18, 28]);

function isValidImageUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return true;
  if (s.startsWith("/uploads/")) return true;
  try {
    const u = new URL(s);
    if (!["https:", "http:"].includes(u.protocol)) return false;
    const host = (u.hostname || "").toLowerCase();
    if (["localhost", "127.0.0.1", "::1", "169.254.169.254"].includes(host)) return false;
    return true;
  } catch (_) {
    return false;
  }
}

function parseBooleanCell(raw, fallback = null) {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return fallback;
  if (["true", "1", "yes", "y", "active"].includes(s)) return true;
  if (["false", "0", "no", "n", "inactive"].includes(s)) return false;
  return null;
}

function parseNonNegativeDecimal(raw, { required = false } = {}) {
  const str = String(raw ?? "").trim();
  if (!str) {
    return required
      ? { valid: false, errorCode: "REQUIRED_FIELD_MISSING", reason: "Required amount is missing." }
      : { valid: true, value: null };
  }
  const clean = str.replace(/[₹$,\s]/g, "");
  if (!/^-?\d+(?:\.\d{1,4})?$/.test(clean)) {
    return { valid: false, errorCode: "INVALID_DECIMAL", reason: `Invalid decimal number '${str}'.` };
  }
  const num = Number(clean);
  if (!Number.isFinite(num) || num < 0) {
    return { valid: false, errorCode: "INVALID_DECIMAL", reason: `Amount must be a non-negative number (received '${str}').` };
  }
  return { valid: true, value: Math.round(num * 100) / 100 };
}

function parseNonNegativeInt(raw, { required = false } = {}) {
  const str = String(raw ?? "").trim();
  if (!str) {
    return required
      ? { valid: false, errorCode: "REQUIRED_FIELD_MISSING", reason: "Required quantity is missing." }
      : { valid: true, value: null };
  }
  const clean = str.replace(/,/g, "");
  if (!/^-?\d+$/.test(clean)) {
    return { valid: false, errorCode: "INVALID_QUANTITY", reason: `Quantity must be a whole integer (received '${str}').` };
  }
  const num = Number(clean);
  if (!Number.isInteger(num) || num < 0) {
    return { valid: false, errorCode: "INVALID_QUANTITY", reason: `Quantity must be a non-negative integer (received '${str}').` };
  }
  return { valid: true, value: num };
}

function applyRowMapping(rawData, rules = []) {
  const mapped = { attributes: {} };
  const activeRules = Array.isArray(rules) && rules.length > 0 ? rules : null;

  if (!activeRules) {
    for (const [k, v] of Object.entries(rawData || {})) {
      const cleanKey = String(k || "").toLowerCase().trim().replace(/\s+/g, "_");
      mapped[cleanKey] = String(v ?? "").trim();
    }
    return mapped;
  }

  for (const r of activeRules) {
    if (!r || !r.targetField || r.targetField === "IGNORE" || r.ignored) continue;
    const rawVal = rawData?.[r.sourceCol];
    const effective = (rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== "")
      ? String(rawVal).trim()
      : (r.defaultValue !== undefined && r.defaultValue !== null ? String(r.defaultValue) : "");

    if (r.targetField === "variant_attribute") {
      const attrKey = String(r.attributeKey || r.sourceCol || "").trim();
      if (attrKey && effective !== "") mapped.attributes[attrKey] = effective;
    } else {
      mapped[r.targetField] = effective;
    }
  }
  return mapped;
}

/**
 * Validates all parsed workbook sheets or manual/website payloads for a setup session.
 * Persists itemized rows in `business_import_errors` and builds normalized dataset for conflict review & apply.
 */
export function validateSetupConfiguration({
  customerId,
  setupId,
  importMode = "ATOMIC",
  operationMode = "CREATE_STORE",
  strictCategoryRef = false,
  strictWarehouseRef = true,
  declaredDateFormat = "YYYY-MM-DD",
  actorUser = null
} = {}) {
  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;

  const latestJob = db.prepare(`
    SELECT * FROM business_import_jobs
    WHERE tenant_id = ? AND setup_session_id = ?
    ORDER BY id DESC LIMIT 1
  `).get(tid, sid);
  const importJobId = latestJob?.id || null;

  // Clear previous transient validation errors for this session (keep formula violations from parse)
  db.prepare(`
    DELETE FROM business_import_errors
    WHERE tenant_id = ? AND setup_session_id = ? AND error_code != 'FORMULA_NOT_ALLOWED'
  `).run(tid, sid);

  const errors = db.prepare(`
    SELECT * FROM business_import_errors WHERE tenant_id = ? AND setup_session_id = ?
  `).all(tid, sid);

  const addError = ({ sheetName, rowNumber, columnName, severity = "BLOCKING_ERROR", errorCode, explanation, rawValue }) => {
    const ins = db.prepare(`
      INSERT INTO business_import_errors (
        tenant_id, setup_session_id, import_job_id, sheet_name, \`row_number\`, column_name,
        severity, error_code, explanation, raw_value_preview
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      tid,
      sid,
      importJobId,
      String(sheetName || "Workbook").slice(0, 90),
      Number(rowNumber || 0),
      columnName ? String(columnName).slice(0, 120) : null,
      severity,
      String(errorCode || "VALIDATION_ERROR").slice(0, 64),
      String(explanation || "Validation error"),
      rawValue !== undefined && rawValue !== null ? neutralizeFormulaText(String(rawValue).slice(0, 200)) : null
    );
    const created = db.prepare("SELECT * FROM business_import_errors WHERE id = ?").get(ins.lastInsertRowid);
    errors.push(created);
    return created;
  };

  const source = getLatestSpreadsheetSource(tid, sid);
  const savedMappings = getLatestMappingsForSession(tid, sid);

  const normalized = {
    operationMode: String(operationMode || source?.payload?.operationMode || "CREATE_STORE").toUpperCase(),
    importMode: String(importMode || source?.payload?.importMode || "ATOMIC").toUpperCase(),
    store: null,
    categories: [],
    products: [],
    variants: [],
    inventory: [],
    warehouses: [],
    suppliers: [],
    shipping: null,
    policies: [],
    faqs: [],
    rooms: [],
    roomInventory: [],
    ratePlans: [],
    seasonalRates: [],
    propertyImages: [],
    facilities: [],
    property: null,
    menuCategories: [],
    menuItems: [],
    services: [],
    locations: [],
    operatingHours: [],
    delivery: null,
    unsupportedSections: []
  };

  if (source?.payload?.sheets) {
    const sheets = source.payload.sheets;
    const suggested = buildSuggestedMappings({
      tenantId: tid,
      setupSessionId: sid,
      businessDomain: session.business_domain,
      sheets
    });

    // Check unconfirmed ambiguous transactional columns before parsing rows
    for (const [sheetName, sheetObj] of Object.entries(sheets)) {
      if (String(sheetName).toUpperCase() === "README") continue;
      const effectiveRules = savedMappings[sheetName]?.rules || suggested.mappedSheets[sheetName]?.rules || [];
      for (const r of effectiveRules) {
        if (r.requiresConfirmation && !r.confirmed && !r.targetField) {
          addError({
            sheetName,
            rowNumber: 1,
            columnName: r.sourceCol,
            errorCode: "AMBIGUOUS_MAPPING_UNCONFIRMED",
            explanation: `Column '${r.sourceCol}' has an ambiguous financial meaning (${(r.ambiguousOptions || []).join(", ")}). Confirm mapping before importing.`,
            rawValue: r.sourceCol
          });
        }
      }
    }

    const domain = String(session.business_domain || "RETAIL_ECOM").toUpperCase();
    const sheetEntries = Object.entries(sheets).filter(([n]) => n.toUpperCase() !== "README");

    // Check flat merchant single-sheet CSV/XLSX (e.g., "Sheet1" or CSV sheet with product/SKU columns)
    const isStandardHospWorkbook = Boolean(sheets.Property || sheets.RoomTypes || sheets.RatePlans);
    const isStandardRestWorkbook = Boolean(sheets.Restaurant || sheets.MenuItems || sheets.MenuCategories);
    const isStandardServiceWorkbook = Boolean(sheets.Business || sheets.Services || sheets.ServiceCategories);
    const isStandardEcomWorkbook = Boolean(sheets.Products || sheets.Store || sheets.Inventory || (sheets.Variants && !isStandardRestWorkbook && !isStandardHospWorkbook && !isStandardServiceWorkbook));

    if (domain === "HOSPITALITY" && isStandardEcomWorkbook && !isStandardHospWorkbook) {
      addError({
        sheetName: "Workbook",
        rowNumber: 1,
        columnName: "Sheets",
        errorCode: "DOMAIN_MISMATCH",
        explanation: `Selected setup domain is '${domain}', but uploaded workbook contains E-Commerce Store sheets (Products/Variants). Switch domain or upload Hospitality template.`
      });
    } else if ((domain === "RETAIL_ECOM" || domain === "B2B_WHOLESALE") && isStandardHospWorkbook && !isStandardEcomWorkbook) {
      addError({
        sheetName: "Workbook",
        rowNumber: 1,
        columnName: "Sheets",
        errorCode: "DOMAIN_MISMATCH",
        explanation: `Selected setup domain is '${domain}', but uploaded workbook contains Hospitality sheets (Property/RoomTypes).`
      });
    }

    if ((domain === "RETAIL_ECOM" || domain === "B2B_WHOLESALE") && !isStandardEcomWorkbook && sheetEntries.length >= 1) {
      // Flat merchant spreadsheet normalization (Item Name | Article No | Category | Selling Rate | Quantity | Color | Size)
      const [sheetName, sheetObj] = sheetEntries[0];
      const rules = savedMappings[sheetName]?.rules || suggested.mappedSheets[sheetName]?.rules || [];
      const seenProductCodes = new Set();
      const seenSkus = new Set();
      const seenCatNames = new Set();

      // Verify required mapped targets exist
      const targetSet = new Set(rules.map((r) => r.targetField).filter(Boolean));
      if (!targetSet.has("product_name")) {
        addError({
          sheetName,
          rowNumber: 1,
          columnName: "product_name",
          errorCode: "REQUIRED_COLUMN_MISSING",
          explanation: "Required product name column (or alias like 'Item Name' / 'Title') is missing from mapping."
        });
      }

      for (const rowWrap of sheetObj.rows) {
        const rn = rowWrap.__rowNumber;
        const m = applyRowMapping(rowWrap.data, rules);
        if (m.tenant_id && Number(m.tenant_id) !== tid) {
          addError({ sheetName, rowNumber: rn, columnName: "tenant_id", errorCode: "CROSS_TENANT_REFERENCE", explanation: `Row references foreign tenant_id '${m.tenant_id}'.`, rawValue: m.tenant_id });
          continue;
        }
        const prodName = String(m.product_name || "").trim();
        const sku = String(m.variant_sku || m.product_code || "").trim();
        const prodCode = String(m.product_code || sku || "").trim();
        if (!prodName) {
          addError({ sheetName, rowNumber: rn, columnName: "product_name", errorCode: "REQUIRED_FIELD_MISSING", explanation: "Product name is required." });
          continue;
        }
        const sp = parseNonNegativeDecimal(m.selling_price, { required: true });
        if (!sp.valid) {
          addError({ sheetName, rowNumber: rn, columnName: "Selling Price", errorCode: sp.errorCode, explanation: sp.reason, rawValue: m.selling_price });
        }
        const costCheck = parseNonNegativeDecimal(m.purchase_cost ?? m.unit_cost, { required: false });
        if (!costCheck.valid) {
          addError({ sheetName, rowNumber: rn, columnName: "Purchase Cost", errorCode: costCheck.errorCode, explanation: costCheck.reason, rawValue: m.purchase_cost });
        }
        const qtyCheck = parseNonNegativeInt(m.opening_quantity, { required: false });
        if (!qtyCheck.valid) {
          addError({ sheetName, rowNumber: rn, columnName: "Quantity", errorCode: qtyCheck.errorCode, explanation: qtyCheck.reason, rawValue: m.opening_quantity });
        }
        if (sku) {
          if (seenSkus.has(sku.toUpperCase())) {
            addError({ sheetName, rowNumber: rn, columnName: "SKU", errorCode: "DUPLICATE_SKU", explanation: `Duplicate SKU '${sku}' detected within workbook.`, rawValue: sku });
          }
          seenSkus.add(sku.toUpperCase());
        }
        const catName = String(m.category_name || "").trim();
        if (catName && !seenCatNames.has(catName.toLowerCase())) {
          seenCatNames.add(catName.toLowerCase());
          normalized.categories.push({ category_code: `CAT-${seenCatNames.size}`, category_name: catName, is_active: true, __rowNumber: rn });
        }

        const rowInvalid = !sp.valid || !costCheck.valid || !qtyCheck.valid || (sku && normalized.variants.some((v) => v.sku.toUpperCase() === sku.toUpperCase()));
        if (!seenProductCodes.has(prodCode.toUpperCase())) {
          seenProductCodes.add(prodCode.toUpperCase());
          normalized.products.push({
            product_code: prodCode || `PRD-${rn}`,
            product_name: prodName,
            category_name: catName || null,
            brand: m.brand || null,
            description: m.description || null,
            unit_of_measurement: m.unit_of_measurement || "pcs",
            gst_percent: m.gst_percent ? Number(m.gst_percent) : 0,
            hsn_sac_code: m.hsn_sac_code || null,
            selling_price: sp.valid ? sp.value : null,
            purchase_cost: costCheck.valid ? (costCheck.value ?? 0) : 0,
            image_url: m.image_url || null,
            active_status: true,
            __rowNumber: rn,
            __valid: !rowInvalid
          });
        }
        const attrValues = { ...(m.attributes || {}) };
        normalized.variants.push({
          product_code: prodCode || `PRD-${rn}`,
          sku: sku || `SKU-${rn}`,
          barcode: m.barcode || null,
          variant_title: Object.values(attrValues).filter(Boolean).join(" / ") || m.variant_title || "Standard",
          options: attrValues,
          selling_price: sp.valid ? sp.value : null,
          cost_price: costCheck.valid ? (costCheck.value ?? 0) : 0,
          wholesale_price: m.wholesale_price ? Number(m.wholesale_price) : null,
          mrp_price: m.mrp_price ? Number(m.mrp_price) : null,
          reorder_level: m.reorder_level ? Number(m.reorder_level) : 5,
          __rowNumber: rn,
          __valid: !rowInvalid
        });
        if (qtyCheck.valid && qtyCheck.value !== null && qtyCheck.value > 0) {
          normalized.inventory.push({
            sku: sku || `SKU-${rn}`,
            warehouse_code: m.warehouse_code || "WH-MAIN",
            opening_quantity: qtyCheck.value,
            unit_cost: costCheck.valid ? (costCheck.value ?? 0) : 0,
            adjustment_reason: m.adjustment_reason || null,
            __rowNumber: rn,
            __valid: !rowInvalid
          });
        }
      }
    } else if (isStandardEcomWorkbook) {
      // Standard Template A Multi-Sheet Validation
      if (sheets.Store?.rows?.length) {
        const sRow = applyRowMapping(sheets.Store.rows[0].data, savedMappings.Store?.rules);
        if (sRow.currency && !VALID_CURRENCIES.has(String(sRow.currency).toUpperCase())) {
          addError({ sheetName: "Store", rowNumber: sheets.Store.rows[0].__rowNumber, columnName: "currency", errorCode: "INVALID_CURRENCY", explanation: `Unsupported currency '${sRow.currency}'.`, rawValue: sRow.currency });
        }
        if (!sRow.store_name) {
          addError({ sheetName: "Store", rowNumber: sheets.Store.rows[0].__rowNumber, columnName: "store_name", errorCode: "REQUIRED_FIELD_MISSING", explanation: "Store name is required." });
        }
        normalized.store = {
          store_code: sRow.store_code || "STR-MAIN",
          store_name: sRow.store_name || null,
          business_category: sRow.business_category || null,
          description: sRow.description || null,
          phone: sRow.phone || null,
          email: sRow.email || null,
          website: sRow.website || null,
          address: sRow.address || null,
          city: sRow.city || null,
          state: sRow.state || null,
          postal_code: sRow.postal_code || null,
          country: sRow.country || "India",
          currency: sRow.currency ? String(sRow.currency).toUpperCase() : "INR",
          timezone: sRow.timezone || "Asia/Kolkata",
          tax_inclusive_default: parseBooleanCell(sRow.tax_inclusive_default, false) ?? false
        };
      }

      const categoryCodeSet = new Set();
      for (const rWrap of sheets.Categories?.rows || []) {
        const rn = rWrap.__rowNumber;
        const c = applyRowMapping(rWrap.data, savedMappings.Categories?.rules);
        if (!c.category_name) {
          addError({ sheetName: "Categories", rowNumber: rn, columnName: "category_name", errorCode: "REQUIRED_FIELD_MISSING", explanation: "Category name is required." });
          continue;
        }
        const code = c.category_code || c.category_name.toUpperCase().replace(/[^A-Z0-9]+/g, "-");
        categoryCodeSet.add(code.toUpperCase());
        normalized.categories.push({
          category_code: code,
          category_name: c.category_name,
          parent_category_code: c.parent_category_code || null,
          description: c.description || null,
          sort_order: Number(c.sort_order || 0),
          is_active: parseBooleanCell(c.is_active, true) ?? true
        });
      }
      // Include existing live categories as valid references
      const existingCats = db.prepare("SELECT name, slug FROM catalog_categories WHERE tenant_id = ?").all(tid);
      existingCats.forEach((ec) => categoryCodeSet.add(String(ec.slug || ec.name).toUpperCase()));

      const productCodeMap = new Map();
      const invalidProductCodes = new Set();
      for (const rWrap of sheets.Products?.rows || []) {
        const rn = rWrap.__rowNumber;
        const p = applyRowMapping(rWrap.data, savedMappings.Products?.rules);
        if (p.tenant_id && Number(p.tenant_id) !== tid) {
          addError({ sheetName: "Products", rowNumber: rn, columnName: "tenant_id", errorCode: "CROSS_TENANT_REFERENCE", explanation: `Cross-tenant reference '${p.tenant_id}' rejected.`, rawValue: p.tenant_id });
          continue;
        }
        const pCode = String(p.product_code || "").trim();
        const pName = String(p.product_name || "").trim();
        let rowValid = true;
        if (!pCode) {
          addError({ sheetName: "Products", rowNumber: rn, columnName: "product_code", errorCode: "REQUIRED_FIELD_MISSING", explanation: "product_code is required." });
          rowValid = false;
        } else if (productCodeMap.has(pCode.toUpperCase())) {
          addError({ sheetName: "Products", rowNumber: rn, columnName: "product_code", errorCode: "DUPLICATE_PRODUCT_CODE", explanation: `Duplicate product_code '${pCode}' found in Products sheet.`, rawValue: pCode });
          rowValid = false;
        }
        if (!pName) {
          addError({ sheetName: "Products", rowNumber: rn, columnName: "product_name", errorCode: "REQUIRED_FIELD_MISSING", explanation: "product_name is required." });
          rowValid = false;
        }
        if (p.category_code && (strictCategoryRef || sheets.Categories?.rows?.length > 0)) {
          if (!categoryCodeSet.has(String(p.category_code).trim().toUpperCase())) {
            addError({ sheetName: "Products", rowNumber: rn, columnName: "category_code", errorCode: "MISSING_CATEGORY_REFERENCE", explanation: `Category '${p.category_code}' does not exist in Categories sheet or store.`, rawValue: p.category_code });
            rowValid = false;
          }
        }
        const gst = p.gst_percent !== undefined && p.gst_percent !== "" ? Number(p.gst_percent) : 0;
        if (Number.isNaN(gst) || gst < 0 || gst > 28 || (p.gst_percent !== undefined && p.gst_percent !== "" && !VALID_GST_RATES.has(gst))) {
          addError({ sheetName: "Products", rowNumber: rn, columnName: "gst_percent", errorCode: "INVALID_TAX_RATE", explanation: `Invalid GST rate '${p.gst_percent}'. Must be 0, 3, 5, 12, 18, or 28.`, rawValue: p.gst_percent });
          rowValid = false;
        }
        if (!rowValid && pCode) invalidProductCodes.add(pCode.toUpperCase());
        if (pCode) productCodeMap.set(pCode.toUpperCase(), { valid: rowValid });
        normalized.products.push({
          product_code: pCode,
          product_name: pName,
          category_code: p.category_code || null,
          brand: p.brand || null,
          description: p.description || null,
          product_type: p.product_type || "PHYSICAL",
          unit_of_measurement: p.unit_of_measurement || "pcs",
          gst_percent: Number.isFinite(gst) ? gst : 0,
          hsn_sac_code: p.hsn_sac_code || null,
          inventory_tracking: p.inventory_tracking || "UNIT_STOCK",
          active_status: parseBooleanCell(p.active_status, true) ?? true,
          __rowNumber: rn,
          __valid: rowValid
        });
      }

      const skuMap = new Map();
      const invalidSkus = new Set();
      const optionSignatureSet = new Set();
      for (const rWrap of sheets.Variants?.rows || []) {
        const rn = rWrap.__rowNumber;
        const v = applyRowMapping(rWrap.data, savedMappings.Variants?.rules);
        const pCode = String(v.product_code || "").trim();
        const sku = String(v.variant_sku || "").trim();
        let rowValid = true;

        if (!pCode || !productCodeMap.has(pCode.toUpperCase())) {
          addError({ sheetName: "Variants", rowNumber: rn, columnName: "product_code", errorCode: "MISSING_PRODUCT_REFERENCE", explanation: `Variant references unknown parent product_code '${pCode}'.`, rawValue: pCode });
          rowValid = false;
        } else if (invalidProductCodes.has(pCode.toUpperCase())) {
          addError({ sheetName: "Variants", rowNumber: rn, columnName: "product_code", errorCode: "PARENT_PRODUCT_INVALID", explanation: `Variant blocked because parent product '${pCode}' has validation errors.`, rawValue: pCode });
          rowValid = false;
        }
        if (!sku) {
          addError({ sheetName: "Variants", rowNumber: rn, columnName: "variant_sku", errorCode: "REQUIRED_FIELD_MISSING", explanation: "variant_sku is required." });
          rowValid = false;
        } else if (skuMap.has(sku.toUpperCase())) {
          addError({ sheetName: "Variants", rowNumber: rn, columnName: "variant_sku", errorCode: "DUPLICATE_SKU", explanation: `Duplicate SKU '${sku}' in Variants sheet.`, rawValue: sku });
          rowValid = false;
        }

        const sp = parseNonNegativeDecimal(v.selling_price, { required: true });
        if (!sp.valid) {
          addError({ sheetName: "Variants", rowNumber: rn, columnName: "Selling Price", errorCode: sp.errorCode, explanation: sp.reason, rawValue: v.selling_price });
          rowValid = false;
        }
        const costCheck = parseNonNegativeDecimal(v.purchase_cost, { required: false });
        if (!costCheck.valid) {
          addError({ sheetName: "Variants", rowNumber: rn, columnName: "Purchase Cost", errorCode: costCheck.errorCode, explanation: costCheck.reason, rawValue: v.purchase_cost });
          rowValid = false;
        }
        const wpCheck = parseNonNegativeDecimal(v.wholesale_price, { required: false });
        if (!wpCheck.valid) {
          addError({ sheetName: "Variants", rowNumber: rn, columnName: "Wholesale Price", errorCode: wpCheck.errorCode, explanation: wpCheck.reason, rawValue: v.wholesale_price });
          rowValid = false;
        }

        let extraOpts = {};
        if (v.variant_attributes_json) {
          try { extraOpts = JSON.parse(v.variant_attributes_json); } catch (_) {}
        }
        const options = {
          ...(v.size ? { Size: v.size } : {}),
          ...(v.color ? { Color: v.color } : {}),
          ...(v.material ? { Material: v.material } : {}),
          ...(v.attributes || {}),
          ...extraOpts
        };
        const comboKey = `${pCode.toUpperCase()}::${JSON.stringify(Object.entries(options).sort())}`;
        if (Object.keys(options).length > 0 && optionSignatureSet.has(comboKey)) {
          addError({ sheetName: "Variants", rowNumber: rn, columnName: "variant_attributes_json", errorCode: "UNSUPPORTED_VARIANT_COMBINATION", explanation: `Duplicate attribute combination for product '${pCode}'.` });
          rowValid = false;
        }
        if (Object.keys(options).length > 0) optionSignatureSet.add(comboKey);

        if (!rowValid && sku) invalidSkus.add(sku.toUpperCase());
        if (sku) skuMap.set(sku.toUpperCase(), { valid: rowValid, product_code: pCode });
        normalized.variants.push({
          product_code: pCode,
          sku,
          barcode: v.barcode || null,
          variant_title: v.variant_title || Object.values(options).filter(Boolean).join(" / ") || "Standard",
          options,
          weight_grams: Number(v.weight_grams || 0),
          cost_price: costCheck.valid ? (costCheck.value ?? 0) : 0,
          selling_price: sp.valid ? sp.value : null,
          wholesale_price: wpCheck.valid ? wpCheck.value : null,
          mrp_price: v.mrp_price ? Number(v.mrp_price) : null,
          reorder_level: v.reorder_level ? Number(v.reorder_level) : 5,
          __rowNumber: rn,
          __valid: rowValid
        });
      }

      // ProductImages URL checks
      const imgByProdOrSku = new Map();
      for (const rWrap of sheets.ProductImages?.rows || []) {
        const rn = rWrap.__rowNumber;
        const img = applyRowMapping(rWrap.data, savedMappings.ProductImages?.rules);
        if (img.image_url && !isValidImageUrl(img.image_url)) {
          addError({ sheetName: "ProductImages", rowNumber: rn, columnName: "image_url", errorCode: "INVALID_IMAGE_URL", explanation: `Unsafe or malformed image URL '${img.image_url}'.`, rawValue: img.image_url });
          continue;
        }
        const key = (img.variant_sku || img.product_code || "").toUpperCase();
        if (key && img.image_url) {
          const list = imgByProdOrSku.get(key) || [];
          list.push(img.image_url);
          imgByProdOrSku.set(key, list);
        }
      }
      normalized.imagesByKey = Object.fromEntries(imgByProdOrSku.entries());

      // Warehouses validation
      const warehouseSet = new Set();
      for (const rWrap of sheets.Warehouses?.rows || []) {
        const rn = rWrap.__rowNumber;
        const w = applyRowMapping(rWrap.data, savedMappings.Warehouses?.rules);
        if (!w.warehouse_code || !w.warehouse_name) {
          addError({ sheetName: "Warehouses", rowNumber: rn, columnName: "warehouse_code", errorCode: "REQUIRED_FIELD_MISSING", explanation: "warehouse_code and warehouse_name are required." });
          continue;
        }
        warehouseSet.add(String(w.warehouse_code).trim().toUpperCase());
        normalized.warehouses.push({
          warehouse_code: String(w.warehouse_code).trim(),
          warehouse_name: String(w.warehouse_name).trim(),
          state_code: w.state_code || "MH",
          city: w.city || null,
          is_default: parseBooleanCell(w.is_default, false) ?? false,
          is_active: parseBooleanCell(w.is_active, true) ?? true
        });
      }
      const liveWarehouses = db.prepare("SELECT code FROM ecom_warehouses WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").all(tid);
      liveWarehouses.forEach((lw) => warehouseSet.add(String(lw.code).toUpperCase()));
      if (warehouseSet.size === 0 && !sheets.Warehouses?.rows?.length) {
        warehouseSet.add("WH-MAIN");
      }

      // Inventory validation
      const isAdjustmentOp = normalized.operationMode === "STOCK_ADJUSTMENT";
      for (const rWrap of sheets.Inventory?.rows || []) {
        const rn = rWrap.__rowNumber;
        const inv = applyRowMapping(rWrap.data, savedMappings.Inventory?.rules);
        const sku = String(inv.sku || "").trim();
        const whCode = String(inv.warehouse_code || "WH-MAIN").trim();
        let rowValid = true;

        const existingVar = db.prepare("SELECT id FROM ecom_product_variants WHERE tenant_id = ? AND UPPER(sku) = UPPER(?) AND COALESCE(delete_status, 0) = 0 LIMIT 1").get(tid, sku);
        if (!sku || (!skuMap.has(sku.toUpperCase()) && !existingVar)) {
          addError({ sheetName: "Inventory", rowNumber: rn, columnName: "sku", errorCode: "MISSING_SKU_REFERENCE", explanation: `Inventory references unknown SKU '${sku}'.`, rawValue: sku });
          rowValid = false;
        } else if (invalidSkus.has(sku.toUpperCase())) {
          addError({ sheetName: "Inventory", rowNumber: rn, columnName: "sku", errorCode: "PARENT_VARIANT_INVALID", explanation: `Opening inventory blocked because variant '${sku}' failed validation.`, rawValue: sku });
          rowValid = false;
        }
        if (strictWarehouseRef && !warehouseSet.has(whCode.toUpperCase())) {
          addError({ sheetName: "Inventory", rowNumber: rn, columnName: "warehouse_code", errorCode: "MISSING_WAREHOUSE_REFERENCE", explanation: `Warehouse '${whCode}' does not exist in Warehouses sheet or tenant warehouses.`, rawValue: whCode });
          rowValid = false;
        }
        const qtyRes = parseNonNegativeInt(inv.opening_quantity, { required: true });
        if (!qtyRes.valid) {
          addError({ sheetName: "Inventory", rowNumber: rn, columnName: "opening_quantity", errorCode: qtyRes.errorCode, explanation: qtyRes.reason, rawValue: inv.opening_quantity });
          rowValid = false;
        }
        const costRes = parseNonNegativeDecimal(inv.unit_cost, { required: false });
        if (!costRes.valid) {
          addError({ sheetName: "Inventory", rowNumber: rn, columnName: "unit_cost", errorCode: costRes.errorCode, explanation: costRes.reason, rawValue: inv.unit_cost });
          rowValid = false;
        }
        const effDateRes = parseExplicitDate(inv.effective_date, { declaredFormat: declaredDateFormat });
        if (!effDateRes.valid) {
          addError({ sheetName: "Inventory", rowNumber: rn, columnName: "effective_date", errorCode: effDateRes.errorCode, explanation: effDateRes.reason, rawValue: inv.effective_date });
          rowValid = false;
        }
        const expDateRes = parseExplicitDate(inv.expiry_date, { declaredFormat: declaredDateFormat });
        if (!expDateRes.valid) {
          addError({ sheetName: "Inventory", rowNumber: rn, columnName: "expiry_date", errorCode: expDateRes.errorCode, explanation: expDateRes.reason, rawValue: inv.expiry_date });
          rowValid = false;
        }
        if (isAdjustmentOp && !String(inv.adjustment_reason || "").trim()) {
          addError({ sheetName: "Inventory", rowNumber: rn, columnName: "adjustment_reason", errorCode: "MISSING_ADJUSTMENT_REASON", explanation: "Stock adjustment imports require an explicit adjustment_reason." });
          rowValid = false;
        }

        normalized.inventory.push({
          sku,
          warehouse_code: whCode,
          opening_quantity: qtyRes.valid ? qtyRes.value : 0,
          unit_cost: costRes.valid ? (costRes.value ?? null) : null,
          batch_number: inv.batch_number || null,
          expiry_date: expDateRes.valid ? expDateRes.value : null,
          effective_date: effDateRes.valid ? effDateRes.value : null,
          stock_condition: inv.stock_condition || "NEW",
          adjustment_reason: inv.adjustment_reason || null,
          __rowNumber: rn,
          __valid: rowValid
        });
      }

      // Suppliers, Shipping, Policies, FAQs
      for (const rWrap of sheets.Suppliers?.rows || []) {
        const sup = applyRowMapping(rWrap.data, savedMappings.Suppliers?.rules);
        if (!sup.supplier_name) {
          addError({ sheetName: "Suppliers", rowNumber: rWrap.__rowNumber, columnName: "supplier_name", errorCode: "REQUIRED_FIELD_MISSING", explanation: "supplier_name is required." });
          continue;
        }
        normalized.suppliers.push({
          supplier_code: sup.supplier_code || `SUP-${rWrap.__rowNumber}`,
          name: sup.supplier_name,
          contact_name: sup.contact_name || null,
          phone: sup.phone || null,
          email: sup.email || null,
          gstin: sup.gstin || null,
          state_code: sup.state_code || "MH",
          payment_terms_days: Number(sup.payment_terms_days || 30)
        });
      }
      if (sheets.Shipping?.rows?.length) {
        const sh = applyRowMapping(sheets.Shipping.rows[0].data, savedMappings.Shipping?.rules);
        normalized.shipping = {
          flat_shipping_fee: Number(sh.flat_shipping_fee || 0),
          free_shipping_threshold: sh.free_shipping_threshold ? Number(sh.free_shipping_threshold) : null,
          allow_cod: parseBooleanCell(sh.allow_cod, true) ?? true,
          cod_fee: Number(sh.cod_fee || 0),
          cod_max_amount: sh.cod_max_amount ? Number(sh.cod_max_amount) : null,
          allow_store_pickup: parseBooleanCell(sh.allow_store_pickup, true) ?? true
        };
      }
      for (const rWrap of sheets.Policies?.rows || []) {
        const pol = applyRowMapping(rWrap.data, savedMappings.Policies?.rules);
        if (pol.title || pol.content) normalized.policies.push(pol);
      }
      for (const rWrap of sheets.FAQs?.rows || []) {
        const fq = applyRowMapping(rWrap.data, savedMappings.FAQs?.rules);
        if (fq.question && fq.answer) normalized.faqs.push(fq);
      }
    } else if (isStandardHospWorkbook) {
      // Standard Template B Hospitality Validation (reject missing or 0 room base_tariff cleanly!)
      if (sheets.Property?.rows?.length) {
        const pr = applyRowMapping(sheets.Property.rows[0].data, savedMappings.Property?.rules);
        if (!pr.property_name) {
          addError({ sheetName: "Property", rowNumber: sheets.Property.rows[0].__rowNumber, columnName: "property_name", errorCode: "REQUIRED_FIELD_MISSING", explanation: "Property name is required." });
        }
        normalized.property = pr;
      }
      const roomCodeSet = new Set();
      for (const rWrap of sheets.RoomTypes?.rows || []) {
        const rn = rWrap.__rowNumber;
        const rt = applyRowMapping(rWrap.data, savedMappings.RoomTypes?.rules);
        let rowValid = true;
        if (!rt.room_category) {
          addError({ sheetName: "RoomTypes", rowNumber: rn, columnName: "room_category", errorCode: "REQUIRED_FIELD_MISSING", explanation: "room_category is required." });
          rowValid = false;
        }
        const rateRes = parseNonNegativeDecimal(rt.base_tariff, { required: true });
        if (!rateRes.valid || Number(rateRes.value) <= 0) {
          addError({
            sheetName: "RoomTypes",
            rowNumber: rn,
            columnName: "base_tariff",
            errorCode: rateRes.valid ? "INVALID_ROOM_TARIFF" : rateRes.errorCode,
            explanation: "Room base_tariff must be an explicit tariff > 0 (Survya never invents default tariffs).",
            rawValue: rt.base_tariff
          });
          rowValid = false;
        }
        const rCode = String(rt.room_code || rt.room_category || `RM-${rn}`).trim();
        if (roomCodeSet.has(rCode.toUpperCase())) {
          addError({ sheetName: "RoomTypes", rowNumber: rn, columnName: "room_code", errorCode: "DUPLICATE_ROOM_CODE", explanation: `Duplicate room_code '${rCode}'.`, rawValue: rCode });
          rowValid = false;
        }
        roomCodeSet.add(rCode.toUpperCase());
        normalized.rooms.push({
          ...rt,
          room_code: rCode,
          base_tariff: rateRes.valid ? rateRes.value : null,
          max_adults: Number(rt.max_adults || 2),
          max_children: Number(rt.max_children || 1),
          number_of_rooms: Number(rt.number_of_rooms || 1),
          extra_adult_price: rt.extra_adult_price ? Number(rt.extra_adult_price) : 0,
          extra_child_price: rt.extra_child_price ? Number(rt.extra_child_price) : 0,
          gst_percent: rt.gst_percent ? Number(rt.gst_percent) : 12,
          __rowNumber: rn,
          __valid: rowValid
        });
      }
      for (const rWrap of sheets.Facilities?.rows || []) {
        const f = applyRowMapping(rWrap.data, savedMappings.Facilities?.rules);
        if (f.name) normalized.facilities.push(f);
      }
      for (const rWrap of sheets.RatePlans?.rows || []) {
        const rp = applyRowMapping(rWrap.data, savedMappings.RatePlans?.rules);
        if (rp.plan_code || rp.plan_name) normalized.ratePlans.push(rp);
      }
      for (const rWrap of sheets.RoomInventory?.rows || []) {
        const rn = rWrap.__rowNumber;
        const ri = applyRowMapping(rWrap.data, savedMappings.RoomInventory?.rules);
        const dtRes = parseExplicitDate(ri.inventory_date, { declaredFormat: declaredDateFormat });
        const qtyRes = parseNonNegativeInt(ri.available_qty, { required: true });
        if (!ri.room_code || !roomCodeSet.has(String(ri.room_code).trim().toUpperCase())) {
          addError({ sheetName: "RoomInventory", rowNumber: rn, columnName: "room_code", errorCode: "MISSING_ROOM_REFERENCE", explanation: `RoomInventory references unknown room_code '${ri.room_code}'.`, rawValue: ri.room_code });
          continue;
        }
        if (!dtRes.valid) {
          addError({ sheetName: "RoomInventory", rowNumber: rn, columnName: "inventory_date", errorCode: dtRes.errorCode, explanation: dtRes.reason, rawValue: ri.inventory_date });
          continue;
        }
        if (!qtyRes.valid) {
          addError({ sheetName: "RoomInventory", rowNumber: rn, columnName: "available_qty", errorCode: qtyRes.errorCode, explanation: qtyRes.reason, rawValue: ri.available_qty });
          continue;
        }
        normalized.roomInventory.push({
          room_code: String(ri.room_code).trim(),
          inventory_date: dtRes.value,
          available_qty: qtyRes.value,
          base_rate: ri.base_rate ? Number(ri.base_rate) : null
        });
      }
      for (const rWrap of sheets.SeasonalRates?.rows || []) {
        const rn = rWrap.__rowNumber;
        const sr = applyRowMapping(rWrap.data, savedMappings.SeasonalRates?.rules);
        const sDt = parseExplicitDate(sr.start_date, { declaredFormat: declaredDateFormat });
        const eDt = parseExplicitDate(sr.end_date, { declaredFormat: declaredDateFormat });
        const sp = parseNonNegativeDecimal(sr.seasonal_rate, { required: true });
        if (!sDt.valid || !eDt.valid || !sp.valid || !(Number(sp.value) > 0)) {
          addError({ sheetName: "SeasonalRates", rowNumber: rn, columnName: "seasonal_rate", errorCode: "INVALID_SEASONAL_RATE", explanation: "SeasonalRates require valid start/end dates and positive rate > 0." });
          continue;
        }
        normalized.seasonalRates.push({ ...sr, start_date: sDt.value, end_date: eDt.value, seasonal_rate: sp.value });
      }
      for (const rWrap of sheets.PropertyImages?.rows || []) {
        const img = applyRowMapping(rWrap.data, savedMappings.PropertyImages?.rules);
        if (img.image_url && isValidImageUrl(img.image_url)) normalized.propertyImages.push(img);
      }
      for (const rWrap of sheets.Policies?.rows || []) {
        const p = applyRowMapping(rWrap.data, savedMappings.Policies?.rules);
        if (p.policy_type && p.content) normalized.policies.push(p);
      }
      for (const rWrap of sheets.FAQs?.rows || []) {
        const fq = applyRowMapping(rWrap.data, savedMappings.FAQs?.rules);
        if (fq.question && fq.answer) normalized.faqs.push(fq);
      }
    } else if (isStandardRestWorkbook) {
      if (sheets.Restaurant?.rows?.length) {
        normalized.property = applyRowMapping(sheets.Restaurant.rows[0].data, savedMappings.Restaurant?.rules);
      }
      for (const rWrap of sheets.MenuCategories?.rows || []) {
        const c = applyRowMapping(rWrap.data, savedMappings.MenuCategories?.rules);
        if (c.category_name) normalized.menuCategories.push(c);
      }
      for (const rWrap of sheets.MenuItems?.rows || []) {
        const rn = rWrap.__rowNumber;
        const mi = applyRowMapping(rWrap.data, savedMappings.MenuItems?.rules);
        const sp = parseNonNegativeDecimal(mi.selling_price, { required: true });
        if (!mi.item_name) {
          addError({ sheetName: "MenuItems", rowNumber: rn, columnName: "item_name", errorCode: "REQUIRED_FIELD_MISSING", explanation: "Menu item_name is required." });
        }
        if (!sp.valid) {
          addError({ sheetName: "MenuItems", rowNumber: rn, columnName: "selling_price", errorCode: sp.errorCode, explanation: sp.reason, rawValue: mi.selling_price });
        }
        normalized.menuItems.push({ ...mi, selling_price: sp.valid ? sp.value : null, __rowNumber: rn, __valid: Boolean(mi.item_name && sp.valid) });
      }
      for (const rWrap of sheets.Variants?.rows || []) {
        const vr = applyRowMapping(rWrap.data, savedMappings.Variants?.rules);
        const sp = parseNonNegativeDecimal(vr.selling_price, { required: false });
        if (vr.item_code && vr.variant_title) {
          normalized.variants.push({ ...vr, product_code: vr.item_code, selling_price: sp.valid ? sp.value : null, __valid: true });
        }
      }
      for (const rWrap of sheets.OperatingHours?.rows || []) {
        const oh = applyRowMapping(rWrap.data, savedMappings.OperatingHours?.rules);
        if (oh.day && oh.open_time) normalized.operatingHours.push(oh);
      }
      if (sheets.Delivery?.rows?.length) {
        normalized.delivery = applyRowMapping(sheets.Delivery.rows[0].data, savedMappings.Delivery?.rules);
      }
      for (const rWrap of sheets.Policies?.rows || []) {
        const p = applyRowMapping(rWrap.data, savedMappings.Policies?.rules);
        if (p.policy_type && p.content) normalized.policies.push(p);
      }
      for (const rWrap of sheets.FAQs?.rows || []) {
        const fq = applyRowMapping(rWrap.data, savedMappings.FAQs?.rules);
        if (fq.question && fq.answer) normalized.faqs.push(fq);
      }
    } else if (isStandardServiceWorkbook) {
      if (sheets.Business?.rows?.length) {
        normalized.property = applyRowMapping(sheets.Business.rows[0].data, savedMappings.Business?.rules);
      }
      for (const rWrap of sheets.ServiceCategories?.rows || []) {
        const c = applyRowMapping(rWrap.data, savedMappings.ServiceCategories?.rules);
        if (c.category_name) normalized.categories.push({ category_code: c.category_code || c.category_name, category_name: c.category_name });
      }
      for (const rWrap of sheets.Services?.rows || []) {
        const rn = rWrap.__rowNumber;
        const sv = applyRowMapping(rWrap.data, savedMappings.Services?.rules);
        const sp = parseNonNegativeDecimal(sv.selling_price, { required: true });
        if (!sv.service_name) {
          addError({ sheetName: "Services", rowNumber: rn, columnName: "service_name", errorCode: "REQUIRED_FIELD_MISSING", explanation: "service_name is required." });
        }
        if (!sp.valid) {
          addError({ sheetName: "Services", rowNumber: rn, columnName: "selling_price", errorCode: sp.errorCode, explanation: sp.reason, rawValue: sv.selling_price });
        }
        normalized.services.push({ ...sv, selling_price: sp.valid ? sp.value : null, __rowNumber: rn, __valid: Boolean(sv.service_name && sp.valid) });
      }
      for (const rWrap of sheets.Locations?.rows || []) {
        const loc = applyRowMapping(rWrap.data, savedMappings.Locations?.rules);
        if (loc.name) normalized.locations.push(loc);
      }
      for (const rWrap of sheets.OperatingHours?.rows || []) {
        const oh = applyRowMapping(rWrap.data, savedMappings.OperatingHours?.rules);
        if (oh.day && oh.open_time) normalized.operatingHours.push(oh);
      }
      if (sheets.EmployeesOrResources?.rows?.length) {
        normalized.unsupportedSections.push({
          section: "EmployeesOrResources",
          reason: "Automated per-staff shift roster scheduling is not yet enabled; staff metadata noted as a configuration blocker rather than fabricating fake calendars."
        });
        addError({
          sheetName: "EmployeesOrResources",
          rowNumber: 1,
          columnName: "resource_name",
          severity: "WARNING",
          errorCode: "UNSUPPORTED_SECTION",
          explanation: "EmployeesOrResources scheduling automation is unavailable and will not fabricate calendar allocations."
        });
      }
      for (const rWrap of sheets.Policies?.rows || []) {
        const p = applyRowMapping(rWrap.data, savedMappings.Policies?.rules);
        if (p.policy_type && p.content) normalized.policies.push(p);
      }
      for (const rWrap of sheets.FAQs?.rows || []) {
        const fq = applyRowMapping(rWrap.data, savedMappings.FAQs?.rules);
        if (fq.question && fq.answer) normalized.faqs.push(fq);
      }
    }
  }

  const blockingErrors = errors.filter((e) => e.severity === "BLOCKING_ERROR");
  const warnings = errors.filter((e) => e.severity !== "BLOCKING_ERROR");
  const canApplyAtomic = blockingErrors.length === 0;
  const validProductsCount = normalized.products.filter((p) => p.__valid !== false).length;
  const validVariantsCount = normalized.variants.filter((v) => v.__valid !== false).length;
  const canApplyPartial =
    normalized.importMode === "PARTIAL" &&
    (validProductsCount > 0 || validVariantsCount > 0 || normalized.rooms.some((r) => r.__valid) || normalized.menuItems.some((m) => m.__valid) || normalized.services.some((s) => s.__valid));

  if (latestJob) {
    db.prepare(`
      UPDATE business_import_jobs
      SET status = ?,
          error_code = ?,
          error_message = ?,
          result_summary_json = ?,
          updated_at = UTC_TIMESTAMP()
      WHERE id = ? AND tenant_id = ?
    `).run(
      blockingErrors.length > 0 && normalized.importMode === "ATOMIC" ? "REVIEW_REQUIRED" : "VALIDATED",
      blockingErrors[0]?.error_code || null,
      blockingErrors.length > 0 ? `${blockingErrors.length} blocking validation error(s) found.` : null,
      JSON.stringify({ blockingCount: blockingErrors.length, warningCount: warnings.length }),
      latestJob.id,
      tid
    );
  }

  transitionSetupState(tid, sid, SETUP_STATES.REVIEW_REQUIRED, {
    actorUserId: actorUser?.id || "admin",
    auditAction: "ONBOARDING_VALIDATION_EXECUTED",
    auditMeta: {
      blockingErrorsCount: blockingErrors.length,
      warningsCount: warnings.length,
      importMode: normalized.importMode
    }
  });

  return {
    setupSessionId: sid,
    tenantId: tid,
    importMode: normalized.importMode,
    operationMode: normalized.operationMode,
    validForAtomic: canApplyAtomic,
    validForPartial: canApplyPartial,
    blockingErrorsCount: blockingErrors.length,
    warningsCount: warnings.length,
    errors,
    normalized
  };
}

export default {
  validateSetupConfiguration
};
