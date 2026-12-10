import express from "express";
const router = express.Router();
import catalogController from "../controllers/catalogController.js";
import universalCatalogController from "../controllers/universalCatalogController.js";
import unifiedOrderController from "../controllers/unifiedOrderController.js";
import { authenticateToken, requireTenantAccess, authorize, optionalAuth } from "../../../shared/index.js";

const withEntity = (req) => ({ entity_id: req.params?.id ? Number(req.params.id) : undefined });

// =========================================================================
// UNIVERSAL MULTI-SECTOR COMMERCE & PRICING API
// =========================================================================

// Universal Catalog Items & Gallery
router.get("/v1/universal/items", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.listItems(req, res, next));
router.post("/v1/universal/items", authenticateToken, requireTenantAccess, authorize("create", "catalog"), (req, res, next) => universalCatalogController.createItem(req, res, next));
router.get("/v1/universal/items/:id", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.getItem(req, res, next));
router.put("/v1/universal/items/:id", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => universalCatalogController.updateItem(req, res, next));
router.delete("/v1/universal/items/:id", authenticateToken, requireTenantAccess, authorize("delete", "catalog"), (req, res, next) => universalCatalogController.deleteItem(req, res, next));
router.post("/v1/universal/items/:id/media", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => universalCatalogController.addMedia(req, res, next));
router.put("/v1/universal/items/:id/media/reorder", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => universalCatalogController.reorderMedia(req, res, next));
router.put("/v1/universal/items/:id/media/:mediaId/primary", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => universalCatalogController.setPrimaryMedia(req, res, next));
router.post("/v1/universal/media/:mediaId/meta-cache", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => universalCatalogController.getOrCacheMetaMediaId(req, res, next));
router.delete("/v1/universal/media/:mediaId", authenticateToken, requireTenantAccess, authorize("delete", "catalog"), (req, res, next) => universalCatalogController.deleteMedia(req, res, next));
router.get("/v1/universal/search", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.searchCatalog(req, res, next));

// Add-On Groups & Add-Ons
router.get("/v1/universal/addon-groups", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.listAddonGroups(req, res, next));
router.get("/v1/universal/applicable-addons", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.getApplicableAddons(req, res, next));
router.post("/v1/universal/addon-groups", authenticateToken, requireTenantAccess, authorize("create", "catalog"), (req, res, next) => universalCatalogController.createAddonGroup(req, res, next));
router.put("/v1/universal/addon-groups/:id", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => universalCatalogController.updateAddonGroup(req, res, next));
router.delete("/v1/universal/addon-groups/:id", authenticateToken, requireTenantAccess, authorize("delete", "catalog"), (req, res, next) => universalCatalogController.deleteAddonGroup(req, res, next));
router.post("/v1/universal/addon-groups/:groupId/addons", authenticateToken, requireTenantAccess, authorize("create", "catalog"), (req, res, next) => universalCatalogController.createAddon(req, res, next));
router.put("/v1/universal/addons/:id", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => universalCatalogController.updateAddon(req, res, next));
router.delete("/v1/universal/addons/:id", authenticateToken, requireTenantAccess, authorize("delete", "catalog"), (req, res, next) => universalCatalogController.deleteAddon(req, res, next));

// Dynamic Pricing Rules & Promos
router.get("/v1/universal/pricing-rules", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.listPricingRules(req, res, next));
router.post("/v1/universal/pricing-rules", authenticateToken, requireTenantAccess, authorize("create", "catalog"), (req, res, next) => universalCatalogController.createPricingRule(req, res, next));
router.put("/v1/universal/pricing-rules/:id", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => universalCatalogController.updatePricingRule(req, res, next));
router.delete("/v1/universal/pricing-rules/:id", authenticateToken, requireTenantAccess, authorize("delete", "catalog"), (req, res, next) => universalCatalogController.deletePricingRule(req, res, next));

// Availability, Slots & Atomic Inventory Holds
router.get("/v1/universal/availability/check", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.checkAvailability(req, res, next));
router.get("/v1/universal/availability/slots", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.listAvailabilitySlots(req, res, next));
router.post("/v1/universal/availability/slots", authenticateToken, requireTenantAccess, authorize("create", "catalog"), (req, res, next) => universalCatalogController.createAvailabilitySlot(req, res, next));
router.post("/v1/universal/availability/slots/generate", authenticateToken, requireTenantAccess, authorize("create", "catalog"), (req, res, next) => universalCatalogController.generateAvailabilitySlots(req, res, next));
router.post("/v1/universal/holds", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => universalCatalogController.createHold(req, res, next));
router.post("/v1/universal/holds/:token/confirm", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => universalCatalogController.confirmHold(req, res, next));
router.post("/v1/universal/holds/:token/release", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => universalCatalogController.releaseHold(req, res, next));

