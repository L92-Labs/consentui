import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { profileHeaders } from "../docs/check-profiles.js";
import { createServer } from "node:http";
import { get } from "node:https";
import { lookup } from "node:dns/promises";
import { Readable } from "node:stream";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import ipaddr from "ipaddr.js";
import { chromium } from "playwright";
import { checker, reportPath } from "./check-api.mjs";

export function publicAddress(address) {
  const ip = ipaddr.parse(address);
  return (
    ip.range() === "unicast" &&
    (ip.kind() === "ipv4" || ip.match(ipaddr.parse("2000::"), 3))
  );
}

// Some CDNs compress even with Accept-Encoding: identity. Stream decoded
// bytes into the existing per-resource and per-scan counters.
export function decodedBody(stream, headers) {
  const encoding = headers.get("content-encoding")?.trim().toLowerCase();
  if (!encoding || encoding === "identity") return stream;
  if (!["gzip", "deflate", "br"].includes(encoding)) throw Error("encoding");
  const decoded = stream.pipeThrough(new DecompressionStream(encoding === "br" ? "brotli" : encoding));
  headers.delete("content-encoding");
  headers.delete("content-length");
  return decoded;
}

// Resolve once and connect only to the selected public address. Preserve TLS
// verification against the hostname and never follow redirects in this layer.
export async function read(url, signal, profile) {
  const all = await lookup(url.hostname, { all: true });
  if (!all.length || !all.every((x) => publicAddress(x.address)))
    throw Error("url");
  const { address, family } = all.find((x) => x.family === 4) || all[0];
  return new Promise((resolve, reject) => {
    get(
      url,
      {
        agent: false,
        signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]),
        family,
        lookup: (_host, _opts, cb) => cb(null, address, family),
        headers: {
          "user-agent": "ConsentUI/2.0 browser check",
          accept: "*/*",
          "accept-encoding": "identity",
          ...profileHeaders(profile),
        },
      },
      (res) => {
        const headers = new Headers();
        for (let i = 0; i < res.rawHeaders.length; i += 2)
          headers.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
        if ([204, 205, 304].includes(res.statusCode)) {
          res.resume();
          return resolve(
            new Response(null, { status: res.statusCode, headers }),
          );
        }
        try {
          const body = decodedBody(Readable.toWeb(res), headers);
          resolve(new Response(body, { status: res.statusCode, headers }));
        } catch (error) {
          res.destroy();
          reject(error);
        }
      },
    ).on("error", reject);
  });
}

const types = {
  html: "text/html;charset=utf-8",
  css: "text/css",
  js: "text/javascript",
  json: "application/json",
  svg: "image/svg+xml",
  woff2: "font/woff2",
};
function origin(input) {
  const u = new URL(input);
  if (
    u.origin !== input ||
    !(
      u.protocol === "https:" ||
      (u.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(u.hostname))
    )
  )
    throw Error("Expected HTTPS origin or loopback");
  return u.origin;
}
export function launchIsolated() {
  return chromium.launch({
    timeout: 15000,
    args: [
      "--proxy-server=http://127.0.0.1:1",
      "--proxy-bypass-list=<-loopback>",
      "--disable-quic",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    ],
  });
}

