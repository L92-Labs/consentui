#!/usr/bin/env node
// Operator-only consent QA across approved pages of a site you own.
// Local CLI. Reuses check-node `read` (public address + HTTPS, no redirects)
// and check-browser `inspectSite`. Never scans without an explicit approval.
import { writeFile, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { target } from "../server/check-browser.mjs";

export const LIMITS = [10, 50, 100];
const MAX_SITEMAP_BYTES = 5e6;
const MAX_SITEMAPS = 5;

export class UsageError extends Error {}

export function parseArgs(argv) {
  const opts = { limit: 10, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i],
      v = () => {
        const x = argv[++i];
        if (x === undefined) throw new UsageError(`${k} needs a value`);
        return x;
      };
    if (k === "--site") opts.site = v();
    else if (k === "--approve") opts.approve = v();
    else if (k === "--limit") opts.limit = Number(v());
    else if (k === "--sitemap") opts.sitemap = v();
    else if (k === "--pages") opts.pages = v();
    else if (k === "--out") opts.out = v();
    else if (k === "--dry-run") opts.dryRun = true;
    else throw new UsageError(`unknown option ${k}`);
  }
  if (!opts.site) throw new UsageError("--site is required");
  if (!LIMITS.includes(opts.limit))
    throw new UsageError("--limit must be 10, 50 or 100");
  let site;
  try {
    site = target(opts.site);
  } catch {
    throw new UsageError("--site must be a public HTTPS origin");
  }
  if (opts.approve !== site.hostname)
    throw new UsageError(
      `--approve ${site.hostname} is required: confirm you own and operate this site`,
    );
  opts.site = site;
  return opts;
}

// Only same-origin HTTPS pages pass, deduplicated, without fragments.
export function samePages(site, urls, limit) {
  const out = new Map();
  for (const raw of urls) {
    if (out.size >= limit) break;
    let u;
    try {
      u = target(new URL(String(raw).trim(), site).href);
    } catch {
      continue;
    }
    if (u.origin !== site.origin) continue;
    if (/\.(xml|pdf|jpe?g|png|gif|webp|svg|zip|css|js)$/i.test(u.pathname))
      continue;
    out.set(u.href, u);
  }
  return [...out.values()];
}

export function parseSitemap(xml) {
  const locs = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\]]+?)(?:\]\]>)?\s*<\/loc>/gi)]
    .map((m) => m[1].replaceAll("&amp;", "&"));
  return { index: /<sitemapindex[\s>]/i.test(xml), locs };
}

