/**
 * Public entrypoint for the `auth-tenants` domain module.
 * All external modules and routes MUST import from this barrel rather than deep internal files.
 */
import adminRoutes from "./routes/adminRoutes.js";
import agencyRoutes from "./routes/agencyRoutes.js";
import billingRoutes from "./routes/billingRoutes.js";
import payoutRoutes from "./routes/payoutRoutes.js";

import adminController from "./controllers/adminController.js";
import agencyController from "./controllers/agencyController.js";
import authController from "./controllers/authController.js";
import payoutController from "./controllers/payoutController.js";
import reportsController from "./controllers/reportsController.js";
import sarvyaConnectController from "./controllers/sarvyaConnectController.js";
import settingsController from "./controllers/settingsController.js";
import workspaceTeamController from "./controllers/workspaceTeamController.js";
import abacController from "./controllers/abacController.js";

import billingService from "./services/billingService.js";
import complianceService from "./services/complianceService.js";
import domainProfileService from "./services/domainProfileService.js";
import metaRateService from "./services/metaRateService.js";
import paymentPayoutService from "./services/paymentPayoutService.js";
import reviewBoosterSettingsService, {
  validateNoShorteners,
  validateWaMePhoneInput,
  normalizePhoneToE164Digits,
  validateGbpActionUrl,
  validateGoogleReviewUrl
} from "./services/reviewBoosterSettingsService.js";

export {
  adminRoutes,
  agencyRoutes,
  billingRoutes,
  payoutRoutes,
  adminController,
  agencyController,
  authController,
  payoutController,
  reportsController,
  sarvyaConnectController,
  settingsController,
  workspaceTeamController,
  abacController,
  billingService,
  complianceService,
  domainProfileService,
  metaRateService,
  paymentPayoutService,
  reviewBoosterSettingsService,
  validateNoShorteners,
  validateWaMePhoneInput,
  normalizePhoneToE164Digits,
  validateGbpActionUrl,
  validateGoogleReviewUrl
};
