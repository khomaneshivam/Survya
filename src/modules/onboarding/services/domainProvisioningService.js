/**
 * Domain Provisioning Orchestrator
 * Routes approved onboarding proposals to domain-specific provisioning adapters
 * with strict idempotency, staleness enforcement, change manifest persistence,
 * and automatic conflict-safety validation.
 */
import crypto from "node:crypto";
import { db, writeAuditLog } from "../../../shared/index.js";
import {
  assertSessionOwnership,
  computeLiveConfigHash,
  transitionSetupState,
  SETUP_STATES
} from "./setupSessionService.js";
import { sanitizeForAuditLog } from "./sourcePolicyService.js";
import { applyEcommerceProposal } from "./adapters/ecommerceProvisioningAdapter.js";
import { applyHospitalityProposal } from "./adapters/hospitalityProvisioningAdapter.js";
import { applyRestaurantProposal } from "./adapters/restaurantProvisioningAdapter.js";
import { applyServiceProposal } from "./adapters/serviceProvisioningAdapter.js";
import { provisionDraftStudioArtifacts } from "./studioSetupProvisioningService.js";

function parseJsonSafe(raw, fallback = null) {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw;
  try { return JSON.parse(raw); } catch (_) { return fallback; }
}

/**
 * Applies the active validated & approved proposal as draft into the tenant's business domain.
 * Enforces idempotencyKey + expectedProposalVersion + baseStateHash freshness + Atomic/Partial rules.
 */
