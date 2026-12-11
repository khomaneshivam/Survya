/**
 * Platform-Admin Customer Business Setup Controller
 * Orchestrates setup sessions, discovery, extraction, spreadsheet import, mapping,
 * validation, conflict resolution, provisioning apply, verification tests, publish, and rollback.
 */
import { db } from "../../../shared/index.js";
import setupSessionService from "../services/setupSessionService.js";
import spreadsheetImportService from "../services/spreadsheetImportService.js";
import spreadsheetMappingService from "../services/spreadsheetMappingService.js";
import excelTemplateGeneratorService from "../services/excelTemplateGeneratorService.js";
import importConflictResolver from "../services/importConflictResolver.js";
import domainProvisioningService from "../services/domainProvisioningService.js";
import googlePlacesProvider from "../services/googlePlacesProvider.js";
import websiteExtractionService from "../services/websiteExtractionService.js";
import structuredExtractionService from "../services/structuredExtractionService.js";
import studioSetupProvisioningService from "../services/studioSetupProvisioningService.js";
import onboardingReadinessService from "../services/onboardingReadinessService.js";
import importRollbackService from "../services/importRollbackService.js";
import onboardingJobHandlers from "../services/onboardingJobHandlers.js";

function handleError(res, err) {
  const status = Number(err?.statusCode || 500);
  if (status >= 500) {
    console.error("[customerSetupController]", err);
  }
  return res.status(status).json({
    success: false,
    code: err?.code || "ONBOARDING_ERROR",
    message: err?.message || "Unexpected onboarding error"
  });
}

