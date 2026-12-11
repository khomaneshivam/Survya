/**
 * Platform-Admin Customer Account Directory Controller
 */
import { config, getSetting } from "../../../shared/index.js";
import customerDirectoryService from "../services/customerDirectoryService.js";
import setupSessionService from "../services/setupSessionService.js";
import {
  listTemplateCatalog,
  generateTemplateWorkbookBuffer
} from "../services/excelTemplateGeneratorService.js";

async function listCustomers(req, res) {
  try {
    const data = customerDirectoryService.listCustomers(req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, code: err.code, message: err.message });
  }
}

async function createCustomer(req, res) {
  try {
    const created = await customerDirectoryService.createCustomerAccount(
      req.body || {},
      req.user,
      req.ip || null
    );
    return res.status(201).json({
      success: true,
      message: `Customer '${created.businessName}' created on Tenant #${created.tenantId}.`,
      data: created
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, code: err.code, message: err.message });
  }
}

async function getCustomerDetail(req, res) {
  try {
    const detail = customerDirectoryService.getCustomerDetail(req.params.customerId);
    return res.status(200).json({ success: true, data: detail });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, code: err.code, message: err.message });
  }
}

/**
 * Reports non-secret provider availability & feature flags to the Admin Wizard UI.
 * Never exposes actual API keys to the frontend.
 */
async function getProviderStatus(req, res) {
  try {
    const hasGoogleMapsKey = Boolean(getSetting("GOOGLE_MAPS_API_KEY") || process.env.GOOGLE_MAPS_API_KEY || config.GOOGLE_MAPS_API_KEY);
    const hasGeminiKey = Boolean(getSetting("GEMINI_API_KEY") || process.env.GEMINI_API_KEY || config.GEMINI_API_KEY);
    const hasOpenAiKey = Boolean(getSetting("OPENAI_API_KEY") || process.env.OPENAI_API_KEY || config.OPENAI_API_KEY);

    return res.status(200).json({
      success: true,
      data: {
        importEnabled: Boolean(config.BUSINESS_IMPORT_ENABLED),
        providers: {
          googlePlaces: {
            enabled: Boolean(config.BUSINESS_IMPORT_GOOGLE_ENABLED),
            configured: hasGoogleMapsKey,
            status: !config.BUSINESS_IMPORT_GOOGLE_ENABLED
              ? "DISABLED"
              : (hasGoogleMapsKey ? "READY" : "CONFIGURATION_REQUIRED"),
            monthlyBudgetUsd: Number(config.BUSINESS_IMPORT_GOOGLE_MONTHLY_BUDGET_USD || 50)
          },
          website: {
            enabled: Boolean(config.BUSINESS_IMPORT_WEBSITE_ENABLED),
            status: config.BUSINESS_IMPORT_WEBSITE_ENABLED ? "READY" : "DISABLED",
            maxPages: Number(config.BUSINESS_IMPORT_MAX_PAGES || 5),
            timeoutMs: Number(config.BUSINESS_IMPORT_TIMEOUT_MS || 10000)
          },
          spreadsheet: {
            enabled: Boolean(config.BUSINESS_IMPORT_SPREADSHEET_ENABLED),
            status: config.BUSINESS_IMPORT_SPREADSHEET_ENABLED ? "READY" : "DISABLED",
            maxFileSizeMb: Number(config.BUSINESS_IMPORT_MAX_FILE_SIZE_MB || 25),
            maxRows: Number(config.BUSINESS_IMPORT_MAX_ROWS || 5000)
          },
          ai: {
            enabled: Boolean(config.BUSINESS_IMPORT_AI_ENABLED),
            configured: hasGeminiKey || hasOpenAiKey,
            status: !config.BUSINESS_IMPORT_AI_ENABLED
              ? "DISABLED"
              : ((hasGeminiKey || hasOpenAiKey) ? "READY" : "DETERMINISTIC_FALLBACK_ONLY")
          }
        }
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function getCustomerSetupHistory(req, res) {
  try {
    const history = setupSessionService.getSetupHistory(req.params.customerId);
    return res.status(200).json({ success: true, data: history });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, code: err.code, message: err.message });
  }
}

async function listTemplates(req, res) {
  try {
    return res.status(200).json({ success: true, data: listTemplateCatalog() });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function downloadTemplate(req, res) {
  try {
    const tpl = generateTemplateWorkbookBuffer(req.params.domain);
    res.setHeader("Content-Type", tpl.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${tpl.filename}"`);
    res.setHeader("X-Schema-Version", tpl.schemaVersion);
    return res.status(200).send(tpl.buffer);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, code: err.code, message: err.message });
  }
}

export default {
  listCustomers,
  createCustomer,
  getCustomerDetail,
  getProviderStatus,
  getCustomerSetupHistory,
  listTemplates,
  downloadTemplate
};
