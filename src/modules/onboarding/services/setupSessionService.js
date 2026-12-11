/**
 * Customer Setup Session State Machine & Context Lock Service
 * Enforces explicit tenant context binding, optimistic concurrency, stale-preview hash detection,
 * and immutable onboarding audit history.
 */
import crypto from "node:crypto";
import { db, writeAuditLog } from "../../../shared/index.js";
import { domainProfileService } from "../../auth-tenants/index.js";
import {
  registerImportSource,
  sanitizeForAuditLog,
  SOURCE_TYPES
} from "./sourcePolicyService.js";

export const SETUP_STATES = Object.freeze({
  CREATED: "CREATED",
  SOURCE_VALIDATING: "SOURCE_VALIDATING",
  DISCOVERING: "DISCOVERING",
  EXTRACTING: "EXTRACTING",
  NORMALIZING: "NORMALIZING",
  VALIDATING: "VALIDATING",
  REVIEW_REQUIRED: "REVIEW_REQUIRED",
  APPROVED: "APPROVED",
  APPLYING: "APPLYING",
  APPLIED_AS_DRAFT: "APPLIED_AS_DRAFT",
  PARTIALLY_COMPLETED: "PARTIALLY_COMPLETED",
  TEST_REQUIRED: "TEST_REQUIRED",
  READY_TO_PUBLISH: "READY_TO_PUBLISH",
  PUBLISHING: "PUBLISHING",
  PUBLISHED: "PUBLISHED",
  FAILED: "FAILED",
  CANCELLED: "CANCELLED",
  ROLLBACK_REQUIRED: "ROLLBACK_REQUIRED",
  ROLLED_BACK: "ROLLED_BACK"
});

const ALLOWED_TRANSITIONS = Object.freeze({
  CREATED: ["SOURCE_VALIDATING", "DISCOVERING", "EXTRACTING", "NORMALIZING", "VALIDATING", "REVIEW_REQUIRED", "CANCELLED", "FAILED"],
  SOURCE_VALIDATING: ["DISCOVERING", "EXTRACTING", "NORMALIZING", "VALIDATING", "REVIEW_REQUIRED", "FAILED", "CANCELLED"],
  DISCOVERING: ["EXTRACTING", "NORMALIZING", "VALIDATING", "REVIEW_REQUIRED", "FAILED", "CANCELLED"],
  EXTRACTING: ["NORMALIZING", "VALIDATING", "REVIEW_REQUIRED", "FAILED", "CANCELLED"],
  NORMALIZING: ["VALIDATING", "REVIEW_REQUIRED", "FAILED", "CANCELLED"],
  VALIDATING: ["REVIEW_REQUIRED", "FAILED", "CANCELLED"],
  REVIEW_REQUIRED: ["DISCOVERING", "EXTRACTING", "NORMALIZING", "VALIDATING", "APPROVED", "REVIEW_REQUIRED", "FAILED", "CANCELLED"],
  APPROVED: ["APPLYING", "REVIEW_REQUIRED", "VALIDATING", "CANCELLED"],
  APPLYING: ["APPLIED_AS_DRAFT", "PARTIALLY_COMPLETED", "TEST_REQUIRED", "FAILED"],
  APPLIED_AS_DRAFT: ["TEST_REQUIRED", "READY_TO_PUBLISH", "VALIDATING", "REVIEW_REQUIRED", "APPROVED", "ROLLBACK_REQUIRED"],
  PARTIALLY_COMPLETED: ["TEST_REQUIRED", "REVIEW_REQUIRED", "VALIDATING", "APPROVED", "ROLLBACK_REQUIRED"],
  TEST_REQUIRED: ["READY_TO_PUBLISH", "REVIEW_REQUIRED", "APPROVED", "VALIDATING", "ROLLBACK_REQUIRED", "FAILED"],
  READY_TO_PUBLISH: ["PUBLISHING", "REVIEW_REQUIRED", "APPROVED", "VALIDATING", "ROLLBACK_REQUIRED"],
  PUBLISHING: ["PUBLISHED", "FAILED"],
  PUBLISHED: ["ROLLBACK_REQUIRED", "REVIEW_REQUIRED", "VALIDATING", "DISCOVERING", "EXTRACTING"],
  FAILED: ["CREATED", "SOURCE_VALIDATING", "DISCOVERING", "EXTRACTING", "NORMALIZING", "VALIDATING", "REVIEW_REQUIRED", "APPLYING", "CANCELLED"],
  CANCELLED: ["CREATED", "REVIEW_REQUIRED", "VALIDATING"],
  ROLLBACK_REQUIRED: ["ROLLED_BACK", "FAILED"],
  ROLLED_BACK: ["CREATED", "REVIEW_REQUIRED", "VALIDATING"]
});

