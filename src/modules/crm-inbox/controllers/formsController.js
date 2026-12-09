import formsService from "../services/formsService.js";
import { config } from "../../../shared/index.js";

function resolveBaseUrl(req) {
  if (config.PUBLIC_APP_URL) return String(config.PUBLIC_APP_URL).replace(/\/+$/, "");
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "http";
  const host = req.headers["x-forwarded-host"] || req.get("host") || `localhost:${config.PORT || 5000}`;
  return `${proto}://${host}`.replace(/\/+$/, "");
}

async function listForms(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const data = formsService.listForms(tenantId, resolveBaseUrl(req));
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function getForm(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const form = formsService.getFormById(tenantId, req.params.id, resolveBaseUrl(req));
    if (!form) return res.status(404).json({ success: false, message: "Form not found." });
    return res.json({ success: true, data: form });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function createForm(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const form = formsService.createForm(tenantId, req.body || {}, req.user?.id || "system", req.ip || null, resolveBaseUrl(req));
    return res.status(201).json({ success: true, data: form });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function updateForm(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const form = formsService.updateForm(tenantId, req.params.id, req.body || {}, req.user?.id || "system", req.ip || null, resolveBaseUrl(req));
    return res.json({ success: true, data: form });
  } catch (err) {
    const status = err.message === "Form not found." ? 404 : 400;
    return res.status(status).json({ success: false, message: err.message });
  }
}

async function deleteForm(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const ok = formsService.deleteForm(tenantId, req.params.id, req.user?.id || "system", req.ip || null);
    if (!ok) return res.status(404).json({ success: false, message: "Form not found." });
    return res.json({ success: true, message: "Form deleted." });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function listSubmissions(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const result = formsService.listSubmissions(tenantId, req.params.id || null, req.query || {});
    return res.json({ success: true, data: result.submissions, ...result });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function getPublicForm(req, res) {
  try {
    const form = formsService.getPublicForm(
      { tenantSlug: req.params.tenantSlug || null, formSlugOrId: req.params.formIdOrSlug || req.params.formSlug },
      { allowDraftPreview: req.query?.preview === "1", baseUrl: resolveBaseUrl(req) }
    );
    if (!form) return res.status(404).json({ success: false, message: "Form not found or unavailable." });
    return res.json({ success: true, data: form });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function submitPublicForm(req, res) {
  try {
    const result = await formsService.submitPublicForm({
      tenantSlug: req.params.tenantSlug || req.query?.tenantSlug || null,
      formIdOrSlug: req.params.formIdOrSlug || req.params.formSlug,
      body: req.body || {},
      ipAddress: req.ip || null,
      userAgent: req.get("user-agent") || null
    });
    return res.status(201).json({ success: true, data: result });
  } catch (err) {
    return res.status(err.statusCode || 400).json({
      success: false,
      message: err.message,
      validationErrors: err.validationErrors || undefined
    });
  }
}

export {
  listForms,
  getForm,
  createForm,
  updateForm,
  deleteForm,
  listSubmissions,
  getPublicForm,
  submitPublicForm
};

export default {
  listForms,
  getForm,
  createForm,
  updateForm,
  deleteForm,
  listSubmissions,
  getPublicForm,
  submitPublicForm
};
