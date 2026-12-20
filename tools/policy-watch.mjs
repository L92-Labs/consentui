#!/usr/bin/env node
// Human-reviewed monitoring of a curated allowlist of official policy sources.
// It fetches each allowlisted page, normalizes its text, records a digest and
// reports when a page differs from the last human-reviewed digest. A named
// person must review every change. Review aid only: no legal advice, no
// legal status, no automatic approval, no publishing.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const STATE_SCHEMA = "consentui.policy-watch/1";
export const REPORT_SCHEMA = "consentui.policy-watch-report/1";
export const SCOPE =
  "Technical change monitor for official policy source pages. Not legal advice. " +
  "A detected change means the page text differs; it says nothing about what the law requires. " +
  "A review record states only that a named person read the change.";
export const REVIEW_STATEMENT =
  "The reviewer read the changed source text as a technical starting point. " +
  "This record is not legal advice, states no legal status and approves no notice or policy pack.";
export const defaults = { state: join(root, "policies", "watch", "state.json") };

// Curated allowlist. Each entry is an official publisher (EU institutions,
// national regulators, official legislation sites). Only these ids, and only
// final URLs on these exact hosts, are ever fetched or recorded.
export const SOURCES = Object.freeze([
  { id: "eu-gdpr", publisher: "EUR-Lex (Publications Office of the EU)", title: "Regulation (EU) 2016/679 (GDPR)", url: "https://eur-lex.europa.eu/eli/reg/2016/679/oj", regions: ["EU"] },
  { id: "eu-eprivacy", publisher: "EUR-Lex (Publications Office of the EU)", title: "Directive 2002/58/EC (ePrivacy)", url: "https://eur-lex.europa.eu/eli/dir/2002/58/oj", regions: ["EU"] },
  { id: "edpb-consent", publisher: "European Data Protection Board", title: "Guidelines 05/2020 on consent", url: "https://www.edpb.europa.eu/documents/guideline/guidelines-052020-on-consent-under-regulation-2016679_en", regions: ["EU"] },
  { id: "fr-cnil-cookies", publisher: "CNIL", title: "Cookies et autres traceurs", url: "https://www.cnil.fr/fr/cookies-et-autres-traceurs", regions: ["FR"] },
  { id: "uk-pecr-reg6", publisher: "legislation.gov.uk (The National Archives)", title: "PECR 2003 regulation 6", url: "https://www.legislation.gov.uk/uksi/2003/2426/regulation/6", regions: ["GB"] },
  { id: "us-ca-cppa-regs", publisher: "California Privacy Protection Agency", title: "CCPA regulations", url: "https://cppa.ca.gov/regulations/", regions: ["US-CA"] },
  { id: "ca-opc-tracking", publisher: "Office of the Privacy Commissioner of Canada", title: "Online privacy, tracking and cookies", url: "https://www.priv.gc.ca/en/privacy-topics/technology/online-privacy-tracking-cookies/", regions: ["CA"] },
  { id: "br-anpd", publisher: "ANPD (gov.br)", title: "Autoridade Nacional de Proteção de Dados", url: "https://www.gov.br/anpd/pt-br", regions: ["BR"] },
].map(Object.freeze));
export const ALLOWED_HOSTS = Object.freeze([...new Set(SOURCES.map((s) => new URL(s.url).host))].sort());
const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;
const fail = (msg) => { throw new Error(msg); };

export function sourceById(id) {
  const s = SOURCES.find((x) => x.id === id);
  if (!s) fail(`unknown source "${id}"; allowlisted ids: ${SOURCES.map((x) => x.id).join(", ")}`);
  return s;
}
export function allowedUrl(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  return u.protocol === "https:" && !u.username && !u.password && !u.port && ALLOWED_HOSTS.includes(u.host);
}

