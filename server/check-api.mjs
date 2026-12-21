import { profiles } from "../docs/check-profiles.js";
import { createClient } from "./smart-router.mjs";
import { guidance, planControls, planRepeats } from "./check-guidance.mjs";
import { inspectSite, target } from "./check-browser.mjs";

export const reportPath = /^\/checker\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/;

async function saveReport(db, report) {
  // Save only server-generated evidence. Never accept a client-supplied report.
  const { origin, pageScope, results, suggestions, profile, network, skipped, ai, deep, pageChecks, device } = report;
  const created = Date.now(), expires = created + 86400000;
  const payload = JSON.stringify({origin, pageScope, results, suggestions, profile, network, skipped, ai, deep, pageChecks, device, created, expires});
  if (new TextEncoder().encode(payload).length > 512000) return null;
  const id = crypto.randomUUID();
  await db.prepare("DELETE FROM checker_reports WHERE expires<=?").bind(created).run();
  await db.prepare("INSERT INTO checker_reports(id,expires,payload) VALUES(?,?,?)").bind(id,expires,payload).run();
  return {id, created, expires};
}

export async function checker(req, env, adapter) {
  const origin = req.headers.get("origin"),
    base = new URL(req.url).origin;
  const allowed = [base, ...(adapter.origins || [])];
  const headers = {
    "cache-control": "no-store",
    vary: "Origin",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  };
  const reply = (data, status = 200) =>
    Response.json(data, { status, headers });
  const fail = (error, status) => reply({ error }, status);
  if (origin && !allowed.includes(origin))
    return fail("Unrecognized checker origin.", 403);
  if (origin) headers["access-control-allow-origin"] = origin;
  if (new URL(req.url).pathname.startsWith("/api/check/reports/")) {
    const id = reportPath.exec(new URL(req.url).pathname.replace("/api/check/reports/", "/checker/"))?.[1];
    headers["x-robots-tag"] = "noindex, nofollow";
    if (req.method !== "GET" || !id || !env.DB) return fail("Report unavailable.", 404);
    try {
      const row = await env.DB.prepare("SELECT payload FROM checker_reports WHERE id=? AND expires>?").bind(id, Date.now()).first();
      return row ? reply(JSON.parse(row.payload)) : fail("Report unavailable.", 404);
    } catch { return fail("Report unavailable.", 503); }
  }
  const siteKey = env.TURNSTILE_SITE_KEY || null;
  if (!!siteKey !== !!env.TURNSTILE_SECRET)
    return fail("Incomplete verification configuration.", 503);
  const path = new URL(req.url).pathname;
  if (
    path === "/api/check/challenge" &&
    req.method === "GET" &&
    siteKey &&
    /^[\w-]+$/.test(siteKey)
  ) {
    const nonce = crypto.randomUUID();
    return new Response(
      `<!doctype html><meta name="referrer" content="no-referrer"><script nonce="${nonce}">function ready(token){for(const origin of ${JSON.stringify(allowed)})parent.postMessage({type:'consentui-token',token},origin)}</script><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script><div class="cf-turnstile" data-sitekey="${siteKey}" data-action="consent_check" data-callback="ready"></div>`,
      {
        headers: {
          ...headers,
          "content-type": "text/html;charset=utf-8",
          "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; frame-ancestors ${allowed.join(" ")};style-src 'unsafe-inline'`,
        },
      },
    );
  }
  if (path !== "/api/check") return fail("Not found.", 404);
  if (req.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: {
        ...headers,
        "access-control-allow-methods": "GET, POST",
        "access-control-allow-headers": "Content-Type",
      },
    });
  const provider = env.DB && createClient(env)?.provider;
  const runners = ["eu", "asia", "us"].filter(id => adapter.runners?.[id]);
  if (req.method === "GET")
    return reply({ ...(provider ? {ai:{available:true,provider}} : {}), siteKey, dashboard: adapter.dashboard || null, ...(runners.length ? { runners } : {}) });
  if (req.method !== "POST") return fail("POST required.", 405);
  if (
    !origin ||
    !/^application\/json(?:;|$)/i.test(req.headers.get("content-type") || "")
  )
    return fail("Use the consent checker form.", 403);
  let data, url, profile;
  try {
    const reader = req.body.getReader(),
      decoder = new TextDecoder();
    let raw = "",
      size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if ((size += value.length) > 6144) {
        await reader.cancel();
        return fail("Request too large.", 413);
      }
      raw += decoder.decode(value, { stream: true });
    }
    data = JSON.parse(raw + decoder.decode());
    if (data.share !== undefined && typeof data.share !== "boolean") return fail("Invalid sharing option.",400);
    if (data.ai !== undefined && typeof data.ai !== "boolean") return fail("Invalid AI option.",400);
    if (data.runner !== undefined && !runners.includes(data.runner))
      return fail("Choose an available network runner.", 400);
    if (data.pages !== undefined && (typeof data.pages !== "boolean" || (data.pages && data.journey !== true)))
      return fail("Page comparison requires journey mode.",400);
    if (data.deep !== undefined && (typeof data.deep !== "boolean" || (data.deep && data.journey !== true)))
      return fail("Deep audit requires journey mode.", 400);
    if ((data.extended !== undefined && (typeof data.extended !== "boolean" || (data.extended && data.journey !== true))) ||
        (data.journey !== undefined && typeof data.journey !== "boolean") ||
        (data.gpc !== undefined && typeof data.gpc !== "boolean") ||
        (data.region !== undefined && (typeof data.region !== "string" || !Object.hasOwn(profiles, data.region))))
      return fail("Choose a supported browser profile.", 400);
    if (data.journey || data.region || data.gpc)
      profile = { ...profiles[data.region ?? "default"], gpc: data.gpc === true };
    url = target(data.url);
    url.search = "";
    if (data.approved !== true)
      return fail("Confirm permission to check this site.", 400);
  } catch {
    return fail("Enter a public HTTPS website on the default port.", 400);
  }
  try {
    if (siteKey) {
      if (
        typeof data.token !== "string" ||
        !data.token ||
        data.token.length > 2048
      )
        return fail("Complete verification first.", 403);
      const res = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          body: new URLSearchParams({
            secret: env.TURNSTILE_SECRET,
            response: data.token,
          }),
          signal: AbortSignal.timeout(7000),
        },
      );
      const v = await res.json();
      if (
        !v.success ||
        v.hostname !== new URL(base).hostname ||
        v.action !== "consent_check"
      )
        return fail("Verification expired. Retry the check.", 403);
    }
    if (!(await adapter.reserve()))
      return fail(
        "Scan limit reached or scanner busy. Retry later or use the local command.",
        429,
      );
  } catch {
    return fail("Scanner unavailable. Try again later.", 503);
  }
  const controller = new AbortController();
  const controls = data.ai && provider ? [] : null;
  let timer, released = false;
  try {
    const report = await Promise.race([
      data.runner ? adapter.runners[data.runner]({
        url: url.href, journey: data.journey === true, ...(data.pages ? {pages:true} : {}), ...(data.deep ? {deep:true,extended:true} : data.extended ? {extended:true} : {}), profile,
      }, controller.signal) : inspectSite(url, {
        ...adapter, controlSummary: controls,
        ...(data.deep ? {deepBudgetMs:165000, planRepeats:controls ? results => planRepeats(env, results) : undefined} : {}),
        planControls: controls ? (summary) => planControls(env, summary) : undefined,
        journey: data.journey === true, ...(data.pages ? {pages:true} : {}), ...(data.deep ? {deep:true,extended:true} : data.extended ? {extended:true} : {}),
        profile,
        signal: controller.signal,
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(Error("timeout"));
        }, data.deep ? 180000 : data.pages ? 140000 : data.extended ? 118000 : data.journey === true ? 90000 : 60000);
      }),
    ]);
    if (profile) report.profile = profile;
    clearTimeout(timer);
    adapter.release?.();
    released=true;
    if(controls) report.ai=await guidance(env,report,controls);
    if (data.share === true) {
      report.share = env.DB ? await saveReport(env.DB, report).catch(() => null) : null;
    }
    return reply(report);
  } catch (error) {
    console.warn(
      "Checker stopped",
      error.name,
      ["page", "timeout", "budget", "redirect", "url"].includes(error.message)
        ? error.message
        : "browser or network",
    );
    return fail(
      "Could not load this public page. Check the final HTTPS address or use local evidence.",
      422,
    );
  } finally {
    clearTimeout(timer);
    controller.abort();
    if(!released) adapter.release?.();
  }
}
