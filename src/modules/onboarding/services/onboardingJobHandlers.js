/**
 * Asynchronous Background Onboarding Worker Handlers & Cancellation Service
 * Enforces immutable worker-job tenant context locking so UI customer switching
 * cannot contaminate an executing background job, handles pre-commit cancellation vs
 * committed-rollback warnings, and supports stale-lock cleanup.
 */
import crypto from "node:crypto";
import { db, enqueueJob, writeAuditLog } from "../../../shared/index.js";
import { assertSessionOwnership, transitionSetupState, SETUP_STATES } from "./setupSessionService.js";
import { validateSetupConfiguration } from "./businessConfigValidator.js";
import { buildMergePreviewProposal } from "./importConflictResolver.js";
import { applySetupDraft } from "./domainProvisioningService.js";
import { discoverGoogleBusiness } from "./googlePlacesProvider.js";
import { extractMerchantWebsite } from "./websiteExtractionService.js";
import { executeControlledRollback } from "./importRollbackService.js";

/**
 * Enqueues an onboarding background operation cleanly pinned to the target tenantId + setupId.
 */
export function enqueueOnboardingJob({
  customerId,
  setupId,
  jobKind = "APPLY",
  jobType = "BUSINESS_ONBOARDING_APPLY",
  operationMode = "PROVISION",
  importMode = "ATOMIC",
  idempotencyKey = null,
  payload = {},
  actorUserId = "admin"
} = {}) {
  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;
  const correlationId = `bg_${crypto.randomBytes(6).toString("hex")}`;
  const effectiveIdemp = idempotencyKey || `${jobType}_${tid}_${sid}_${correlationId}`;

  const ins = db.prepare(`
    INSERT INTO business_import_jobs (
      tenant_id, setup_session_id, correlation_id, job_kind, import_mode, operation_mode,
      idempotency_key, status, progress_current, progress_total, stage_label, started_at, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'QUEUED', 0, 100, 'Queued for background worker execution', UTC_TIMESTAMP(), ?)
  `).run(tid, sid, correlationId, jobKind, importMode, operationMode, effectiveIdemp, String(actorUserId));

  const importJobId = Number(ins.lastInsertRowid);
  const qRes = enqueueJob({
    tenantId: tid,
    queueName: "default",
    jobType,
    idempotencyKey: `sys_${effectiveIdemp}`,
    payload: {
      ...payload,
      tenantId: tid, // Locked authoritatively to target customer tenant!
      setupSessionId: sid,
      importJobId,
      importMode,
      operationMode,
      correlationId
    }
  });

  db.prepare(`
    UPDATE business_import_jobs SET queue_job_id = ? WHERE id = ? AND tenant_id = ?
  `).run(qRes.jobId || null, importJobId, tid);

  return {
    importJobId,
    queueJobId: qRes.jobId || null,
    correlationId,
    tenantId: tid,
    setupSessionId: sid,
    status: "QUEUED"
  };
}

function assertLockedTenantScope(payload, queueJob) {
  const lockedTenantId = Number(queueJob?.tenant_id || 0);
  const payloadTenantId = Number(payload?.tenantId || 0);
  if (!lockedTenantId || (payloadTenantId && payloadTenantId !== lockedTenantId)) {
    const err = new Error(`Worker context violation: locked tenant #${lockedTenantId} mismatches payload tenant #${payloadTenantId}.`);
    err.code = "WORKER_TENANT_MISMATCH";
    throw err;
  }
  return lockedTenantId;
}

function isJobCancellationRequested(tenantId, importJobId) {
  if (!importJobId) return false;
  const row = db.prepare(`
    SELECT cancellation_requested, status FROM business_import_jobs
    WHERE id = ? AND tenant_id = ?
  `).get(Number(importJobId), Number(tenantId));
  return Boolean(row && (Number(row.cancellation_requested) === 1 || row.status === "CANCELLED"));
}

