import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool, types } from "pg";

const migration = readFileSync(new URL("./native.sql", import.meta.url), "utf8");
const version = 1;

function safeInteger(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw Error("Unsafe PostgreSQL integer");
  return n;
}

export function openPool(env) {
  const url = new URL(env.CONSENTUI_PRIMARY_URL);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const internal = env.CONSENTUI_COMPOSE_NETWORK === "true" && url.hostname === "postgres";
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    url.pathname.length < 2 ||
    (!local && !internal && url.search !== "?sslmode=verify-full") ||
    !["", "?sslmode=disable", "?sslmode=verify-full"].includes(url.search)
  )
    throw Error("Specify a dedicated database. Remote hosts require sslmode=verify-full");
  if (!url.password && env.PGPASSWORD) url.password = encodeURIComponent(env.PGPASSWORD);
  const pool = new Pool({
    connectionString: url.href,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    lock_timeout: 5000,
    types: {
      getTypeParser(oid, format) {
        return oid === types.builtins.INT8 && format !== "binary"
          ? safeInteger
          : types.getTypeParser(oid, format);
      },
    },
  });
  pool.on("error", () => console.error("PostgreSQL idle connection lost"));
  return pool;
}

export async function transaction(pool, task, { readOnly = false } = {}) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query(readOnly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
    await client.query("SET LOCAL search_path = pg_catalog, consentui_native, pg_temp");
    const result = await task(client);
    // Shared API converts exceptions to responses. Never acknowledge an aborted transaction.
    if ((await client.query("COMMIT")).command !== "COMMIT") throw Error("Transaction aborted");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function checkSchema(client, keys) {
  const { rows } = await client.query(
    `SELECT id FROM workspaces WHERE singleton AND schema_version=$1 AND key_hash=$2
       AND signing_check=$3 AND EXISTS (
         SELECT 1 FROM pg_trigger WHERE tgrelid='projects'::regclass
           AND tgname='publication' AND tgenabled IN ('O','A')
       ) AND EXISTS (
         SELECT 1 FROM pg_trigger WHERE tgrelid='audits'::regclass
           AND tgname='trim_audits' AND tgenabled IN ('O','A')
       )`,
    [version, keys.workspaceHash, keys.signingCheck],
  );
  if (rows.length !== 1) throw Error("Incompatible primary schema or keys");
  await client.query(`SELECT r.seq,r.decision,r.revision,h.config,h.published,d.updated,n.shown,v.answered,a.report,e.status,c.approvals
    FROM receipts r,history h,drafts d,notice_counts n,variant_counts v,audits a,admin_events e,
    project_controls c LIMIT 0`);
}

export async function initialize(pool, keys) {
  await transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(192044,2)");
    const { rows } = await client.query("SELECT to_regnamespace('consentui_native') AS name");
    if (!rows[0].name) {
      await client.query("SET LOCAL search_path = consentui_native, pg_temp");
      await client.query(migration);
      await client.query(
        "INSERT INTO workspaces(key_hash,id,schema_version,signing_check) VALUES($1,$2,$3,$4)",
        [keys.workspaceHash, randomUUID(), version, keys.signingCheck],
      );
    }
    await checkSchema(client, keys);
    const usage = readFileSync(new URL("../assistant.sql", import.meta.url), "utf8");
    await client.query(usage.replace("TABLE IF NOT EXISTS assistant_usage", "TABLE IF NOT EXISTS consentui_native.assistant_usage").replace("micros INTEGER","micros BIGINT"));
  });
}

export function purge(pool, now = Date.now()) {
  return transaction(pool, (client) =>
    client.query(
      `DELETE FROM receipts r USING projects p WHERE r.project=p.id
       AND r.created < $1::bigint - 86400000::bigint *
         coalesce((p.config::json ->> 'retentionDays')::integer,180)`,
      [now],
    ),
  );
}

// Only the routes in primary.mjs reach this adapter. Queries come from the
// shared server, never the request. Bind all data separately from SQL.
const choices = `(payload::jsonb -> 'choice') @> '{"analytics":true}' OR
  (payload::jsonb -> 'choice') @> '{"marketing":true}' OR
  (payload::jsonb -> 'choice') @> '{"replay":true}' OR
  (payload::jsonb -> 'choice') @> '{"preferences":true}'`;

