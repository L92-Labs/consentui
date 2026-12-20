// Standalone operator job. The dashboard never needs a PostgreSQL credential.
import { createHash, createHmac } from "node:crypto";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { Client } from "pg";

class MirrorError extends Error {}
function requireValid(ok, message) {
  if (!ok) throw new MirrorError(message);
}

const schema = `
  CREATE SCHEMA consentui_mirror;
  CREATE TABLE consentui_mirror.receipts (
    seq bigint PRIMARY KEY CHECK (seq > 0),
    project text NOT NULL,
    decision text NOT NULL,
    payload text NOT NULL,
    signature text NOT NULL,
    created bigint NOT NULL,
    UNIQUE (project, decision)
  );
  CREATE TABLE consentui_mirror.manifest (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    mac text NOT NULL
  )`;

// Hash original text, never a reserialized JSON object. The signed ordered
// inventory also detects omissions and changes to unsigned SQLite sequences.
function inventory(secret) {
  const mac = createHmac("sha256", secret).update("consentui-receipt-mirror-v1\n");
  let count = 0;
  return {
    add(row) {
      const { seq, project, payload, signature, created } = row;
      requireValid(
        Number.isSafeInteger(seq) &&
          seq > 0 &&
          Number.isSafeInteger(created) &&
          createHmac("sha256", secret).update(payload).digest("hex") === signature,
        "Invalid receipt signature or sequence",
      );
      const data = JSON.parse(payload);
      requireValid(
        typeof data.id === "string" &&
          data.id.length > 0 &&
          data.project === project &&
          data.created === created &&
          (!Object.hasOwn(row, "decision") || data.id === row.decision),
        "Receipt metadata mismatch",
      );
      mac.update(JSON.stringify([seq, signature]) + "\n");
      count++;
      return data;
    },
    finish: () => ({ count, mac: mac.digest("hex") }),
  };
}

async function scanPostgres(pg, secret, visit) {
  const set = inventory(secret);
  let after = 0;
  for (;;) {
    const { rows } = await pg.query(
      "SELECT * FROM consentui_mirror.receipts WHERE seq > $1 ORDER BY seq LIMIT 500",
      [after],
    );
    for (const row of rows) {
      row.seq = Number(row.seq);
      row.created = Number(row.created);
      const data = set.add(row);
      visit?.(row, data);
      after = row.seq;
    }
    if (rows.length < 500) return set.finish();
  }
}

