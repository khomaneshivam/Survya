import express from "express";
const router = express.Router();
import metaEmbeddedSignupService from "../services/metaEmbeddedSignupService.js";
import { authenticateToken, requireTenantAccess, authorize } from "../../../shared/index.js";

// All embedded signup endpoints require authentication & tenant isolation
router.use(authenticateToken, requireTenantAccess);

/**
 * GET /config
 * Returns parameters for Meta FB SDK & Embedded Signup v4
 */
router.get("/config", authorize("read", "settings"), async (req, res) => {
  try {
    const config = metaEmbeddedSignupService.getConfig({ tenantId: req.user.tenant_id });
    return res.status(200).json({ success: true, data: config });
  } catch (err) {
    console.error("[EmbeddedSignupRoutes] /config error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * POST /exchange
 * Exchanges OAuth code, encrypts token, subscribes webhooks and registers line
 */
router.post("/exchange", authorize("manage", "settings"), async (req, res) => {
  try {
    const {
      code,
      wabaId,
      phoneNumberId,
      displayName,
      phoneNumber,
      coexistenceMode,
      isSimulation
    } = req.body || {};

    const result = await metaEmbeddedSignupService.exchangeCode({
      code,
      wabaId,
      phoneNumberId,
      displayName,
      phoneNumber,
      coexistenceMode: Boolean(coexistenceMode),
      tenantId: req.user.tenant_id,
      userId: req.user.id,
      isSimulation: Boolean(isSimulation)
    });

    return res.status(200).json(result);
  } catch (err) {
    console.error("[EmbeddedSignupRoutes] /exchange error:", err);
    return res.status(400).json({ success: false, message: err.message });
  }
});

/**
 * POST /test-coexistence
 * Validates coexistence status and readiness checklist for a phone line
 */
router.post("/test-coexistence", async (req, res) => {
  try {
    const { phoneNumberId } = req.body || {};
    if (!phoneNumberId) {
      return res.status(400).json({ success: false, message: "phoneNumberId is required." });
    }

    const result = metaEmbeddedSignupService.testCoexistence({
      phoneNumberId,
      tenantId: req.user.tenant_id
    });

    return res.status(200).json(result);
  } catch (err) {
    console.error("[EmbeddedSignupRoutes] /test-coexistence error:", err);
    return res.status(400).json({ success: false, message: err.message });
  }
});

export default router;