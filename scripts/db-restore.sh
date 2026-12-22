#!/usr/bin/env bash
# BetRollover - Restore a backup made by db-backup.sh (.dump) or export-db-for-vps.sh (.sql).
#
# Usage:
#   ./scripts/db-restore.sh database/backups/betrollover-20261222-023000.dump
#   ./scripts/db-restore.sh --list database/backups/betrollover-20261222-023000.dump   # inspect only
#
# Overwrites the target database. You must type the database name to confirm (or set CONFIRM=<db name>
# for automation). A safety backup of the current data is taken first unless SKIP_SAFETY_BACKUP=1.
# Stop the API during a restore so it doesn't write half-way through.

set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib/db-env.sh

LIST_ONLY=0
if [ "${1:-}" = "--list" ]; then
  LIST_ONLY=1
  shift
fi

FILE="${1:-}"
if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
  echo "Usage: $0 [--list] <backup.dump|backup.sql>" >&2
  echo "Available backups:" >&2
  ls -1t database/backups/*.dump 2>/dev/null | head -10 >&2 || echo "  (none in database/backups)" >&2
  exit 1
fi

case "$FILE" in
  *.sql) FORMAT=plain ;;
  *) FORMAT=custom ;;
esac

if [ "$FORMAT" = custom ] && ! pg_tool pg_restore --list < "$FILE" > /dev/null; then
  echo "ERROR: $FILE is not a valid pg_dump archive" >&2
  exit 1
fi

if [ "$LIST_ONLY" = 1 ]; then
  [ "$FORMAT" = custom ] && pg_tool pg_restore --list < "$FILE" | grep -E 'TABLE DATA' | awk '{print $(NF-1)}' | sort
  [ "$FORMAT" = plain ] && grep -E '^CREATE TABLE' "$FILE" | awk '{print $3}' | sort
  exit 0
fi

echo "About to OVERWRITE database '$PG_DB' on $PG_HOST:$PG_PORT (via $DB_TOOL) with:"
echo "  $FILE ($(du -h "$FILE" | cut -f1))"
if [ "${CONFIRM:-}" != "$PG_DB" ]; then
  read -r -p "Type the database name to continue: " answer
  if [ "$answer" != "$PG_DB" ]; then
    echo "Aborted." >&2
    exit 1
  fi
fi

if [ "${SKIP_SAFETY_BACKUP:-0}" != 1 ]; then
  echo "Taking a safety backup of the current data first..."
  BACKUP_RETENTION_DAYS=0 BACKUP_DIR="${BACKUP_DIR:-database/backups}/pre-restore" DB_TOOL="$DB_TOOL" ./scripts/db-backup.sh
fi

echo "Restoring..."
if [ "$FORMAT" = custom ]; then
  pg_tool pg_restore -U "$PG_USER" -d "$PG_DB" --clean --if-exists --no-owner --no-acl --single-transaction < "$FILE"
else
  pg_tool psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 --single-transaction -q < "$FILE" > /dev/null
fi

USERS=$(pg_tool psql -U "$PG_USER" -d "$PG_DB" -tAc "SELECT COUNT(*) FROM users")
echo "Restore complete. users: $USERS"
