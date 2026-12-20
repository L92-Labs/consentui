// Needs a disposable PostgreSQL: QA_TEST_DATABASE_URL (see README). Skips otherwise.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { migrate, enqueueBatch, enqueue, lease, heartbeat, complete, fail, stats } from "../queue.mjs";
import { workOnce, runMatrix } from "../worker.mjs";
import { createLogger, redact } from "../log.mjs";
import { plan } from "../../tools/check-matrix.mjs";

const url = process.env.QA_TEST_DATABASE_URL;
const fake = fileURLToPath(new URL("./fake-matrix.mjs", import.meta.url));
const spec = (o = {}) => ({ approved: true, origin: "https://example.com", runner: "ops-test", paths: ["/"], profiles: [Object.keys(PROFILES)[0]], devices: ["desktop"], ...o });
let PROFILES = {};
let pool;
const lines = [];
const log = createLogger({ write: (l) => lines.push(JSON.parse(l)), endpoint: "" });

before(async () => {
  PROFILES = (await import("../../docs/check-profiles.js")).profiles;
  if (!url) return;
  pool = new pg.Pool({ connectionString: url, max: 6 });
  await pool.query("DROP SCHEMA IF EXISTS consent_qa CASCADE");
  await migrate(pool);
  await migrate(pool); // idempotent
});
after(async () => pool?.end());
const db = { skip: !url && "QA_TEST_DATABASE_URL not set" };
const reset = () => pool.query("TRUNCATE consent_qa.jobs, consent_qa.budgets");

test("rejects unapproved, unattributed or invalid specs", db, async () => {
  await reset();
  await assert.rejects(enqueue(pool, spec({ approved: false }), { approvedBy: "op" }), /approved/);
  await assert.rejects(enqueue(pool, spec(), {}), /approvedBy/);
  await assert.rejects(enqueue(pool, spec({ origin: "http://example.com" }), { approvedBy: "op" }), /HTTPS/);
  await assert.rejects(enqueue(pool, spec({ paths: ["//evil.test"] }), { approvedBy: "op", validatePlan: plan }));
  assert.deepEqual(await stats(pool), {});
});

test("daily budget caps enqueues per origin atomically", db, async () => {
  await reset();
  const r = await Promise.allSettled(Array.from({ length: 6 }, () => enqueue(pool, spec(), { approvedBy: "op", dailyBudget: 4, validatePlan: plan })));
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 4);
  assert.ok(r.filter((x) => x.status === "rejected").every((x) => x.reason.code === "BUDGET_EXCEEDED"));
  assert.equal((await stats(pool)).queued, 4);
});

test("concurrent leases never hand out the same job", db, async () => {
  await reset();
  for (let i = 0; i < 5; i++) await enqueue(pool, spec(), { approvedBy: "op" });
  const got = await Promise.all(Array.from({ length: 8 }, (_, i) => lease(pool, `w${i}`)));
  const ids = got.filter(Boolean).map((j) => j.id);
  assert.equal(ids.length, 5);
  assert.equal(new Set(ids).size, 5);
});

test("expired lease is re-leased and the stale holder is fenced", db, async () => {
  await reset();
  await enqueue(pool, spec(), { approvedBy: "op" });
  const a = await lease(pool, "a", 1);
  await pool.query("UPDATE consent_qa.jobs SET lease_until = now() - interval '1 second'");
  const b = await lease(pool, "b", 60);
  assert.equal(b.id, a.id);
  assert.equal(b.attempts, 2);
  assert.equal(await heartbeat(pool, a), false);
  assert.equal(await complete(pool, a, "observed", {}), false);
  assert.equal(await complete(pool, b, "observed", { runs: [] }), true);
});

test("retries with backoff, then dead after max attempts", db, async () => {
  await reset();
  await enqueue(pool, spec(), { approvedBy: "op", maxAttempts: 2 });
  const j1 = await lease(pool, "w");
  assert.equal(await fail(pool, j1, "x", { backoffSeconds: 60 }), "queued");
  assert.equal(await lease(pool, "w"), null, "backoff delays the retry");
  await pool.query("UPDATE consent_qa.jobs SET run_after = now()");
  const j2 = await lease(pool, "w");
  assert.equal(await fail(pool, j2, "x"), "dead");
  assert.deepEqual(await stats(pool), { dead: 1 });
});

