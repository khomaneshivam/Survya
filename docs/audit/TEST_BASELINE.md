# SURVYA — Phase 1 Test & Migration Baseline (`95d84f1` / PR #14 & Final Production Correction)

> Executed on isolated MySQL 8.0.44 test database (`127.0.0.1:13306`, `DISABLE_SCHEDULER=true`, `NODE_ENV=test`, `TZ=Asia/Kolkata`, zero live Meta/email/payment calls).

---

## 1. Automated Regression Baseline (`89` Test Files)

Observed on latest production correction baseline:
- **Command:** `node --test --test-concurrency=1 tests/*.test.js` (`89` files)
- **Summary:** `tests: 563`, `suites: 101`, `pass: 561`, `fail: 0`, `cancelled: 0`, `skipped: 2`
- **Exact Skipped Tests Documented:**
  1. `tests/ai_flow_generator_and_line_binding.test.js`: Database integration opt-in guard (`SKIP_DB_TESTS=true` default in local unit isolation).
  2. `tests/layer8_browser_e2e.test.js`: Browser E2E suite requiring pre-built frontend distribution (`frontend/dist`) and headless Chromium browser binary.
- **Frontend Lint (`npm --prefix frontend run lint`):** `oxlint` exited `0` (`0 errors.`)
- **Frontend Build (`npm --prefix frontend run build`):** `vite build` exited `0` (`built clean`)

---

## 2. Fresh Empty Database Deployment & Index Baseline

Executed on baseline against clean database schema:

- **`node scripts/test_fresh_deployment.js`:** Exited `0`:
  - `109` tables initialized cleanly.
  - Default seeds verified (`1` tenant, `1` property `KonkanTrip Beach Resort & Spa`, `3` room types, `2` chat links, `16` settings, `2` business entities, `3` rate plans, `3` CRM pipelines, master tax slabs `SLAB_0`, `SLAB_5`, `SLAB_12`, `SLAB_18`, `SLAB_28`).
- **Index Baseline:** Verified all composite indexes including `idx_job_purge`, `idx_job_active_type`, `idx_chat_link_events_lookup`, `idx_utxn_ref_unique`, and `idx_room_inventory_daily`.

---

## 3. Production Correction Validation Summary

All 9 tasks from the Final Production Logic Correction plan verified:
1. **GST & Pricing Engine:** Dynamic tax slab precedence (`master_tax_slabs` -> `catalog_items`), tax-inclusive and tax-exclusive calculations, prorated discounts, and variant resolution.
2. **Hospitality Conversational Parity:** Resolved test state poisoning in `resort_booking_prd.test.js`, fixed multi-room matching, and verified itemized quotations.
3. **CI Pipeline Consistency:** Standardized on Node 22, installed frontend dependencies so backend test jobs can import frontend graph modules (`dagre`), and downloaded `frontend-dist`.
4. **SEO & PWA Routing:** Dedicated `/manifest.webmanifest`, `/manifest.json`, and `/sw.js` endpoints with exact MIME types and no-cache headers; full meta and JSON-LD structured data on `/`.
5. **CRM & Transaction Consistency:** Cleaned `room_preference` from chat link titles, synced won/confirmed enquiries to `universal_transactions`, prevented duplicate CRM records via `upsertRecord`, and provided dry-run reconciliation CLI.
6. **Chat Links Analytics & Redirects:** IP/session deduplication window for clicks, 24h deduplication for unique conversation starts, `/r/:slug` redirect route, and eliminated sticky past-link attribution.
7. **Job Scheduler & Queue Retention:** Leader election lock, pre-eligibility checks, accurate sub-minute buckets, tuned intervals (300s), and automated purge of stale jobs, logs, and tokens while preserving financial, audit, and DPDP records.
8. **Sandbox E2E Suite & Zero-Leak Guarantees:** 8-stage lifecycle test for fictional Tenant 99 ("Whispering Pines Retreat"), network interceptor asserting zero external requests, and fixed variable reference bug in `metaEmbeddedSignupService.js`.
9. **Diagnostics & Audits:** Build info exposed on `/livez`, `/readyz`, `/api/health`, and `/api/system/health`; audit registers synchronized.
