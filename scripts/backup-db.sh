#!/usr/bin/env bash
set -euo pipefail

# Survya MySQL Backup & Retention Script
# Usage:
#   ./scripts/backup-db.sh
#   RETENTION_DAYS=14 BACKUP_DIR=/var/backups/survya ./scripts/backup-db.sh
#   ./scripts/backup-db.sh --verify-restore /var/backups/survya/survya_2026-12-09.sql.gz

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -f "${ROOT_DIR}/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${ROOT_DIR}/.env"
  set +a
fi

DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_USER="${DB_USER:-root}"
DB_NAME="${DB_NAME:-sarvya_connect}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/survya}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y-%m-%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/${DB_NAME}_${TIMESTAMP}.sql.gz"

export MYSQL_PWD="${DB_PASSWORD:-}"

if [[ "${1:-}" == "--verify-restore" ]]; then
  ARCHIVE_PATH="${2:-}"
  if [[ -z "${ARCHIVE_PATH}" || ! -f "${ARCHIVE_PATH}" ]]; then
    echo "ERROR: Provide an existing .sql.gz archive path to --verify-restore" >&2
    exit 1
  fi
  VERIFY_DB="${DB_NAME}_restore_verify"
  echo "[Backup Verify] Testing gzip integrity for ${ARCHIVE_PATH}..."
  gzip -t "${ARCHIVE_PATH}"
  echo "[Backup Verify] Restoring into scratch database ${VERIFY_DB}..."
  mysql -h "${DB_HOST}" -P "${DB_PORT}" -u "${DB_USER}" -e "CREATE DATABASE IF NOT EXISTS \`${VERIFY_DB}\`;"
  gunzip -c "${ARCHIVE_PATH}" | mysql -h "${DB_HOST}" -P "${DB_PORT}" -u "${DB_USER}" "${VERIFY_DB}"
  TABLE_COUNT="$(mysql -N -B -h "${DB_HOST}" -P "${DB_PORT}" -u "${DB_USER}" -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${VERIFY_DB}';")"
  echo "[Backup Verify] Verified ${TABLE_COUNT} restored tables in ${VERIFY_DB}. Dropping verification DB..."
  mysql -h "${DB_HOST}" -P "${DB_PORT}" -u "${DB_USER}" -e "DROP DATABASE IF EXISTS \`${VERIFY_DB}\`;"
  echo "[Backup Verify] SUCCESS"
  exit 0
fi

mkdir -p "${BACKUP_DIR}"
echo "[Backup] Creating compressed logical backup of '${DB_NAME}' at ${OUT_FILE}..."
mysqldump \
  -h "${DB_HOST}" \
  -P "${DB_PORT}" \
  -u "${DB_USER}" \
  --single-transaction \
  --quick \
  --routines \
  --triggers \
  "${DB_NAME}" | gzip -9 > "${OUT_FILE}"

gzip -t "${OUT_FILE}"
echo "[Backup] Pruning backups older than ${RETENTION_DAYS} days in ${BACKUP_DIR}..."
find "${BACKUP_DIR}" -type f -name "${DB_NAME}_*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete

echo "[Backup] Complete: ${OUT_FILE} ($(du -h "${OUT_FILE}" | cut -f1))"
