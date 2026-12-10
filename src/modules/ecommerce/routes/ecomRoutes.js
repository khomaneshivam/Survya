import express from "express";
const router = express.Router();
import multer from "multer";
import ecomController from "../controllers/ecomController.js";
import { authenticateToken, requireAdmin, requireTenantAccess, authorize } from "../../../shared/index.js";
import { PERMISSIONS, requirePermission } from "../../../shared/index.js";
import { requireModuleEntitlement } from "../../../shared/index.js";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

router.use(authenticateToken, requireTenantAccess);

// Capabilities & Entitlements
router.get("/capabilities", (req, res, next) => ecomController.getCapabilitiesAndEntitlements(req, res, next));
router.put("/entitlements", requireAdmin, (req, res, next) => ecomController.updateEntitlement(req, res, next));

// Demo Store Seeder (Owner / Store Manager)
router.post("/demo/seed", authorize("create", "product"), requirePermission(PERMISSIONS.STORE_WRITE), (req, res, next) => ecomController.seedDemoStore(req, res, next));

// Store Config
router.get("/store", authorize("read", "product"), requirePermission(PERMISSIONS.STORE_READ), (req, res, next) => ecomController.getStore(req, res, next));
router.put("/store", authorize("update", "product"), requirePermission(PERMISSIONS.STORE_WRITE), (req, res, next) => ecomController.updateStore(req, res, next));
router.put("/store/:storeId", authorize("update", "product"), requirePermission(PERMISSIONS.STORE_WRITE), (req, res, next) => ecomController.updateStore(req, res, next));

// Warehouses, Bins & Attributes
router.get("/warehouses", authorize("read", "product"), requirePermission(PERMISSIONS.INVENTORY_READ), (req, res, next) => ecomController.listWarehouses(req, res, next));
router.post("/warehouses", authorize("create", "product"), requirePermission(PERMISSIONS.INVENTORY_WRITE), requireModuleEntitlement("ecom_inventory"), (req, res, next) => ecomController.createWarehouse(req, res, next));
router.post("/warehouses/:warehouseId/bins", authorize("create", "product"), requirePermission(PERMISSIONS.INVENTORY_WRITE), (req, res, next) => ecomController.createBin(req, res, next));
router.get("/attributes", authorize("read", "product"), requirePermission(PERMISSIONS.CATALOG_READ), (req, res, next) => ecomController.listAttributes(req, res, next));
router.post("/attributes", authorize("create", "product"), requirePermission(PERMISSIONS.CATALOG_WRITE), (req, res, next) => ecomController.upsertAttribute(req, res, next));

// Products, Variants & CSV Import/Export
router.get("/products", authorize("read", "product"), requirePermission(PERMISSIONS.CATALOG_READ), (req, res, next) => ecomController.listProducts(req, res, next));
router.post("/products", authorize("create", "product"), requirePermission(PERMISSIONS.CATALOG_WRITE), requireModuleEntitlement("ecom_catalog_variants"), (req, res, next) => ecomController.createProduct(req, res, next));
router.get("/products/export-csv", authorize("export", "product"), requirePermission(PERMISSIONS.CATALOG_READ), (req, res, next) => ecomController.exportProductsCsv(req, res, next));
router.post("/products/import-csv", authorize("create", "product"), requirePermission(PERMISSIONS.CATALOG_WRITE), upload.single("file"), (req, res, next) => ecomController.importProductsCsv(req, res, next));
router.get("/products/:id", authorize("read", "product"), requirePermission(PERMISSIONS.CATALOG_READ), (req, res, next) => ecomController.getProduct(req, res, next));
router.put("/products/:id", authorize("update", "product"), requirePermission(PERMISSIONS.CATALOG_WRITE), (req, res, next) => ecomController.updateProduct(req, res, next));
router.delete("/products/:id", authorize("delete", "product"), requirePermission(PERMISSIONS.CATALOG_WRITE), (req, res, next) => ecomController.deleteProduct(req, res, next));
router.post("/products/:id/variants", authenticateToken, requirePermission(PERMISSIONS.CATALOG_WRITE), (req, res, next) => ecomController.createVariant(req, res, next));
router.put("/variants/:variantId", authenticateToken, requirePermission(PERMISSIONS.CATALOG_WRITE), (req, res, next) => ecomController.updateVariant(req, res, next));

// Inventory Ledger & Transfers
router.get("/inventory/balances", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_READ), (req, res, next) => ecomController.getInventoryBalances(req, res, next));
router.get("/inventory/ledger", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_READ), (req, res, next) => ecomController.getInventoryLedger(req, res, next));
router.post("/inventory/adjust", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_WRITE), (req, res, next) => ecomController.adjustInventory(req, res, next));
router.post("/inventory/transfer", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_WRITE), requireModuleEntitlement("ecom_inventory"), (req, res, next) => ecomController.transferInventory(req, res, next));