export async function handleValidateJob(payload, queueJob) {
  const tid = assertLockedTenantScope(payload, queueJob);
  const sid = Number(payload.setupSessionId);
  if (isJobCancellationRequested(tid, payload.importJobId)) {
    return { cancelled: true, reason: "PRE_COMMIT_CANCELLED" };
  }
  const valRes = validateSetupConfiguration({
    customerId: tid,
    setupId: sid,
    importMode: payload.importMode || "ATOMIC",
    operationMode: payload.operationMode || "CREATE_STORE",
    actorUser: { id: "worker" }
  });
  const preview = buildMergePreviewProposal({
    customerId: tid,
    setupId: sid,
    importMode: payload.importMode || "ATOMIC",
    operationMode: payload.operationMode || "CREATE_STORE",
    actorUser: { id: "worker" }
  });
  if (payload.importJobId) {
    db.prepare(`
      UPDATE business_import_jobs
      SET status = 'REVIEW_REQUIRED', progress_current = 100, completed_at = UTC_TIMESTAMP(),
          stage_label = 'Validation complete',
          result_summary_json = ?
      WHERE id = ? AND tenant_id = ?
    `).run(JSON.stringify({ blockingErrorsCount: valRes.blockingErrorsCount, warningsCount: valRes.warningsCount }), payload.importJobId, tid);
  }
  return { validated: true, tenantId: tid, blockingErrorsCount: valRes.blockingErrorsCount, proposalId: preview.proposal.id };
}

export async function handleApplyJob(payload, queueJob) {
  const tid = assertLockedTenantScope(payload, queueJob);
  const sid = Number(payload.setupSessionId);
  if (isJobCancellationRequested(tid, payload.importJobId)) {
    return { cancelled: true, tenantId: tid, reason: "PRE_COMMIT_CANCELLED" };
  }
  const res = await applySetupDraft({
    customerId: tid,
    setupId: sid,
    idempotencyKey: payload.idempotencyKey || `worker_apply_${payload.importJobId || queueJob.id}`,
    expectedProposalVersion: payload.expectedProposalVersion ?? null,
    importMode: payload.importMode || "ATOMIC",
    adminUser: payload.actorUser || { id: "worker" },
    ipAddress: payload.ipAddress || null
  });
  if (payload.importJobId) {
    db.prepare(`
      UPDATE business_import_jobs
      SET status = 'APPLIED_AS_DRAFT', progress_current = 100, committed_at = UTC_TIMESTAMP(),
          completed_at = UTC_TIMESTAMP(), stage_label = 'Background apply completed',
          result_summary_json = ?
      WHERE id = ? AND tenant_id = ?
    `).run(JSON.stringify({ innerJobId: res.jobId, status: res.status }), payload.importJobId, tid);
  }
  return res;
}

export async function handleDiscoverJob(payload, queueJob) {
  const tid = assertLockedTenantScope(payload, queueJob);
  return discoverGoogleBusiness({
    customerId: tid,
    setupId: Number(payload.setupSessionId),
    googleMapsUrl: payload.googleMapsUrl || "",
    query: payload.query || "",
    city: payload.city || "",
    websiteUrl: payload.websiteUrl || "",
    adminUser: payload.actorUser || { id: "worker" }
  });
}

export async function handleExtractJob(payload, queueJob) {
  const tid = assertLockedTenantScope(payload, queueJob);
  return extractMerchantWebsite({
    customerId: tid,
    setupId: Number(payload.setupSessionId),
    websiteUrl: payload.websiteUrl,
    maxPages: payload.maxPages || null,
    adminUser: payload.actorUser || { id: "worker" }
  });
}

export async function handleRollbackJob(payload, queueJob) {
  const tid = assertLockedTenantScope(payload, queueJob);
  return executeControlledRollback({
    customerId: tid,
    setupId: Number(payload.setupSessionId),
    importJobId: payload.targetImportJobId || null,
    forceUnsafeRollback: Boolean(payload.forceUnsafeRollback),
    adminUser: payload.actorUser || { id: "worker" }
  });
}

/**
 * Cancels an in-flight / queued onboarding job safely OR warns if already committed.
 */
