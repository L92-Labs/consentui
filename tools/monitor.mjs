import { audit } from "./audit.mjs";
import { summary } from "../server/monitor.mjs";
import { pathToFileURL } from "node:url";

export async function monitor(env, scan = audit, request = fetch) {
  const site = new URL(env.CONSENTUI_SITE);
  const project = env.CONSENTUI_PROJECT;
  const base = new URL(
    env.CONSENTUI_BASE || "https://consentui-beta.loiu92.workers.dev",
  );
  if (
    base.protocol !== "https:" &&
    !["localhost", "127.0.0.1"].includes(base.hostname)
  )
    throw Error("Use HTTPS for the monitor endpoint");
  if (
    project &&
    (!/^[a-f0-9-]{36}$/.test(project) || !env.CONSENTUI_MONITOR_KEY)
  )
    throw Error("Invalid project ID or missing monitor key");
  const checks = {};
  const call = async (path, opts = {}) =>
    request(new URL(path, base), {
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      ...opts,
    });
  try {
    const health = await call("/api/health");
    checks.service = health.ok && (await health.json()).status === "ready";
  } catch {
    checks.service = false;
  }
  try {
    const assets = await Promise.all(
      [
        "/client.js",
        "/index.js",
        "/style.css",
        "/dashboard.js",
        "/access.js",
        "/dashboard.css",
        "/monitor.js",
      ].map(async (path) => {
        const r = await call(path);
        return (
          r.ok &&
          r.headers.get("access-control-allow-origin") === "*" &&
          r.headers
            .get("content-type")
            ?.includes(path.endsWith("js") ? "javascript" : "css") &&
          (await r.text()).length > 100
        );
      }),
    );
    checks.assets = assets.every(Boolean);
  } catch {
    checks.assets = false;
  }
  try {
    const r = await call("/api/auth/options");
    const { enabled, signup } = await r.json();
    checks.accounts =
      r.ok &&
      typeof enabled === "boolean" &&
      typeof signup === "boolean" &&
      (env.CONSENTUI_EXPECT_SIGNUP !== "true" || (enabled && signup));
  } catch {
    checks.accounts = false;
  }
  let report;
  try {
    const result = await scan(site.href);
    report = {
      origin: site.origin,
      results: result.results.map(({ complete, scenario, matches }) => ({
        complete,
        scenario,
        matches,
      })),
    };
  } catch {
    report = { origin: site.origin, unavailable: true };
  }
  const sanitized = summary(report);
  checks.browser = sanitized?.state === "pass";
  if (project) {
    const res = await call("/api/monitor/" + project, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + env.CONSENTUI_MONITOR_KEY,
      },
      body: JSON.stringify(report),
    });
    checks.upload = res.status === 201;
  }
  return {
    checks,
    report: sanitized,
    ok: Object.values(checks).every(Boolean),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const result = await monitor(process.env);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
