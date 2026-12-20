import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { local } from "../server/local.mjs";
import { sign } from "../server/api.mjs";

const sample = {
  format: "consentui-config-1",
  projects: [
    {
      name: "Recovery fixture",
      origin: "https://restore.invalid",
      privacyUrl: "https://restore.invalid/privacy",
      vendors: "None",
      locale: "auto",
      position: "left",
      theme: "auto",
      purposes: ["analytics"],
      expiresInDays: 30,
    },
  ],
};

function readExport(file) {
  if (!file) return sample;
  const stat = statSync(file);
  if (!stat.isFile() || stat.size > 2097152)
    throw Error("Expected a workspace JSON export of at most 2 MiB");
  return JSON.parse(readFileSync(file, "utf8"));
}

export async function drill(file) {
  const data = readExport(file);
  const directory = mkdtempSync(join(tmpdir(), "consentui-drill-"));
  const source = join(directory, "source.sqlite");
  const copy = join(directory, "restored.sqlite");
  const key = randomBytes(32).toString("hex");
  const secret = randomBytes(32).toString("hex");
  const id = randomUUID();
  const started = performance.now();
  // The local server runs the same migrations as a self-hosted installation.
  // No production environment is inherited and no external service is used.
  async function use(path, task) {
    const server = local({
      DB_PATH: path,
      WORKSPACE_KEY: key,
      SIGNING_KEY: secret,
    });
    try {
      await new Promise((resolve, reject) =>
        server.once("error", reject).listen(0, "127.0.0.1", resolve),
      );
      const call = async (route, input) => {
        const response = await fetch(
          "http://127.0.0.1:" + server.address().port + "/api/" + route,
          {
            method: input ? "POST" : "GET",
            redirect: "error",
            signal: AbortSignal.timeout(10000),
            headers: {
              Authorization: "Bearer " + key,
              "Content-Type": "application/json",
            },
            body: input ? JSON.stringify(input) : undefined,
          },
        );
        if (!response.ok)
          throw Error(
            "Drill API failed: " + route + " (" + response.status + ")",
          );
        return response.json();
      };
      if ((await call("health")).status !== "ready")
        throw Error("Service unavailable");
      return await task(call);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }
  try {
    const { ids, snapshot } = await use(source, async (call) => {
      const { ids } = await call("workspace/restore", data);
      const snapshot = await call("workspace/backup");
      if (
        ids.length !== data.projects.length ||
        snapshot.projects.length !== ids.length
      )
        throw Error("Restore count mismatch");
      return { ids, snapshot };
    });
    const db = new DatabaseSync(source);
    try {
      const created = Date.now();
      const payload = JSON.stringify({
        project: ids[0],
        id,
        revision: 1,
        created,
        choice: { analytics: false },
        outcome: "Rejected",
      });
      db.prepare(
        "INSERT INTO receipts(project,payload,signature,created) VALUES (?,?,?,?)",
      ).run(ids[0], payload, await sign(payload, secret), created);
      await backup(db, copy);
    } finally {
      db.close();
    }
    const restored = new DatabaseSync(copy, { readOnly: true });
    try {
      if (
        restored.prepare("PRAGMA integrity_check").get().integrity_check !==
          "ok" ||
        restored.prepare("PRAGMA foreign_key_check").get() ||
        restored
          .prepare(
            "SELECT count(*) AS n FROM projects p JOIN history h ON h.project=p.id AND h.revision=p.revision AND h.config=p.config JOIN workspaces w ON w.id=p.owner",
          )
          .get().n !== ids.length ||
        !restored
          .prepare("SELECT 1 FROM workspaces WHERE key_hash=?")
          .get(createHash("sha256").update(key).digest("hex"))
      )
        throw Error("SQLite integrity or history check failed");
    } finally {
      restored.close();
    }
    await use(copy, async (call) => {
      const records = await call("projects/" + ids[0] + "/receipts");
      if (
        records.length !== 1 ||
        records[0].valid !== true ||
        JSON.parse(records[0].payload).id !== id
      )
        throw Error("Receipt verification failed");
      if (
        JSON.stringify(await call("workspace/backup")) !==
        JSON.stringify(snapshot)
      )
        throw Error("Restored configuration mismatch");
    });
    return {
      status: "passed",
      mode: file ? "offline-config" : "synthetic",
      projects: ids.length,
      verifiedSyntheticReceipts: 1,
      elapsedMs: Math.round(performance.now() - started),
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { export: { type: "string" } } });
    console.log(JSON.stringify(await drill(values.export)));
  } catch {
    console.error(
      "Restore drill failed. Check migrations and workspace export format. No customer data logged.",
    );
    process.exitCode = 1;
  }
}
