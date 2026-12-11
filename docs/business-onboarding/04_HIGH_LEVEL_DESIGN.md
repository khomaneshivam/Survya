# 04 — High-Level Design (HLD)

## 1. Modular Monolith Boundary
All onboarding code lives in `src/modules/onboarding/`, exposed exclusively through `src/modules/onboarding/index.js` and mounted at `/api/v1/admin/customers` (and `/admin/customers`) inside `src/routes/apiRoutes.js`. Cross-module writes invoke existing domain service barrels (`ecommerce`, `hospitality`, `studio`, `workflows`, `crm-inbox`, `auth-tenants`) rather than bypassing domain integrity rules with raw SQL.

## 2. Multi-Source Onboarding Pipeline
1. **Context Selection:** Platform admin opens customer (`tenant_id`) inside `#sysadmin → Customers → Customer Detail` and initiates `Setup Business`. Every session, upload, job, proposal, error, approval, and change row stores `tenant_id` explicitly.
2. **Source Intake & Licensing Gate (`SourcePolicyService`):**
   - `GOOGLE_PLACES`: Discovery & candidate selection only; raw attributes tagged `RESTRICTED_DISPLAY_ONLY` / `TTL_COORDS_30D` and excluded from AI prompts, permanent DB snapshots, and exports.
   - `WEBSITE`: Fetched through SSRF-hardened `SafeUrlResolver` (`robots.txt` respected, max 5 pages, <=2MB/page, <=10s/request, <=60s window).
   - `XLSX` / `CSV`: Parsed with magic-byte verification, ZIP-bomb limits, blocked external references & formulas.
   - `MANUAL` / `TEMPLATE`: Directly permitted admin configuration.
3. **Normalization, Mapping & Validation:** Deterministic schema rules + optional AI normalization extract candidate structures; deterministic column aliases map arbitrary merchant headers cleanly with admin override & template reuse.
4. **Conflict Resolution & Field Diff Preview:** Existing live values, website values, and spreadsheet values are compared field-by-field (`base_state_hash` guards against concurrent edits). Conflicts and sensitive fields (prices, costs, stock balances, tax, policies) require explicit admin sign-off.
5. **Non-Destructive Draft Provisioning & Rollback Manifest:** Validated atomic/partial batch executes inside DB transaction boundaries via domain adapters (`ecommerceProvisioningAdapter`, `hospitalityProvisioningAdapter`, `restaurantProvisioningAdapter`, `serviceProvisioningAdapter`) while recording `before_snapshot_json` + `after_snapshot_json` in `business_import_record_changes`.
6. **Studio Drafts, Readiness Verification & Explicit Publish:** Creates `DRAFT` workflows and `DRAFT` `/x/:slug` experiences (`410` publicly), runs synthetic checkout/booking verification & readiness gate checks, and activates only on explicit Platform Admin Publish.