function statement(sql) {
  if (sql.startsWith("INSERT OR IGNORE INTO receipts("))
    return `INSERT INTO receipts(project,payload,signature,created)
      SELECT $1,$2,$3,$4 FROM projects WHERE id=$5 AND revision=$6
      ON CONFLICT(project,decision) DO NOTHING RETURNING seq`;
  if (sql.startsWith("INSERT INTO projects SELECT json_extract"))
    return `INSERT INTO projects(id,owner,revision,config)
      SELECT value->>'id',$1,1,value->>'config' FROM json_array_elements($2::json)`;
  if (sql.startsWith("SELECT p.id, p.revision, strftime("))
    return `SELECT p.id,p.revision,to_char(to_timestamp(r.created/1000.0) AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
      (SELECT json_build_object('created',a.created,'report',a.report::json)::text
       FROM audits a WHERE a.project=p.id AND a.revision=p.revision ORDER BY a.seq DESC LIMIT 1) AS audit,
      count(r.seq) AS total, count(*) FILTER (WHERE ${choices}) AS granted
      FROM projects p LEFT JOIN receipts r ON r.project=p.id AND r.created >= $1 AND r.revision=p.revision
      WHERE p.owner=$2 GROUP BY p.id,day ORDER BY day DESC NULLS LAST`;
  if (sql.startsWith("SELECT created>=? AS recent,"))
    return `SELECT created >= $1 AS recent, count(*) AS n, count(*) FILTER (WHERE ${choices}) AS grants
      FROM receipts WHERE project=$2 AND created >= $3 AND created < $4 AND revision=$5 GROUP BY recent`;
  // Insights checks for two capabilities. Native publication dates live on
  // history itself, so inspect the actual relations behind both capabilities.
  if (
    sql.startsWith(
      "SELECT name FROM sqlite_master WHERE type=? AND name IN ('variant_counts','revision_dates')",
    )
  )
    return `SELECT tablename AS name FROM pg_tables WHERE schemaname='consentui_native'
      AND tablename IN ('variant_counts','history') AND $1::text='table'`;
  if (sql.startsWith("SELECT h.project, h.revision,"))
    return `SELECT h.project,h.revision,h.config::json #>> '{brand,layout}' AS layout,
      (h.config::json ->> 'experiment')::boolean::integer AS experiment,n.shown,n.answered,
      to_char(h.published,'YYYY-MM-DD') AS published,
      coalesce((SELECT json_agg(json_build_object('variant',v.variant,'shown',v.shown,
        'answered',v.answered,'granted',v.granted,'refused',v.refused))::text
        FROM variant_counts v WHERE v.project=h.project AND v.revision=h.revision),'[]') AS variants
      FROM history h JOIN projects p ON h.project=p.id
      LEFT JOIN notice_counts n ON n.project=h.project AND n.revision=h.revision
      WHERE p.owner=$1 ORDER BY h.project,h.revision DESC`;
  if (sql.startsWith("WITH records AS ("))
    return `WITH records AS (
      SELECT r.project,r.revision,r.created,r.payload::jsonb AS data,
        CASE WHEN r.created >= $1 AND r.created < $2 THEN 1
             WHEN r.created >= $3 AND r.created < $4 THEN 2 END AS period,
        (${choices}) AS granted
      FROM receipts r JOIN projects p ON p.id=r.project
      WHERE p.owner=$5 AND r.created >= $6 AND r.created < $7)
      SELECT project,revision,dimension,label,count(*) AS total,
        count(*) FILTER (WHERE granted) AS granted,
        count(*) FILTER (WHERE data->>'outcome'='Accepted') AS accepted,
        count(*) FILTER (WHERE data->>'withdrew'='true') AS withdrawals,
        CASE WHEN dimension IN ('Language','Device','Country') AND
          count(*) FILTER (WHERE period=1)>=10 AND count(*) FILTER (WHERE period=2)>=10
          THEN json_build_object('recent',count(*) FILTER (WHERE period=1),
            'prior',count(*) FILTER (WHERE period=2),
            'recentGrants',count(*) FILTER (WHERE period=1 AND granted),
            'priorGrants',count(*) FILTER (WHERE period=2 AND granted))::text END AS weeks
      FROM records CROSS JOIN LATERAL (VALUES
        ('day',to_char(to_timestamp(created/1000.0) AT TIME ZONE 'UTC','YYYY-MM-DD')),
        ('Language',data->>'locale'),('Device',data->>'device'),
        ('Country',data->>'market'),('Design',data->>'variant')) b(dimension,label)
      WHERE label IS NOT NULL GROUP BY project,revision,dimension,label ORDER BY total DESC`;

  if (sql.startsWith("INSERT INTO assistant_usage"))
    sql=sql.replace("calls=calls+1,pending=pending+1 WHERE calls<","calls=assistant_usage.calls+1,pending=assistant_usage.pending+1 WHERE assistant_usage.calls<");
  const counter = sql.match(/^INSERT INTO (notice_counts|variant_counts)\(/)?.[1];
  if (counter) sql = sql.replace(/(shown|answered|granted|refused)=\1\+/g, `$1=${counter}.$1+`);
  let index = 0;
  return sql
    .replace("INSERT INTO projects VALUES", "INSERT INTO projects(id,owner,revision,config) VALUES")
    .replace("json_extract(payload,'$.id')", "decision")
    .replace("json_extract(report,'$.runner')", "(report::json ->> 'runner')")
    .replace("? IS NULL", "?::bigint IS NULL")
    .replaceAll("?", () => "$" + ++index);
}

export function database(client, lock) {
  return {
    prepare(sql) {
      // Lock the version we validated through receipt/metric insertion.
      // Readers can share it. Publishers and draft edits take an exclusive lock.
      const project =
        /^SELECT (?:config,revision|revision,config) FROM projects WHERE id=\? AND /.test(sql);
      const text = statement(sql) + (project ? lock : "");
      return {
        bind(...args) {
          const execute = () => client.query(text, args);
          return {
            first: async () => (await execute()).rows[0] ?? null,
            all: async () => ({ results: (await execute()).rows }),
            run: async () => ({ changes: (await execute()).rowCount }),
          };
        },
      };
    },
    async batch(statements) {
      // The request already owns a transaction and a single checked-out client.
      const results = [];
      for (const item of statements) results.push(await item.run());
      return results;
    },
  };
}
