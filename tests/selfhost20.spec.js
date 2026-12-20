import { test, expect } from "@playwright/test";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { local } from "../server/local.mjs";
import { scanner } from "../server/check-node.mjs";
import { inspect, REQUIRED_TABLES } from "../tools/selfhost.mjs";

const root = new URL("..", import.meta.url).pathname;
const tool = join(root, "tools/selfhost.mjs");
const docker = spawnSync("docker", ["compose", "version"], { encoding: "utf8" });
const fixture = {
  format: "consentui-config-1",
  projects: [
    {
      name: "Selfhost fixture",
      origin: "https://selfhost.invalid",
      privacyUrl: "https://selfhost.invalid/privacy",
      vendors: "None",
      locale: "auto",
      position: "left",
      theme: "auto",
      purposes: ["analytics"],
      expiresInDays: 30,
    },
  ],
};

let dir;
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "consentui-selfhost20-"));
});
test.afterEach(() => rmSync(dir, { recursive: true, force: true }));

// Rendered compose model, with the dashboard env file pointed at a throwaway
// file so no real secret is read.
function model() {
  const env = join(dir, "dashboard.env");
  writeFileSync(env, "WORKSPACE_KEY=" + "a".repeat(64) + "\nSIGNING_KEY=" + "b".repeat(40) + "\n");
  const out = spawnSync(
    "docker",
    ["compose", "--profile", "ops", "config", "--format", "json"],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        CONSENTUI_ENV_FILE: env,
        CHECKER_ENV_FILE: join(dir, "absent.env"),
      },
    },
  );
  expect(out.status, out.stderr).toBe(0);
  return JSON.parse(out.stdout);
}

function run(args, { input, env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: root,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
    });
    const out = [],
      err = [];
    child.stdout.on("data", (c) => out.push(c));
    child.stderr.on("data", (c) => err.push(c));
    child.on("close", (code) =>
      resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString() }),
    );
    child.stdin.end(input);
  });
}

const listen = (server) =>
  new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", () => resolve(server.address().port)),
  );
const close = (server) => new Promise((resolve) => server.close(resolve));

function keys() {
  return {
    WORKSPACE_KEY: randomBytes(32).toString("hex"),
    SIGNING_KEY: randomBytes(32).toString("hex"),
  };
}

