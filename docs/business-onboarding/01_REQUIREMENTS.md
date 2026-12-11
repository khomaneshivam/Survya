# 01 — Requirements Specification: Admin-Only Intelligent Customer Onboarding

**System:** Survya Modular Monolith (`sarvya-api` + `sarvya-worker` + `frontend`)  
**Audience:** Survya Platform Administrators (`SUPER_ADMIN` / Tenant-1 `ADMIN`)

---

## 1. Fixed Product Objective
Enable a Survya Platform Administrator to create or select an isolated customer tenant, ingest permitted business configuration from Google Business Profile discovery, authorized merchant websites, Excel (`.xlsx`) / CSV workbooks, or manual inputs, inspect field-level diffs and multi-source conflicts, provision draft domain entities cleanly via existing business services, test synthetic customer journeys, and explicitly publish an operational business environment to the customer.

## 2. Non-Negotiable Product & Safety Constraints
1. **Exclusive Platform-Admin Boundary:** Customers (`USER`, `AGENT`, `MANAGER`, `TENANT_ADMIN`, `OWNER`) MUST NEVER access platform onboarding APIs (`403`) or see onboarding UI modules.
2. **No Silent Fabrication:** Never invent selling prices, room rates (`base_rate`), stock quantities, GST rates, policies, hours, or legal guarantees.
3. **No Auto-Publish / No Live Side Effects:** Extracted configurations apply exclusively as drafts (`DRAFT` / `APPLIED_AS_DRAFT`). Live WhatsApp broadcasts/messages, payments, or published flows are never triggered automatically.
4. **Non-Destructive Existing Data Protection:** Repeated imports or updates never silently overwrite existing operational records, stock balances, orders, or live published workflows without explicit administrator conflict approval.
5. **Google Data Governance Release Gate:** Temporary Google Places discovery fields must obey caching/attribution/AI restrictions; restricted Google fields must never enter permanent business records, knowledge bases, media libraries, snapshots, or AI prompts.
6. **SSRF & Workbook Hardening:** Website extraction enforces strict HTTPS/DNS/IPv4/IPv6/redirect/size/timeout controls; spreadsheet ingestion validates file magic bytes, blocks ZIP decompression bombs and external workbook references, never evaluates formulas, preserves leading zeros, and neutralizes CSV formula injection.
7. **Idempotency & Safe Rollback:** Re-applying the same approved snapshot produces exact-once DB writes; unsafe rollbacks on tenants with post-onboarding orders/stock movements/bookings are blocked cleanly.