async function startOrResumeSetup(req, res) {
  try {
    const result = setupSessionService.createOrGetSetupSession(
      req.params.customerId,
      req.body || {},
      req.user,
      req.ip || null
    );
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function getActiveSetup(req, res) {
  try {
    const result = setupSessionService.getSetupSessionDetails(req.params.customerId, null);
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function getSetupById(req, res) {
  try {
    const result = setupSessionService.getSetupSessionDetails(req.params.customerId, req.params.setupId);
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function updateDomain(req, res) {
  try {
    const result = setupSessionService.updateSessionDomain(
      req.params.customerId,
      req.params.setupId,
      req.body || {},
      req.user,
      req.ip || null
    );
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function saveManualConfig(req, res) {
  try {
    const result = setupSessionService.saveManualSetupConfiguration(
      req.params.customerId,
      req.params.setupId,
      req.body || {},
      req.user,
      req.ip || null
    );
    return res.status(200).json({
      success: true,
      message: "Manual business configuration captured into review proposal.",
      data: result
    });
  } catch (err) {
    return handleError(res, err);
  }
}

async function getHistory(req, res) {
  try {
    const result = setupSessionService.getSetupHistory(req.params.customerId);
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function uploadSpreadsheet(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        code: "NO_FILE",
        message: "Attach an .xlsx or .csv file in the 'file' form field."
      });
    }
    const result = spreadsheetImportService.ingestUploadedSpreadsheet({
      customerId: req.params.customerId,
      setupId: req.params.setupId,
      file: req.file,
      operationMode: req.body?.operationMode || "CREATE_STORE",
      importMode: req.body?.importMode || "ATOMIC",
      asyncBackground: req.body?.async === "true" || req.body?.async === true,
      actorUser: req.user,
      ipAddress: req.ip || null
    });
    const statusCode = result.asyncAccepted ? 202 : 200;
    return res.status(statusCode).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function getMappings(req, res) {
  try {
    const session = setupSessionService.assertSessionOwnership(req.params.customerId, req.params.setupId);
    const saved = spreadsheetMappingService.getLatestMappingsForSession(session.tenantId, session.id);
    const source = spreadsheetImportService.getLatestSpreadsheetSource(session.tenantId, session.id);
    const suggested = source?.payload?.sheets
      ? spreadsheetMappingService.buildSuggestedMappings({
          tenantId: session.tenantId,
          setupSessionId: session.id,
          businessDomain: session.business_domain,
          sheets: source.payload.sheets
        })
      : null;

    return res.status(200).json({
      success: true,
      data: {
        schemaVersion: spreadsheetMappingService.CURRENT_SCHEMA_VERSION,
        businessDomain: session.business_domain,
        availableTargets: spreadsheetMappingService.STANDARD_TARGETS[session.business_domain] || spreadsheetMappingService.STANDARD_TARGETS.RETAIL_ECOM,
        savedMappings: saved,
        suggestedMappings: suggested?.mappedSheets || {}
      }
    });
  } catch (err) {
    return handleError(res, err);
  }
}

async function saveMappings(req, res) {
  try {
    const session = setupSessionService.assertSessionOwnership(req.params.customerId, req.params.setupId);
    const mappedSheets = req.body?.mappedSheets || {};
    const saved = spreadsheetMappingService.saveConfirmedMappings({
      tenantId: session.tenantId,
      setupSessionId: session.id,
      businessDomain: req.body?.businessDomain || session.business_domain,
      mappedSheets,
      saveAsReusableTemplate: Boolean(req.body?.saveAsReusableTemplate),
      templateName: req.body?.templateName || null,
      actorUserId: req.user?.id || "admin"
    });
    return res.status(200).json({ success: true, data: saved });
  } catch (err) {
    return handleError(res, err);
  }
}

async function validateSetup(req, res) {
  try {
    const preview = importConflictResolver.buildMergePreviewProposal({
      customerId: req.params.customerId,
      setupId: req.params.setupId,
      importMode: req.body?.importMode || "ATOMIC",
      operationMode: req.body?.operationMode || "CREATE_STORE",
      strictCategoryRef: Boolean(req.body?.strictCategoryRef),
      strictWarehouseRef: req.body?.strictWarehouseRef !== false,
      declaredDateFormat: req.body?.declaredDateFormat || "YYYY-MM-DD",
      actorUser: req.user
    });
    return res.status(200).json({
      success: true,
      data: {
        validation: preview.validation,
        proposal: preview.proposal,
        summary: preview.summary,
        diffRows: preview.diffRows,
        conflicts: preview.conflicts
      }
    });
  } catch (err) {
    return handleError(res, err);
  }
}

async function downloadValidationErrors(req, res) {
  try {
    const session = setupSessionService.assertSessionOwnership(req.params.customerId, req.params.setupId);
    const errors = db.prepare(`
      SELECT * FROM business_import_errors
      WHERE tenant_id = ? AND setup_session_id = ?
      ORDER BY id ASC
    `).all(session.tenantId, session.id);

    const report = excelTemplateGeneratorService.generateErrorReportBuffer({
      errors,
      format: req.query?.format || "csv"
    });
    res.setHeader("Content-Type", report.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${report.filename}"`);
    return res.status(200).send(report.buffer);
  } catch (err) {
    return handleError(res, err);
  }
}

async function getPreviewProposal(req, res) {
  try {
    const details = setupSessionService.getSetupSessionDetails(req.params.customerId, req.params.setupId);
    const forceRefresh = req.query?.refresh === "1" || req.query?.refresh === "true";
    if (!details.proposal || forceRefresh) {
      const built = importConflictResolver.buildMergePreviewProposal({
        customerId: req.params.customerId,
        setupId: req.params.setupId,
        importMode: req.query?.importMode || "ATOMIC",
        operationMode: req.query?.operationMode || "CREATE_STORE",
        actorUser: req.user
      });
      return res.status(200).json({ success: true, data: built });
    }

    let summary = {};
    let proposalData = {};
    try {
      summary = typeof details.proposal.summary_json === "string"
        ? JSON.parse(details.proposal.summary_json || "{}")
        : (details.proposal.summary_json || {});
    } catch (_) {}
    try {
      proposalData = typeof details.proposal.proposal_json === "string"
        ? JSON.parse(details.proposal.proposal_json || "{}")
        : (details.proposal.proposal_json || {});
    } catch (_) {}
    return res.status(200).json({
      success: true,
      data: {
        proposal: details.proposal,
        summary,
        diffRows: proposalData.diffRows || [],
        conflicts: details.conflicts,
        errors: details.errors,
        liveConfigHash: details.liveConfigHash
      }
    });
  } catch (err) {
    return handleError(res, err);
  }
}

async function resolveProposal(req, res) {
  try {
    const result = importConflictResolver.resolveProposalDecisions({
      customerId: req.params.customerId,
      setupId: req.params.setupId,
      expectedProposalVersion: req.body?.expectedProposalVersion ?? null,
      resolutions: req.body?.resolutions || [],
      fieldOverrides: req.body?.fieldOverrides || {},
      approveSensitiveFields: Boolean(req.body?.approveSensitiveFields),
      adminUser: req.user,
      ipAddress: req.ip || null
    });
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function applyDraft(req, res) {
  try {
    const isAsync = req.body?.async === true || req.body?.async === "true";
    if (isAsync) {
      const queued = onboardingJobHandlers.enqueueOnboardingJob({
        customerId: req.params.customerId,
        setupId: req.params.setupId,
        jobKind: "APPLY",
        jobType: "BUSINESS_ONBOARDING_APPLY",
        importMode: req.body?.importMode || "ATOMIC",
        idempotencyKey: req.body?.idempotencyKey || req.headers["idempotency-key"] || null,
        payload: {
          expectedProposalVersion: req.body?.expectedProposalVersion ?? null,
          actorUser: req.user,
          ipAddress: req.ip || null
        },
        actorUserId: req.user?.id || "admin"
      });
      return res.status(202).json({ success: true, data: queued });
    }

    const result = await domainProvisioningService.applySetupDraft({
      customerId: req.params.customerId,
      setupId: req.params.setupId,
      idempotencyKey: req.body?.idempotencyKey || req.headers["idempotency-key"] || null,
      expectedProposalVersion: req.body?.expectedProposalVersion ?? null,
      importMode: req.body?.importMode || "ATOMIC",
      adminUser: req.user,
      ipAddress: req.ip || null
    });
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function discoverBusiness(req, res) {
  try {
    const result = await googlePlacesProvider.discoverGoogleBusiness({
      customerId: req.params.customerId,
      setupId: req.params.setupId,
      googleMapsUrl: req.body?.googleMapsUrl || "",
      query: req.body?.query || "",
      city: req.body?.city || "",
      websiteUrl: req.body?.websiteUrl || "",
      adminUser: req.user,
      ipAddress: req.ip || null
    });
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function confirmDiscovery(req, res) {
  try {
    const result = googlePlacesProvider.confirmSelectedPlace({
      customerId: req.params.customerId,
      setupId: req.params.setupId,
      placeId: req.body?.placeId || null,
      websiteUrl: req.body?.websiteUrl || null,
      confirmCoordinates: Boolean(req.body?.confirmCoordinates),
      latitude: req.body?.latitude ?? null,
      longitude: req.body?.longitude ?? null,
      confirmedIdentity: req.body?.confirmedIdentity || null,
      adminUser: req.user,
      ipAddress: req.ip || null
    });
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function extractWebsite(req, res) {
  try {
    const targetUrl = req.body?.websiteUrl || "";
    const webRes = await websiteExtractionService.extractMerchantWebsite({
      customerId: req.params.customerId,
      setupId: req.params.setupId,
      websiteUrl: targetUrl,
      maxPages: req.body?.maxPages || null,
      adminUser: req.user,
      ipAddress: req.ip || null
    });
    let aiRes = null;
    if (req.body?.runAi) {
      aiRes = await structuredExtractionService.runStructuredExtraction({
        customerId: req.params.customerId,
        setupId: req.params.setupId,
        adminUser: req.user,
        ipAddress: req.ip || null
      });
    }
    return res.status(200).json({ success: true, data: { ...webRes, aiExtraction: aiRes } });
  } catch (err) {
    return handleError(res, err);
  }
}

async function runAiExtraction(req, res) {
  try {
    const result = await structuredExtractionService.runStructuredExtraction({
      customerId: req.params.customerId,
      setupId: req.params.setupId,
      adminUser: req.user,
      ipAddress: req.ip || null
    });
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function getReadiness(req, res) {
  try {
    const result = onboardingReadinessService.evaluateOnboardingReadiness(
      req.params.customerId,
      req.params.setupId
    );
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function runVerificationTests(req, res) {
  try {
    const result = onboardingReadinessService.runSyntheticVerificationSuite({
      customerId: req.params.customerId,
      setupId: req.params.setupId,
      adminUser: req.user,
      ipAddress: req.ip || null
    });
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function getAuthenticatedPreview(req, res) {
  try {
    const session = setupSessionService.assertSessionOwnership(req.params.customerId, req.params.setupId);
    const result = studioSetupProvisioningService.getAuthenticatedAdminPreview(session.tenantId, session.id);
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function publishConfiguration(req, res) {
  try {
    const result = onboardingReadinessService.publishSetupConfiguration({
      customerId: req.params.customerId,
      setupId: req.params.setupId,
      confirmPublish: req.body?.confirmPublish !== false,
      publishDraftWorkflow: Boolean(req.body?.publishDraftWorkflow),
      adminUser: req.user,
      ipAddress: req.ip || null
    });
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function listJobs(req, res) {
  try {
    const result = onboardingJobHandlers.listJobsForSession(req.params.customerId, req.params.setupId);
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function cancelJob(req, res) {
  try {
    const result = onboardingJobHandlers.cancelOnboardingJob({
      customerId: req.params.customerId,
      setupId: req.params.setupId,
      jobId: req.params.jobId,
      adminUser: req.user,
      ipAddress: req.ip || null
    });
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function getRollbackImpact(req, res) {
  try {
    const result = importRollbackService.assessRollbackImpact(req.params.customerId, req.params.setupId);
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

async function executeRollback(req, res) {
  try {
    const result = await importRollbackService.executeControlledRollback({
      customerId: req.params.customerId,
      setupId: req.params.setupId,
      importJobId: req.body?.importJobId || null,
      forceUnsafeRollback: Boolean(req.body?.forceUnsafeRollback),
      adminUser: req.user,
      ipAddress: req.ip || null
    });
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return handleError(res, err);
  }
}

export default {
  startOrResumeSetup,
  getActiveSetup,
  getSetupById,
  updateDomain,
  saveManualConfig,
  getHistory,
  uploadSpreadsheet,
  getMappings,
  saveMappings,
  validateSetup,
  downloadValidationErrors,
  getPreviewProposal,
  resolveProposal,
  applyDraft,
  discoverBusiness,
  confirmDiscovery,
  extractWebsite,
  runAiExtraction,
  getReadiness,
  runVerificationTests,
  getAuthenticatedPreview,
  publishConfiguration,
  listJobs,
  cancelJob,
  getRollbackImpact,
  executeRollback
};
