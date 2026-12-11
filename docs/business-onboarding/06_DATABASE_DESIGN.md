# 06 — Database Design (`src/shared/db/schema.js`)

## 1. Additive Column Extensions
- `tenants`: `onboarding_status VARCHAR(48) DEFAULT 'NOT_STARTED'`, `onboarding_updated_at DATETIME NULL`, `primary_contact_phone VARCHAR(32) NULL`, `primary_contact_email VARCHAR(160) NULL`.
- `ecom_stores`: `onboarding_status VARCHAR(32) DEFAULT 'ACTIVE'` (set to `'DRAFT'` during onboarding draft apply until explicit admin publish).

## 2. Onboarding Tables (Strict Tenant Isolation & Retention Separation)
1. **`customer_setup_sessions`**: `tenant_id`, `business_domain`, `secondary_domains_json`, `status`, `version`, `config_hash`, `selected_place_id` (only permitted permanent Google ref), `website_url`, `readiness_score`, `readiness_state`, `active_proposal_id`, `last_applied_job_id`, `published_at`, `published_by`.
2. **`business_import_jobs`**: `tenant_id`, `setup_session_id`, `queue_job_id`, `correlation_id`, `job_kind`, `import_mode` (`ATOMIC`|`PARTIAL`), `operation_mode`, `idempotency_key` (`UNIQUE (tenant_id, idempotency_key)`), `status`, progress counters, cancellation flag, `committed_at`, cost counters (`provider_requests_count`, `ai_prompt_tokens`, `ai_completion_tokens`, `estimated_cost_usd`, `duration_ms`), `error_code`, `error_message`.
3. **`business_import_sources`**: `tenant_id`, `setup_session_id`, `source_type`, `source_ref`, `file_sha256`, `policy_classification`, `eligible_for_permanent_save`, `eligible_for_ai`, `eligible_for_publish`, `retention_expires_at`, purged `ephemeral_payload_json`.
4. **`business_import_mappings`**: Versioned reusable mapping templates (`tenant_id`, `schema_version`, `business_domain`, `sheet_name`, `mapping_rules_json`, `is_reusable`).
5. **`business_import_proposals`**: Versioned configuration diff snapshots (`UNIQUE (setup_session_id, proposal_version)`, `base_state_hash`, `summary_json`, `proposal_json`, `status`).
6. **`business_import_errors`**: Row/sheet/column errors & warnings (`severity`: `BLOCKING_ERROR`|`WARNING`, `error_code`, `explanation`, `raw_value_preview`).
7. **`business_import_conflicts`**: Multi-source field disagreements (`entity_kind`, `entity_key`, `field_name`, `existing_value_json`, `candidates_json`, `is_sensitive_field`, `resolution_action`, `resolved_value_json`, `resolved_source_type`).
8. **`business_import_approvals`**: Immutable admin approval ledger (`approval_scope`, `approved_hash`, `decision`, `actor_user_id`, `actor_ip`).
9. **`business_import_record_changes`**: Compensating rollback manifest (`target_table`, `target_record_id`, `change_type`, `before_snapshot_json`, `after_snapshot_json`, `is_reversible`, `reversed_at`).
10. **`business_setup_verifications`**: Readiness checklist & synthetic test run results (`verification_type`, `passed`, `readiness_state`, `checks_json`, `blockers_json`).
