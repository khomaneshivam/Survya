import express from "express";
import {
  authenticateToken,
  requireAdmin,
  requirePlatformPermission,
  PLATFORM_PERMISSIONS,
  onboardingSpreadsheetUpload
} from "../../../shared/index.js";
import adminCustomerController from "../controllers/adminCustomerController.js";
import customerSetupController from "../controllers/customerSetupController.js";

const router = express.Router();

// Strict Platform Administrator Perimeter on ALL onboarding endpoints:
// 1. authenticateToken -> 401 when unauthenticated
// 2. requireAdmin -> 403 for USER / AGENT / MANAGER / TENANT_ADMIN / OWNER
router.use(authenticateToken, requireAdmin);

// Customer Directory & Platform Onboarding Capabilities
router.get(
  "/provider-status",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => adminCustomerController.getProviderStatus(req, res, next)
);

router.get(
  "/templates",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => adminCustomerController.listTemplates(req, res, next)
);

router.get(
  "/templates/:domain/download",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => adminCustomerController.downloadTemplate(req, res, next)
);

router.get(
  "/",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => adminCustomerController.listCustomers(req, res, next)
);

router.post(
  "/",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_SETUP),
  (req, res, next) => adminCustomerController.createCustomer(req, res, next)
);

router.get(
  "/:customerId",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => adminCustomerController.getCustomerDetail(req, res, next)
);

// Setup Session Lifecycle & Context-Locked Operations
router.post(
  "/:customerId/setup",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_SETUP),
  (req, res, next) => customerSetupController.startOrResumeSetup(req, res, next)
);

router.get(
  "/:customerId/setup",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => customerSetupController.getActiveSetup(req, res, next)
);

router.get(
  "/:customerId/setup/history",
  requirePlatformPermission([PLATFORM_PERMISSIONS.CUSTOMERS_SETUP_AUDIT, PLATFORM_PERMISSIONS.CUSTOMERS_READ]),
  (req, res, next) => customerSetupController.getHistory(req, res, next)
);

router.get(
  "/:customerId/setup/:setupId",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => customerSetupController.getSetupById(req, res, next)
);

router.put(
  "/:customerId/setup/:setupId/domain",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_SETUP),
  (req, res, next) => customerSetupController.updateDomain(req, res, next)
);

router.put(
  "/:customerId/setup/:setupId/manual",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_SETUP),
  (req, res, next) => customerSetupController.saveManualConfig(req, res, next)
);

// Spreadsheet Import, Mapping, Validation, Conflict Resolution & Draft Apply
router.post(
  "/:customerId/setup/:setupId/import-file",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_IMPORT),
  onboardingSpreadsheetUpload,
  (req, res, next) => customerSetupController.uploadSpreadsheet(req, res, next)
);

router.get(
  "/:customerId/setup/:setupId/mappings",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => customerSetupController.getMappings(req, res, next)
);

router.put(
  "/:customerId/setup/:setupId/mappings",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_IMPORT),
  (req, res, next) => customerSetupController.saveMappings(req, res, next)
);

router.post(
  "/:customerId/setup/:setupId/validate",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_IMPORT),
  (req, res, next) => customerSetupController.validateSetup(req, res, next)
);

router.get(
  "/:customerId/setup/:setupId/errors/download",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => customerSetupController.downloadValidationErrors(req, res, next)
);

router.get(
  "/:customerId/setup/:setupId/preview",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => customerSetupController.getPreviewProposal(req, res, next)
);

router.put(
  "/:customerId/setup/:setupId/proposal",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_SETUP),
  (req, res, next) => customerSetupController.resolveProposal(req, res, next)
);

router.post(
  "/:customerId/setup/:setupId/apply",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_IMPORT_APPLY),
  (req, res, next) => customerSetupController.applyDraft(req, res, next)
);

// Discovery & Website Extraction
router.post(
  "/:customerId/setup/:setupId/discover",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_IMPORT),
  (req, res, next) => customerSetupController.discoverBusiness(req, res, next)
);

router.post(
  "/:customerId/setup/:setupId/discover/confirm",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_SETUP),
  (req, res, next) => customerSetupController.confirmDiscovery(req, res, next)
);

router.post(
  "/:customerId/setup/:setupId/extract",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_IMPORT),
  (req, res, next) => customerSetupController.extractWebsite(req, res, next)
);

router.post(
  "/:customerId/setup/:setupId/ai-extract",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_IMPORT),
  (req, res, next) => customerSetupController.runAiExtraction(req, res, next)
);

// Readiness, Authenticated Draft Preview, Verification Tests & Controlled Publish
router.get(
  "/:customerId/setup/:setupId/readiness",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => customerSetupController.getReadiness(req, res, next)
);

router.get(
  "/:customerId/setup/:setupId/preview-experience",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => customerSetupController.getAuthenticatedPreview(req, res, next)
);

router.post(
  "/:customerId/setup/:setupId/test",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_SETUP),
  (req, res, next) => customerSetupController.runVerificationTests(req, res, next)
);

router.post(
  "/:customerId/setup/:setupId/publish",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_SETUP_PUBLISH),
  (req, res, next) => customerSetupController.publishConfiguration(req, res, next)
);

// Async Background Jobs, Cancellation & Controlled Rollback
router.get(
  "/:customerId/setup/:setupId/jobs",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => customerSetupController.listJobs(req, res, next)
);

router.post(
  "/:customerId/setup/:setupId/jobs/:jobId/cancel",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_SETUP),
  (req, res, next) => customerSetupController.cancelJob(req, res, next)
);

router.get(
  "/:customerId/setup/:setupId/rollback/impact",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_READ),
  (req, res, next) => customerSetupController.getRollbackImpact(req, res, next)
);

router.post(
  "/:customerId/setup/:setupId/rollback",
  requirePlatformPermission(PLATFORM_PERMISSIONS.CUSTOMERS_SETUP_ROLLBACK),
  (req, res, next) => customerSetupController.executeRollback(req, res, next)
);

export default router;
