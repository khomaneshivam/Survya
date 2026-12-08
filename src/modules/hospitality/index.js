/**
 * Public entrypoint for the `hospitality` domain module.
 * All external modules and routes MUST import from this barrel rather than deep internal files.
 */
import hospitalityRoutes from "./routes/hospitalityRoutes.js";

import hospitalityController from "./controllers/hospitalityController.js";
import resortController from "./controllers/resortController.js";

import bookingAutomationService, { BookingAutomationService } from "./services/bookingAutomationService.js";
import hospitalityAvailabilityService from "./services/hospitalityAvailabilityService.js";
import hospitalityChatService from "./services/hospitalityChatService.js";
import hospitalityConfigService from "./services/hospitalityConfigService.js";
import hospitalityFlowEngine from "./services/hospitalityFlowEngine.js";
import hospitalityPricingService from "./services/hospitalityPricingService.js";
import inventoryService from "./services/inventoryService.js";
import quotationService from "./services/quotationService.js";

export {
  hospitalityRoutes,
  hospitalityController,
  resortController,
  bookingAutomationService,
  BookingAutomationService,
  hospitalityAvailabilityService,
  hospitalityChatService,
  hospitalityConfigService,
  hospitalityFlowEngine,
  hospitalityPricingService,
  inventoryService,
  quotationService
};
