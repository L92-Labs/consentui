import { test, expect } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildPack, parseSources, diffPacks, snapshot, approve, check, format, verifyPack,
  canonical, confirmPhrase, loadCurrent, hostOf, SCOPE,
} from "../tools/policy-packs.mjs";

const tool = new URL("../tools/policy-packs.mjs", import.meta.url).pathname;
const markdown = readFileSync(new URL("../MARKETS.md", import.meta.url), "utf8");
const claims = /\b(compliant|compliance (?:is )?(?:met|achieved|guaranteed)|certified|guarantee[sd]?|lawful|legally (?:approved|valid|binding)|legal advice from)\b/i;
const fixture = () => ({
  catalogVersion: "2026.12",
  markets: [
    { name: "France · CNIL", regions: ["FR"], locale: "fr", review: "Check refusal prominence." },
    { name: "Canada · PIPEDA", regions: ["CA"], locale: "auto", review: "Explain choices." },
    { name: "Québec · private sector privacy law", regions: ["CA-QC"], locale: "fr", review: "French notices." },
  ],
});
const sourcesMd = `| Market | Routing | Review |
|---|---|---|
| France | FR | Check. [CNIL guidance](https://cnil.fr/fr/faq) |
| Canada | CA, CA-QC | Review. [OPC](https://www.priv.gc.ca/consent/) |
`;
const tmp = () => mkdtempSync(join(tmpdir(), "policy20-"));
const run = (args, env = {}) => {
  const r = spawnSync(process.execPath, [tool, ...args], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

test("packs are deterministic, sorted and independent of input order", () => {
  const sources = parseSources(sourcesMd);
  const a = buildPack({ ...fixture(), sources }).pack;
  const shuffled = fixture();
  shuffled.markets.reverse();
  shuffled.markets[0].regions = ["CA-QC", "CA-QC"];
  const b = buildPack({ ...shuffled, sources: [...sources].reverse() }).pack;
  expect(canonical(a)).toBe(canonical(b));
  expect(a.markets.map((m) => m.id)).toEqual(["canada", "france", "quebec"]);
  expect(a.markets.find((m) => m.id === "quebec").sources).toEqual([{ label: "OPC", url: "https://www.priv.gc.ca/consent/" }]);
  expect(a.contentDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
  expect(a.scope).toContain("Not legal advice");
  for (const bad of [
    { markets: [] },
    { markets: [{ ...fixture().markets[0], regions: ["fr"] }] },
    { markets: [fixture().markets[0], { ...fixture().markets[1], regions: ["FR"] }] },
    { markets: [fixture().markets[0], { ...fixture().markets[0] }] },
    { catalogVersion: "latest" },
  ]) expect(() => buildPack({ ...fixture(), ...bad })).toThrow();
  expect(() => buildPack({ ...fixture(), sources: parseSources("| F | FR | [x](http://cnil.fr/) |") })).toThrow(/https/);
  expect(() => buildPack({ ...fixture(), sources: parseSources("| F | FR | [x](https://u:p@cnil.fr/) |") })).toThrow(/credentials/);
});

test("current markets map to existing MARKETS.md links only", async () => {
  const { pack, warnings } = await loadCurrent();
  const { markets, catalogVersion } = await import("../dist/regions.js");
  expect(pack.catalogVersion).toBe(catalogVersion);
  expect(pack.markets).toHaveLength(markets.length);
  expect(pack.markets.flatMap((m) => m.regions).sort()).toEqual(markets.flatMap((m) => m.regions).sort());
  const linked = new Set([...markdown.matchAll(/\]\((https:[^)\s]+)\)/g)].map((m) => new URL(m[1]).href));
  for (const m of pack.markets) for (const s of m.sources) expect(linked.has(s.url)).toBe(true);
  expect(warnings.filter((w) => w.includes("no source link"))).toEqual([]);
  expect(pack.markets.find((m) => m.id === "eu-eea").sources.map((s) => hostOf(s.url))).toEqual(["eur-lex.europa.eu", "eur-lex.europa.eu"]);
  expect(pack.markets.find((m) => m.id === "france").sources.map((s) => s.label)).toEqual(["CNIL guidance"]);
});

test("committed snapshots verify and stay immutable", () => {
  const dir = new URL("../policies/packs/", import.meta.url).pathname;
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  expect(files.length).toBeGreaterThan(0);
  for (const f of files) {
    const text = readFileSync(join(dir, f), "utf8"), pack = verifyPack(JSON.parse(text));
    expect(`${pack.packVersion}.json`).toBe(f);
    expect(canonical(pack)).toBe(text);
    expect(text).not.toMatch(claims);
  }
});

test("diffs list every reviewable change in a stable order", () => {
  const sources = parseSources(sourcesMd);
  const before = buildPack({ ...fixture(), sources }).pack;
  expect(diffPacks(before, before).changes).toEqual([]);
  const next = fixture();
  next.markets[0].review = "Check refusal and renewal.";
  next.markets[1].regions = ["CA", "CA-AB"];
  next.markets.splice(2, 1);
  next.markets.push({ name: "Japan · APPI", regions: ["JP"], locale: "ja", review: "Review transfers." });
  const after = buildPack({ ...next, sources: parseSources(sourcesMd + "| Canada | CA | [Prov](https://example.gov/prov) |\n") }).pack;
  const d = diffPacks(before, after);
  expect(d.changes.map((c) => [c.market, c.type, c.value ?? null])).toEqual([
    ["canada", "region.added", "CA-AB"],
    ["canada", "source.added", "https://example.gov/prov"],
    ["canada", "source.host-new", "example.gov"],
    ["france", "review.changed", null],
    ["japan", "market.added", "JP"],
    ["quebec", "market.removed", null],
  ]);
  expect(diffPacks(before, after)).toEqual(d);
});

test("snapshots are versioned, append-only and idempotent", () => {
  const packs = tmp();
  try {
    const sources = parseSources(sourcesMd);
    const cur = buildPack({ ...fixture(), sources }).pack;
    for (const v of ["2026.11.1", "2026.12", "2026.12.0", "../2026.12.1", "2026.12.1/x"])
      expect(() => snapshot(cur, v, { packs })).toThrow();
    expect(snapshot(cur, "2026.12.1", { packs }).written).toBe(true);
    expect(snapshot(cur, "2026.12.2", { packs })).toMatchObject({ written: false, version: "2026.12.1" });
    const next = fixture();
    next.markets[0].locale = "auto";
    const changed = buildPack({ ...next, sources }).pack;
    expect(() => snapshot(changed, "2026.12.1", { packs })).toThrow(/immutable/);
    const r = snapshot(changed, "2026.12.3", { packs });
    expect(r.diff.changes).toEqual([{ type: "locale.changed", market: "france", before: "fr", after: "auto" }]);
    expect(readdirSync(packs).sort()).toEqual(["2026.12.1.json", "2026.12.3.json"]);
    expect(() => snapshot(buildPack({ ...fixture(), sources }).pack, "2026.12.2", { packs })).toThrow(/newer/);
  } finally { rmSync(packs, { recursive: true, force: true }); }
});

test("approval needs a person, the exact digest phrase and an untampered pack", () => {
  const packs = tmp(), approvals = tmp();
  try {
    const cur = buildPack({ ...fixture(), sources: parseSources(sourcesMd) }).pack;
    snapshot(cur, "2026.12.1", { packs });
    const pack = JSON.parse(readFileSync(join(packs, "2026.12.1.json"), "utf8"));
    const ok = { reviewer: "Policy reviewer", confirm: confirmPhrase(pack), at: "2026-12-20T10:00:00Z", env: {}, packs, approvals };
    expect(() => approve("2026.12.1", { ...ok, env: { CI: "true" } })).toThrow(/person/);
    expect(() => approve("2026.12.1", { ...ok, env: { GITHUB_ACTIONS: "true" } })).toThrow(/person/);
    expect(() => approve("2026.12.1", { ...ok, reviewer: " " })).toThrow(/reviewer/);
    expect(() => approve("2026.12.1", { ...ok, confirm: "approve 2026.12.1" })).toThrow(/--confirm/);
    expect(() => approve("2026.12.9", ok)).toThrow(/not found/);
    const record = approve("2026.12.1", ok);
    expect(record).toMatchObject({ packVersion: "2026.12.1", contentDigest: pack.contentDigest, reviewer: "Policy reviewer", approvedAt: "2026-12-20T10:00:00.000Z" });
    expect(record.statement).toContain("not legal advice");
    expect(record.statement).not.toMatch(claims);
    expect(() => approve("2026.12.1", ok)).toThrow(/already/);

    const forged = tmp();
    writeFileSync(join(packs, "2026.12.1.json"), canonical({ ...pack, markets: pack.markets.slice(1) }));
    expect(() => approve("2026.12.1", { ...ok, approvals: forged })).toThrow(/digest/);
    rmSync(forged, { recursive: true, force: true });
  } finally { for (const d of [packs, approvals]) rmSync(d, { recursive: true, force: true }); }
});

test("CI check reports approval state with exit codes and annotations, never publishing", () => {
  const dir = tmp(), packs = join(dir, "packs"), approvals = join(dir, "approvals");
  const marketsFile = join(dir, "markets.json"), sourcesFile = join(dir, "MARKETS.md"), summary = join(dir, "summary.md");
  writeFileSync(marketsFile, JSON.stringify(fixture()));
  writeFileSync(sourcesFile, sourcesMd);
  const common = ["--packs", packs, "--approvals", approvals, "--markets", marketsFile, "--sources", sourcesFile];
  try {
    let r = run(["check", "--format", "github", ...common]);
    expect(r.code).toBe(2);
    expect(r.out).toContain("::warning title=Policy pack review%3A france::france: new market");
    expect(r.out).toContain("Not legal advice");
    expect(readdirSync(dir).sort()).toEqual(["MARKETS.md", "markets.json"]);

    expect(run(["snapshot", "--version", "2026.12.1", ...common]).code).toBe(0);
    const pack = JSON.parse(readFileSync(join(packs, "2026.12.1.json"), "utf8"));
    r = run(["approve", "2026.12.1", "--reviewer", "Reviewer", "--confirm", confirmPhrase(pack), ...common], { CI: "1" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("not by CI");
    r = run(["approve", "2026.12.1", "--reviewer", "Reviewer", "--confirm", confirmPhrase(pack), ...common]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("Nothing was published");

    r = run(["check", "--format", "json", "--summary", summary, ...common]);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ status: "approved", approvedVersion: "2026.12.1", changes: [], exitCode: 0 });
    expect(readFileSync(summary, "utf8")).toContain("# Policy pack check: approved");

    const next = fixture();
    next.markets[1].regions.push("CA-BC");
    writeFileSync(marketsFile, JSON.stringify(next));
    r = run(["check", ...common]);
    expect(r.code).toBe(2);
    expect(r.out).toContain("- [ ] canada: routes CA-BC");
    expect(r.out).toContain("Snapshot the current markets");
    r = run(["diff", "approved", "current", "--format", "json", ...common]);
    expect(JSON.parse(r.out).changes).toEqual([{ type: "region.added", market: "canada", value: "CA-BC" }]);

    writeFileSync(join(packs, "2026.12.1.json"), readFileSync(join(packs, "2026.12.1.json"), "utf8").replace("Explain choices.", "Edited."));
    r = run(["check", "--format", "github", ...common]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^::error title=Policy pack invalid::packs\/2026\.12\.1\.json: pack 2026\.12\.1 digest mismatch/m);

    for (const cmd of ["publish", "deploy", "send"]) expect(run([cmd, ...common]).code).toBe(1);
    for (const out of [r.out, format(check(buildPack({ ...fixture(), sources: [] }).pack, []), "text")])
      expect(out).not.toMatch(claims);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("annotation text is escaped and the tool has no network or publish path", () => {
  const result = { status: "review-required", next: "a%b\nc", scope: SCOPE, errors: ["x\r\ny"], warnings: [], changes: [] };
  const out = format(result, "github");
  expect(out).toContain("::error title=Policy pack invalid::x%0D%0Ay");
  expect(out).toContain("a%25b%0Ac");
  expect(out.trim().split("\n")).toHaveLength(2);
  const src = readFileSync(tool, "utf8");
  expect(src).not.toMatch(/\bfetch\s*\(|node:(https?|net|tls|dgram|dns|child_process)|XMLHttpRequest|WebSocket|sendBeacon/);
  expect(src).not.toMatch(/public\/|wrangler|\bdeploy\(/);
});
