import express from "express";
const router = express.Router();
import universalCatalogController from "../controllers/universalCatalogController.js";
import { authenticateToken, optionalAuth } from "../../../shared/index.js";

// Items & Gallery
router.get("/items", authenticateToken, (req, res, next) => universalCatalogController.listItems(req, res, next));
router.post("/items", authenticateToken, (req, res, next) => universalCatalogController.createItem(req, res, next));
router.get("/items/:id", authenticateToken, (req, res, next) => universalCatalogController.getItem(req, res, next));
router.put("/items/:id", authenticateToken, (req, res, next) => universalCatalogController.updateItem(req, res, next));
router.delete("/items/:id", authenticateToken, (req, res, next) => universalCatalogController.deleteItem(req, res, next));
router.get("/search", authenticateToken, (req, res, next) => universalCatalogController.searchCatalog(req, res, next));

// Media Gallery
router.post("/items/:id/media", authenticateToken, (req, res, next) => universalCatalogController.addMedia(req, res, next));
router.delete("/media/:mediaId", authenticateToken, (req, res, next) => universalCatalogController.deleteMedia(req, res, next));
router.put("/items/:id/media/reorder", authenticateToken, (req, res, next) => universalCatalogController.reorderMedia(req, res, next));
router.put("/items/:id/media/:mediaId/primary", authenticateToken, (req, res, next) => universalCatalogController.setPrimaryMedia(req, res, next));
router.post("/media/:mediaId/meta-cache", authenticateToken, (req, res, next) => universalCatalogController.getOrCacheMetaMediaId(req, res, next));

// Add-On Groups & Add-Ons
router.get("/addon-groups", authenticateToken, (req, res, next) => universalCatalogController.listAddonGroups(req, res, next));
router.post("/addon-groups", authenticateToken, (req, res, next) => universalCatalogController.createAddonGroup(req, res, next));
router.put("/addon-groups/:id", authenticateToken, (req, res, next) => universalCatalogController.updateAddonGroup(req, res, next));
router.delete("/addon-groups/:id", authenticateToken, (req, res, next) => universalCatalogController.deleteAddonGroup(req, res, next));
router.get("/applicable-addons", authenticateToken, (req, res, next) => universalCatalogController.getApplicableAddons(req, res, next));

router.post("/addon-groups/:groupId/addons", authenticateToken, (req, res, next) => universalCatalogController.createAddon(req, res, next));
router.put("/addons/:id", authenticateToken, (req, res, next) => universalCatalogController.updateAddon(req, res, next));
router.delete("/addons/:id", authenticateToken, (req, res, next) => universalCatalogController.deleteAddon(req, res, next));

// Dynamic Pricing Rules & Promos
router.get("/pricing-rules", authenticateToken, (req, res, next) => universalCatalogController.listPricingRules(req, res, next));
router.post("/pricing-rules", authenticateToken, (req, res, next) => universalCatalogController.createPricingRule(req, res, next));
router.put("/pricing-rules/:id", authenticateToken, (req, res, next) => universalCatalogController.updatePricingRule(req, res, next));
router.delete("/pricing-rules/:id", authenticateToken, (req, res, next) => universalCatalogController.deletePricingRule(req, res, next));

// Availability, Slots & Atomic Inventory Holds
router.get("/availability", authenticateToken, (req, res, next) => universalCatalogController.checkAvailability(req, res, next));
router.get("/availability/check", authenticateToken, (req, res, next) => universalCatalogController.checkAvailability(req, res, next));
router.post("/availability/check", authenticateToken, (req, res, next) => universalCatalogController.checkAvailability(req, res, next));
router.get("/slots", authenticateToken, (req, res, next) => universalCatalogController.listAvailabilitySlots(req, res, next));
router.get("/availability/slots", authenticateToken, (req, res, next) => universalCatalogController.listAvailabilitySlots(req, res, next));
router.post("/slots", authenticateToken, (req, res, next) => universalCatalogController.createAvailabilitySlot(req, res, next));
router.post("/availability/slots", authenticateToken, (req, res, next) => universalCatalogController.createAvailabilitySlot(req, res, next));
router.post("/slots/generate", authenticateToken, (req, res, next) => universalCatalogController.generateAvailabilitySlots(req, res, next));
router.post("/availability/slots/generate", authenticateToken, (req, res, next) => universalCatalogController.generateAvailabilitySlots(req, res, next));

router.post("/holds", authenticateToken, (req, res, next) => universalCatalogController.createHold(req, res, next));
router.post("/availability/hold", authenticateToken, (req, res, next) => universalCatalogController.createHold(req, res, next));
router.post("/holds/:token/confirm", authenticateToken, (req, res, next) => universalCatalogController.confirmHold(req, res, next));
router.post("/holds/:token/release", authenticateToken, (req, res, next) => universalCatalogController.releaseHold(req, res, next));

// Pricing Quote Preview
router.post("/quote-preview", authenticateToken, (req, res, next) => universalCatalogController.calculateQuote(req, res, next));
router.post("/quote", authenticateToken, (req, res, next) => universalCatalogController.calculateQuote(req, res, next));

// 8 Industry Blueprints & Full Suite Seeder
router.get("/blueprints", authenticateToken, (req, res, next) => universalCatalogController.listBlueprints(req, res, next));
router.post("/blueprints/seed", authenticateToken, (req, res, next) => universalCatalogController.seedBlueprint(req, res, next));
router.post("/blueprints/import-full-suite", authenticateToken, (req, res, next) => universalCatalogController.importFullSuite(req, res, next));

// Business Profile & Masters Setup
router.get(["/business-profile", "/profile"], authenticateToken, (req, res, next) => universalCatalogController.getBusinessProfile(req, res, next));
router.put(["/business-profile", "/profile"], authenticateToken, (req, res, next) => universalCatalogController.updateBusinessProfile(req, res, next));

export default router;