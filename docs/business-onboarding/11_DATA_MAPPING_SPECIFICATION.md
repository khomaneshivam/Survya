# 11 — Flexible Data Mapping & Normalization Specification

Survya's spreadsheet import engine (`spreadsheetMappingService.js`) handles both official multi-sheet templates and arbitrary custom merchant Excel/CSV files cleanly.

---

## 1. Two-Stage Column Resolution

1. **Reusable Tenant Mapping Templates (`business_import_mappings.is_reusable = 1`)**:
   - Checked first for exact header signature matches per `(tenant_id, business_domain, sheet_name, schema_version)`.
2. **Deterministic Synonym Matching (`DETERMINISTIC_ALIASES`)**:
   - Examples:
     - `Item Name`, `Product Title`, `Title` → `product_name`
     - `Article No`, `Article Number`, `SKU Code`, `SKU` → `variant_sku`
     - `Selling Rate`, `Sale Price`, `Retail Price`, `Base Price` → `selling_price`
     - `Cost Price`, `Buying Price`, `COGS` → `purchase_cost`
     - `Tax %`, `GST %`, `GST Rate` → `gst_percent`
     - `Qty`, `Stock`, `Opening Stock`, `Stock Qty` → `opening_quantity`
     - `Room Name`, `Room Category` → `room_category`
     - `Tariff`, `Room Rate`, `Nightly Rate` → `base_tariff`
3. **Ambiguity Guard (`requiresConfirmation = true`)**:
   - Generic bare headers (`Price`, `Rate`, `Amount`, `Cost`) are NEVER silently guessed between `selling_price`, `purchase_cost`, `mrp_price`, `wholesale_price`, or `base_tariff`.
   - They return `targetField: null`, `mappingOrigin: "AMBIGUOUS_REQUIRES_CONFIRMATION"`, `requiresConfirmation: true`, requiring explicit administrator assignment via `PUT /api/v1/admin/customers/:customerId/setup/:setupId/mappings`.
4. **Custom Attributes & Ignored Columns**:
   - Unknown attributes (e.g., `Fabric`, `Finish`, `Purity`) can be mapped explicitly to `variant_attribute` with `attributeKey` (`Size`, `Color`, etc.) and normalized into `variant_attributes_json`, or marked `targetField: "IGNORE"` (or `defaultValue` filled when column missing).

---

## 2. Import Modes & Relational Cascade Protection

- **`ATOMIC` Mode (Default)**:
  - Any `BLOCKING_ERROR` across any sheet (`DUPLICATE_SKU`, `INVALID_DECIMAL`, `INVALID_QUANTITY`, `INVALID_TAX_RATE`, `MISSING_CATEGORY_REFERENCE`, `AMBIGUOUS_DATE`, `INVALID_IMAGE_URL`, `FORMULA_NOT_ALLOWED`) prevents all provisioning writes (`400 ATOMIC_VALIDATION_BLOCKED`).
- **`PARTIAL` Mode (Explicit Opt-In)**:
  - Valid rows commit cleanly while invalid rows are skipped and itemized in `result_summary.skippedItems`.
  - **Parent-Child Relational Integrity**: If parent `Products` row `PRD-BAD` fails validation, every child variant row referencing `PRD-BAD` in `Variants` is flagged with `PARENT_PRODUCT_INVALID` and skipped together—never producing orphaned SKUs.

---

## 3. Multi-Source Precedence & Live Protection

1. Default Precedence Order:
   `EXISTING_APPROVED` (live DB) > `MANUAL` (Admin entry) > `XLSX` / `CSV` > `WEBSITE` > `TEMPLATE` / `AI_DRAFT` > `GOOGLE_PLACES` (blocked for permanent content except verified `place_id`).
2. **Existing Value Protection & Sensitive Fields**:
   - Re-imports matching an existing SKU or Room Category compute field-level diffs (`selling_price`, `opening_quantity`, `base_tariff`, GST, policies) and create unresolved conflict rows in `business_import_conflicts` (`KEEP_EXISTING`, `ACCEPT_INCOMING`, `EDIT_VALUE`, `IGNORE`).
   - Existing physical inventory balances are NEVER silently overwritten or doubled when re-importing workbooks.
3. **CSV / XLSX Validation Error Export (`GET /:customerId/setup/:setupId/errors/download`)**:
   - Every cell in downloadable `.csv` and `.xlsx` validation error reports passes through CWE-1236 formula neutralization (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`).
