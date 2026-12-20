// Integration test. Always provision a private temporary local database.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "pg";
import { sign } from "../api.mjs";
import { primary } from "./primary.mjs";
import { openPool, purge } from "./database.mjs";

const key = () => randomBytes(32).toString("hex");
const password = key();
const docker = (...args) =>
  execFileSync("docker", ["--context", "default", ...args], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, POSTGRES_PASSWORD: password },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
assert.match(
  docker("context", "inspect", "default", "--format", "{{.Endpoints.docker.Host}}"),
  /^unix:/,
);
const env = { WORKSPACE_KEY: key(), SIGNING_KEY: key() };
const origin = "https://shop.example";
let container, admin, server, url, pool;
async function start() {
  server = await primary(env);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = "http://127.0.0.1:" + server.address().port;
}
async function stop() {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
}
async function call(route, method = "GET", body, expected = 200, options = {}) {
  const headers = { origin, "Content-Type": "application/json" };
  if (!route.startsWith("public/")) headers.Authorization = "Bearer " + env.WORKSPACE_KEY;
  const response = await fetch(url + "/api/" + route, {
    method,
    headers: { ...headers, ...options },
    body: JSON.stringify(body),
  });
  const result = response.status === 204 ? null : await response.json();
  assert.ok(
    [expected].flat().includes(response.status),
    method + " " + route + " returned " + response.status + " expected " + expected,
  );
  return result;
}
try {
  container = docker(
    "run",
    "--rm",
    "-d",
    "-e",
    "POSTGRES_PASSWORD",
    "-p",
    "127.0.0.1::5432",
    "--tmpfs",
    "/var/lib/postgresql/data",
    "postgres:16-alpine",
  );
  const address = docker("port", container, "5432/tcp");
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      docker("exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres");
      break;
    } catch {
      await delay(250);
    }
  }
  admin = new Client({
    connectionString:
      "postgresql://postgres:" + password + "@" + address + "/postgres?sslmode=disable",
  });
  await admin.connect();
  const login = key();
  await admin.query("CREATE ROLE app LOGIN PASSWORD '" + login + "'");
  await admin.query("GRANT CREATE ON DATABASE postgres TO app");
  env.PGPASSWORD = login;
  env.CONSENTUI_PRIMARY_URL = "postgresql://app@" + address + "/postgres?sslmode=disable";
  await assert.rejects(
    primary({ ...env, CONSENTUI_PRIMARY_URL: "postgresql://app@example.invalid/db" }),
    /verify-full/,
  );
  await start();
  await admin.query("REVOKE CREATE ON DATABASE postgres FROM app");
  assert.equal((await call("health")).storage, "postgresql");
  for (const asset of [
    "consent.js",
    "client.js",
    "visitor.js",
    "center.js",
    "tags.js",
    "style.css",
  ]) {
    const response = await fetch(url + "/" + asset);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.ok((await response.text()).length);
  }
  await call("agency", "GET", undefined, 404);
  await call("projects", "GET", undefined, 401, { Authorization: "Bearer " + key() });
  await call("projects", "GET", undefined, 403, { "X-ConsentUI-Workspace": "other" });
  assert.equal((await call("workspace")).role, "owner");
  const input = {
    name: "L'été ? $1",
    origin,
    privacyUrl: origin + "/privacy",
    vendors: "None",
    locale: "en",
    position: "left",
    theme: "auto",
    purposes: ["analytics"],
    expiresInDays: 30,
    retentionDays: 2,
    reportFunnel: true,
    experiment: true,
  };
  const { id, config } = await call("projects", "POST", input, 201);
  const project = "projects/" + id;
  const pub = "public/" + id;
  await call(pub, "GET", undefined, 403, { origin: "https://other.example" });
  await call(pub, "OPTIONS", undefined, 204);
  const { policyVersion } = await call(pub);
  const decision = {
    decisionId: randomUUID(),
    policyVersion,
    gpc: false,
    variant: "panel",
    choice: { analytics: true, replay: false, marketing: false, preferences: false },
  };
  const writes = await Promise.all(
    Array.from({ length: 6 }, () => call(pub, "POST", decision, [200, 201])),
  );
  for (const row of writes) assert.deepEqual(row, writes[0]);
  const { payload, signature } = writes[0];
  assert.equal(await sign(payload, env.SIGNING_KEY), signature);
  const refusal = { ...decision, choice: { ...decision.choice, analytics: false } };
  await call(pub, "POST", refusal, 409);
  await call(pub, "POST", { ...refusal, decisionId: randomUUID(), withdrew: true }, 201);
  const rows = await call(project + "/receipts");
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.valid && Number.isSafeInteger(row.seq)));
  assert.deepEqual(await call(project + "/receipts?before=" + rows[0].seq), [rows[1]]);
  const stored = (await admin.query("SELECT * FROM consentui_native.receipts ORDER BY seq")).rows;
  assert.equal(stored[0].payload, payload);
  assert.equal(stored[0].decision, decision.decisionId);
  assert.equal(stored[1].project, id);
  await admin.query("UPDATE consentui_native.receipts SET signature='bad' WHERE seq=$1", [
    stored[0].seq,
  ]);
  await call(pub, "POST", decision, 409);
  assert.equal((await call(project + "/status")).invalid, 1);
  await admin.query("UPDATE consentui_native.receipts SET signature=$1 WHERE seq=$2", [
    signature,
    stored[0].seq,
  ]);
  const [{ config: raw, noticeHash }] = await call(project + "/history");
  assert.equal(createHash("sha256").update(raw).digest("hex"), noticeHash);
  assert.equal(JSON.parse(payload).noticeHash, noticeHash);

  const shown = { noticeEvent: "shown", variant: "panel", policyVersion };
  await call(pub, "POST", shown);
  await admin.query(
    "ALTER TABLE consentui_native.variant_counts ADD CONSTRAINT fail CHECK (shown < 2)",
  );
  await call(pub, "POST", shown, 503);
  await admin.query("ALTER TABLE consentui_native.variant_counts DROP CONSTRAINT fail");
  await call(pub, "POST", { ...shown, noticeEvent: "answered", answer: "granted" });
  const status = await call(project + "/status");
  assert.deepEqual(status.insights.funnel, { shown: 1, answered: 1 });
  assert.ok(status.granted && status.denied);
  const monitor = await call(project + "/monitor-key");
  await call("monitor/" + id, "POST", { origin, unavailable: true }, 201, {
    Authorization: "Bearer " + monitor.key,
  });
  const overview = (await call("overview"))[0];
  assert.equal(overview.total, 2);
  assert.equal(overview.granted, 1);
  assert.equal(overview.latestAudit.state, "unavailable");
  const complete = ["initial", "reject", "accept", "withdraw"].map((scenario) => ({
    scenario,
    complete: true,
    matches: [],
  }));
  await call("monitor/" + id, "POST", { origin, results: complete }, 201, {
    Authorization: "Bearer " + monitor.key,
  });
  const insights = await call("insights");
  assert.equal(insights.history[0].variants[0].granted, 1);
  assert.match(insights.history[0].published, /^\d{4}-\d\d-\d\d$/);
  assert.deepEqual(
    insights.groups.find((row) => row.dimension === "Language"),
    {
      project: id,
      revision: 1,
      dimension: "Language",
      label: "en",
      total: 2,
      granted: 1,
      accepted: 1,
      withdrawals: 1,
    },
  );

  const edit = { revision: 1, config: { ...config, theme: "dark" }, updated: null };
  const saved = await call(project + "/draft", "PUT", edit);
  assert.ok(Number.isSafeInteger(saved.updated));
  await call(project + "/draft", "PUT", edit, 409);
  await stop();
  await assert.rejects(primary({ ...env, WORKSPACE_KEY: key() }), /schema or keys/);
  await assert.rejects(primary({ ...env, SIGNING_KEY: key() }), /schema or keys/);
  await start();
  assert.deepEqual((await call("projects"))[0].config, config);
  assert.deepEqual(await call(project + "/receipts"), rows);
  assert.equal((await call(project + "/draft")).updated, saved.updated);
  const publish = { ...edit.config, revision: 1 };
  await admin.query(
    "ALTER TABLE consentui_native.history ADD CONSTRAINT fail CHECK (revision < 2)",
  );
  await call(project, "PUT", publish, 503);
  assert.equal((await call(pub)).policyVersion, policyVersion);
  assert.equal((await call(project + "/draft")).updated, saved.updated);
  await admin.query("ALTER TABLE consentui_native.history DROP CONSTRAINT fail");
  const publications = await Promise.all(
    [0, 1].map(() => call(project, "PUT", publish, [200, 409])),
  );
  assert.equal(publications.filter((row) => row.revision === 2).length, 1);
  await call(project, "PUT", publish, 409);
  await call(pub, "POST", decision, 409);
  assert.equal((await call(pub)).theme, "dark");
  assert.equal(await call(project + "/draft"), null);
  assert.equal((await call(project + "/history")).length, 2);
  assert.equal((await call(project + "/status")).insights.funnel, null);
  assert.ok((await call("workspace/audit")).some((event) => event.status === 409));
  const backup = await call("workspace/backup");
  await call("workspace/restore", "POST", backup, 201);
  assert.equal((await call("projects")).length, 2);
  await stop();
  docker(
    "exec",
    container,
    "sh",
    "-ec",
    `
    pg_dump -U postgres -Fc -n consentui_native -f /tmp/primary.dump postgres
    createdb -U postgres -O app recovered
    pg_restore -U postgres --role=app --no-owner --exit-on-error -d recovered /tmp/primary.dump
  `,
  );
  env.CONSENTUI_PRIMARY_URL = env.CONSENTUI_PRIMARY_URL.replace("/postgres?", "/recovered?");
  await start();
  assert.deepEqual(await call(project + "/receipts"), rows);
  assert.equal((await call(pub)).theme, "dark");
  assert.equal((await call(project + "/history")).length, 2);
  pool = openPool(env);
  assert.equal((await purge(pool, Date.now() + 86400000)).rowCount, 0);
  assert.equal((await purge(pool, Date.now() + 3 * 86400000)).rowCount, 2);
  assert.deepEqual(await call(project + "/receipts"), []);
  await pool.query("ALTER TABLE consentui_native.projects DISABLE TRIGGER publication");
  await call("health", "GET", undefined, 503);
  console.log(
    "PASS PostgreSQL 16 primary HTTP, bearer, CORS, settings, drafts, restart, history, signed receipts, tampering, concurrent retries and publication, metrics and history rollback, audit, monitoring, insights, config restore, pg_dump/pg_restore, retention, readiness",
  );
} finally {
  try {
    await stop();
    await pool?.end();
    await admin?.end();
  } finally {
    if (container) docker("rm", "-f", "-v", container);
  }
}
