/**
 * Central Modular Monolith Bootstrap (`src/bootstrap.js`)
 * Registers cross-module schema seed hooks and initializes internal domain event listeners
 * without introducing direct cyclic dependencies into `src/shared/`.
 */
import crypto from "node:crypto";
import { registerSchemaSeedHook } from "./shared/index.js";
import {
  STARTER_TEMPLATES,
  conversationFlowSeeds,
  eventBus as workflowEventBus,
  registerReviewBoosterListeners
} from "./modules/workflows/index.js";
import { catalogService, unifiedCatalogService } from "./modules/studio/index.js";

let bootstrapped = false;

export function bootstrapModules() {
  if (bootstrapped) return;
  bootstrapped = true;

  // Ensure workflow event bus bridge & Google Review Booster listeners are active
  void workflowEventBus;
  registerReviewBoosterListeners();

  registerSchemaSeedHook((db) => {
    // 1. Seed default starter WhatsApp Flows if table is empty
    try {
      const flowCount = db.prepare("SELECT COUNT(*) as count FROM whatsapp_flows").get()?.count || 0;
      if (flowCount === 0 && Array.isArray(STARTER_TEMPLATES)) {
        const primaryAdmin = db.prepare("SELECT id FROM users WHERE role = 'ADMIN' ORDER BY created_at ASC LIMIT 1").get();
        const adminId = primaryAdmin?.id || "system";
        const insertFlow = db.prepare(`
          INSERT INTO whatsapp_flows (
            id, user_id, name, description, meta_flow_id, status, categories,
            flow_json, json_version, data_api_version, endpoint_uri, preview_url,
            validation_errors, sync_status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, NULL, 'DRAFT', ?, ?, ?, ?, NULL, NULL, '[]', 'LOCAL', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `);
        for (const tpl of STARTER_TEMPLATES) {
          insertFlow.run(
            crypto.randomUUID(),
            adminId,
            tpl.name,
            tpl.description,
            JSON.stringify(tpl.categories),
            JSON.stringify(tpl.flow_json),
            tpl.json_version,
            tpl.data_api_version
          );
        }
      }
    } catch (_) {}

    // 2. Seed Conversation Flows & Universal Template Catalog
    try {
      if (typeof conversationFlowSeeds?.seedFlowsAndTemplates === "function") {
        conversationFlowSeeds.seedFlowsAndTemplates(db);
      }
    } catch (flowSeedErr) {
      console.warn("[Bootstrap] Notice seeding conversation flow templates:", flowSeedErr.message);
    }

    // 3. Idempotent Hospitality Property -> Business Entity & Demo Catalog repairs
    try {
      const propTenants = db.prepare(`
        SELECT DISTINCT tenant_id FROM properties
        WHERE COALESCE(delete_status, 0) = 0 AND COALESCE(active_status, 1) = 1
      `).all();
      for (const pt of propTenants) {
        catalogService.syncPropertiesToEntities(pt.tenant_id);
      }

      const hospTenants = db.prepare(`
        SELECT DISTINCT tenant_id FROM room_types
        WHERE active = 1 AND COALESCE(status, 'ACTIVE') != 'ARCHIVED'
      `).all();
      for (const ht of hospTenants) {
        unifiedCatalogService.archiveStaleHospitalityDemoItems(ht.tenant_id);
      }
    } catch (_) {}
  });
}

export default bootstrapModules;
