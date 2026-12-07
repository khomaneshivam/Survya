const express = require("express");
const router = express.Router();
const multer = require("multer");
const ecomController = require("../controllers/ecomController");
const { authenticateToken, requireAdmin } = require("../middleware/authMiddleware");
const { PERMISSIONS, requirePermission } = require("../middleware/rbacMiddleware");
const { requireModuleEntitlement } = require("../services/entitlementService");

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Capabilities & Entitlements
router.get("/capabilities", authenticateToken, ecomController.getCapabilitiesAndEntitlements);
router.put("/entitlements", authenticateToken, requireAdmin, ecomController.updateEntitlement);

// Demo Store Seeder (Owner / Store Manager)
router.post("/demo/seed", authenticateToken, requirePermission(PERMISSIONS.STORE_WRITE), ecomController.seedDemoStore);

// Store Config
router.get("/store", authenticateToken, requirePermission(PERMISSIONS.STORE_READ), ecomController.getStore);
router.put("/store", authenticateToken, requirePermission(PERMISSIONS.STORE_WRITE), ecomController.updateStore);
router.put("/store/:storeId", authenticateToken, requirePermission(PERMISSIONS.STORE_WRITE), ecomController.updateStore);

// Warehouses, Bins & Attributes
router.get("/warehouses", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_READ), ecomController.listWarehouses);
router.post("/warehouses", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_WRITE), requireModuleEntitlement("ecom_inventory"), ecomController.createWarehouse);
router.post("/warehouses/:warehouseId/bins", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_WRITE), ecomController.createBin);
router.get("/attributes", authenticateToken, requirePermission(PERMISSIONS.CATALOG_READ), ecomController.listAttributes);
router.post("/attributes", authenticateToken, requirePermission(PERMISSIONS.CATALOG_WRITE), ecomController.upsertAttribute);

// Products, Variants & CSV Import/Export
router.get("/products", authenticateToken, requirePermission(PERMISSIONS.CATALOG_READ), ecomController.listProducts);
router.post("/products", authenticateToken, requirePermission(PERMISSIONS.CATALOG_WRITE), requireModuleEntitlement("ecom_catalog_variants"), ecomController.createProduct);
router.get("/products/export-csv", authenticateToken, requirePermission(PERMISSIONS.CATALOG_READ), ecomController.exportProductsCsv);
router.post("/products/import-csv", authenticateToken, requirePermission(PERMISSIONS.CATALOG_WRITE), upload.single("file"), ecomController.importProductsCsv);
router.get("/products/:id", authenticateToken, requirePermission(PERMISSIONS.CATALOG_READ), ecomController.getProduct);
router.put("/products/:id", authenticateToken, requirePermission(PERMISSIONS.CATALOG_WRITE), ecomController.updateProduct);
router.delete("/products/:id", authenticateToken, requirePermission(PERMISSIONS.CATALOG_WRITE), ecomController.deleteProduct);
router.post("/products/:id/variants", authenticateToken, requirePermission(PERMISSIONS.CATALOG_WRITE), ecomController.createVariant);
router.put("/variants/:variantId", authenticateToken, requirePermission(PERMISSIONS.CATALOG_WRITE), ecomController.updateVariant);

// Inventory Ledger & Transfers
router.get("/inventory/balances", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_READ), ecomController.getInventoryBalances);
router.get("/inventory/ledger", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_READ), ecomController.getInventoryLedger);
router.post("/inventory/adjust", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_WRITE), ecomController.adjustInventory);
router.post("/inventory/transfer", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_WRITE), requireModuleEntitlement("ecom_inventory"), ecomController.transferInventory);

