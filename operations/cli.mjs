#!/usr/bin/env node
// Operator CLI. No HTTP listener: workers only make outbound connections.
import { readFile } from "node:fs/promises";
import pg from "pg";
import { migrate, enqueueBatch, stats, reap } from "./queue.mjs";
import { workLoop } from "./worker.mjs";
import { createLogger } from "./log.mjs";

const [cmd, ...args] = process.argv.slice(2);
const log = createLogger();
const num = (v, d) => (v === undefined || v === "" ? d : Number(v));
if (!process.env.DATABASE_URL) { log.error("DATABASE_URL is required"); process.exit(64); }
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: num(process.env.QA_POOL_MAX, 4) });
pool.on("error", (e) => log.error("pool error", { error: e.message }));

try {
  if (cmd === "migrate") {
    await migrate(pool); log.info("migrated");
  } else if (cmd === "enqueue") {
    const [file] = args;
    const approvedBy = process.env.QA_APPROVED_BY;
    if (!file) throw Error("Usage: cli.mjs enqueue plan.json (QA_APPROVED_BY=<operator>)");
    const spec = JSON.parse(await readFile(file, "utf8"));
    const { plan } = await import("../tools/check-matrix.mjs");
    const ids = await enqueueBatch(pool, Array.isArray(spec) ? spec : [spec], {
      approvedBy, validatePlan: plan,
      dailyBudget: num(process.env.QA_DAILY_BUDGET, 20),
      maxAttempts: num(process.env.QA_MAX_ATTEMPTS, 3),
    });
    log.info("enqueued", { job_ids: ids });
  } else if (cmd === "worker") {
    const ac = new AbortController();
    for (const s of ["SIGTERM", "SIGINT"]) process.once(s, () => ac.abort());
    await workLoop(pool, {
      log, signal: ac.signal,
      leaseSeconds: num(process.env.QA_LEASE_SECONDS, 300),
      backoffSeconds: num(process.env.QA_BACKOFF_SECONDS, 30),
      idleMs: num(process.env.QA_IDLE_MS, 5000),
    });
  } else if (cmd === "status") {
    await reap(pool); log.info("queue status", { counts: await stats(pool) });
  } else {
    throw Error("Usage: cli.mjs migrate|enqueue <plan.json>|worker|status");
  }
} catch (e) {
  log.error(e.message, { code: e.code });
  process.exitCode = 1;
} finally {
  await log.flush();
  await pool.end();
}