// Dynamic Quotation Engine
router.post("/v1/universal/pricing/quote", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.calculateQuote(req, res, next));
router.post("/quote", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.calculateQuote(req, res, next));
router.get("/catalog/search", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.searchCatalog(req, res, next));

// 8 Industry Blueprints 1-Click Seeder
router.get(["/v1/universal/blueprints", "/v1/universal-catalog/blueprints", "/universal/blueprints"], authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.listBlueprints(req, res, next));
router.post(["/v1/universal/blueprints/seed", "/v1/universal-catalog/blueprints/seed", "/universal/blueprints/seed"], authenticateToken, requireTenantAccess, authorize("create", "catalog"), (req, res, next) => universalCatalogController.seedBlueprint(req, res, next));
router.post(["/v1/universal/blueprints/import-full-suite", "/v1/universal-catalog/blueprints/import-full-suite", "/universal-catalog/blueprints/import-full-suite"], authenticateToken, requireTenantAccess, authorize("create", "catalog"), (req, res, next) => universalCatalogController.importFullSuite(req, res, next));

// Business Profile & Masters Setup
router.get(["/v1/business-profile", "/business-profile", "/v1/universal-catalog/business-profile", "/universal-catalog/business-profile"], authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => universalCatalogController.getBusinessProfile(req, res, next));
router.put(["/v1/business-profile", "/business-profile", "/v1/universal-catalog/business-profile", "/universal-catalog/business-profile"], authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => universalCatalogController.updateBusinessProfile(req, res, next));

// =========================================================================
// ENTITIES & LEGACY COMMERCE ENDPOINTS
// =========================================================================

// Business Entities Management
router.get("/v1/entities", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => catalogController.listEntities(req, res, next));
router.get("/entities", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => catalogController.listEntities(req, res, next));
router.post("/v1/entities", authenticateToken, requireTenantAccess, authorize("create", "catalog"), (req, res, next) => catalogController.createEntity(req, res, next));
router.post("/entities", authenticateToken, requireTenantAccess, authorize("create", "catalog"), (req, res, next) => catalogController.createEntity(req, res, next));
router.get("/v1/entities/:id", authenticateToken, requireTenantAccess, authorize("read", "catalog", withEntity), (req, res, next) => catalogController.getEntity(req, res, next));
router.get("/entities/:id", authenticateToken, requireTenantAccess, authorize("read", "catalog", withEntity), (req, res, next) => catalogController.getEntity(req, res, next));
router.put("/v1/entities/:id", authenticateToken, requireTenantAccess, authorize("update", "catalog", withEntity), (req, res, next) => catalogController.updateEntity(req, res, next));
router.put("/entities/:id", authenticateToken, requireTenantAccess, authorize("update", "catalog", withEntity), (req, res, next) => catalogController.updateEntity(req, res, next));
router.delete("/v1/entities/:id", authenticateToken, requireTenantAccess, authorize("delete", "catalog", withEntity), (req, res, next) => catalogController.deleteEntity(req, res, next));
router.delete("/entities/:id", authenticateToken, requireTenantAccess, authorize("delete", "catalog", withEntity), (req, res, next) => catalogController.deleteEntity(req, res, next));
router.post("/v1/entities/:id/seed-starter", authenticateToken, requireTenantAccess, authorize("update", "catalog", withEntity), (req, res, next) => catalogController.seedStarterKit(req, res, next));
router.post("/entities/:id/seed-starter", authenticateToken, requireTenantAccess, authorize("update", "catalog", withEntity), (req, res, next) => catalogController.seedStarterKit(req, res, next));

// Categories
router.get("/v1/entities/:id/categories", authenticateToken, requireTenantAccess, authorize("read", "catalog", withEntity), (req, res, next) => catalogController.listCategories(req, res, next));
router.get("/entities/:id/categories", authenticateToken, requireTenantAccess, authorize("read", "catalog", withEntity), (req, res, next) => catalogController.listCategories(req, res, next));
router.post("/v1/entities/:id/categories", authenticateToken, requireTenantAccess, authorize("create", "catalog", withEntity), (req, res, next) => catalogController.createCategory(req, res, next));
router.post("/entities/:id/categories", authenticateToken, requireTenantAccess, authorize("create", "catalog", withEntity), (req, res, next) => catalogController.createCategory(req, res, next));
router.put("/v1/entities/:id/categories/:catId", authenticateToken, requireTenantAccess, authorize("update", "catalog", withEntity), (req, res, next) => catalogController.updateCategory(req, res, next));
router.delete("/v1/entities/:id/categories/:catId", authenticateToken, requireTenantAccess, authorize("delete", "catalog", withEntity), (req, res, next) => catalogController.deleteCategory(req, res, next));