async function withDashboard(env, task) {
  const server = local(env);
  const port = await listen(server);
  const call = async (route, body) => {
    const r = await fetch("http://127.0.0.1:" + port + "/api/" + route, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + env.WORKSPACE_KEY, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    expect(r.ok, route + " " + r.status).toBe(true);
    return r.json();
  };
  try {
    return await task(call, port);
  } finally {
    await close(server);
  }
}

test.describe("compose model", () => {
  test.skip(docker.status !== 0, "docker compose unavailable");

  test("every service is hardened, non-root and loopback-bound", () => {
    const { services, volumes } = model();
    expect(Object.keys(services).sort()).toEqual(["backup", "checker", "dashboard", "restore", "verify"]);
    for (const [name, s] of Object.entries(services)) {
      expect(s.read_only, name).toBe(true);
      expect(s.cap_drop, name).toEqual(["ALL"]);
      expect(s.cap_add, name).toBeUndefined();
      expect(s.privileged, name).toBeFalsy();
      expect(s.security_opt, name).toContain("no-new-privileges:true");
      expect(s.user, name).toBe("node");
      expect(s.init, name).toBe(true);
      expect(s.tmpfs?.[0], name).toMatch(/^\/tmp:size=.+noexec,nosuid,nodev$/);
      for (const p of s.ports || []) expect(p.host_ip, name).toBe("127.0.0.1");
    }
    expect(volumes).toHaveProperty("consentui-data");
    expect(services.dashboard.volumes).toEqual([
      expect.objectContaining({ type: "volume", source: "consentui-data", target: "/data" }),
    ]);
    expect(services.dashboard.environment.DB_PATH).toBe("/data/consentui.sqlite");
  });

  test("checker is independent of the dashboard and its secrets", () => {
    const { services } = model();
    const { checker, dashboard } = services;
    expect(checker.depends_on).toBeUndefined();
    expect(dashboard.depends_on).toBeUndefined();
    expect(checker.volumes).toBeUndefined();
    expect(Object.keys(checker.networks)).toEqual(["checker"]);
    expect(Object.keys(dashboard.networks)).toEqual(["dashboard"]);
    for (const secret of ["WORKSPACE_KEY", "SIGNING_KEY", "DB_PATH", "POLAR_TOKEN"])
      expect(checker.environment).not.toHaveProperty(secret);
    expect(checker.environment.CHECK_PUBLIC_URL).toBe("http://localhost:8080");
    expect(checker.environment.CHECK_DAILY_LIMIT).toBe("40");
    // `config` inlines env files: the dashboard file reaches only the
    // dashboard, and the absent optional checker file is not an error.
    expect(dashboard.environment.WORKSPACE_KEY).toBe("a".repeat(64));
    expect(checker.env_file).toBeUndefined();
    for (const s of [checker, dashboard]) {
      expect(s.healthcheck.test.slice(0, 3)).toEqual(["CMD", "node", "-e"]);
      expect(s.restart).toBe("unless-stopped");
      expect(s.mem_limit).toBeTruthy();
      expect(s.pids_limit).toBeGreaterThan(0);
    }
  });

  test("ops jobs have no network, never pull and mount data minimally", () => {
    const { services } = model();
    for (const name of ["backup", "verify", "restore"]) {
      const s = services[name];
      expect(s.profiles).toEqual(["ops"]);
      expect(s.network_mode).toBe("none");
      expect(s.pull_policy).toBe("never");
      expect(s.ports).toBeUndefined();
      expect(s.volumes).toContainEqual(
        expect.objectContaining({ target: "/opt/selfhost/selfhost.mjs", read_only: true }),
      );
    }
    const data = (name) => services[name].volumes?.find((v) => v.target === "/data");
    expect(data("backup").read_only).toBe(true);
    expect(data("restore").read_only).toBeFalsy();
    expect(data("verify")).toBeUndefined();
  });

  test("dashboard readiness probe passes only on a ready server", async () => {
    const probe = model().services.dashboard.healthcheck.test[3];
    const env = { ...keys(), DB_PATH: join(dir, "live.sqlite") };
    await withDashboard(env, async (_call, port) => {
      expect((await run(["-e", probe], { env: { PORT: String(port) } })).code).toBe(0);
    });
    const down = createServer((_req, res) =>
      res.writeHead(503, { "content-type": "application/json" }).end('{"status":"unavailable"}'),
    );
    const port = await listen(down);
    try {
      expect((await run(["-e", probe], { env: { PORT: String(port) } })).code).toBe(1);
    } finally {
      await close(down);
    }
    expect((await run(["-e", probe], { env: { PORT: "1" } })).code).toBe(1);
  });

  test("checker readiness probe needs liveness, a valid config and Chromium", async () => {
    const probe = model().services.checker.healthcheck.test[3];
    const browsers = join(dir, "browsers");
    mkdirSync(join(browsers, "chromium_headless_shell-0"), { recursive: true });
    const empty = join(dir, "empty");
    mkdirSync(empty);
    const check = async (env, browsersPath) => {
      const server = scanner(env);
      const port = await listen(server);
      try {
        return (await run(["-e", probe], { env: { PORT: String(port), PLAYWRIGHT_BROWSERS_PATH: browsersPath } })).code;
      } finally {
        await close(server);
      }
    };
    expect(await check({}, browsers)).toBe(0);
    expect(await check({ TURNSTILE_SITE_KEY: "site-only" }, browsers)).toBe(1);
    expect(await check({}, empty)).toBe(1);
    expect(await check({}, join(dir, "missing"))).toBe(1);
  });
});

test("online backup, verify and restore round-trip a live dashboard", async () => {
  const env = { ...keys(), DB_PATH: join(dir, "source.sqlite") };
  const snapshotFile = join(dir, "snapshot.sqlite");
  const { original, ids } = await withDashboard(env, async (call) => {
    const { ids } = await call("workspace/restore", fixture);
    const original = await call("workspace/backup");
    // Snapshot while the server keeps the database open.
    const out = await run([tool, "backup", "--db", env.DB_PATH]);
    expect(out.code, out.stderr).toBe(0);
    writeFileSync(snapshotFile, out.stdout);
    const report = JSON.parse(out.stderr.trim());
    expect(report).toMatchObject({ status: "backed-up", workspaces: 1, projects: 1, receipts: 0 });
    expect(report.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(report.bytes).toBe(out.stdout.length);
    expect(out.stderr).not.toContain(env.WORKSPACE_KEY);
    expect(out.stderr).not.toContain("selfhost.invalid");
    return { original, ids };
  });
  const snapshot = readFileSync(snapshotFile);
  const { sha256 } = await inspect(snapshotFile);

  const verified = await run([tool, "verify", "--sha256", sha256], { input: snapshot });
  expect(verified.code, verified.stderr).toBe(0);
  expect(JSON.parse(verified.stdout.toString())).toMatchObject({ status: "verified", sha256, projects: 1 });
  const wrong = await run([tool, "verify", "--sha256", "0".repeat(64)], { input: snapshot });
  expect(wrong.code).toBe(1);
  expect(JSON.parse(wrong.stderr)).toEqual({ status: "failed", error: "SHA-256 mismatch" });

  // Fresh volume: restore without --replace.
  const target = join(dir, "data", "consentui.sqlite");
  mkdirSync(join(dir, "data"));
  const first = await run([tool, "restore", "--db", target, "--sha256", sha256], { input: snapshot });
  expect(first.code, first.stderr).toBe(0);
  expect(JSON.parse(first.stdout.toString())).toMatchObject({ status: "restored", previous: null, sha256 });

  // Existing database: refused without --replace, kept for rollback with it.
  const refused = await run([tool, "restore", "--db", target], { input: snapshot });
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain("--replace");
  const replaced = await run([tool, "restore", "--db", target, "--replace"], { input: snapshot });
  expect(replaced.code, replaced.stderr).toBe(0);
  const { previous } = JSON.parse(replaced.stdout.toString());
  expect(previous).toMatch(/^consentui\.sqlite\.pre-restore-\d{8}T\d+Z$/);
  expect(existsSync(join(dir, "data", previous))).toBe(true);
  expect(readdirSync(join(dir, "data")).filter((n) => n.includes(".restore-"))).toEqual([]);

  // The restored database serves the same workspace, history and signatures.
  await withDashboard({ ...env, DB_PATH: target }, async (call) => {
    expect(await call("health")).toMatchObject({ status: "ready" });
    expect(await call("workspace/backup")).toEqual(original);
    expect((await call("projects/" + ids[0] + "/receipts")).length).toBe(0);
  });
});

test("restore rejects bad input and leaves the live database untouched", async () => {
  const target = join(dir, "consentui.sqlite");
  writeFileSync(target, "live");
  for (const input of [Buffer.alloc(0), randomBytes(4096), Buffer.from("SQLite format 3\0garbage")]) {
    const out = await run([tool, "restore", "--db", target, "--replace"], { input });
    expect(out.code).toBe(1);
    expect(JSON.parse(out.stderr).status).toBe("failed");
  }
  // A valid SQLite file without the dashboard schema is refused too.
  const other = join(dir, "other.sqlite");
  spawnSync(process.execPath, ["-e", `new (require("node:sqlite").DatabaseSync)(${JSON.stringify(other)}).exec("CREATE TABLE t(x)")`]);
  const foreign = await run([tool, "restore", "--db", target, "--replace"], { input: readFileSync(other) });
  expect(foreign.code).toBe(1);
  expect(JSON.parse(foreign.stderr).error).toBe("Missing tables: " + REQUIRED_TABLES.join(", "));
  expect(readFileSync(target, "utf8")).toBe("live");
  expect(readdirSync(dir).sort()).toEqual(["consentui.sqlite", "other.sqlite"]);
});

test("CLI refuses unsafe invocations", async () => {
  expect((await run([tool, "backup", "--db", join(dir, "none.sqlite")])).code).toBe(1);
  expect(JSON.parse((await run([tool, "verify", "--sha256", "xyz"], { input: "" })).stderr).error).toMatch(/64 hex/);
  expect(JSON.parse((await run([tool, "nope"])).stderr).error).toMatch(/^Usage/);
});
