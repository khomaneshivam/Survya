/**
 * Spreadsheet Import Engine
 * Handles secure upload ingestion, async queue acceptance, multi-sheet & custom-CSV parsing,
 * deduplicated file hash registration, and mapping persistence.
 */
import crypto from "node:crypto";
import {
  db,
  config,
  parseSpreadsheetSafely,
  enqueueJob,
  writeAuditLog
} from "../../../shared/index.js";
import {
  assertSessionOwnership,
  transitionSetupState,
  SETUP_STATES
} from "./setupSessionService.js";
import { registerImportSource, SOURCE_TYPES } from "./sourcePolicyService.js";
import { buildSuggestedMappings } from "./spreadsheetMappingService.js";

function createJobRecord({
  tenantId,
  setupSessionId,
  jobKind = "SPREADSHEET_PARSE",
  importMode = "ATOMIC",
  operationMode = "CREATE_STORE",
  idempotencyKey = null,
  totalRows = 0,
  actorUserId = "admin"
}) {
  const correlationId = `cor_${crypto.randomBytes(6).toString("hex")}`;
  const res = db.prepare(`
    INSERT INTO business_import_jobs (
      tenant_id, setup_session_id, correlation_id, job_kind, import_mode, operation_mode,
      idempotency_key, status, progress_current, progress_total, stage_label, started_at, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'VALIDATING', 0, ?, ?, UTC_TIMESTAMP(), ?)
  `).run(
    Number(tenantId),
    Number(setupSessionId),
    correlationId,
    jobKind,
    String(importMode || "ATOMIC").toUpperCase(),
    String(operationMode || "CREATE_STORE").toUpperCase(),
    idempotencyKey,
    Number(totalRows || 0),
    "Parsing & inspecting workbook",
    String(actorUserId || "admin")
  );
  return db.prepare("SELECT * FROM business_import_jobs WHERE id = ?").get(res.lastInsertRowid);
}

/**
 * Ingests an uploaded XLSX/CSV file buffer, checks magic bytes & ZIP security,
 * detects repeated identical uploads by SHA-256, extracts sheets & mapping suggestions,
 * and stores parsed permitted workbook snapshot cleanly inside the customer setup context.
 */
