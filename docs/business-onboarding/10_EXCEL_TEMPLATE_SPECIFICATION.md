# 10 — Excel Template Specification

All onboarding Excel workbooks use Schema Version `1.0.0` (`.xlsx` OpenXML format, UTF-8 text cells, no macros or formulas) and include a `README` sheet summarizing validation rules and required headers.

Download Endpoints (Platform Admin Only):
- Catalog List: `GET /api/v1/admin/customers/templates`
- Download Workbook: `GET /api/v1/admin/customers/templates/:domain/download` (`RETAIL_ECOM`, `HOSPITALITY`, `RESTAURANT_FOOD`, `SALON_WELLNESS`)

Static Reference Artifacts:
- `src/modules/onboarding/templates/survya-ecommerce-store-template.xlsx`
- `src/modules/onboarding/templates/survya-hospitality-property-template.xlsx`
- `src/modules/onboarding/templates/survya-restaurant-menu-template.xlsx`
- `src/modules/onboarding/templates/survya-service-business-template.xlsx`

---

## Global Spreadsheet Rules

1. **Accepted Formats**: `.xlsx` and UTF-8 `.csv` only. Legacy `.xls`, `.xlsm`, macros (`vbaProject.bin`), ActiveX/OLE objects, external workbook links (`xl/externalLinks`, `TargetMode="External"`), and formula cells (`=SUM`, `=HYPERLINK`, `=CMD`) are rejected.
2. **Row & Size Limits**: Default maximum `25 MB` uncompressed transfer (`50 MB` ZIP decompression ceiling, `<= 100:1` compression ratio) and `5,000` data rows per upload (`BUSINESS_IMPORT_MAX_ROWS`).
3. **Leading Zeros**: Identifiers (`product_code`, `variant_sku`, `barcode`, `postal_code`, `phone`) must be stored as text cells (`'004512` or String type). Survya preserves leading zeros without numeric coercion.
4. **Dates**: Strict ISO `YYYY-MM-DD`. Ambiguous numeric dates like `03/04/2026` are rejected unless an explicit sheet date format (`DD/MM/YYYY` or `MM/DD/YYYY`) is selected in validation options.
5. **Financial & Tax Accuracy**: Prices, purchase costs, and inventory opening quantities must be explicitly supplied and `>= 0`. GST rates are validated against standard slabs (`0, 3, 5, 12, 18, 28`). Survya never invents missing prices or tax rates.

---

## Template A — Complete E-Commerce Store (`RETAIL_ECOM`)

| Worksheet | Required Columns | Key Operational Columns |
| :--- | :--- | :--- |
| `Store` | `store_code`, `store_name` | `business_category`, `description`, `phone`, `email`, `website`, `address`, `city`, `state`, `postal_code`, `country`, `currency`, `timezone`, `tax_inclusive_default` |
| `Categories` | `category_code`, `category_name` | `parent_category_code`, `description`, `sort_order`, `is_active` |
| `Products` | `product_code`, `product_name` | `category_code`, `brand`, `description`, `product_type`, `unit_of_measurement`, `gst_percent`, `hsn_sac_code`, `inventory_tracking`, `active_status` |
| `Variants` | `product_code`, `variant_sku`, `selling_price` | `barcode`, `variant_title`, `size`, `color`, `material`, `weight_grams`, `variant_attributes_json`, `purchase_cost`, `wholesale_price`, `mrp_price`, `reorder_level` |
| `ProductAttributes` | `attribute_code`, `attribute_name` | `input_type`, `options_csv`, `is_filterable` |
| `ProductImages` | `product_code`, `image_url` | `variant_sku`, `is_primary`, `sort_order` |
| `Pricing` | `variant_sku`, `selling_price` | `mrp_price`, `wholesale_min_qty`, `wholesale_unit_price`, `gst_percent`, `tax_inclusive` |
| `Inventory` | `sku`, `warehouse_code`, `opening_quantity` | `unit_cost`, `batch_number`, `expiry_date`, `stock_condition`, `effective_date`, `adjustment_reason` |
| `Warehouses` | `warehouse_code`, `warehouse_name` | `state_code`, `city`, `is_default`, `is_active` |
| `Suppliers` | `supplier_code`, `supplier_name` | `contact_name`, `phone`, `email`, `gstin`, `state_code`, `payment_terms_days` |
| `Shipping` | `flat_shipping_fee` | `free_shipping_threshold`, `allow_cod`, `cod_fee`, `cod_max_amount`, `allow_store_pickup` |
| `Policies` | `policy_type`, `title`, `content` | `return_window_days` |
| `FAQs` | `question`, `answer` | `category`, `sort_order` |

---

## Template B — Hospitality Property (`HOSPITALITY`)

| Worksheet | Required Columns | Key Operational Columns |
| :--- | :--- | :--- |
| `Property` | `property_name` | `property_type`, `description`, `address`, `city`, `state`, `postal_code`, `country`, `phone`, `email`, `website`, `check_in_time`, `check_out_time`, `currency`, `timezone` |
| `RoomTypes` | `room_code`, `room_category`, `base_tariff` | `description`, `room_size_sqft`, `bed_type`, `max_adults`, `max_children`, `number_of_rooms`, `extra_adult_price`, `extra_child_price`, `gst_percent` |
| `RoomInventory` | `room_code`, `inventory_date`, `available_qty` | `total_rooms`, `base_rate` |
| `RatePlans` | `plan_code`, `plan_name` | `meal_plan`, `description`, `is_refundable`, `cancellation_policy` |
| `SeasonalRates` | `room_code`, `season_name`, `start_date`, `end_date`, `seasonal_rate` | `weekend_tariff` |
| `Facilities` | `category`, `name` | `description`, `is_featured` |
| `PropertyImages` | `image_url` | `room_code`, `caption`, `is_primary`, `sort_order` |
| `Policies` | `policy_type`, `title`, `content` | — |
| `FAQs` | `question`, `answer` | `category`, `display_order` |
| `Contacts` | `contact_role`, `phone` | `contact_name`, `email` |

---

## Template C — Restaurant & Food (`RESTAURANT_FOOD`) & Template D — Service Business (`SALON_WELLNESS`)

- `RESTAURANT_FOOD`: `Restaurant`, `MenuCategories`, `MenuItems`, `Variants`, `Pricing`, `OperatingHours`, `Delivery`, `Policies`, `FAQs` (plus `README`).
- `SALON_WELLNESS`: `Business`, `ServiceCategories`, `Services`, `Pricing`, `Locations`, `EmployeesOrResources` (capability-flagged metadata notice; never fabricates automated staff shift calendars), `OperatingHours`, `FAQs`, `LeadQualification` (plus `README`).
