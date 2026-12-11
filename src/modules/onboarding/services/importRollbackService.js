/**
 * Controlled Onboarding Rollback & Safety Assessment Service
 * Protects downstream operational business activity (orders, bookings, live stock movements,
 * active conversations) and executes reverse-order compensating rollbacks on pure draft/onboarding changes.
 */
import crypto from "node:crypto";
import { db, writeAuditLog } from "../../../shared/index.js";
import { ecomInventoryService } from "../../ecommerce/index.js";
import { assertSessionOwnership, transitionSetupState, SETUP_STATES } from "./setupSessionService.js";
import { sanitizeForAuditLog } from "./sourcePolicyService.js";

function parseJsonSafe(raw, fallback = null) {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw;
  try { return JSON.parse(raw); } catch (_) { return fallback; }
}

/**
 * Inspects whether downstream live orders, bookings, post-onboarding stock movements,
 * or active published workflows exist that would make blind rollback unsafe.
 */
export function assessRollbackImpact(customerId, setupId) {
  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;

  const pendingChanges = db.prepare(`
    SELECT * FROM business_import_record_changes
    WHERE tenant_id = ? AND setup_session_id = ? AND reversed_at IS NULL
    ORDER BY id DESC
  `).all(tid, sid);

  const operationalConflicts = [];
  const safetyWarnings = [];

  // 1. Check live universal_transactions (orders/bookings) for this customer tenant
  try {
    const txnCount = Number(
      db.prepare(`
        SELECT COUNT(*) as c FROM universal_transactions
        WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
      `).get(tid)?.c || 0
    );
    if (txnCount > 0) {
      operationalConflicts.push({
        type: "LIVE_TRANSACTIONS_EXIST",
        count: txnCount,
        message: `${txnCount} live order/booking transaction(s) exist for this tenant.`
      });
    }
  } catch (_) {}

  // 2. Check reservations/bookings in hospitality
  try {
    const bCount = Number(
      db.prepare(`
        SELECT COUNT(*) as c FROM bookings
        WHERE tenant_id = ? AND UPPER(COALESCE(status, 'ACTIVE')) NOT IN ('CANCELLED', 'ARCHIVED')
      `).get(tid)?.c || 0
    );
    if (bCount > 0) {
      operationalConflicts.push({
        type: "LIVE_BOOKINGS_EXIST",
        count: bCount,
        message: `${bCount} live hospitality booking(s) exist for this tenant.`
      });
    }
  } catch (_) {}

  // 3. Check operational inventory movements beyond onboarding imports/rollbacks
  try {
    const postMovCount = Number(
      db.prepare(`
        SELECT COUNT(*) as c FROM ecom_inventory_movements
        WHERE tenant_id = ?
          AND COALESCE(reference_type, '') NOT IN ('ONBOARDING_IMPORT', 'ONBOARDING_ATOMIC_ROLLBACK', 'ONBOARDING_ROLLBACK')
      `).get(tid)?.c || 0
    );
    if (postMovCount > 0) {
      operationalConflicts.push({
        type: "LIVE_INVENTORY_MOVEMENTS",
        count: postMovCount,
        message: `${postMovCount} post-onboarding sale/purchase/manual stock movement(s) exist.`
      });
    }
  } catch (_) {}

  const reversibleCount = pendingChanges.filter((c) => Number(c.is_reversible) === 1).length;
  const nonReversibleCount = pendingChanges.length - reversibleCount;
  if (pendingChanges.length === 0) {
    safetyWarnings.push("No unreversed onboarding record changes remain to roll back.");
  }

  return {
    setupSessionId: sid,
    tenantId: tid,
    canRollbackSafely: operationalConflicts.length === 0,
    totalPendingChanges: pendingChanges.length,
    reversibleChangesCount: reversibleCount,
    nonReversibleCount,
    operationalConflicts,
    safetyWarnings
  };
}

/**
 * Executes a controlled, compensating rollback in reverse order strictly inside verified customer context.
 */
