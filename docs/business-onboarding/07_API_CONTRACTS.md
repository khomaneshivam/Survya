# 07 — API Contracts (Platform Admin Only)

**Base Prefix:** `/api/v1/admin/customers` (and `/api/admin/customers`)  
**Required Auth:** `authenticateToken` -> `requireAdmin` -> `requirePlatformPermission(platform.customers.*)`

| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/provider-status` | `platform.customers.read` | Non-secret status for Google Places, Website, Excel, AI |
| `GET` | `/` | `platform.customers.read` | List customer tenants + domain + WABA + onboarding status |
| `POST` | `/` | `platform.customers.setup` | Create customer tenant + owner account cleanly |
| `GET` | `/:customerId` | `platform.customers.read` | Customer Account Details & operational summary |
| `GET` | `/templates` | `platform.customers.read` | List downloadable industry Excel template schemas |
| `GET` | `/templates/:domain/download` | `platform.customers.read` | Stream dynamically generated multi-sheet `.xlsx` template |
| `POST` | `/:customerId/setup` | `platform.customers.setup` | Start or resume customer onboarding session |
| `GET` | `/:customerId/setup` | `platform.customers.read` | Get active setup session + sources + jobs + preview + conflicts |
| `GET` | `/:customerId/setup/:setupId` | `platform.customers.read` | Get specific setup session state |
| `PUT` | `/:customerId/setup/:setupId/domain` | `platform.customers.setup` | Update business domain & multi-domain capabilities |
| `PUT` | `/:customerId/setup/:setupId/manual` | `platform.customers.setup` | Save manual merchant configuration into review proposal |
| `POST` | `/:customerId/setup/:setupId/discover` | `platform.customers.setup` | Resolve Google Maps link & query official Places API candidates |
| `POST` | `/:customerId/setup/:setupId/discover/confirm` | `platform.customers.setup` | Confirm disambiguated Place ID candidate with attribution |
| `POST` | `/:customerId/setup/:setupId/extract` | `platform.customers.setup` | Extract merchant website details safely (`SafeUrlResolver`) |
| `POST` | `/:customerId/setup/:setupId/import-file` | `platform.customers.import` | Upload XLSX/CSV workbook & enqueue async validation job |
| `GET` | `/:customerId/setup/:setupId/mappings` | `platform.customers.import` | Retrieve sheet headers, deterministic/AI suggestions & templates |
| `PUT` | `/:customerId/setup/:setupId/mappings` | `platform.customers.import` | Confirm/update column mappings & save reusable templates |
| `POST` | `/:customerId/setup/:setupId/validate` | `platform.customers.import` | Validate workbook/sources + detect multi-source conflicts |
| `GET` | `/:customerId/setup/:setupId/errors/download` | `platform.customers.import` | Download formula-safe validation error report (CSV/XLSX) |
| `GET` | `/:customerId/setup/:setupId/preview` | `platform.customers.read` | Retrieve field-level comparison preview & conflicts |
| `PUT` | `/:customerId/setup/:setupId/proposal` | `platform.customers.import` | Submit conflict resolutions, field edits & sensitive approvals |
| `POST` | `/:customerId/setup/:setupId/apply` | `platform.customers.import.apply` | Idempotent `ATOMIC`/`PARTIAL` draft provisioning apply |
| `POST` | `/:customerId/setup/:setupId/test` | `platform.customers.setup` | Execute readiness & synthetic customer journey tests |
| `GET` | `/:customerId/setup/:setupId/preview-experience` | `platform.customers.read` | Authenticated platform-admin preview of unpublished `/x/:slug` |
| `POST` | `/:customerId/setup/:setupId/publish` | `platform.customers.setup.publish` | Publish validated draft configuration to customer workspace |
| `POST` | `/:customerId/setup/:setupId/rollback` | `platform.customers.setup.rollback` | Execute safety-checked compensating rollback |
| `POST` | `/:customerId/setup/:setupId/jobs/:jobId/cancel` | `platform.customers.setup` | Request cancellation on pre-commit background job |
| `GET` | `/:customerId/setup/history` | `platform.customers.setup.audit` | Customer setup, import, approval, cost & audit trail |