export function ingestUploadedSpreadsheet({
  customerId,
  setupId,
  file,
  operationMode = "CREATE_STORE",
  importMode = "ATOMIC",
  asyncBackground = false,
  actorUser = null,
  ipAddress = null
} = {}) {
  if (!config.BUSINESS_IMPORT_SPREADSHEET_ENABLED) {
    const err = new Error("Spreadsheet import is currently disabled by platform configuration.");
    err.statusCode = 403;
    throw err;
  }

  const session = assertSessionOwnership(customerId, setupId);
  const tid = session.tenantId;
  const actorId = String(actorUser?.id || "admin");

  const buffer = file?.buffer;
  const originalname = file?.originalname || "upload.xlsx";
  const mimetype = file?.mimetype || "";

  // Perform fast security & decompression gate BEFORE enqueuing / accepting
  const parsed = parseSpreadsheetSafely({
    buffer,
    originalname,
    mimetype,
    maxSizeMb: config.BUSINESS_IMPORT_MAX_FILE_SIZE_MB || 25,
    maxRows: config.BUSINESS_IMPORT_MAX_ROWS || 5000
  });

  const fileSha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const priorSameFile = db.prepare(`
    SELECT id, source_ref, created_at FROM business_import_sources
    WHERE tenant_id = ? AND setup_session_id = ? AND file_sha256 = ? AND status = 'ACTIVE'
    LIMIT 1
  `).get(tid, session.id, fileSha256);

  const sourceType = parsed.fileType === "csv" ? SOURCE_TYPES.CSV : SOURCE_TYPES.XLSX;
  const jobRecord = createJobRecord({
    tenantId: tid,
    setupSessionId: session.id,
    jobKind: asyncBackground ? "SPREADSHEET_ASYNC_PARSE" : "SPREADSHEET_PARSE",
    importMode,
    operationMode,
    totalRows: parsed.totalDataRows,
    actorUserId: actorId
  });

  // Clear previous transient errors from superseded uploads on this session
  db.prepare("DELETE FROM business_import_errors WHERE tenant_id = ? AND setup_session_id = ?").run(tid, session.id);

  // Record formula violations if detected so validator surfaces exact row/column blocks
  if (parsed.formulaViolations.length > 0) {
    const insErr = db.prepare(`
      INSERT INTO business_import_errors (
        tenant_id, setup_session_id, import_job_id, sheet_name, \`row_number\`, column_name,
        severity, error_code, explanation, raw_value_preview
      ) VALUES (?, ?, ?, ?, ?, ?, 'BLOCKING_ERROR', ?, ?, ?)
    `);
    for (const fv of parsed.formulaViolations) {
      insErr.run(tid, session.id, jobRecord.id, fv.sheetName, fv.rowNumber, fv.columnName, fv.errorCode, fv.explanation, fv.rawValuePreview);
    }
  }

  // Register permitted spreadsheet source payload (scoped strictly to tenant_id + setup_session_id)
  const sourceRow = registerImportSource({
    tenantId: tid,
    setupSessionId: session.id,
    sourceType,
    sourceRef: originalname,
    fileSha256,
    fileSizeBytes: buffer.length,
    mimeType: mimetype,
    ephemeralPayload: {
      operationMode: String(operationMode || "CREATE_STORE").toUpperCase(),
      importMode: String(importMode || "ATOMIC").toUpperCase(),
      fileType: parsed.fileType,
      sheetNames: parsed.sheetNames,
      sheets: parsed.sheets
    },
    actorUserId: actorId
  });

  const suggestions = buildSuggestedMappings({
    tenantId: tid,
    setupSessionId: session.id,
    businessDomain: session.business_domain,
    sheets: parsed.sheets
  });

  if (asyncBackground) {
    const queued = enqueueJob({
      tenantId: tid,
      queueName: "default",
      jobType: "BUSINESS_ONBOARDING_VALIDATE",
      idempotencyKey: `onb_val_${tid}_${session.id}_${jobRecord.id}`,
      payload: {
        tenantId: tid,
        setupSessionId: session.id,
        importJobId: jobRecord.id,
        sourceId: sourceRow.id,
        operationMode: String(operationMode || "CREATE_STORE").toUpperCase(),
        importMode: String(importMode || "ATOMIC").toUpperCase(),
        correlationId: jobRecord.correlation_id
      }
    });
    db.prepare(`
      UPDATE business_import_jobs
      SET queue_job_id = ?, status = 'QUEUED', stage_label = 'Queued for background validation'
      WHERE id = ? AND tenant_id = ?
    `).run(queued.jobId || null, jobRecord.id, tid);
  } else {
    db.prepare(`
      UPDATE business_import_jobs
      SET status = 'REVIEW_REQUIRED',
          progress_current = ?,
          stage_label = 'Parsed & awaiting mapping confirmation',
          completed_at = UTC_TIMESTAMP()
      WHERE id = ? AND tenant_id = ?
    `).run(parsed.totalDataRows, jobRecord.id, tid);
  }

  transitionSetupState(tid, session.id, SETUP_STATES.REVIEW_REQUIRED, {
    actorUserId: actorId,
    ipAddress,
    auditAction: "ONBOARDING_SPREADSHEET_UPLOADED",
    auditMeta: {
      sourceId: sourceRow.id,
      fileSha256,
      totalDataRows: parsed.totalDataRows,
      sheetNames: parsed.sheetNames,
      duplicateUploadDetected: Boolean(priorSameFile),
      formulaViolationsCount: parsed.formulaViolations.length
    }
  });

  return {
    setupSessionId: session.id,
    tenantId: tid,
    jobId: jobRecord.id,
    sourceId: sourceRow.id,
    fileSha256,
    duplicateUploadDetected: Boolean(priorSameFile),
    fileType: parsed.fileType,
    sheetNames: parsed.sheetNames,
    totalDataRows: parsed.totalDataRows,
    formulaViolations: parsed.formulaViolations,
    mappingSuggestions: suggestions,
    asyncAccepted: Boolean(asyncBackground)
  };
}

/**
 * Retrieves latest uploaded workbook payload strictly inside customer's setup session.
 */
export function getLatestSpreadsheetSource(tenantId, setupSessionId) {
  const row = db.prepare(`
    SELECT * FROM business_import_sources
    WHERE tenant_id = ? AND setup_session_id = ?
      AND source_type IN ('XLSX', 'CSV')
      AND status = 'ACTIVE'
    ORDER BY id DESC LIMIT 1
  `).get(Number(tenantId), Number(setupSessionId));
  if (!row) return null;
  let payload = {};
  try { payload = JSON.parse(row.ephemeral_payload_json || "{}"); } catch (_) {}
  return { ...row, payload };
}

export default {
  ingestUploadedSpreadsheet,
  getLatestSpreadsheetSource
};