export function cancelOnboardingJob({ customerId, setupId, jobId, adminUser = null, ipAddress = null } = {}) {
  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;

  const jobRow = db.prepare(`
    SELECT * FROM business_import_jobs WHERE id = ? AND tenant_id = ? AND setup_session_id = ?
  `).get(Number(jobId), tid, sid);
  if (!jobRow) {
    const err = new Error(`Onboarding job #${jobId} not found in customer setup #${sid}.`);
    err.statusCode = 404;
    throw err;
  }

  if (jobRow.committed_at || ["APPLIED_AS_DRAFT", "PARTIALLY_COMPLETED", "PUBLISHED"].includes(String(jobRow.status))) {
    return {
      jobId: jobRow.id,
      cancelled: false,
      alreadyCommitted: true,
      rollbackRecommended: true,
      message: "Changes from this job were already committed. Use Controlled Rollback to reverse safely."
    };
  }

  db.prepare(`
    UPDATE business_import_jobs
    SET cancellation_requested = 1,
        status = 'CANCELLED',
        stage_label = 'Cancelled by administrator prior to commit',
        completed_at = UTC_TIMESTAMP()
    WHERE id = ? AND tenant_id = ?
  `).run(jobRow.id, tid);

  if (jobRow.queue_job_id) {
    db.prepare(`
      UPDATE system_job_queue
      SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND tenant_id = ? AND status IN ('PENDING', 'FAILED')
    `).run(jobRow.queue_job_id, tid);
  }

  if ([SETUP_STATES.CREATED, SETUP_STATES.DISCOVERING, SETUP_STATES.EXTRACTING, SETUP_STATES.VALIDATING, SETUP_STATES.REVIEW_REQUIRED].includes(session.status)) {
    transitionSetupState(tid, sid, SETUP_STATES.CANCELLED, {
      actorUserId: adminUser?.id || "admin",
      ipAddress,
      auditAction: "ONBOARDING_JOB_CANCELLED",
      auditMeta: { jobId: jobRow.id, queueJobId: jobRow.queue_job_id }
    });
  }

  writeAuditLog(db, {
    tenantId: tid,
    actorUserId: adminUser?.id || null,
    action: "ONBOARDING_JOB_CANCELLED",
    entityType: "IMPORT_JOB",
    entityId: jobRow.id,
    metadata: { setupSessionId: sid, priorStatus: jobRow.status },
    ipAddress
  });

  return {
    jobId: jobRow.id,
    cancelled: true,
    alreadyCommitted: false,
    status: "CANCELLED"
  };
}

export function listJobsForSession(customerId, setupId) {
  const session = assertSessionOwnership(customerId, setupId);
  return db.prepare(`
    SELECT * FROM business_import_jobs
    WHERE tenant_id = ? AND setup_session_id = ?
    ORDER BY id DESC LIMIT 50
  `).all(session.tenantId, session.id);
}

/**
 * Cleans up stale abandoned in-flight jobs on business_import_jobs when underlying queue lock expired.
 */
export function recoverStaleOnboardingJobs({ staleMinutes = 10 } = {}) {
  const res = db.prepare(`
    UPDATE business_import_jobs
    SET status = 'FAILED',
        error_code = 'STALE_WORKER_LOCK',
        error_message = 'Background onboarding job exceeded lock timeout and was safely marked failed for retry.',
        completed_at = UTC_TIMESTAMP()
    WHERE status IN ('DISCOVERING', 'EXTRACTING', 'VALIDATING', 'APPLYING')
      AND started_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? MINUTE)
      AND committed_at IS NULL
  `).run(Number(staleMinutes || 10));
  return { recoveredCount: Number(res?.changes || 0) };
}

export default {
  enqueueOnboardingJob,
  handleValidateJob,
  handleApplyJob,
  handleDiscoverJob,
  handleExtractJob,
  handleRollbackJob,
  cancelOnboardingJob,
  listJobsForSession,
  recoverStaleOnboardingJobs
};
