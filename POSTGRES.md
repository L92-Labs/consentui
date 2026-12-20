# PostgreSQL signed receipt mirror

Use this optional operator job to keep a queryable, independently verifiable copy of the local dashboard's signed receipts in PostgreSQL. SQLite remains authoritative. The job runs separately from the dashboard, so an unavailable mirror cannot block consent decisions. Recovery covers receipts through the last successful sync only.

The dashboard still needs its SQLite volume. Keep [full SQLite backups](SELFHOST.md) and an offline copy of the original signing key. This job does not replicate project configuration, revision history, workspace access, sessions, or other application state. It does not connect to D1 or implement a PostgreSQL dashboard backend.

## Install and run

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

### Deletions and retention

A normal sync refuses to remove rows. After checking the source and any expected expiry or project erasure, reconcile with the following command.

```sh
node --env-file=.env.mirror server/postgres/receipts.mjs sync --prune
```

This removes every mirrored receipt absent from that snapshot, including rows lost from a damaged or stale source. A valid empty source can clear the entire mirror. Automate pruning only against the authoritative live source with appropriate safeguards. Run it after erasure and retention cleanup. Until reconciliation succeeds, those records remain in PostgreSQL and ordinary sync will refuse to advance. Apply the same lifecycle to dumps and backups.

### Compose source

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

## Recovery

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

## Local integration drill

Install root dependencies for the dashboard fixture and the isolated package above. Run `node server/postgres/drill.mjs` with a local Docker daemon. It starts a disposable PostgreSQL 16 container on a random loopback port with temporary storage, creates a real API receipt, exercises concurrent sync, drift, tampering, rollback, expiry, pruning, PostgreSQL dump recovery and SQLite restore, then removes the container and temporary files. It uses generated keys and ignores operator database settings.
