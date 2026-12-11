/**
 * Shared Platform Core Public Entrypoint (`src/shared/index.js`).
 * Domain modules MUST import shared config, DB, errors, middleware, events, and utilities
 * exclusively through this barrel (or relative files within src/shared/).
 */

export { config } from "./config/env.js";
export {
  db,
  getDb,
  initializeDatabase,
  getSetting,
  setSetting,
  getAllSettings,
  __setMockDatabase,
  __resetDatabase
} from "./db/database.js";
export { getAsyncPool, withTransaction, closeAsyncPool, __setMockAsyncPool } from "./db/asyncDb.js";
export { createMysqlDatabase } from "./db/mysqlAdapter.js";
export {
  TABLE_SCHEMAS,
  INDEXES,
  runColumnMigrations,
  seedDefaults,
  initSchema,
  registerSchemaSeedHook
} from "./db/schema.js";

export { AppError } from "./errors/AppError.js";
export { asyncHandler, errorMiddleware } from "./errors/asyncHandler.js";
export { internalEventBus, DOMAIN_EVENTS } from "./events/internalEventBus.js";

export { PROJECT_ROOT, getFilename, getDirname, resolveFromRoot, readJsonRelative } from "./utils/esmPath.js";
export { cleanPhone } from "./utils/phoneUtil.js";
export { default as cryptoUtil, encrypt, decrypt, isEncrypted, hashPhone } from "./utils/cryptoUtil.js";
export { logEvent, correlationMiddleware } from "./utils/logger.js";
export { writeAuditLog } from "./utils/auditLogger.js";
export { getBuildInfo } from "./utils/buildInfo.js";
export { generateQrMatrix, generateQrSvg } from "./utils/qrCodeUtil.js";
export { TimeUtil, timeUtil, parseMysqlUtcTimestamp } from "./utils/timeUtil.js";

export {
  authenticateToken,
  authenticateStreamToken,
  requireAdmin,
  requireWorkspaceAdmin,
  requireTenantAccess,
  isPlatformAdmin,
  isWorkspaceAdmin,
  optionalAuth,
  getScopedUserId
} from "./middleware/authMiddleware.js";
export {
  PERMISSIONS,
  PLATFORM_PERMISSIONS,
  ALL_PLATFORM_PERMS,
  ROLE_PERMISSION_MATRIX,
  resolvePermissionsForUser,
  resolvePlatformPermissionsForUser,
  userHasPermission,
  userHasPlatformPermission,
  requirePermission,
  requirePlatformPermission,
  requireRole
} from "./middleware/rbacMiddleware.js";
export {
  CANONICAL_ROLES,
  getSystemDefaultPolicies,
  normalizeAbacRole,
  normalizeSubjectAttributes,
  buildAbacSubject,
  parseJsonSafe,
  evaluateConditionTree,
  loadActivePoliciesForTenant,
  evaluateAbac,
  authorize
} from "./security/abacEngine.js";
export {
  normalizeIpString,
  checkIpBlockedReason,
  assertUrlSafeSync,
  resolveAndPinHost,
  safeFetch
} from "./security/safeUrlResolver.js";
export {
  authLimiter,
  broadcastLimiter,
  uploadLimiter,
  apiLimiter,
  publicLimiter,
  MemoryRateLimiter
} from "./middleware/rateLimiter.js";
export { securityHeaders } from "./middleware/securityHeaders.js";
export { contactUpload, mediaUpload, onboardingSpreadsheetUpload } from "./middleware/uploadMiddleware.js";

export {
  BUSINESS_TYPES,
  normalizeBusinessTypeCode,
  getBusinessTypeProfile,
  listBusinessTypeCapabilities,
  syncBusinessTypeCapabilitiesToDb
} from "./services/businessTypeRegistry.js";
export {
  default as entitlementService,
  PLAN_MODULE_DEFAULTS,
  getTenantEntitlements,
  setTenantModuleEntitlement,
  assertModuleEntitled,
  requireModuleEntitlement
} from "./services/entitlementService.js";
export {
  parseExcelBuffer,
  detectPhoneColumn,
  detectNameColumn,
  generateCampaignReportExcel,
  isSupportedFile,
  getFileType
} from "./services/excelService.js";
export * as excelService from "./services/excelService.js";
export {
  escapeCsvFormulaCell,
  neutralizeFormulaText,
  validateSpreadsheetFile,
  inspectXlsxZipSecurity,
  parseExplicitDate,
  parseSpreadsheetSafely
} from "./services/excelSecurityUtil.js";
export * as excelSecurityUtil from "./services/excelSecurityUtil.js";
export { GoogleSheetService, googleSheetService } from "./services/googleSheetService.js";
export {
  ENTITY_CONFIGS,
  resolveEntityKey,
  listDeletedItems,
  restoreItem,
  hardDeleteItem
} from "./services/recycleBinService.js";
export { default as recycleBinService } from "./services/recycleBinService.js";
export { MasterCacheService, masterCacheService } from "./services/masterCacheService.js";
export { MasterDataService, masterDataService } from "./services/masterDataService.js";
export { default as jobQueueService, enqueueJob } from "./services/jobQueueService.js";
export { JobWorkerEngine, jobWorkerEngine } from "./services/jobWorkerEngine.js";
export { SchedulerService, schedulerService, stopSchedulers } from "./services/schedulerService.js";

export { default as systemController } from "./controllers/systemController.js";
export { default as uploadController } from "./controllers/uploadController.js";
export { default as masterRoutes } from "./routes/masterRoutes.js";
export { default as jobQueueRoutes } from "./routes/jobQueueRoutes.js";
