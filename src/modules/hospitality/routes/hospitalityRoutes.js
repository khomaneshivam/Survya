import express from "express";
const router = express.Router();
import controller from "../controllers/hospitalityController.js";
import { authenticateToken, requireWorkspaceAdmin, requireTenantAccess, authorize } from "../../../shared/index.js";
import { mediaUpload } from "../../../shared/index.js";
import { publicLimiter } from "../../../shared/index.js";

const withProperty = (req) => ({ entity_id: req.params?.id ? Number(req.params.id) : undefined });

/**
 * -------------------------------------------------------------------------
 * PUBLIC / CONVERSATIONAL CHAT ROUTES (Unauthenticated source of truth, rate-limited)
 * -------------------------------------------------------------------------
 */
router.get("/v1/public/hospitality/properties", publicLimiter, controller.publicSearchProperties);
router.get("/public/hospitality/properties", publicLimiter, controller.publicSearchProperties);
router.get("/v1/public/hospitality/properties/:id", publicLimiter, controller.publicGetProperty);
router.get("/public/hospitality/properties/:id", publicLimiter, controller.publicGetProperty);
router.get("/v1/public/hospitality/properties/:id/gallery", publicLimiter, controller.publicGetPropertyGallery);
router.get("/public/hospitality/properties/:id/gallery", publicLimiter, controller.publicGetPropertyGallery);
router.get("/v1/public/hospitality/properties/:id/rooms", publicLimiter, controller.publicGetRoomCategories);
router.get("/public/hospitality/properties/:id/rooms", publicLimiter, controller.publicGetRoomCategories);
router.get("/v1/public/hospitality/properties/:id/rooms/:roomId", publicLimiter, controller.publicGetRoomDetails);
router.get("/public/hospitality/properties/:id/rooms/:roomId", publicLimiter, controller.publicGetRoomDetails);
router.get("/v1/public/hospitality/properties/:id/availability", publicLimiter, controller.publicCheckAvailability);
router.get("/public/hospitality/properties/:id/availability", publicLimiter, controller.publicCheckAvailability);
router.post("/v1/public/hospitality/properties/:id/quote", publicLimiter, controller.publicCalculateQuote);
router.post("/public/hospitality/properties/:id/quote", publicLimiter, controller.publicCalculateQuote);
router.post("/v1/public/hospitality/chat-action", publicLimiter, controller.publicChatAction);
router.post("/public/hospitality/chat-action", publicLimiter, controller.publicChatAction);

// Public aliases under /hospitality/public/...
router.get("/v1/hospitality/public/properties", publicLimiter, controller.publicSearchProperties);
router.get("/hospitality/public/properties", publicLimiter, controller.publicSearchProperties);
router.get("/v1/hospitality/public/properties/:id", publicLimiter, controller.publicGetProperty);
router.get("/hospitality/public/properties/:id", publicLimiter, controller.publicGetProperty);
router.post("/v1/hospitality/public/chat-action", publicLimiter, controller.publicChatAction);
router.post("/hospitality/public/chat-action", publicLimiter, controller.publicChatAction);

/**
 * -------------------------------------------------------------------------
 * ADMINISTRATIVE PORTAL ROUTES (Secured with authenticateToken + requireTenantAccess + authorize)
 * -------------------------------------------------------------------------
 */

// Property Setup & Publishing Lifecycle
router.get("/v1/hospitality/properties", authenticateToken, requireTenantAccess, authorize("read", "hospitality"), controller.listProperties);
router.get("/hospitality/properties", authenticateToken, requireTenantAccess, authorize("read", "hospitality"), controller.listProperties);
router.post("/v1/hospitality/properties", authenticateToken, requireTenantAccess, authorize("create", "hospitality"), requireWorkspaceAdmin, controller.createProperty);
router.post("/hospitality/properties", authenticateToken, requireTenantAccess, authorize("create", "hospitality"), requireWorkspaceAdmin, controller.createProperty);
router.get("/v1/hospitality/properties/:id", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.getProperty);
router.get("/hospitality/properties/:id", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.getProperty);
router.put("/v1/hospitality/properties/:id", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updateProperty);
router.put("/hospitality/properties/:id", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updateProperty);
router.post("/v1/hospitality/properties/:id/archive", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.archiveProperty);
router.post("/hospitality/properties/:id/archive", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.archiveProperty);
router.post("/v1/hospitality/properties/:id/duplicate", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.duplicateProperty);
router.post("/hospitality/properties/:id/duplicate", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.duplicateProperty);
router.post("/v1/hospitality/properties/:id/publish", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.publishProperty);
router.post("/hospitality/properties/:id/publish", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.publishProperty);
router.post("/v1/hospitality/properties/:id/unpublish", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.unpublishProperty);
router.post("/hospitality/properties/:id/unpublish", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.unpublishProperty);
router.get("/v1/hospitality/properties/:id/overview", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.getSetupOverview);
router.get("/hospitality/properties/:id/overview", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.getSetupOverview);

