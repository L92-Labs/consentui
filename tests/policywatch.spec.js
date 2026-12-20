import { test, expect } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SOURCES, ALLOWED_HOSTS, allowedUrl, normalize, confirmPhrase, check, review, verify, fixtureFetcher, format, SCOPE } from "../tools/policy-watch.mjs";

const tool = new URL("../tools/policy-watch.mjs", import.meta.url).pathname;
const fx = new URL("./fixtures/policy-watch/", import.meta.url).pathname;
const claims = /\b(compliant|certified|guarantee[sd]?|lawful|legally (?:approved|valid|binding))\b/i;
const tmp = () => join(mkdtempSync(join(tmpdir(), "policywatch-")), "state.json");
const run = (args, env = {}) => {
  const r = spawnSync(process.execPath, [tool, ...args], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const cnil = ["fr-cnil-cookies"];

test("allowlist is curated https official hosts only", () => {
  expect(SOURCES.length).toBeGreaterThanOrEqual(6);
  for (const s of SOURCES) expect(allowedUrl(s.url)).toBe(true);
  expect(ALLOWED_HOSTS.every((h) => /(europa\.eu|cnil\.fr|legislation\.gov\.uk|ca\.gov|gc\.ca|gov\.br)$/.test(h))).toBe(true);
  expect(allowedUrl("http://www.cnil.fr/x")).toBe(false);
  expect(allowedUrl("https://user:p@www.cnil.fr/")).toBe(false);
  expect(allowedUrl("https://evil.example/")).toBe(false);
  expect(SCOPE).toMatch(/Not legal advice/);
  expect(SCOPE).not.toMatch(claims);
});

test("normalize drops scripts, styles and comments", () => {
  const a = normalize(readFileSync(join(fx, "v1.html"), "utf8"));
  expect(a).not.toMatch(/Date\.now|build 123|p\{\}/);
  expect(a).toMatch(/freely given/);
});

test("verify flags bot challenges, off-allowlist redirects and HTTP errors", async () => {
  const r = await verify({ fetcher: fixtureFetcher(fx), ids: ["fr-cnil-cookies", "us-ca-cppa-regs", "br-anpd", "uk-pecr-reg6"] });
  const by = Object.fromEntries(r.results.map((x) => [x.id, x]));
  expect(by["fr-cnil-cookies"].online).toBe(true);
  expect(by["us-ca-cppa-regs"].reasons.join()).toMatch(/too short/);
  expect(by["br-anpd"].reasons.join()).toMatch(/not on allowlist/);
  expect(by["uk-pecr-reg6"].reasons.join()).toMatch(/HTTP 503/);
  expect(r.status).toBe("unreachable");
});

test("change workflow: unreviewed -> human review -> unchanged -> changed -> review", async () => {
  const state = tmp();
  const env = {};
  let r = await check({ fetcher: fixtureFetcher(fx), state, ids: cnil, at: "2026-12-20T00:00:00Z" });
  expect(r.status).toBe("review-required");
  expect(r.results[0].status).toBe("unreviewed");
  const phrase = r.results[0].confirm;
  expect(phrase).toBe(confirmPhrase("fr-cnil-cookies", r.results[0].currentDigest));

  expect(() => review({ id: "fr-cnil-cookies", reviewer: "A", confirm: phrase, state, env: { CI: "1" } })).toThrow(/CI/);
  expect(() => review({ id: "fr-cnil-cookies", reviewer: "", confirm: phrase, state, env })).toThrow(/reviewer/);
  expect(() => review({ id: "fr-cnil-cookies", reviewer: "A", confirm: "yes", state, env })).toThrow(/type exactly/);
  expect(() => review({ id: "nope", reviewer: "A", confirm: phrase, state, env })).toThrow(/unknown source/);
  const rec = review({ id: "fr-cnil-cookies", reviewer: "A Reviewer", confirm: phrase, state, env, at: "2026-12-20T01:00:00Z" });
  expect(rec.statement).toMatch(/not legal advice/);
  expect(rec.statement).not.toMatch(claims);

  r = await check({ fetcher: fixtureFetcher(fx), state, ids: cnil });
  expect(r.status).toBe("unchanged");

  r = await check({ fetcher: fixtureFetcher(join(fx, "changed")), state, ids: cnil });
  expect(r.status).toBe("review-required");
  expect(r.results[0].status).toBe("changed");
  expect(r.results[0].diff.sampleAdded.join()).toMatch(/as prominent as accepting/);
  // check again: still changed; baseline never moves without a person
  r = await check({ fetcher: fixtureFetcher(join(fx, "changed")), state, ids: cnil });
  expect(r.results[0].status).toBe("changed");
  expect(format(r)).toMatch(/Nothing is approved automatically/);
  review({ id: "fr-cnil-cookies", reviewer: "B", confirm: r.results[0].confirm, state, env });
  const saved = JSON.parse(readFileSync(state, "utf8"));
  expect(saved.sources["fr-cnil-cookies"].history).toHaveLength(2);
  expect(saved.sources["fr-cnil-cookies"].reviewed.previousDigest).toBe(saved.sources["fr-cnil-cookies"].history[0].digest);
});

test("tampered state is rejected", async () => {
  const state = tmp();
  await check({ fetcher: fixtureFetcher(fx), state, ids: cnil });
  const r1 = JSON.parse(readFileSync(state, "utf8"));
  const id = "fr-cnil-cookies";
  review({ id, reviewer: "A", confirm: confirmPhrase(id, r1.sources[id].pending.digest), state, env: {} });
  const s = JSON.parse(readFileSync(state, "utf8"));
  s.sources[id].reviewed.text += "edited\n";
  require_write(state, s);
  await expect(check({ fetcher: fixtureFetcher(fx), state, ids: cnil })).rejects.toThrow(/does not match its digest/);
});
function require_write(f, v) { writeFileSync(f, JSON.stringify(v)); }

test("CLI exit codes, formats and CI refusal", () => {
  const state = tmp();
  expect(run(["sources", "--format", "json"]).code).toBe(0);
  let r = run(["check", "fr-cnil-cookies", "--fixtures", fx, "--state", state, "--format", "github"]);
  expect(r.code).toBe(2);
  expect(r.out).toMatch(/::warning title=policy-watch fr-cnil-cookies::unreviewed/);
  r = run(["check", "uk-pecr-reg6", "--fixtures", fx, "--state", state]);
  expect(r.code).toBe(3);
  const phrase = JSON.parse(run(["check", "fr-cnil-cookies", "--fixtures", fx, "--state", state, "--format", "json", "--no-write"]).out).results[0].confirm;
  r = run(["review", "fr-cnil-cookies", "--reviewer", "A", "--confirm", phrase, "--state", state], { GITHUB_ACTIONS: "true" });
  expect(r.code).toBe(1);
  expect(r.err).toMatch(/refuses to run in CI/);
  r = run(["review", "fr-cnil-cookies", "--reviewer", "A", "--confirm", phrase, "--state", state]);
  expect(r.code).toBe(0);
  expect(run(["check", "fr-cnil-cookies", "--fixtures", fx, "--state", state]).code).toBe(0);
  expect(run(["check", "unknown-id", "--fixtures", fx, "--state", state]).code).toBe(1);
});
