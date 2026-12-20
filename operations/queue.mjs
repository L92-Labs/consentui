// PostgreSQL-backed job queue: leases with fencing tokens, budgets, retries.
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

export async function migrate(pool) {
  await pool.query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
}

/** Reject anything not explicitly approved before it touches the queue. */
export function validateSpec(spec, approvedBy, validatePlan) {
  if (spec?.approved !== true) throw Error("Spec must set approved: true for every page");
  if (typeof approvedBy !== "string" || !/^[\w.@-]{2,64}$/.test(approvedBy))
    throw Error("approvedBy must name the approving operator");
  const origin = new URL(spec.origin);
  if (origin.protocol !== "https:" || origin.origin !== spec.origin) throw Error("origin must be a bare HTTPS origin");
  if (validatePlan) validatePlan(spec); // tools/check-matrix.mjs plan(): paths, profiles, run caps
  return origin.origin;
}

export async function enqueue(pool, spec, options) {
  return (await enqueueBatch(pool, [spec], options))[0];
}

export async function enqueueBatch(pool, specs, { approvedBy, dailyBudget = 20, maxAttempts = 3, validatePlan } = {}) {
  if (!Array.isArray(specs) || !specs.length || specs.length > 100) throw Error("Expected 1–100 plans");
  if (!Number.isInteger(dailyBudget) || dailyBudget < 1) throw Error("Invalid daily budget");
  const plans = specs.map(spec => ({spec, origin: validateSpec(spec, approvedBy, validatePlan)}));
  plans.sort((a,b) => a.origin.localeCompare(b.origin));
  const ids = [];
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const {origin, spec} of plans) {
      const b = await client.query(
        `INSERT INTO consent_qa.budgets (origin, day, used) VALUES ($1, (now() AT TIME ZONE 'utc')::date, 1)
         ON CONFLICT (origin, day) DO UPDATE SET used = budgets.used + 1 WHERE budgets.used < $2
         RETURNING used`,
        [origin, dailyBudget],
      );
      if (!b.rowCount) {
        const e = Error(`Daily budget of ${dailyBudget} jobs reached for origin`);
        e.code = "BUDGET_EXCEEDED";
        throw e;
      }
      const r = await client.query(
        `INSERT INTO consent_qa.jobs (origin, spec, approved_by, max_attempts) VALUES ($1, $2, $3, $4) RETURNING id`,
        [origin, spec, approvedBy, maxAttempts],
      );
      ids.push(Number(r.rows[0].id));
    }
    await client.query("COMMIT");
    return ids;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** Expired leases that used every attempt become dead; returns count. */
export async function reap(pool) {
  const r = await pool.query(
    `UPDATE consent_qa.jobs SET status='dead', outcome='lease_expired', lease_owner=NULL, lease_token=NULL,
       lease_until=NULL, updated_at=now()
     WHERE status='leased' AND lease_until < now() AND attempts >= max_attempts`,
  );
  return r.rowCount;
}

export async function lease(pool, owner, leaseSeconds = 300) {
  await reap(pool);
  const token = randomUUID();
  const r = await pool.query(
    `UPDATE consent_qa.jobs j SET status='leased', lease_owner=$1, lease_token=$2,
       lease_until=now() + make_interval(secs => $3), attempts=j.attempts+1, updated_at=now()
     WHERE j.id = (
       SELECT id FROM consent_qa.jobs
       WHERE attempts < max_attempts AND (
         (status='queued' AND run_after <= now()) OR (status='leased' AND lease_until < now()))
       ORDER BY run_after, id FOR UPDATE SKIP LOCKED LIMIT 1)
     RETURNING id, origin, spec, attempts, max_attempts, lease_token`,
    [owner, token, leaseSeconds],
  );
  return r.rows[0] ? { ...r.rows[0], id: Number(r.rows[0].id) } : null;
}

export async function heartbeat(pool, job, leaseSeconds = 300) {
  const r = await pool.query(
    `UPDATE consent_qa.jobs SET lease_until=now() + make_interval(secs => $3), updated_at=now()
     WHERE id=$1 AND lease_token=$2 AND status='leased'`,
    [job.id, job.lease_token, leaseSeconds],
  );
  return r.rowCount === 1;
}

export async function complete(pool, job, outcome, report) {
  const r = await pool.query(
    `UPDATE consent_qa.jobs SET status='done', outcome=$3, report=$4, last_error=NULL,
       lease_owner=NULL, lease_token=NULL, lease_until=NULL, updated_at=now()
     WHERE id=$1 AND lease_token=$2 AND status='leased'`,
    [job.id, job.lease_token, outcome, report],
  );
  return r.rowCount === 1; // false => lease lost; result discarded
}

export async function fail(pool, job, error, { backoffSeconds = 30 } = {}) {
  const r = await pool.query(
    `UPDATE consent_qa.jobs SET
       status = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'queued' END,
       outcome = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE NULL END,
       run_after = now() + make_interval(secs => $4 * power(2, attempts - 1)),
       last_error=$3, lease_owner=NULL, lease_token=NULL, lease_until=NULL, updated_at=now()
     WHERE id=$1 AND lease_token=$2 AND status='leased' RETURNING status`,
    [job.id, job.lease_token, String(error).slice(0, 300), backoffSeconds],
  );
  return r.rows[0]?.status ?? null;
}

export async function stats(pool) {
  const r = await pool.query(`SELECT status, count(*)::int AS n FROM consent_qa.jobs GROUP BY status ORDER BY status`);
  return Object.fromEntries(r.rows.map((x) => [x.status, x.n]));
}
