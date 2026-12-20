import { deliverAgency } from "./agency.mjs";
import { expireReceipts } from "./retention.mjs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { api, bodyLimit } from "./api.mjs";

export function local(env = process.env) {
  const admin = env.WORKSPACE_KEY;
  if (
    !/^[a-f0-9]{64}$/.test(admin) ||
    !env.SIGNING_KEY ||
    env.SIGNING_KEY.length < 32 ||
    env.SIGNING_KEY === admin
  )
    throw Error(
      "Provide distinct WORKSPACE_KEY (64 lowercase hex) and SIGNING_KEY (32+ characters)",
    );
  const sqlite = new DatabaseSync(env.DB_PATH || "consentui.sqlite");
  sqlite.exec(readFileSync(new URL("schema.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("upgrade-09.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("upgrade-10.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("upgrade-11.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("upgrade-12.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("upgrade-13.sql", import.meta.url), "utf8"));
  sqlite.exec(
    readFileSync(new URL("upgrade-passkeys.sql", import.meta.url), "utf8"),
  );
  sqlite.exec(readFileSync(new URL("upgrade-16.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("metrics17.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("agency17.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("agency19.sql", import.meta.url), "utf8"));
  sqlite
    .prepare("INSERT OR IGNORE INTO workspaces VALUES(?,?)")
    .run(createHash("sha256").update(admin).digest("hex"), randomUUID());
  const DB = {
    batch(statements) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((statement) => statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
    prepare(q) {
      const stmt = sqlite.prepare(q);
      return {
        bind(...params) {
          return {
            first: () => stmt.get(...params) ?? null,
            run: () => stmt.run(...params),
            all: () => ({ results: stmt.all(...params) }),
          };
        },
      };
    },
  };
  const purge = () => {
    for (const table of [
      "sessions",
      "challenges",
      "workspace_members",
      "gateway_sessions",
      "agent_enrollments",
    ])
      sqlite
        .prepare("DELETE FROM " + table + " WHERE expires<=?")
        .run(Date.now());
    sqlite.prepare(expireReceipts).run(Date.now());
  };
  purge();
  const timer = setInterval(purge, 86400000).unref();
  const reportsTimer = setInterval(() => {
    deliverAgency({ ...env, DB }).catch(() => console.error("Agency delivery unavailable"));
  }, 3600000).unref();
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname.startsWith("/api/")) {
        const max = bodyLimit(url.pathname, req.method);
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          if ((size += chunk.length) > max) {
            res.writeHead(413).end();
            return;
          }
          chunks.push(chunk);
        }
        const result = await api(
          new Request(url, {
            method: req.method,
            headers: req.headers,
            body: size ? Buffer.concat(chunks) : undefined,
          }),
          { ...env, DB },
        );
        res
          .writeHead(result.status, Object.fromEntries(result.headers))
          .end(Buffer.from(await result.arrayBuffer()));
        return;
      }
      const name = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (!/^(?:[a-z][a-z0-9-]*\.(?:html|js|css|svg|woff2)|b3\/[a-z0-9-]+\.svg)$/.test(name)) {
        res.writeHead(404).end();
        return;
      }
      const file = readFileSync(new URL("../public/" + name, import.meta.url));
      res
        .writeHead(200, {
          "Content-Type":
            {
              js: "text/javascript",
              html: "text/html",
              css: "text/css",
              svg: "image/svg+xml",
              woff2: "font/woff2",
            }[name.split(".").pop()] + "; charset=utf-8",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "no-cache, no-transform",
          "Content-Security-Policy":
            "default-src 'self'; frame-src https:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
        })
        .end(file);
    } catch {
      res.writeHead(400).end();
    }
  });
  server.on("close", () => {
    clearInterval(timer);
    clearInterval(reportsTimer);
    sqlite.close();
  });
  return server;
}
if (import.meta.main)
  local().listen(
    Number(process.env.PORT || 8787),
    process.env.HOST || "127.0.0.1",
  );
