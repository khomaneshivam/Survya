const inappRuntimeService = require("../services/inapp/inappRuntimeService");
const inappNegotiationService = require("../services/inapp/inappNegotiationService");

/**
 * Controller for public unauthenticated runtime endpoints (/api/v1/public/x/:slug)
 */

async function getExperience(req, res) {
  try {
    const { slug } = req.params;
    const data = inappRuntimeService.getPublicExperience(slug);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    const statusCode = err.statusCode || (err.message.includes("not found") ? 404 : 500);
    return res.status(statusCode).json({
      success: false,
      message: err.message,
      status: err.status || undefined
    });
  }
}

async function handleSession(req, res) {
  try {
    const { slug } = req.params;
    const { sessionToken, contactPhone, contactName, initialData, demoMode = false } = req.body || {};
    const data = inappRuntimeService.startOrResumeSession(slug, {
      sessionToken,
      contactPhone,
      contactName,
      initialData,
      demoMode: Boolean(demoMode)
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message: err.message
    });
  }
}

async function getCatalog(req, res) {
  try {
    const { slug } = req.params;
    const result = inappRuntimeService.getCatalogItems(slug, req.query);
    return res.status(200).json(result);
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message: err.message
    });
  }
}

async function getGallery(req, res) {
  try {
    const { slug } = req.params;
    const result = inappRuntimeService.getPublicGallery(slug);
    return res.status(200).json({
      success: true,
      ...result
    });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message: err.message
    });
  }
}

async function handleNavigate(req, res) {
  try {
    const { slug } = req.params;
    const {
      sessionToken,
      fromScreenKey,
      action,
      targetScreenKey,
      formValues,
      selectedItemId,
      expectedLockVersion
    } = req.body || {};

    const data = await inappRuntimeService.navigateSession(slug, {
      sessionToken,
      fromScreenKey,
      action,
      targetScreenKey,
      formValues,
      selectedItemId,
      expectedLockVersion
    });

    if (data && data.goalStatus === "COMPLETED") {
      try {
        const waConf = await inappRuntimeService.dispatchWhatsappConfirmation(
          sessionToken,
          data,
          { isSimulation: Boolean(req.body?.isSimulation) }
        );
        data.whatsappConfirmation = waConf;
        if (waConf?.success && data.stateData) {
          data.stateData.whatsapp_confirmation_sent = true;
          if (waConf.body) data.stateData.whatsapp_confirmation_text = waConf.body;
        }
      } catch (_) {}
    }

    return res.status(200).json({ success: true, data });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      code: err.code || undefined,
      message: err.message,
      fieldErrors: err.fieldErrors || undefined
    });
  }
}

async function redeemContinuation(req, res) {
  try {
    const { slug } = req.params;
    const { ct, token, continuationToken } = req.body || {};
    const rawToken = ct || token || continuationToken || req.query?.token || req.query?.ct;
    const data = inappRuntimeService.redeemContinuation(slug, rawToken);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      code: err.code || undefined,
      message: err.message
    });
  }
}

async function switchChannel(req, res) {
  try {
    const { slug } = req.params;
    const { sessionToken, targetChannel, note } = req.body || {};
    const data = inappRuntimeService.switchChannelOwner(slug, {
      sessionToken,
      targetChannel,
      note
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      message: err.message
    });
  }
}

async function getManifest(req, res) {
  try {
    const { slug } = req.params;
    const manifest = inappRuntimeService.getExperienceManifest(slug);
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.status(200).json(manifest);
  } catch (err) {
    const statusCode = err.statusCode || 404;
    return res.status(statusCode).json({ success: false, message: err.message });
  }
}

async function getAvailability(req, res) {
  try {
    const { slug } = req.params;
    const result = inappRuntimeService.getPublicAvailability(slug, req.query || {});
    return res.status(200).json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
}

async function calculateQuote(req, res) {
  try {
    const { slug } = req.params;
    const quote = inappRuntimeService.calculatePublicQuote(slug, req.body || {});
    return res.status(200).json({ success: true, quote });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
}

async function getActivity(req, res) {
  try {
    const { slug } = req.params;
    const result = inappRuntimeService.getVisitorActivity(slug, {
      sessionToken: req.query?.sessionToken || req.headers["x-session-token"] || null,
      phone: req.query?.phone || null
    });
    return res.status(200).json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
}

async function bookExperience(req, res) {
  try {
    const { slug } = req.params;
    const result = await inappRuntimeService.completePublicBooking(slug, req.body || {});
    return res.status(200).json(result);
  } catch (err) {
    console.error("[inappRuntimeController] bookExperience failed:", {
      slug: req.params?.slug,
      receivedItemId: req.body?.offeringId || req.body?.roomTypeId || req.body?.itemId || req.body?.items?.[0]?.offeringId || null,
      statusCode: err.statusCode || 500,
      code: err.code || null,
      message: err.message
    });
    return res.status(err.statusCode || 500).json({
      success: false,
      code: err.code || undefined,
      message: err.message
    });
  }
}

async function submitNegotiationOffer(req, res) {
  try {
    const { slug } = req.params;
    const result = inappNegotiationService.submitOffer(slug, req.body || {});
    return res.status(result.success ? 200 : 400).json(result);
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      code: err.code || undefined,
      message: err.message
    });
  }
}

async function getNegotiationStatus(req, res) {
  try {
    const { slug, negotiationId } = req.params;
    const sessionToken = req.query?.sessionToken || req.headers["x-session-token"] || null;
    const data = inappNegotiationService.getNegotiation(slug, negotiationId, sessionToken);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
}

module.exports = {
  getExperience,
  handleSession,
  getCatalog,
  getGallery,
  handleNavigate,
  redeemContinuation,
  switchChannel,
  getManifest,
  getAvailability,
  calculateQuote,
  getActivity,
  bookExperience,
  submitNegotiationOffer,
  getNegotiationStatus
};