test("worker runs the matrix CLI contract and records outcomes", db, async () => {
  await reset();
  const run = (s, o) => runMatrix(s, { ...o, script: fake });
  process.env.DATABASE_URL_FOR_LEAK_CHECK = "1";
  await enqueue(pool, spec(), { approvedBy: "op" });
  await enqueue(pool, spec({ fake: "partial" }), { approvedBy: "op" });
  await enqueue(pool, spec({ fake: "crash" }), { approvedBy: "op", maxAttempts: 1 });
  const out = [];
  for (let i = 0; i < 3; i++) out.push(await workOnce(pool, { owner: "t", log, run }));
  assert.deepEqual(out.map((o) => o.outcome ?? o.status), ["observed", "incomplete", "dead"]);
  assert.equal(await workOnce(pool, { owner: "t", log, run }), null);
  const rows = (await pool.query("SELECT outcome, report FROM consent_qa.jobs ORDER BY id")).rows;
  assert.equal(rows[0].report.format, "consentui-matrix/1");
  assert.match(lines.find((l) => l.msg === "job failed").error, /boom/);
  assert.ok(lines.every((l) => !JSON.stringify(l).includes("example.com/")), "no full URLs in logs");
});

test("worker child receives no DATABASE_URL", async () => {
  const prev = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgres://u:p@h/db";
  try {
    const r = await runMatrix(spec(), { script: fake });
    assert.equal(r.outcome, "observed");
  } finally {
    if (prev === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = prev;
  }
});

test("redaction strips credentials, tokens and query strings", () => {
  const r = redact({ error: "connect postgres://admin:hunter2@db:5432/x failed; GET https://a.test/p?token=abc Bearer eyJabc", password: "x", nested: { apiKey: "k", spec: { origin: "https://a" } } });
  const s = JSON.stringify(r);
  for (const bad of ["hunter2", "token=abc", "eyJabc", "\"x\"", "\"k\""]) assert.ok(!s.includes(bad), bad);
  assert.equal(r.nested.spec, "[REDACTED]");
});

test("OTLP HTTP export posts redacted OTLP/JSON logs", async () => {
  const calls = [];
  const l = createLogger({ write: () => {}, endpoint: "http://collector/v1/logs", headers: { authorization: "x" }, fetchImpl: async (u, o) => calls.push({ u, o }) });
  l.info("job done", { job_id: 7, token: "secret" });
  await l.flush();
  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].o.body);
  const rec = body.resourceLogs[0].scopeLogs[0].logRecords[0];
  assert.equal(rec.body.stringValue, "job done");
  assert.ok(!calls[0].o.body.includes("secret"));
  const fails = createLogger({ write: (x) => calls.push(x), endpoint: "http://x/v1/logs", fetchImpl: async () => { throw Error("down"); } });
  fails.info("m"); await fails.flush();
  assert.match(calls.at(-1), /otlp export failed/);
});

test("agency batch requires approval for every site and rolls back on budget limits", db, async () => {
  await reset();
  const { queuePlan } = await import("../../public/agency-alpha3.js");
  const batch = queuePlan([{origin:"https://alpha.example.com"}, {origin:"https://shop.example.com"}]);
  const options = {approvedBy:"operator", validatePlan:plan, dailyBudget:1};
  batch[0].approved = true;
  await assert.rejects(enqueueBatch(pool, batch, options), /approved/);
  batch[1].approved = true;
  await enqueue(pool, batch[1], options);
  await assert.rejects(enqueueBatch(pool, batch, options), /budget/);
  assert.equal((await pool.query("SELECT * FROM consent_qa.jobs")).rowCount, 1);
  await reset();
  assert.equal((await enqueueBatch(pool, batch, options)).length, 2);
});
