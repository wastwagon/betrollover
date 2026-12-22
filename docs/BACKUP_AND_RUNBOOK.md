# Backup & Runbook

**Purpose:** Database backup and basic operational steps for BetRollover. See also `CONTRIBUTING.md` (releases) and `docs/TEMPLATE_IMPLEMENTATION_PHASES.md` (version alignment).

---

## Database backup

- **What:** PostgreSQL database (default DB name: `betrollover`).
- **Where:** Use your host’s backup (e.g. Coolify, VPS cron, managed Postgres backups).
- **Backup:** `./scripts/db-backup.sh` writes a compressed, verified archive to `database/backups/` (gitignored) and prunes files older than `BACKUP_RETENTION_DAYS` (default 14). It uses the `postgres` container's `pg_dump` when that service is running, so client and server versions always match.
  - Daily cron: `30 2 * * * cd /path/to/project && ./scripts/db-backup.sh >> /var/log/betrollover-backup.log 2>&1`
  - Copy `database/backups/` off the server (S3, another host); a backup on the same disk does not survive losing that disk.
- **Inspect:** `./scripts/db-restore.sh --list database/backups/<file>.dump` lists the tables in an archive without touching the database.
- **Restore:** stop the API, then `./scripts/db-restore.sh database/backups/<file>.dump`. You must type the database name to confirm; a safety backup of the current data goes to `database/backups/pre-restore/` first. Plain `.sql` dumps from `export-db-for-vps.sh` are accepted too.
- **Recommendation:** Rehearse a restore into a scratch database every few months so the procedure is known to work.

---

## Migrations

- Migrations run on API startup (see `MigrationRunnerService`).
- SQL files live in `database/migrations/` (numeric prefix, e.g. `042_...sql`).
- **Admin UI:** Admin → Settings → Database migrations shows applied/pending and lets you **Run pending** or **Mark all as applied**. See ** [docs/ADMIN_MIGRATIONS.md](ADMIN_MIGRATIONS.md)** for how it works and how to add new migrations.
- **Do not edit** migrations that have already been applied in production.
- To add a new migration: add a file named `NNN_description.sql` (3-digit prefix); next API deploy or “Run pending” will apply it.

---

## Release steps (summary)

1. From `develop`: create `release/X.Y.Z`, bump versions in `backend/package.json`, `web/package.json`.
2. Update `CHANGELOG.md`: move [Unreleased] items into `[X.Y.Z] - YYYY-MM-DD`.
3. Run tests and deploy to staging; QA sign-off.
4. Merge `release/X.Y.Z` → `main`, tag `vX.Y.Z`, deploy production.
5. Merge `main` back into `develop`.

---

## Health & webhooks

- **Health (unversioned):** `GET /health` — liveness; always 200 if process is running.
- **Readiness (unversioned):** `GET /health/ready` — checks DB connectivity; returns 503 if DB unreachable. Use for load balancer / k8s readiness probes.
- **Paystack webhook (unversioned):** `POST /wallet/paystack-webhook` — ensure this URL is whitelisted in Paystack and not behind `/api/v1`.

---

## Env and secrets

- Copy `.env.example` to `.env` and set values (never commit `.env`).
- Production: use strong `JWT_SECRET`, set `NODE_ENV=production`, configure `APP_URL` and CORS.
