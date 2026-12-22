#!/usr/bin/env bash
# BetRollover - Compressed Postgres backup with retention.
#
# Usage:
#   ./scripts/db-backup.sh                      # writes database/backups/betrollover-YYYYmmdd-HHMMSS.dump
#   BACKUP_DIR=/srv/backups ./scripts/db-backup.sh
#
# Cron (daily 02:30, keep 14 days):
#   30 2 * * * cd /path/to/project && ./scripts/db-backup.sh >> /var/log/betrollover-backup.log 2>&1
#
# Env (or .env): POSTGRES_HOST, POSTGRES_PORT, POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB
#   BACKUP_DIR             default database/backups
#   BACKUP_RETENTION_DAYS  default 14 (0 disables pruning)
#   DB_TOOL                docker | host (default: docker if the compose postgres service is running)
#
# Restore with ./scripts/db-restore.sh <file>. Copy backups off this machine (S3, another VPS) for real disaster recovery.

set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/db-env.sh

BACKUP_DIR="${BACKUP_DIR:-database/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
mkdir -p "$BACKUP_DIR"

STAMP=$(date +%Y%m%d-%H%M%S)
OUTPUT="$BACKUP_DIR/${PG_DB}-${STAMP}.dump"
TMP="$OUTPUT.partial"
trap 'rm -f "$TMP"' EXIT

echo "[$(date -u +%FT%TZ)] Backing up $PG_DB ($PG_HOST:$PG_PORT via $DB_TOOL) -> $OUTPUT"
pg_tool pg_dump -U "$PG_USER" -d "$PG_DB" -Fc --no-owner --no-acl > "$TMP"

# A truncated or corrupt archive fails to list; never keep it as a "good" backup.
if ! pg_tool pg_restore --list < "$TMP" > /dev/null; then
  echo "ERROR: backup archive failed verification" >&2
  exit 1
fi
mv "$TMP" "$OUTPUT"
echo "  OK: $(du -h "$OUTPUT" | cut -f1)"

if [ "$RETENTION_DAYS" -gt 0 ]; then
  pruned=$(find "$BACKUP_DIR" -maxdepth 1 -name "${PG_DB}-*.dump" -mtime +"$RETENTION_DAYS" -print -delete | wc -l | tr -d ' ')
  [ "$pruned" -gt 0 ] && echo "  Pruned $pruned backup(s) older than $RETENTION_DAYS days"
fi
exit 0
