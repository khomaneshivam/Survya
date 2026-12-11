# 02 — Layer 0 Existing System Audit

**Audit Date:** 2026-12-11  
**Baseline Test Verification:** `715` tests across `112` suites (`714` passed, `0` failed, `1` skipped: `database integration suite is opt-in`), `155` schema tables initialized cleanly; `check:boundaries` passed (`357` files); `frontend` `oxlint` `0` errors (`614` warnings); `vite build` clean (`3.04s`).

---

## 1. Verified Entities & Services
- **Tenancy & Auth:** `tenants`, `users`, `tenant_user_memberships`, `authMiddleware.js` (`isPlatformAdmin()`, `isWorkspaceAdmin()`), `rbacMiddleware.js`, `abacEngine.js`, `adminRoutes.js`, `adminController.js`.
- **Settings & Secrets:** `settings` table (`SENSITIVE_SETTING_KEYS` AES-256-GCM encrypted in `src/shared/db/database.js`), `settingsController.js`, `env.js`.
- **Domains & Entitlements:** `businessTypeRegistry.js` (8 canonical domains), `entitlementService.js`, `domainProfileService.js`.
- **Hospitality:** `properties`, `room_types`, `room_inventory_daily`, `hospitality_facilities`, `hospitality_faqs`, `hospitality_policies`, `hospitality_rate_plans`, `hospitalityConfigService.js`, `inventoryService.js`.
- **E-Commerce:** `ecom_stores`, `ecom_warehouses`, `ecom_suppliers`, `ecom_product_variants`, `ecom_inventory_balances`, `ecom_inventory_movements`, `ecom_attribute_definitions`, `catalog_categories`, `catalog_items`, `catalog_item_media`, `ecomStoreService.js`, `ecomCatalogService.js`, `ecomInventoryService.js`, `ecomProcurementService.js`.
- **Studio, AI & Workflows:** `inapp_experiences`, `inapp_screens`, `experience_versions`, `conversation_flows`, `conversation_flow_versions`, `ai_knowledge_sources`, `ai_interaction_logs`, `inboxCopilotService.js`, `taskScopedAiAgentService.js`, `experienceGovernanceService.js`, `studioExperienceService.js`.
- **Infrastructure:** `system_job_queue`, `system_job_schedules`, `jobQueueService.js`, `jobWorkerEngine.js`, `audit_logs`, `webhookExecutor.js` (existing DNS/IP SSRF helpers).

## 2. Gaps & Existing Defects Identified in Layer 0
1. **`adminController.createUser()` lacks customer tenant provisioning:** Creating a user from System Admin left them on `tenant_id = 1` without a workspace entity. Fixed by dedicated platform customer creation (`customerDirectoryService`).
2. **`hospitalityConfigService.createRoomCategory()` line 734 silent rate fallback (`Number(base_rate) || 3500`):** Would invent `₹3,500` if omitted during automated onboarding. Onboarding validation & adapter must explicitly guard rates.
3. **`ecomStoreService.syncStorefrontExperience()` line 130/153 hardcoded `PUBLISHED` status:** Requires `DRAFT` mode support so stores created via onboarding remain unpublished until explicit admin approval.
4. **No multi-sheet XLSX parser, ZIP-bomb/formula defense, column mapping UI, conflict detector, SSRF-safe website crawler, Google Places licensing layer, or rollback manifest existed previously.**
