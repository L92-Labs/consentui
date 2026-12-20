# PostgreSQL

Choose one deployment model. The native service below stores settings and decisions directly in PostgreSQL. The [receipt mirror](#postgresql-signed-receipt-mirror) copies signed receipts from an existing SQLite dashboard. The two services use separate credentials, schemas and startup commands. Neither reads the other's tables.

## Native primary API

This optional, single-workspace service runs the shared ConsentUI API and visitor SDK with PostgreSQL 16 as the only database. It serves an API and the embed assets. The interactive dashboard still requires the default SQLite or D1 backend.

| Supported path | Function |
| --- | --- |
| `GET /api/health` | Check database connectivity, schema, publication trigger and configured keys |
| `GET, POST /api/projects` | List settings or create a project |
| `PUT /api/projects/:id` | Publish validated settings with the current revision |
| `GET, PUT, DELETE /api/projects/:id/draft` | Read, save or discard an optimistic draft |
| `GET /api/projects/:id/{history,receipts,status,monitor-key}` | Notice versions and hashes, signed receipt pages, recent decisions, counters and monitoring credentials |
| `GET, OPTIONS, POST /api/public/:id` | Origin-bound public policy, consent, withdrawal and notice events |
| `POST /api/monitor/:id` | Submit a report with its revision-specific monitor key |
| `GET /api/overview`, `GET /api/insights` | Daily totals, revision history, experiment counters and grouped outcomes |
| `GET /api/workspace`, `GET /api/workspace/audit` | Owner role and administrative events |
| `GET /api/workspace/backup`, `POST /api/workspace/restore` | Export settings or create new projects from a validated configuration export |

Use `Authorization: Bearer <WORKSPACE_KEY>` for administration. Public routes require the configured site origin. Use the monitor key only for monitor reports. Other routes return 404, unsupported methods return 405. This profile excludes dashboard pages, account and session flows, invitations, agency and enterprise workflows, billing, browser capture, checker jobs and the operations API. It has no workspace erasure endpoint. Plan administrative erasure and backup expiry separately.

### Start with Compose

Use a fresh project and a protected environment file. Keep all four values distinct and back them up outside the database. The following creates a new file without overwriting an existing one.

```sh
(
  set -euC
  umask 077
  for name in POSTGRES_PASSWORD CONSENTUI_APP_PASSWORD WORKSPACE_KEY SIGNING_KEY; do
    printf '%s=%s\n' "$name" "$(openssl rand -hex 32)"
  done > .env.primary
)
docker compose --env-file .env.primary -f compose.postgres.yaml up -d --build --wait
curl -fsS http://127.0.0.1:8788/api/health
```

The separate Compose project persists PostgreSQL in `pgdata`. Only the API publishes a loopback port. Put TLS and rate limits at your reverse proxy before exposing visitor traffic. Restrict administrative routes to trusted clients. The API connects as `consentui_app` on an internal Docker network. The bootstrap script creates this login only when initializing an empty volume. Changing the password in the file alone cannot rotate an existing database password. Use `docker compose --env-file .env.primary -f compose.postgres.yaml down` to stop the stack while keeping data. Adding `-v` deletes the volume.

### Run with an existing PostgreSQL server

Use Node 24.2+ and install the existing root dependencies for shared API imports and the isolated PostgreSQL dependency. From the repository root run the following commands.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm ci --prefix server/postgres --ignore-scripts --no-audit --no-fund
node --env-file=.env.primary server/postgres/primary.mjs
```

Provide these settings through a secret store or mode-0600 file.

| Variable | Value |
| --- | --- |
| `CONSENTUI_PRIMARY_URL` | Dedicated database URI such as `postgresql://consentui_app@db.example.org/consentui?sslmode=verify-full`. Remote hosts require this exact TLS option. Use `?sslmode=disable` only on loopback or the isolated Compose network. |
| `PGPASSWORD` | Login password if omitted from the URL |
| `WORKSPACE_KEY` | 64 lowercase hex characters |
| `SIGNING_KEY` | Separate secret, at least 32 characters |
| `HOST`, `PORT` | Defaults to `127.0.0.1` and `8787` outside Compose |
| `TRUST_REGION_HEADER` | Leave unset unless a trusted proxy overwrites `X-ConsentUI-Region` |

Use a dedicated login with CONNECT and initial database CREATE. Startup takes a transaction advisory lock, creates schema `consentui_native` and binds one workspace to the configured keys. Revoke database CREATE after initialization. Restart with the same keys. A mismatch or unknown schema version stops startup. The application ignores `DB_PATH` and the mirror URL. Database failures do not fall back to SQLite.

### Create a project and collect decisions

With the workspace key available in your shell, set the origin and disclosure to match the site. This example uses the Compose port.

```sh
curl -fsS http://127.0.0.1:8788/api/projects \
  -H "Authorization: Bearer $WORKSPACE_KEY" -H 'Content-Type: application/json' \
  -d '{"name":"Store","origin":"https://shop.example","privacyUrl":"https://shop.example/privacy","vendors":"None","locale":"en","position":"left","theme":"auto","purposes":["analytics"],"expiresInDays":30,"retentionDays":180}'
```

Use the returned project ID with the HTTPS API hostname in the site's embed.

```html
<script defer src="https://consent.example/consent.js" data-project="PROJECT_ID"></script>
```

The API commits before sending a successful response. Each publication records exact configuration text in history. Receipt payloads retain their original signed text. A unique project and decision pair makes retries idempotent. Reusing a decision ID with a different choice or submitting a stale policy returns 409. A project row lock keeps the validated revision stable through each write. Matching drafts and current-revision counters clear on publication. Receipt expiry runs on startup and daily using each project's current retention period.

### Backup, recovery and verification

Back up the full native schema with PostgreSQL tools and save the signing and workspace keys separately. For example, using configured PostgreSQL service credentials, run `pg_dump -Fc -n consentui_native -d consentui -f primary.dump`. Restore into a fresh database as the intended schema owner with `pg_restore --exit-on-error --no-owner -d recovered primary.dump`. Check the target, keys and retention policy before starting the API. Verify health, notice history and receipt signatures before routing traffic. Protect backups as customer data.

A workspace configuration export creates new project IDs on restore. It excludes receipts, drafts and history. There is no automatic migration of SQLite, D1 or mirror records into this schema. Keep the original system and its backups for historical verification.

Run `node server/postgres/primary-drill.mjs` after installing dependencies with a local Docker daemon. It uses generated secrets, temporary PostgreSQL 16 storage and a random loopback port. It exercises the live HTTP API, restricted login, restart, signed decisions, concurrent retries and publication, rollback, monitoring, insights, dump and restore, retention and readiness. The test deliberately rejects a history write. The shared API can log an audit outcome warning during that test because the failed transaction also rolls back its audit entry. The drill removes its container on exit.

## PostgreSQL signed receipt mirror

Use this optional operator job to keep a queryable, independently verifiable copy of the local dashboard's signed receipts in PostgreSQL. SQLite remains authoritative. The job runs separately from the dashboard, so an unavailable mirror cannot block consent decisions. Recovery covers receipts through the last successful sync only.

The dashboard still needs its SQLite volume. Keep [full SQLite backups](SELFHOST.md) and an offline copy of the original signing key. This job does not replicate project configuration, revision history, workspace access, sessions, or other application state. It does not connect to D1 or implement a PostgreSQL dashboard backend.

### Install and run

Use Node 24.2+ and a dedicated PostgreSQL database for one dashboard. Tested on PostgreSQL 16. Use a dedicated login with CONNECT, CREATE and TEMPORARY on that database for initial sync. The job creates and owns the `consentui_mirror` schema. Revoke database CREATE after initialization. Use a direct or session-pooled connection. The job serializes operations with a session advisory lock.

From the repository root, install the isolated dependency.

```sh
npm ci --prefix server/postgres --ignore-scripts --no-audit --no-fund
```

Inject these settings through the job's secret store or a mode-0600 file such as `.env.mirror`. Keep the file outside any public directory. The job needs no workspace key. Never give the checker these credentials.

| Variable | Value |
| --- | --- |
| `CONSENTUI_PG_URL` | Dedicated connection URI, e.g. `postgresql://mirror@db.example.org/consentui?sslmode=verify-full`. Use URL-encoded credentials or the driver's password environment variable. Remote hosts require `sslmode=verify-full`. |
| `SIGNING_KEY` | Exact signing key from the source dashboard, at least 32 characters |
| `DB_PATH` | Absolute path to the local dashboard SQLite file or a consistent backup. Optional for `audit`. |

```sh
node --env-file=.env.mirror server/postgres/receipts.mjs sync
node --env-file=.env.mirror server/postgres/receipts.mjs verify
node --env-file=.env.mirror server/postgres/receipts.mjs audit
```

- `sync` snapshots SQLite read-only, verifies every signature, stages batches of 500 and checks the final PostgreSQL inventory before commit. A retry with unchanged data reports zero added and zero removed. A different signed payload for an existing project and decision aborts sync.
- `verify` checks PostgreSQL and compares the entire inventory to a new SQLite snapshot. New live writes between commands can cause drift. Use the same backup for both commands when checking a fixed recovery point.
- `audit` checks PostgreSQL alone. It verifies payload HMACs, signed metadata and the signed inventory of sequences and signatures. It detects missing rows within a snapshot. It cannot establish freshness or detect replay of an entire older valid snapshot. Track job completion separately.
- Successful jobs emit one JSON report with counts. Treat any nonzero exit as a failed job. Keep the previous backup and investigate before retrying. Never log environment files, database URLs or receipt bodies.

Schedule `sync` at the maximum acceptable recovery interval. The job scans all rows and creates a private temporary SQLite copy. Allow space for the entire dashboard in `TMPDIR` on encrypted storage, and for temporary tables in PostgreSQL. Protect database access, logs, dumps, and temporary files as customer data. Only the original receipt text verifies. Query fields with `payload::jsonb` without replacing the stored text.

#### Deletions and retention

A normal sync refuses to remove rows. After checking the source and any expected expiry or project erasure, reconcile with the following command.

```sh
node --env-file=.env.mirror server/postgres/receipts.mjs sync --prune
```

This removes every mirrored receipt absent from that snapshot, including rows lost from a damaged or stale source. A valid empty source can clear the entire mirror. Automate pruning only against the authoritative live source with appropriate safeguards. Run it after erasure and retention cleanup. Until reconciliation succeeds, those records remain in PostgreSQL and ordinary sync will refuse to advance. Apply the same lifecycle to dumps and backups.

#### Compose source

For the default [Compose stack](SELFHOST.md), use a verified backup on the operator host. The base images and Compose services require no changes. Set `DB_PATH` in the environment for this run to override any file value.

```sh
(
  set -eu
  umask 077
  scratch=$(mktemp -d)
  trap 'rm -rf "$scratch"' EXIT
  export DB_PATH="$scratch/dashboard.sqlite"
  docker compose --profile ops run --rm -T backup > "$DB_PATH"
  node --env-file=.env.mirror server/postgres/receipts.mjs sync
  node --env-file=.env.mirror server/postgres/receipts.mjs verify
)
```

### Recovery

1. Pause scheduled sync and pruning. Stop the dashboard before replacing any live file. Preserve the current SQLite file and PostgreSQL database. Confirm that any data being restored is still authorized for retention.
2. If recovering PostgreSQL, restore the complete schema, including its manifest, into a fresh database. Use protected PostgreSQL service credentials for the native tools. Point the job's URL at the recovered database and run `audit`.

   ```sh
   umask 077
   pg_dump -Fc -n consentui_mirror -d consentui -f mirror.dump
   pg_restore --exit-on-error --no-owner -d recovered mirror.dump
   node --env-file=.env.mirror server/postgres/receipts.mjs audit
   ```

3. Work on a **copy** of a verified full SQLite backup. It must contain the matching projects and history. Set `DB_PATH` to this staged copy. Run the following command.

   ```sh
   node --env-file=.env.mirror server/postgres/receipts.mjs restore
   ```

   Restore adds missing receipts with original sequences, skips expired entries under the target's retention policy, and preserves other existing rows. It checks project revision and the notice hash when present. Conflicting decisions, sequence collisions, incompatible history or an invalid inventory roll back the SQLite transaction. Restore cannot reconstruct missing projects or infer erasures after the mirror was captured.
4. Check counts and run `verify` for an exact match. Investigate differences, including expired records skipped during restore and newer target receipts. Validate the staged dashboard and follow [the full restore procedure](SELFHOST.md) before resuming sync. Do not prune to silence a mismatch.

### Local integration drill

Install root dependencies for the dashboard fixture and the isolated package above. Run `node server/postgres/drill.mjs` with a local Docker daemon. It starts a disposable PostgreSQL 16 container on a random loopback port with temporary storage, creates a real API receipt, exercises concurrent sync, drift, tampering, rollback, expiry, pruning, PostgreSQL dump recovery and SQLite restore, then removes the container and temporary files. It uses generated keys and ignores operator database settings.