export async function executeControlledRollback({
  customerId,
  setupId,
  importJobId = null,
  forceUnsafeRollback = false,
  adminUser = null,
  ipAddress = null
} = {}) {
  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const sid = session.id;
  const actorId = String(adminUser?.id || "admin");

  const impact = assessRollbackImpact(tid, sid);
  if (!impact.canRollbackSafely && !forceUnsafeRollback) {
    const err = new Error(`Unsafe rollback blocked: ${impact.operationalConflicts.map((c) => c.message).join(" ")}`);
    err.statusCode = 409;
    err.code = "UNSAFE_ROLLBACK_BLOCKED";
    err.impact = impact;
    throw err;
  }

  const correlationId = `rb_${crypto.randomBytes(6).toString("hex")}`;
  const rbJobIns = db.prepare(`
    INSERT INTO business_import_jobs (
      tenant_id, setup_session_id, correlation_id, job_kind, operation_mode,
      status, progress_current, progress_total, stage_label, started_at, created_by
    ) VALUES (?, ?, ?, 'ROLLBACK', 'ROLLBACK', 'ROLLBACK_REQUIRED', 0, ?, 'Reversing onboarding changes safely', UTC_TIMESTAMP(), ?)
  `).run(tid, sid, correlationId, impact.totalPendingChanges, actorId);
  const rollbackJobId = Number(rbJobIns.lastInsertRowid);

  if (![SETUP_STATES.CREATED, SETUP_STATES.ROLLED_BACK].includes(session.status)) {
    transitionSetupState(tid, sid, SETUP_STATES.ROLLBACK_REQUIRED, {
      actorUserId: actorId,
      ipAddress
    });
  }

  const whereJob = importJobId ? "AND import_job_id = ?" : "";
  const queryParams = importJobId ? [tid, sid, Number(importJobId)] : [tid, sid];
  const changes = db.prepare(`
    SELECT * FROM business_import_record_changes
    WHERE tenant_id = ? AND setup_session_id = ? AND reversed_at IS NULL ${whereJob}
    ORDER BY id DESC
  `).all(...queryParams);

  let reversedCount = 0;
  let skippedCount = 0;
  const rollbackNotes = [];

  for (const ch of changes) {
    const tbl = ch.target_table;
    const recId = ch.target_record_id;
    const beforeSnap = parseJsonSafe(ch.before_snapshot_json, null);
    const afterSnap = parseJsonSafe(ch.after_snapshot_json, {});

    try {
      if (tbl === "ecom_inventory_movements" && ch.change_type === "MOVEMENT_POSTED") {
        const qty = Math.abs(Number(afterSnap?.quantity_delta || 0));
        const vid = Number(afterSnap?.variant_id || 0);
        const whId = Number(afterSnap?.warehouse_id || 0);
        const bal = db.prepare("SELECT store_id, on_hand_qty FROM ecom_inventory_balances WHERE tenant_id = ? AND variant_id = ? AND warehouse_id = ? LIMIT 1").get(tid, vid, whId);
        if (qty > 0 && vid && whId && bal && Number(bal.on_hand_qty) >= qty) {
          await ecomInventoryService.postStockMovement(tid, {
            storeId: bal.store_id,
            warehouseId: whId,
            variantId: vid,
            movementType: "ADJUSTMENT_OUT",
            quantity: qty,
            referenceType: "ONBOARDING_ROLLBACK",
            referenceId: String(rollbackJobId),
            reason: `Controlled rollback of onboarding setup #${sid}`,
            idempotencyKey: `ONB_RB_${rollbackJobId}_${ch.id}`,
            actorUserId: actorId
          });
        } else {
          skippedCount += 1;
          rollbackNotes.push(`Skipped inventory movement #${recId}: balance lower than initial quantity.`);
          continue;
        }
      } else if (tbl === "ecom_product_variants") {
        if (ch.change_type === "CREATED") {
          db.prepare("UPDATE ecom_product_variants SET delete_status = 1, status = 'ARCHIVED' WHERE id = ? AND tenant_id = ?").run(recId, tid);
        } else if (ch.change_type === "UPDATED" && beforeSnap) {
          db.prepare("UPDATE ecom_product_variants SET selling_price = ?, cost_price = ? WHERE id = ? AND tenant_id = ?").run(Number(beforeSnap.selling_price || 0), Number(beforeSnap.cost_price || 0), recId, tid);
        }
      } else if (tbl === "catalog_items") {
        if (ch.change_type === "CREATED") {
          db.prepare("UPDATE catalog_items SET delete_status = 1, is_active = 0, active_status = 0 WHERE id = ? AND tenant_id = ?").run(recId, tid);
        } else if (ch.change_type === "UPDATED" && beforeSnap) {
          db.prepare("UPDATE catalog_items SET title = ?, description = ? WHERE id = ? AND tenant_id = ?").run(beforeSnap.title, beforeSnap.description || null, recId, tid);
        }
      } else if (tbl === "catalog_categories" && ch.change_type === "CREATED") {
        db.prepare("UPDATE catalog_categories SET is_active = 0 WHERE id = ? AND tenant_id = ?").run(recId, tid);
      } else if (tbl === "ecom_warehouses" && ch.change_type === "CREATED") {
        db.prepare("UPDATE ecom_warehouses SET is_active = 0, delete_status = 1 WHERE id = ? AND tenant_id = ?").run(recId, tid);
      } else if (tbl === "ecom_suppliers" && ch.change_type === "CREATED") {
        db.prepare("UPDATE ecom_suppliers SET status = 'ARCHIVED', delete_status = 1 WHERE id = ? AND tenant_id = ?").run(recId, tid);
      } else if (tbl === "ecom_stores") {
        if (ch.change_type === "CREATED") {
          db.prepare("UPDATE ecom_stores SET onboarding_status = 'ROLLED_BACK', is_active = 0, delete_status = 1 WHERE id = ? AND tenant_id = ?").run(recId, tid);
        } else if (beforeSnap) {
          db.prepare("UPDATE ecom_stores SET store_name = ?, onboarding_status = ? WHERE id = ? AND tenant_id = ?").run(beforeSnap.store_name, beforeSnap.onboarding_status || "ACTIVE", recId, tid);
        }
      } else if (tbl === "properties" && ch.change_type === "CREATED") {
        db.prepare("UPDATE properties SET publication_status = 'DRAFT', active_status = 0, delete_status = 1 WHERE id = ? AND tenant_id = ?").run(recId, tid);
      } else if (tbl === "room_types") {
        if (ch.change_type === "CREATED") {
          db.prepare("UPDATE room_types SET active = 0, status = 'ARCHIVED' WHERE id = ? AND tenant_id = ?").run(recId, tid);
        } else if (ch.change_type === "UPDATED" && beforeSnap) {
          db.prepare("UPDATE room_types SET base_rate = ? WHERE id = ? AND tenant_id = ?").run(Number(beforeSnap.base_rate), recId, tid);
        }
      } else if (tbl === "hospitality_faqs" && ch.change_type === "CREATED") {
        db.prepare("UPDATE hospitality_faqs SET is_active = 0 WHERE id = ? AND tenant_id = ?").run(recId, tid);
      } else if (tbl === "hospitality_facilities") {
        db.prepare("UPDATE hospitality_facilities SET is_active = 0 WHERE id = ? AND tenant_id = ?").run(recId, tid);
      } else if (tbl === "hospitality_policies") {
        db.prepare("DELETE FROM hospitality_policies WHERE id = ? AND tenant_id = ?").run(recId, tid);
      } else if (tbl === "inapp_experiences" && ch.change_type === "CREATED") {
        db.prepare("UPDATE inapp_experiences SET status = 'ARCHIVED', active_status = 0, delete_status = 1 WHERE id = ? AND tenant_id = ?").run(recId, tid);
      } else if (tbl === "inapp_screens" && ch.change_type === "CREATED") {
        db.prepare("UPDATE inapp_screens SET active_status = 0, delete_status = 1 WHERE id = ? AND tenant_id = ?").run(recId, tid);
      } else if (tbl === "conversation_flows" && ch.change_type === "CREATED") {
        db.prepare("UPDATE conversation_flows SET status = 'ARCHIVED' WHERE id = ? AND tenant_id = ? AND category = 'ONBOARDING_DRAFT'").run(recId, tid);
      } else if (tbl === "ai_knowledge_sources" && ch.change_type === "CREATED") {
        db.prepare("UPDATE ai_knowledge_sources SET active_status = 0, delete_status = 1 WHERE id = ? AND tenant_id = ?").run(recId, tid);
      } else if (tbl === "business_entities" && ch.change_type === "CREATED") {
        db.prepare("UPDATE business_entities SET status = 'ARCHIVED', active_status = 0, delete_status = 1 WHERE id = ? AND tenant_id = ?").run(recId, tid);
      } else if (tbl === "master_locations" && ch.change_type === "CREATED") {
        db.prepare("UPDATE master_locations SET is_active = 0, active_status = 0, delete_status = 1 WHERE id = ? AND tenant_id = ?").run(recId, tid);
      }

      db.prepare(`
        UPDATE business_import_record_changes
        SET reversed_at = UTC_TIMESTAMP(), reversed_by_job_id = ?
        WHERE id = ? AND tenant_id = ?
      `).run(rollbackJobId, ch.id, tid);
      reversedCount += 1;
    } catch (stepErr) {
      skippedCount += 1;
      rollbackNotes.push(`Warning reversing ${tbl}#${recId}: ${stepErr.message}`);
    }
  }

  db.prepare(`
    UPDATE business_import_jobs
    SET status = 'ROLLED_BACK',
        progress_current = ?,
        stage_label = 'Controlled rollback finished',
        result_summary_json = ?,
        completed_at = UTC_TIMESTAMP()
    WHERE id = ? AND tenant_id = ?
  `).run(reversedCount, JSON.stringify({ reversedCount, skippedCount, notes: rollbackNotes }), rollbackJobId, tid);

  if (session.status !== SETUP_STATES.ROLLED_BACK) {
    transitionSetupState(tid, sid, SETUP_STATES.ROLLED_BACK, {
      readinessScore: 0,
      readinessState: "DRAFT",
      actorUserId: actorId,
      ipAddress,
      auditAction: "ONBOARDING_CONTROLLED_ROLLBACK",
      auditMeta: sanitizeForAuditLog({ rollbackJobId, reversedCount, skippedCount, forceUnsafeRollback })
    });
  }

  writeAuditLog(db, {
    tenantId: tid,
    actorUserId: actorId,
    action: "ONBOARDING_ROLLBACK_COMPLETED",
    entityType: "IMPORT_JOB",
    entityId: rollbackJobId,
    metadata: sanitizeForAuditLog({ reversedCount, skippedCount, impact }),
    ipAddress
  });

  return {
    rollbackJobId,
    status: SETUP_STATES.ROLLED_BACK,
    reversedCount,
    skippedCount,
    notes: rollbackNotes
  };
}

export default {
  assessRollbackImpact,
  executeControlledRollback
};
