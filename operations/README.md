# ConsentUI QA operations queue

Operator-run, distributed job queue for **approved** consent QA. Jobs are
`tools/check-matrix.mjs` plans. Workers lease jobs from PostgreSQL, run the
matrix tool in a child process, and store its report. No HTTP listener, no
public route: operators enqueue from a shell; workers only connect outbound.

## Guarantees

| Concern | Mechanism |
|---|---|
| Approval | `approved: true` in the plan + `QA_APPROVED_BY` operator name, stored per job; `plan()` from `tools/check-matrix.mjs` validates paths/profiles/12-run cap before insert |
| Exclusive work | `FOR UPDATE SKIP LOCKED` lease with expiry + random fencing token |
| Lost workers | Expired lease is re-leased; stale holder's `heartbeat`/`complete`/`fail` match 0 rows |
| Budgets | Per-origin per-UTC-day enqueue cap (`QA_DAILY_BUDGET`, default 20), atomic upsert |
| Retries | `max_attempts` (default 3), exponential backoff `QA_BACKOFF_SECONDS * 2^(n-1)`, then `dead` |
| Isolation | Child gets only `PATH`, `HOME` (temp dir), `NODE_ENV`, `PLAYWRIGHT_BROWSERS_PATH`, `TZ`; no DB or OTLP credentials |
| Logs | JSON lines on stdout; secret-looking keys, URL credentials, query strings and bearer tokens redacted; spec/report never logged; host only |
| OTLP | Optional: `OTEL_EXPORTER_OTLP_ENDPOINT` (adds `/v1/logs`) or `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS=k=v,...`; OTLP/HTTP JSON; export failure never fails a job |

Exit code 0 from the matrix tool → `outcome=observed`; 2 → `incomplete` (job
done, report kept); anything else, timeout or kill → retry.

## Use

```sh
cd operations && npm install
export DATABASE_URL=postgres://...        # operator-owned database
node cli.mjs migrate                      # idempotent, schema consent_qa
QA_APPROVED_BY=alice node cli.mjs enqueue plan.json
node cli.mjs worker                       # run N of these anywhere
node cli.mjs status
```

Env: `QA_LEASE_SECONDS` (300), `QA_MAX_ATTEMPTS` (3), `QA_IDLE_MS` (5000),
`QA_POOL_MAX` (4). Heartbeat every lease/3; SIGTERM finishes the current
iteration, then exits.

## Test

```sh
docker run -d --rm --name cui-ops-pg -e POSTGRES_PASSWORD=test -p 127.0.0.1:55439:5432 postgres:16-alpine
QA_TEST_DATABASE_URL=postgres://postgres:test@127.0.0.1:55439/postgres npm test
docker rm -f -v cui-ops-pg
```

Tests use `test/fake-matrix.mjs` (same argv contract, no network). DB tests
skip without `QA_TEST_DATABASE_URL`.

See [CLOUD_RUN.md](CLOUD_RUN.md) for deployment.

### Agency batches

The enqueue command also accepts a JSON array from the agency dashboard. Verify permission for each origin and path before changing each plan's `approved` field to true. With the database and operator identity configured, run `node cli.mjs enqueue consentui-queue.json` from this directory. Up to 100 jobs are inserted in one transaction. Invalid plans or a single exceeded budget cancel the whole batch. Workers pick up committed jobs separately.
