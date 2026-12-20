// Local-only MCP review. The operator chooses the root and any extra files.
// Never import repository code, run its scripts or send source to the agent.
import { constants, lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { requestVendor } from "../public/signals.js";

const platforms = [
  [
    "Next.js",
    "next",
    [
      "app/layout.tsx",
      "src/app/layout.tsx",
      "app/layout.jsx",
      "src/app/layout.jsx",
      "app/layout.js",
      "src/app/layout.js",
      "pages/_document.tsx",
      "pages/_document.js",
      "pages/_app.tsx",
      "pages/_app.js",
    ],
  ],
  [
    "Nuxt",
    "nuxt",
    ["app/app.vue", "app.vue", "nuxt.config.ts", "nuxt.config.js"],
  ],
  ["SvelteKit", "@sveltejs/kit", ["src/app.html", "src/routes/+layout.svelte"]],
  ["Astro", "astro", ["src/layouts/Layout.astro", "src/pages/index.astro"]],
  ["Shopify", null, ["layout/theme.liquid"]],
  ["WordPress", null, ["header.php", "functions.php"]],
  ["Vite", "vite", ["index.html"]],
  ["HTML", null, ["index.html", "public/index.html"]],
];
const defaultFiles = [
  "src/main.js",
  "src/main.ts",
  "src/main.jsx",
  "src/main.tsx",
  "src/analytics.js",
  "src/analytics.ts",
  "src/App.tsx",
  "src/App.vue",
  "app.js",
  "main.js",
  "analytics.js",
];
const limit = 256 * 1024;
async function read(root, path) {
  const parts = path.split("/");
  let full = root;
  try {
    for (const part of parts) {
      full = join(full, part);
      if ((await lstat(full)).isSymbolicLink()) throw Error();
    }
    if ((await realpath(full)) !== full) throw Error();
    const file = await open(
      full,
      constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW,
    );
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > limit || stat.nlink !== 1)
        throw Error();
      const buf = Buffer.alloc(stat.size + 1);
      const { bytesRead } = await file.read(buf);
      if (bytesRead !== stat.size || buf.subarray(0, bytesRead).includes(0))
        throw Error();
      return new TextDecoder("utf-8", { fatal: true }).decode(
        buf.subarray(0, bytesRead),
      );
    } finally {
      await file.close();
    }
  } catch (e) {
    if (e.code === "ENOENT") return undefined;
    throw Error(
      "Repository review requires regular, unlinked UTF-8 sources up to 256 KiB.",
    );
  }
}
function extras(value) {
  if (!value) return [];
  try {
    const paths = JSON.parse(value);
    if (
      Array.isArray(paths) &&
      paths.length <= 30 &&
      paths.every(
        (p) =>
          typeof p === "string" &&
          p.length <= 180 &&
          p.split("/").every((part) => /^[a-z0-9_][a-z0-9_.-]*$/i.test(part)) &&
          /\.(html?|tsx?|jsx?|mjs|vue|svelte|astro|liquid|php)$/i.test(p),
      )
    )
      return paths;
  } catch {}
  throw Error(
    "Set CONSENTUI_REVIEW_FILES to a JSON array of up to 30 relative source paths.",
  );
}

