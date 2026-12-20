// Optional, single-workspace PostgreSQL API. No SQLite connection or mirror job.
import { createHash, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { api, bodyLimit, sign } from "../api.mjs";
import { checkSchema, database, initialize, openPool, purge, transaction } from "./database.mjs";

const assets = /^\/(?:consent\.js|client\.js|visitor\.js|tags\.js|center\.js|style\.css)$/;
const routes = [
  [/^\/api\/projects\/[a-f0-9-]{36}\/assistant$/, ["GET","POST"]],
  [/^\/api\/health$/, ["GET"]],
  [/^\/api\/public\/[a-f0-9-]{36}$/, ["GET", "POST", "OPTIONS"]],
  [/^\/api\/monitor\/[a-f0-9-]{36}$/, ["POST"]],
  [/^\/api\/(?:overview|insights|workspace(?:\/(?:audit|backup))?)$/, ["GET"]],
  [/^\/api\/workspace\/restore$/, ["POST"]],
  [/^\/api\/projects$/, ["GET", "POST"]],
  [/^\/api\/projects\/[a-f0-9-]{36}$/, ["PUT"]],
  [/^\/api\/projects\/[a-f0-9-]{36}\/draft$/, ["GET", "PUT", "DELETE"]],
  [/^\/api\/projects\/[a-f0-9-]{36}\/(?:history|receipts|status|monitor-key)$/, ["GET"]],
];
const failure = (status, error) => Response.json({ error }, { status });
const hash = (key) => createHash("sha256").update(key).digest("hex");

async function dispatch(req, env, pool, keys) {
  const url = new URL(req.url, "http://localhost");
  const { pathname } = url;
  const { method } = req;
  if (method === "GET" && assets.test(pathname)) {
    const content = await readFile(new URL("../../public" + pathname, import.meta.url));
    return new Response(content, {
      headers: {
        "Content-Type": pathname.endsWith(".js") ? "text/javascript" : "text/css",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }
  const route = routes.find(([pattern]) => pattern.test(pathname));
  if (!route) return failure(404, "Unsupported PostgreSQL API route");
  if (!route[1].includes(method)) return failure(405, "Method not allowed");

  if (pathname === "/api/health") {
    await transaction(pool, (client) => checkSchema(client, keys));
    return Response.json({ status: "ready", storage: "postgresql" });
  }
  const visitor = pathname.startsWith("/api/public/");
  const monitor = pathname.startsWith("/api/monitor/");
  if (!visitor && !monitor) {
    // This profile has no session, grant or membership tables. Only send the
    // configured bearer through to the shared API's workspace lookup.
    const bearer = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (!bearer || !timingSafeEqual(Buffer.from(hash(bearer)), Buffer.from(keys.workspaceHash)))
      return failure(401, "Invalid workspace key");
    if (req.headers["x-consentui-workspace"]) return failure(403, "Workspace selection disabled");
  }
  const max = bodyLimit(pathname, method);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > max) return failure(413, "Body too large");
    chunks.push(chunk);
  }
  if (size && method === "GET") return failure(400, "Unexpected body");
  const request = new Request(url, {
    method,
    headers: req.headers,
    body: size ? Buffer.concat(chunks) : undefined,
  });

  // Never hold a project lock or roll back a billed attempt during inference.
  if (pathname.endsWith("/assistant")) {
    const DB=database({query:(text,args)=>transaction(pool,client=>client.query(text,args))},"");
    return api(request,{...env,DB});
  }
  // Keep multi-query reads (status, insights, history) on one database snapshot.
  const readOnly = method === "GET" || method === "OPTIONS";
  const lock = readOnly ? "" : visitor ? " FOR SHARE" : " FOR UPDATE";
  return transaction(
    pool,
    async (client) => {
      const result = await api(request, {
        DB: database(client, lock),
        SIGNING_KEY: env.SIGNING_KEY,
        TRUST_REGION_HEADER: env.TRUST_REGION_HEADER,
      });
      if (result.status >= 500) throw Error("API failed");
      return result;
    },
    { readOnly },
  );
}

export async function primary(env = process.env) {
  const { WORKSPACE_KEY, SIGNING_KEY } = env;
  if (
    !/^[a-f0-9]{64}$/.test(WORKSPACE_KEY) ||
    !SIGNING_KEY ||
    SIGNING_KEY.length < 32 ||
    SIGNING_KEY === WORKSPACE_KEY
  )
    throw Error(
      "Require distinct WORKSPACE_KEY (64 lowercase hex) and SIGNING_KEY (32+ characters)",
    );
  const keys = {
    workspaceHash: hash(WORKSPACE_KEY),
    signingCheck: await sign("consentui-primary-v1", SIGNING_KEY),
  };
  const pool = openPool(env);
  try {
    await initialize(pool, keys);
    await purge(pool);
  } catch (error) {
    await pool.end();
    throw error;
  }

  const timer = setInterval(() => {
    purge(pool).catch(() => console.error("PostgreSQL receipt cleanup failed"));
  }, 86400000).unref();
  const server = createServer(async (req, res) => {
    try {
      const result = await dispatch(req, env, pool, keys);
      const data = Buffer.from(await result.arrayBuffer());
      res
        .writeHead(result.status, {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          ...Object.fromEntries(result.headers),
        })
        .end(data);
    } catch {
      res
        .writeHead(503, { "Content-Type": "application/json", "Cache-Control": "no-store" })
        .end('{"status":"unavailable"}');
    }
  });
  server.once("close", () => {
    clearInterval(timer);
    pool.end().catch(() => console.error("PostgreSQL shutdown failed"));
  });
  return server;
}

if (import.meta.main) {
  try {
    const server = await primary();
    server.listen(Number(process.env.PORT || 8787), process.env.HOST || "127.0.0.1");
    process.once("SIGTERM", () => server.close());
    process.once("SIGINT", () => server.close());
  } catch {
    console.error(
      "PostgreSQL primary startup failed. Check database, permissions, schema and keys.",
    );
    process.exitCode = 1;
  }
}
