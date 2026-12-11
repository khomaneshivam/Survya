/**
 * Public entrypoint for the `onboarding` domain module.
 * Platform-admin-only intelligent customer onboarding & provisioning subsystem.
 */
import adminOnboardingRoutes from "./routes/adminOnboardingRoutes.js";
import adminCustomerController from "./controllers/adminCustomerController.js";
import customerSetupController from "./controllers/customerSetupController.js";
import customerDirectoryService from "./services/customerDirectoryService.js";
import setupSessionService, { SETUP_STATES } from "./services/setupSessionService.js";
import sourcePolicyService, {
  SOURCE_TYPES,
  POLICY_CLASSES,
  evaluateSourceFieldPolicy,
  filterForAiProcessing,
  filterForPermanentPersistence,
  sanitizeForAuditLog,
  registerImportSource,
  purgeExpiredImportSources
} from "./services/sourcePolicyService.js";
import excelTemplateGeneratorService from "./services/excelTemplateGeneratorService.js";
import spreadsheetImportService from "./services/spreadsheetImportService.js";
import spreadsheetMappingService from "./services/spreadsheetMappingService.js";
import businessConfigValidator from "./services/businessConfigValidator.js";
import importConflictResolver from "./services/importConflictResolver.js";
import domainProvisioningService from "./services/domainProvisioningService.js";
import { applyHospitalityProposal } from "./services/adapters/hospitalityProvisioningAdapter.js";
import { applyRestaurantProposal } from "./services/adapters/restaurantProvisioningAdapter.js";
import { applyServiceProposal } from "./services/adapters/serviceProvisioningAdapter.js";
import googlePlacesProvider from "./services/googlePlacesProvider.js";
import websiteExtractionService from "./services/websiteExtractionService.js";
import structuredExtractionService from "./services/structuredExtractionService.js";
import studioSetupProvisioningService from "./services/studioSetupProvisioningService.js";
import onboardingReadinessService from "./services/onboardingReadinessService.js";
import importRollbackService from "./services/importRollbackService.js";
import onboardingJobHandlers from "./services/onboardingJobHandlers.js";

export {
  adminOnboardingRoutes,
  adminCustomerController,
  customerSetupController,
  customerDirectoryService,
  setupSessionService,
  SETUP_STATES,
  sourcePolicyService,
  SOURCE_TYPES,
  POLICY_CLASSES,
  evaluateSourceFieldPolicy,
  filterForAiProcessing,
  filterForPermanentPersistence,
  sanitizeForAuditLog,
  registerImportSource,
  purgeExpiredImportSources,
  excelTemplateGeneratorService,
  spreadsheetImportService,
  spreadsheetMappingService,
  businessConfigValidator,
  importConflictResolver,
  domainProvisioningService,
  applyHospitalityProposal,
  applyRestaurantProposal,
  applyServiceProposal,
  googlePlacesProvider,
  websiteExtractionService,
  structuredExtractionService,
  studioSetupProvisioningService,
  onboardingReadinessService,
  importRollbackService,
  onboardingJobHandlers
};
