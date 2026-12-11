# 13 — Test Plan & Verified Test Case Matrix (`TC-001` – `TC-108`)

## 1. Test Execution Architecture
All onboarding automated tests run via Node's native test runner (`node scripts/run-tests.js`) against real Express routes (`server.js`), modular barrel contracts (`src/modules/onboarding/index.js`), hardened shared security utilities, and live MySQL 8 schema (`165` tables) using synthetic `Date.now()` test tenants — zero existing live customer data is touched and zero real WhatsApp messages or payment APIs are dispatched.

## 2. Suite-to-Test-Case Traceability Matrix

| Suite File | Scope Covered | Verified Cases & Journeys |
| :--- | :--- | :--- |
| `tests/onboarding_01_foundation_security.test.js` | Platform Admin RBAC, Cross-Tenant Isolation, State Machine, Manual Draft, Secret Masking & Google Source Policy | `TC-001`..`TC-006`, `TC-022`, `TC-050`, `AC-003`, `AC-007` |
| `tests/onboarding_02_excel_ecommerce.test.js` | Template Downloads, XLSX Security Gate, Flexible Mapping, Ambiguity Guard, Row Validation, Formula-Safe CSV Export, E-Commerce Draft Provisioning, Idempotency & Rollback | `TC-051`..`TC-088`, Journeys `02`–`03` |
| `tests/onboarding_03_multi_domain_provisioning.test.js` | Multi-Domain Adapters (`HOSPITALITY`, `RESTAURANT_FOOD`, `SALON_WELLNESS`), Explicit Room Tariff Guard & Unsupported Section Honest Blocker | `TC-075`, `TC-076` |
| `tests/onboarding_04_network_google_website.test.js` | `SafeUrlResolver` SSRF/DNS Rebinding/Redirect Controls, Google Places Resolution/FieldMask/Degradation & `robots.txt` Bounded Website Crawler | `TC-011`..`TC-042` |
| `tests/onboarding_05_ai_studio_readiness.test.js` | AI Source Exclusion (`GOOGLE_PLACES`), Prompt-Injection Stripping, Hallucination Guard, Token/Cost Telemetry, Studio Drafts, Readiness & Explicit Publish | `TC-043`..`TC-050`, `TC-089`..`TC-098` |
| `tests/onboarding_06_worker_rollback_perf.test.js` | Async Worker Tenant Pinning, Pre-Commit Cancellation, Post-Commit Warning, Live-Data Rollback Block, Stale Lock Recovery & 500/5,000-Row Benchmarks | `TC-007`, `TC-099`..`TC-108`, Journeys `04`–`08` |
| `tests/onboarding_07_e2e_regression.test.js` | End-to-End Platform Admin Create -> Import -> Apply -> Verify -> Publish -> Customer First Login & Role Boundary Check | Journeys `01` & `09` |

## 3. Security & Regression Assertions Summary
- **Authorization & Isolation (`TC-001`..`TC-007`):** Unauthenticated, normal user, tenant `OWNER` (even with forged `platform_permissions` payload), read-only platform operator attempting writes, and cross-tenant setup calls all return `403`.
- **Network & File Hardening (`TC-027`..`TC-042`, `TC-054`..`TC-062`):** Blocks `127.0.0.1`, `169.254.169.254`, `10.0.0.1`, IPv6 `::1`/`::ffff:127.0.0.1`, DNS rebinding to private ranges, credentialed URLs, >5 redirects, >2MB HTML, invalid magic bytes, macro `vbaProject.bin`, external XML links, >100:1 ZIP bombs, and `=CMD`/`=HYPERLINK` Excel formulas while preserving leading zeros (`'004512`).
- **Domain Integrity (`TC-074`..`TC-098`):** Verifies existing product prices/stock are protected by `business_import_conflicts` (`UNRESOLVED` blocks apply/publish), Hospitality rejects zero/missing `base_tariff`, Service workbooks flag unsupported `EmployeesOrResources` without silent fake calendars, unpublished `/x/:slug` returns `410` publicly, and explicit `publish` promotes storefront (`ACTIVE`), flow (`PUBLISHED`), and readiness (`PUBLISHED`/`PRODUCTION_READY`).
