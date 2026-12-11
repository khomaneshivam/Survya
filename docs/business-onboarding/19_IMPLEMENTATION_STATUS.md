# 19 — Implementation Status Report

## 1. Completed Architecture & Modules

### Backend Modular Monolith (`src/modules/onboarding/` + `src/shared/`)
| Layer | Status | Key Implemented Files |
| :--- | :--- | :--- |
| **Layer 1: Foundation, RBAC & Source Policy** | **Complete** | `env.js`, `.env.example`, `rbacMiddleware.js` (`PLATFORM_PERMISSIONS`, `requirePlatformPermission`), `customerDirectoryService.js`, `setupSessionService.js`, `sourcePolicyService.js`, `adminCustomerController.js`, `adminOnboardingRoutes.js`, `apiRoutes.js`, `settingsController.js`, `schema.js` (`10` onboarding tables, `165` total schema tables) |
| **Layer 2: Excel Security, Mapping, Validation & E-Commerce** | **Complete** | `excelSecurityUtil.js` / `uploadMiddleware.js` (`onboardingSpreadsheetUpload`), `excelTemplateGeneratorService.js`, `spreadsheetImportService.js`, `spreadsheetMappingService.js`, `businessConfigValidator.js`, `importConflictResolver.js`, `domainProvisioningService.js`, `adapters/ecommerceProvisioningAdapter.js`, `ecomStoreService.js` (`DRAFT` storefront flag), `inappRuntimeService.js` (`410` draft gate), `scripts/generate-onboarding-templates.mjs`, `templates/*.xlsx` (`4` workbooks) |
| **Layer 3: Multi-Domain Provisioning Adapters** | **Complete** | `adapters/hospitalityProvisioningAdapter.js`, `adapters/restaurantProvisioningAdapter.js`, `adapters/serviceProvisioningAdapter.js`, `hospitalityConfigService.js` (explicit `base_rate` guard) |
| **Layers 4 & 5: Network SSRF, Google Discovery & Website Crawl** | **Complete** | `src/shared/security/safeUrlResolver.js` (`assertUrlSafeSync`, `resolveAndPinHost`, `safeFetch`), `googlePlacesProvider.js`, `websiteExtractionService.js` |
| **Layers 6 & 7: AI Extraction, Studio Drafts, Readiness & Publish** | **Complete** | `structuredExtractionService.js`, `studioSetupProvisioningService.js`, `onboardingReadinessService.js` |
| **Layer 8 Backend: Async Worker Isolation & Rollback** | **Complete** | `onboardingJobHandlers.js`, `importRollbackService.js`, `jobWorkerEngine.js` (`5` registered `BUSINESS_ONBOARDING_*` handlers) |

### Frontend Platform Admin Console (`frontend/src/`)
| Component | Status | Notes |
| :--- | :--- | :--- |
| `SystemAdminPanel.jsx` | **Complete** | Integrated `customers` (**Customers & Setup**) tab strictly gated to Platform Admins (`#admin`) |
| `AdminCustomersTab.jsx` | **Complete** | Customer directory search, provider/budget status strip, `+ Create Customer` modal |
| `CustomerDetailView.jsx` | **Complete** | Customer identity, domain, WhatsApp status, setup history, start/resume setup & safe rollback modal |
| `OnboardingSetupWizard.jsx` | **Complete** | Multi-step wizard (`Domain`, `Google Discovery`, `Website Extract`, `Excel/CSV Import & Mapping`, `Conflicts & Diff`, `Apply Draft`, `Test & Preview`, `Approve & Publish`) |

### Documentation (`docs/business-onboarding/`)
- `01_REQUIREMENTS.md` through `20_PRODUCTION_READINESS.md` completed (`20` specifications, matrices, test plans, runbooks, and reports).

## 2. Automated Verification Summary
- **Onboarding Automated Suites (`onboarding_01` – `onboarding_07`):** `7/7` suites, `21/21` subtests passed (`0` failed, `0` skipped).
- **Full Repository Backend Regression (`npm test`):** `119` suites / `736` tests: `735` passed, `0` failed, `1` pre-existing opt-in skip (`database integration suite is opt-in`).
- **ESM & Modular Boundaries (`npm run check:boundaries`):** Passed across `391` source files.
- **Frontend Lint & Build:** `oxlint` (`0` warnings/errors on all 3 new admin onboarding components; `0` repo lint errors) and `npm run build` (`vite build`) exited `0`.