const producers = [
  [/\bposthog\s*\.\s*(init|capture|identify)\s*\(/, "PostHog"],
  [/\bposthog\s*\.\s*startSessionRecording\s*\(/, "PostHog Session Replay"],
  [/\bfbq\s*\(/, "Meta Pixel"],
  [/\bgtag\s*\(\s*['"](config|event)['"]/, "Google Analytics"],
  [/\b(?:DD_RUM|datadogRum)\s*\.\s*init\s*\(/, "Datadog RUM"],
  [
    /\b(?:DD_RUM|datadogRum)\s*\.\s*startSessionReplayRecording\s*\(/,
    "Datadog Session Replay",
  ],
  [/\bclarity\s*\(/, "Microsoft Clarity"],
];
function examine(path, source, purposes, add) {
  let installs = 0;
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    installs += (line.match(/\/consent\.js\b|\bmountConsent\s*\(/g) || [])
      .length;
    for (const [pattern, vendor] of producers)
      if (pattern.test(line)) add(path, i + 1, vendor, "review_event_gate");
    for (const match of line.matchAll(/(?:https?:)?\/\/[^\s'"<>`]+/gi)) {
      let vendor;
      try {
        vendor = requestVendor(new URL(match[0], "https://example.invalid"));
      } catch {}
      if (!vendor) continue;
      const prefix = line.slice(Math.max(0, match.index - 2048), match.index);
      const start = prefix.toLowerCase().lastIndexOf("<script");
      const rest = line.slice(match.index, match.index + 2048);
      const end = rest.indexOf(">");
      const tag =
        start > prefix.lastIndexOf(">") && end >= 0
          ? prefix.slice(start) + rest.slice(0, end)
          : "";
      const accepted = /\sdata-consent=["']([^"']+)["']/i
        .exec(tag)?.[1]
        ?.split(/\s+/);
      const declared = /\stype=["']text\/plain["']/i.test(tag) && accepted;
      const expected = purposes.get(vendor);
      const gated =
        declared &&
        expected !== "review" &&
        accepted.includes(expected) &&
        (vendor !== "Microsoft Clarity" || accepted.includes("analytics"));
      add(
        path,
        i + 1,
        vendor,
        gated
          ? "declared_gate"
          : declared
            ? "review_gate_purpose"
            : "review_loader_gate",
      );
    }
  }
  return installs;
}

export async function inspectRepository(env, vendors) {
  if (!env.CONSENTUI_REPOSITORY || !isAbsolute(env.CONSENTUI_REPOSITORY))
    throw Error("Set CONSENTUI_REPOSITORY to an absolute project directory.");
  const root = await realpath(env.CONSENTUI_REPOSITORY).catch(() => null);
  if (!root || root === "/" || !(await lstat(root)).isDirectory())
    throw Error("Invalid project directory.");
  const extra = extras(env.CONSENTUI_REVIEW_FILES);
  let pkg;
  try {
    pkg = JSON.parse((await read(root, "package.json")) ?? "{}");
  } catch {
    throw Error("Cannot inspect package.json.");
  }
  const deps = {
    ...pkg?.dependencies,
    ...pkg?.devDependencies,
    ...pkg?.peerDependencies,
  };
  const sources = new Map();
  const paths = new Set([
    ...platforms.flatMap((p) => p[2]),
    ...defaultFiles,
    ...extra,
  ]);
  for (const path of paths) {
    const text = await read(root, path);
    if (text !== undefined) sources.set(path, text);
    else if (extra.includes(path))
      throw Error("An explicitly configured review file is missing.");
  }
  const [framework, , entries] = platforms.find(
    ([, dep]) => dep && Object.hasOwn(deps, dep),
  ) ??
    platforms.find(
      ([, dep, paths]) => !dep && paths.some((p) => sources.has(p)),
    ) ?? ["Unknown", null, []];
  const entry = entries.find((p) => sources.has(p)) ?? null;
  const findings = [],
    names = new Set();
  let installs = 0,
    total = 0;
  const byName = new Map(vendors.map((v) => [v.name, v.purpose]));
  for (const [path, text] of sources)
    installs += examine(path, text, byName, (file, line, vendor, check) => {
      names.add(vendor);
      total++;
      if (findings.length < 100) findings.push({ file, line, vendor, check });
    });
  const disclosures = vendors
    .filter((v) => names.has(v.name))
    .map(({ name, purpose }) => ({ name, purpose }));
  const purposes = [
    ...new Set(
      disclosures.flatMap((v) =>
        v.name === "Microsoft Clarity"
          ? ["analytics", "replay"]
          : v.purpose === "review"
            ? []
            : [v.purpose],
      ),
    ),
  ];
  return {
    report: {
      framework,
      entry,
      files: [...sources.keys()],
      installs,
      findings,
      omitted: total - findings.length,
      recommendations: { disclosures, purposes },
      manualReview: true,
    },
    entrySource: sources.get(entry),
  };
}

// Emit only allowlisted context. Never include arbitrary nearby lines in a diff.
export function proposeInstallation({ report, entrySource }, install) {
  const { framework, entry, installs } = report;
  const result = {
    framework,
    entry,
    site: install.site,
    publishedRevision: install.publishedRevision,
    reviewRequired: true,
    applied: false,
    patch: null,
  };
  if (installs)
    return {
      ...result,
      action:
        installs === 1
          ? "Review the existing installation before replacing it."
          : "Check for duplicate installations.",
    };
  const snippet =
    framework === "Astro"
      ? install.script.replace("<script ", "<script is:inline ")
      : install.script;
  const manual = {
    ...result,
    snippet,
    action:
      "Place once in the shared document head before optional scripts. Use the framework integration guide and review every direct tracker.",
  };
  if (
    !entry ||
    ![
      "HTML",
      "Vite",
      "Shopify",
      "SvelteKit",
      "Astro",
      "Next.js",
      "WordPress",
    ].includes(framework)
  )
    return manual;
  const lines = entrySource.split("\n");
  const heads = lines.flatMap((line, i) =>
    /^\s*<head>\s*$/i.test(line) ? [i] : [],
  );
  if (
    heads.length !== 1 ||
    entrySource.includes("<!--") ||
    entrySource.includes("\r")
  )
    return manual;
  const i = heads[0],
    next = lines[i + 1];
  if (
    !next ||
    !/^\s*(?:<meta charset=["']utf-8["']\s*\/?>|<\/head>)\s*$/i.test(next)
  )
    return manual;
  if (framework === "Next.js" && !entry.includes("app/layout.")) return manual;
  const indent = lines[i].match(/^\s*/)[0] + "  ";
  const patch = [
    "diff --git a/" + entry + " b/" + entry,
    "--- a/" + entry,
    "+++ b/" + entry,
    "@@ -" + (i + 1) + ",2 +" + (i + 1) + ",3 @@",
    " " + lines[i],
    "+" + indent + snippet,
    " " + next,
    "",
  ].join("\n");
  return {
    ...manual,
    patch,
    action:
      "Review the diff locally and run git apply --check before applying. Gate direct trackers separately, then audit staging before merge.",
  };
}

export function regression(report, audit, previous) {
  const flags = [];
  if (!report.entry) flags.push("unknown_entry");
  if (report.installs !== 1)
    flags.push(report.installs ? "duplicate_install" : "missing_install");
  if (
    report.omitted ||
    report.findings.some((f) => f.check !== "declared_gate")
  )
    flags.push("check_tracker_gates");
  const complete =
    audit.mode === "audit" &&
    audit.pages.length > 0 &&
    audit.pages.every(
      (p) =>
        p.banner &&
        p.results.every((r) => r.complete) &&
        ["initial", "reject", "accept", "withdraw"].every((s) =>
          p.results.some((r) => r.scenario === s),
        ),
    );
  if (!complete) flags.push("incomplete_browser_coverage");
  if (audit.review) flags.push("browser_review");
  const baseline =
    previous?.mode === "audit" &&
    previous.origin === audit.origin &&
    JSON.stringify(previous.pages.map((p) => p.path)) ===
      JSON.stringify(audit.pages.map((p) => p.path));
  const names = (r) => r.suggestions.vendors.map((v) => v.name);
  const added = baseline
    ? names(audit).filter((n) => !names(previous).includes(n))
    : null;
  if (added?.length) flags.push("new_vendors");
  return {
    state: flags.length ? "review" : "pass",
    flags,
    added,
    source: report,
    coverage: audit.coverage,
    verification: audit.verification,
    manualReview: true,
  };
}

// Static, read-only review of a proposed integration change. No network, no file access.
const trackerCalls = [
  ["gtag", /\bgtag\s*\(\s*['"]config['"]/],
  ["Google Tag Manager", /googletagmanager\.com\/(gtm|gtag)/],
  ["Meta Pixel", /\bfbq\s*\(\s*['"]init['"]|connect\.facebook\.net/],
  ["Hotjar", /static\.hotjar\.com|\bhj\s*\(/],
  ["PostHog", /posthog\.init\s*\(/],
  ["Segment", /analytics\.load\s*\(|cdn\.segment\.com/],
  ["Sentry Replay", /replayIntegration\s*\(|new\s+Replay\s*\(/],
];
export function reviewIntegration(text) {
  if (typeof text !== "string" || !text.trim() || text.length > 65536)
    throw Error("Supply up to 64 KiB of source text");
  const findings = [];
  const loader = text.match(/<script[^>]*src=["']([^"']+)\/consent\.js["'][^>]*>/i);
  const client = text.match(/import\s*\([^)]*["']([^"']+)\/client\.js["']/);
  const origin = (loader || client)?.[1];
  if (!origin) findings.push({ code: "missing_loader", severity: "review" });
  else if (!/^https:\/\/[^/@?#]+$/.test(origin) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
    findings.push({ code: "insecure_origin", severity: "review" });
  if (loader && !/data-project=["'][a-f0-9-]{36}["']/.test(loader[0]))
    findings.push({ code: "missing_project", severity: "review" });
  if (client && !/connect\s*\(\s*["'][a-f0-9-]{36}["']/.test(text))
    findings.push({ code: "missing_project", severity: "review" });
  if ((text.match(/\/consent\.js["']/g) || []).length > 1 || (loader && client))
    findings.push({ code: "duplicate_loader", severity: "review" });
  if (client && !/\.destroy\s*\(/.test(text))
    findings.push({ code: "missing_teardown", severity: "warn" });
  const gated = /data-consent=|type=["']text\/plain["']|\bchoice\b|onConsent|hasConsent/.test(text);
  for (const [vendor, pattern] of trackerCalls)
    if (pattern.test(text) && !gated)
      findings.push({ code: "ungated_tracker", vendor, severity: "review" });
  if (/\b(sk|pk|api)[-_]?(live|key)?[-_][A-Za-z0-9]{16,}/i.test(text))
    findings.push({ code: "possible_secret", severity: "review" });
  return {
    result: findings.some((f) => f.severity === "review") ? "review" : findings.length ? "warn" : "pass",
    origin: origin ?? null,
    findings,
    manualReview: true,
    note: "Static text review only. It cannot prove runtime behaviour or legal compliance.",
  };
}
