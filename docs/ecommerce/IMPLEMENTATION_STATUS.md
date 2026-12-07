# Survya E-Commerce Store, Inventory, Sales & Business Management System
## Implementation Status Tracker

**Last Updated:** 2026-12-07
**Plan Reference:** Approved Architecture Plan (`ecommerce_architecture_plan.md`)
**Policy:** Strict tenant isolation (`tenant_id`), non-breaking Hospitality coexistence, server-authoritative pricing & concurrency-safe stock locking, zero live WhatsApp dispatches or AI-executed tests.

---

### Layer Progress Checklist

- [x] **Layer 0: Codebase Discovery & Architecture Plan** — Audited 115 tables, 24 routes, 34 controllers, 99 services, DAG workflows, frontend pages, and 102 test files. Architecture plan approved.
- [x] **Layer 1: MVP Vertical Slice**
  - [x] Additive Schema & Migrations (`src/config/schema.js`)
  - [x] Business Type Capability Registry (`src/config/businessTypeRegistry.js`) & Module Entitlements (`src/services/entitlementService.js`)
  - [x] Fine-Grained Permission RBAC (`src/middleware/rbacMiddleware.js`, `src/middleware/authMiddleware.js`, `src/controllers/workspaceTeamController.js`, `src/controllers/authController.js`)
  - [x] E-Commerce Store & Dynamic Catalog/Variant Engine (`src/services/ecom/ecomStoreService.js`, `src/services/ecom/ecomCatalogService.js`)
  - [x] Authoritative Inventory Ledger, Multi-Warehouse Balances & Stock Reservations (`src/services/ecom/ecomInventoryService.js`)
  - [x] Authoritative Pricing, Coupons, Shipping & GST Split Engine (`src/services/ecom/ecomPricingEngine.js`, fixed coupon evaluation in `src/services/universal/universalPricingService.js`)
  - [x] Persistent Cart & Checkout Engine (`src/services/ecom/ecomCartCheckoutService.js`)
  - [x] Admin API Routes (`src/routes/ecomRoutes.js`, `src/controllers/ecomController.js`, mounted in `src/routes/apiRoutes.js`) + Public Storefront Extensions (`src/services/ecom/ecomPublicStorefrontService.js`, `src/controllers/inappRuntimeController.js`, `src/routes/publicInappRoutes.js`)
- [x] **Layer 2: Suppliers, Procurement, GRN & Costing**
  - [x] Suppliers, Purchase Orders, Goods Receipts (MAC cost update), Supplier Invoices, Payments & Purchase Returns (`src/services/ecom/ecomProcurementService.js`)
- [x] **Layer 3: Orders, Payments, Shipments, Returns, Tax Invoices & Email Fixes**
  - [x] Order Lifecycle, Pick/Pack/Ship, Partial Fulfillment, AWB Tracking (`src/services/ecom/ecomOrderFulfillmentService.js`)
  - [x] Razorpay Signature Verification, UPI Intent & Capture Settlement (`src/services/ecom/ecomPaymentService.js`)
  - [x] RMA Returns, QC Inspection, Restock/Damage, Credit Notes & Refunds (`src/services/ecom/ecomReturnsService.js`)
  - [x] Sequential GST Sales Invoices & HTML Renderer (`src/services/ecom/ecomInvoiceService.js`)
  - [x] Fixed `SEND_EMAIL` `getEnvEmailStatus()` bug (`src/workflows/nodes/coreNodes.js`) and `eventBus.emitEvent` export (`src/workflows/eventBus.js`)
- [x] **Layer 4: Expenses, BI Reporting, Analytics & Storefront UX**
  - [x] Operating Expenses & P&L / COGS / GSTR-1 / Inventory Valuation / WhatsApp Attribution BI (`src/services/ecom/ecomAnalyticsService.js`)
  - [x] Admin Store ERP UI (`frontend/src/utils/ecomApi.js`, `frontend/src/pages/ecom/*`, `Sidebar.jsx`, `PageSystem.jsx`, `Topbar.jsx`)
  - [x] Public Storefront Upgrade (`frontend/src/components/inapp-shell/domainConfig.js`, `MobileAppShell.jsx`, `OfferingDetailBottomSheet.jsx`, `CheckoutBottomSheet.jsx`)
- [x] **Layer 5: Workflow Nodes, Event Bus & Store Blueprints**
  - [x] Store DAG Nodes (`src/workflows/nodes/ecomNodes.js`, registered in `src/workflows/nodeRegistry.js`), Event Bus triggers (`order.*`, `payment.captured`, `inventory.low_stock`, `cart.abandoned`), Abandoned Cart scheduler sweep (`src/services/schedulerService.js`), Demo Store & 5 Workflow Templates (`src/services/ecom/ecomBlueprintService.js`)
- [x] **Layer 6: Security & Concurrency Hardening**
  - [x] Strict `tenant_id` scoping, RBAC permission checks, server-authoritative pricing, formula-safe CSV export, AES bank encryption, HMAC signature checks, and deadlock/mutex-serialized concurrency holds.
- [x] **Layer 7: 70 Automated Test Cases (`tests/ecom_*.test.js` + `tests/helpers/ecomMockDb.js`)**
  - [x] `tests/ecom_01_capabilities_rbac.test.js` (T01–T10)
  - [x] `tests/ecom_02_catalog_variants_csv.test.js` (T11–T20)
  - [x] `tests/ecom_03_pricing_coupons_tax.test.js` (T21–T30)
  - [x] `tests/ecom_04_inventory_concurrency.test.js` (T31–T40)
  - [x] `tests/ecom_05_procurement_costing.test.js` (T41–T50)
  - [x] `tests/ecom_06_orders_shipments_returns.test.js` (T51–T60)
  - [x] `tests/ecom_07_analytics_workflows_e2e.test.js` (T61–T70)
  - [x] `tests/ecom_08_storefront_bugfixes.test.js` (T71–T75: Auto-Provisioned `/x/:slug` Storefront & Branding Sync, Qty × Price × 18% GST & Shipping Threshold Math, Product/Multi-Attribute Variant Edit & Gallery Sync, Multi-SKU Manual Orders, Demo Turn Non-Repetition & 6-Digit Pincode Validation)
- [x] **Layer 8: Final Documentation & Handoff**
  - [x] User Guide (`docs/ecommerce/USER_GUIDE.md`) & Implementation Status (`docs/ecommerce/IMPLEMENTATION_STATUS.md`)

---

### Local Verification Commands (User Terminal Only)
Run in Windows PowerShell on your laptop (`d:\whatsapp_bulk`):

```powershell
cd d:\whatsapp_bulk
npm test
# Or run only the E-Commerce ERP & Storefront Fix tests:
node scripts/run-tests.js tests/ecom_01_capabilities_rbac.test.js tests/ecom_02_catalog_variants_csv.test.js tests/ecom_03_pricing_coupons_tax.test.js tests/ecom_04_inventory_concurrency.test.js tests/ecom_05_procurement_costing.test.js tests/ecom_06_orders_shipments_returns.test.js tests/ecom_07_analytics_workflows_e2e.test.js tests/ecom_08_storefront_bugfixes.test.js

cd d:\whatsapp_bulk\frontend
npm run lint; npm run build
```