async function scanSource(pg, path, secret, stage) {
  // Never hold a SQLite read lock across a network round trip.
  const dir = mkdtempSync(join(tmpdir(), "consentui-pg-"));
  const copy = join(dir, "snapshot.sqlite");
  let db;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    db.exec("PRAGMA busy_timeout = 5000");
    await backup(db, copy);
    db.close();
    db = new DatabaseSync(copy, { readOnly: true });
    requireValid(
      db.prepare("PRAGMA integrity_check").get().integrity_check === "ok",
      "SQLite integrity check failed",
    );
    const set = inventory(secret);
    const batch = [];
    async function flush() {
      await pg.query(
        `INSERT INTO incoming
        SELECT * FROM json_to_recordset($1::json) AS r(
          seq bigint, project text, decision text, payload text, signature text, created bigint)`,
        [JSON.stringify(batch)],
      );
      batch.length = 0;
    }
    for (const row of db.prepare("SELECT * FROM receipts ORDER BY seq").iterate()) {
      const data = set.add(row);
      if (stage) {
        batch.push({ ...row, decision: data.id });
        if (batch.length === 500) await flush();
      }
    }
    if (batch.length) await flush();
    return set.finish();
  } finally {
    if (db?.isOpen) db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function sync(pg, path, secret, prune) {
  await pg.query(
    "CREATE TEMP TABLE incoming (LIKE consentui_mirror.receipts INCLUDING INDEXES) ON COMMIT DROP",
  );
  const source = await scanSource(pg, path, secret, true);
  await pg.query("ANALYZE incoming");
  // SQLite can reuse its highest sequence after project deletion or expiry.
  // The same decision must never silently acquire a different signed payload.
  const conflict = await pg.query(`SELECT 1 FROM consentui_mirror.receipts r
    JOIN incoming i USING (project, decision) WHERE i.signature <> r.signature LIMIT 1`);
  requireValid(!conflict.rowCount, "Conflicting decision");
  const removed = await pg.query(`DELETE FROM consentui_mirror.receipts r WHERE NOT EXISTS
    (SELECT 1 FROM incoming i WHERE i.seq=r.seq AND i.signature=r.signature)`);
  requireValid(
    !removed.rowCount || prune,
    "Mirror contains absent rows. Review source before sync --prune",
  );
  const added = await pg.query(`INSERT INTO consentui_mirror.receipts
    SELECT * FROM incoming ON CONFLICT (seq) DO NOTHING`);
  const result = await scanPostgres(pg, secret);
  requireValid(result.mac === source.mac, "Post-write verification failed");
  await pg.query(
    `INSERT INTO consentui_mirror.manifest (mac) VALUES ($1)
    ON CONFLICT (singleton) DO UPDATE SET mac=excluded.mac WHERE consentui_mirror.manifest.mac <> excluded.mac`,
    [source.mac],
  );
  return { receipts: result.count, added: added.rowCount, removed: removed.rowCount };
}

async function restore(pg, path, secret, expected) {
  requireValid(statSync(path).isFile(), "Existing dashboard database required");
  const db = new DatabaseSync(path);
  try {
    db.exec("BEGIN IMMEDIATE");
    const local = inventory(secret);
    for (const row of db.prepare("SELECT * FROM receipts ORDER BY seq").iterate()) local.add(row);
    const lookup =
      db.prepare(`SELECT h.config, coalesce(json_extract(p.config,'$.retentionDays'),180) AS days
      FROM projects p JOIN history h ON p.id=h.project WHERE p.id=? AND h.revision=?`);
    const insert = db.prepare(`INSERT INTO receipts(seq,project,payload,signature,created)
      VALUES(?,?,?,?,?) ON CONFLICT(seq) DO NOTHING`);
    const existing = db.prepare("SELECT * FROM receipts WHERE seq=?");
    const now = Date.now();
    let added = 0,
      expired = 0;
    const result = await scanPostgres(pg, secret, (row, data) => {
      const { seq, project, payload, signature, created } = row;
      const revision = lookup.get(project, data.revision);
      requireValid(
        revision &&
          Number.isInteger(revision.days) &&
          revision.days > 0 &&
          revision.days <= 365 &&
          (!data.noticeHash ||
            createHash("sha256").update(revision.config).digest("hex") === data.noticeHash),
        "Missing or incompatible project history",
      );
      if (created < now - revision.days * 86400000) {
        expired++;
        return;
      }
      added += insert.run(seq, project, payload, signature, created).changes;
      const saved = existing.get(seq);
      requireValid(
        saved?.signature === signature &&
          saved.payload === payload &&
          saved.created === created &&
          saved.project === project,
        "SQLite sequence conflict",
      );
    });
    requireValid(result.mac === expected, "Mirror manifest mismatch");
    requireValid(
      db.prepare("PRAGMA integrity_check").get().integrity_check === "ok",
      "SQLite integrity check failed",
    );
    db.exec("COMMIT");
    return { receipts: result.count, added, expired };
  } finally {
    db.close(); // Rolls back an unfinished transaction, including on a late manifest failure.
  }
}

export async function run(args, env = process.env) {
  const [action, flag] = args;
  const { DB_PATH: path, SIGNING_KEY: secret, CONSENTUI_PG_URL: connectionString } = env;
  requireValid(
    ["sync", "verify", "audit", "restore"].includes(action) &&
      (args.length === 1 || (args.length === 2 && action === "sync" && flag === "--prune")),
    "Usage: receipts.mjs sync [--prune] | verify | audit | restore",
  );
  requireValid(
    /^postgres(ql)?:\/\//.test(connectionString) &&
      secret?.length >= 32 &&
      (action === "audit" || path),
    "Require CONSENTUI_PG_URL, SIGNING_KEY and DB_PATH (except audit)",
  );
  const url = new URL(connectionString);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  requireValid(
    url.hostname &&
      url.pathname.length > 1 &&
      !url.searchParams.has("host") &&
      (local ||
        (url.searchParams.getAll("sslmode").length === 1 &&
          url.searchParams.get("sslmode") === "verify-full")),
    "Specify a database and host. Remote connections require sslmode=verify-full",
  );
  const pg = new Client({
    connectionString,
    connectionTimeoutMillis: 10000,
    lock_timeout: 10000,
    statement_timeout: 120000,
  });
  pg.on("error", () => {}); // The next query rejects. Never log connection details.
  try {
    await pg.connect();
    // Lock before taking a repeatable-read snapshot. Closing this dedicated
    // connection releases the session lock, including on rollback.
    await pg.query("SELECT pg_catalog.pg_advisory_lock(192044, 1)");
    await pg.query(action === "sync" ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await pg.query("SET LOCAL search_path = pg_catalog, pg_temp");
    const fresh = !(await pg.query("SELECT to_regnamespace('consentui_mirror') AS name")).rows[0]
      .name;
    let report;
    if (fresh) {
      requireValid(action === "sync", "Mirror missing. Run sync first");
      await pg.query(schema);
    } else {
      const expected = (await pg.query("SELECT mac FROM consentui_mirror.manifest WHERE singleton"))
        .rows[0]?.mac;
      requireValid(expected, "Missing mirror manifest");
      if (action === "restore") {
        report = await restore(pg, path, secret, expected);
      } else {
        const current = await scanPostgres(pg, secret);
        requireValid(current.mac === expected, "Mirror manifest mismatch");
        if (action === "verify") {
          const source = await scanSource(pg, path, secret, false);
          requireValid(current.mac === source.mac, "SQLite and PostgreSQL differ");
        }
        report = { receipts: current.count };
      }
    }
    if (action === "sync") report = await sync(pg, path, secret, flag === "--prune");
    await pg.query("COMMIT");
    return { action, ...report };
  } finally {
    await pg.end();
  }
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(await run(process.argv.slice(2))));
  } catch (error) {
    console.error(
      error instanceof MirrorError
        ? error.message
        : "Receipt job failed. Check connection, schema, permissions and SQLite constraints.",
    );
    process.exitCode = 1;
  }
}
