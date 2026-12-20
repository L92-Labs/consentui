#!/usr/bin/env node
// Versioned regional policy packs: deterministic snapshots, diffs, explicit
// human approval and CI-readable change notices. Review aid only: no legal
// advice, no legal status, no publishing, no network access.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const PACK_SCHEMA = "consentui.policy-pack/1";
export const APPROVAL_SCHEMA = "consentui.policy-approval/1";
export const SCOPE =
  "Technical review aid for regional consent notice routing. Not legal advice. " +
  "It does not decide whether a law applies and records no legal status. " +
  "Review each market with qualified counsel and native speakers before publishing.";
export const APPROVAL_STATEMENT =
  "The reviewer read this pack and its diff as a technical starting point. " +
  "This record is not legal advice and states no legal status. Publishing stays a separate manual step.";
export const defaults = {
  packs: join(root, "policies", "packs"),
  approvals: join(root, "policies", "approvals"),
  sources: join(root, "MARKETS.md"),
};
const CODE = /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/;
const VERSION = /^(\d{4}\.\d{2})\.([1-9]\d{0,5})$/;
const fail = (msg) => { throw new Error(msg); };

// ---------- canonical JSON + digest ----------
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object")
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}
export const canonical = (v) => JSON.stringify(sortKeys(v), null, 2) + "\n";
const sha = (s) => "sha256:" + createHash("sha256").update(s).digest("hex");
export function contentDigest(pack) {
  return sha(canonical({ schema: pack.schema, catalogVersion: pack.catalogVersion, markets: pack.markets }));
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export function slug(name) {
  return String(name).split("·")[0].normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// ---------- sources from MARKETS.md ----------
export function parseSources(markdown) {
  const rows = [];
  for (const line of String(markdown).split(/\r?\n/)) {
    const links = [...line.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)].map((m) => ({ label: m[1].trim(), url: m[2] }));
    if (!links.length) continue;
    if (line.trim().startsWith("|")) {
      const cells = line.split("|").slice(1, -1).map((c) => c.trim());
      const codes = [];
      for (const t of (cells[1] ?? "").split(/[\s,]+/)) { if (!CODE.test(t)) break; codes.push(t); }
      if (codes.length) rows.push({ label: cells[0], codes, links });
    } else if (/^\s*[-*] \[/.test(line) && links.length === 1) {
      rows.push({ label: links[0].label, name: links[0].label, links });
    }
  }
  return rows;
}
function checkUrl(url) {
  let u;
  try { u = new URL(url); } catch { fail(`invalid source URL: ${url}`); }
  if (u.protocol !== "https:") fail(`source URL must use https: ${url}`);
  if (u.username || u.password) fail(`source URL must not carry credentials: ${url}`);
  return u.href;
}
export const hostOf = (url) => new URL(url).hostname.toLowerCase();

// ---------- build ----------
export function buildPack({ catalogVersion, markets, sources = [], packVersion = null }) {
  if (!/^\d{4}\.\d{2}$/.test(catalogVersion ?? "")) fail("catalogVersion must look like YYYY.MM");
  if (!Array.isArray(markets) || !markets.length) fail("markets must be a non-empty list");
  if (packVersion !== null) parseVersion(packVersion, catalogVersion);
  const seenCode = new Map(), seenId = new Set(), warnings = [];
  const out = markets.map((m) => {
    const name = String(m?.name ?? "").trim(), id = slug(name);
    if (!name || !id) fail("each market needs a name");
    if (/[\u0000-\u001f]/.test(name + (m.review ?? ""))) fail(`control characters in market ${id}`);
    if (seenId.has(id)) fail(`duplicate market id ${id}`);
    seenId.add(id);
    const regions = [...new Set(m.regions ?? [])].sort(cmp);
    if (!regions.length) fail(`market ${id} has no regions`);
    for (const r of regions) {
      if (!CODE.test(r)) fail(`market ${id} has malformed region ${r}`);
      if (seenCode.has(r)) fail(`region ${r} is routed by both ${seenCode.get(r)} and ${id}`);
      seenCode.set(r, id);
    }
    const review = String(m.review ?? "").trim();
    if (!review) fail(`market ${id} has no review prompt`);
    return { id, name, regions, locale: String(m.locale ?? "auto"), review, sources: new Map() };
  });
  for (const row of sources) {
    const targets = row.name
      ? out.filter((m) => m.name.split("·")[0].trim() === row.name)
      : out.filter((m) => m.regions.some((r) => row.codes.includes(r)));
    if (!targets.length) { warnings.push(`source row "${row.label}" matches no market`); continue; }
    for (const l of row.links) {
      const url = checkUrl(l.url);
      for (const m of targets) if (!m.sources.has(url)) m.sources.set(url, { label: l.label, url });
    }
  }
  const finalMarkets = out
    .map((m) => ({ ...m, sources: [...m.sources.values()].sort((a, b) => cmp(a.url, b.url)) }))
    .sort((a, b) => cmp(a.id, b.id));
  for (const m of finalMarkets) if (!m.sources.length) warnings.push(`market ${m.id} has no source link`);
  const pack = { schema: PACK_SCHEMA, packVersion, catalogVersion, scope: SCOPE, markets: finalMarkets };
  pack.contentDigest = contentDigest(pack);
  return { pack, warnings: warnings.sort(cmp) };
}

export async function loadCurrent({ marketsFile, sourcesFile = defaults.sources } = {}) {
  const data = marketsFile
    ? JSON.parse(readFileSync(marketsFile, "utf8"))
    : await import(pathToFileURL(join(root, "dist", "regions.js")).href).catch(() =>
        fail("dist/regions.js missing: run npm run build first"));
  const sources = parseSources(readFileSync(sourcesFile, "utf8"));
  return buildPack({ catalogVersion: data.catalogVersion, markets: data.markets, sources });
}

// ---------- verify / versions ----------
export function parseVersion(v, catalogVersion) {
  const m = VERSION.exec(String(v));
  if (!m) fail(`pack version must look like YYYY.MM.N: ${v}`);
  if (catalogVersion && m[1] !== catalogVersion) fail(`pack version ${v} does not match catalog ${catalogVersion}`);
  return [...m[1].split(".").map(Number), Number(m[2])];
}
export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}
export function verifyPack(pack) {
  if (pack?.schema !== PACK_SCHEMA) fail("not a policy pack");
  if (contentDigest(pack) !== pack.contentDigest) fail(`pack ${pack.packVersion ?? "draft"} digest mismatch`);
  return pack;
}
const readJson = (f) => JSON.parse(readFileSync(f, "utf8"));
function listJson(dir) {
  return dir && existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort(cmp) : [];
}
export function loadStore({ packs = defaults.packs, approvals = defaults.approvals } = {}) {
  const errors = [], snapshots = new Map(), approved = new Map();
  for (const f of listJson(packs)) {
    try {
      const p = verifyPack(readJson(join(packs, f)));
      if (`${p.packVersion}.json` !== f) fail(`${f} holds version ${p.packVersion}`);
      parseVersion(p.packVersion, p.catalogVersion);
      snapshots.set(p.packVersion, p);
    } catch (e) { errors.push(`packs/${f}: ${e.message}`); }
  }
  for (const f of listJson(approvals)) {
    try {
      const a = readJson(join(approvals, f));
      if (a?.schema !== APPROVAL_SCHEMA || `${a.packVersion}.json` !== f) fail("not an approval record for this file name");
      const p = snapshots.get(a.packVersion);
      if (!p) fail(`approved pack ${a.packVersion} is missing or invalid`);
      if (p.contentDigest !== a.contentDigest) fail(`approval digest does not match pack ${a.packVersion}`);
      approved.set(a.packVersion, a);
    } catch (e) { errors.push(`approvals/${f}: ${e.message}`); }
  }
  const versions = [...snapshots.keys()].sort(compareVersions);
  const latestApproved = versions.filter((v) => approved.has(v)).at(-1) ?? null;
  return { errors, snapshots, approved, versions, latestApproved };
}

// ---------- diff ----------
export function diffPacks(before, after) {
  const changes = [], a = new Map((before?.markets ?? []).map((m) => [m.id, m]));
  const b = new Map(after.markets.map((m) => [m.id, m]));
  const oldHosts = new Set((before?.markets ?? []).flatMap((m) => m.sources.map((s) => hostOf(s.url))));
  const push = (type, market, extra = {}) => changes.push({ type, market, ...extra });
  if (before && before.catalogVersion !== after.catalogVersion)
    push("catalog.changed", "*", { before: before.catalogVersion, after: after.catalogVersion });
  for (const [id, m] of b) {
    const o = a.get(id);
    if (!o) { push("market.added", id, { after: m.name, value: m.regions.join(" ") }); continue; }
    for (const f of ["name", "locale", "review"])
      if (o[f] !== m[f]) push(`${f}.changed`, id, { before: o[f], after: m[f] });
    const oldR = new Set(o.regions), oldS = new Set(o.sources.map((s) => s.url));
    for (const r of m.regions) if (!oldR.has(r)) push("region.added", id, { value: r });
    for (const r of oldR) if (!m.regions.includes(r)) push("region.removed", id, { value: r });
    for (const s of m.sources) if (!oldS.has(s.url)) {
      push("source.added", id, { value: s.url });
      if (!oldHosts.has(hostOf(s.url))) push("source.host-new", id, { value: hostOf(s.url) });
    }
    for (const u of oldS) if (!m.sources.some((s) => s.url === u)) push("source.removed", id, { value: u });
  }
  for (const [id, o] of a) if (!b.has(id)) push("market.removed", id, { before: o.name });
  changes.sort((x, y) => cmp(x.market, y.market) || cmp(x.type, y.type) || cmp(x.value ?? "", y.value ?? ""));
  return { from: before?.packVersion ?? null, to: after.packVersion, fromDigest: before?.contentDigest ?? null,
    toDigest: after.contentDigest, changes };
}
export function describe(c) {
  const q = (s) => JSON.stringify(s);
  switch (c.type) {
    case "catalog.changed": return `catalog ${c.before} -> ${c.after}`;
    case "market.added": return `${c.market}: new market ${q(c.after)} routing ${c.value}`;
    case "market.removed": return `${c.market}: market removed (${q(c.before)})`;
    case "region.added": return `${c.market}: routes ${c.value}`;
    case "region.removed": return `${c.market}: no longer routes ${c.value}`;
    case "source.added": return `${c.market}: source added ${c.value}`;
    case "source.removed": return `${c.market}: source removed ${c.value}`;
    case "source.host-new": return `${c.market}: source host not seen in the baseline ${c.value}`;
    default: return `${c.market}: ${c.type.split(".")[0]} ${q(c.before)} -> ${q(c.after)}`;
  }
}

// ---------- snapshot / approve ----------
export function snapshot(current, version, { packs = defaults.packs } = {}) {
  parseVersion(version, current.catalogVersion);
  const store = loadStore({ packs, approvals: null });
  if (store.errors.length) fail(`fix invalid packs first: ${store.errors.join("; ")}`);
  const latest = store.versions.at(-1);
  if (latest && store.snapshots.get(latest).contentDigest === current.contentDigest)
    return { version: latest, written: false, reason: `content unchanged since ${latest}` };
  if (store.snapshots.has(version)) fail(`pack ${version} already exists with other content; packs are immutable`);
  if (latest && compareVersions(version, latest) <= 0) fail(`pack version ${version} must be newer than ${latest}`);
  const pack = { ...current, packVersion: version };
  pack.contentDigest = contentDigest(pack);
  mkdirSync(packs, { recursive: true });
  writeFileSync(join(packs, `${version}.json`), canonical(pack), { flag: "wx" });
  return { version, written: true, diff: diffPacks(latest ? store.snapshots.get(latest) : null, pack) };
}
export const confirmPhrase = (pack) => `approve ${pack.packVersion} ${pack.contentDigest.slice(7, 19)}`;
export function approve(version, { reviewer, confirm, at, env = process.env, packs = defaults.packs, approvals = defaults.approvals } = {}) {
  if (env.CI || env.GITHUB_ACTIONS) fail("approval must be recorded by a person, not by CI");
  parseVersion(version);
  const name = String(reviewer ?? "").trim();
  if (!name || name.length > 120 || /[\u0000-\u001f]/.test(name)) fail("--reviewer is required (1-120 printable characters)");
  const file = join(packs, `${version}.json`);
  if (!existsSync(file)) fail(`pack ${version} not found; snapshot it first`);
  const pack = verifyPack(readJson(file));
  if (pack.packVersion !== version) fail(`${file} holds version ${pack.packVersion}`);
  if (confirm !== confirmPhrase(pack)) fail(`type --confirm "${confirmPhrase(pack)}" after reviewing the diff`);
  const out = join(approvals, `${version}.json`);
  if (existsSync(out)) fail(`pack ${version} is already approved`);
  const approvedAt = new Date(at ?? Date.now());
  if (Number.isNaN(approvedAt.getTime())) fail("--at must be an ISO date");
  const record = { schema: APPROVAL_SCHEMA, packVersion: version, contentDigest: pack.contentDigest,
    reviewer: name, approvedAt: approvedAt.toISOString(), statement: APPROVAL_STATEMENT };
  mkdirSync(approvals, { recursive: true });
  writeFileSync(out, canonical(record), { flag: "wx" });
  return record;
}

// ---------- check / notify ----------
export function check(current, warnings = [], dirs = {}) {
  const store = loadStore(dirs);
  const baseline = store.latestApproved ? store.snapshots.get(store.latestApproved) : null;
  const snap = store.versions.find((v) => store.snapshots.get(v).contentDigest === current.contentDigest) ?? null;
  const diff = diffPacks(baseline, current);
  const status = store.errors.length ? "invalid" : baseline?.contentDigest === current.contentDigest ? "approved" : "review-required";
  const next = status === "invalid" ? "Repair or remove the invalid pack and approval files."
    : status === "approved" ? "No action. The current markets match the approved pack."
    : snap ? `A person reviews pack ${snap} and records approval with the approve command.`
    : "Snapshot the current markets as a new pack version, then a person reviews and approves it.";
  return { schema: "consentui.policy-check/1", status, exitCode: { approved: 0, "review-required": 2, invalid: 1 }[status],
    scope: SCOPE, approvedVersion: store.latestApproved, snapshotVersion: snap, currentDigest: current.contentDigest,
    errors: store.errors, warnings, changes: diff.changes, next };
}
const esc = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const escProp = (s) => esc(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
export function format(result, fmt = "text") {
  if (fmt === "json") return canonical(result);
  const lines = result.changes.map(describe);
  if (fmt === "github") {
    const out = [];
    for (const e of result.errors) out.push(`::error title=${escProp("Policy pack invalid")}::${esc(e)}`);
    const byMarket = new Map();
    for (const c of result.changes) byMarket.set(c.market, [...(byMarket.get(c.market) ?? []), describe(c)]);
    for (const [m, ls] of byMarket)
      out.push(`::warning title=${escProp(`Policy pack review: ${m}`)}::${esc(ls.join("\n"))}`);
    for (const w of result.warnings) out.push(`::notice title=${escProp("Policy pack source")}::${esc(w)}`);
    out.push(`::notice title=${escProp(`Policy pack ${result.status}`)}::${esc(result.next + " " + result.scope)}`);
    return out.join("\n") + "\n";
  }
  return [
    `# Policy pack check: ${result.status}`, "", `> ${result.scope}`, "",
    `- Approved pack: ${result.approvedVersion ?? "none"}`,
    `- Current snapshot: ${result.snapshotVersion ?? "not snapshotted"}`,
    `- Current digest: \`${result.currentDigest}\``, "",
    ...(result.errors.length ? ["## Errors", ...result.errors.map((e) => `- ${e}`), ""] : []),
    `## Changes since approved pack (${lines.length})`, ...(lines.length ? lines.map((l) => `- [ ] ${l}`) : ["- none"]), "",
    ...(result.warnings.length ? ["## Source gaps", ...result.warnings.map((w) => `- ${w}`), ""] : []),
    `Next: ${result.next}`, "",
  ].join("\n");
}

// ---------- CLI ----------
function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) o._.push(a);
    else if (a.includes("=")) o[a.slice(2, a.indexOf("="))] = a.slice(a.indexOf("=") + 1);
    else o[a.slice(2)] = argv[++i] ?? fail(`${a} needs a value`);
  }
  return o;
}
const usage = `Usage: node tools/policy-packs.mjs <command> [options]
  build                        print the current draft pack (canonical JSON)
  snapshot --version YYYY.MM.N write an immutable pack under policies/packs
  diff <from> <to>             compare packs (file, version, "approved" or "current")
  approve <version> --reviewer NAME --confirm "approve <version> <digest12>"
  check                        exit 0 approved, 2 review required, 1 invalid
Options: --format text|json|github  --summary FILE  --packs DIR  --approvals DIR
         --markets FILE.json  --sources FILE.md
${SCOPE}`;
export async function main(argv, io = { out: process.stdout, err: process.stderr, env: process.env }) {
  try {
    const o = args(argv), [cmd, ...rest] = o._;
    const dirs = { packs: resolve(o.packs ?? defaults.packs), approvals: resolve(o.approvals ?? defaults.approvals) };
    const fmt = o.format ?? "text";
    if (!["text", "json", "github"].includes(fmt)) fail(`unknown format ${fmt}`);
    const current = () => loadCurrent({ marketsFile: o.markets, sourcesFile: o.sources ?? defaults.sources });
    if (cmd === "build") { io.out.write(canonical((await current()).pack)); return 0; }
    if (cmd === "snapshot") {
      const r = snapshot((await current()).pack, o.version ?? fail("--version is required"), dirs);
      io.out.write(fmt === "json" ? canonical(r) : r.written
        ? `Wrote pack ${r.version} (${r.diff.changes.length} changes). It is a draft until a person approves it.\n`
        : `No new pack: ${r.reason}.\n`);
      return 0;
    }
    if (cmd === "diff") {
      if (rest.length !== 2) fail("diff needs <from> <to>");
      const store = loadStore(dirs);
      const pick = async (ref) => ref === "current" ? (await current()).pack
        : ref === "approved" ? (store.latestApproved ? store.snapshots.get(store.latestApproved) : null)
        : VERSION.test(ref) ? store.snapshots.get(ref) ?? fail(`pack ${ref} not found`)
        : verifyPack(readJson(resolve(ref)));
      const d = diffPacks(await pick(rest[0]), (await pick(rest[1])) ?? fail("diff target is empty"));
      io.out.write(fmt === "json" ? canonical(d) : d.changes.map((c) => describe(c) + "\n").join("") || "No changes.\n");
      return 0;
    }
    if (cmd === "approve") {
      const r = approve(rest[0] ?? fail("approve needs a version"), { reviewer: o.reviewer, confirm: o.confirm, at: o.at, env: io.env, ...dirs });
      io.out.write(fmt === "json" ? canonical(r) : `Recorded approval of ${r.packVersion} by ${r.reviewer}. Nothing was published.\n`);
      return 0;
    }
    if (cmd === "check") {
      const { pack, warnings } = await current();
      const r = check(pack, warnings, dirs);
      io.out.write(format(r, fmt));
      if (o.summary) appendFileSync(o.summary, format(r, "text"));
      return r.exitCode;
    }
    io.err.write(usage + "\n");
    return cmd && cmd !== "help" ? 1 : 0;
  } catch (e) {
    io.err.write(`policy-packs: ${e.message}\n`);
    return 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2));
