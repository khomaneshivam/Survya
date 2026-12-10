import express from "express";
const router = express.Router();
import universalCatalogController from "../controllers/universalCatalogController.js";
import { authenticateToken, requireTenantAccess, authorize } from "../../../shared/index.js";

router.use(authenticateToken, requireTenantAccess);

// Items & Gallery
router.get("/items", authorize("read", "catalog"), (req, res, next) => universalCatalogController.listItems(req, res, next));
router.post("/items", authorize("create", "catalog"), (req, res, next) => universalCatalogController.createItem(req, res, next));
router.get("/items/:id", authorize("read", "catalog"), (req, res, next) => universalCatalogController.getItem(req, res, next));
router.put("/items/:id", authorize("update", "catalog"), (req, res, next) => universalCatalogController.updateItem(req, res, next));
router.delete("/items/:id", authorize("delete", "catalog"), (req, res, next) => universalCatalogController.deleteItem(req, res, next));
router.get("/search", authorize("read", "catalog"), (req, res, next) => universalCatalogController.searchCatalog(req, res, next));

// Media Gallery
router.post("/items/:id/media", authorize("update", "catalog"), (req, res, next) => universalCatalogController.addMedia(req, res, next));
router.delete("/media/:mediaId", authorize("delete", "catalog"), (req, res, next) => universalCatalogController.deleteMedia(req, res, next));
router.put("/items/:id/media/reorder", authorize("update", "catalog"), (req, res, next) => universalCatalogController.reorderMedia(req, res, next));
router.put("/items/:id/media/:mediaId/primary", authorize("update", "catalog"), (req, res, next) => universalCatalogController.setPrimaryMedia(req, res, next));
router.post("/media/:mediaId/meta-cache", authorize("update", "catalog"), (req, res, next) => universalCatalogController.getOrCacheMetaMediaId(req, res, next));

// Add-On Groups & Add-Ons
router.get("/addon-groups", authorize("read", "catalog"), (req, res, next) => universalCatalogController.listAddonGroups(req, res, next));
router.post("/addon-groups", authorize("create", "catalog"), (req, res, next) => universalCatalogController.createAddonGroup(req, res, next));
router.put("/addon-groups/:id", authorize("update", "catalog"), (req, res, next) => universalCatalogController.updateAddonGroup(req, res, next));
router.delete("/addon-groups/:id", authorize("delete", "catalog"), (req, res, next) => universalCatalogController.deleteAddonGroup(req, res, next));
router.get("/applicable-addons", authorize("read", "catalog"), (req, res, next) => universalCatalogController.getApplicableAddons(req, res, next));

router.post("/addon-groups/:groupId/addons", authorize("create", "catalog"), (req, res, next) => universalCatalogController.createAddon(req, res, next));
router.put("/addons/:id", authorize("update", "catalog"), (req, res, next) => universalCatalogController.updateAddon(req, res, next));
router.delete("/addons/:id", authorize("delete", "catalog"), (req, res, next) => universalCatalogController.deleteAddon(req, res, next));

// Dynamic Pricing Rules & Promos
router.get("/pricing-rules", authorize("read", "catalog"), (req, res, next) => universalCatalogController.listPricingRules(req, res, next));
router.post("/pricing-rules", authorize("create", "catalog"), (req, res, next) => universalCatalogController.createPricingRule(req, res, next));
router.put("/pricing-rules/:id", authorize("update", "catalog"), (req, res, next) => universalCatalogController.updatePricingRule(req, res, next));
router.delete("/pricing-rules/:id", authorize("delete", "catalog"), (req, res, next) => universalCatalogController.deletePricingRule(req, res, next));

// Availability, Slots & Atomic Inventory Holds
router.get("/availability", authorize("read", "catalog"), (req, res, next) => universalCatalogController.checkAvailability(req, res, next));
router.get("/availability/check", authorize("read", "catalog"), (req, res, next) => universalCatalogController.checkAvailability(req, res, next));
router.post("/availability/check", authorize("read", "catalog"), (req, res, next) => universalCatalogController.checkAvailability(req, res, next));
router.get("/slots", authorize("read", "catalog"), (req, res, next) => universalCatalogController.listAvailabilitySlots(req, res, next));
router.get("/availability/slots", authorize("read", "catalog"), (req, res, next) => universalCatalogController.listAvailabilitySlots(req, res, next));
router.post("/slots", authorize("create", "catalog"), (req, res, next) => universalCatalogController.createAvailabilitySlot(req, res, next));
router.post("/availability/slots", authorize("create", "catalog"), (req, res, next) => universalCatalogController.createAvailabilitySlot(req, res, next));
router.post("/slots/generate", authorize("create", "catalog"), (req, res, next) => universalCatalogController.generateAvailabilitySlots(req, res, next));
router.post("/availability/slots/generate", authorize("create", "catalog"), (req, res, next) => universalCatalogController.generateAvailabilitySlots(req, res, next));

router.post("/holds", authorize("update", "catalog"), (req, res, next) => universalCatalogController.createHold(req, res, next));
router.post("/availability/hold", authorize("update", "catalog"), (req, res, next) => universalCatalogController.createHold(req, res, next));
router.post("/holds/:token/confirm", authorize("update", "catalog"), (req, res, next) => universalCatalogController.confirmHold(req, res, next));
router.post("/holds/:token/release", authorize("update", "catalog"), (req, res, next) => universalCatalogController.releaseHold(req, res, next));

// Pricing Quote Preview
router.post("/quote-preview", authorize("read", "catalog"), (req, res, next) => universalCatalogController.calculateQuote(req, res, next));
router.post("/quote", authorize("read", "catalog"), (req, res, next) => universalCatalogController.calculateQuote(req, res, next));

// 8 Industry Blueprints & Full Suite Seeder
router.get("/blueprints", authorize("read", "catalog"), (req, res, next) => universalCatalogController.listBlueprints(req, res, next));
router.post("/blueprints/seed", authorize("create", "catalog"), (req, res, next) => universalCatalogController.seedBlueprint(req, res, next));
router.post("/blueprints/import-full-suite", authorize("create", "catalog"), (req, res, next) => universalCatalogController.importFullSuite(req, res, next));

// Business Profile & Masters Setup
router.get(["/business-profile", "/profile"], authorize("read", "catalog"), (req, res, next) => universalCatalogController.getBusinessProfile(req, res, next));
router.put(["/business-profile", "/profile"], authorize("update", "catalog"), (req, res, next) => universalCatalogController.updateBusinessProfile(req, res, next));

export default router;