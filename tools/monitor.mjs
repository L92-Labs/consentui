import { audit, scanOptions } from "./audit.mjs";
import { summary } from "../server/monitor.mjs";
import { pathToFileURL } from "node:url";
import { createHmac } from "node:crypto";
import { monitorEvidence } from "./scan-evidence.mjs";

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
        "/bulletins.js",
        "/consent.js",
        "/center.js",
        "/studio.js",
        "/canvas.js",
        "/canvas.css",
        "/enterprise.js",
        "/import.js",
        "/status.js",
        "/status.css",
        "/workspace.css",
        "/index.js",
        "/style.css",
        "/dashboard.js",
        "/access.js",
        "/passkeys.js",
        "/passkeys.css",
        "/theme.js",
        "/overview.js",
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
  let evidence, sanitized;
  try {
    evidence = monitorEvidence(await scan(site.href, scanOptions(env)));
    sanitized = summary(evidence);
  } catch {
    // The runner may encounter initialization, navigation or browser errors.
  }
  sanitized ??= summary({ unavailable: true });
  checks.browser = sanitized.state === "pass";
  if (project) {
    try {
      const report =
        !sanitized.coverage && sanitized.state === "unavailable"
          ? { unavailable: true }
          : evidence.pageReports
            ? evidence
            : { results: sanitized.checks, newVendors: sanitized.newVendors };
      const res = await call("/api/monitor/" + project, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + env.CONSENTUI_MONITOR_KEY,
        },
        body: JSON.stringify({
          origin: site.origin,
          ...report,
          runner: env.CONSENTUI_RUNNER || undefined,
        }),
      });
      checks.upload = res.status === 201;
    } catch {
      checks.upload = false;
    }
  }
  const failed = Object.keys(checks).filter((check) => !checks[check]);
  const result = { checks, report: sanitized, ok: failed.length === 0 };
  if (!failed.length) return result;
  const payload = {
    event: "consentui.monitor.failed",
    failed,
    state: sanitized.state,
    newVendorCount: sanitized.newVendors?.length ?? 0,
  };
  const message =
    "ConsentUI monitor needs attention. Failed checks: " +
    failed.join(", ") +
    ". Scan: " +
    payload.state +
    ".";
  if (env.CONSENTUI_EMAIL_TO) {
    const { spawn } = await import("node:child_process");
    const to = env.CONSENTUI_EMAIL_TO;
    const sent =
      /^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(to) &&
      (await new Promise((resolve) => {
        const child = spawn("/usr/sbin/sendmail", ["-i", "-t"], {
          stdio: ["pipe", "ignore", "ignore"],
          timeout: 8000,
          env: { PATH: "/usr/bin:/bin" },
        });
        child.once("error", () => resolve(false));
        child.stdin.on("error", () => resolve(false));
        child.once("close", (code) => resolve(code === 0));
        child.stdin.end(
          "To: " +
            to +
            "\nSubject: ConsentUI monitor failed\n\n" +
            message +
            "\n",
        );
      }));
    (result.notifications ??= {}).email = sent ? "sent" : "failed";
  }
  const deliveries = [
    [
      "webhook",
      env.CONSENTUI_ALERT_WEBHOOK,
      payload,
      env.CONSENTUI_ALERT_SECRET,
    ],
    ["slack", env.CONSENTUI_SLACK_WEBHOOK, { text: message }],
    [
      "discord",
      env.CONSENTUI_DISCORD_WEBHOOK,
      { content: message, allowed_mentions: { parse: [] } },
    ],
  ];
  await Promise.all(
    deliveries.map(async ([channel, url, body, secret]) => {
      if (!url) return;
      const attempts =
        env.CONSENTUI_ALERT_RETRIES === "2"
          ? 3
          : env.CONSENTUI_ALERT_RETRIES === "1"
            ? 2
            : 1;
      let status = "failed";
      for (let i = 0; i < attempts; i++) {
        if (i) await new Promise((resolve) => setTimeout(resolve, i * 500));
        const sent = await notifyFailure(url, request, body, channel, secret);
        (result.deliveries ??= []).push({
          channel,
          attempt: i + 1,
          sent,
          time: new Date().toISOString(),
        });
        if (sent) {
          status = "sent";
          break;
        }
      }
      if (channel === "webhook") result.notification = status;
      else (result.notifications ??= {})[channel] = status;
    }),
  );
  return result;
}

async function notifyFailure(endpoint, request, payload, channel, secret) {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.username || url.password || url.hash)
      return false;
    if (
      channel === "slack" &&
      (!["hooks.slack.com", "hooks.slack-gov.com"].includes(url.host) ||
        !url.pathname.startsWith("/services/"))
    )
      return false;
    if (
      channel === "discord" &&
      (!["discord.com", "discordapp.com"].includes(url.host) ||
        !url.pathname.startsWith("/api/webhooks/"))
    )
      return false;
    const headers = { "Content-Type": "application/json" };
    const body = JSON.stringify(payload);
    if (secret) {
      if (secret.length < 32) return false;
      const timestamp = String(Math.floor(Date.now() / 1000));
      const digest = createHmac("sha256", secret)
        .update(timestamp + "." + body)
        .digest("hex");
      headers["X-ConsentUI-Timestamp"] = timestamp;
      headers["X-ConsentUI-Signature"] = "sha256=" + digest;
    }
    const res = await request(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers,
      body,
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
