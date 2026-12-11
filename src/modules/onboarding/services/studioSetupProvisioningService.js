/**
 * Studio, Conversational Workflow & AI Knowledge Draft Provisioner
 * Safely creates DRAFT workflows and ensures DRAFT /x/:slug screens exist without
 * modifying already published flows/experiences or activating live WhatsApp lines.
 */
import { db } from "../../../shared/index.js";
import { inappExperienceService } from "../../studio/index.js";
import { conversationFlowService } from "../../workflows/index.js";

function recordChange(changesList, entry) {
  changesList.push({
    targetTable: entry.targetTable,
    targetRecordId: String(entry.targetRecordId),
    changeType: entry.changeType,
    beforeSnapshot: entry.beforeSnapshot || null,
    afterSnapshot: entry.afterSnapshot || null,
    isReversible: entry.isReversible !== false
  });
}

function buildDomainGreeting(businessName, domain) {
  const cleanName = businessName || "our business";
  if (domain === "HOSPITALITY") {
    return `Welcome to ${cleanName}! Browse rooms, check live date availability, or request rates.`;
  }
  if (domain === "RESTAURANT_FOOD") {
    return `Welcome to ${cleanName}! Explore our fresh menu and place your order.`;
  }
  if (domain === "SALON_WELLNESS" || domain === "CLINIC_HEALTH") {
    return `Welcome to ${cleanName}! Explore services and book an appointment request.`;
  }
  return `Welcome to ${cleanName}! Browse products, add items to your cart, and place an order.`;
}

/**
 * Ensures customer tenant receives a DRAFT starter workflow + valid DRAFT Studio screens
 * inside their isolated tenant context without touching existing PUBLISHED flows or sender lines.
 */
export function provisionDraftStudioArtifacts({
  tenantId,
  setupSessionId,
  domain = "RETAIL_ECOM",
  proposalData = {},
  adapterResult = {},
  actorUserId = "admin"
} = {}) {
  const tid = Number(tenantId);
  const resolvedDomain = String(domain || "RETAIL_ECOM").toUpperCase();
  const bizName =
    proposalData.store?.store_name ||
    proposalData.property?.property_name ||
    proposalData.property?.restaurant_name ||
    proposalData.property?.business_name ||
    proposalData.identity?.name ||
    `Business ${tid}`;

  const changes = [];

  // 1. Ensure DRAFT inapp_experiences has at least 1 valid 'explore' screen
  let experienceId = adapterResult.experienceId || null;
  if (!experienceId && adapterResult.entityId) {
    const exp = db.prepare(`
      SELECT id FROM inapp_experiences
      WHERE tenant_id = ? AND business_entity_id = ? AND delete_status = 0
      ORDER BY id DESC LIMIT 1
    `).get(tid, adapterResult.entityId);
    experienceId = exp?.id || null;
  }

  if (experienceId) {
    const scrCount = Number(
      db.prepare("SELECT COUNT(*) as c FROM inapp_screens WHERE tenant_id = ? AND experience_id = ? AND delete_status = 0")
        .get(tid, experienceId)?.c || 0
    );
    if (scrCount === 0) {
      const scrIns = db.prepare(`
        INSERT INTO inapp_screens (
          tenant_id, experience_id, screen_key, title, subtitle, screen_type,
          display_order, config_json, navigation_rules_json, active_status, delete_status, created_by, updated_by
        ) VALUES (?, ?, 'explore', ?, ?, 'CATALOG_EXPLORER', 1, '{}', '{}', 1, 0, ?, ?)
      `).run(
        tid,
        experienceId,
        bizName,
        buildDomainGreeting(bizName, resolvedDomain),
        String(actorUserId),
        String(actorUserId)
      );
      recordChange(changes, {
        targetTable: "inapp_screens",
        targetRecordId: scrIns.lastInsertRowid,
        changeType: "CREATED",
        afterSnapshot: { experienceId, screenKey: "explore" }
      });
    }
  }

  // 2. Create onboarding DRAFT conversation flow (never replaces existing PUBLISHED flows!)
  const existingDraftFlow = db.prepare(`
    SELECT id, status FROM conversation_flows
    WHERE tenant_id = ? AND category = 'ONBOARDING_DRAFT' AND status = 'DRAFT'
    ORDER BY id DESC LIMIT 1
  `).get(tid);

  let draftFlowId = existingDraftFlow?.id || null;
  if (!draftFlowId) {
    const greeting = buildDomainGreeting(bizName, resolvedDomain);
    const createdFlow = conversationFlowService.createFlow(
      {
        tenant_id: tid,
        name: `${bizName} — Onboarding Concierge (Draft)`,
        description: `Auto-generated onboarding draft flow for Setup #${setupSessionId}.`,
        category: "ONBOARDING_DRAFT",
        trigger_type: "KEYWORD",
        trigger_keywords: ["hi", "hello", "menu", "shop", "book"],
        nodes: [
          {
            id: "node_trigger",
            type: "TRIGGER_WHATSAPP",
            title: "Customer Greeting",
            config: { triggerType: "KEYWORD", keywords: ["hi", "hello"], matchType: "CONTAINS" },
            position: { x: 250, y: 60 }
          },
          {
            id: "node_welcome",
            type: "SEND_MESSAGE",
            title: "Send Concierge Greeting",
            config: { text: greeting },
            position: { x: 250, y: 200 }
          },
          {
            id: "node_end",
            type: "END",
            title: "Complete",
            config: { farewellMessage: "Reply anytime to continue!" },
            position: { x: 250, y: 340 }
          }
        ],
        transitions: [
          { id: "tr_1", source: "node_trigger", target: "node_welcome", sourceHandle: "default" },
          { id: "tr_2", source: "node_welcome", target: "node_end", sourceHandle: "default" }
        ]
      },
      { id: actorUserId, name: actorUserId }
    );
    const flowEntity = createdFlow?.flow || createdFlow || {};
    draftFlowId = flowEntity.id || null;
    if (draftFlowId) {
      recordChange(changes, {
        targetTable: "conversation_flows",
        targetRecordId: draftFlowId,
        changeType: "CREATED",
        afterSnapshot: { id: draftFlowId, name: flowEntity.name, status: flowEntity.status || "DRAFT" }
      });
    }
  }

  return {
    experienceId,
    draftFlowId,
    greetingPreview: buildDomainGreeting(bizName, resolvedDomain),
    changes
  };
}

/**
 * Returns full authenticated admin preview of customer's DRAFT Studio experience & catalog
 * even while public `/x/:slug` stays locked (HTTP 410).
 */
export function getAuthenticatedAdminPreview(tenantId, setupSessionId) {
  const tid = Number(tenantId);
  const exps = inappExperienceService.listExperiences(tid, {});
  const primaryExp = exps[0] ? inappExperienceService.getExperienceById(exps[0].id, tid) : null;
  const flows = conversationFlowService.listFlows(tid, { limit: 10 });
  const faqs = db.prepare(`
    SELECT id, title, source_type, active_status FROM ai_knowledge_sources
    WHERE tenant_id = ? AND delete_status = 0 ORDER BY id DESC LIMIT 20
  `).all(tid);

  return {
    setupSessionId,
    tenantId: tid,
    isAdminAuthenticatedPreview: true,
    publicAccessBlockedWhileDraft: primaryExp?.status !== "PUBLISHED",
    experience: primaryExp,
    draftFlows: flows?.flows || flows?.data || [],
    draftFaqs: faqs
  };
}

export default {
  provisionDraftStudioArtifacts,
  getAuthenticatedAdminPreview
};
