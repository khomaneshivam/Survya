import express from "express";
const router = express.Router();
import studioController from "../controllers/studioController.js";
import { authenticateToken, requireWorkspaceAdmin } from "../../../shared/index.js";

router.use(authenticateToken, requireWorkspaceAdmin);

router.get("/overview", (req, res, next) => studioController.getOverview(req, res, next));
router.get("/components", (req, res, next) => studioController.getComponents(req, res, next));
router.get("/experiences", (req, res, next) => studioController.listExperiences(req, res, next));
router.post("/experiences/guided", (req, res, next) => studioController.createGuided(req, res, next));
router.post("/experiences/:id/share-link", (req, res, next) => studioController.generateShareLink(req, res, next));
router.get("/share-links", (req, res, next) => studioController.listShareLinks(req, res, next));
router.get("/execution-history", (req, res, next) => studioController.listExecutionHistory(req, res, next));

// Layer 3: Extensible Industry Experience Library & Isolated Try Demo
router.get("/blueprints", (req, res, next) => studioController.listBlueprints(req, res, next));
router.post("/blueprints/:key/demo/start", (req, res, next) => studioController.startBlueprintDemo(req, res, next));
router.post("/blueprints/:key/demo/navigate", (req, res, next) => studioController.navigateBlueprintDemo(req, res, next));
router.post("/blueprints/:key/install", (req, res, next) => studioController.installBlueprint(req, res, next));

// Layer 4: Business Goal Outcomes & Durable Email Notifications
router.get("/goals", (req, res, next) => studioController.listGoals(req, res, next));
router.get("/email-settings", (req, res, next) => studioController.getEmailSettings(req, res, next));
router.put("/email-settings", (req, res, next) => studioController.updateEmailSettings(req, res, next));
router.get("/email-logs", (req, res, next) => studioController.listEmailLogs(req, res, next));
router.post("/email-logs/:id/retry", (req, res, next) => studioController.retryEmailLog(req, res, next));

// Layer 5 & 6: Governance, Publishing Versioning, Rollback & Analytics
router.get("/experiences/:id/validate", (req, res, next) => studioController.validateExperience(req, res, next));
router.post("/experiences/:id/approve", (req, res, next) => studioController.approveExperience(req, res, next));
router.post("/experiences/:id/publish", (req, res, next) => studioController.publishExperience(req, res, next));
router.post("/experiences/:id/rollback", (req, res, next) => studioController.rollbackExperience(req, res, next));
router.get("/experiences/:id/versions", (req, res, next) => studioController.listVersions(req, res, next));
router.get("/audit-logs", (req, res, next) => studioController.listAuditLogs(req, res, next));
router.get("/analytics", (req, res, next) => studioController.getAnalytics(req, res, next));
router.get("/gbp-kit", (req, res, next) => studioController.getGbpKit(req, res, next));
router.put("/gbp-kit", (req, res, next) => studioController.updateGbpKit(req, res, next));
router.get("/domain-access", (req, res, next) => studioController.getDomainAccess(req, res, next));
router.post("/domain-access/activate", (req, res, next) => studioController.activateDomain(req, res, next));

export default router;