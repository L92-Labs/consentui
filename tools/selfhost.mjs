#!/usr/bin/env node
// Self-hosted SQLite backup, verification and restore for the Node dashboard.
//
//   selfhost.mjs backup  --db /data/consentui.sqlite        > snapshot.sqlite
//   selfhost.mjs verify  [--sha256 HEX]                      < snapshot.sqlite
//   selfhost.mjs restore --db /data/consentui.sqlite [--replace] [--sha256 HEX] < snapshot.sqlite
//
// Snapshots go to stdout and are read from stdin so the operator's shell owns
// the file, its permissions and any encryption. Reports go to stderr (backup)
// or stdout (verify, restore) as one JSON line with counts only: no keys,
// origins, payloads or other customer data are printed.
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { backup, DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";

// Core tables every restorable dashboard database has had since 0.9. Newer
// objects are created by the server's idempotent migrations on startup.
export const REQUIRED_TABLES = [
  "workspaces",
  "projects",
  "history",
  "receipts",
  "audits",
];
const HEADER = Buffer.from("SQLite format 3\0", "latin1");

function sqliteHeader(path) {
  const fd = openSync(path, "r");
  try {
    const head = Buffer.alloc(HEADER.length);
    return readSync(fd, head, 0, head.length, 0) === head.length &&
      head.equals(HEADER);
  } finally {
    closeSync(fd);
  }
}

async function digest(path) {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  return { sha256: hash.digest("hex"), bytes };
}

function syncFile(path) {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function syncDir(path) {
  try {
    syncFile(path);
  } catch {
    // Some filesystems refuse directory fsync. The rename is still atomic.
  }
}

// Structural check of a standalone snapshot. Throws with a short reason.
export async function inspect(path, expected) {
  if (!existsSync(path) || !sqliteHeader(path))
    throw Error("Not a SQLite database");
  const { sha256, bytes } = await digest(path);
  if (expected && expected.toLowerCase() !== sha256)
    throw Error("SHA-256 mismatch");
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
      throw Error("Integrity check failed");
    if (db.prepare("PRAGMA foreign_key_check").get())
      throw Error("Foreign key check failed");
    const names = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map((row) => row.name),
    );
    const missing = REQUIRED_TABLES.filter((name) => !names.has(name));
    if (missing.length) throw Error("Missing tables: " + missing.join(", "));
    // History and receipt writes rely on the positional schema. A database
    // with merely matching table names is not a recoverable dashboard.
    const columns = {
      workspaces: "key_hash id",
      projects: "id owner revision config",
      history: "project revision config",
      receipts: "seq project payload signature created",
      audits: "seq project revision created report",
    };
    for (const [name, expectedColumns] of Object.entries(columns)) {
      const actual = db.prepare("PRAGMA table_info(" + name + ")").all();
      if (actual.map(field => field.name).join(" ") !== expectedColumns)
        throw Error("Unexpected table structure: " + name);
    }
    const count = (table) =>
      db.prepare("SELECT count(*) AS n FROM " + table).get().n;
    return {
      sha256,
      bytes,
      tables: names.size,
      workspaces: count("workspaces"),
      projects: count("projects"),
      receipts: count("receipts"),
    };
  } finally {
    db.close();
  }
}

// Online, consistent copy through the SQLite backup API. The source is opened
// read-only so the job can mount the data volume read-only.
export async function snapshot(source, target) {
  if (!existsSync(source)) throw Error("Database not found");
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    await backup(db, target);
  } finally {
    db.close();
  }
  return inspect(target);
}

// Replace (or create) the live database from a verified snapshot stream.
// Only replace a stopped, checkpointed database. Keep the old inode for rollback.
export async function restore(input, db, { replace = false, sha256 } = {}) {
  const dir = dirname(db);
  const staged = join(dir, "." + basename(db) + ".restore-" + randomUUID());
  try {
    await pipeline(input, createWriteStream(staged, { flags: "wx", mode: 0o600 }));
    syncFile(staged);
    const report = await inspect(staged, sha256);
    const current = lstatSync(db, { throwIfNoEntry: false });
    if (current && !replace)
      throw Error("Database exists. Stop the dashboard and pass --replace");
    if (current && !current.isFile()) throw Error("Expected a regular database file");
    for (const suffix of ["-journal", "-wal", "-shm"]) {
      if (lstatSync(db + suffix, { throwIfNoEntry: false }))
        throw Error("SQLite journal present. Stop writers and complete recovery or checkpoint before restoring.");
    }
    let previous = null;
    if (current) {
      const stamp = new Date().toISOString().replace(/[-:.]/g, "");
      previous = db + ".pre-restore-" + stamp;
      // Hard link first. If linking, syncing or renaming fails, the previous
      // database still occupies the live path. No interval without a DB.
      linkSync(db, previous);
      syncDir(dir);
    }
    renameSync(staged, db);
    syncDir(dir);
    return {
      status: "restored",
      previous: previous && basename(previous),
      ...report,
    };
  } finally {
    rmSync(staged, { force: true });
  }
}

async function stage(input) {
  const dir = mkdtempSync(join(tmpdir(), "consentui-selfhost-"));
  const file = join(dir, "snapshot.sqlite");
  try {
    await pipeline(input, createWriteStream(file, { flags: "wx", mode: 0o600 }));
    return { dir, file };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

export async function main(argv = process.argv.slice(2), io = process) {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      db: { type: "string", default: "/data/consentui.sqlite" },
      sha256: { type: "string" },
      replace: { type: "boolean", default: false },
    },
  });
  const [command] = positionals;
  if (values.sha256 && !/^[a-f0-9]{64}$/i.test(values.sha256))
    throw Error("--sha256 expects 64 hex characters");
  if (command === "backup" && io.stdout.isTTY)
    throw Error("Redirect stdout to a file");
  if ((command === "verify" || command === "restore") && io.stdin.isTTY)
    throw Error("Pipe a snapshot on stdin");
  if (command === "backup") {
    const dir = mkdtempSync(join(tmpdir(), "consentui-selfhost-"));
    try {
      const file = join(dir, "snapshot.sqlite");
      const report = await snapshot(values.db, file);
      await pipeline(createReadStream(file), io.stdout);
      io.stderr.write(JSON.stringify({ status: "backed-up", ...report }) + "\n");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return;
  }
  if (command === "verify") {
    const { dir, file } = await stage(io.stdin);
    try {
      const report = await inspect(file, values.sha256);
      io.stdout.write(JSON.stringify({ status: "verified", ...report }) + "\n");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return;
  }
  if (command === "restore") {
    const report = await restore(io.stdin, values.db, values);
    io.stdout.write(JSON.stringify(report) + "\n");
    return;
  }
  throw Error("Usage: selfhost.mjs backup|verify|restore [--db PATH] [--sha256 HEX] [--replace]");
}

if (import.meta.main)
  main().catch((error) => {
    // Messages are fixed strings from this file or SQLite; no data is echoed.
    process.stderr.write(
      JSON.stringify({ status: "failed", error: error.message }) + "\n",
    );
    process.exitCode = 1;
  });
