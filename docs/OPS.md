# Survya Operations, Monitoring & Backup Guide

## 1. Health, Readiness & Metrics Endpoints

| Endpoint | Purpose | Expected Response |
|---|---|---|
| `GET /livez`, `GET /health`, `GET /api/health` | Process liveness & database check | `200 OK` JSON (`status: "healthy"`, `uptimeSeconds`, `requestId`) |
| `GET /ready`, `GET /readyz` | Readiness probe verifying MySQL (`SELECT 1`) + `system_job_queue` connectivity | `200 OK` `{ status: "healthy", database: "connected", queue: "connected" }` (or `503 Service Unavailable`) |
| `GET /metrics` | Prometheus text metrics (`process_uptime_seconds`, `process_resident_memory_bytes`, `survya_job_queue_pending`, `survya_job_queue_dead_letter`) | `200 OK` `text/plain` |

## 2. Structured JSON Logging & PII Redaction

- Enable JSON logs everywhere via `LOG_STRUCTURED=true` (also enabled automatically when `NODE_ENV=production`).
- Sensitive fields (`password`, `token`, `secret`, `authorization`, `api_key`, `access_token`) are redacted automatically by `src/shared/utils/logger.js`.
- Every HTTP request carries `X-Request-Id` (`req.requestId`) for end-to-end log correlation across `sarvya-api` and `sarvya-worker`.

## 3. Worker Dead-Letter & Failure Alerting (`sarvya-worker`)

- `JobWorkerEngine` retries transient failures with exponential backoff up to `max_attempts`, then transitions jobs to `DEAD_LETTER`.
- Dead-letter events automatically:
  1. Write a structured error log (`worker_job_dead_letter`).
  2. Insert an immutable `audit_logs` record (`JOB_DEAD_LETTER`) and an in-app `team_notifications` alert for workspace administrators.
  3. Optionally POST an alert payload if `ALERT_WEBHOOK_URL` is set in `.env`.
- Inspect or retry dead-letter jobs via **System Admin Panel -> Queue Monitor** (`GET/POST /api/admin/queue`).

## 4. Automated MySQL Backups & Restore Verification

Run manual or scheduled compressed backups with `scripts/backup-db.sh`:

```bash
chmod +x scripts/backup-db.sh
./scripts/backup-db.sh
```

Recommended daily cron (`02:15 UTC` / `07:45 IST`, 14-day retention):

```cron
15 2 * * * RETENTION_DAYS=14 BACKUP_DIR=/var/backups/survya /home/ubuntu/Survya/scripts/backup-db.sh >> /var/log/survya-backup.log 2>&1
```

### Restore Verification Test

Verify any `.sql.gz` archive against a temporary verification schema without touching production data:

```bash
./scripts/backup-db.sh --verify-restore /var/backups/survya/sarvya_connect_YYYY-MM-DDTHHMMSSZ.sql.gz
```
