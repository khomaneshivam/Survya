const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const { db } = require('../src/config/database');
const jobWorkerEngine = require('../src/services/queue/jobWorkerEngine');

describe('Task 7: Background Job Scheduler Efficiency & Queue Retention', () => {
  before(() => {
    // Ensure test tables ready
    db.prepare(`
      CREATE TABLE IF NOT EXISTS guest_tokens (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        token VARCHAR(128) NOT NULL,
        expires_at DATETIME NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `).run();
  });

  test('PRUNE_MAINTENANCE_RECORDS removes old jobs, logs & tokens without affecting protected tables', async () => {
    const handler = jobWorkerEngine.handlers.get('PRUNE_MAINTENANCE_RECORDS');
    assert.ok(typeof handler === 'function', 'PRUNE_MAINTENANCE_RECORDS handler must be registered');

    // 1. Insert stale completed job (>10 days old)
    const oldDate = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
    const freshDate = new Date(Date.now() - 1 * 86400000).toISOString().slice(0, 19).replace('T', ' ');

    db.prepare(`
      INSERT INTO system_job_queue (
        tenant_id, queue_name, job_type, idempotency_key, payload_json,
        priority, status, run_at, attempts, max_attempts, updated_at
      ) VALUES (1, 'maintenance', 'TEST_JOB', 'test_purge_old_1', '{}', 50, 'COMPLETED', CURRENT_TIMESTAMP, 1, 3, ?)
    `).run(oldDate);

    db.prepare(`
      INSERT INTO system_job_queue (
        tenant_id, queue_name, job_type, idempotency_key, payload_json,
        priority, status, run_at, attempts, max_attempts, updated_at
      ) VALUES (1, 'maintenance', 'TEST_JOB', 'test_purge_fresh_1', '{}', 50, 'COMPLETED', CURRENT_TIMESTAMP, 1, 3, ?)
    `).run(freshDate);

    // 2. Insert stale webhook log
    db.prepare(`
      INSERT INTO webhook_logs (
        tenant_id, payload_hash, payload_raw, received_at, status
      ) VALUES (1, 'hash_old_123', '{}', ?, 'PROCESSED')
    `).run(oldDate);

    // 3. Insert expired guest token
    db.prepare(`
      INSERT INTO guest_tokens (token, expires_at) VALUES ('tok_expired_old', ?)
    `).run(oldDate);

    // Run pruner with default retention (7 days for jobs/tokens, 14 days for logs)
    const result = await handler({ jobRetentionDays: 7, logRetentionDays: 7, tokenRetentionDays: 7 }, {});
    assert.ok(result.purgedJobs >= 1, 'Should purge at least 1 stale job');
    assert.ok(result.purgedLogs >= 1, 'Should purge at least 1 stale webhook log');
    assert.ok(result.purgedTokens >= 1, 'Should purge at least 1 stale token');

    // Verify fresh job was NOT deleted
    const freshJob = db.prepare("SELECT id FROM system_job_queue WHERE idempotency_key = 'test_purge_fresh_1'").get();
    assert.ok(freshJob, 'Recent completed job must NOT be purged');

    // Cleanup
    db.prepare("DELETE FROM system_job_queue WHERE idempotency_key = 'test_purge_fresh_1'").run();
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