async function text(read, url, signal) {
  const res = await read(url, signal);
  if (res.status !== 200) {
    await res.body?.cancel();
    throw Error(`sitemap ${res.status}`);
  }
  const chunks = [];
  let n = 0;
  for await (const c of res.body ?? []) {
    n += c.length;
    if (n > MAX_SITEMAP_BYTES) throw Error("sitemap too large");
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// Reads sitemap.xml (or --sitemap) and one level of sitemap index.
export async function discover(site, { read, sitemap, limit, signal }) {
  const start = target(new URL(sitemap ?? "/sitemap.xml", site).href);
  if (start.origin !== site.origin) throw Error("sitemap must be same-origin");
  const first = parseSitemap(await text(read, start, signal));
  let locs = first.locs;
  if (first.index) {
    locs = [];
    const children = [];
    for (const l of first.locs) {
      try {
        const u = target(new URL(l, site).href);
        if (u.origin === site.origin && children.length < MAX_SITEMAPS) children.push(u);
      } catch {}
    }
    for (const s of children) {
      const child = parseSitemap(await text(read, s, signal));
      locs.push(...child.locs);
      if (locs.length >= limit * 4) break;
    }
  }
  return samePages(site, [site.href, ...locs], limit);
}

// Template key: first path segment + numeric/slug collapse. "/blog/a" ~ "/blog/b".
export function templateKey(url) {
  const parts = new URL(url).pathname.split("/").filter(Boolean);
  if (!parts.length) return "/";
  return (
    "/" +
    parts
      .map((p, i) => (i === 0 ? p : /^\d+$/.test(p) ? ":id" : ":slug"))
      .join("/")
  );
}

const ANALYTICS_GRANTED = /^G1[01-]1$/;

// basic: no Google pings before consent, pings after accept.
// advanced: cookieless pings (gcs analytics denied) before consent.
// leak: pings with analytics granted before consent.
// missing: Google pings without any consent default.
export function googleMode(results) {
  const by = Object.fromEntries(results.map((r) => [r.scenario, r]));
  const before = [by.initial, by.reject].filter((r) => r?.observed);
  const accept = by.accept;
  const beforeHits = before.flatMap((r) => r.hits ?? []);
  const hasDefault = results.some((r) => r.google?.default);
  const anyHits = results.some((r) => r.hits?.length);
  if (!anyHits && !hasDefault) return "none";
  if (beforeHits.some((h) => ANALYTICS_GRANTED.test(h.gcs ?? ""))) return "leak";
  if (anyHits && !hasDefault) return "missing";
  if (beforeHits.length) return "advanced";
  if (accept?.hits?.length) return "basic";
  return "basic";
}

export function remediation(page) {
  const out = [];
  const m = page.google;
  if (m === "leak")
    out.push(
      "Set gtag('consent','default',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'}) before the Google tag loads.",
    );
  if (m === "missing")
    out.push(
      "Add a Consent Mode v2 default command before gtag/GTM and update it from the banner choice.",
    );
  if (m === "advanced")
    out.push(
      "Advanced mode sends cookieless pings before consent; confirm this is in your policy, or switch to basic mode by loading Google tags only after accept.",
    );
  if (page.preConsentVendors?.length)
    out.push(
      `Seen before consent (after scroll): ${page.preConsentVendors.join(", ")}. Gate these tags, including lazy/scroll loaders, on the consent state.`,
    );
  if (page.choices && !page.choices.reject)
    out.push("Reject control not found or not working: add a first-layer Reject all button.");
  if (page.drift?.length)
    out.push(`Differs from its template (${page.drift.join(", ")}): use the same consent setup on every page of this template.`);
  return out;
}

function summarize(url, report) {
  const results = report.results ?? [];
  const by = Object.fromEntries(results.map((r) => [r.scenario, r]));
  const initial = by.initial ?? by.reject;
  const preConsentVendors = [
    ...new Set([...(initial?.requests ?? []), ...(initial?.storage ?? [])]),
  ];
  const page = {
    url: url.href,
    template: templateKey(url),
    status: results.length > 0 && results.every((r) => r.observed) ? "observed" : "incomplete",
    google: googleMode(results),
    preConsentVendors,
    afterScroll: initial?.afterScroll ?? { scrolled: false, vendors: [] },
    choices: {
      reject: !!by.reject?.observed,
      accept: !!by.accept?.observed,
    },
    fingerprint: [
      googleMode(results),
      [...preConsentVendors].sort().join("+"),
      by.reject?.observed ? "R" : "-",
    ].join("|"),
  };
  return page;
}

// Pages sharing a template should share a consent fingerprint; flag outliers.
export function compareTemplates(pages) {
  const groups = new Map();
  for (const p of pages) {
    if (p.status === "unavailable") continue;
    (groups.get(p.template) ?? groups.set(p.template, []).get(p.template)).push(p);
  }
  const templates = [];
  for (const [key, list] of groups) {
    const counts = new Map();
    for (const p of list) counts.set(p.fingerprint, (counts.get(p.fingerprint) ?? 0) + 1);
    const base = [...counts].sort((a, b) => b[1] - a[1])[0][0];
    const [bg, bv, br] = base.split("|");
    for (const p of list) {
      if (p.fingerprint === base) continue;
      const [g, v, r] = p.fingerprint.split("|");
      p.drift = [
        g !== bg && `google ${g} vs ${bg}`,
        v !== bv && "pre-consent vendors",
        r !== br && "reject control",
      ].filter(Boolean);
    }
    templates.push({
      key,
      pages: list.length,
      drift: list.filter((p) => p.drift?.length).map((p) => p.url),
    });
  }
  return templates;
}

export async function inspectPages(opts, deps) {
  const signal = deps.signal ?? AbortSignal.timeout(30 * 60 * 1000);
  const urls = opts.pageList
    ? samePages(opts.site, opts.pageList, opts.limit)
    : await discover(opts.site, { read: deps.read, sitemap: opts.sitemap, limit: opts.limit, signal });
  if (opts.dryRun)
    return { format: "consentui-inspect-pages/1", dryRun: true, origin: opts.site.origin, pages: urls.map((u) => ({ url: u.href, template: templateKey(u) })) };
  const launch = deps.launch;
  const pages = [];
  for (const url of urls) {
    try {
      const report = await deps.inspectSite(url, {
        launch,
        read: deps.read,
        signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
        journey: true,
        scroll: true,
      });
      pages.push(summarize(url, report));
    } catch (e) {
      pages.push({ url: url.href, template: templateKey(url), status: "unavailable", error: ["budget", "timeout", "redirect", "page"].includes(e?.message) ? e.message : "unavailable" });
    }
  }
  const templates = compareTemplates(pages);
  for (const p of pages) {
    if (p.status !== "unavailable") p.remediation = remediation(p);
    delete p.fingerprint;
  }
  const findings = pages.filter((p) => p.remediation?.length).length;
  return {
    format: "consentui-inspect-pages/1",
    origin: opts.site.origin,
    limit: opts.limit,
    pages,
    templates,
    summary: {
      pages: pages.length,
      unavailable: pages.filter((p) => p.status === "unavailable").length,
      withFindings: findings,
      google: Object.fromEntries(
        ["basic", "advanced", "leak", "missing", "none"].map((m) => [m, pages.filter((p) => p.google === m).length]),
      ),
    },
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    console.error(
      `${e.message}\nUsage: node tools/inspect-pages.mjs --site https://example.com --approve example.com [--limit 10|50|100] [--sitemap URL] [--pages file.txt] [--out report.json] [--dry-run]`,
    );
    process.exit(64);
  }
  if (opts.pages) opts.pageList = (await readFile(opts.pages, "utf8")).split(/\r?\n/).filter(Boolean);
  const [{ read, launchIsolated }, { inspectSite }] = await Promise.all([
    import("../server/check-node.mjs"),
    import("../server/check-browser.mjs"),
  ]);
  const report = await inspectPages(opts, { read, launch: launchIsolated, inspectSite });
  const json = JSON.stringify(report, null, 2) + "\n";
  if (opts.out) await writeFile(opts.out, json, { flag: "wx", mode: 0o600 });
  else process.stdout.write(json);
  if (!report.dryRun && (report.summary.withFindings || report.summary.unavailable)) process.exitCode = 2;
}
