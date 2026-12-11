import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
const router = express.Router();

import {
  authenticateToken,
  requireAdmin,
  requireWorkspaceAdmin,
  requireTenantAccess,
  requireRole,
  requirePermission,
  authorize,
  evaluateAbac,
  buildAbacSubject,
  writeAuditLog,
  PERMISSIONS,
  authenticateStreamToken,
  optionalAuth,
  isPlatformAdmin,
  authLimiter,
  broadcastLimiter,
  uploadLimiter,
  apiLimiter,
  systemController,
  uploadController,
  parseExcelBuffer,
  getSetting,
  db,
  PROJECT_ROOT
} from "../shared/index.js";
import {
  adminRoutes,
  agencyRoutes,
  billingRoutes,
  payoutRoutes,
  authController,
  adminController,
  settingsController,
  workspaceTeamController,
  abacController,
  reportsController,
  sarvyaConnectController
} from "../modules/auth-tenants/index.js";
import {
  chatLinkRoutes,
  embeddedSignupRoutes,
  templateRoutes,
  templateLibraryRoutes,
  templateInstallationRoutes,
  broadcastController,
  campaignController,
  templateController,
  webhookController,
  whatsappCommandController,
  whatsappLineController,
  broadcastEngine,
  metaWhatsAppService,
  webhookService,
  uploadMedia,
  cleanPhone,
  downloadAndSaveInboundMedia
} from "../modules/whatsapp/index.js";
import {
  conversationFlowRoutes,
  flowPreviewRoutes,
  automationController,
  flowController,
  workflowTriggerService
} from "../modules/workflows/index.js";
import { hospitalityRoutes, resortController } from "../modules/hospitality/index.js";
import { ecomRoutes } from "../modules/ecommerce/index.js";
import { aiAssistantRoutes, crmPipelineRoutes, crmPipelineController, formsRoutes } from "../modules/crm-inbox/index.js";
import { commerceRoutes, inappExperienceRoutes, publicInappRoutes, inappSseManager } from "../modules/studio/index.js";
import { adminOnboardingRoutes } from "../modules/onboarding/index.js";
// multer imported above
// fs imported above
// path imported above
// router initialized above

// shared controllers & middleware imported at module top
// imported at module top
// imported at module top
// imported at module top
// imported at module top
// imported at module top
// imported at module top
// imported at module top
// imported at module top
// imported at module top
// imported at module top
// imported at module top
// imported at module top
// imported at module top

// Protect all API routes with general rate limiter (300 requests / min per client)
router.use(apiLimiter);

// =========================================================================
// 1. AUTHENTICATION & PROFILE
// =========================================================================
router.get("/auth/domains", (req, res, next) => authController.listPublicDomains(req, res, next));
router.post("/auth/register", authLimiter, (req, res, next) => authController.register(req, res, next));
router.post("/auth/login", authLimiter, (req, res, next) => authController.login(req, res, next));
router.post("/auth/forgot-password", authLimiter, (req, res, next) => authController.forgotPassword(req, res, next));
router.post("/auth/verify-reset-token", authLimiter, (req, res, next) => authController.verifyResetToken(req, res, next));
router.post("/auth/reset-password", authLimiter, (req, res, next) => authController.resetPassword(req, res, next));
router.post("/auth/change-password", authenticateToken, authLimiter, (req, res, next) => authController.changePassword(req, res, next));
router.get("/auth/me", authenticateToken, (req, res, next) => authController.getMe(req, res, next));
router.post("/auth/profile", authenticateToken, (req, res, next) => authController.updateProfile(req, res, next));
router.get(["/v1/auth/permissions", "/auth/permissions"], authenticateToken, (req, res, next) => abacController.getCallerPermissions(req, res, next));

// ABAC Policies, Member Attributes & Policy Simulator
router.get("/v1/abac/policies", authenticateToken, requireTenantAccess, authorize("read", "abac_policy"), (req, res, next) => abacController.listPolicies(req, res, next));
router.post("/v1/abac/policies", authenticateToken, requireTenantAccess, authorize("create", "abac_policy"), (req, res, next) => abacController.createPolicy(req, res, next));
router.put("/v1/abac/policies/:id", authenticateToken, requireTenantAccess, authorize("update", "abac_policy"), (req, res, next) => abacController.updatePolicy(req, res, next));
router.delete("/v1/abac/policies/:id", authenticateToken, requireTenantAccess, authorize("delete", "abac_policy"), (req, res, next) => abacController.deletePolicy(req, res, next));
router.put("/v1/team/:userId/attributes", authenticateToken, requireTenantAccess, authorize("manage", "team"), (req, res, next) => abacController.updateMemberAttributes(req, res, next));
router.post("/v1/abac/simulate", authenticateToken, requireTenantAccess, authorize("read", "abac_policy"), (req, res, next) => abacController.simulatePolicyDecision(req, res, next));
router.post("/v1/discounts/approve", authenticateToken, requireTenantAccess, authorize("approve_discount", "discount"), (req, res) => {
  return res.status(200).json({
    success: true,
    message: "Discount approval authorized by policy.",
    data: {
      discount_pct: Number(req.body?.discount_pct ?? req.body?.discountPct ?? 0),
      decision: req.abacDecision?.decision || "ALLOW"
    }
  });
});

// =========================================================================
// 2. MASTER ADMIN & USER/PHONE MANAGEMENT
// =========================================================================
router.use("/admin/customers", adminOnboardingRoutes);
router.use("/v1/admin/customers", adminOnboardingRoutes);
router.use("/admin", adminRoutes);
router.use("/ai", aiAssistantRoutes);
router.use("/v1/ai", aiAssistantRoutes);

router.get("/admin/users", authenticateToken, requireAdmin, (req, res, next) => adminController.listUsers(req, res, next));
router.get("/admin/users/:userId", authenticateToken, requireAdmin, (req, res, next) => adminController.getUserDetails(req, res, next));
router.post("/admin/users/:userId/status", authenticateToken, requireAdmin, (req, res, next) => adminController.updateUserStatus(req, res, next));
router.post("/admin/users/:userId/role", authenticateToken, requireAdmin, (req, res, next) => adminController.updateUserRole(req, res, next));
router.post("/admin/users/:userId/reset-password", authenticateToken, requireAdmin, (req, res, next) => adminController.resetUserPassword(req, res, next));
router.post("/admin/users/:userId/assign-phone", authenticateToken, requireAdmin, (req, res, next) => adminController.assignPhoneNumber(req, res, next));
router.post("/admin/users/:userId/claim-history", authenticateToken, requireAdmin, (req, res, next) => adminController.claimLegacyHistory(req, res, next));
router.get("/admin/unassigned-summary", authenticateToken, requireAdmin, (req, res, next) => adminController.getUnassignedSummary(req, res, next));
router.post("/admin/impersonate/:userId", authenticateToken, requireAdmin, (req, res, next) => adminController.impersonateUser(req, res, next));
router.get("/admin/overview", authenticateToken, requireAdmin, (req, res, next) => adminController.getSystemOverview(req, res, next));
router.get("/admin/audit-logs", authenticateToken, requireAdmin, (req, res, next) => adminController.getAuditLogs(req, res, next));
router.post("/admin/backup", authenticateToken, requireAdmin, (req, res, next) => adminController.exportBackup(req, res, next));

// Workspace Team Management (Tenant-Scoped Admin or manage_team permission)
router.get("/v1/workspace/directory", authenticateToken, requireTenantAccess, (req, res, next) => workspaceTeamController.listTeamDirectory(req, res, next));
router.get("/v1/workspace/audit-logs", authenticateToken, requireTenantAccess, requirePermission(PERMISSIONS.VIEW_AUDIT_LOGS), authorize("read", "audit_log"), (req, res, next) => workspaceTeamController.getWorkspaceAuditLogs(req, res, next));
router.get("/v1/audit-logs", authenticateToken, requireTenantAccess, requirePermission(PERMISSIONS.VIEW_AUDIT_LOGS), authorize("read", "audit_log"), (req, res, next) => workspaceTeamController.getWorkspaceAuditLogs(req, res, next));
router.get("/v1/workspace/users", authenticateToken, requireTenantAccess, requirePermission(PERMISSIONS.MANAGE_TEAM), authorize("read", "team"), (req, res, next) => workspaceTeamController.listWorkspaceUsers(req, res, next));
router.post("/v1/workspace/users", authenticateToken, requireTenantAccess, requirePermission(PERMISSIONS.MANAGE_TEAM), authorize("create", "team"), (req, res, next) => workspaceTeamController.createWorkspaceUser(req, res, next));
router.patch("/v1/workspace/users/:userId", authenticateToken, requireTenantAccess, requirePermission(PERMISSIONS.MANAGE_TEAM), authorize("update", "team"), (req, res, next) => workspaceTeamController.updateWorkspaceUser(req, res, next));
router.delete("/v1/workspace/users/:userId", authenticateToken, requireTenantAccess, requirePermission(PERMISSIONS.MANAGE_TEAM), authorize("delete", "team"), (req, res, next) => workspaceTeamController.deleteWorkspaceUser(req, res, next));
router.get("/v1/workspace/sandbox", authenticateToken, requireTenantAccess, requireWorkspaceAdmin, (req, res, next) => workspaceTeamController.getWorkspaceSandboxMode(req, res, next));
router.put("/v1/workspace/sandbox", authenticateToken, requireTenantAccess, requireWorkspaceAdmin, (req, res, next) => workspaceTeamController.updateWorkspaceSandboxMode(req, res, next));

