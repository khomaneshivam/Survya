/**
 * Public entrypoint for the `ecommerce` domain module.
 * All external modules and routes MUST import from this barrel rather than deep internal files.
 */
import ecomRoutes from "./routes/ecomRoutes.js";

import ecomController from "./controllers/ecomController.js";

import ecomAnalyticsService from "./services/ecomAnalyticsService.js";
import ecomBlueprintService from "./services/ecomBlueprintService.js";
import ecomCartCheckoutService, { findAbandonedCarts } from "./services/ecomCartCheckoutService.js";
import ecomCatalogService from "./services/ecomCatalogService.js";
import ecomInventoryService from "./services/ecomInventoryService.js";
import ecomInvoiceService from "./services/ecomInvoiceService.js";
import ecomOrderFulfillmentService from "./services/ecomOrderFulfillmentService.js";
import ecomPaymentService from "./services/ecomPaymentService.js";
import ecomPricingEngine from "./services/ecomPricingEngine.js";
import ecomProcurementService from "./services/ecomProcurementService.js";
import ecomPublicStorefrontService from "./services/ecomPublicStorefrontService.js";
import ecomReturnsService from "./services/ecomReturnsService.js";
import ecomStoreService, { getOrCreateStore } from "./services/ecomStoreService.js";

export {
  ecomRoutes,
  ecomController,
  ecomAnalyticsService,
  ecomBlueprintService,
  ecomCartCheckoutService,
  findAbandonedCarts,
  ecomCatalogService,
  ecomInventoryService,
  ecomInvoiceService,
  ecomOrderFulfillmentService,
  ecomPaymentService,
  ecomPricingEngine,
  ecomProcurementService,
  ecomPublicStorefrontService,
  ecomReturnsService,
  ecomStoreService,
  getOrCreateStore
};