export async function applySetupDraft({
  customerId,
  setupId,
  idempotencyKey = null,
  expectedProposalVersion = null,
  importMode = "ATOMIC",
  adminUser = null,
  ipAddress = null,
  simulateFailureAtItemIndex = null
} = {}) {
  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;
  const actorId = String(adminUser?.id || "admin");

  const resolvedIdempKey = String(idempotencyKey || `apply_${tid}_${sid}_v${expectedProposalVersion || "latest"}`).trim();

  // 1. Idempotency check: if identical key already committed cleanly, return original outcome without duplicate DB mutations!
  const priorJob = db.prepare(`
    SELECT * FROM business_import_jobs
    WHERE tenant_id = ? AND idempotency_key = ?
    LIMIT 1
  `).get(tid, resolvedIdempKey);

  if (priorJob && priorJob.committed_at) {
    const priorSummary = parseJsonSafe(priorJob.result_summary_json, {});
    return {
      idempotentReplay: true,
      jobId: priorJob.id,
      status: priorJob.status,
      committedAt: priorJob.committed_at,
      result: priorSummary
    };
  }

  // 2. Load active proposal & enforce concurrency/staleness guards
  const propRow = session.active_proposal_id
    ? db.prepare("SELECT * FROM business_import_proposals WHERE id = ? AND tenant_id = ?").get(session.active_proposal_id, tid)
    : null;
  if (!propRow) {
    const err = new Error("No active configuration proposal found. Validate or save inputs first.");
    err.statusCode = 400;
    err.code = "PROPOSAL_REQUIRED";
    throw err;
  }

  if (expectedProposalVersion !== null && expectedProposalVersion !== undefined && Number(expectedProposalVersion) !== Number(propRow.proposal_version)) {
    const err = new Error(`Expected proposal version v${expectedProposalVersion} does not match current v${propRow.proposal_version}.`);
    err.statusCode = 409;
    err.code = "CONCURRENT_MODIFICATION";
    throw err;
  }

  const currentLiveHash = computeLiveConfigHash(tid);
  if (propRow.base_state_hash !== currentLiveHash) {
    db.prepare("UPDATE business_import_proposals SET status = 'STALE' WHERE id = ? AND tenant_id = ?").run(propRow.id, tid);
    const err = new Error("Underlying tenant business state changed since preview generation. Re-validate before applying.");
    err.statusCode = 409;
    err.code = "STALE_PREVIEW";
    throw err;
  }

  // Check unresolved conflicts
  const unresolvedCount = Number(
    db.prepare(`
      SELECT COUNT(*) as c FROM business_import_conflicts
      WHERE tenant_id = ? AND proposal_id = ? AND resolution_action IN ('UNRESOLVED', 'RESOLVE_LATER')
    `).get(tid, propRow.id)?.c || 0
  );
  if (unresolvedCount > 0) {
    const err = new Error(`${unresolvedCount} unresolved multi-source conflict(s) remain. Resolve conflicts before applying.`);
    err.statusCode = 409;
    err.code = "UNRESOLVED_CONFLICTS";
    throw err;
  }

  const resolvedMode = String(importMode || "ATOMIC").toUpperCase();
  const blockingErrors = db.prepare(`
    SELECT * FROM business_import_errors
    WHERE tenant_id = ? AND setup_session_id = ? AND severity = 'BLOCKING_ERROR'
  `).all(tid, sid);

  if (resolvedMode === "ATOMIC" && blockingErrors.length > 0) {
    const err = new Error(`Atomic import blocked by ${blockingErrors.length} validation error(s). Resolve errors or choose explicit PARTIAL mode.`);
    err.statusCode = 400;
    err.code = "ATOMIC_VALIDATION_BLOCKED";
    throw err;
  }

  // 3. Record apply job entry
  const correlationId = `apply_${crypto.randomBytes(6).toString("hex")}`;
  const startedAtMs = Date.now();
  const jobIns = db.prepare(`
    INSERT INTO business_import_jobs (
      tenant_id, setup_session_id, correlation_id, job_kind, import_mode, operation_mode,
      idempotency_key, status, progress_current, progress_total, stage_label, started_at, created_by
    ) VALUES (?, ?, ?, 'APPLY', ?, ?, ?, 'APPLYING', 0, 100, 'Applying approved draft', UTC_TIMESTAMP(), ?)
  `).run(tid, sid, correlationId, resolvedMode, "PROVISION", resolvedIdempKey, actorId);
  const importJobId = Number(jobIns.lastInsertRowid);

  transitionSetupState(tid, sid, SETUP_STATES.APPLYING, {
    actorUserId: actorId,
    ipAddress
  });

  const proposalData = parseJsonSafe(propRow.proposal_json, {});
  const domain = String(session.business_domain || "RETAIL_ECOM").toUpperCase();

  try {
    let adapterResult;
    if (domain === "RETAIL_ECOM" || domain === "B2B_WHOLESALE") {
      adapterResult = await applyEcommerceProposal({
        tenantId: tid,
        setupSessionId: sid,
        importJobId,
        proposalData,
        importMode: resolvedMode,
        actorUserId: actorId,
        simulateFailureAtItemIndex
      });
    } else if (domain === "HOSPITALITY") {
      adapterResult = await applyHospitalityProposal({
        tenantId: tid,
        setupSessionId: sid,
        importJobId,
        proposalData,
        importMode: resolvedMode,
        actorUserId: actorId
      });
    } else if (domain === "RESTAURANT_FOOD") {
      adapterResult = await applyRestaurantProposal({
        tenantId: tid,
        setupSessionId: sid,
        importJobId,
        proposalData,
        importMode: resolvedMode,
        actorUserId: actorId
      });
    } else {
      adapterResult = await applyServiceProposal({
        tenantId: tid,
        domain,
        setupSessionId: sid,
        importJobId,
        proposalData,
        importMode: resolvedMode,
        actorUserId: actorId
      });
    }

    // Ensure DRAFT Studio experience screens + DRAFT onboarding flow exist (never touches live published flows)
    const studioRes = provisionDraftStudioArtifacts({
      tenantId: tid,
      setupSessionId: sid,
      domain,
      proposalData,
      adapterResult,
      actorUserId: actorId
    });
    if (studioRes?.changes?.length) {
      adapterResult.changes = [...(adapterResult.changes || []), ...studioRes.changes];
      adapterResult.appliedChangesCount = (adapterResult.changes || []).length;
    }
    adapterResult.experienceId = adapterResult.experienceId || studioRes?.experienceId || null;
    adapterResult.draftFlowId = studioRes?.draftFlowId || null;

    // Persist granular change manifest rows for auditability & controlled rollback
    const insChg = db.prepare(`
      INSERT INTO business_import_record_changes (
        tenant_id, setup_session_id, import_job_id, target_table, target_record_id,
        change_type, before_snapshot_json, after_snapshot_json, is_reversible
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const ch of adapterResult.changes || []) {
      insChg.run(
        tid,
        sid,
        importJobId,
        ch.targetTable,
        ch.targetRecordId,
        ch.changeType,
        ch.beforeSnapshot ? JSON.stringify(ch.beforeSnapshot) : null,
        ch.afterSnapshot ? JSON.stringify(ch.afterSnapshot) : null,
        ch.isReversible ? 1 : 0
      );
    }

    const durationMs = Math.max(1, Date.now() - startedAtMs);
    const hasPartialSkips = resolvedMode === "PARTIAL" && ((adapterResult.skippedItems || []).length > 0 || blockingErrors.length > 0);
    const finalStatus = hasPartialSkips ? SETUP_STATES.PARTIALLY_COMPLETED : SETUP_STATES.APPLIED_AS_DRAFT;

    const resultSummary = {
      ...adapterResult,
      importMode: resolvedMode,
      partialCompleted: hasPartialSkips,
      changes: undefined
    };

    db.prepare(`
      UPDATE business_import_jobs
      SET status = ?,
          progress_current = 100,
          stage_label = 'Provisioned as draft',
          committed_at = UTC_TIMESTAMP(),
          duration_ms = ?,
          result_summary_json = ?,
          completed_at = UTC_TIMESTAMP()
      WHERE id = ? AND tenant_id = ?
    `).run(finalStatus, durationMs, JSON.stringify(resultSummary), importJobId, tid);

    db.prepare("UPDATE business_import_proposals SET status = 'APPLIED', updated_at = UTC_TIMESTAMP() WHERE id = ? AND tenant_id = ?")
      .run(propRow.id, tid);

    transitionSetupState(tid, sid, finalStatus, {
      lastAppliedJobId: importJobId,
      readinessScore: hasPartialSkips ? 45 : 60,
      readinessState: "CONFIGURED",
      actorUserId: actorId,
      ipAddress,
      auditAction: "ONBOARDING_DRAFT_APPLIED",
      auditMeta: sanitizeForAuditLog({
        importJobId,
        domain,
        importMode: resolvedMode,
        appliedChangesCount: adapterResult.appliedChangesCount,
        skippedCount: (adapterResult.skippedItems || []).length
      })
    });

    writeAuditLog(db, {
      tenantId: tid,
      actorUserId: actorId,
      action: "ONBOARDING_PROPOSAL_COMMITTED",
      entityType: "IMPORT_JOB",
      entityId: importJobId,
      metadata: sanitizeForAuditLog(resultSummary),
      ipAddress
    });

    return {
      idempotentReplay: false,
      jobId: importJobId,
      status: finalStatus,
      result: resultSummary
    };
  } catch (err) {
    const durationMs = Math.max(1, Date.now() - startedAtMs);
    db.prepare(`
      UPDATE business_import_jobs
      SET status = 'FAILED',
          error_code = ?,
          error_message = ?,
          duration_ms = ?,
          completed_at = UTC_TIMESTAMP()
      WHERE id = ? AND tenant_id = ?
    `).run(String(err.code || "APPLY_FAILED").slice(0, 64), String(err.message || "Apply failed"), durationMs, importJobId, tid);

    try {
      transitionSetupState(tid, sid, SETUP_STATES.FAILED, {
        actorUserId: actorId,
        ipAddress,
        auditAction: "ONBOARDING_APPLY_FAILED",
        auditMeta: { importJobId, errorCode: err.code || "APPLY_FAILED", errorMessage: err.message }
      });
    } catch (_) {}

    throw err;
  }
}

export default {
  applySetupDraft
};