// ---------- normalization + digest ----------
export function normalize(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(br|p|div|li|tr|h[1-6]|section|article|table|ul|ol|dd|dt)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n") + "\n";
}
export const digest = (text) => "sha256:" + createHash("sha256").update(text).digest("hex");
export const confirmPhrase = (id, d) => `review ${id} ${String(d).replace(/^sha256:/, "").slice(0, 12)}`;

export function lineDiff(before, after, limit = 8) {
  const a = new Set(String(before ?? "").split("\n").filter(Boolean));
  const b = new Set(String(after ?? "").split("\n").filter(Boolean));
  const added = [...b].filter((l) => !a.has(l));
  const removed = [...a].filter((l) => !b.has(l));
  return { added: added.length, removed: removed.length, sampleAdded: added.slice(0, limit), sampleRemoved: removed.slice(0, limit) };
}

// ---------- fetching ----------
// fetcher(url) -> { status, url (final), body }. Tests inject a fixture fetcher.
export async function networkFetcher(url, { timeoutMs = 20000 } = {}) {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    if (!allowedUrl(current)) return { status: 0, url: current, body: "", error: `redirect left allowlist: ${current}` };
    const res = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "consentui-policy-watch/1 (+review aid)", accept: "text/html,application/xhtml+xml" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location"), current).href;
      continue;
    }
    return { status: res.status, url: current, body: res.status === 200 ? await res.text() : "" };
  }
  return { status: 0, url: current, body: "", error: "too many redirects" };
}
export function fixtureFetcher(dir) {
  const map = JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
  return async (url) => {
    const e = map[url];
    if (!e) return { status: 404, url, body: "" };
    return { status: e.status ?? 200, url: e.finalUrl ?? url, body: e.file ? readFileSync(join(dir, e.file), "utf8") : "" };
  };
}

async function observe(source, fetcher) {
  let r;
  try { r = await fetcher(source.url); } catch (e) { r = { status: 0, url: source.url, body: "", error: e.message }; }
  const reasons = [];
  if (r.error) reasons.push(r.error);
  if (!allowedUrl(r.url)) reasons.push(`final URL not on allowlist: ${r.url}`);
  if (r.status !== 200) reasons.push(`HTTP ${r.status}`);
  const text = reasons.length ? "" : normalize(r.body);
  if (!reasons.length && text.trim().length < 200) reasons.push("page text too short to monitor (possible bot challenge)");
  return { id: source.id, url: source.url, finalUrl: r.url, status: r.status, online: !reasons.length, reasons, text, digest: reasons.length ? null : digest(text) };
}

// ---------- state ----------
const emptyState = () => ({ schema: STATE_SCHEMA, scope: SCOPE, sources: {} });
export function loadState(file) {
  if (!existsSync(file)) return emptyState();
  const s = JSON.parse(readFileSync(file, "utf8"));
  if (s.schema !== STATE_SCHEMA || typeof s.sources !== "object") fail(`${file}: not a ${STATE_SCHEMA} file`);
  for (const [id, e] of Object.entries(s.sources)) {
    if (!ID.test(id) || !SOURCES.some((x) => x.id === id)) fail(`${file}: source "${id}" is not on the allowlist`);
    if (e.reviewed && (!e.reviewed.digest || !e.reviewed.reviewer)) fail(`${file}: review for "${id}" is incomplete`);
    if (e.reviewed && e.reviewed.digest !== digest(e.reviewed.text ?? "")) fail(`${file}: reviewed text for "${id}" does not match its digest`);
  }
  return s;
}
function saveState(file, state) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(state, null, 2) + "\n");
}

// ---------- commands ----------
// verify: confirm every allowlisted source is online and on its official host. Writes nothing.
export async function verify({ fetcher = networkFetcher, ids } = {}) {
  const list = ids?.length ? ids.map(sourceById) : SOURCES;
  const results = [];
  for (const s of list) { const o = await observe(s, fetcher); delete o.text; results.push(o); }
  return { schema: REPORT_SCHEMA, command: "verify", status: results.every((r) => r.online) ? "online" : "unreachable", results, scope: SCOPE };
}

