import { account } from "./auth.mjs";
import { purposes, translations, resolvePolicy } from "../public/index.js";
import { billing } from "./billing.mjs";
import { summary } from "./monitor.mjs";
const bytes = (s) => new TextEncoder().encode(s);
const hex = (b) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join(
    "",
  );
const digest = async (s) =>
  hex(await crypto.subtle.digest("SHA-256", bytes(s)));
export async function sign(payload, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, bytes(payload)));
}
function check(ok, status = 400) {
  if (!ok) throw new Response(null, { status });
}
function text(s, max = 200) {
  check(typeof s === "string" && s.trim() && s.length <= max);
  return s.trim();
}
function site(s) {
  let url;
  try {
    url = new URL(text(s, 600));
  } catch {
    check(false);
  }
  check(
    (url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname))) &&
      !url.username &&
      !url.password,
  );
  return url;
}
function one(s, values) {
  check(values.includes(s));
  return s;
}
function list(a) {
  check(
    Array.isArray(a) &&
      a.length &&
      a.length <= 4 &&
      new Set(a).size === a.length,
  );
  return a.map((p) => one(p, purposes));
}
function days(d) {
  check(Number.isInteger(d) && d >= 1 && d <= 3650);
  return d;
}
function config(d) {
  const origin = site(d.origin).origin;
  check(origin === d.origin);
  const rules = d.rules ?? [];
  check(Array.isArray(rules) && rules.length <= 20);
  return {
    name: text(d.name, 80),
    origin,
    privacyUrl: site(d.privacyUrl).href,
    vendors: text(d.vendors, 800),
    locale: one(d.locale, ["auto", ...Object.keys(translations)]),
    position: one(d.position, ["left", "right", "center"]),
    theme: one(d.theme, ["auto", "light", "dark"]),
    purposes: list(d.purposes),
    expiresInDays: days(d.expiresInDays),
    rules: rules.map((r) => {
      check(
        Array.isArray(r?.regions) &&
          r.regions.length &&
          r.regions.every(
            (v) =>
              typeof v === "string" && /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(v),
          ),
      );
      return {
        regions: r.regions,
        purposes: list(r.purposes),
        expiresInDays: days(r.expiresInDays),
      };
    }),
  };
}
async function body(req) {
  check(
    req.headers.get("content-type")?.split(";")[0] === "application/json",
    415,
  );
  check(Number(req.headers.get("content-length")) <= 16384, 413);
  const reader = req.body?.getReader();
  check(reader);
  let raw = "",
    size = 0;
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    check(size <= 16384, 413);
    raw += decoder.decode(value, { stream: true });
  }
  try {
    const d = JSON.parse(raw + decoder.decode());
    if (d && typeof d === "object") return d;
  } catch {}
  check(false);
}
export async function api(req, env) {
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const reply = (d, status = 200) => Response.json(d, { status, headers });
  try {
    const url = new URL(req.url),
      method = req.method,
      path = url.pathname;
    const db = (q, ...args) => env.DB.prepare(q).bind(...args);
    if (path === "/api/health" && method === "GET") {
      try {
        check(env.SIGNING_KEY?.length >= 32, 503);
        await sign("readiness", env.SIGNING_KEY);
        const ready = await db(
          "SELECT COUNT(*) AS n FROM sqlite_master WHERE (type=? OR type IN ('trigger','index')) AND name IN ('workspaces','projects','history','receipts','audits','decision_ids','created','changed','trim_audits','challenges','passkeys','sessions','enroll','revoke','remove_workspace_access','require_workspace')",
          "table",
        ).first();
        check(ready?.n === 16, 503);
        return reply({ status: "ready", version: "1.0.0" });
      } catch {
        return reply({ status: "unavailable" }, 503);
      }
    }
    const monitor = path.match(/^\/api\/monitor\/([a-f0-9-]{36})$/);
    if (monitor && method === "POST") {
      const id = monitor[1];
      const project = await db(
        "SELECT revision,config FROM projects WHERE id=?",
        id,
      ).first();
      check(project && env.SIGNING_KEY?.length >= 32, 401);
      const expected = await sign(
        "audit/" + id + "/" + project.revision,
        env.SIGNING_KEY,
      );
      check(req.headers.get("authorization") === "Bearer " + expected, 401);
      const input = await body(req);
      check(input.origin === JSON.parse(project.config).origin, 403);
      const report = summary(input);
      check(report, 400);
      await db(
        "INSERT INTO audits(project,revision,created,report) VALUES(?,?,?,?)",
        id,
        project.revision,
        Date.now(),
        JSON.stringify(report),
      ).run();
      return reply(report, 201);
    }
    const pub = path.match(/^\/api\/public\/([a-f0-9-]{36})$/);
    if (pub) {
      const id = pub[1];
      const row = await db(
        "SELECT config,revision FROM projects WHERE id=?",
        id,
      ).first();
      check(row, 404);
      const c = JSON.parse(row.config);
      check(
        req.headers.get("origin") === c.origin ||
          (method === "GET" &&
            req.headers.get("sec-fetch-site") === "same-origin" &&
            url.origin === c.origin),
        403,
      );
      Object.assign(headers, {
        "Access-Control-Allow-Origin": c.origin,
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        Vary: "Origin",
      });
      if (method === "OPTIONS")
        return new Response(null, { status: 204, headers });
      const region = [req.cf?.country, req.cf?.regionCode]
        .filter(Boolean)
        .join("-");
      const policy = resolvePolicy(c, region);
      const policyVersion = [
        row.revision,
        policy.expiresInDays,
        ...policy.purposes,
      ].join(".");
      if (method === "GET")
        return reply({ ...c, rules: undefined, ...policy, policyVersion });
      check(method === "POST", 405);
      const d = await body(req);
      check(d.policyVersion === policyVersion, 409);
      check(
        typeof d.gpc === "boolean" && typeof d.choice === "object" && d.choice,
      );
      const choice = {};
      for (const p of purposes) {
        check(
          typeof d.choice[p] === "boolean" &&
            (!d.choice[p] || policy.purposes.includes(p)),
        );
        choice[p] = d.choice[p];
      }
      check(!(choice.marketing && d.gpc));
      check(env.SIGNING_KEY?.length >= 32, 503);
      const created = Date.now();
      const locale = one(
        d.locale ?? c.locale,
        c.locale === "auto" ? Object.keys(translations) : [c.locale],
      );
      const noticeHash = await digest(row.config);
      const decisionId = d.decisionId ?? crypto.randomUUID();
      check(
        typeof decisionId === "string" &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
            decisionId,
          ),
        400,
      );
      const payload = JSON.stringify({
        id: decisionId,
        project: id,
        revision: row.revision,
        policyVersion,
        created,
        locale,
        noticeHash,
        choice,
        gpc: d.gpc,
      });
      const signature = await sign(payload, env.SIGNING_KEY);
      const inserted = await db(
        "INSERT OR IGNORE INTO receipts(project,payload,signature,created) SELECT ?,?,?,? FROM projects WHERE id=? AND revision=? RETURNING seq",
        id,
        payload,
        signature,
        created,
        id,
        row.revision,
      ).first();
      if (!inserted) {
        const previous = await db(
          "SELECT payload,signature FROM receipts WHERE project=? AND json_extract(payload,'$.id')=?",
          id,
          decisionId,
        ).first();
        check(previous, 409);
        const saved = JSON.parse(previous.payload);
        check(
          JSON.stringify({ ...saved, created }) === payload &&
            (await sign(previous.payload, env.SIGNING_KEY)) ===
              previous.signature,
          409,
        );
        return reply(previous);
      }
      return reply({ payload, signature }, 201);
    }
    const token = req.headers
      .get("authorization")
      ?.match(/^Bearer ((?:cu_)?[a-f0-9]{64})$/)?.[1];
    if (path.startsWith("/api/auth/"))
      return reply(await account({ req, env, path, db, body, digest, token }));
    check(token, 401);
    const workspace = token.startsWith("cu_")
      ? await db(
          "SELECT p.owner AS id FROM sessions s JOIN passkeys p ON p.id=s.credential JOIN workspaces w ON w.id=p.owner WHERE token_hash=? AND expires>? AND origin=?",
          await digest(token),
          Date.now(),
          env.PUBLIC_URL || "",
        ).first()
      : await db(
          "SELECT id FROM workspaces WHERE key_hash=?",
          await digest(token),
        ).first();
    check(workspace, 401);
    const owner = workspace.id;
    if (path === "/api/billing" || path === "/api/billing/portal") {
      const portal = path.endsWith("/portal");
      check(!portal || method === "POST", 405);
      check(method === "GET" || method === "POST", 405);
      return reply(
        await billing(
          env,
          owner,
          portal ? "portal" : method === "POST",
          env.PUBLIC_URL || url.origin,
        ),
      );
    }
    if (path === "/api/projects") {
      if (method === "GET") {
        const { results } = await db(
          "SELECT id,revision,config FROM projects WHERE owner=? ORDER BY rowid DESC",
          owner,
        ).all();
        return reply(
          results.map((r) => ({ ...r, config: JSON.parse(r.config) })),
        );
      }
      check(method === "POST", 405);
      const c = config(await body(req)),
        id = crypto.randomUUID();
      await db(
        "INSERT INTO projects VALUES(?,?,1,?)",
        id,
        owner,
        JSON.stringify(c),
      ).run();
      return reply({ id, revision: 1, config: c }, 201);
    }
    const match = path.match(
      /^\/api\/projects\/([a-f0-9-]{36})(?:\/(receipts|history|status|monitor-key))?$/,
    );
    check(match, 404);
    const [, id, action] = match;
    const project = await db(
      "SELECT revision FROM projects WHERE id=? AND owner=?",
      id,
      owner,
    ).first();
    check(project, 404);
    if (action === "monitor-key" && method === "GET") {
      check(env.SIGNING_KEY?.length >= 32, 503);
      return reply({
        key: await sign(
          "audit/" + id + "/" + project.revision,
          env.SIGNING_KEY,
        ),
      });
    }
    if (action === "status" && method === "GET") {
      const { results } = await db(
        "SELECT payload,signature FROM receipts WHERE project=? ORDER BY seq DESC LIMIT 100",
        id,
      ).all();
      const verified = await Promise.all(
        results.map(async (row) => {
          if ((await sign(row.payload, env.SIGNING_KEY)) !== row.signature)
            return null;
          return JSON.parse(row.payload);
        }),
      );
      const recent = verified.filter(
        (d) => d?.revision === project.revision && d.project === id,
      );
      const { results: audits } = await db(
        "SELECT created, report FROM audits WHERE project=? AND revision=? ORDER BY seq DESC LIMIT 30",
        id,
        project.revision,
      ).all();
      return reply({
        revision: project.revision,
        latest: recent[0]?.created ?? null,
        invalid: verified.filter((v) => !v).length,
        granted: recent.some((d) => Object.values(d.choice).some(Boolean)),
        denied: recent.some((d) => !Object.values(d.choice).some(Boolean)),
        audits: audits.map((a) => ({
          created: a.created,
          ...JSON.parse(a.report),
        })),
      });
    }
    if (!action && method === "PUT") {
      const d = await body(req),
        c = config(d);
      check(d.revision === project.revision, 409);
      const updated = await db(
        "UPDATE projects SET revision=revision+1,config=? WHERE id=? AND revision=? RETURNING revision",
        JSON.stringify(c),
        id,
        d.revision,
      ).first();
      check(updated, 409);
      return reply({ id, revision: updated.revision, config: c });
    }
    check(method === "GET", 405);
    if (action === "history") {
      const { results } = await db(
        "SELECT revision,config FROM history WHERE project=? ORDER BY revision DESC",
        id,
      ).all();
      return reply(
        await Promise.all(
          results.map(async (r) => ({
            ...r,
            noticeHash: await digest(r.config),
          })),
        ),
      );
    }
    check(action === "receipts", 404);
    const before = Number(
      url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER,
    );
    check(Number.isSafeInteger(before));
    const { results } = await db(
      "SELECT seq,payload,signature FROM receipts WHERE project=? AND seq<? ORDER BY seq DESC LIMIT 100",
      id,
      before,
    ).all();
    return reply(
      await Promise.all(
        results.map(async (r) => ({
          ...r,
          valid: (await sign(r.payload, env.SIGNING_KEY)) === r.signature,
        })),
      ),
    );
  } catch (e) {
    const status = e instanceof Response ? e.status : 500;
    return reply(
      {
        error:
          {
            401: "Invalid workspace key",
            403: "Origin not allowed",
            404: "Not found",
            409: "Version changed. Refresh and retry.",
            500: "Service unavailable",
          }[status] ?? "Invalid request",
      },
      status,
    );
  }
}
