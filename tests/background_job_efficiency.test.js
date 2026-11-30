const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const { db } = require('../src/config/database');
const jobWorkerEngine = require('../src/services/queue/jobWorkerEngine');

describe('Task 1: Maintenance Worker Schema Retention & Queue Efficiency', () => {
  test('PRUNE_MAINTENANCE_RECORDS removes old jobs, logs & tokens without affecting protected or unprocessed tables', async () => {
    const handler = jobWorkerEngine.handlers.get('PRUNE_MAINTENANCE_RECORDS');
    assert.ok(typeof handler === 'function', 'PRUNE_MAINTENANCE_RECORDS handler must be registered');

    // 1. Insert stale completed job (>10 days old, status 'DONE')
    const oldDate = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
    const freshDate = new Date(Date.now() - 1 * 86400000).toISOString().slice(0, 19).replace('T', ' ');

    db.prepare(`
      INSERT INTO system_job_queue (
        tenant_id, queue_name, job_type, idempotency_key, payload_json,
        priority, status, run_at, attempts, max_attempts, updated_at
      ) VALUES (1, 'maintenance', 'TEST_JOB', 'test_purge_old_done', '{}', 50, 'DONE', CURRENT_TIMESTAMP, 1, 3, ?)
    `).run(oldDate);

    db.prepare(`
      INSERT INTO system_job_queue (
        tenant_id, queue_name, job_type, idempotency_key, payload_json,
        priority, status, run_at, attempts, max_attempts, updated_at
      ) VALUES (1, 'maintenance', 'TEST_JOB', 'test_purge_fresh_done', '{}', 50, 'DONE', CURRENT_TIMESTAMP, 1, 3, ?)
    `).run(freshDate);

    // 2. Insert stale incoming webhook events (PROCESSED vs PENDING)
    db.prepare(`
      INSERT INTO incoming_webhook_events (
        event_id, event_type, status, created_at
      ) VALUES ('evt_old_processed_1', 'messages', 'PROCESSED', ?)
    `).run(oldDate);

    db.prepare(`
      INSERT INTO incoming_webhook_events (
        event_id, event_type, status, created_at
      ) VALUES ('evt_old_pending_protected', 'messages', 'PENDING', ?)
    `).run(oldDate);

    // 3. Insert expired continuation token
    db.prepare(`
      INSERT INTO experience_continuation_tokens (
        tenant_id, experience_id, token_hash, token_prefix, scope, expires_at, redeemed_at
      ) VALUES (1, 1, 'hash_test_expired_1', 'ct_pref_1', 'CUSTOMER_SESSION', ?, CURRENT_TIMESTAMP)
    `).run(oldDate);

    // Run pruner with default retention (7 days for jobs/tokens, 14 days for logs/events)
    const result = await handler({ jobRetentionDays: 7, logRetentionDays: 7, tokenRetentionDays: 7 }, {});
    assert.ok(result.purgedJobs >= 1, 'Should purge at least 1 stale completed job');
    assert.ok(result.purgedLogs >= 1, 'Should purge at least 1 stale processed webhook event');
    assert.ok(result.purgedTokens >= 1, 'Should purge at least 1 stale token');

    // Verify fresh completed job was NOT deleted
    const freshJob = db.prepare("SELECT id FROM system_job_queue WHERE idempotency_key = 'test_purge_fresh_done'").get();
    assert.ok(freshJob, 'Recent completed job must NOT be purged');

    // Verify unprocessed/pending webhook event was STRICTLY PROTECTED
    const pendingWebhook = db.prepare("SELECT id FROM incoming_webhook_events WHERE event_id = 'evt_old_pending_protected'").get();
    assert.ok(pendingWebhook, 'Unprocessed pending webhook event must NEVER be purged');

    // Cleanup test artifacts
    db.prepare("DELETE FROM system_job_queue WHERE idempotency_key IN ('test_purge_old_done', 'test_purge_fresh_done')").run();
    db.prepare("DELETE FROM incoming_webhook_events WHERE event_id IN ('evt_old_processed_1', 'evt_old_pending_protected')").run();
    db.prepare("DELETE FROM experience_continuation_tokens WHERE token_hash = 'hash_test_expired_1'").run();
  });

  test('_isScheduleEligible prevents empty scheduled runs when no actionable records exist', async () => {
    // ABANDONED_INAPP_NUDGE should be retired / ineligible
    const isNudgeEligible = await jobWorkerEngine._isScheduleEligible(null, { job_type: 'ABANDONED_INAPP_NUDGE' });
    assert.strictEqual(isNudgeEligible, false, 'ABANDONED_INAPP_NUDGE should be disabled/ineligible');

    // Unknown or generic job types should fail-open
    const isGenericEligible = await jobWorkerEngine._isScheduleEligible(null, { job_type: 'CUSTOM_MAINTENANCE' });
    assert.strictEqual(isGenericEligible, true, 'Custom maintenance job should remain eligible');
  });
});
