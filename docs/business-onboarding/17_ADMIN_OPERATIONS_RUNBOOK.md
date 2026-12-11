# 17 — Platform Admin Operations Runbook

## 1. Prerequisites & Configuration
1. Ensure MySQL 8 is initialized (`npm run db:init` or `sarvya-api` startup creates all `165` tables).
2. Configure platform-level keys (server environment or Platform `#admin -> Settings` AES-256-GCM encrypted):
   - Optional Google Discovery: `GOOGLE_MAPS_API_KEY` + `BUSINESS_IMPORT_GOOGLE_MONTHLY_BUDGET_USD` (`50`).
   - Optional AI Structured Extraction: `GEMINI_API_KEY` or `OPENAI_API_KEY`.
   - Customer accounts never require or see these credentials.

## 2. Standard Customer Onboarding Procedure
1. **Sign In & Verify Role:** Log in with a `SUPER_ADMIN` or Tenant-1 `ADMIN` account having `platform.customers.*` privileges and open `#admin -> Customers & Setup`.
2. **Create or Select Customer:**
   - Click **+ Create Customer** to create an isolated `tenants` record, initial `OWNER` user, and default workspace settings, OR select an existing customer row.
   - Click **Setup Business** (or **Manage Business Setup**) to open the active session inside `OnboardingSetupWizard`.
3. **Select Domain & Gather Sources:**
   - Set primary/secondary domains (`RETAIL_ECOM`, `HOSPITALITY`, `RESTAURANT_FOOD`, `SALON_WELLNESS`, etc.).
   - *(Optional)* Paste Google Maps link or query -> confirm exact candidate (`Select & Confirm Place`).
   - *(Optional)* Enter merchant `https://` website -> review extracted contacts, policies, and notices.
   - Download official `.xlsx` template (`GET /templates/:domain/download`) or upload merchant Excel/CSV -> inspect/confirm ambiguous columns (save reusable mapping template if recurring).
4. **Validate, Resolve Conflicts & Apply Draft:**
   - Run **Validate** (`ATOMIC` default, or `PARTIAL` opt-in). Download CSV error report if rows fail.
   - Review field-level diffs & approve sensitive fields (`selling_price`, `opening_quantity`, `base_tariff`, GST, policies) + resolve conflicts (`KEEP_EXISTING`, `ACCEPT_INCOMING`, `EDIT_VALUE`).
   - Click **Apply Draft** (runs synchronously or enqueues `BUSINESS_ONBOARDING_APPLY` pinned to target `tenant_id`).
5. **Preview, Verify & Publish:**
   - Click **Preview Storefront** (platform-admin preview token while `/x/:slug` returns `410` publicly).
   - Click **Run Sandbox Verification** (`POST /test`) -> verify readiness score & zero blockers (zero live WhatsApp/payment side effects).
   - Click **Approve & Publish** (`POST /publish`) -> storefront (`/x/:slug`), flows, and customer modules transition to active/published.

## 3. Rollback & Incident Procedures
- **Job Appears Stuck in `PROCESSING`:** Execute `recoverStaleOnboardingJobs()` (or wait for scheduled worker stale-lock cleanup sweep) to transition stalled locks back to `FAILED`, then retry `Apply Draft`.
- **Cancel Queued/Running Job:** Use `POST .../jobs/:jobId/cancel`. Pre-commit cancellations stop cleanly without partial writes; post-commit cancellations instruct the operator to run rollback assessment instead.
- **Compensating Rollback (`Rollback` modal):** First calls `GET .../rollback/impact` (`assessRollbackImpact`). Blocked (`409 ROLLBACK_BLOCKED_LIVE_DATA`) if live orders (`universal_transactions`), hospitality `bookings`, or post-onboarding `ecom_inventory_movements` exist.
- **Expired Ephemeral Google Cache Cleanup:** `purgeExpiredImportSources()` purges `ephemeral_payload_json` where `retention_expires_at < UTC_TIMESTAMP()`, retaining only `selected_place_id` on `customer_setup_sessions`.
