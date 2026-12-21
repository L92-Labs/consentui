import { assistant } from "./assistant.mjs";
import { annotateRun,validVisual } from "./monitor19.mjs";
import { countNotice } from "./metrics17.mjs";
import { agency, portal } from "./agency.mjs";
import { portfolio } from "./portfolio.mjs";
import { snapshot } from "./snapshot.mjs";
import { reports } from "./reports.mjs";
import { notice, evidence, insights } from "./notice.mjs";
import {
  enterprise,
  enterpriseAccess,
  gatewayExchange,
} from "./enterprise.mjs";
import { govern } from "./governance.mjs";
import { account } from "./auth.mjs";
import {
  purposes,
  translations,
  resolvePolicy,
  validBrand,
  cleanBrand,
} from "../public/index.js";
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
const pendingDisclosure = "Unreviewed setup. Replace before installation.";
function config(d) {
  check(d && typeof d === "object" && !Array.isArray(d));
  const origin = site(d.origin).origin;
  check(origin === d.origin);
  const rules = d.rules ?? [];
  check(Array.isArray(rules) && rules.length <= 80);
  const extras = notice(d, check, site, text);
  const locales = ["auto", ...Object.keys(translations)];
  const seen = new Set();
  if (d.brand) check(validBrand(d.brand));
  const retentionDays = days(d.retentionDays ?? 180);
  check(retentionDays <= 365);

  return {
    ...extras,
    name: text(d.name, 80),
    environment: one(d.environment ?? "production", ["production", "staging"]),
    retentionDays,
    ...(d.brand ? {brand: cleanBrand(d.brand)} : {}),
    origin,
    privacyUrl: site(d.privacyUrl).href,
    vendors: text(d.vendors, 800),
    ...(d.vendors.trim() === pendingDisclosure ? { awaitingReview: true } : {}),
    locale: one(d.locale, locales),
    position: one(d.position, ["left", "right", "center"]),
    theme: one(d.theme, ["auto", "light", "dark"]),
    purposes: list(d.purposes),
    expiresInDays: days(d.expiresInDays),
    rules: rules
      .map((r) => {
        check(
          Array.isArray(r?.regions) &&
            r.regions.length &&
            r.regions.every(
              (v) =>
                typeof v === "string" && /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(v),
            ),
        );
        // Legacy notices permitted duplicate codes with first-match semantics.
        const regions = r.regions.filter((code) => {
          if (seen.has(code)) return false;
          seen.add(code);
          return true;
        });
        return {
          ...(r.locale !== undefined ? { locale: one(r.locale, locales) } : {}),
          ...(r.vendors !== undefined ? { vendors: text(r.vendors, 800) } : {}),
          ...(r.privacyUrl !== undefined
            ? { privacyUrl: site(r.privacyUrl).href }
            : {}),
          regions,
          purposes: list(r.purposes),
          expiresInDays: days(r.expiresInDays),
        };
      })
      .filter((r) => r.regions.length),
  };
}
export function bodyLimit(path, method) {
  if (path === "/api/workspace/restore" && method === "POST") return 2097152;
  if (
    /^\/api\/projects(?:\/[a-f0-9-]{36}(?:\/draft)?)?$/.test(path) &&
    ["POST", "PUT"].includes(method)
  )
    return 65536;
  return 16384;
}
async function body(req) {
  const limit = bodyLimit(new URL(req.url).pathname, req.method);
  check(
    req.headers.get("content-type")?.split(";")[0] === "application/json",
    415,
  );
  check(Number(req.headers.get("content-length")) <= limit, 413);
  const reader = req.body?.getReader();
  check(reader);
  let raw = "",
    size = 0;
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    check(size <= limit, 413);
    raw += decoder.decode(value, { stream: true });
  }
  try {
    const d = JSON.parse(raw + decoder.decode());
    if (d && typeof d === "object") return d;
  } catch {}
  check(false);
}
export async function api(req, env) {
  let pending;
  const result = await handle(req, env, async (identity, path) => {
    if (!["POST", "PUT", "DELETE"].includes(req.method)) return;
    // Keep arbitrary URLs, query strings, credentials and request bodies out of the log.
    if (
      !/^\/api\/(?:billing(?:\/(?:portal|agency))?|projects(?:\/[a-f0-9-]{36}(?:\/(?:draft|controls|duplicate|inherit|proposal|approve))?)?|workspace(?:\/(?:members|grants)(?:\/[a-f0-9-]{36})?|\/organization|\/restore|\/recovery(?:\/prepare)?)?)$/.test(
        path,
      )
    )
      return;
    pending = await env.DB.prepare(
      "INSERT INTO admin_events(owner,actor,action,created) SELECT id,?,?,? FROM workspaces WHERE id=? RETURNING seq",
    )
      .bind(identity.actor, req.method + " " + path, Date.now(), identity.id)
      .first();
    check(pending, 401);
  });
  if (pending) {
    // Preserve the actual result of committed writes if the outcome update is interrupted.
    try {
      await env.DB.prepare("UPDATE admin_events SET status=? WHERE seq=?")
        .bind(result.status, pending.seq)
        .run();
    } catch {
      console.error("ConsentUI audit outcome pending", pending.seq);
    }
  }
  return result;
}
async function handle(req, env, identify) {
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
    if (
      method === "GET" &&
      (path === "/api/regions" || path === "/api/bulletins")
    )
      return reply(await reports(env, path.slice(5)));
    if (path === "/api/health" && method === "GET") {
      try {
        check(env.SIGNING_KEY?.length >= 32, 503);
        await sign("readiness", env.SIGNING_KEY);
        const ready = await db(
          "SELECT COUNT(*) AS n FROM sqlite_master WHERE (type=? OR type IN ('trigger','index','view')) AND name IN ('workspaces','projects','history','receipts','audits','decision_ids','created','changed','trim_audits','challenges','passkeys','sessions','enroll','revoke','remove_workspace_access','require_workspace','drafts','discard_draft','published_draft','workspace_members','members_by_workspace','erase_workspace_data','erase_project_data','project_requires_owner','audit_requires_project','rotate_workspace_access','enterprise_grants','gateway_sessions','organization_links','project_controls','proposals','admin_events','enterprise_workspace_cleanup','enterprise_publish','passkey_details','passkey_created','passkey_used','passkey_removed','dashboard_sessions','forget_recovery_session','rotate_recovery_session','agent_enrollments','agent_enroll','notice_counts','clear_notice_counts','reset_notice_counts','service_reports','agency_links','agency_revoke','agency_remove_site','agency_remove_workspace','agency_rotate','agency_withdraw','agency_invited','agency_reviewed','agency_mail_counts','agency_mail_limit','agency_mail_count','agency_mail_cleanup','agency_end_invitation','variant_counts','clear_variant_counts','reset_variant_counts','revision_dates','date_publication','clear_revision_dates','agency_folders','agency_clients','agency_kits','agency_domains','agency_unfile','agency_feedback','agency_feedback_link','agency_feedback_project','agency_feedback_issuer','agency_signoff_history','agency_batches','agency_batches_issuer','agency_batch_items','agency_items_batch','agency_stage','agency_draft_edited','agency_draft_removed','agency_draft_submitted','agency_batch_empty','agency_delivery','agency_claim','agency_finish','agency_cancel','agency_forget_grant','agency_forget_site','agency_revision_changed','agency_forget_workspace','agency_reset_host','agency_brands','agency_brand_sites','agency_brand_sites_brand','agency_access','agency_access_issuer','agency_reminders','agency_reminders_due','agency_whitelabel','agency19_unfile','agency19_unbrand','agency19_forget_grant','agency19_forget_site','agency19_reminder_done','agency19_reminder_signed','agency19_forget_workspace','agency19_rotate','agency19_move','agency19_detach')",
          "table",
        ).first();
        check(ready?.n === 112, 503);
        return reply({ status: "ready", version: "2.0.0-alpha.10" });
      } catch {
        return reply({ status: "unavailable" }, 503);
      }
    }
    const monitor = path.match(/^\/api\/monitor\/([a-f0-9-]{36})$/);
    if (monitor && method === "POST") {
      const id = monitor[1];
      const project = await db(
        "SELECT revision,config FROM projects WHERE id=? AND EXISTS(SELECT 1 FROM workspaces WHERE workspaces.id=projects.owner)",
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
      if (input.runner !== undefined) {
        check(
          typeof input.runner === "string" &&
            /^[A-Za-z0-9_-]{1,32}$/.test(input.runner),
        );
        report.runner = input.runner;
      }
      if(input.visual!==undefined){
        check(validVisual(input.visual),400);
        const {compared,changed,missing}=input.visual;
        report.visual={compared,changed,missing};
      }
      await annotateRun(db,id,project.revision,report);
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
        "SELECT config,revision FROM projects WHERE id=? AND EXISTS(SELECT 1 FROM workspaces WHERE workspaces.id=projects.owner)",
        id,
      ).first();
      check(row, 404);
      const c = JSON.parse(row.config);
      check(!c.awaitingReview, 409);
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
      const region = req.cf?.country
        ? [req.cf.country, req.cf.regionCode].filter(Boolean).join("-")
        : env.TRUST_REGION_HEADER === "true"
          ? req.headers.get("x-consentui-region") || ""
          : "";
      const gpcSignal = req.headers.get("sec-gpc") === "1";
      const policy = resolvePolicy(c, region);
      const policyVersion = [
        row.revision,
        policy.expiresInDays,
        ...policy.purposes,
        ...(policy.ruleId ? ["r" + policy.ruleId] : []),
        ...(policy.saleOptOut ? ["optout"] : []),
      ].join(".");
      if (method === "GET")
        return reply({
          ...c,
          rules: undefined,
          retentionDays: undefined,
          environment: undefined,
          ...policy,
          policyVersion,
          gpcSignal,
        });
      check(method === "POST", 405);
      const d = await body(req);
      check(d.policyVersion === policyVersion, 409);
      if (d.noticeEvent) {
        await countNotice({
          DB: env.DB,
          id,
          revision: row.revision,
          config: c,
          event: d,
          check,
        });
        return reply({ counted: true });
      }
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
      check(!(choice.marketing && (d.gpc || gpcSignal)));
      check(env.SIGNING_KEY?.length >= 32, 503);
      const created = Date.now();
      const locale = one(
        d.locale ?? policy.locale ?? c.locale,
        (policy.locale ?? c.locale) === "auto"
          ? Object.keys(translations)
          : [policy.locale ?? c.locale],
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
        ...evidence(c, d, choice, check),
        outcome: !Object.values(choice).some(Boolean)
          ? "Rejected"
          : policy.purposes.every((p) => choice[p]) &&
              (!c.services ||
                c.services.every((s) => d.permissions?.[s.id] === true))
            ? "Accepted"
            : "Customized",
        ...(d.withdrew === true ? { withdrew: true } : {}),
        ...(c.reportDevice && ["Mobile", "Tablet", "Desktop"].includes(d.device)
          ? { device: d.device }
          : {}),
        ...(c.reportCountry === true && /^[A-Z]{2}(?:-|$)/.test(region)
          ? { market: region.slice(0, 2) }
          : {}),
        gpc: d.gpc || gpcSignal,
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
    if (path === "/api/auth/gateway")
      return await gatewayExchange({
        db,
        env,
        req,
        body,
        digest,
        check,
        reply,
      });
    if (
      path === "/api/portal" ||
      path === "/api/portal/approve" ||
      path === "/api/portal/feedback"
    )
      return await portal({ env, req, body, db, digest, check, reply, path });
    const authorization = req.headers.get("authorization");
    let token = authorization?.match(/^Bearer ((?:cu_)?[a-f0-9]{64})$/)?.[1];
    if (path === "/api/agent/enroll") {
      check(method === "POST", 405);
      check(token && !token.startsWith("cu_"), 401);
      const hash = await digest(token);
      check(
        await db(
          "SELECT name FROM sqlite_master WHERE type='trigger' AND name=?",
          "agent_enroll",
        ).first(),
        503,
      );
      const ticket = await db(
        "SELECT site,project FROM agent_enrollments WHERE agent_hash=? AND expires>?",
        hash,
        Date.now(),
      ).first();
      check(ticket, 403);
      const origin = ticket.site;
      const initial = config({
        name: new URL(origin).hostname.slice(0, 80),
        environment: "staging",
        origin,
        privacyUrl: origin + "/privacy",
        vendors: pendingDisclosure,
        purposes: ["analytics"],
        locale: "auto",
        position: "left",
        theme: "auto",
        expiresInDays: 30,
      });
      check(
        await db(
          "UPDATE agent_enrollments SET config=? WHERE agent_hash=? AND expires>? AND config IS NULL RETURNING project",
          JSON.stringify(initial),
          hash,
          Date.now(),
        ).first(),
        409,
      );
      return reply(
        { project: ticket.project, origin, environment: "staging" },
        201,
      );
    }
    // A tab handle alone never authenticates. Require its matching HttpOnly
    // cookie and an explicit header, so ordinary cookie requests stay anonymous.
    const handle = authorization?.match(/^Session ([a-f0-9]{64})$/)?.[1];
    const secure = env.PUBLIC_URL?.startsWith("https://");
    const cookie = secure ? "__Host-consentui" : "consentui-local";
    if (handle) {
      const value = req.headers
        .get("cookie")
        ?.split(/;\s*/)
        .find((entry) => entry.startsWith(cookie + "="))
        ?.slice(cookie.length + 1);
      check(
        /^cu_[a-f0-9]{64}$/.test(value) &&
          (await digest("tab:" + value)) === handle,
        401,
      );
      token = value;
    }
    if (path.startsWith("/api/auth/")) {
      const result = await account({ req, env, path, db, body, digest, token });
      if (path === "/api/auth/session") {
        const response = reply({
          handle: await digest("tab:" + result.session),
        });
        response.headers.set(
          "Set-Cookie",
          cookie +
            "=" +
            result.session +
            "; Path=/; HttpOnly; SameSite=Strict" +
            (secure ? "; Secure" : "") +
            "; Max-Age=" +
            result.seconds,
        );
        return response;
      }
      if (
        (path === "/api/auth/logout" || result.signedOut) &&
        req.headers
          .get("cookie")
          ?.split(/;\s*/)
          .includes(cookie + "=" + token)
      )
        headers["Set-Cookie"] =
          cookie +
          "=; Path=/; HttpOnly; SameSite=Strict" +
          (secure ? "; Secure" : "") +
          "; Max-Age=0";
      return reply(result);
    }
    check(token, 401);
    let workspace = token.startsWith("cu_")
      ? await db(
          "SELECT s.owner AS id,s.current AS credential FROM dashboard_sessions s JOIN workspaces w ON w.id=s.owner WHERE token_hash=? AND expires>? AND origin=?",
          await digest(token),
          Date.now(),
          env.PUBLIC_URL || "",
        ).first()
      : await db(
          "SELECT id FROM workspaces WHERE key_hash=?",
          await digest(token),
        ).first();
    const context = {
      db,
      env,
      req,
      path,
      method,
      body,
      token,
      digest,
      check,
      reply,
      config,
    };
    const personal = workspace;
    const actor = await enterpriseAccess(context, personal);
    if (actor) workspace = actor;
    if (workspace) await identify(workspace, path);
    if (path === "/api/agency" || path.startsWith("/api/agency/"))
      return await agency(context, personal);
    const enterpriseReply = await enterprise(context, workspace, personal);
    if (enterpriseReply) return enterpriseReply;
    const access = await govern({
      db,
      env,
      req,
      path,
      method,
      body,
      token,
      digest,
      check,
      reply,
      workspace,
    });
    if (access instanceof Response) return access;
    if (access?.id) workspace = access;
    check(workspace, 401);
    const owner = workspace.id;
    if (path === "/api/insights" && method === "GET") {
      const { insightsData } = await import("./insights.mjs");
      return reply(await insightsData(db, owner));
    }
    if (path === "/api/operations" && method === "GET") {
      check(
        personal &&
          owner === personal.id &&
          !req.headers.get("X-ConsentUI-Workspace"),
        403,
      );
      const { operationsData } = await import("./operations.mjs");
      return reply(await operationsData(db, owner));
    }
    if (path === "/api/account/portfolio") {
      check(
        personal &&
          owner === personal.id &&
          !req.headers.get("X-ConsentUI-Workspace"),
        403,
      );
      check(method === "GET", 405);
      if (env.POLAR_AGENCY_PRODUCT_ID) {
        const plan = await billing(
          env,
          owner,
          false,
          env.PUBLIC_URL || url.origin,
        );
        check(plan.portfolio, 403);
      }
      return reply(await portfolio(db, owner));
    }
    if (
      ["/api/billing", "/api/billing/portal", "/api/billing/agency"].includes(
        path,
      )
    ) {
      const agency = path.endsWith("/agency");
      check(!agency || method === "POST", 405);
      const portal = path.endsWith("/portal");
      check(!portal || method === "POST", 405);
      check(method === "GET" || method === "POST", 405);
      return reply(
        await billing(
          env,
          owner,
          portal ? "portal" : agency ? "agency" : method === "POST",
          env.PUBLIC_URL || url.origin,
        ),
      );
    }
    if (path === "/api/overview" && method === "GET") {
      const { results } = await db(
        `SELECT p.id, p.revision, strftime('%Y-%m-%d',r.created/1000,'unixepoch') AS day,
      (SELECT json_object('created',a.created,'report',json(a.report))
       FROM audits a WHERE a.project=p.id AND a.revision=p.revision
       ORDER BY a.seq DESC LIMIT 1) AS audit,
      COUNT(r.seq) AS total, SUM(CASE WHEN json_extract(r.payload,'$.choice.analytics') OR json_extract(r.payload,'$.choice.marketing') OR json_extract(r.payload,'$.choice.replay') OR json_extract(r.payload,'$.choice.preferences') THEN 1 ELSE 0 END) AS granted
      FROM projects p LEFT JOIN receipts r ON r.project=p.id AND r.created>=? AND json_extract(r.payload,'$.revision')=p.revision
      WHERE p.owner=? GROUP BY p.id,day ORDER BY day DESC`,
        // Today plus the preceding 29 UTC calendar days.
        (Math.floor(Date.now() / 86400000) - 29) * 86400000,
        owner,
      ).all();
      return reply(
        results.map(({ audit, ...row }) => {
          if (!audit) return { ...row, latestAudit: null };
          const { created, report } = JSON.parse(audit);
          return {
            ...row,
            latestAudit: {
              created,
              state: report.state,
              violations: [
                ...new Set(report.checks.flatMap((c) => c.violations ?? [])),
              ],
            },
          };
        }),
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
      /^\/api\/projects\/([a-f0-9-]{36})(?:\/(receipts|history|status|monitor-key|draft|snapshot|assistant))?$/,
    );
    check(match, 404);
    const [, id, action] = match;
    const project = await db(
      "SELECT revision,config FROM projects WHERE id=? AND owner=?",
      id,
      owner,
    ).first();
    check(project, 404);
    if (action === "assistant") {
      check(personal && owner === personal.id && !req.headers.get("X-ConsentUI-Workspace"), 403);
      check(method === "GET" || method === "POST", 405);
      return await assistant({env, db, owner, id, project, input: method === "POST" ? await body(req) : undefined, reply, check});
    }
    if (action === "snapshot") {
      check(method === "POST", 405);
      check(env.launchBrowser && env.CAPTURE_LIMIT, 503);
      const { width, discover, path: pagePath } = await body(req);
      check((await env.CAPTURE_LIMIT.limit({ key: owner })).success, 429);
      const image = await snapshot(
        {
          origin: JSON.parse(project.config).origin,
          width,
          path: pagePath,
          discover: discover === true,
        },
        env.launchBrowser,
      ).catch(() => null);
      check(image, 422);
      if (discover === true) return reply(image);
      return new Response(image, {
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (action === "draft") {
      const draft = await db(
        "SELECT revision,config,updated FROM drafts WHERE project=?",
        id,
      ).first();
      if (method === "GET")
        return reply(
          draft ? { ...draft, config: JSON.parse(draft.config) } : null,
        );
      check(method === "PUT" || method === "DELETE", 405);
      const data = await body(req);
      check(
        data.revision === project.revision &&
          data.updated === (draft?.updated ?? null),
        409,
      );
      if (method === "DELETE") {
        check(
          await db(
            "DELETE FROM drafts WHERE project=? AND updated=? AND EXISTS(SELECT 1 FROM projects WHERE id=? AND owner=? AND revision=?) RETURNING project",
            id,
            data.updated,
            id,
            owner,
            data.revision,
          ).first(),
          409,
        );
        return reply({ deleted: true });
      }
      const c = config(data.config);
      const saved = await db(
        `INSERT INTO drafts(project,revision,config,updated) SELECT id,revision,?,? FROM projects
        WHERE id=? AND owner=? AND revision=? AND (? IS NULL OR EXISTS(SELECT 1 FROM drafts WHERE project=? AND updated=?))
        ON CONFLICT(project) DO UPDATE SET revision=excluded.revision, config=excluded.config,updated=excluded.updated WHERE drafts.updated=? RETURNING updated`,
        JSON.stringify(c),
        Math.max(Date.now(), (data.updated ?? 0) + 1),
        id,
        owner,
        data.revision,
        data.updated,
        id,
        data.updated,
        data.updated,
      ).first();
      check(saved, 409);
      return reply(saved);
    }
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
        insights: {
          ...insights(recent),
          funnel: await db(
            "SELECT shown,answered FROM notice_counts WHERE project=? AND revision=?",
            id,
            project.revision,
          ).first(),
        },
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
        "UPDATE projects SET revision=revision+1,config=? WHERE id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM project_controls WHERE project=projects.id AND approvals=1) RETURNING revision",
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
        "SELECT revision,config FROM history WHERE project=? ORDER BY revision DESC" +
          (url.searchParams.get("latest") === "1" ? " LIMIT 1" : ""),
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
    if (e?.message?.includes("Workspace project limit reached"))
      return reply(
        {
          error:
            "Workspace project limit reached. Remove a project or contact your operator.",
        },
        409,
      );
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
