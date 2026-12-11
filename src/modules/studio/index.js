/**
 * Public entrypoint for the `studio` domain module.
 * All external modules and routes MUST import from this barrel rather than deep internal files.
 */
import commerceRoutes from "./routes/commerceRoutes.js";
import inappExperienceRoutes from "./routes/inappExperienceRoutes.js";
import publicInappRoutes from "./routes/publicInappRoutes.js";
import studioRoutes from "./routes/studioRoutes.js";
import universalCatalogRoutes from "./routes/universalCatalogRoutes.js";
import universalFulfillmentRoutes from "./routes/universalFulfillmentRoutes.js";

import catalogController from "./controllers/catalogController.js";
import inappExperienceController, { InappExperienceController } from "./controllers/inappExperienceController.js";
import inappRuntimeController from "./controllers/inappRuntimeController.js";
import studioController, { StudioController } from "./controllers/studioController.js";
import unifiedOrderController from "./controllers/unifiedOrderController.js";
import universalCatalogController from "./controllers/universalCatalogController.js";

import catalogService from "./services/catalogService.js";
import unifiedOrderService, { createOrder } from "./services/unifiedOrderService.js";
import universalTemplateSeeds, {
  RESORT_BOOKING_TEMPLATE,
  B2B_LEAD_QUALIFICATION_TEMPLATE,
  seedTemplateCatalog
} from "./services/universalTemplateSeeds.js";

import inappCallService from "./services/inapp/inappCallService.js";
import inappExperienceService, { InappExperienceService } from "./services/inapp/inappExperienceService.js";
import inappNegotiationService from "./services/inapp/inappNegotiationService.js";
import inappRuntimeService from "./services/inapp/inappRuntimeService.js";
import inappSseManager from "./services/inapp/inappSseManager.js";
import inappValidator, { validateFormSubmission } from "./services/inapp/inappValidator.js";
import publicSsrService from "./services/inapp/publicSsrService.js";

import businessGoalService from "./services/studio/businessGoalService.js";
import continuationTokenService from "./services/studio/continuationTokenService.js";
import conversationalComponentRegistry, {
  COMPONENT_TYPES,
  validateComponentTurnInput
} from "./services/studio/conversationalComponentRegistry.js";
import emailNotificationService from "./services/studio/emailNotificationService.js";
import experienceGovernanceService from "./services/studio/experienceGovernanceService.js";
import gbpKitService from "./services/studio/gbpKitService.js";
import industryBlueprintService from "./services/studio/industryBlueprintService.js";
import studioAnalyticsService from "./services/studio/studioAnalyticsService.js";
import studioExperienceService from "./services/studio/studioExperienceService.js";
import transcriptHelper from "./services/studio/transcriptHelper.js";

import unifiedCatalogService from "./services/universal/unifiedCatalogService.js";
import universalAvailabilityService from "./services/universal/universalAvailabilityService.js";
import universalCatalogService, {
  SECTOR_BLUEPRINTS,
  importFullIndustrySuite
} from "./services/universal/universalCatalogService.js";
import universalFulfillmentService from "./services/universal/universalFulfillmentService.js";
import universalPricingService from "./services/universal/universalPricingService.js";

export { SECTOR_BLUEPRINTS, importFullIndustrySuite };

export {
  commerceRoutes,
  inappExperienceRoutes,
  publicInappRoutes,
  studioRoutes,
  universalCatalogRoutes,
  universalFulfillmentRoutes,
  catalogController,
  inappExperienceController,
  InappExperienceController,
  inappRuntimeController,
  studioController,
  StudioController,
  unifiedOrderController,
  universalCatalogController,
  catalogService,
  unifiedOrderService,
  createOrder,
  universalTemplateSeeds,
  RESORT_BOOKING_TEMPLATE,
  B2B_LEAD_QUALIFICATION_TEMPLATE,
  seedTemplateCatalog,
  inappCallService,
  inappExperienceService,
  InappExperienceService,
  inappNegotiationService,
  inappRuntimeService,
  inappSseManager,
  inappValidator,
  validateFormSubmission,
  publicSsrService,
  businessGoalService,
  continuationTokenService,
  conversationalComponentRegistry,
  COMPONENT_TYPES,
  validateComponentTurnInput,
  emailNotificationService,
  experienceGovernanceService,
  gbpKitService,
  industryBlueprintService,
  studioAnalyticsService,
  studioExperienceService,
  transcriptHelper,
  unifiedCatalogService,
  universalAvailabilityService,
  universalCatalogService,
  universalFulfillmentService,
  universalPricingService
};
