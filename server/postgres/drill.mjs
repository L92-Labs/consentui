// Explicit integration drill. Never uses an operator's database or credentials.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "pg";
import { local } from "../local.mjs";
import { sign } from "../api.mjs";
import { run } from "./receipts.mjs";

const password = randomBytes(24).toString("hex");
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
const dir = mkdtempSync(join(tmpdir(), "consentui-pg-test-"));
const source = join(dir, "live.sqlite");
const target = join(dir, "restore.sqlite");
const keys = {
  WORKSPACE_KEY: randomBytes(32).toString("hex"),
  SIGNING_KEY: randomBytes(32).toString("hex"),
};
const origin = "https://shop.example";
async function dashboard(path, task) {
  const server = local({ ...keys, DB_PATH: path });
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  try {
    await task(async (route, body) => {
      const res = await fetch("http://127.0.0.1:" + server.address().port + "/api/" + route, {
        method: body ? "POST" : "GET",
        headers: {
          origin,
          Authorization: "Bearer " + keys.WORKSPACE_KEY,
          "Content-Type": "application/json",
        },
        body: body && JSON.stringify(body),
      });
      assert.ok(res.ok, route + " " + res.status);
      return res.json();
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
let container, pg, db, restored;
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
  const url = "postgresql://postgres:" + password + "@" + address + "/postgres?sslmode=disable";
  for (let i = 0; i < 80; i++) {
    try {
      docker("exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres");
      break;
    } catch {
      await delay(250);
    }
  }
  pg = new Client({ connectionString: url });
  await pg.connect();
  // The operator runs as a dedicated login, never the bootstrap superuser.
  const operator = randomBytes(24).toString("hex");
  await pg.query("CREATE ROLE mirror LOGIN PASSWORD '" + operator + "'");
  await pg.query("GRANT CREATE ON DATABASE postgres TO mirror");
  const env = {
    SIGNING_KEY: keys.SIGNING_KEY,
    DB_PATH: source,
    CONSENTUI_PG_URL:
      "postgresql://mirror:" + operator + "@" + address + "/postgres?sslmode=disable",
  };
  const cli = (action, config) =>
    spawnSync(process.execPath, [fileURLToPath(new URL("receipts.mjs", import.meta.url)), action], {
      encoding: "utf8",
      env: config,
    });
  const job = (...args) => run(args, env);
  await assert.rejects(
    run(["sync"], { ...env, CONSENTUI_PG_URL: "postgresql://example.invalid/db" }),
    /verify-full/,
  );
  await assert.rejects(job("audit"), /missing/);
  const recover = () => run(["restore"], { ...env, DB_PATH: target });
  let id, first;
  await dashboard(source, async (call) => {
    ({ id } = await call("projects", {
      name: "Postgres drill",
      origin,
      privacyUrl: origin + "/privacy",
      vendors: "None",
      locale: "en",
      position: "left",
      theme: "auto",
      purposes: ["analytics"],
      expiresInDays: 30,
    }));
    db = new DatabaseSync(source);
    await backup(db, target);
    const route = "public/" + id;
    const { policyVersion } = await call(route);
    first = await call(route, {
      policyVersion,
      choice: { analytics: true, replay: false, marketing: false, preferences: false },
      gpc: false,
    });
    assert.equal((await job("sync")).added, 1);
    await pg.query("REVOKE CREATE ON DATABASE postgres FROM mirror");
    assert.equal((await job("sync")).added, 0);
    assert.equal((await job("verify")).receipts, 1);
  });
  const audit = cli("audit", {
    SIGNING_KEY: keys.SIGNING_KEY,
    CONSENTUI_PG_URL: env.CONSENTUI_PG_URL,
  });
  assert.equal(audit.status, 0);
  assert.deepEqual(JSON.parse(audit.stdout), { action: "audit", receipts: 1 });
  const invalid = cli("verify", { ...env, SIGNING_KEY: password });
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, "");
  assert.match(invalid.stderr, /signature/);
  for (const value of [password, operator, keys.SIGNING_KEY, first.payload]) {
    assert.ok(!invalid.stderr.includes(value));
  }
  assert.equal((await recover()).added, 1);
  assert.equal((await recover()).added, 0);
  await dashboard(target, async (call) => {
    const [receipt] = await call("projects/" + id + "/receipts");
    assert.equal(receipt.valid, true);
    assert.equal(receipt.payload, first.payload);
    assert.equal(receipt.signature, first.signature);
  });
  await assert.rejects(run(["audit"], { ...env, SIGNING_KEY: password }), /signature/);
  const insert = db.prepare(
    "INSERT INTO receipts(project,payload,signature,created) VALUES(?,?,?,?)",
  );
  const extra = async (created) => {
    const payload = JSON.stringify({
      ...JSON.parse(first.payload),
      id: randomUUID(),
      created,
      note: "L'été \\ $1",
    });
    insert.run(id, payload, await sign(payload, keys.SIGNING_KEY), created);
  };
  for (let i = 0; i < 500; i++) await extra(Date.now());
  await extra(Date.now() - 200 * 86400000);
  await assert.rejects(job("verify"), /differ/);
  const concurrent = await Promise.all([job("sync"), job("sync")]);
  assert.deepEqual(concurrent.map((r) => r.added).sort(), [0, 501]);
  assert.equal((await job("audit")).receipts, 502);
  // Round-trip a dump to a separate database in this same disposable instance.
  docker(
    "exec",
    container,
    "sh",
    "-ec",
    `
    pg_dump -U postgres -Fc -n consentui_mirror -f /tmp/mirror.dump postgres
    createdb -U postgres recovered
    pg_restore -U postgres -e -d recovered /tmp/mirror.dump
  `,
  );
  assert.equal(
    (
      await run(["verify"], {
        ...env,
        CONSENTUI_PG_URL: env.CONSENTUI_PG_URL.replace("/postgres?", "/recovered?"),
      })
    ).receipts,
    502,
  );
  restored = new DatabaseSync(target);
  const count = () => restored.prepare("SELECT count(*) AS n FROM receipts").get().n;
  await pg.query("UPDATE consentui_mirror.receipts SET seq=555 WHERE seq=501");
  await assert.rejects(recover(), /manifest/);
  assert.equal(count(), 1);
  await pg.query("UPDATE consentui_mirror.receipts SET seq=501 WHERE seq=555");
  await pg.query("UPDATE consentui_mirror.receipts SET created=created+1 WHERE seq=501");
  await assert.rejects(job("sync"), /metadata/);
  await pg.query("UPDATE consentui_mirror.receipts SET created=created-1 WHERE seq=501");
  db.exec("UPDATE receipts SET signature='bad' WHERE seq=502");
  await assert.rejects(job("sync"), /signature/);
  assert.equal((await job("audit")).receipts, 502);
  restored.exec("UPDATE history SET config='{}'");
  await assert.rejects(recover(), /history/);
  restored.exec("UPDATE history SET config=(SELECT config FROM projects LIMIT 1)");
  restored.exec("UPDATE receipts SET seq=4");
  await assert.rejects(recover(), /UNIQUE/);
  assert.equal(count(), 1);
  restored.exec("UPDATE receipts SET seq=1");
  const result = await recover();
  assert.equal(result.added, 500);
  assert.equal(result.expired, 1);
  assert.equal(count(), 501);
  db.exec("DELETE FROM receipts");
  await assert.rejects(job("sync"), /prune/);
  assert.equal((await job("audit")).receipts, 502);
  assert.equal((await job("sync", "--prune")).removed, 502);
  assert.equal((await job("verify")).receipts, 0);
  await assert.rejects(run(["sync"], { ...env, SIGNING_KEY: password }), /manifest/);
  await extra(Date.now());
  assert.equal((await job("sync")).added, 1);
  db.exec("DELETE FROM receipts");
  await extra(Date.now());
  await assert.rejects(job("sync"), /prune/);
  assert.deepEqual(await job("sync", "--prune"), {
    action: "sync",
    receipts: 1,
    added: 1,
    removed: 1,
  });
  assert.equal((await job("verify")).receipts, 1);
  console.log(
    "PASS PostgreSQL 16 live API, restricted role, CLI, concurrent retries, 502 rows, drift, tampering, rollback, pg_dump/pg_restore, SQLite restore, expiry, prune, sequence reuse",
  );
} finally {
  try {
    restored?.close();
    db?.close();
    await pg?.end();
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (container) docker("rm", "-f", "-v", container);
  }
}
