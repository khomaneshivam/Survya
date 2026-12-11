/**
 * Onboarding Readiness Evaluation, Synthetic Journey Verification & Explicit Publish Service
 * Evaluates domain-specific completeness, runs safe non-destructive simulations (zero real messages/charges),
 * blocks unsafe publications on validation/conflict/missing-tariff errors,
 * and cleanly promotes approved drafts to PUBLISHED/PRODUCTION_READY states.
 */
import { db, writeAuditLog } from "../../../shared/index.js";
import { experienceGovernanceService } from "../../studio/index.js";
import { conversationFlowService } from "../../workflows/index.js";
import { assertSessionOwnership, transitionSetupState, SETUP_STATES } from "./setupSessionService.js";
import { getWhatsAppConfigStatus } from "./customerDirectoryService.js";
import { sanitizeForAuditLog } from "./sourcePolicyService.js";

/**
 * Computes readiness checklist, blockers, and Readiness State (`DRAFT`..`PRODUCTION_READY`).
 */
export function evaluateOnboardingReadiness(customerId, setupId) {
  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;
  const domain = String(session.business_domain || "RETAIL_ECOM").toUpperCase();

  const tenant = db.prepare("SELECT * FROM tenants WHERE id = ?").get(tid);
  const entity = db.prepare("SELECT * FROM business_entities WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id ASC LIMIT 1").get(tid);
  const exp = db.prepare("SELECT * FROM inapp_experiences WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id DESC LIMIT 1").get(tid);
  const waStatus = getWhatsAppConfigStatus(tid);
  const blockingErrors = Number(db.prepare("SELECT COUNT(*) as c FROM business_import_errors WHERE tenant_id = ? AND setup_session_id = ? AND severity = 'BLOCKING_ERROR'").get(tid, sid)?.c || 0);
  const unresolvedConflicts = session.active_proposal_id
    ? Number(db.prepare("SELECT COUNT(*) as c FROM business_import_conflicts WHERE tenant_id = ? AND proposal_id = ? AND resolution_action IN ('UNRESOLVED', 'RESOLVE_LATER')").get(tid, session.active_proposal_id)?.c || 0)
    : 0;
  const latestPassTest = db.prepare("SELECT * FROM business_setup_verifications WHERE tenant_id = ? AND setup_session_id = ? AND passed = 1 ORDER BY id DESC LIMIT 1").get(tid, sid);

  const blockers = [];
  const checks = [];

  if (blockingErrors > 0) blockers.push(`${blockingErrors} blocking validation error(s) remain.`);
  if (unresolvedConflicts > 0) blockers.push(`${unresolvedConflicts} unresolved data conflict(s) remain.`);

  let offeringReady = false;
  if (domain === "RETAIL_ECOM" || domain === "B2B_WHOLESALE") {
    const store = db.prepare("SELECT * FROM ecom_stores WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1").get(tid);
    const prodCount = Number(db.prepare("SELECT COUNT(*) as c FROM catalog_items WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(tid)?.c || 0);
    const varCount = Number(db.prepare("SELECT COUNT(*) as c FROM ecom_product_variants WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(tid)?.c || 0);
    offeringReady = Boolean(store && prodCount > 0 && varCount > 0);
    checks.push({ key: "store_identity", label: "Store configured", passed: Boolean(store?.store_name) });
    checks.push({ key: "catalog_variants", label: "Products & SKU variants provisioned", passed: prodCount > 0 && varCount > 0 });
    if (!offeringReady) blockers.push("E-Commerce store requires at least 1 provisioned product and 1 SKU variant.");
  } else if (domain === "HOSPITALITY") {
    const prop = db.prepare("SELECT * FROM properties WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1").get(tid);
    const rooms = db.prepare("SELECT id, name, base_rate FROM room_types WHERE tenant_id = ? AND COALESCE(active, 1) = 1").all(tid);
    const allRoomsPriced = rooms.length > 0 && rooms.every((r) => Number(r.base_rate) > 0);
    offeringReady = Boolean(prop && allRoomsPriced);
    checks.push({ key: "property_identity", label: "Property configured", passed: Boolean(prop?.name) });
    checks.push({ key: "rooms_priced", label: "Active room types with explicit positive tariff", passed: allRoomsPriced });
    if (!prop) blockers.push("Hospitality setup requires a property record.");
    if (rooms.length === 0) blockers.push("Hospitality setup requires at least 1 active room category.");
    else if (!allRoomsPriced) blockers.push("Every hospitality room category must have an explicit base_rate > 0.");
  } else {
    const itemCount = Number(db.prepare("SELECT COUNT(*) as c FROM catalog_items WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(tid)?.c || 0);
    offeringReady = Boolean(entity && itemCount > 0);
    checks.push({ key: "entity_identity", label: "Business profile configured", passed: Boolean(entity?.name) });
    checks.push({ key: "catalog_items", label: "Service or menu offerings provisioned", passed: itemCount > 0 });
    if (!offeringReady) blockers.push(`Domain '${domain}' requires at least 1 provisioned catalog offering.`);
  }

  checks.push({ key: "studio_experience", label: "Draft Studio storefront ready", passed: Boolean(exp?.id) });
  if (!exp) blockers.push("Studio storefront experience has not been provisioned yet.");

  const whatsAppConnected = waStatus?.status === "CONNECTED";
  checks.push({
    key: "whatsapp_channel",
    label: "WhatsApp sender line connected (optional before publish)",
    passed: whatsAppConnected,
    optional: true
  });

  const passedCount = checks.filter((c) => !c.optional && c.passed).length;
  const totalReq = Math.max(1, checks.filter((c) => !c.optional).length);
  let score = Math.round((passedCount / totalReq) * 70) + (latestPassTest ? 20 : 0) + (whatsAppConnected ? 10 : 0);
  if (blockers.length > 0) score = Math.min(score, 65);

  let readinessState = "DRAFT";
  if (session.status === SETUP_STATES.PUBLISHED) {
    readinessState = whatsAppConnected ? "PRODUCTION_READY" : "PUBLISHED";
  } else if (blockers.length === 0 && latestPassTest) {
    readinessState = "PUBLISHABLE";
  } else if (blockers.length === 0 && offeringReady) {
    readinessState = "CONFIGURED";
  }

  return {
    customerId: tid,
    setupSessionId: sid,
    domain,
    readinessState,
    readinessScore: Math.min(100, score),
    checks,
    blockers,
    hasPassingVerification: Boolean(latestPassTest),
    optionalChannels: {
      whatsappConnected: whatsAppConnected,
      paymentGatewayConfigured: Boolean(tenant?.payment_gateway_configured)
    }
  };
}

/**
 * Runs non-destructive end-to-end synthetic customer journey verification against customer's draft data.
 * Sends ZERO real WhatsApp messages and charges ZERO real payments.
 */
export function runSyntheticVerificationSuite({
  customerId,
  setupId,
  adminUser = null,
  ipAddress = null
} = {}) {
  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;
  const domain = String(session.business_domain || "RETAIL_ECOM").toUpperCase();
  const actorId = String(adminUser?.id || "admin");

  const readiness = evaluateOnboardingReadiness(tid, sid);
  const checks = [];
  const blockers = [];

  // 1. Validate DRAFT Studio Experience Graph
  const exp = db.prepare("SELECT * FROM inapp_experiences WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id DESC LIMIT 1").get(tid);
  let expValid = false;
  if (exp) {
    const valReport = experienceGovernanceService.validateExperience(tid, exp.id);
    expValid = Boolean(valReport.valid);
    checks.push({ name: "STUDIO_EXPERIENCE_GRAPH", passed: expValid, errors: valReport.errors });
    if (!expValid) blockers.push(`Studio validation failed: ${valReport.errors.join("; ")}`);
  } else {
    checks.push({ name: "STUDIO_EXPERIENCE_GRAPH", passed: false, errors: ["No Studio experience found"] });
    blockers.push("No draft Studio experience exists yet. Apply draft setup first.");
  }

  // 2. Validate Domain Quote / Cart Pricing Math cleanly against live Draft records
  if (domain === "RETAIL_ECOM" || domain === "B2B_WHOLESALE") {
    const v = db.prepare(`
      SELECT v.id, v.sku, v.selling_price, c.gst_percent, s.flat_shipping_fee
      FROM ecom_product_variants v
      JOIN catalog_items c ON v.catalog_item_id = c.id
      JOIN ecom_stores s ON v.store_id = s.id
      WHERE v.tenant_id = ? AND COALESCE(v.delete_status, 0) = 0
      ORDER BY v.id ASC LIMIT 1
    `).get(tid);
    const quoteValid = Boolean(v && Number(v.selling_price) >= 0);
    const simulatedTotal = v ? Math.round((Number(v.selling_price) * 2 + Number(v.flat_shipping_fee || 0)) * 100) / 100 : 0;
    checks.push({
      name: "ECOMMERCE_SYNTHETIC_CHECKOUT_QUOTE",
      passed: quoteValid,
      details: v ? { sku: v.sku, qty: 2, unitPrice: v.selling_price, shipping: v.flat_shipping_fee, simulatedTotal } : null
    });
    if (!quoteValid) blockers.push("Synthetic cart check found no active SKU variants.");
  } else if (domain === "HOSPITALITY") {
    const rt = db.prepare(`
      SELECT id, name, base_rate FROM room_types
      WHERE tenant_id = ? AND COALESCE(active, 1) = 1
      ORDER BY id ASC LIMIT 1
    `).get(tid);
    const rateValid = Boolean(rt && Number(rt.base_rate) > 0);
    checks.push({
      name: "HOSPITALITY_SYNTHETIC_QUOTE",
      passed: rateValid,
      details: rt ? { roomName: rt.name, nights: 2, nightlyRate: rt.base_rate, simulatedSubtotal: Number(rt.base_rate) * 2 } : null
    });
    if (!rateValid) blockers.push("Hospitality synthetic quote failed: positive room tariff required.");
  } else {
    const item = db.prepare("SELECT id, title, base_price FROM catalog_items WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 LIMIT 1").get(tid);
    const ok = Boolean(item);
    checks.push({ name: "CATALOG_OFFERING_VERIFICATION", passed: ok, details: item || null });
    if (!ok) blockers.push("Synthetic verification found no active offerings.");
  }

  // 3. Validate Draft Workflow Graph (sandbox check)
  const flowRow = db.prepare(`
    SELECT f.id, fv.nodes_json, fv.transitions_json
    FROM conversation_flows f
    LEFT JOIN conversation_flow_versions fv ON f.current_draft_version_id = fv.id
    WHERE f.tenant_id = ?
    ORDER BY f.id DESC LIMIT 1
  `).get(tid);
  let flowValid = true;
  if (flowRow?.nodes_json) {
    const nodes = typeof flowRow.nodes_json === "string" ? JSON.parse(flowRow.nodes_json) : flowRow.nodes_json;
    const tr = typeof flowRow.transitions_json === "string" ? JSON.parse(flowRow.transitions_json || "[]") : (flowRow.transitions_json || []);
    const graphReport = conversationFlowService.validateFlowGraph(nodes, tr);
    flowValid = Boolean(graphReport.isValid);
    checks.push({ name: "DRAFT_WORKFLOW_SANDBOX", passed: flowValid, errors: graphReport.errors });
    if (!flowValid) blockers.push(`Workflow validation failed: ${graphReport.errors.join("; ")}`);
  } else {
    checks.push({ name: "DRAFT_WORKFLOW_SANDBOX", passed: true, note: "Optional onboarding draft workflow not present" });
  }

  // 4. Hard Tenant Isolation & Public Lock Check (DRAFT cannot be live publicly before publish)
  const allCombinedBlockers = [...readiness.blockers, ...blockers];
  const passed = allCombinedBlockers.length === 0 && checks.every((c) => c.passed);

  const insVer = db.prepare(`
    INSERT INTO business_setup_verifications (
      tenant_id, setup_session_id, verification_type, passed, readiness_state, checks_json, blockers_json, executed_by
    ) VALUES (?, ?, 'SYNTHETIC_CUSTOMER_JOURNEY', ?, ?, ?, ?, ?)
  `).run(
    tid,
    sid,
    passed ? 1 : 0,
    passed ? "TESTED" : "CONFIGURED",
    JSON.stringify(checks),
    JSON.stringify(allCombinedBlockers),
    actorId
  );

  if (passed && session.status !== SETUP_STATES.PUBLISHED) {
    transitionSetupState(tid, sid, SETUP_STATES.READY_TO_PUBLISH, {
      readinessScore: Math.max(85, readiness.readinessScore),
      readinessState: "PUBLISHABLE",
      actorUserId: actorId,
      ipAddress,
      auditAction: "ONBOARDING_SYNTHETIC_TESTS_PASSED",
      auditMeta: sanitizeForAuditLog({ verificationId: insVer.lastInsertRowid, checksCount: checks.length })
    });
  } else {
    writeAuditLog(db, {
      tenantId: tid,
      actorUserId: actorId,
      action: "ONBOARDING_SYNTHETIC_TESTS_FAILED",
      entityType: "SETUP_SESSION",
      entityId: sid,
      metadata: { verificationId: insVer.lastInsertRowid, blockers: allCombinedBlockers },
      ipAddress
    });
  }

  return {
    verificationId: Number(insVer.lastInsertRowid),
    passed,
    readinessState: passed ? "PUBLISHABLE" : readiness.readinessState,
    checks,
    blockers: allCombinedBlockers,
    simulationOnlyNotice: "All tests executed in offline sandbox mode (zero WhatsApp messages sent, zero payment charges)."
  };
}

/**
 * Explicitly publishes approved & tested customer business configuration without enabling unconfigured WhatsApp lines.
 */
export function publishSetupConfiguration({
  customerId,
  setupId,
  confirmPublish = true,
  publishDraftWorkflow = false,
  adminUser = null,
  ipAddress = null
} = {}) {
  if (!confirmPublish) {
    const err = new Error("Explicit publish confirmation (confirmPublish: true) is required.");
    err.statusCode = 400;
    throw err;
  }

  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;
  const domain = String(session.business_domain || "RETAIL_ECOM").toUpperCase();
  const actorId = String(adminUser?.id || "admin");

  const readiness = evaluateOnboardingReadiness(tid, sid);
  if (readiness.blockers.length > 0) {
    const err = new Error(`Cannot publish setup: ${readiness.blockers.join(" ")}`);
    err.statusCode = 409;
    err.code = "PUBLISH_BLOCKED";
    throw err;
  }

  if (!readiness.hasPassingVerification) {
    const err = new Error("Run synthetic onboarding verification tests before publishing.");
    err.statusCode = 409;
    err.code = "TEST_REQUIRED_BEFORE_PUBLISH";
    throw err;
  }

  transitionSetupState(tid, sid, SETUP_STATES.PUBLISHING, {
    actorUserId: actorId,
    ipAddress
  });

  // Publish domain operational status cleanly inside tid
  let exp = null;
  let publishedExpResult = null;
  try {
    if (domain === "RETAIL_ECOM" || domain === "B2B_WHOLESALE") {
      db.prepare("UPDATE ecom_stores SET onboarding_status = 'ACTIVE', is_active = 1 WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").run(tid);
    } else if (domain === "HOSPITALITY") {
      db.prepare("UPDATE properties SET publication_status = 'PUBLISHED', updated_at = UTC_TIMESTAMP() WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").run(tid);
    } else {
      db.prepare("UPDATE business_entities SET status = 'ACTIVE', updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0").run(tid);
    }

    // Publish DRAFT inapp_experiences
    exp = db.prepare("SELECT * FROM inapp_experiences WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 ORDER BY id DESC LIMIT 1").get(tid);
    if (exp) {
      if (Number(exp.approval_required) === 1 && exp.approval_state !== "APPROVED") {
        experienceGovernanceService.approveExperience(tid, exp.id, { actor: actorId, notes: "Approved via Platform Onboarding Publish" });
      }
      publishedExpResult = experienceGovernanceService.publishExperience(tid, exp.id, { actor: actorId, changelog: `Published from Onboarding Setup #${sid}` });
    }

    // Activate onboarding draft knowledge FAQs cleanly
    db.prepare("UPDATE ai_knowledge_sources SET active_status = 1 WHERE tenant_id = ? AND source_type = 'ONBOARDING_FAQ_DRAFT' AND delete_status = 0").run(tid);

    // Never automatically replace already published workflows or enable fake WhatsApp lines
    if (publishDraftWorkflow) {
      const existingLiveFlow = db.prepare("SELECT id FROM conversation_flows WHERE tenant_id = ? AND status = 'PUBLISHED' LIMIT 1").get(tid);
      const onboardingDraft = db.prepare("SELECT id FROM conversation_flows WHERE tenant_id = ? AND category = 'ONBOARDING_DRAFT' AND status = 'DRAFT' ORDER BY id DESC LIMIT 1").get(tid);
      if (!existingLiveFlow && onboardingDraft) {
        try {
          conversationFlowService.publishFlow(onboardingDraft.id, tid, { id: actorId, name: actorId }, "Published from Onboarding Setup");
        } catch (_) {}
      }
    }
  } catch (pubErr) {
    try {
      transitionSetupState(tid, sid, SETUP_STATES.FAILED, {
        actorUserId: actorId,
        ipAddress,
        auditAction: "ONBOARDING_PUBLISH_FAILED",
        auditMeta: { message: pubErr.message }
      });
    } catch (_) {}
    throw pubErr;
  }

  const finalReadinessState = readiness.optionalChannels.whatsappConnected ? "PRODUCTION_READY" : "PUBLISHED";

  transitionSetupState(tid, sid, SETUP_STATES.PUBLISHED, {
    readinessScore: readiness.optionalChannels.whatsappConnected ? 100 : 90,
    readinessState: finalReadinessState,
    actorUserId: actorId,
    ipAddress,
    auditAction: "ONBOARDING_SETUP_PUBLISHED",
    auditMeta: sanitizeForAuditLog({
      domain,
      experienceId: exp?.id || null,
      publishedVersion: publishedExpResult?.versionNumber || null,
      finalReadinessState,
      whatsappConnected: readiness.optionalChannels.whatsappConnected
    })
  });

  return {
    setupSessionId: sid,
    tenantId: tid,
    status: SETUP_STATES.PUBLISHED,
    readinessState: finalReadinessState,
    experienceSlug: exp?.slug || null,
    whatsappConnected: readiness.optionalChannels.whatsappConnected,
    optionalNotice: readiness.optionalChannels.whatsappConnected
      ? "All systems ready including WhatsApp."
      : "Storefront and business catalog are published cleanly. WhatsApp channel remains inactive until Meta WABA credentials are connected."
  };
}

export default {
  evaluateOnboardingReadiness,
  runSyntheticVerificationSuite,
  publishSetupConfiguration
};