// Room Categories
router.get("/v1/hospitality/properties/:id/room-categories", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listRoomCategories);
router.get("/hospitality/properties/:id/room-categories", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listRoomCategories);
router.get("/v1/hospitality/properties/:id/room-categories/:roomId", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.getRoomCategory);
router.get("/hospitality/properties/:id/room-categories/:roomId", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.getRoomCategory);
router.post("/v1/hospitality/properties/:id/room-categories", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.createRoomCategory);
router.post("/hospitality/properties/:id/room-categories", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.createRoomCategory);
router.put("/v1/hospitality/properties/:id/room-categories/:roomId", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updateRoomCategory);
router.put("/hospitality/properties/:id/room-categories/:roomId", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updateRoomCategory);
router.delete("/v1/hospitality/properties/:id/room-categories/:roomId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.archiveRoomCategory);
router.delete("/hospitality/properties/:id/room-categories/:roomId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.archiveRoomCategory);

// Room Photographs & Gallery
router.get("/v1/hospitality/properties/:id/room-categories/:roomId/images", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listRoomImages);
router.get("/hospitality/properties/:id/room-categories/:roomId/images", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listRoomImages);
router.post("/v1/hospitality/properties/:id/room-categories/:roomId/images", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, mediaUpload.single("image"), controller.uploadRoomImage);
router.post("/hospitality/properties/:id/room-categories/:roomId/images", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, mediaUpload.single("image"), controller.uploadRoomImage);
router.put("/v1/hospitality/properties/:id/room-categories/:roomId/images/:imageId/primary", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.setPrimaryRoomImage);
router.put("/hospitality/properties/:id/room-categories/:roomId/images/:imageId/primary", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.setPrimaryRoomImage);
router.post("/v1/hospitality/properties/:id/room-categories/:roomId/images/reorder", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.reorderRoomImages);
router.post("/hospitality/properties/:id/room-categories/:roomId/images/reorder", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.reorderRoomImages);
router.delete("/v1/hospitality/properties/:id/room-categories/:roomId/images/:imageId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteRoomImage);
router.delete("/hospitality/properties/:id/room-categories/:roomId/images/:imageId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteRoomImage);

// Property Photo Gallery & Imagery
router.get("/v1/hospitality/properties/:id/gallery", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.getPropertyGallery);
router.get("/hospitality/properties/:id/gallery", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.getPropertyGallery);
router.post("/v1/hospitality/properties/:id/gallery", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, mediaUpload.single("image"), controller.addPropertyGalleryImage);
router.post("/hospitality/properties/:id/gallery", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, mediaUpload.single("image"), controller.addPropertyGalleryImage);
router.put("/v1/hospitality/properties/:id/gallery/:imageId/primary", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.setPropertyGalleryPrimary);
router.put("/hospitality/properties/:id/gallery/:imageId/primary", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.setPropertyGalleryPrimary);
router.delete("/v1/hospitality/properties/:id/gallery/:imageId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deletePropertyGalleryImage);
router.delete("/hospitality/properties/:id/gallery/:imageId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deletePropertyGalleryImage);

// Physical Room Numbers (Keys)
router.get("/v1/hospitality/properties/:id/physical-rooms", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listPhysicalRooms);
router.get("/hospitality/properties/:id/physical-rooms", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listPhysicalRooms);
router.post("/v1/hospitality/properties/:id/physical-rooms", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.createPhysicalRoom);
router.post("/hospitality/properties/:id/physical-rooms", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.createPhysicalRoom);
router.put("/v1/hospitality/properties/:id/physical-rooms/:roomId", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updatePhysicalRoom);
router.put("/hospitality/properties/:id/physical-rooms/:roomId", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updatePhysicalRoom);
router.delete("/v1/hospitality/properties/:id/physical-rooms/:roomId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deletePhysicalRoom);
router.delete("/hospitality/properties/:id/physical-rooms/:roomId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deletePhysicalRoom);

// Facilities
router.get("/v1/hospitality/properties/:id/facilities", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listFacilities);
router.get("/hospitality/properties/:id/facilities", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listFacilities);
router.put("/v1/hospitality/properties/:id/facilities", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.syncFacilities);
router.put("/hospitality/properties/:id/facilities", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.syncFacilities);
router.post("/v1/hospitality/properties/:id/facilities", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.addFacility);
router.post("/hospitality/properties/:id/facilities", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.addFacility);
router.put("/v1/hospitality/properties/:id/facilities/:facilityId", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updateFacility);
router.put("/hospitality/properties/:id/facilities/:facilityId", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updateFacility);
router.delete("/v1/hospitality/properties/:id/facilities/:facilityId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteFacility);
router.delete("/hospitality/properties/:id/facilities/:facilityId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteFacility);

// Policies & FAQs
router.get("/v1/hospitality/properties/:id/policies", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listPolicies);
router.get("/hospitality/properties/:id/policies", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listPolicies);
router.post("/v1/hospitality/properties/:id/policies", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.upsertPolicy);
router.post("/hospitality/properties/:id/policies", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.upsertPolicy);
router.get("/v1/hospitality/properties/:id/faqs", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listFaqs);
router.get("/hospitality/properties/:id/faqs", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listFaqs);
router.post("/v1/hospitality/properties/:id/faqs", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.createFaq);
router.post("/hospitality/properties/:id/faqs", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.createFaq);
router.put("/v1/hospitality/properties/:id/faqs/:faqId", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updateFaq);
router.put("/hospitality/properties/:id/faqs/:faqId", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updateFaq);
router.delete("/v1/hospitality/properties/:id/faqs/:faqId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteFaq);
router.delete("/hospitality/properties/:id/faqs/:faqId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteFaq);

// Availability & Inventory
router.get("/v1/hospitality/properties/:id/inventory/grid", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.getInventoryGrid);
router.get("/hospitality/properties/:id/inventory/grid", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.getInventoryGrid);
router.post("/v1/hospitality/properties/:id/inventory/bulk-update", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.bulkUpdateInventory);
router.post("/hospitality/properties/:id/inventory/bulk-update", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.bulkUpdateInventory);
router.get("/v1/hospitality/properties/:id/inventory/blocks", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listInventoryBlocks);
router.get("/hospitality/properties/:id/inventory/blocks", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listInventoryBlocks);
router.post("/v1/hospitality/properties/:id/inventory/blocks", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.createInventoryBlock);
router.post("/hospitality/properties/:id/inventory/blocks", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.createInventoryBlock);
router.post("/v1/hospitality/properties/:id/inventory/blocks/:blockId/release", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.releaseInventoryBlock);
router.post("/hospitality/properties/:id/inventory/blocks/:blockId/release", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.releaseInventoryBlock);
router.get("/v1/hospitality/properties/:id/inventory/check", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.checkAvailability);
router.get("/hospitality/properties/:id/inventory/check", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.checkAvailability);

// Rates & Pricing
router.get("/v1/hospitality/properties/:id/rate-plans", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listRatePlans);
router.get("/hospitality/properties/:id/rate-plans", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listRatePlans);
router.post("/v1/hospitality/properties/:id/rate-plans", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.createRatePlan);
router.post("/hospitality/properties/:id/rate-plans", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.createRatePlan);
router.put("/v1/hospitality/properties/:id/rate-plans/:planId", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updateRatePlan);
router.put("/hospitality/properties/:id/rate-plans/:planId", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updateRatePlan);
router.delete("/v1/hospitality/properties/:id/rate-plans/:planId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteRatePlan);
router.delete("/hospitality/properties/:id/rate-plans/:planId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteRatePlan);

router.get("/v1/hospitality/properties/:id/seasonal-rates", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listSeasonalRates);
router.get("/hospitality/properties/:id/seasonal-rates", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listSeasonalRates);
router.post("/v1/hospitality/properties/:id/seasonal-rates", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.createSeasonalRate);
router.post("/hospitality/properties/:id/seasonal-rates", authenticateToken, requireTenantAccess, authorize("create", "hospitality", withProperty), requireWorkspaceAdmin, controller.createSeasonalRate);
router.put("/v1/hospitality/properties/:id/seasonal-rates/:seasonId", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updateSeasonalRate);
router.put("/hospitality/properties/:id/seasonal-rates/:seasonId", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.updateSeasonalRate);
router.delete("/v1/hospitality/properties/:id/seasonal-rates/:seasonId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteSeasonalRate);
router.delete("/hospitality/properties/:id/seasonal-rates/:seasonId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteSeasonalRate);

router.get("/v1/hospitality/properties/:id/daily-rates", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listDailyRates);
router.get("/hospitality/properties/:id/daily-rates", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listDailyRates);
router.post("/v1/hospitality/properties/:id/daily-rates", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.upsertDailyRate);
router.post("/hospitality/properties/:id/daily-rates", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.upsertDailyRate);
router.post("/v1/hospitality/properties/:id/daily-rates/bulk", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.bulkUpsertDailyRates);
router.post("/hospitality/properties/:id/daily-rates/bulk", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.bulkUpsertDailyRates);
router.delete("/v1/hospitality/properties/:id/daily-rates/:dailyRateId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteDailyRate);
router.delete("/hospitality/properties/:id/daily-rates/:dailyRateId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteDailyRate);

router.get("/v1/hospitality/properties/:id/tax-rules", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listTaxRules);
router.get("/hospitality/properties/:id/tax-rules", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.listTaxRules);
router.post("/v1/hospitality/properties/:id/tax-rules", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.upsertTaxRule);
router.post("/hospitality/properties/:id/tax-rules", authenticateToken, requireTenantAccess, authorize("update", "hospitality", withProperty), requireWorkspaceAdmin, controller.upsertTaxRule);
router.delete("/v1/hospitality/properties/:id/tax-rules/:ruleId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteTaxRule);
router.delete("/hospitality/properties/:id/tax-rules/:ruleId", authenticateToken, requireTenantAccess, authorize("delete", "hospitality", withProperty), requireWorkspaceAdmin, controller.deleteTaxRule);

router.post("/v1/hospitality/properties/:id/quote", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.calculateQuote);
router.post("/hospitality/properties/:id/quote", authenticateToken, requireTenantAccess, authorize("read", "hospitality", withProperty), controller.calculateQuote);

export default router;