// check: fetch and compare against the last reviewed text. Records the latest
// observation (pending) but never moves the reviewed baseline.
export async function check({ fetcher = networkFetcher, state: file = defaults.state, ids, at = new Date().toISOString(), write = true } = {}) {
  const state = loadState(file);
  const list = ids?.length ? ids.map(sourceById) : SOURCES;
  const results = [];
  for (const s of list) {
    const o = await observe(s, fetcher);
    const entry = state.sources[s.id] ?? (state.sources[s.id] = {});
    const reviewed = entry.reviewed;
    let status;
    if (!o.online) status = "unreachable";
    else if (!reviewed) status = "unreviewed";
    else if (reviewed.digest === o.digest) status = "unchanged";
    else status = "changed";
    if (o.online) entry.pending = { digest: o.digest, observedAt: at, finalUrl: o.finalUrl, text: o.text };
    entry.lastCheck = { at, status, httpStatus: o.status, reasons: o.reasons };
    results.push({
      id: s.id, url: s.url, status, reasons: o.reasons, currentDigest: o.digest, reviewedDigest: reviewed?.digest ?? null,
      diff: status === "changed" ? lineDiff(reviewed.text, o.text) : undefined,
      confirm: status === "changed" || status === "unreviewed" ? confirmPhrase(s.id, o.digest) : undefined,
    });
  }
  if (write) saveState(file, state);
  const any = (st) => results.some((r) => r.status === st);
  const status = any("changed") || any("unreviewed") ? "review-required" : any("unreachable") ? "unreachable" : "unchanged";
  return { schema: REPORT_SCHEMA, command: "check", status, checkedAt: at, results, scope: SCOPE };
}

// review: a named person accepts the pending text for one source as the new
// baseline. Refuses in CI, needs the exact typed phrase, never batches.
export function review({ id, reviewer, confirm, note, state: file = defaults.state, at = new Date().toISOString(), env = process.env } = {}) {
  if (env.CI || env.GITHUB_ACTIONS) fail("review refuses to run in CI: a person must run it locally");
  const s = sourceById(id);
  if (!reviewer || !String(reviewer).trim()) fail("--reviewer is required");
  const state = loadState(file);
  const entry = state.sources[s.id];
  if (!entry?.pending) fail(`no pending observation for "${id}"; run check first`);
  if (entry.reviewed?.digest === entry.pending.digest) fail(`"${id}" pending text is already reviewed`);
  const phrase = confirmPhrase(s.id, entry.pending.digest);
  if (confirm !== phrase) fail(`confirmation phrase mismatch; type exactly: --confirm "${phrase}"`);
  const record = {
    digest: entry.pending.digest, text: entry.pending.text, observedAt: entry.pending.observedAt,
    reviewer: String(reviewer).trim(), reviewedAt: at, note: note ? String(note) : undefined,
    previousDigest: entry.reviewed?.digest ?? null, statement: REVIEW_STATEMENT,
  };
  entry.history = [...(entry.history ?? []), { digest: record.digest, previousDigest: record.previousDigest, reviewer: record.reviewer, reviewedAt: at }];
  entry.reviewed = record;
  delete entry.pending;
  saveState(file, state);
  return { schema: REPORT_SCHEMA, command: "review", status: "reviewed", id: s.id, digest: record.digest, reviewer: record.reviewer, reviewedAt: at, statement: REVIEW_STATEMENT };
}

