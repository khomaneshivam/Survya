# 14 — User Journeys & End-to-End Scenarios

## Journey 01: Platform Admin Full E-Commerce Customer Onboarding -> Customer First Login
1. Platform Admin opens `#admin -> Customers & Setup` (`AdminCustomersTab`) and clicks **+ Create Customer**.
2. Backend creates an isolated `tenants` record (`primary_domain = 'RETAIL_ECOM'`, `onboarding_status = 'NOT_STARTED'`), owner `users` + `tenant_user_memberships` (`OWNER`), and initializes `ecom_stores` in `DRAFT`.
3. Admin selects customer (`CustomerDetailView`) and starts a setup session (`OnboardingSetupWizard`).
4. Admin uploads multi-sheet `.xlsx` (or custom `.csv`), reviews ambiguous header mappings, validates (`ATOMIC`), inspects diff & confirms sensitive fields (`selling_price`, `opening_quantity`), clicks **Apply Draft**, runs **Run Tests**, and clicks **Approve & Publish**.
5. Customer logs in for the first time: `GET /api/v1/ecom/store` and `GET /api/v1/ecom/products` show the ready store and SKUs; `/x/:slug` serves HTTP `200`; `#admin` and onboarding APIs remain completely hidden and return `403`.

## Journey 02: Custom Merchant CSV Mapping & Reusable Template Match
1. Merchant supplies arbitrary spreadsheet column names (`Article No`, `Item Name`, `Price`, `Stock`).
2. `spreadsheetMappingService` deterministically maps unambiguous synonyms (`Article No -> variant_sku`), flags ambiguous bare headers (`Price` -> `AMBIGUOUS_REQUIRES_CONFIRMATION`), and blocks validation until confirmed.
3. Admin confirms mapping + checks `saveAsTemplate = true`. Next import with matching header signature auto-applies `REUSABLE_TENANT_TEMPLATE`.

## Journey 03: Conflict Resolution on Re-Import (Protecting Existing Live Inventory)
1. Customer already has SKU `SKU-01` at price `₹999` and `5` units in stock.
2. Re-imported workbook proposes `₹1,199` and `50` units.
3. `importConflictResolver` generates unresolved `business_import_conflicts` rows flagged `is_sensitive_field = 1`.
4. Admin chooses `KEEP_EXISTING` on stock and `ACCEPT_INCOMING` on price (`PUT /proposal`), then applies cleanly without doubling physical stock.

## Journey 04: Partial Mode with Parent-Child Integrity
1. Workbook has valid `PRD-GOOD` + invalid `PRD-BAD` (negative price), plus child variants under both.
2. Under `ATOMIC` mode: `apply` fails (`400 ATOMIC_VALIDATION_BLOCKED`), zero rows written.
3. Under `PARTIAL` mode: `PRD-GOOD` commits while `PRD-BAD` and all its child variants are skipped together (`PARENT_PRODUCT_INVALID`), zero orphaned SKUs.

## Journey 05: Hospitality Onboarding Without Price Fabrication
1. Admin uploads Hospitality workbook omitting `base_tariff` for `Ocean Suite`.
2. Validator emits `BLOCKING_ERROR` (`REQUIRED_FIELD_MISSING`), refusing silent `₹3,500` invention.
3. Admin supplies explicit tariffs in `RoomTypes` (`4500`, `7200`), applies draft (`properties`, `room_types`, `hospitality_facilities`, `hospitality_policies`, `hospitality_faqs`, `inapp_experiences` in `DRAFT`), tests synthetic booking availability, and publishes.

## Journey 06: Service Business with Honest Scope Blocker
1. Service workbook contains `Catalog`, `Pricing`, `OperatingHours`, and `EmployeesOrResources`.
2. Provisioner creates service catalog items (`catalog_items`) and store profile while emitting explicit blocker warning that automated per-employee calendar resource slots require manual review/unsupported engine configuration (`TC-076`).

## Journey 07: Discovery Fallback + Safe Website Crawl + AI Extraction Guard
1. Admin submits Google Maps link without billing/API key configured -> system degrades cleanly to manual query mode (`DEGRADED_MANUAL_MODE`).
2. Website URL passes `SafeUrlResolver` (blocking private IPs/redirects), obeys `robots.txt`, crawls `<= 5` pages, extracts JSON-LD & contacts.
3. AI extraction explicitly filters out `GOOGLE_PLACES` restricted payloads, strips prompt-injection text, rejects hallucinated numeric prices absent from source corpus, and tracks token/USD cost in `business_import_jobs`.

## Journey 08: Async Worker Isolation, Cancellation & Controlled Rollback
1. Enqueued `BUSINESS_ONBOARDING_APPLY` worker job runs asynchronously pinned to `queueJob.tenant_id`, immune to UI switching.
2. Pre-commit cancel marks job `CANCELLED` without partial commit; post-commit cancel emits rollback warning instead.
3. Rollback reverses created draft entities cleanly on unused tenants, but blocks cleanly (`409 ROLLBACK_BLOCKED_LIVE_DATA`) once `universal_transactions`, live `bookings`, or post-onboarding stock movements exist.

## Journey 09: Non-Platform Boundary Negative Journey
1. Authenticated `OWNER` of an active tenant attempts GET/POST/PUT against `/api/v1/admin/customers/*` (including spoofed `platform_permissions` attributes).
2. `requireAdmin` + `requirePlatformPermission` rejects every request with `403`, logs denial, and frontend `#admin` route displays zero customer onboarding controls.