// Catalog Items & 86 Sold-Out Controls
router.get("/v1/entities/:id/items", authenticateToken, requireTenantAccess, authorize("read", "catalog", withEntity), (req, res, next) => catalogController.listItems(req, res, next));
router.get("/entities/:id/items", authenticateToken, requireTenantAccess, authorize("read", "catalog", withEntity), (req, res, next) => catalogController.listItems(req, res, next));
router.post("/v1/entities/:id/items", authenticateToken, requireTenantAccess, authorize("create", "catalog", withEntity), (req, res, next) => catalogController.createItem(req, res, next));
router.post("/entities/:id/items", authenticateToken, requireTenantAccess, authorize("create", "catalog", withEntity), (req, res, next) => catalogController.createItem(req, res, next));
router.get("/v1/items/:id", authenticateToken, requireTenantAccess, authorize("read", "catalog"), (req, res, next) => catalogController.getItem(req, res, next));
router.put("/v1/items/:id", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => catalogController.updateItem(req, res, next));
router.delete("/v1/items/:id", authenticateToken, requireTenantAccess, authorize("delete", "catalog"), (req, res, next) => catalogController.deleteItem(req, res, next));
router.patch("/v1/items/:id/86-toggle", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => catalogController.toggle86(req, res, next));
router.patch("/items/:id/86-toggle", authenticateToken, requireTenantAccess, authorize("update", "catalog"), (req, res, next) => catalogController.toggle86(req, res, next));

// Item Variants
router.post("/v1/items/:id/variants", authenticateToken, requireTenantAccess, authorize("create", "catalog"), (req, res, next) => catalogController.createVariant(req, res, next));
router.post("/items/:id/variants", authenticateToken, requireTenantAccess, authorize("create", "catalog"), (req, res, next) => catalogController.createVariant(req, res, next));
router.delete("/v1/variants/:id", authenticateToken, requireTenantAccess, authorize("delete", "catalog"), (req, res, next) => catalogController.deleteVariant(req, res, next));
router.delete("/variants/:id", authenticateToken, requireTenantAccess, authorize("delete", "catalog"), (req, res, next) => catalogController.deleteVariant(req, res, next));

// CSV Import
router.post("/v1/entities/:id/catalog/import", authenticateToken, requireTenantAccess, authorize("create", "catalog", withEntity), (req, res, next) => catalogController.importCatalogCsv(req, res, next));
router.post("/entities/:id/catalog/import", authenticateToken, requireTenantAccess, authorize("create", "catalog", withEntity), (req, res, next) => catalogController.importCatalogCsv(req, res, next));

// Daily Inventory Matrix
router.get("/v1/entities/:id/inventory-matrix", authenticateToken, requireTenantAccess, authorize("read", "catalog", withEntity), (req, res, next) => catalogController.getInventoryMatrix(req, res, next));
router.get("/entities/:id/inventory-matrix", authenticateToken, requireTenantAccess, authorize("read", "catalog", withEntity), (req, res, next) => catalogController.getInventoryMatrix(req, res, next));
router.post("/v1/entities/:id/items/:itemId/inventory-matrix", authenticateToken, requireTenantAccess, authorize("update", "catalog", withEntity), (req, res, next) => catalogController.updateInventoryMatrix(req, res, next));
router.post("/entities/:id/items/:itemId/inventory-matrix", authenticateToken, requireTenantAccess, authorize("update", "catalog", withEntity), (req, res, next) => catalogController.updateInventoryMatrix(req, res, next));

// Orders & Unified Checkout
router.post("/v1/entities/:id/orders", optionalAuth, (req, res, next) => unifiedOrderController.createOrder(req, res, next));
router.post("/entities/:id/orders", optionalAuth, (req, res, next) => unifiedOrderController.createOrder(req, res, next));
router.get("/v1/entities/:id/orders", authenticateToken, requireTenantAccess, authorize("read", "order", withEntity), (req, res, next) => unifiedOrderController.listOrders(req, res, next));
router.get("/entities/:id/orders", authenticateToken, requireTenantAccess, authorize("read", "order", withEntity), (req, res, next) => unifiedOrderController.listOrders(req, res, next));
router.get("/v1/orders/:id", authenticateToken, requireTenantAccess, authorize("read", "order"), (req, res, next) => unifiedOrderController.getOrder(req, res, next));
router.get("/orders/:id", authenticateToken, requireTenantAccess, authorize("read", "order"), (req, res, next) => unifiedOrderController.getOrder(req, res, next));
router.patch("/v1/orders/:id/status", authenticateToken, requireTenantAccess, authorize("update", "order"), (req, res, next) => unifiedOrderController.updateStatus(req, res, next));
router.patch("/orders/:id/status", authenticateToken, requireTenantAccess, authorize("update", "order"), (req, res, next) => unifiedOrderController.updateStatus(req, res, next));

export default router;