// ---------- output ----------
export function format(report, kind = "text") {
  if (kind === "json") return JSON.stringify(report, null, 2) + "\n";
  const lines = [];
  if (report.command === "review") {
    lines.push(`Reviewed ${report.id} ${report.digest} by ${report.reviewer} at ${report.reviewedAt}.`, report.statement);
    return lines.join("\n") + "\n";
  }
  for (const r of report.results) {
    const tag = r.online === undefined ? r.status : r.online ? "online" : "unreachable";
    if (kind === "github") {
      const level = tag === "unchanged" || tag === "online" ? null : tag === "unreachable" ? "error" : "warning";
      if (level) lines.push(`::${level} title=policy-watch ${r.id}::${tag}${r.reasons?.length ? ": " + r.reasons.join("; ") : ""} (${r.url})`);
      continue;
    }
    lines.push(`${tag.padEnd(11)} ${r.id}  ${r.url}${r.reasons?.length ? "  [" + r.reasons.join("; ") + "]" : ""}`);
    if (r.diff) {
      lines.push(`            +${r.diff.added} / -${r.diff.removed} lines`);
      for (const l of r.diff.sampleRemoved) lines.push(`            - ${l.slice(0, 160)}`);
      for (const l of r.diff.sampleAdded) lines.push(`            + ${l.slice(0, 160)}`);
    }
    if (r.confirm) lines.push(`            review: node tools/policy-watch.mjs review ${r.id} --reviewer "<name>" --confirm "${r.confirm}"`);
  }
  const next = report.status === "review-required" ? "A person must read each change and run review per source. Nothing is approved automatically."
    : report.status === "unreachable" ? "Some sources could not be confirmed online; check them by hand." : "No action.";
  lines.push(kind === "github" ? `::notice title=policy-watch::${report.status}. ${next}` : `\nStatus: ${report.status}. ${next}\n${SCOPE}`);
  return lines.join("\n") + "\n";
}
export const exitCode = (report) => ({ online: 0, unchanged: 0, reviewed: 0, "review-required": 2, unreachable: 3 })[report.status] ?? 1;

// ---------- CLI ----------
function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      if (k === "no-write") { opts.write = false; continue; }
      const v = argv[++i];
      if (v === undefined) fail(`missing value for ${a}`);
      opts[k] = v;
    } else opts._.push(a);
  }
  return opts;
}
const USAGE = `usage: policy-watch.mjs <sources|verify|check|review> [options]
  sources                         list the curated allowlist
  verify [id...]                  confirm sources are online on their official hosts (writes nothing)
  check [id...] [--no-write]      detect changes since the last human review
  review <id> --reviewer NAME --confirm "review <id> <digest12>" [--note TEXT]
options: --state FILE  --fixtures DIR (offline fetcher)  --format text|json|github  --at ISO
exit: 0 ok, 2 review required, 3 unreachable, 1 invalid input
${SCOPE}`;

export async function main(argv = process.argv.slice(2), { stdout = process.stdout, stderr = process.stderr, env = process.env } = {}) {
  try {
    const o = parseArgs(argv);
    const [cmd, ...rest] = o._;
    const kind = o.format ?? "text";
    if (!["text", "json", "github"].includes(kind)) fail(`unknown --format ${kind}`);
    const fetcher = o.fixtures ? fixtureFetcher(resolve(o.fixtures)) : networkFetcher;
    const state = o.state ? resolve(o.state) : defaults.state;
    let report;
    if (cmd === "sources") {
      stdout.write(kind === "json" ? JSON.stringify({ schema: REPORT_SCHEMA, command: "sources", sources: SOURCES, allowedHosts: ALLOWED_HOSTS, scope: SCOPE }, null, 2) + "\n"
        : SOURCES.map((s) => `${s.id.padEnd(17)} ${s.regions.join(",").padEnd(6)} ${s.publisher}: ${s.title}\n${" ".repeat(25)}${s.url}`).join("\n") + "\n");
      return 0;
    } else if (cmd === "verify") report = await verify({ fetcher, ids: rest });
    else if (cmd === "check") report = await check({ fetcher, state, ids: rest, at: o.at, write: o.write !== false });
    else if (cmd === "review") report = review({ id: rest[0], reviewer: o.reviewer, confirm: o.confirm, note: o.note, state, at: o.at, env });
    else { stderr.write(USAGE + "\n"); return cmd ? 1 : 0; }
    stdout.write(format(report, kind));
    return exitCode(report);
  } catch (e) {
    stderr.write(`policy-watch: ${e.message}\n`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = await main();
