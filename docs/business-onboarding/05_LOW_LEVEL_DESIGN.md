# 05 — Low-Level Design (LLD)

## 1. State Machine (`setupSessionService.js`)
Supported states: `CREATED`, `SOURCE_VALIDATING`, `DISCOVERING`, `EXTRACTING`, `NORMALIZING`, `VALIDATING`, `REVIEW_REQUIRED`, `APPROVED`, `APPLYING`, `APPLIED_AS_DRAFT`, `PARTIALLY_COMPLETED`, `TEST_REQUIRED`, `READY_TO_PUBLISH`, `PUBLISHING`, `PUBLISHED`, `FAILED`, `CANCELLED`, `ROLLBACK_REQUIRED`, `ROLLED_BACK`.

Allowed transitions are validated by `assertValidStateTransition(current, next)`. Optimistic concurrency checks `expectedVersion` (`version = version + 1`) and `base_state_hash` (`computeLiveConfigHash(tenantId)`), rejecting concurrent conflicting applies with HTTP `409`.

## 2. Background Job Pinning (`sarvya-worker`)
Background jobs queued in `system_job_queue` embed `{ tenantId, setupSessionId, importJobId, correlationId }` inside immutable `payload_json` + row `tenant_id`. Handlers resolve the tenant strictly from the persisted DB job + setup session (`assertSessionOwnership(job.tenant_id, payload.setupSessionId)`) and never read UI selection headers or global workspace state (`AC-004`, `TC-007`).

## 3. Idempotency Mechanics
- Upload deduplication records `file_sha256` on `business_import_sources`.
- Apply operations require `idempotencyKey` + `expectedProposalVersion` enforced by `UNIQUE KEY uniq_imp_job_idemp (tenant_id, idempotency_key)` on `business_import_jobs`.
- Opening stock movements use `ONB_OPEN_{setupSessionId}_{variantId}_{warehouseId}` in `ecom_inventory_movements.idempotency_key` via `ecomInventoryService.postStockMovement`.