// Suppliers & Procurement
router.get("/suppliers", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_READ), ecomController.listSuppliers);
router.post("/suppliers", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_WRITE), requireModuleEntitlement("ecom_procurement"), ecomController.createSupplier);
router.put("/suppliers/:id", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_WRITE), ecomController.updateSupplier);
router.get("/suppliers/payables", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_READ), ecomController.getSupplierPayables);
router.get("/purchase-orders", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_READ), ecomController.listPurchaseOrders);
router.post("/purchase-orders", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_WRITE), requireModuleEntitlement("ecom_procurement"), ecomController.createPurchaseOrder);
router.post("/purchase-orders/:id/receive", authenticateToken, requirePermission(PERMISSIONS.INVENTORY_WRITE), ecomController.receivePurchaseOrder);
router.post("/purchase-invoices", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_WRITE), ecomController.createPurchaseInvoice);
router.post("/supplier-payments", authenticateToken, requirePermission(PERMISSIONS.FINANCE_WRITE), ecomController.recordSupplierPayment);
router.post("/purchase-returns", authenticateToken, requirePermission(PERMISSIONS.PROCUREMENT_WRITE), ecomController.createPurchaseReturn);

// Orders, Shipments & Payments
router.get("/orders", authenticateToken, requirePermission(PERMISSIONS.ORDERS_READ), ecomController.listOrders);
router.post("/orders", authenticateToken, requirePermission(PERMISSIONS.ORDERS_WRITE), ecomController.createManualOrder);
router.get("/orders/:id", authenticateToken, requirePermission(PERMISSIONS.ORDERS_READ), ecomController.getOrder);
router.patch("/orders/:id/stage", authenticateToken, requirePermission(PERMISSIONS.ORDERS_FULFILL), ecomController.updateOrderStage);
router.post("/orders/:id/shipments", authenticateToken, requirePermission(PERMISSIONS.ORDERS_FULFILL), ecomController.createShipment);
router.patch("/shipments/:shipmentId", authenticateToken, requirePermission(PERMISSIONS.ORDERS_FULFILL), ecomController.updateShipment);
router.post("/orders/:id/capture-payment", authenticateToken, requirePermission(PERMISSIONS.ORDERS_WRITE), ecomController.captureOrderPayment);
router.get("/orders/:id/invoice", authenticateToken, requirePermission([PERMISSIONS.ORDERS_READ, PERMISSIONS.FINANCE_READ]), ecomController.getOrderInvoice);
router.get("/orders/:id/invoice/html", authenticateToken, requirePermission([PERMISSIONS.ORDERS_READ, PERMISSIONS.FINANCE_READ]), ecomController.getOrderInvoiceHtml);

// Returns, Refunds & Credit Notes
router.get("/returns", authenticateToken, requirePermission(PERMISSIONS.RETURNS_READ), ecomController.listReturns);
router.post("/orders/:id/returns", authenticateToken, requirePermission(PERMISSIONS.RETURNS_WRITE), ecomController.createReturn);
router.post("/returns/:returnId/inspect", authenticateToken, requirePermission([PERMISSIONS.RETURNS_REFUND, PERMISSIONS.RETURNS_WRITE]), ecomController.inspectReturn);
router.get("/credit-notes", authenticateToken, requirePermission(PERMISSIONS.FINANCE_READ), ecomController.listCreditNotes);

// Promotions, Expenses & BI
router.get("/promotions", authenticateToken, requirePermission(PERMISSIONS.CATALOG_READ), ecomController.listPromotions);
router.post("/promotions", authenticateToken, requirePermission(PERMISSIONS.PROMOTIONS_WRITE), requireModuleEntitlement("ecom_promotions"), ecomController.createPromotion);
router.put("/promotions/:promoId", authenticateToken, requirePermission(PERMISSIONS.PROMOTIONS_WRITE), ecomController.updatePromotion);

router.get("/expenses", authenticateToken, requirePermission(PERMISSIONS.FINANCE_READ), ecomController.listExpenses);
router.post("/expenses", authenticateToken, requirePermission(PERMISSIONS.FINANCE_WRITE), requireModuleEntitlement("ecom_finance_bi"), ecomController.createExpense);
router.delete("/expenses/:expenseId", authenticateToken, requirePermission(PERMISSIONS.FINANCE_WRITE), ecomController.deleteExpense);

router.get("/analytics", authenticateToken, requirePermission(PERMISSIONS.REPORTS_READ), requireModuleEntitlement("ecom_finance_bi"), ecomController.getAnalyticsDashboard);

module.exports = router;
