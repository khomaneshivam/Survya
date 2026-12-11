# 20 — Production Readiness & Release Sign-Off Checklist

## 1. Go-Live Security & Operational Gates
| Gate | Verification Result | Sign-Off Status |
| :--- | :--- | :--- |
| **Platform Admin Isolation (`AC-001`, `AC-002`)** | Non-platform roles (`USER`, `AGENT`, `MANAGER`, `OWNER`) receive `403`; Customer `#admin` panel hidden & route-blocked; verified via API tests & live `http://127.0.0.1:5000` check (`200` admin vs `403` customer owner) | **READY** |
| **Tenant Boundary & Worker Pinning (`AC-003`, `AC-004`)** | `assertSessionOwnership` + `queueJob.tenant_id` lock verified across `onboarding_01` & `onboarding_06` | **READY** |
| **Google Places Licensing & Attribution (`AC-005`–`AC-007`)** | Reviews/photos/ratings excluded from permanent DB, AI prompts & exports; `FieldMask` essentials scoping & `$50` monthly budget guard active | **READY** |
| **SSRF & Workbook Security (`AC-008`, `AC-010`)** | DNS-pinned `SafeUrlResolver` + XLSX magic-byte/macro/ZIP-bomb/external-link/formula rejection & CSV formula neutralization verified | **READY** |
| **Zero Hallucination & Non-Destructive Drafts (`AC-009`, `AC-012`, `AC-013`)** | Missing tariffs rejected (`400`), AI price claims grounded in source corpus, `ecom_stores` / `/x/:slug` remain `DRAFT` (`410` publicly) until explicit admin Publish | **READY** |
| **Scale Benchmarks (`AC-015`)** | `500`-row HTTP upload+validate (`532ms < 10s`); `5,000`-row CSV parse (`168ms`, `+3.3MB` heap delta) | **READY** |
| **ESM Boundaries & Build Integrity** | `check:boundaries` (`391` files), `vite build` (`0` errors), full repository `npm test` (`735` pass, `0` fail, `1` pre-existing opt-in skip) | **READY** |

## 2. Deployment & Pre-Production Notes for Operators
1. **Run `npm run db:init` (or boot `sarvya-api`)** before deploying worker containers so all `165` tables and additive `tenants`/`ecom_stores` columns exist.
2. **Optional External Keys:** Set `GOOGLE_MAPS_API_KEY`, `GEMINI_API_KEY` / `OPENAI_API_KEY`, and `BUSINESS_IMPORT_GOOGLE_MONTHLY_BUDGET_USD` via server `.env` or `#admin -> Settings`. Never expose them to tenant roles.
3. **Interactive Visual Spot-Check Note:** Automated Chrome DevTools browser clicking could not attach on the build workstation because Chrome remote debugging (`DevToolsActivePort`) was unavailable (see `18_KNOWN_LIMITATIONS.md`). Perform a 2-minute interactive visual spot-check of `#admin -> Customers & Setup` on the staging server right after PM2 deployment.

## 3. Release Verdict
**APPROVED FOR STAGING & CONTROLLED PLATFORM-ADMIN ROLLOUT** (backend, worker, schema, ESM boundaries, documentation, and frontend compilation verified with zero test failures).
