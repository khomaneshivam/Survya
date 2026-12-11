import inappRuntimeService from "../services/inapp/inappRuntimeService.js";
import inappNegotiationService from "../services/inapp/inappNegotiationService.js";
import { ecomPublicStorefrontService as storefrontService } from "../../ecommerce/index.js";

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
      attribution: req.body?.attribution || req.query,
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

async function recordVisit(req, res) {
  try {
    const data = inappRuntimeService.recordPublicVisit(req.params.slug, {
      ...(req.body || {}),
      referrerUrl: req.body?.referrerUrl || req.headers.referer || null
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
}

async function submitEnquiry(req, res) {
  try {
    const result = inappRuntimeService.submitPublicEnquiry(req.params.slug, {
      ...(req.body || {}),
      referrerUrl: req.body?.referrerUrl || req.headers.referer || null
    });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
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

async function getStorefrontData(req, res) {
  try {
    const data = storefrontService.getStorefrontOverview(req.params.slug, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
}

async function getStorefrontCart(req, res) {
  try {
    const data = storefrontService.getOrCreatePublicCart(req.params.slug, {
      cartToken: req.query?.cartToken || null,
      sessionToken: req.query?.sessionToken || null
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
}

async function upsertStorefrontCartItem(req, res) {
  try {
    const data = storefrontService.updatePublicCartItem(req.params.slug, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, code: err.code || undefined, message: err.message });
  }
}

async function updateStorefrontCartMeta(req, res) {
  try {
    const data = storefrontService.updatePublicCartMeta(req.params.slug, req.body?.cartToken, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
}

async function validateStorefrontCoupon(req, res) {
  try {
    const quote = storefrontService.validateStorefrontCoupon(req.params.slug, req.body || {});
    return res.status(200).json({ success: !quote.couponError, quote, message: quote.couponError || null });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, code: err.code || undefined, message: err.message });
  }
}

async function checkoutStorefront(req, res) {
  try {
    const result = await storefrontService.checkoutPublicStorefront(req.params.slug, req.body || {});
    return res.status(201).json({ success: true, data: result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, code: err.code || undefined, message: err.message });
  }
}

async function verifyStorefrontPayment(req, res) {
  try {
    const result = await storefrontService.verifyPublicPayment(req.params.slug, req.body || {});
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
}

async function trackStorefrontOrder(req, res) {
  try {
    const data = storefrontService.trackPublicOrder(req.params.slug, req.params.ref, req.query?.phone || null);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
}

async function getStorefrontInvoiceHtml(req, res) {
  try {
    const html = storefrontService.getPublicOrderInvoiceHtml(req.params.slug, req.params.ref);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(html);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
}

async function submitStorefrontReturn(req, res) {
  try {
    const data = await storefrontService.submitPublicReturnRequest(req.params.slug, req.params.ref, req.body || {});
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
}

export {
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
  recordVisit,
  submitEnquiry,
  submitNegotiationOffer,
  getNegotiationStatus,
  getStorefrontData,
  getStorefrontCart,
  upsertStorefrontCartItem,
  updateStorefrontCartMeta,
  validateStorefrontCoupon,
  checkoutStorefront,
  verifyStorefrontPayment,
  trackStorefrontOrder,
  getStorefrontInvoiceHtml,
  submitStorefrontReturn
};

export default {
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
  recordVisit,
  submitEnquiry,
  submitNegotiationOffer,
  getNegotiationStatus,
  getStorefrontData,
  getStorefrontCart,
  upsertStorefrontCartItem,
  updateStorefrontCartMeta,
  validateStorefrontCoupon,
  checkoutStorefront,
  verifyStorefrontPayment,
  trackStorefrontOrder,
  getStorefrontInvoiceHtml,
  submitStorefrontReturn
};