// WhatsApp Phone Number Registry (Protected & Admin Only for mutations)
router.get("/admin/phone-numbers", authenticateToken, (req, res, next) => adminController.listPhoneNumbers(req, res, next));
router.post("/admin/phone-numbers", authenticateToken, requireAdmin, (req, res, next) => adminController.registerPhoneNumber(req, res, next));
router.post("/admin/phone-numbers/register-meta", authenticateToken, requireAdmin, (req, res, next) => settingsController.registerMetaPhone(req, res, next));
router.post("/admin/phone-numbers/:id/register-meta", authenticateToken, requireAdmin, (req, res, next) => settingsController.registerMetaPhone(req, res, next));
router.post("/admin/phone-numbers/:id/deregister-meta", authenticateToken, requireAdmin, (req, res, next) => settingsController.deregisterMetaPhone(req, res, next));
router.delete("/admin/phone-numbers/:id", authenticateToken, requireAdmin, (req, res, next) => adminController.deletePhoneNumber(req, res, next));
router.post("/admin/phone-numbers/:id/default", authenticateToken, requireAdmin, (req, res, next) => adminController.setDefaultPhoneNumber(req, res, next));
router.post("/admin/phone-numbers/:id/token", authenticateToken, requireAdmin, (req, res, next) => adminController.updatePhoneNumberToken(req, res, next));
router.post("/admin/phone-numbers/:id/test", authenticateToken, requireAdmin, (req, res, next) => adminController.testPhoneNumber(req, res, next));

// Workspace-scoped aliases for phone numbers (Workspace Owner/Admin or Platform Admin)
router.get("/phone-numbers", authenticateToken, (req, res, next) => adminController.listPhoneNumbers(req, res, next));
router.post("/phone-numbers", authenticateToken, requireWorkspaceAdmin, (req, res, next) => adminController.registerPhoneNumber(req, res, next));
router.post("/phone-numbers/register-meta", authenticateToken, requireWorkspaceAdmin, (req, res, next) => settingsController.registerMetaPhone(req, res, next));
router.post("/phone-numbers/:id/register-meta", authenticateToken, requireWorkspaceAdmin, (req, res, next) => settingsController.registerMetaPhone(req, res, next));
router.post("/phone-numbers/:id/deregister-meta", authenticateToken, requireWorkspaceAdmin, (req, res, next) => settingsController.deregisterMetaPhone(req, res, next));
router.delete("/phone-numbers/:id", authenticateToken, requireWorkspaceAdmin, (req, res, next) => adminController.deletePhoneNumber(req, res, next));
router.post("/phone-numbers/:id/default", authenticateToken, requireWorkspaceAdmin, (req, res, next) => adminController.setDefaultPhoneNumber(req, res, next));
router.post("/phone-numbers/:id/token", authenticateToken, requireWorkspaceAdmin, (req, res, next) => adminController.updatePhoneNumberToken(req, res, next));
router.post("/phone-numbers/:id/test", authenticateToken, requireWorkspaceAdmin, (req, res, next) => adminController.testPhoneNumber(req, res, next));

// =========================================================================
// 3. REPORTS & ANALYTICS (Protected & Scoped)
// =========================================================================
router.get("/reports/campaigns", authenticateToken, requireTenantAccess, authorize("read", "report"), (req, res, next) => reportsController.getCampaignReports(req, res, next));
router.get("/reports/campaigns/export", authenticateToken, requireTenantAccess, authorize("export", "report"), (req, res, next) => reportsController.exportCampaignReport(req, res, next));
router.get("/reports/automation", authenticateToken, requireTenantAccess, authorize("read", "report"), (req, res, next) => reportsController.getAutomationReports(req, res, next));
router.get("/reports/overview", authenticateToken, requireTenantAccess, authorize("read", "report"), (req, res, next) => reportsController.getOverviewAnalytics(req, res, next));

// Configure Multer for in-memory file uploads (supports .xlsx, .xls, .csv up to 25MB)
const storage = multer.memoryStorage();
const upload = multer({
  storage: storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB limit
  fileFilter: (req, file, cb) => {
    const allowed = [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel",
      "text/csv",
      "application/csv"
    ];
    if (
      allowed.includes(file.mimetype) ||
      file.originalname.match(/\.(xlsx|xls|csv)$/i)
    ) {
      cb(null, true);
    } else {
      cb(new Error("Only Excel (.xlsx, .xls) and CSV (.csv) files are allowed."));
    }
  }
});

// Upload & Parsing (Protected)
router.post("/upload", authenticateToken, uploadLimiter, upload.single("file"), (req, res, next) => uploadController.handleFileUpload(req, res, next));

// Dedicated Header Media Uploader with Safe Filename Handling (Images, Documents, Videos up to 30MB)
const mediaStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(PROJECT_ROOT, "public", "uploads");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || ".jpg";
    const safeExt = ext.replace(/[^a-zA-Z0-9.]/g, "").toLowerCase();
    const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, "_");
    cb(null, `media_${Date.now()}_${base}${safeExt}`);
  }
});

const mediaUpload = multer({
  storage: mediaStorage,
  limits: { fileSize: 30 * 1024 * 1024 }, // 30MB
  fileFilter: (req, file, cb) => {
    // Strictly prohibit SVG, HTML, and executable extensions to prevent Stored XSS
    if (
      file.mimetype === "image/svg+xml" ||
      file.originalname.match(/\.(svg|html|htm|xhtml|xml|js|exe|bat|cmd|sh|php)$/i)
    ) {
      return cb(new Error("File type not allowed for security reasons. SVGs and executable files are prohibited."));
    }

    const allowedMimes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
      "video/mp4",
      "video/3gpp"
    ];
    const allowedExts = /\.(jpg|jpeg|png|webp|pdf|mp4|3gp)$/i;

    if (
      (allowedMimes.includes(file.mimetype) || file.mimetype.startsWith("image/") || file.mimetype.startsWith("video/")) &&
      file.originalname.match(allowedExts)
    ) {
      cb(null, true);
    } else {
      cb(new Error("Only standard image files (JPG, PNG, WEBP), PDF documents, or MP4 videos are allowed."));
    }
  }
});

// uploadMedia imported at module top

