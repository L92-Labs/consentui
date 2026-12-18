import { audit, scanOptions } from "./audit.mjs";
import { summary } from "../server/monitor.mjs";
import { pathToFileURL } from "node:url";

export async function monitor(env, scan = audit, request = fetch) {
  const site = new URL(env.CONSENTUI_SITE);
  const project = env.CONSENTUI_PROJECT;
  const base = new URL(
    env.CONSENTUI_BASE || "https://consentui-beta.loiu92.workers.dev",
  );
  if (
    base.username ||
    base.password ||
    (base.protocol !== "https:" &&
      !(
        base.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(base.hostname)
      ))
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
        "/editor.js",
        "/versions.js",
        "/governance.js",
        "/install.js",
        "/tags.js",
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
  let sanitized;
  try {
    sanitized = summary(await scan(site.href, scanOptions(env)));
  } catch {
    // The runner may encounter initialization, navigation or browser errors.
  }
  sanitized ??= summary({ unavailable: true });
  checks.browser = sanitized.state === "pass";
  if (project) {
    try {
      const report =
        sanitized.state === "unavailable"
          ? { unavailable: true }
          : { results: sanitized.checks, newVendors: sanitized.newVendors };
      const res = await call("/api/monitor/" + project, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + env.CONSENTUI_MONITOR_KEY,
        },
        body: JSON.stringify({ origin: site.origin, ...report }),
      });
      checks.upload = res.status === 201;
    } catch {
      checks.upload = false;
    }
  }
  const failed = Object.keys(checks).filter((check) => !checks[check]);
  const result = { checks, report: sanitized, ok: failed.length === 0 };
  if (failed.length && env.CONSENTUI_ALERT_WEBHOOK) {
    result.notification = (await notifyFailure(
      env.CONSENTUI_ALERT_WEBHOOK,
      request,
      {
        event: "consentui.monitor.failed",
        failed,
        state: sanitized.state,
        newVendorCount: sanitized.newVendors?.length ?? 0,
      },
    ))
      ? "sent"
      : "failed";
  }
  return result;
}

async function notifyFailure(endpoint, request, payload) {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.username || url.password || url.hash)
      return false;
    const res = await request(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const result = await monitor(process.env);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