export function scanner(env = process.env) {
  const external = env.CHECK_PUBLIC_URL && origin(env.CHECK_PUBLIC_URL);
  const dashboard = env.CHECK_DASHBOARD_URL
    ? origin(env.CHECK_DASHBOARD_URL)
    : null;
  const cap = Number(env.CHECK_DAILY_LIMIT || 40);
  let busy = false,
    day = "",
    count = 0,
    recent = [];
  const adapter = {
    read,
    dashboard,
    launch: launchIsolated,
    reserve() {
      const now = Date.now(),
        today = new Date(now).toISOString().slice(0, 10);
      if (today !== day) {
        day = today;
        count = 0;
      }
      recent = recent.filter((t) => now - t < 60000);
      if (
        busy ||
        recent.length >= 2 ||
        !Number.isSafeInteger(cap) ||
        count >= cap
      )
        return false;
      count++;
      recent.push(now);
      busy = true;
      return true;
    },
    release() {
      busy = false;
    },
  };
  let sqlite, cleanup;
  const dbPath = env.CHECK_DB_PATH || env.AI_DB_PATH;
  if (dbPath && dbPath!==":memory:") {
    sqlite=new DatabaseSync(dbPath);
    sqlite.exec(readFileSync(new URL("check-reports.sql",import.meta.url),"utf8"));
    const purge = () => sqlite.prepare("DELETE FROM checker_reports WHERE expires<=?").run(Date.now());
    purge();
    cleanup = setInterval(purge, 3600000);
    cleanup.unref();
    sqlite.exec(readFileSync(new URL("assistant.sql",import.meta.url),"utf8"));
    env={...env, DB:{prepare(sql){
      const stmt=sqlite.prepare(sql);
      return {bind:(...args)=>({first:()=>stmt.get(...args),run:()=>stmt.run(...args)})};
    }}};
  } else env={...env, DB:undefined};
  const server=createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      if (req.url === "/health") return res.writeHead(200).end("ok");
      if (
        !external &&
        !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "")
      )
        return res.writeHead(403).end("Set CHECK_PUBLIC_URL");
      const base = external || origin("http://" + req.headers.host);
      const url = new URL(req.url, base);
      if (url.origin !== base) return res.writeHead(400).end();
      if (url.pathname.startsWith("/api/")) {
        const result = await checker(
          new Request(url, {
            method: req.method,
            headers: req.headers,
            ...(["GET", "HEAD"].includes(req.method)
              ? {}
              : { body: Readable.toWeb(req), duplex: "half" }),
          }),
          env,
          adapter,
        );
        res.writeHead(result.status, Object.fromEntries(result.headers));
        return res.end(Buffer.from(await result.arrayBuffer()));
      }
      if (req.method !== "GET" && req.method !== "HEAD")
        return res.writeHead(405).end();
      const shared = url.pathname === "/checker/demo" || reportPath.test(url.pathname);
      if (shared) {
        res.setHeader("Referrer-Policy","no-referrer");
        res.setHeader("X-Robots-Tag","noindex, nofollow");
        res.setHeader("Cache-Control","no-store");
      }
      const path = shared || url.pathname === "/" || url.pathname === "/checker/" ? "/checker.html"
        : /^\/checker\/[a-z0-9.-]+$/.test(url.pathname) ? url.pathname.slice(8)
        : url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
      const match =
        /^\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.(html|css|js|json|svg|woff2)$/i.exec(
          path,
        );
      if (path === "/checker.openapi.json") {
        const schema = await readFile(new URL("../docs/checker.openapi.json", import.meta.url));
        return res.writeHead(200, { "content-type": types.json }).end(schema);
      }
      if (!match) return res.writeHead(404).end();
      let body = await readFile(new URL("../docs" + path, import.meta.url));
      if (path === "/checker.html")
        body = Buffer.from(
          body
            .toString()
            // Standalone checker has no marketing site or workspace routes.
            .replace('class="brand" href="/home/"', 'class="brand" href="./"')
            .replace(/<nav aria-label="Primary">[\s\S]*?<\/nav>/, "")
            .replace(/<a class="dashboard"[^>]*>[\s\S]*?<\/a\s*>/, (link) =>
              dashboard ? link : "",
            )
            .replaceAll(" https://consentui-beta.loiu92.workers.dev;", ";")
            .replaceAll(
              "https://consentui-beta.loiu92.workers.dev/",
              dashboard ? dashboard + "/" : "./",
            ),
        );
      // The portable runner includes the reference library, but no dashboard.
      if (match[1] === "html" && path !== "/checker.html") {
        const workspace = dashboard || "https://consentui-beta.loiu92.workers.dev";
        body = Buffer.from(body.toString()
          .replace(/<nav[^>]*aria-label="Primary">[\s\S]*?<\/nav>/,
            '<nav aria-label="Primary"><a href="/checker.html">Inspector</a><a href="/detectors.html">Detectors</a><a href="/guide.html">Docs</a></nav>')
          .replaceAll('href="/home/"', 'href="/checker.html"')
          .replaceAll('href="/checker/"', 'href="/checker.html"')
          .replaceAll('href="./"', 'href="/index.html"')
          .replace(/href="\/(|banners\.html|status\.html)"/g, 'href="' + workspace + '/$1"')
          .replace('<body class="fg">', '<body class="fg" data-workspace="' + workspace + '">')
          .replaceAll("https://consentui-beta.loiu92.workers.dev/", workspace + "/"));
      }
      res
        .writeHead(200, {
          "content-type": types[match[1]],
          "referrer-policy": "no-referrer",
        })
        .end(body);
    } catch (e) {
      res.writeHead(e.code === "ENOENT" ? 404 : 400).end();
    }
  });
  server.on("close",()=>{ clearInterval(cleanup); sqlite?.close(); });
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  scanner().listen(Number(process.env.PORT || 8080), "0.0.0.0");