router.post("/upload/media", authenticateToken, uploadLimiter, mediaUpload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: "No media file provided." });
    }

    const relativeUrl = `/uploads/${req.file.filename}`;
    const host = req.get("host");
    const protocol = req.protocol === "https" || req.headers["x-forwarded-proto"] === "https" ? "https" : "http";
    const fullUrl = `${protocol}://${host}${relativeUrl}`;

    let mediaId = null;
    let metaUploadError = null;

    try {
      const fileBuffer = fs.readFileSync(req.file.path);
      const metaRes = await uploadMedia({
        fileBuffer,
        fileName: req.file.originalname,
        mimeType: req.file.mimetype
      });
      if (metaRes && metaRes.mediaId) {
        mediaId = metaRes.mediaId;
      }
    } catch (err) {
      metaUploadError = err.message;
      console.warn("[UploadMedia] Meta direct upload note:", err.message);
    }

    return res.status(200).json({
      success: true,
      message: "Media uploaded successfully.",
      url: fullUrl,
      relativeUrl,
      mediaId,
      fileName: req.file.originalname,
      mimeType: req.file.mimetype,
      size: req.file.size,
      metaUploadError
    });
  } catch (error) {
    console.error("Media upload error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// =========================================================================
// 4. CAMPAIGNS & BROADCAST (Protected & Scoped)
// =========================================================================
router.post("/campaigns", authenticateToken, requireTenantAccess, authorize("create", "campaign"), broadcastLimiter, (req, res, next) => broadcastController.createCampaign(req, res, next));
router.get("/campaigns", authenticateToken, requireTenantAccess, authorize("read", "campaign"), (req, res, next) => campaignController.listCampaigns(req, res, next));
router.get("/campaigns/:campaignId", authenticateToken, requireTenantAccess, authorize("read", "campaign"), (req, res, next) => campaignController.getCampaignDetails(req, res, next));
router.delete("/campaigns/:campaignId", authenticateToken, requireTenantAccess, authorize("delete", "campaign"), (req, res, next) => campaignController.deleteCampaign(req, res, next));
router.get("/campaigns/:campaignId/export", authenticateToken, requireTenantAccess, authorize("export", "campaign"), (req, res, next) => campaignController.exportCampaignReport(req, res, next));

// Direct single-endpoint Broadcast launch helper
// parseExcelBuffer imported at module top
// getSetting, db imported at module top
// cleanPhone imported at module top

router.post("/broadcast/send", authenticateToken, requireTenantAccess, authorize("broadcast", "campaign"), broadcastLimiter, upload.single("file"), async (req, res) => {
  try {
    const { campaignName, templateName, templateLang, phoneColumn, nameColumn, variableMappings, headerMediaUrl, headerMediaId, scheduledTime, phoneId, delayMs, throttleDelay } = req.body || {};
    let contacts = [];
    let detectedPhone = phoneColumn;
    let fileName = "contacts.csv";

    if (req.file) {
      fileName = req.file.originalname;
      const defaultCountry = getSetting("DEFAULT_COUNTRY_CODE") || "91";
      const parsed = parseExcelBuffer(req.file.buffer, req.file.originalname, defaultCountry);
      detectedPhone = phoneColumn || parsed.detectedPhoneCol;
      contacts = parsed.allRows.map(r => r.data);
    } else if (req.body.contacts) {
      contacts = typeof req.body.contacts === "string" ? JSON.parse(req.body.contacts) : req.body.contacts;
    }

    if (!contacts || contacts.length === 0) {
      return res.status(400).json({ success: false, message: "No contacts found in file or payload." });
    }

    let parsedMappings = {};
    if (variableMappings) {
      parsedMappings = typeof variableMappings === "string" ? JSON.parse(variableMappings) : variableMappings;
    }

    const bodyParams = Object.keys(parsedMappings).map(k => ({ key: k, col: parsedMappings[k] }));

    const rawDelay = delayMs !== undefined ? delayMs : throttleDelay;
    const parsedDelay = (rawDelay !== undefined && rawDelay !== null && String(rawDelay).trim() !== "")
      ? Math.min(Math.max(parseInt(rawDelay, 10), 50), 10000)
      : undefined;

    const resolvedType = req.body.messageType || req.body.type || "TEMPLATE";
    req.body = {
      name: campaignName || `Broadcast_${Date.now()}`,
      fileName,
      messageType: resolvedType,
      templateName: templateName || req.body.flowId || "kt_restaurant_invitation",
      templateLanguage: templateLang || "en",
      phoneColumn: detectedPhone,
      nameColumn: nameColumn || null,
      phoneId: phoneId || null,
      mappingConfig: { bodyParams, headerMediaUrl, headerMediaId, flowId: req.body.flowId },
      scheduleMode: scheduledTime ? "SCHEDULE" : "NOW",
      scheduledAt: scheduledTime || null,
      delayMs: parsedDelay,
      contacts
    };

    await broadcastController.createCampaign(req, {
      statusCode: 201,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        if (!data.success) {
          return res.status(this.statusCode || 400).json(data);
        }
        const campaign = data.data;
        if (!scheduledTime) {
          broadcastEngine.startCampaign(campaign.id, parsedDelay).catch(err => {
            console.error("Auto-start campaign error:", err);
          });
        }
        return res.status(200).json({
          success: true,
          message: data.message,
          campaignId: campaign.id,
          totalRecipients: campaign.valid_contacts,
          campaign,
          costEstimate: data.costEstimate
        });
      }
    });
  } catch (error) {
    console.error("Direct broadcast send error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Broadcast & Schedule Controls (Protected & Ownership-Checked)
router.post("/campaigns/:campaignId/start", authenticateToken, requireTenantAccess, authorize("broadcast", "campaign"), (req, res, next) => broadcastController.startCampaign(req, res, next));
router.post("/campaigns/:campaignId/pause", authenticateToken, requireTenantAccess, authorize("update", "campaign"), (req, res, next) => broadcastController.pauseCampaign(req, res, next));
router.post("/campaigns/:campaignId/resume", authenticateToken, requireTenantAccess, authorize("update", "campaign"), (req, res, next) => broadcastController.resumeCampaign(req, res, next));
router.post("/campaigns/:campaignId/cancel", authenticateToken, requireTenantAccess, authorize("update", "campaign"), (req, res, next) => broadcastController.cancelCampaign(req, res, next));
router.post("/campaigns/:campaignId/throttle", authenticateToken, requireTenantAccess, authorize("update", "campaign"), (req, res, next) => broadcastController.updateThrottleDelay(req, res, next));
router.patch("/campaigns/:campaignId/throttle", authenticateToken, requireTenantAccess, authorize("update", "campaign"), (req, res, next) => broadcastController.updateThrottleDelay(req, res, next));
router.post("/campaigns/:campaignId/reschedule", authenticateToken, requireTenantAccess, authorize("update", "campaign"), (req, res, next) => broadcastController.rescheduleCampaign(req, res, next));
router.post("/campaigns/:campaignId/run-now", authenticateToken, requireTenantAccess, authorize("broadcast", "campaign"), (req, res, next) => broadcastController.runScheduledNow(req, res, next));
router.post("/broadcast/start", authenticateToken, requireTenantAccess, authorize("broadcast", "campaign"), (req, res) => {
  req.params.campaignId = req.body?.campaignId || req.query?.campaignId;
  return broadcastController.startCampaign(req, res);
});
router.post("/broadcast/test-send", authenticateToken, requireTenantAccess, authorize("broadcast", "campaign"), (req, res, next) => broadcastController.sendTestMessage(req, res, next));

// Short-Lived Stream Token Issuer for SSE
router.post("/broadcast/stream-token", authenticateToken, requireTenantAccess, authorize("read", "campaign"), (req, res, next) => broadcastController.getStreamToken(req, res, next));

// =========================================================================
// 5. SETTINGS & CONNECTION (Protected & Admin Only for mutations)
// =========================================================================
router.get("/settings", authenticateToken, requireTenantAccess, authorize("read", "settings"), (req, res, next) => settingsController.getSettings(req, res, next));
router.post("/settings", authenticateToken, requireAdmin, (req, res, next) => settingsController.updateSettings(req, res, next));
router.get(["/v1/settings/review-booster", "/settings/review-booster"], authenticateToken, requireTenantAccess, authorize("read", "settings"), (req, res, next) => settingsController.getReviewBoosterConfig(req, res, next));
router.put(["/v1/settings/review-booster", "/settings/review-booster"], authenticateToken, requireTenantAccess, authorize("update", "settings"), (req, res, next) => settingsController.updateReviewBoosterConfig(req, res, next));
router.post("/settings/test-connection", authenticateToken, requireWorkspaceAdmin, (req, res, next) => settingsController.handleTestConnection(req, res, next));
router.get("/settings/verify-meta", authenticateToken, (req, res, next) => settingsController.handleTestConnection(req, res, next));
router.post("/settings/verify-meta", authenticateToken, requireWorkspaceAdmin, (req, res, next) => settingsController.handleTestConnection(req, res, next));
router.post("/settings/register-phone", authenticateToken, requireAdmin, (req, res, next) => settingsController.registerMetaPhone(req, res, next));
router.post("/settings/register-meta-phone", authenticateToken, requireAdmin, (req, res, next) => settingsController.registerMetaPhone(req, res, next));
router.post("/settings/deregister-phone", authenticateToken, requireAdmin, (req, res, next) => settingsController.deregisterMetaPhone(req, res, next));

// Direct Meta Graph Phone Registration/Deregistration endpoints (accepts { id, pin, token })
// BUG-P9-01 FIX: Require authenticated Workspace Admin on all Meta phone registration/deregistration endpoints.
router.post("/meta/register-phone", authenticateToken, requireWorkspaceAdmin, (req, res, next) => settingsController.registerMetaPhone(req, res, next));
router.post("/meta/phone-registration", authenticateToken, requireWorkspaceAdmin, (req, res, next) => settingsController.registerMetaPhone(req, res, next));
router.post("/meta/deregister-phone", authenticateToken, requireWorkspaceAdmin, (req, res, next) => settingsController.deregisterMetaPhone(req, res, next));

// System Time & Timezone & Health Telemetry (Deployments + Local)
// systemController imported at module top
router.get("/system/time", (req, res, next) => systemController.getSystemTime(req, res, next));
router.post("/system/time", authenticateToken, requireAdmin, (req, res, next) => systemController.updateTimezone(req, res, next));
router.get("/system/health", (req, res, next) => systemController.getSystemHealth(req, res, next));

// =========================================================================
// 6. SYSTEM TEMPLATES MANAGEMENT (Protected)
// =========================================================================
// templateController imported at module top
router.get("/templates", authenticateToken, (req, res, next) => templateController.listTemplates(req, res, next));
router.get("/templates/categories", authenticateToken, (req, res, next) => templateController.getCategoriesSummary(req, res, next));
router.post("/templates/sync", authenticateToken, (req, res, next) => templateController.syncTemplatesFromMeta(req, res, next));
router.get("/broadcast/templates", authenticateToken, (req, res, next) => templateController.listTemplates(req, res, next));
router.get("/broadcast/templates/categories", authenticateToken, (req, res, next) => templateController.getCategoriesSummary(req, res, next));
router.post("/broadcast/templates/sync", authenticateToken, (req, res, next) => templateController.syncTemplatesFromMeta(req, res, next));
router.post("/templates", authenticateToken, (req, res, next) => templateController.addTemplate(req, res, next));
router.get("/templates/:templateId", authenticateToken, (req, res, next) => templateController.getTemplate(req, res, next));
router.delete("/templates/:templateId", authenticateToken, requireAdmin, (req, res, next) => templateController.deleteTemplate(req, res, next));

// =========================================================================
// 6.4. CONVERSATION FLOW & AUTOMATION STUDIO MODULE
// =========================================================================
// Browser-only, expiring preview links must be registered before the generic
// `/flows/:id` handlers in the conversation flow router.
router.use(flowPreviewRoutes);
router.use(conversationFlowRoutes);

// Dynamic CRM Pipelines & Records Module
router.use("/crm", crmPipelineRoutes);
router.use("/v1/crm", crmPipelineRoutes);

// Public Webhook Trigger Inbound Endpoint
// workflowTriggerService imported at module top
router.post(["/workflows/hooks/:triggerKey", "/v1/workflows/hooks/:triggerKey"], async (req, res) => {
  try {
    const result = await workflowTriggerService.executeWebhookTrigger(
      req.params.triggerKey,
      req.body,
      req.headers
    );
    return res.status(result.statusCode || 200).json(result);
  } catch (err) {
    console.error("[Webhook Trigger Hook] Execution error:", err);
    return res.status(500).json({ success: false, message: err.message || "Failed to execute webhook trigger" });
  }
});

// =========================================================================
// 6.5. WHATSAPP FLOWS MANAGEMENT (Protected & Scoped)
// =========================================================================
// flowController imported at module top

// Public Meta Dynamic Flow Data-Exchange Endpoint (Data API v4.0 + backward-compatible alias)
router.post(["/flows/exchange", "/v1/meta/flow-endpoint"], (req, res, next) => flowController.handleDataExchange(req, res, next));
router.post("/flows/compile-dynamic", authenticateToken, requireWorkspaceAdmin, (req, res, next) => flowController.compileDynamicFlow(req, res, next));

// Flows Management & Operations
router.get("/flows", authenticateToken, (req, res, next) => flowController.listFlows(req, res, next));
router.get("/flows/starter-templates", authenticateToken, (req, res, next) => flowController.getStarterTemplates(req, res, next));
router.get("/flows/responses", authenticateToken, (req, res, next) => flowController.listResponses(req, res, next));
router.get("/flows/crypto/config", authenticateToken, (req, res, next) => flowController.getCryptoConfig(req, res, next));
router.post("/flows/crypto/generate-keypair", authenticateToken, requireAdmin, (req, res, next) => flowController.generateKeyPair(req, res, next));
router.post("/flows/crypto/save-private-key", authenticateToken, requireAdmin, (req, res, next) => flowController.savePrivateKey(req, res, next));
router.post("/flows/sync", authenticateToken, requireWorkspaceAdmin, (req, res, next) => flowController.syncMeta(req, res, next));
router.post("/flows", authenticateToken, (req, res, next) => flowController.createFlow(req, res, next));
router.get("/flows/:flowId", authenticateToken, (req, res, next) => flowController.getFlow(req, res, next));
router.put("/flows/:flowId", authenticateToken, (req, res, next) => flowController.updateFlow(req, res, next));
router.post("/flows/:flowId/push", authenticateToken, requireWorkspaceAdmin, (req, res, next) => flowController.pushFlowToMeta(req, res, next));
router.post("/flows/:flowId/publish", authenticateToken, requireWorkspaceAdmin, (req, res, next) => flowController.publishFlow(req, res, next));
router.post("/flows/:flowId/deprecate", authenticateToken, requireWorkspaceAdmin, (req, res, next) => flowController.deprecateFlow(req, res, next));
router.delete("/flows/:flowId", authenticateToken, (req, res, next) => flowController.deleteFlow(req, res, next));
router.post("/flows/:flowId/send-test", authenticateToken, (req, res, next) => flowController.sendTestFlow(req, res, next));

// =========================================================================
// 7. META WEBHOOKS & CUSTOMER REPLIES MANAGEMENT
// =========================================================================
// webhookController imported at module top

// Public Meta Webhook endpoints (Handshake GET + HMAC-verified POST)
router.get(["/webhook", "/v1/webhook", "/webhooks", "/v1/webhooks/meta/whatsapp"], (req, res, next) => webhookController.handleVerification(req, res, next));
router.post(["/webhook", "/v1/webhook", "/webhooks", "/v1/webhooks/meta/whatsapp"], (req, res, next) => webhookController.handleIncomingEvent(req, res, next));

// Protected Webhook configuration & controls (Admin Only)
router.get("/webhook/config", authenticateToken, requireAdmin, (req, res, next) => webhookController.getConfig(req, res, next));
router.post("/webhook/generate-token", authenticateToken, requireAdmin, (req, res, next) => webhookController.generateNewToken(req, res, next));
router.post("/webhook/token", authenticateToken, requireAdmin, (req, res, next) => webhookController.saveToken(req, res, next));
router.post("/webhook/test-simulate", authenticateToken, requireAdmin, (req, res, next) => webhookController.simulateTestReply(req, res, next));
router.get("/webhook/test-handshake", authenticateToken, requireAdmin, (req, res, next) => webhookController.testHandshake(req, res, next));
router.post("/webhook/test-handshake", authenticateToken, requireAdmin, (req, res, next) => webhookController.testHandshake(req, res, next));
router.post("/webhook/tunnel/restart", authenticateToken, requireAdmin, (req, res, next) => webhookController.restartTunnel(req, res, next));

// Customer Replies & Inbox (Protected & Scoped)
router.get("/replies", authenticateToken, requireTenantAccess, authorize("read", "inbox"), (req, res, next) => webhookController.listReplies(req, res, next));
router.get("/inbox/replies", authenticateToken, requireTenantAccess, authorize("read", "inbox"), (req, res, next) => webhookController.listReplies(req, res, next));
router.get(["/replies/auto-reply-settings", "/settings/auto-reply"], authenticateToken, requireTenantAccess, authorize("read", "settings"), requireWorkspaceAdmin, (req, res, next) => webhookController.getAutoReplySettings(req, res, next));
router.post(["/replies/auto-reply-settings", "/settings/auto-reply"], authenticateToken, requireTenantAccess, authorize("update", "settings"), requireWorkspaceAdmin, (req, res, next) => webhookController.updateAutoReplySettings(req, res, next));
router.get("/replies/dynamic-options", authenticateToken, requireAdmin, (req, res, next) => webhookController.getDynamicOptions(req, res, next));
router.post("/replies/dynamic-options", authenticateToken, requireAdmin, (req, res, next) => webhookController.saveDynamicOptions(req, res, next));
router.post("/replies/:id/reply", authenticateToken, requireTenantAccess, authorize("update", "inbox"), (req, res, next) => webhookController.sendManualReply(req, res, next));
router.post("/replies/:id/mark-read", authenticateToken, requireTenantAccess, authorize("update", "inbox"), (req, res, next) => webhookController.markAsRead(req, res, next));
router.post("/replies/mark-all-read", authenticateToken, requireTenantAccess, authorize("update", "inbox"), (req, res, next) => webhookController.markAllAsRead(req, res, next));
router.get("/inbox/conversation/:phone", authenticateToken, requireTenantAccess, authorize("read", "inbox"), (req, res, next) => webhookController.getConversationMessages(req, res, next));
router.post("/inbox/conversation/:phone/mark-read", authenticateToken, requireTenantAccess, authorize("update", "inbox"), (req, res, next) => webhookController.markConversationAsRead(req, res, next));
router.post("/replies/conversation/:phone/mark-read", authenticateToken, requireTenantAccess, authorize("update", "inbox"), (req, res, next) => webhookController.markConversationAsRead(req, res, next));
router.delete("/replies/:id", authenticateToken, requireTenantAccess, authorize("delete", "inbox"), (req, res, next) => webhookController.deleteReply(req, res, next));
router.delete("/inbox/conversation/:phone", authenticateToken, requireTenantAccess, authorize("delete", "inbox"), (req, res, next) => webhookController.deleteConversation(req, res, next));
router.delete("/inbox/conversation", authenticateToken, requireTenantAccess, authorize("delete", "inbox"), (req, res, next) => webhookController.deleteConversation(req, res, next));
router.delete("/replies/conversation/:phone", authenticateToken, requireTenantAccess, authorize("delete", "inbox"), (req, res, next) => webhookController.deleteConversation(req, res, next));

// Inbound Customer Media Streaming & Download Proxy with Path Traversal Protection
router.get("/media/inbound/:mediaId", authenticateToken, requireTenantAccess, authorize("read", "inbox"), async (req, res) => {
  try {
    const { mediaId } = req.params;
    if (!mediaId || !/^[a-zA-Z0-9_.-]+$/.test(mediaId)) {
      return res.status(400).json({ success: false, message: "Invalid media ID." });
    }

    const cleanMediaId = path.basename(mediaId).replace(/\.[a-zA-Z0-9]+$/, "");
    // Prove this tenant owns the media record before reading cached files.
    const mediaOwner = db.prepare(`
      SELECT id FROM customer_replies
      WHERE tenant_id = ? AND deleted_at IS NULL
        AND (media_url LIKE ? OR raw_payload LIKE ?)
      LIMIT 1
    `).get(req.user.tenant_id, `%/${cleanMediaId}%`, `%"id":"${cleanMediaId}"%`);
    if (!mediaOwner) return res.status(404).json({ success: false, message: "Media not found." });
    const inboundDir = path.resolve(PROJECT_ROOT, "public/uploads/inbound");
    if (!fs.existsSync(inboundDir)) {
      fs.mkdirSync(inboundDir, { recursive: true });
    }

    // 1. Check if already cached on disk
    try {
      const files = fs.readdirSync(inboundDir).filter(f => f.startsWith(`${cleanMediaId}.`) || f === mediaId);
      if (files.length > 0) {
        const filePath = path.resolve(inboundDir, files[0]);
        if (filePath.startsWith(inboundDir) && fs.existsSync(filePath)) {
          res.setHeader("Cache-Control", "private, no-store");
          return res.sendFile(filePath);
        }
      }
    } catch (e) {}

    // 2. Download from Meta Cloud API on the fly
    // downloadAndSaveInboundMedia imported at module top
    const downloadRes = await downloadAndSaveInboundMedia(cleanMediaId);
    if (downloadRes?.localPath) {
      const resolvedPath = path.resolve(downloadRes.localPath);
      if (resolvedPath.startsWith(inboundDir) && fs.existsSync(resolvedPath)) {
        res.setHeader("Cache-Control", "private, no-store");
        return res.sendFile(resolvedPath);
      }
    }

    return res.status(404).json({ success: false, message: "Inbound media not found or could not be downloaded." });
  } catch (err) {
    console.error("[Inbound Media Proxy] Error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to download media: " + err.message });
  }
});

// Direct inbox reply by phone/contact (Tenant-Scoped Channel Dispatch)
router.post("/inbox/reply", authenticateToken, requireTenantAccess, authorize("update", "inbox"), mediaUpload.single("file"), async (req, res) => {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const { to, message, replyId, mediaUrl, mediaId, mediaType: clientMediaType, phoneNumberId: requestedPhoneId } = req.body || {};
    const text = message !== undefined ? String(message) : (req.body?.replyText !== undefined ? String(req.body.replyText) : "");

    const rawTo = String(to || "").trim();
    const isVirtualInappTarget = /^inapp_\d+$/i.test(rawTo);
    const targetPhone = isVirtualInappTarget
      ? rawTo
      : metaWhatsAppService.cleanPhone(rawTo, getSetting("DEFAULT_COUNTRY_CODE") || "91");
    if (!targetPhone) {
      return res.status(400).json({ success: false, message: "Recipient phone number is required." });
    }

    if (!req.file && !mediaUrl && !mediaId && !text.trim()) {
      return res.status(400).json({ success: false, message: "Reply message or media attachment is required." });
    }

    let sendRes;
    let finalMediaUrl = mediaUrl || null;
    let finalMediaType = clientMediaType || null;
    let metaMessageId = null;

    // Check if recipient conversation is an in-app Web Chat / Studio guest
    const recentWebMessage = db.prepare(`
      SELECT id, source, link_id FROM customer_replies 
      WHERE tenant_id = ? AND deleted_at IS NULL AND from_phone = ?
        AND (source IN ('CHAT_LINK', 'IN_APP', 'INAPP_CHAT', 'SURVYA_INAPP_CONFIRMATION') OR from_phone LIKE '919000%' OR from_phone LIKE 'inapp_%')
      ORDER BY id DESC LIMIT 1
    `).get(tenantId, targetPhone);

    const isWebChat = Boolean(recentWebMessage || targetPhone.startsWith("919000") || isVirtualInappTarget);

    // Resolve tenant-owned WhatsApp channel for outbound dispatch
    let resolvedChannelPhoneId = null;
    if (!isWebChat) {
      if (requestedPhoneId) {
        const line = db.prepare(`
          SELECT phone_number_id FROM waba_phone_numbers
          WHERE (phone_number_id = ? OR id = ?) AND tenant_id = ? AND COALESCE(delete_status, 0) = 0
          LIMIT 1
        `).get(String(requestedPhoneId).trim(), String(requestedPhoneId).trim(), tenantId);
        if (!line) {
          return res.status(403).json({ success: false, message: "Selected WhatsApp channel does not belong to your workspace." });
        }
        resolvedChannelPhoneId = line.phone_number_id;
      } else if (tenantId > 1) {
        const tenantLine = db.prepare(`
          SELECT phone_number_id FROM waba_phone_numbers
          WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
          ORDER BY is_default DESC, id ASC LIMIT 1
        `).get(tenantId);
        if (!tenantLine?.phone_number_id) {
          return res.status(400).json({ success: false, message: "No WhatsApp Business channel is connected for your workspace." });
        }
        resolvedChannelPhoneId = tenantLine.phone_number_id;
      }
    }

    const customCredentials = {
      tenantId,
      ...(resolvedChannelPhoneId ? { phoneNumberId: resolvedChannelPhoneId } : {})
    };

    if (isWebChat) {
      metaMessageId = `out_web_${Date.now()}`;
    } else if (req.file) {
      const isVideo = req.file.mimetype.startsWith("video/");
      const isImage = req.file.mimetype.startsWith("image/");
      finalMediaType = isVideo ? "video" : (isImage ? "image" : (clientMediaType || "document"));
      finalMediaUrl = `/uploads/${req.file.filename}`;

      const host = req.get("host");
      const protocol = req.protocol === "https" || req.headers["x-forwarded-proto"] === "https" ? "https" : "http";
      const fullUrl = `${protocol}://${host}${finalMediaUrl}`;

      let metaMediaId = null;
      try {
        const fileBuffer = fs.readFileSync(req.file.path);
        const metaUp = await metaWhatsAppService.uploadMedia({
          fileBuffer,
          fileName: req.file.originalname,
          mimeType: req.file.mimetype,
          customCredentials
        });
        if (metaUp?.mediaId) {
          metaMediaId = metaUp.mediaId;
        }
      } catch (uErr) {
        console.warn("[Inbox Reply] Direct Meta upload note:", uErr.message);
      }

      sendRes = await metaWhatsAppService.sendMediaMessage({
        to: targetPhone,
        type: finalMediaType,
        mediaId: metaMediaId || null,
        mediaUrl: !metaMediaId ? fullUrl : null,
        caption: text.trim() ? text : "",
        customCredentials
      });
      metaMessageId = sendRes.messageId;
    } else if (finalMediaUrl || mediaId) {
      const isVideo = (finalMediaUrl && finalMediaUrl.match(/\.(mp4|3gp|mov|webm)(\?.*)?$/i)) || clientMediaType === "video";
      finalMediaType = isVideo ? "video" : (clientMediaType || "image");

      sendRes = await metaWhatsAppService.sendMediaMessage({
        to: targetPhone,
        type: finalMediaType,
        mediaId: mediaId || null,
        mediaUrl: finalMediaUrl || null,
        caption: text.trim() ? text : "",
        customCredentials
      });
      metaMessageId = sendRes.messageId;
    } else {
      sendRes = await metaWhatsAppService.sendTextMessage({ to: targetPhone, body: text, customCredentials });
      metaMessageId = sendRes.messageId;
    }

    const assignedId = metaMessageId || `out_${Date.now()}`;
    const displayText = text || (finalMediaType ? `[${finalMediaType.toUpperCase()}]` : "");
    const replyUserId = req.user?.id || null;
    let existingGuestName = "Customer";
    try {
      const prior = db.prepare("SELECT customer_name FROM customer_replies WHERE tenant_id = ? AND deleted_at IS NULL AND from_phone = ? AND customer_name NOT IN ('Customer', 'Demo Customer') AND customer_name IS NOT NULL ORDER BY id DESC LIMIT 1").get(tenantId, targetPhone);
      if (prior?.customer_name) {
        existingGuestName = prior.customer_name;
      } else {
        const recip = db.prepare(`
          SELECT cr.contact_name FROM campaign_recipients cr
          JOIN campaigns c ON c.id = cr.campaign_id
          WHERE c.tenant_id = ? AND cr.clean_phone = ? AND cr.contact_name IS NOT NULL LIMIT 1
        `).get(tenantId, targetPhone);
        if (recip?.contact_name) {
          existingGuestName = recip.contact_name;
        }
      }
    } catch (e) {}

    const replySource = isWebChat ? (recentWebMessage?.source || "IN_APP") : "WHATSAPP";
    const replyLinkId = recentWebMessage?.link_id || null;

    // Staff Takeover: Automatically pause bot for 60 minutes in DB for this tenant + contact
    try {
      webhookService.pauseBotForPhone(targetPhone, 60 * 60 * 1000, {
        tenantId,
        phoneNumberId: resolvedChannelPhoneId || "",
        pausedBy: replyUserId || "agent",
        reason: "MANUAL_INBOX_REPLY"
      });
    } catch (e) {}

    db.prepare(`
      INSERT INTO customer_replies (
        wa_message_id, from_phone, customer_name, message_type,
        message_body, reply_text, media_url, media_type, media_caption,
        reply_sent_at, reply_status, is_read, user_id, received_at,
        source, link_id, tenant_id
      ) VALUES (?, ?, ?, 'outbound', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, 'SENT', 1, ?, CURRENT_TIMESTAMP, ?, ?, ?)
    `).run(
      assignedId,
      targetPhone,
      existingGuestName,
      displayText,
      displayText,
      finalMediaUrl,
      finalMediaType,
      text || null,
      replyUserId,
      replySource,
      replyLinkId,
      tenantId
    );

    try {
      const last10 = String(targetPhone).replace(/\D/g, "").slice(-10);
      if (last10.length >= 8) {
        db.prepare(`
          UPDATE booking_enquiries
          SET first_response_at = COALESCE(first_response_at, CURRENT_TIMESTAMP)
          WHERE tenant_id = ? AND RIGHT(phone_e164, 10) = ? AND first_response_at IS NULL
        `).run(tenantId, last10);
      }
    } catch (_) {}

    try {
      broadcastEngine.emit("webhook:reply_updated", {
        tenant_id: tenantId,
        wa_message_id: assignedId,
        from_phone: targetPhone,
        message_type: "outbound",
        message_body: displayText,
        reply_text: displayText,
        media_url: finalMediaUrl,
        media_type: finalMediaType,
        reply_status: "SENT",
        source: replySource
      });
      if (isWebChat && replyLinkId) {
        const sessRow = db.prepare("SELECT session_token FROM inapp_sessions WHERE id = ? AND tenant_id = ? LIMIT 1").get(replyLinkId, tenantId);
        if (sessRow?.session_token) {
          // inappSseManager imported at module top
          inappSseManager.sendToVisitor(sessRow.session_token, "chat_message", {
            wa_message_id: assignedId,
            from_phone: targetPhone,
            message_type: "outbound",
            message_body: displayText,
            reply_text: displayText,
            media_url: finalMediaUrl
          });
        }
      }
    } catch (e) {}

    return res.status(200).json({
      success: true,
      channel: isWebChat ? "WEB" : "WHATSAPP",
      message: isWebChat ? "Reply delivered to customer web chat." : "Reply dispatched successfully via WhatsApp.",
      messageId: assignedId,
      mediaUrl: finalMediaUrl,
      mediaType: finalMediaType
    });
  } catch (error) {
    console.error("Direct inbox reply error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Get Bot Pause / Takeover status for a contact (Tenant-Scoped)
router.get(["/inbox/bot-status/:phone", "/replies/bot-status/:phone"], authenticateToken, requireTenantAccess, authorize("read", "inbox"), (req, res) => {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const phone = req.params.phone;
    const status = webhookService.getBotStatus(phone, { tenantId });
    return res.status(200).json({ success: true, data: status });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Set Bot Pause / Resume status for a contact (Tenant-Scoped)
router.post(["/inbox/bot-status/:phone", "/replies/bot-status/:phone", "/replies/bot-status"], authenticateToken, requireTenantAccess, authorize("update", "inbox"), (req, res) => {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const phone = req.params.phone || req.body?.phone;
    const { paused, durationMinutes } = req.body || {};
    if (paused === false || paused === "false") {
      webhookService.resumeBotForPhone(phone, { tenantId });
    } else {
      const durationMs = Math.max(1, parseInt(durationMinutes, 10) || 60) * 60 * 1000;
      webhookService.pauseBotForPhone(phone, durationMs, {
        tenantId,
        pausedBy: req.user?.id || "agent",
        reason: "MANUAL_AGENT_PAUSE"
      });
    }
    const status = webhookService.getBotStatus(phone, { tenantId });
    return res.status(200).json({ success: true, data: status });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// =========================================================================
// 8. GOOGLE SHEETS & BOOKING AUTOMATION (Protected & Scoped)
// =========================================================================
// automationController imported at module top
router.get("/automation/config", authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => automationController.getConfig(req, res, next));
router.post("/automation/config", authenticateToken, requireTenantAccess, authorize("update", "flow"), (req, res, next) => automationController.updateConfig(req, res, next));
router.get("/automation/preview", authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => automationController.previewSheet(req, res, next));
router.post("/automation/preview", authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => automationController.previewSheet(req, res, next));
router.post("/automation/run-now", authenticateToken, requireTenantAccess, authorize("update", "flow"), (req, res, next) => automationController.runNow(req, res, next));
router.post("/automation/evaluate", authenticateToken, requireTenantAccess, authorize("update", "flow"), (req, res, next) => automationController.runNow(req, res, next));
router.get("/automation/history", authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => automationController.getHistory(req, res, next));
router.get("/automation/status", authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => automationController.getStatus(req, res, next));
router.post("/automation/contacts", authenticateToken, requireTenantAccess, authorize("update", "flow"), (req, res, next) => automationController.saveContacts(req, res, next));
router.get("/automation/contacts", authenticateToken, requireTenantAccess, authorize("read", "flow"), (req, res, next) => automationController.getContacts(req, res, next));
router.delete("/automation/contacts", authenticateToken, requireTenantAccess, authorize("delete", "flow"), (req, res, next) => automationController.clearContacts(req, res, next));

// =========================================================================
// 9. SERVER-SENT EVENTS (SSE) STREAM (Dedicated Stream Token Auth)
// =========================================================================
router.get("/broadcast/stream", authenticateStreamToken, (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  const safeWrite = (data) => {
    try {
      if (!res.writableEnded && !res.destroyed) {
        res.write(data);
      }
    } catch (e) {
      // client disconnected
    }
  };

  const reqTenantId = Number(req.user?.tenant_id || 1);
  const streamIsPlatformAdmin = isPlatformAdmin(req.user);

  const eventBelongsToTenant = (data) => {
    if (streamIsPlatformAdmin) return true;
    if (!data || typeof data !== "object") return false;
    const explicitTid = data.tenant_id ?? data.tenantId ?? data.data?.tenant_id ?? data.data?.tenantId;
    if (explicitTid != null) {
      return Number(explicitTid) === reqTenantId;
    }
    const campId = data.campaignId || data.campaign_id;
    if (campId) {
      try {
        const c = db.prepare("SELECT tenant_id FROM campaigns WHERE id = ? LIMIT 1").get(campId);
        if (c) return Number(c.tenant_id || 1) === reqTenantId;
      } catch (_) {}
    }
    const phoneId = data.channel_account_id || data.phone_number_id || data.phoneNumberId;
    if (phoneId) {
      try {
        const p = db.prepare("SELECT tenant_id FROM waba_phone_numbers WHERE phone_number_id = ? AND delete_status = 0 LIMIT 1").get(phoneId);
        if (p) return Number(p.tenant_id || 1) === reqTenantId;
      } catch (_) {}
    }
    return false;
  };

  // Initial connection heartbeat
  safeWrite(`data: ${JSON.stringify({ type: "init", message: "SSE stream connected", userId: req.user.id, tenantId: reqTenantId })}\n\n`);

  const onProgress = (data) => {
    if (!eventBelongsToTenant(data)) return;
    safeWrite(`data: ${JSON.stringify({ type: "progress", TYPE: "PROGRESS", ...data })}\n\n`);
  };

  const onStatus = (data) => {
    if (!eventBelongsToTenant(data)) return;
    safeWrite(`data: ${JSON.stringify({ type: "status", TYPE: "STATUS", ...data })}\n\n`);
    const statusUpper = String(data?.status || "").toUpperCase();
    if (req.query?.campaignId && data?.campaignId === req.query.campaignId && ["COMPLETED", "FAILED", "CANCELLED"].includes(statusUpper)) {
      setTimeout(() => {
        try {
          if (!res.writableEnded && !res.destroyed) {
            res.end();
          }
        } catch (e) {}
      }, 1500);
    }
  };

  const onReply = (data) => {
    if (!eventBelongsToTenant(data)) return;
    safeWrite(`data: ${JSON.stringify({ type: "reply", TYPE: "REPLY", data })}\n\n`);
  };

  const onWebhookStatus = (data) => {
    if (!eventBelongsToTenant(data)) return;
    safeWrite(`data: ${JSON.stringify({ type: "webhook_status", TYPE: "WEBHOOK_STATUS", data })}\n\n`);
  };

  const onReplyUpdated = (data) => {
    if (!eventBelongsToTenant(data)) return;
    safeWrite(`data: ${JSON.stringify({ type: "reply_updated", TYPE: "REPLY_UPDATED", data })}\n\n`);
  };

  const onThrottle = (data) => {
    if (!eventBelongsToTenant(data)) return;
    safeWrite(`data: ${JSON.stringify({ type: "throttle", TYPE: "THROTTLE", ...data })}\n\n`);
  };

  broadcastEngine.on("broadcast:progress", onProgress);
  broadcastEngine.on("campaign:status", onStatus);
  broadcastEngine.on("campaign:throttle", onThrottle);
  broadcastEngine.on("webhook:reply", onReply);
  broadcastEngine.on("webhook:reply_updated", onReplyUpdated);
  broadcastEngine.on("webhook:status", onWebhookStatus);

  const keepAliveTimer = setInterval(() => {
    safeWrite(": ping\n\n");
  }, 25000);

  const cleanup = () => {
    clearInterval(keepAliveTimer);
    broadcastEngine.removeListener("broadcast:progress", onProgress);
    broadcastEngine.removeListener("campaign:status", onStatus);
    broadcastEngine.removeListener("campaign:throttle", onThrottle);
    broadcastEngine.removeListener("webhook:reply", onReply);
    broadcastEngine.removeListener("webhook:reply_updated", onReplyUpdated);
    broadcastEngine.removeListener("webhook:status", onWebhookStatus);
  };

  req.on("close", cleanup);
  req.on("error", cleanup);
  res.on("finish", cleanup);
  res.on("close", cleanup);
});

// =========================================================================
// 10. WHATSAPP RESORT BOOKING & GUEST MANAGEMENT PLATFORM (PRD PHASE 1)
// =========================================================================

// Tenant Dashboard Summary (PRD Section 8 + MVP 6.1)
router.get("/dashboard/summary", authenticateToken, requireTenantAccess, (req, res, next) => resortController.getDashboardSummary(req, res, next));
router.get("/v1/dashboard/summary", authenticateToken, requireTenantAccess, (req, res, next) => resortController.getDashboardSummary(req, res, next));
router.get("/resort-dashboard/summary", authenticateToken, requireTenantAccess, (req, res, next) => resortController.getDashboardSummary(req, res, next));

// Guest Contacts, Tags, Consents & Activity Timeline (PRD Section 8, PR-004 + MVP 6.1)
router.get("/contacts", authenticateToken, requireTenantAccess, authorize("read", "contact"), (req, res, next) => resortController.searchContacts(req, res, next));
router.get("/v1/contacts", authenticateToken, requireTenantAccess, authorize("read", "contact"), (req, res, next) => resortController.searchContacts(req, res, next));
router.post("/v1/contacts", authenticateToken, requireTenantAccess, authorize("create", "contact"), (req, res, next) => crmPipelineController.upsertCrmContact(req, res, next));
router.get("/v1/contacts/by-phone/:phone", authenticateToken, requireTenantAccess, authorize("read", "contact"), (req, res, next) => crmPipelineController.getCrmContactByPhone(req, res, next));
router.get("/v1/contacts/by-phone/:phone/timeline", authenticateToken, requireTenantAccess, authorize("read", "contact"), (req, res, next) => crmPipelineController.getContactTimeline(req, res, next));
router.get("/v1/contacts/:id", authenticateToken, requireTenantAccess, authorize("read", "contact"), (req, res, next) => crmPipelineController.getCrmContact(req, res, next));
router.patch("/v1/contacts/:id", authenticateToken, requireTenantAccess, authorize("update", "contact"), (req, res, next) => crmPipelineController.updateCrmContact(req, res, next));
router.get("/v1/contacts/:id/consents", authenticateToken, requireTenantAccess, authorize("read", "contact"), (req, res, next) => crmPipelineController.listContactConsents(req, res, next));
router.post("/v1/contacts/:id/consents", authenticateToken, requireTenantAccess, authorize("update", "contact"), (req, res, next) => crmPipelineController.createContactConsent(req, res, next));
router.get("/v1/contacts/:id/timeline", authenticateToken, requireTenantAccess, authorize("read", "contact"), (req, res, next) => crmPipelineController.getContactTimeline(req, res, next));

// CRM Tasks & Team Notifications
router.get("/v1/tasks", authenticateToken, requireTenantAccess, authorize("read", "task"), (req, res, next) => crmPipelineController.listTasks(req, res, next));
router.post("/v1/tasks", authenticateToken, requireTenantAccess, authorize("create", "task"), (req, res, next) => crmPipelineController.createTask(req, res, next));
router.patch("/v1/tasks/:id", authenticateToken, requireTenantAccess, authorize("update", "task"), (req, res, next) => crmPipelineController.updateTask(req, res, next));
router.get("/v1/notifications", authenticateToken, requireTenantAccess, authorize("read", "enquiry"), (req, res, next) => crmPipelineController.listNotifications(req, res, next));
router.post("/v1/notifications/:id/read", authenticateToken, requireTenantAccess, authorize("update", "enquiry"), (req, res, next) => crmPipelineController.markNotificationRead(req, res, next));

// Room Types Management (PRD Section 8, E5)
router.get("/room-types", authenticateToken, requireTenantAccess, authorize("read", "room"), (req, res, next) => resortController.listRoomTypes(req, res, next));
router.get("/v1/room-types", authenticateToken, requireTenantAccess, authorize("read", "room"), (req, res, next) => resortController.listRoomTypes(req, res, next));
router.post("/room-types", authenticateToken, requireTenantAccess, authorize("create", "room"), (req, res, next) => resortController.createRoomType(req, res, next));
router.post("/v1/room-types", authenticateToken, requireTenantAccess, authorize("create", "room"), (req, res, next) => resortController.createRoomType(req, res, next));
router.patch("/room-types/:id", authenticateToken, requireTenantAccess, authorize("update", "room"), (req, res, next) => resortController.updateRoomType(req, res, next));
router.patch("/v1/room-types/:id", authenticateToken, requireTenantAccess, authorize("update", "room"), (req, res, next) => resortController.updateRoomType(req, res, next));

// Manual Room Availability & Daily Inventory (PRD Section 8, PR-011, PR-012)
router.get("/inventory/availability", authenticateToken, requireTenantAccess, authorize("read", "room"), (req, res, next) => resortController.getInventoryAvailability(req, res, next));
router.get("/v1/inventory/availability", authenticateToken, requireTenantAccess, authorize("read", "room"), (req, res, next) => resortController.getInventoryAvailability(req, res, next));
router.put("/inventory/daily", authenticateToken, requireTenantAccess, authorize("update", "room"), (req, res, next) => resortController.updateDailyInventory(req, res, next));
router.put("/v1/inventory/daily", authenticateToken, requireTenantAccess, authorize("update", "room"), (req, res, next) => resortController.updateDailyInventory(req, res, next));

const loadEnquiryAbacCtx = (req) => {
  const id = Number(req.params?.id);
  if (!Number.isFinite(id) || id <= 0) return null;
  try {
    const row = db.prepare("SELECT id, tenant_id, assigned_to, property_id FROM booking_enquiries WHERE id = ? LIMIT 1").get(id);
    if (!row) return null;
    return {
      id: row.id,
      tenant_id: row.tenant_id,
      entity_id: row.property_id || undefined,
      assigned_to: row.assigned_to || null
    };
  } catch {
    return null;
  }
};

// Booking Enquiries Pipeline (PRD Section 8, PR-007, PR-008, PR-014 + MVP 6.1)
router.get("/enquiries", authenticateToken, requireTenantAccess, authorize("read", "enquiry"), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.listEnquiries(req, res, next));
router.get("/v1/enquiries", authenticateToken, requireTenantAccess, authorize("read", "enquiry"), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.listEnquiries(req, res, next));
router.post("/enquiries", authenticateToken, requireTenantAccess, authorize("create", "enquiry"), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.createEnquiry(req, res, next));
router.post("/v1/enquiries", authenticateToken, requireTenantAccess, authorize("create", "enquiry"), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.createEnquiry(req, res, next));
router.get("/enquiries/:id", authenticateToken, requireTenantAccess, authorize("read", "enquiry", loadEnquiryAbacCtx), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.getEnquiry(req, res, next));
router.get("/v1/enquiries/:id", authenticateToken, requireTenantAccess, authorize("read", "enquiry", loadEnquiryAbacCtx), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.getEnquiry(req, res, next));
router.patch("/enquiries/:id", authenticateToken, requireTenantAccess, authorize("update", "enquiry", loadEnquiryAbacCtx), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.updateEnquiry(req, res, next));
router.patch("/v1/enquiries/:id", authenticateToken, requireTenantAccess, authorize("update", "enquiry", loadEnquiryAbacCtx), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.updateEnquiry(req, res, next));
router.get("/enquiries/:id/notes", authenticateToken, requireTenantAccess, authorize("read", "enquiry", loadEnquiryAbacCtx), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.listEnquiryNotes(req, res, next));
router.get("/v1/enquiries/:id/notes", authenticateToken, requireTenantAccess, authorize("read", "enquiry", loadEnquiryAbacCtx), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.listEnquiryNotes(req, res, next));
router.post("/enquiries/:id/notes", authenticateToken, requireTenantAccess, authorize("update", "enquiry", loadEnquiryAbacCtx), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.addEnquiryNote(req, res, next));
router.post("/v1/enquiries/:id/notes", authenticateToken, requireTenantAccess, authorize("update", "enquiry", loadEnquiryAbacCtx), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.addEnquiryNote(req, res, next));

// Quotation Builder & WhatsApp Dispatch (PRD Section 8, PR-013, PR-014 + MVP 6.1)
router.get("/enquiries/:id/quotes", authenticateToken, requireTenantAccess, authorize("read", "quote", loadEnquiryAbacCtx), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.listEnquiryQuotes(req, res, next));
router.get("/v1/enquiries/:id/quotes", authenticateToken, requireTenantAccess, authorize("read", "quote", loadEnquiryAbacCtx), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.listEnquiryQuotes(req, res, next));
router.post("/enquiries/:id/quotes", authenticateToken, requireTenantAccess, authorize("create", "quote", loadEnquiryAbacCtx), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.createQuote(req, res, next));
router.post("/v1/enquiries/:id/quotes", authenticateToken, requireTenantAccess, authorize("create", "quote", loadEnquiryAbacCtx), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.createQuote(req, res, next));
router.get(["/quotes/:id", "/quotations/:id"], authenticateToken, requireTenantAccess, authorize("read", "quote"), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.getQuote(req, res, next));
router.get(["/v1/quotes/:id", "/v1/quotations/:id"], authenticateToken, requireTenantAccess, authorize("read", "quote"), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.getQuote(req, res, next));
router.patch(["/quotes/:id", "/quotations/:id"], authenticateToken, requireTenantAccess, authorize("update", "quote"), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.updateQuote(req, res, next));
router.patch(["/v1/quotes/:id", "/v1/quotations/:id"], authenticateToken, requireTenantAccess, authorize("update", "quote"), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.updateQuote(req, res, next));
router.post(["/quotes/:id/revise", "/quotations/:id/revise"], authenticateToken, requireTenantAccess, authorize("create", "quote"), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.reviseQuote(req, res, next));
router.post(["/v1/quotes/:id/revise", "/v1/quotations/:id/revise"], authenticateToken, requireTenantAccess, authorize("create", "quote"), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.reviseQuote(req, res, next));
router.post(["/quotes/:id/send", "/quotations/:id/send"], authenticateToken, requireTenantAccess, authorize("update", "quote"), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.sendQuote(req, res, next));
router.post(["/v1/quotes/:id/send", "/v1/quotations/:id/send"], authenticateToken, requireTenantAccess, authorize("update", "quote"), requirePermission(PERMISSIONS.MANAGE_ENQUIRIES), (req, res, next) => resortController.sendQuote(req, res, next));

// Auth v1 alias (PRD Section 8)
router.post("/v1/auth/login", authLimiter, (req, res, next) => authController.login(req, res, next));

// =========================================================================
// 11. SARVYA CONNECT — WHATSAPP CAMPAIGN & CUSTOM TEMPLATE MANAGEMENT (/api/v1/*)
// =========================================================================
// sarvyaConnectController imported at module top

// Channel & Connected Sender Accounts
router.post("/v1/channels/whatsapp/connect", authenticateToken, requireWorkspaceAdmin, (req, res, next) => sarvyaConnectController.connectWhatsAppAccount(req, res, next));
router.get("/v1/channels/whatsapp/accounts", authenticateToken, (req, res, next) => sarvyaConnectController.listWhatsAppAccounts(req, res, next));

// Workspace Owner / Admin & Super Admin WhatsApp Line Lifecycle (Change, Disconnect, Reconnect, Remove)
// whatsappLineController imported at module top
router.get("/v1/whatsapp/lines", authenticateToken, requireWorkspaceAdmin, (req, res, next) => whatsappLineController.listWorkspaceLines(req, res, next));
router.get("/v1/whatsapp/lines/:id/impact", authenticateToken, requireWorkspaceAdmin, (req, res, next) => whatsappLineController.getWorkspaceLineImpact(req, res, next));
router.patch("/v1/whatsapp/lines/:id", authenticateToken, requireWorkspaceAdmin, (req, res, next) => whatsappLineController.changeWorkspaceLine(req, res, next));
router.post("/v1/whatsapp/lines/:id/disconnect", authenticateToken, requireWorkspaceAdmin, (req, res, next) => whatsappLineController.disconnectWorkspaceLine(req, res, next));
router.post("/v1/whatsapp/lines/:id/reconnect", authenticateToken, requireWorkspaceAdmin, (req, res, next) => whatsappLineController.reconnectWorkspaceLine(req, res, next));
router.delete("/v1/whatsapp/lines/:id", authenticateToken, requireWorkspaceAdmin, (req, res, next) => whatsappLineController.removeWorkspaceLine(req, res, next));

router.get("/v1/admin/tenants/:tenantId/whatsapp-lines", authenticateToken, requireAdmin, (req, res, next) => whatsappLineController.listTenantLinesAdmin(req, res, next));
router.get("/v1/admin/tenants/:tenantId/whatsapp-lines/:id/impact", authenticateToken, requireAdmin, (req, res, next) => whatsappLineController.getTenantLineImpactAdmin(req, res, next));
router.patch("/v1/admin/tenants/:tenantId/whatsapp-lines/:id", authenticateToken, requireAdmin, (req, res, next) => whatsappLineController.changeTenantLineAdmin(req, res, next));
router.post("/v1/admin/tenants/:tenantId/whatsapp-lines/:id/disconnect", authenticateToken, requireAdmin, (req, res, next) => whatsappLineController.disconnectTenantLineAdmin(req, res, next));
router.post("/v1/admin/tenants/:tenantId/whatsapp-lines/:id/reconnect", authenticateToken, requireAdmin, (req, res, next) => whatsappLineController.reconnectTenantLineAdmin(req, res, next));
router.delete("/v1/admin/tenants/:tenantId/whatsapp-lines/:id", authenticateToken, requireAdmin, (req, res, next) => whatsappLineController.removeTenantLineAdmin(req, res, next));

// Custom Visual Template Builder Lifecycle
router.get("/v1/whatsapp/templates", authenticateToken, (req, res, next) => sarvyaConnectController.listCustomTemplates(req, res, next));
router.post("/v1/whatsapp/templates", authenticateToken, requireWorkspaceAdmin, (req, res, next) => sarvyaConnectController.createCustomTemplate(req, res, next));
router.put("/v1/whatsapp/templates/:id", authenticateToken, requireWorkspaceAdmin, (req, res, next) => sarvyaConnectController.updateCustomTemplate(req, res, next));
router.post("/v1/whatsapp/templates/:id/clone", authenticateToken, requireWorkspaceAdmin, (req, res, next) => sarvyaConnectController.cloneCustomTemplate(req, res, next));
router.post("/v1/whatsapp/templates/:id/submit", authenticateToken, requireWorkspaceAdmin, (req, res, next) => sarvyaConnectController.submitTemplateToMeta(req, res, next));

// Messaging Governance, 1-to-1 Dispatch & Message Status Tracking
router.get("/v1/whatsapp/contacts/eligibility", authenticateToken, (req, res, next) => sarvyaConnectController.checkContactEligibility(req, res, next));
router.post("/v1/whatsapp/messages/send", authenticateToken, (req, res, next) => sarvyaConnectController.sendOneToOneMessage(req, res, next));
router.get("/v1/whatsapp/messages/:id", authenticateToken, (req, res, next) => sarvyaConnectController.getMessageStatusById(req, res, next));

// Validated Campaigns & Cost/Usage Accounting
router.post("/v1/whatsapp/campaigns", authenticateToken, requireTenantAccess, requirePermission(PERMISSIONS.SEND_BROADCASTS), broadcastLimiter, (req, res, next) => sarvyaConnectController.createCampaignV1(req, res, next));
router.post("/v1/whatsapp/campaigns/:id/launch", authenticateToken, requireTenantAccess, requirePermission(PERMISSIONS.SEND_BROADCASTS), broadcastLimiter, (req, res, next) => sarvyaConnectController.launchCampaignV1(req, res, next));
router.get("/v1/whatsapp/usage", authenticateToken, requireTenantAccess, (req, res, next) => sarvyaConnectController.getUsageAndBilling(req, res, next));

// Public Meta Webhook v1 Alias
router.get("/v1/webhooks/meta/whatsapp", (req, res, next) => webhookController.handleVerification(req, res, next));
router.post("/v1/webhooks/meta/whatsapp", (req, res, next) => webhookController.handleIncomingEvent(req, res, next));

// Visual Form Builder & Submissions
router.use(["/v1/forms", "/forms"], formsRoutes);

// Meta Template Registry & Custom Builder
router.use(templateRoutes);

// Click-to-Chat Links & In-App Customer Messaging
router.use(chatLinkRoutes);

// Multi-Industry Polymorphic Commerce & Catalog
router.use(commerceRoutes);
router.use(["/commerce", "/v1/commerce"], commerceRoutes);

// Dedicated E-Commerce Store, Inventory, Procurement, Fulfillment & BI ERP
router.use(["/v1/ecom", "/ecom"], ecomRoutes);

// Pay-In Checkout, Merchant Payouts & Settlements
router.use(payoutRoutes);

// Hospitality Inventory, Room & Rate Configuration Module
router.use(hospitalityRoutes);

// Dynamic In-App Experience Studio Module
router.use("/v1/inapp", inappExperienceRoutes);

// Dynamic Customer & Staff WhatsApp Commands CRUD (/api/v1/commands)
// whatsappCommandController imported at module top
router.get("/v1/commands", authenticateToken, requireWorkspaceAdmin, (req, res, next) => whatsappCommandController.listCommands(req, res, next));
router.put("/v1/commands/bulk", authenticateToken, requireWorkspaceAdmin, (req, res, next) => whatsappCommandController.bulkSaveCommands(req, res, next));
router.post("/v1/commands", authenticateToken, requireWorkspaceAdmin, (req, res, next) => whatsappCommandController.createOrUpdateCommand(req, res, next));
router.put("/v1/commands/:id", authenticateToken, requireWorkspaceAdmin, (req, res, next) => whatsappCommandController.createOrUpdateCommand(req, res, next));
router.delete("/v1/commands/:id", authenticateToken, requireWorkspaceAdmin, (req, res, next) => whatsappCommandController.deleteCommand(req, res, next));

// Public Dynamic In-App Experience Runtime
router.use(["/v1/public/x", "/public/x"], publicInappRoutes);

// Meta Embedded Signup v4 with Coexistence Mode
router.use(["/v1/channels/whatsapp/embedded-signup", "/channels/whatsapp/embedded-signup"], embeddedSignupRoutes);

// Self-Serve Subscriptions, Razorpay Billing & GST Tax Invoices
router.use(["/v1/billing", "/billing"], billingRoutes);

// Agency White-Label & Multi-Workspace Switcher
router.use(["/v1/agency", "/agency"], agencyRoutes);

// Universal Fulfillment routes are mounted with rate limiting directly in server.js

// Universal Flow Template Library & Client Configuration Engine
router.use(["/v1/template-library", "/template-library"], templateLibraryRoutes);
router.use(["/v1/template-installations", "/template-installations"], templateInstallationRoutes);

export default router;