// Suppliers & Procurement
router.get("/suppliers", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_READ), (req, res, next) => ecomController.listSuppliers(req, res, next));
router.post("/suppliers", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_WRITE), requireModuleEntitlement("ecom_procurement"), (req, res, next) => ecomController.createSupplier(req, res, next));
router.put("/suppliers/:id", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_WRITE), (req, res, next) => ecomController.updateSupplier(req, res, next));
router.get("/suppliers/payables", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_READ), (req, res, next) => ecomController.getSupplierPayables(req, res, next));
router.get("/purchase-orders", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_READ), (req, res, next) => ecomController.listPurchaseOrders(req, res, next));
router.post("/purchase-orders", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_WRITE), requireModuleEntitlement("ecom_procurement"), (req, res, next) => ecomController.createPurchaseOrder(req, res, next));
router.post("/purchase-orders/:id/receive", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_WRITE), (req, res, next) => ecomController.receivePurchaseOrder(req, res, next));
router.post("/purchase-invoices", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_WRITE), (req, res, next) => ecomController.createPurchaseInvoice(req, res, next));
router.post("/supplier-payments", authenticateToken, requirePermission(PERMISSIONS.FINANCE_WRITE), (req, res, next) => ecomController.recordSupplierPayment(req, res, next));
router.post("/purchase-returns", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_WRITE), (req, res, next) => ecomController.createPurchaseReturn(req, res, next));

// Orders, Shipments & Payments
router.get("/orders", authenticateToken, requirePermission(PERMISSIONS.ORDERS_READ), (req, res, next) => ecomController.listOrders(req, res, next));
router.post("/orders", authenticateToken, requirePermission(PERMISSIONS.ORDERS_WRITE), (req, res, next) => ecomController.createManualOrder(req, res, next));
router.get("/orders/:id", authenticateToken, requirePermission(PERMISSIONS.ORDERS_READ), (req, res, next) => ecomController.getOrder(req, res, next));
router.patch("/orders/:id/stage", authenticateToken, requirePermission(PERMISSIONS.ORDERS_FULFILL), (req, res, next) => ecomController.updateOrderStage(req, res, next));
router.post("/orders/:id/shipments", authenticateToken, requirePermission(PERMISSIONS.ORDERS_FULFILL), (req, res, next) => ecomController.createShipment(req, res, next));
router.patch("/shipments/:shipmentId", authenticateToken, requirePermission(PERMISSIONS.ORDERS_FULFILL), (req, res, next) => ecomController.updateShipment(req, res, next));
router.post("/orders/:id/capture-payment", authenticateToken, requirePermission(PERMISSIONS.ORDERS_WRITE), (req, res, next) => ecomController.captureOrderPayment(req, res, next));
router.get("/orders/:id/invoice", authenticateToken, requirePermission([PERMISSIONS.ORDERS_READ, PERMISSIONS.FINANCE_READ]), (req, res, next) => ecomController.getOrderInvoice(req, res, next));
router.get("/orders/:id/invoice/html", authenticateToken, requirePermission([PERMISSIONS.ORDERS_READ, PERMISSIONS.FINANCE_READ]), (req, res, next) => ecomController.getOrderInvoiceHtml(req, res, next));

// Returns, Refunds & Credit Notes
router.get("/returns", authenticateToken, requirePermission(PERMISSIONS.RETURNS_READ), (req, res, next) => ecomController.listReturns(req, res, next));
router.post("/orders/:id/returns", authenticateToken, requirePermission(PERMISSIONS.RETURNS_WRITE), (req, res, next) => ecomController.createReturn(req, res, next));
router.post("/returns/:returnId/inspect", authenticateToken, requirePermission([PERMISSIONS.RETURNS_REFUND, PERMISSIONS.RETURNS_WRITE]), (req, res, next) => ecomController.inspectReturn(req, res, next));
router.get("/credit-notes", authenticateToken, requirePermission(PERMISSIONS.FINANCE_READ), (req, res, next) => ecomController.listCreditNotes(req, res, next));

// Promotions, Expenses & BI
router.get("/promotions", authenticateToken, requirePermission(PERMISSIONS.CATALOG_READ), (req, res, next) => ecomController.listPromotions(req, res, next));
router.post("/promotions", authenticateToken, requirePermission(PERMISSIONS.PROMOTIONS_WRITE), requireModuleEntitlement("ecom_promotions"), (req, res, next) => ecomController.createPromotion(req, res, next));
router.put("/promotions/:promoId", authenticateToken, requirePermission(PERMISSIONS.PROMOTIONS_WRITE), (req, res, next) => ecomController.updatePromotion(req, res, next));

router.get("/expenses", authenticateToken, requirePermission(PERMISSIONS.FINANCE_READ), (req, res, next) => ecomController.listExpenses(req, res, next));
router.post("/expenses", authenticateToken, requirePermission(PERMISSIONS.FINANCE_WRITE), requireModuleEntitlement("ecom_finance_bi"), (req, res, next) => ecomController.createExpense(req, res, next));
router.delete("/expenses/:expenseId", authenticateToken, requirePermission(PERMISSIONS.FINANCE_WRITE), (req, res, next) => ecomController.deleteExpense(req, res, next));

router.get("/analytics", authenticateToken, requirePermission(PERMISSIONS.REPORTS_READ), requireModuleEntitlement("ecom_finance_bi"), (req, res, next) => ecomController.getAnalyticsDashboard(req, res, next));

export default router;