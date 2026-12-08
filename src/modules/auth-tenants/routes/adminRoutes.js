import express from "express";
const router = express.Router();
import adminController from "../controllers/adminController.js";
import { aiFlowBuilderConfigController } from "../../workflows/index.js";
import { authenticateToken, requireAdmin } from "../../../shared/index.js";

// User Management (Admin Only)
router.get("/users", authenticateToken, requireAdmin, (req, res, next) => adminController.listUsers(req, res, next));
router.post("/users", authenticateToken, requireAdmin, (req, res, next) => adminController.createUser(req, res, next));
router.get("/users/:userId", authenticateToken, requireAdmin, (req, res, next) => adminController.getUserDetails(req, res, next));
router.put("/users/:userId", authenticateToken, requireAdmin, (req, res, next) => adminController.updateUser(req, res, next));
router.delete("/users/:userId", authenticateToken, requireAdmin, (req, res, next) => adminController.deleteUser(req, res, next));
router.post("/users/:userId/status", authenticateToken, requireAdmin, (req, res, next) => adminController.updateUserStatus(req, res, next));
router.post("/users/:userId/role", authenticateToken, requireAdmin, (req, res, next) => adminController.updateUserRole(req, res, next));
router.post("/users/:userId/reset-password", authenticateToken, requireAdmin, (req, res, next) => adminController.resetUserPassword(req, res, next));
router.post("/users/:userId/assign-phone", authenticateToken, requireAdmin, (req, res, next) => adminController.assignPhoneNumber(req, res, next));
router.post("/users/:userId/claim-history", authenticateToken, requireAdmin, (req, res, next) => adminController.claimLegacyHistory(req, res, next));
router.get("/unassigned-summary", authenticateToken, requireAdmin, (req, res, next) => adminController.getUnassignedSummary(req, res, next));
router.post("/impersonate/:userId", authenticateToken, requireAdmin, (req, res, next) => adminController.impersonateUser(req, res, next));
router.get("/overview", authenticateToken, requireAdmin, (req, res, next) => adminController.getSystemOverview(req, res, next));

// AI Flow Builder configuration is platform-wide and must never disclose credentials.
router.get("/ai-flow-config", authenticateToken, requireAdmin, (req, res, next) => aiFlowBuilderConfigController.getAiFlowBuilderConfig(req, res, next));
router.put("/ai-flow-config", authenticateToken, requireAdmin, (req, res, next) => aiFlowBuilderConfigController.updateAiFlowBuilderConfig(req, res, next));

// Recycle Bin (Universal Soft/Hard Delete Recovery)
router.get("/recycle-bin", authenticateToken, requireAdmin, (req, res, next) => adminController.listRecycleBin(req, res, next));
router.post("/recycle-bin/:entityType/:id/restore", authenticateToken, requireAdmin, (req, res, next) => adminController.restoreRecycleBinItem(req, res, next));
router.delete("/recycle-bin/:entityType/:id/hard-delete", authenticateToken, requireAdmin, (req, res, next) => adminController.hardDeleteRecycleBinItem(req, res, next));

// DPDP Act 2023 Compliance & Privacy Desk
router.post("/compliance/consent", authenticateToken, requireAdmin, (req, res, next) => adminController.recordComplianceConsent(req, res, next));
router.get("/compliance/export/:phone", authenticateToken, requireAdmin, (req, res, next) => adminController.exportCompliancePii(req, res, next));
router.post("/compliance/erasure/:phone", authenticateToken, requireAdmin, (req, res, next) => adminController.executeComplianceErasure(req, res, next));
router.get("/compliance/requests", authenticateToken, requireAdmin, (req, res, next) => adminController.listComplianceRequests(req, res, next));
router.post("/compliance/requests", authenticateToken, requireAdmin, (req, res, next) => adminController.createComplianceRequest(req, res, next));
router.patch("/compliance/requests/:id", authenticateToken, requireAdmin, (req, res, next) => adminController.updateComplianceRequest(req, res, next));
router.get("/compliance/consent-ledger", authenticateToken, requireAdmin, (req, res, next) => adminController.listConsentLedger(req, res, next));

// WhatsApp Phone Number Registry (Protected & Admin Only for mutations)
router.get("/phone-numbers", authenticateToken, (req, res, next) => adminController.listPhoneNumbers(req, res, next));
router.post("/phone-numbers", authenticateToken, requireAdmin, (req, res, next) => adminController.registerPhoneNumber(req, res, next));
router.post("/phone-numbers/register-meta", authenticateToken, requireAdmin, (req, res, next) => adminController.registerMetaPhoneNumber(req, res, next));
router.post("/phone-numbers/:id/register-meta", authenticateToken, requireAdmin, (req, res, next) => adminController.registerMetaPhoneNumber(req, res, next));
router.post("/phone-numbers/:id/deregister-meta", authenticateToken, requireAdmin, (req, res, next) => adminController.deregisterMetaPhoneNumber(req, res, next));
router.post("/phone-numbers/:id/default", authenticateToken, requireAdmin, (req, res, next) => adminController.setDefaultPhoneNumber(req, res, next));
router.post("/phone-numbers/:id/token", authenticateToken, requireAdmin, (req, res, next) => adminController.updatePhoneNumberToken(req, res, next));
router.post("/phone-numbers/:id/test", authenticateToken, requireAdmin, (req, res, next) => adminController.testPhoneNumber(req, res, next));
router.delete("/phone-numbers/:id", authenticateToken, requireAdmin, (req, res, next) => adminController.deletePhoneNumber(req, res, next));

// Webhook Management & Diagnostics (Admin Only)
router.get("/webhooks/config", authenticateToken, requireAdmin, (req, res, next) => adminController.getWebhookConfig(req, res, next));
router.post("/webhooks/generate-token", authenticateToken, requireAdmin, (req, res, next) => adminController.generateNewVerifyToken(req, res, next));
router.post("/webhooks/save-token", authenticateToken, requireAdmin, (req, res, next) => adminController.saveWebhookToken(req, res, next));
router.post("/webhooks/test-handshake", authenticateToken, requireAdmin, (req, res, next) => adminController.testWebhookHandshake(req, res, next));
router.post("/webhooks/url-override", authenticateToken, requireAdmin, (req, res, next) => adminController.updateWebhookUrlOverride(req, res, next));

// Audit & Backup
router.get("/audit-logs", authenticateToken, requireAdmin, (req, res, next) => adminController.getAuditLogs(req, res, next));
router.post("/backup", authenticateToken, requireAdmin, (req, res, next) => adminController.exportBackup(req, res, next));

export default router;