export function assertValidStateTransition(currentState, targetState) {
  const cur = String(currentState || "CREATED").toUpperCase();
  const next = String(targetState || "").toUpperCase();
  if (cur === next) return next;
  const allowed = ALLOWED_TRANSITIONS[cur] || [];
  if (!allowed.includes(next)) {
    const err = new Error(`Invalid setup state transition from '${cur}' to '${next}'.`);
    err.statusCode = 409;
    err.code = "INVALID_SETUP_STATE_TRANSITION";
    throw err;
  }
  return next;
}

/**
 * Computes deterministic fingerprint of customer's current live operational state
 * so stale previews created before external mutations cannot be blindly applied.
 */
export function computeLiveConfigHash(tenantId) {
  const tid = Number(tenantId);
  const tenant = db.prepare("SELECT name, primary_domain, allowed_domains_json FROM tenants WHERE id = ?").get(tid);
  const store = db.prepare("SELECT id, store_slug, store_name, updated_at FROM ecom_stores WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id ASC LIMIT 1").get(tid);
  const prop = db.prepare("SELECT id, name, publication_status, updated_at FROM properties WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id ASC LIMIT 1").get(tid);
  const prodStats = db.prepare("SELECT COUNT(*) as c, COALESCE(MAX(updated_at), '') as m FROM catalog_items WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(tid);
  const varStats = db.prepare("SELECT COUNT(*) as c, COALESCE(MAX(updated_at), '') as m FROM ecom_product_variants WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(tid);
  const roomStats = db.prepare("SELECT COUNT(*) as c, COALESCE(MAX(updated_at), '') as m FROM room_types WHERE tenant_id = ? AND COALESCE(active, 1) = 1").get(tid);
  const flowStats = db.prepare("SELECT COUNT(*) as c, COALESCE(MAX(updated_at), '') as m FROM conversation_flows WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(tid);
  const expStats = db.prepare("SELECT COUNT(*) as c, COALESCE(MAX(updated_at), '') as m FROM inapp_experiences WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(tid);

  const fingerprint = JSON.stringify({
    tenant,
    store,
    prop,
    prodStats,
    varStats,
    roomStats,
    flowStats,
    expStats
  });
  return crypto.createHash("sha256").update(fingerprint).digest("hex");
}

function hydrateSession(row) {
  if (!row) return null;
  let secondaryDomains = [];
  try {
    secondaryDomains = typeof row.secondary_domains_json === "string"
      ? JSON.parse(row.secondary_domains_json || "[]")
      : (row.secondary_domains_json || []);
  } catch (_) {}
  return {
    ...row,
    id: Number(row.id),
    tenantId: Number(row.tenant_id),
    version: Number(row.version || 1),
    readinessScore: Number(row.readiness_score || 0),
    secondaryDomains: Array.isArray(secondaryDomains) ? secondaryDomains : []
  };
}

export function assertCustomerExists(customerId) {
  const tid = Number(customerId);
  if (!Number.isInteger(tid) || tid <= 0) {
    const err = new Error("Valid customerId is required.");
    err.statusCode = 400;
    throw err;
  }
  const tenant = db.prepare("SELECT * FROM tenants WHERE id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1").get(tid);
  if (!tenant) {
    const err = new Error(`Customer #${tid} not found.`);
    err.statusCode = 404;
    throw err;
  }
  return tenant;
}

export function assertSessionOwnership(customerId, setupId) {
  const tid = Number(customerId);
  const sid = Number(setupId);
  if (!Number.isInteger(tid) || tid <= 0 || !Number.isInteger(sid) || sid <= 0) {
    const err = new Error("Invalid customerId or setupId.");
    err.statusCode = 400;
    throw err;
  }
  assertCustomerExists(tid);
  const row = db.prepare("SELECT * FROM customer_setup_sessions WHERE id = ? LIMIT 1").get(sid);
  if (!row || Number(row.tenant_id) !== tid) {
    const err = new Error(row ? "Cross-tenant setup session access denied." : `Setup session #${sid} not found.`);
    err.statusCode = row ? 403 : 404;
    err.code = row ? "CROSS_TENANT_SETUP_DENIED" : "SETUP_SESSION_NOT_FOUND";
    throw err;
  }
  return hydrateSession(row);
}

export function transitionSetupState(customerId, setupId, nextState, {
  expectedVersion = null,
  readinessScore = null,
  readinessState = null,
  activeProposalId = undefined,
  lastAppliedJobId = undefined,
  selectedPlaceId = undefined,
  websiteUrl = undefined,
  actorUserId = "admin",
  ipAddress = null,
  auditAction = null,
  auditMeta = null
} = {}) {
  const session = assertSessionOwnership(customerId, setupId);
  if (expectedVersion !== null && expectedVersion !== undefined && Number(expectedVersion) !== Number(session.version)) {
    const err = new Error(`Setup session version mismatch (expected v${expectedVersion}, current v${session.version}). Refresh and review latest state.`);
    err.statusCode = 409;
    err.code = "CONCURRENT_MODIFICATION";
    throw err;
  }

  const targetState = assertValidStateTransition(session.status, nextState);
  const liveHash = computeLiveConfigHash(customerId);

  db.prepare(`
    UPDATE customer_setup_sessions
    SET status = ?,
        version = version + 1,
        config_hash = ?,
        readiness_score = COALESCE(?, readiness_score),
        readiness_state = COALESCE(?, readiness_state),
        active_proposal_id = COALESCE(?, active_proposal_id),
        last_applied_job_id = COALESCE(?, last_applied_job_id),
        selected_place_id = COALESCE(?, selected_place_id),
        website_url = COALESCE(?, website_url),
        published_at = CASE WHEN ? = 'PUBLISHED' THEN UTC_TIMESTAMP() ELSE published_at END,
        published_by = CASE WHEN ? = 'PUBLISHED' THEN ? ELSE published_by END,
        updated_at = UTC_TIMESTAMP()
    WHERE id = ? AND tenant_id = ?
  `).run(
    targetState,
    liveHash,
    readinessScore !== null && readinessScore !== undefined ? Number(readinessScore) : null,
    readinessState || null,
    activeProposalId !== undefined ? activeProposalId : null,
    lastAppliedJobId !== undefined ? lastAppliedJobId : null,
    selectedPlaceId !== undefined ? selectedPlaceId : null,
    websiteUrl !== undefined ? websiteUrl : null,
    targetState,
    targetState,
    String(actorUserId || "admin"),
    session.id,
    session.tenantId
  );

  // Reflect summarized onboarding status onto tenants row cleanly
  let tenantOnbStatus = "IN_PROGRESS";
  if (targetState === SETUP_STATES.APPLIED_AS_DRAFT || targetState === SETUP_STATES.TEST_REQUIRED) {
    tenantOnbStatus = "APPLIED_AS_DRAFT";
  } else if (targetState === SETUP_STATES.READY_TO_PUBLISH) {
    tenantOnbStatus = "TESTED";
  } else if (targetState === SETUP_STATES.PUBLISHED) {
    tenantOnbStatus = "PUBLISHED";
  } else if (targetState === SETUP_STATES.ROLLED_BACK) {
    tenantOnbStatus = "ROLLED_BACK";
  }

  db.prepare(`
    UPDATE tenants SET onboarding_status = ?, onboarding_updated_at = UTC_TIMESTAMP() WHERE id = ?
  `).run(tenantOnbStatus, session.tenantId);

  if (auditAction) {
    writeAuditLog(db, {
      tenantId: session.tenantId,
      actorUserId,
      action: auditAction,
      entityType: "SETUP_SESSION",
      entityId: session.id,
      metadata: sanitizeForAuditLog({
        fromState: session.status,
        toState: targetState,
        ...(auditMeta || {})
      }),
      ipAddress
    });
  }

  return assertSessionOwnership(customerId, setupId);
}

/**
 * Starts a new setup session or returns active resumable session unless forceNew is set.
 */
export function createOrGetSetupSession(customerId, {
  domain = null,
  secondaryDomains = [],
  forceNew = false
} = {}, adminUser = null, ipAddress = null) {
  const tenant = assertCustomerExists(customerId);
  const tid = Number(tenant.id);
  const targetDomain = domain
    ? domainProfileService.normalizeDomainCode(domain, null)
    : (domainProfileService.normalizeDomainCode(tenant.primary_domain, "RETAIL_ECOM") || "RETAIL_ECOM");

  if (!targetDomain) {
    const err = new Error(`Unsupported business domain '${domain}'.`);
    err.statusCode = 400;
    throw err;
  }

  if (!forceNew) {
    const existingActive = db.prepare(`
      SELECT * FROM customer_setup_sessions
      WHERE tenant_id = ? AND status NOT IN ('PUBLISHED', 'ROLLED_BACK', 'CANCELLED')
      ORDER BY id DESC LIMIT 1
    `).get(tid);
    if (existingActive) {
      return getSetupSessionDetails(tid, existingActive.id);
    }
  }

  const normalizedSecondary = Array.isArray(secondaryDomains)
    ? [...new Set(secondaryDomains.map((d) => domainProfileService.normalizeDomainCode(d, null)).filter((d) => d && d !== targetDomain))]
    : [];

  const liveHash = computeLiveConfigHash(tid);
  const ins = db.prepare(`
    INSERT INTO customer_setup_sessions (
      tenant_id, created_by_admin_id, business_domain, secondary_domains_json,
      status, version, config_hash, readiness_score, readiness_state
    ) VALUES (?, ?, ?, ?, 'CREATED', 1, ?, 0, 'DRAFT')
  `).run(
    tid,
    String(adminUser?.id || "admin"),
    targetDomain,
    JSON.stringify(normalizedSecondary),
    liveHash
  );

  const sessionId = Number(ins.lastInsertRowid);
  db.prepare(`
    UPDATE tenants SET onboarding_status = 'IN_PROGRESS', onboarding_updated_at = UTC_TIMESTAMP() WHERE id = ?
  `).run(tid);

  writeAuditLog(db, {
    tenantId: tid,
    actorUserId: adminUser?.id || null,
    action: "ONBOARDING_SETUP_CREATED",
    entityType: "SETUP_SESSION",
    entityId: sessionId,
    metadata: { businessDomain: targetDomain, secondaryDomains: normalizedSecondary },
    ipAddress
  });

  return getSetupSessionDetails(tid, sessionId);
}

/**
 * Updates business domain / secondary capabilities on an active session cleanly without overwriting operational tables.
 */
export function updateSessionDomain(customerId, setupId, { domain, secondaryDomains = [] } = {}, adminUser = null, ipAddress = null) {
  const session = assertSessionOwnership(customerId, setupId);
  const resolvedDomain = domainProfileService.normalizeDomainCode(domain, null);
  if (!resolvedDomain) {
    const err = new Error(`Unsupported business domain '${domain}'.`);
    err.statusCode = 400;
    throw err;
  }
  const normalizedSecondary = Array.isArray(secondaryDomains)
    ? [...new Set(secondaryDomains.map((d) => domainProfileService.normalizeDomainCode(d, null)).filter((d) => d && d !== resolvedDomain))]
    : [];

  db.prepare(`
    UPDATE customer_setup_sessions
    SET business_domain = ?, secondary_domains_json = ?, version = version + 1, updated_at = UTC_TIMESTAMP()
    WHERE id = ? AND tenant_id = ?
  `).run(resolvedDomain, JSON.stringify(normalizedSecondary), session.id, session.tenantId);

  writeAuditLog(db, {
    tenantId: session.tenantId,
    actorUserId: adminUser?.id || null,
    action: "ONBOARDING_DOMAIN_UPDATED",
    entityType: "SETUP_SESSION",
    entityId: session.id,
    metadata: { businessDomain: resolvedDomain, secondaryDomains: normalizedSecondary },
    ipAddress
  });

  return getSetupSessionDetails(session.tenantId, session.id);
}

/**
 * Persists a versioned proposal snapshot for a setup session.
 */
export function saveSessionProposal({
  tenantId,
  setupSessionId,
  proposal,
  summary = {},
  status = "REVIEW_REQUIRED",
  actorUserId = "admin"
}) {
  const tid = Number(tenantId);
  const sid = Number(setupSessionId);
  const latest = db.prepare(`
    SELECT COALESCE(MAX(proposal_version), 0) as max_ver FROM business_import_proposals WHERE setup_session_id = ?
  `).get(sid);
  const nextVer = Number(latest?.max_ver || 0) + 1;
  const baseHash = computeLiveConfigHash(tid);

  const ins = db.prepare(`
    INSERT INTO business_import_proposals (
      tenant_id, setup_session_id, proposal_version, base_state_hash, summary_json, proposal_json, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    tid,
    sid,
    nextVer,
    baseHash,
    JSON.stringify(summary),
    JSON.stringify(proposal),
    status === "APPROVED" ? "APPROVED" : "REVIEWED"
  );

  const proposalId = Number(ins.lastInsertRowid);
  db.prepare(`
    UPDATE customer_setup_sessions
    SET active_proposal_id = ?, config_hash = ?, version = version + 1, updated_at = UTC_TIMESTAMP()
    WHERE id = ? AND tenant_id = ?
  `).run(proposalId, baseHash, sid, tid);

  return db.prepare("SELECT * FROM business_import_proposals WHERE id = ?").get(proposalId);
}

/**
 * Records manual administrator configuration directly as a permitted MANUAL source proposal.
 */
export function saveManualSetupConfiguration(customerId, setupId, payload = {}, adminUser = null, ipAddress = null) {
  const session = assertSessionOwnership(customerId, setupId);
  registerImportSource({
    tenantId: session.tenantId,
    setupSessionId: session.id,
    sourceType: SOURCE_TYPES.MANUAL,
    sourceRef: "admin-manual-entry",
    actorUserId: adminUser?.id || "admin"
  });

  const existingPropRow = session.active_proposal_id
    ? db.prepare("SELECT * FROM business_import_proposals WHERE id = ? AND tenant_id = ?").get(session.active_proposal_id, session.tenantId)
    : null;
  let existingProposal = {};
  try {
    existingProposal = existingPropRow?.proposal_json ? JSON.parse(existingPropRow.proposal_json) : {};
  } catch (_) {}

  const merged = {
    ...existingProposal,
    identity: {
      ...(existingProposal.identity || {}),
      ...(payload.identity || {}),
      sourceType: SOURCE_TYPES.MANUAL
    },
    contacts: {
      ...(existingProposal.contacts || {}),
      ...(payload.contacts || {}),
      sourceType: SOURCE_TYPES.MANUAL
    },
    locations: Array.isArray(payload.locations) ? payload.locations : (existingProposal.locations || []),
    policies: Array.isArray(payload.policies) ? payload.policies : (existingProposal.policies || []),
    faqs: Array.isArray(payload.faqs) ? payload.faqs : (existingProposal.faqs || []),
    products: Array.isArray(payload.products) ? payload.products : (existingProposal.products || []),
    variants: Array.isArray(payload.variants) ? payload.variants : (existingProposal.variants || []),
    categories: Array.isArray(payload.categories) ? payload.categories : (existingProposal.categories || []),
    rooms: Array.isArray(payload.rooms) ? payload.rooms : (existingProposal.rooms || []),
    facilities: Array.isArray(payload.facilities) ? payload.facilities : (existingProposal.facilities || [])
  };

  const saved = saveSessionProposal({
    tenantId: session.tenantId,
    setupSessionId: session.id,
    proposal: merged,
    summary: { newCount: 1, updateCount: 0, unchangedCount: 0, duplicateCount: 0, conflictCount: 0, invalidCount: 0, missingRequiredCount: 0 },
    actorUserId: adminUser?.id || "admin"
  });

  transitionSetupState(session.tenantId, session.id, SETUP_STATES.REVIEW_REQUIRED, {
    activeProposalId: saved.id,
    actorUserId: adminUser?.id || "admin",
    ipAddress,
    auditAction: "ONBOARDING_MANUAL_CONFIG_SAVED",
    auditMeta: { proposalVersion: saved.proposal_version }
  });

  return getSetupSessionDetails(session.tenantId, session.id);
}

/**
 * Full setup session payload with sources (excluding expired raw cache), jobs, proposal summary, errors, conflicts, and verifications.
 */
export function getSetupSessionDetails(customerId, setupId = null) {
  const tid = Number(customerId);
  assertCustomerExists(tid);

  let session;
  if (setupId) {
    session = assertSessionOwnership(tid, setupId);
  } else {
    const latest = db.prepare(`
      SELECT * FROM customer_setup_sessions WHERE tenant_id = ? ORDER BY id DESC LIMIT 1
    `).get(tid);
    if (!latest) return { customerId: tid, session: null, sources: [], jobs: [], proposal: null, errors: [], conflicts: [], verifications: [] };
    session = hydrateSession(latest);
  }

  const sources = db.prepare(`
    SELECT id, tenant_id, setup_session_id, source_type, source_ref, file_sha256, file_size_bytes,
           mime_type, policy_classification, eligible_for_permanent_save, eligible_for_ai,
           eligible_for_publish, retention_expires_at, status, created_by, created_at
    FROM business_import_sources
    WHERE tenant_id = ? AND setup_session_id = ?
    ORDER BY id DESC
  `).all(tid, session.id);

  const jobs = db.prepare(`
    SELECT id, job_kind, operation_mode, import_mode, status, progress_current, progress_total,
           stage_label, cancellation_requested, committed_at, provider_requests_count,
           ai_prompt_tokens, ai_completion_tokens, estimated_cost_usd, duration_ms,
           error_code, error_message, result_summary_json, started_at, completed_at, created_at
    FROM business_import_jobs
    WHERE tenant_id = ? AND setup_session_id = ?
    ORDER BY id DESC LIMIT 25
  `).all(tid, session.id);

  let activeProposal = null;
  if (session.active_proposal_id) {
    const pRow = db.prepare("SELECT * FROM business_import_proposals WHERE id = ? AND tenant_id = ?").get(session.active_proposal_id, tid);
    if (pRow) {
      let parsedProposal = {};
      let parsedSummary = {};
      try {
        parsedProposal = typeof pRow.proposal_json === "string"
          ? JSON.parse(pRow.proposal_json || "{}")
          : (pRow.proposal_json || {});
      } catch (_) {}
      try {
        parsedSummary = typeof pRow.summary_json === "string"
          ? JSON.parse(pRow.summary_json || "{}")
          : (pRow.summary_json || {});
      } catch (_) {}
      activeProposal = {
        ...pRow,
        summary: parsedSummary,
        proposal: parsedProposal,
        proposal_json: undefined,
        summary_json: undefined
      };
    }
  }

  const errors = db.prepare(`
    SELECT * FROM business_import_errors
    WHERE tenant_id = ? AND setup_session_id = ?
    ORDER BY id ASC LIMIT 200
  `).all(tid, session.id);

  const conflicts = activeProposal
    ? db.prepare(`
        SELECT * FROM business_import_conflicts
        WHERE tenant_id = ? AND proposal_id = ?
        ORDER BY id ASC
      `).all(tid, activeProposal.id)
    : [];

  const verifications = db.prepare(`
    SELECT * FROM business_setup_verifications
    WHERE tenant_id = ? AND setup_session_id = ?
    ORDER BY id DESC LIMIT 10
  `).all(tid, session.id);

  return {
    customerId: tid,
    session,
    sources,
    jobs,
    proposal: activeProposal,
    errors,
    conflicts,
    verifications,
    liveConfigHash: computeLiveConfigHash(tid)
  };
}

/**
 * Returns immutable customer setup & import history timeline (never containing raw restricted provider payloads or credentials).
 */
export function getSetupHistory(customerId) {
  const tid = Number(customerId);
  assertCustomerExists(tid);

  const sessions = db.prepare(`
    SELECT id, business_domain, status, readiness_state, readiness_score, selected_place_id,
           website_url, published_at, published_by, created_by_admin_id, created_at, updated_at
    FROM customer_setup_sessions
    WHERE tenant_id = ?
    ORDER BY id DESC LIMIT 30
  `).all(tid);

  const jobs = db.prepare(`
    SELECT id, setup_session_id, correlation_id, job_kind, operation_mode, import_mode, status,
           progress_current, progress_total, provider_requests_count, ai_prompt_tokens,
           ai_completion_tokens, estimated_cost_usd, duration_ms, error_code, error_message,
           committed_at, created_by, created_at, completed_at
    FROM business_import_jobs
    WHERE tenant_id = ?
    ORDER BY id DESC LIMIT 50
  `).all(tid);

  const approvals = db.prepare(`
    SELECT * FROM business_import_approvals
    WHERE tenant_id = ?
    ORDER BY id DESC LIMIT 50
  `).all(tid);

  const auditLogs = db.prepare(`
    SELECT id, user_id, action, entity_type, entity_id, details, ip_address, created_at
    FROM audit_logs
    WHERE tenant_id = ?
      AND (action LIKE 'PLATFORM_%' OR action LIKE 'ONBOARDING_%' OR entity_type = 'SETUP_SESSION')
    ORDER BY id DESC LIMIT 100
  `).all(tid);

  return {
    customerId: tid,
    sessions,
    jobs,
    approvals,
    auditLogs
  };
}

export default {
  SETUP_STATES,
  assertValidStateTransition,
  computeLiveConfigHash,
  assertCustomerExists,
  assertSessionOwnership,
  transitionSetupState,
  createOrGetSetupSession,
  updateSessionDomain,
  saveSessionProposal,
  saveManualSetupConfiguration,
  getSetupSessionDetails,
  getSetupHistory
};
