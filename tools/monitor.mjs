import { profiles, journey, compareEvidence } from "./journeys.mjs";
import { audit, scanOptions } from "./audit.mjs";
import {
  maxScanPages,
  summary,
  verificationCounts,
} from "../server/monitor.mjs";
import { pathToFileURL } from "node:url";
import { createHmac } from "node:crypto";
import { monitorEvidence } from "./scan-evidence.mjs";

import { mkdir, readdir, lstat, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";

async function screenshotPaths(env) {
  const dir = resolve(env.CONSENTUI_EVIDENCE_DIR);
  const days = Number(env.CONSENTUI_EVIDENCE_DAYS || 7);
  if (!Number.isInteger(days) || days < 1 || days > 90)
    throw Error("Invalid evidence retention");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const folder = await lstat(dir);
  if (!folder.isDirectory() || folder.mode & 0o077)
    throw Error("Use a private evidence directory");
  const cutoff = Date.now() - days * 86400000;
  for (const file of await readdir(dir, { withFileTypes: true })) {
    if (
      !file.isFile() ||
      !/^consentui-[a-f0-9-]{36}-[1-5](?:-diff)?\.png$/.test(file.name)
    )
      continue;
    const path = resolve(dir, file.name);
    try {
      if ((await lstat(path)).mtimeMs < cutoff) await unlink(path);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  const run = randomUUID();
  return Array.from({ length: maxScanPages }, (_, i) =>
    resolve(dir, `consentui-${run}-${i + 1}.png`),
  );
}

// Project even injected/pre-normalized reports onto the wire schema.
function uploadEvidence(raw) {
  const evidence = monitorEvidence(raw);
  if (!Array.isArray(evidence.pageReports)) return evidence;
  return {
    inventory: evidence.inventory,
    newVendors: evidence.newVendors,
    pageReports: evidence.pageReports.map((page, i) => {
      if (page.unavailable === true) return { unavailable: true };
      const qa =
        raw.pages?.[i]?.results?.find((row) => row.scenario === "initial")
          ?.dialogQA ?? page.dialogQA;
      return {
        banner: page.banner,
        proxy: page.proxy,
        ...(page.verification !== undefined && {
          verification: verificationCounts(page.verification),
        }),
        ...(qa !== undefined && {
          dialogQA: {
            accessible: qa.accessible,
            equalProminence: qa.equalProminence,
          },
        }),
        results: page.results.map(
          ({ scenario, complete, matches, granted, delayedMatches }) => ({
            scenario,
            complete,
            matches,
            granted,
            delayedMatches,
          }),
        ),
      };
    }),
  };
}

export async function monitor(env, scan = audit, request = fetch) {
  const matrix = profiles(env);
  if (!matrix.length) return run(env, scan, request);
  const runs = [];
  for (const { runner, browserContext } of matrix) {
    const result = await run(
      { ...env, CONSENTUI_RUNNER: runner },
      scan,
      request,
      browserContext,
    );
    runs.push({ runner, ...result });
  }
  return { ok: runs.every((r) => r.ok), runs };
}

async function run(env, scan, request, browserContext) {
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
  if (
    env.CONSENTUI_RUNNER &&
    !/^[A-Za-z0-9_-]{1,32}$/.test(env.CONSENTUI_RUNNER)
  )
    throw Error("Invalid runner label");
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
        "/visitor.js",
        "/builder3.js",
        "/builder3.css",
        "/catalog19.js",
        "/catalog20.js",
        "/agency-alpha3.js",
        "/evidence.js",
        "/agency-portfolio.js",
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
        "/field.css",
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
  let evidence, sanitized, visual;
  if (env.CONSENTUI_BASELINE_DIR) checks.visual = false;
  try {
    const options = scanOptions(env);
    options.browserContext = browserContext;
    options.journey = journey(env, options);
    if (env.CONSENTUI_EVIDENCE_DIR)
      options.bannerFiles = await screenshotPaths(env);
    const raw = await scan(site.href, options);
    evidence = uploadEvidence(raw);
    sanitized = summary(evidence);
    if (
      sanitized &&
      env.CONSENTUI_BASELINE_DIR &&
      options.bannerFiles &&
      raw.pages?.length
    ) {
      visual = await compareEvidence(
        env,
        options.bannerFiles,
        raw.pages.map((p) => p.path),
      );
      sanitized.visual = visual.counts;
      checks.visual = !visual.counts.missing && !visual.counts.changed;
      if (!checks.visual && sanitized.state === "pass")
        sanitized.state = "review";
    }
  } catch {
    // The runner may encounter initialization, navigation or browser errors.
  }
  sanitized ??= summary({ unavailable: true });
  if (checks.visual === false && !visual && sanitized.coverage) {
    visual = {
      counts: { changed: 0, compared: 0, missing: sanitized.coverage.pages },
      details: [],
    };
    sanitized.visual = visual.counts;
    if (sanitized.state === "pass") sanitized.state = "review";
  }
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
          visual: visual?.counts,
          ...report,
          runner: env.CONSENTUI_RUNNER || undefined,
        }),
      });
      checks.upload = res.status === 201;
      if (
        checks.upload &&
        res.headers.get("content-type")?.includes("application/json")
      ) {
        const report = await res.json();
        if (report?.rateAnomaly === true) {
          sanitized.rateAnomaly = true;
          checks.consentRate = false;
        }
        if (
          Number.isSafeInteger(report?.newVendorCount) &&
          report.newVendorCount > 0 &&
          report.newVendorCount <= 10000
        ) {
          sanitized.newVendorCount = report.newVendorCount;
          checks.newTrackers = false;
        }
        if (
          (sanitized.rateAnomaly || sanitized.newVendorCount) &&
          sanitized.state === "pass"
        )
          sanitized.state = "review";
      }
    } catch {
      checks.upload = false;
    }
  }
  const failed = Object.keys(checks).filter((check) => !checks[check]);
  const result = { checks, report: sanitized, ok: failed.length === 0 };
  if (visual) result.visualEvidence = visual.details;
  if (!failed.length) return result;
  const payload = {
    event: "consentui.monitor.failed",
    failed,
    state: sanitized.state,
    newVendorCount: Math.max(
      sanitized.newVendors?.length ?? 0,
      sanitized.newVendorCount ?? 0,
    ),
    ...(browserContext && { profile: env.CONSENTUI_RUNNER }),
  };
  const message =
    "ConsentUI monitor needs attention. Failed checks: " +
    failed.join(", ") +
    ". Scan: " +
    payload.state +
    "." +
    (payload.profile ? " Profile: " + payload.profile + "." : "") +
    (payload.newVendorCount
      ? " New or unapproved trackers: " + payload.newVendorCount + "."
      : "") +
    (checks.consentRate === false
      ? " Consent rate changed unexpectedly."
      : "") +
    (checks.visual === false
      ? " Check screenshot differences and baseline availability."
      : "");
  const deliveries = [
    ["email", env.CONSENTUI_EMAIL_TO],
    [
      "webhook",
      env.CONSENTUI_ALERT_WEBHOOK,
      payload,
      env.CONSENTUI_ALERT_SECRET,
    ],
    ["slack", env.CONSENTUI_SLACK_WEBHOOK, { text: message }],
    [
      "teams",
      env.CONSENTUI_TEAMS_WEBHOOK,
      {
        type: "message",
        attachments: [
          {
            contentType: "application/vnd.microsoft.card.adaptive",
            contentUrl: null,
            content: {
              type: "AdaptiveCard",
              version: "1.2",
              body: [{ type: "TextBlock", text: message, wrap: true }],
            },
          },
        ],
      },
    ],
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
        const sent =
          channel === "email"
            ? await sendEmail(env, message, request)
            : await notifyFailure(url, request, body, channel, secret);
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

async function sendEmail(env, message, request) {
  const { spawn } = await import("node:child_process");
  const to = env.CONSENTUI_EMAIL_TO;
  if (!/^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(to)) return false;
  if (env.CONSENTUI_EMAIL_WEBHOOK) {
    if (!env.CONSENTUI_EMAIL_SECRET) return false;
    return notifyFailure(
      env.CONSENTUI_EMAIL_WEBHOOK,
      request,
      { to, subject: "ConsentUI monitor failed", text: message },
      "email",
      env.CONSENTUI_EMAIL_SECRET,
    );
  }
  return await new Promise((resolve) => {
    const child = spawn("/usr/sbin/sendmail", ["-i", "-t"], {
      stdio: ["pipe", "ignore", "ignore"],
      timeout: 8000,
      env: { PATH: "/usr/bin:/bin" },
    });
    child.once("error", () => resolve(false));
    child.stdin.on("error", () => resolve(false));
    child.once("close", (code) => resolve(code === 0));
    child.stdin.end(
      "To: " + to + "\nSubject: ConsentUI monitor failed\n\n" + message + "\n",
    );
  });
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
    if (
      channel === "teams" &&
      (!/\.(?:environment\.api\.powerplatform\.com|logic\.azure\.com|webhook\.office\.com)$/.test(
        url.host,
      ) ||
        url.pathname === "/")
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
