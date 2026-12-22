# Shared Postgres connection helpers for db-backup.sh / db-restore.sh (source, don't execute).

# Read only POSTGRES_* keys from .env; values may contain characters that break `source`.
if [ -f .env ]; then
  while IFS='=' read -r key value; do
    case "$key" in
      POSTGRES_HOST|POSTGRES_PORT|POSTGRES_USER|POSTGRES_PASSWORD|POSTGRES_DB)
        if [ -z "${!key:-}" ]; then
          value="${value%\"}"; value="${value#\"}"; value="${value%\'}"; value="${value#\'}"
          export "$key=$value"
        fi
        ;;
    esac
  done < <(grep -E '^POSTGRES_[A-Z]+=' .env)
fi

PG_HOST="${POSTGRES_HOST:-localhost}"
PG_PORT="${POSTGRES_PORT:-5432}"
PG_USER="${POSTGRES_USER:-betrollover}"
PG_DB="${POSTGRES_DB:-betrollover}"

if [ -z "${DB_TOOL:-}" ]; then
  if command -v docker > /dev/null 2>&1 && docker compose ps --status running --services 2>/dev/null | grep -qx postgres; then
    DB_TOOL=docker
  else
    DB_TOOL=host
  fi
fi

# Run a Postgres client tool, using the container's binaries (always matching the server version) when DB_TOOL=docker.
pg_tool() {
  if [ "$DB_TOOL" = docker ]; then
    docker compose exec -T postgres "$@"
  else
    PGPASSWORD="${POSTGRES_PASSWORD:-}" "$@" -h "$PG_HOST" -p "$PG_PORT"
  fi
}
