import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";

// Print v11: six-point summary (window.auditScore11) on the brief, and an action
// plan with effort, confidence/reproducibility, exact evidence references and
// retest steps. Local fixtures only; .wrangler/a10 reports replay when present.
const root = new URL("../docs/", import.meta.url).pathname;
const repo = new URL("../", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const FIXTURE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Print fixture</title>
<link rel="stylesheet" href="style.css"><link rel="stylesheet" href="checker-shell.css"><link rel="stylesheet" href="checker-report.css"><link rel="stylesheet" href="checker-print.css">
<script src="checker-report.js"></script><script src="checker-print.js"></script></head>
<body><main id="main"><div class="checker"><section id="scan-results"></section></div></main></body></html>`;
let server, base;
test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const route = new URL(req.url, "http://x").pathname;
    if (route === "/checker/print-fixture") return res.writeHead(200, { "Content-Type": "text/html" }).end(FIXTURE);
    const path = normalize(["/checker/demo", "/checker/"].includes(route) ? "/checker.html" : route.replace(/^\/checker\//, "/")).replace(/^(\.\.[/\\])+/, "");
    try {
      const body = await readFile(join(root, path === "/" ? "index.html" : path));
      res.writeHead(200, { "Content-Type": types[extname(path)] || "application/octet-stream" }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server.close());

const DENIED = { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
const SCENARIOS = ["initial", "reject", "accept", "withdraw", "partial", "mobile", "mobile-reject", "mobile-accept", "mobile-withdraw", "mobile-partial"];
const row = (scenario, extra = {}) => ({ scenario, observed: true, requests: [], storage: [], google: { default: DENIED }, hits: [], evidence: { commands: ["default"], truncated: false, unknownHosts: 0, firstParty: [] }, ...extra });
const run = (scenario, extra = {}) => ({ scenario, observed: true, requests: ["Google Analytics"], storage: [], writes: [], gcs: ["G100"], elapsedMs: 4200, ...extra });
const DATA = {
  origin: "https://shop.example.org", created: "2026-12-20T10:00:00.000Z",
  suggestions: { vendors: [{ name: "Google Analytics", purpose: "analytics" }, { name: "Meta Pixel", purpose: "marketing" }], cookies: [] },
  results: SCENARIOS.map((s) => row(s, {
    requests: ["Google Analytics", ...(s === "reject" ? ["Meta Pixel"] : [])],
    storage: s === "reject" ? ["Meta Pixel"] : [],
    recordedChoice: /accept$/.test(s) ? "all" : /partial$/.test(s) ? "analytics-only" : s === "initial" || s === "mobile" ? undefined : "necessary-only",
    ...(s === "reject" ? { observations: { storage: [{ vendor: "Meta Pixel", action: "created", writer: "First party", ms: 4312 }] } } : {}),
  })),
  deep: { runs: [0, 1, 2].map(() => run("reject", { writes: ["Meta Pixel"], storage: ["Meta Pixel"] })), skipped: {} },
};
const RECS = [{ level: "review", scenario: "reject", kind: "storage", text: "After reject, storage matching Meta Pixel was present." }];
const IDS = ["consent", "storage", "google", "persistence", "usability", "disclosure"];
// Stub shape per contract; one bogus id and one out-of-range value must be dropped.
const SCORE11 = {
  score: 71.9, coverage: 83,
  dimensions: [
    ...IDS.map((id, i) => ({ id, label: id, weight: 1, score: i === 2 ? null : [92, 40, 0, 66, 85, 120][i], coverage: i === 2 ? 0 : 100,
      checks: [{ scenario: "reject", status: i === 1 ? "fail" : "pass", reason: "Fixture reason " + id }, { scenario: "mobile", status: "unknown", reason: null }] })),
    { id: "bogus", label: "Bogus", weight: 1, score: 10, coverage: 10, checks: [] },
  ],
};
const BANNED = /wordpress|plugin|compliant|violat|illegal|breach|GDPR|RGPD|conforme|illégal|infraction|sanction|\bGA4\b|Universal Analytics/i;
const CAUSAL = /\bcaused\b|\bbecause of\b|\bleaked\b|\bsent personal data\b|à cause de|a provoqué/i;

async function pages(page, shot) {
  await page.setViewportSize({ width: 688, height: 1000 });
  await page.emulateMedia({ media: "print" });
  const clipped = await page.evaluate(() => {
    const crp = document.querySelector(".crp"), box = crp.getBoundingClientRect(), out = [];
    for (const e of crp.querySelectorAll("*")) {
      const r = e.getBoundingClientRect();
      if (r.right > box.right + 1 || r.left < box.left - 1 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== "visible") out.push(e.className || e.tagName);
    }
    return out;
  });
  expect(clipped, "nothing overflows").toEqual([]);
  const text = await page.locator("#scan-print").evaluate((n) => [...n.querySelectorAll("*")].filter((e) => !e.children.length).map((e) => e.textContent).join("\n"));
  expect(text).not.toMatch(BANNED);
  expect(text).not.toMatch(CAUSAL);
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  if (shot) await test.info().attach(shot + ".pdf", { body: pdf, contentType: "application/pdf" });
  const count = pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g).length;
  await page.emulateMedia({ media: "screen" });
  await page.setViewportSize({ width: 1280, height: 900 });
  return { count, text };
}
async function choose(page, { lang, impl, appendix, evidence }) {
  const box = page.locator("#scan-pdf + .crp-controls");
  if (lang) await box.getByLabel("Report language").selectOption(lang);
  if (impl != null) await box.getByLabel("Action plan").setChecked(impl);
  if (appendix != null) await box.getByLabel("Technical appendix").setChecked(appendix);
  if (evidence != null) await box.getByLabel("Evidence appendix").setChecked(evidence);
}
async function fixture(page, score11) {
  await page.goto(base + "/checker/print-fixture");
  await page.evaluate(({ data, recs, score11 }) => {
    if (score11) window.auditScore11 = () => score11;
    const root = document.getElementById("scan-results");
    window.renderCheckerReport({ root, data, recs, scenario: null });
    window.renderCheckerPrint({ root, data, recs });
  }, { data: DATA, recs: RECS, score11 });
}

test("six-point summary shows the six dimensions as given, floored, unknown ids dropped", async ({ page }) => {
  await fixture(page, SCORE11);
  const { count, text } = await pages(page, "six-en");
  expect(count).toBe(1);
  expect(await page.locator("#scan-print .crp-dim").evaluateAll((n) => n.map((e) => e.dataset.dim))).toEqual(IDS);
  expect(await page.locator("#scan-print .crp-dims").getAttribute("data-score11")).toBe("71");
  expect(text).toContain("Overall 71/100"); expect(text).toContain("Coverage 83%");
  expect(await page.locator('#scan-print .crp-dim[data-dim="google"] b').innerText()).toBe("—");
  expect(await page.locator('#scan-print .crp-dim[data-dim="disclosure"] b').innerText(), "out of range is not shown").toBe("—");
  expect(await page.locator('#scan-print .crp-dim[data-dim="storage"]').getAttribute("class")).toContain("is-bad");
  expect(text).not.toContain("Bogus");
  await choose(page, { lang: "fr" });
  const fr = await pages(page, "six-fr");
  expect(fr.count).toBe(1);
  for (const t of ["Synthèse en six points", "Global 71/100", "Couverture 83 %", "Mémorisation"]) expect(fr.text).toContain(t);
});

test("no or malformed auditScore11 keeps the v10 brief", async ({ page }) => {
  await fixture(page, null);
  expect(await page.locator("#scan-print .crp-dims").count()).toBe(0);
  await fixture(page, { dimensions: [{ id: "nope" }] });
  expect(await page.locator("#scan-print .crp-dims").count()).toBe(0);
  expect((await pages(page)).count).toBe(1);
});

test("action plan lists owner, effort, confidence from repeat runs, exact evidence and retest steps", async ({ page }) => {
  await fixture(page, SCORE11);
  const counts = [];
  for (const opts of [{}, { impl: true }, { impl: true, appendix: true }, { impl: true, appendix: true, evidence: true }]) {
    await choose(page, { appendix: false, evidence: false, ...opts });
    counts.push((await pages(page)).count);
  }
  expect(counts).toEqual([1, 2, 3, 4]);
  const plan = await page.locator("#scan-print .crp-impl").innerText();
  expect(plan).toContain("Web team");
  expect(plan).toMatch(/EFFORT\s*Medium · tag triggers/i);
  expect(plan).toMatch(/CONFIDENCE\s*High · reproduced in 4\/4 runs/i);
  expect(plan).toContain("Reject · desktop (Meta Pixel · new, at 4.3 s, site script)");
  expect(plan).toContain("see evidence appendix");
  expect(plan).toMatch(/RETEST\s*Private window, click Reject, reload: no new or refreshed Meta Pixel cookie. Same after withdrawal/i);
  expect(plan).toContain("Done when:");
  expect(plan, "six-point checks in the technical appendix").toContain("Fixture reason storage");
  await choose(page, { lang: "fr" });
  const { count, text } = await pages(page);
  expect(count).toBe(4);
  for (const t of ["Moyen · déclencheurs de balises", "Élevée · reproduit sur 4/4 passages", "Refus · ordinateur (Meta Pixel · nouveau, à 4,3 s, script du site)", "Fenêtre privée, cliquer sur Refuser", "Contrôles des six points"]) expect(text).toContain(t);
});

for (const name of ["woptimo", "api-and-you"]) {
  const file = join(repo, ".wrangler", "a10", name + ".json");
  test("a10 " + name + " keeps 1/2/3/4 pages with the six-point summary and plan facts", async ({ page }) => {
    test.skip(!existsSync(file), "local a10 report not present");
    const demo = JSON.parse(await readFile(join(root, "checker-demo.json"), "utf8"));
    const body = JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), origin: demo.origin, profile: demo.profile });
    await page.addInitScript((s) => { window.auditScore11 = () => s; }, SCORE11);
    await page.route("**/checker-demo.json", (r) => r.fulfill({ body, contentType: "application/json" }));
    await page.goto(base + "/checker/demo");
    await expect(page.locator("#scan-print")).toHaveCount(1);
    for (const lang of ["en", "fr"]) {
      const seen = [];
      for (const opts of [{ impl: false, appendix: false, evidence: false }, { impl: true }, { appendix: true }, { evidence: true }]) {
        await choose(page, { lang, ...opts });
        seen.push((await pages(page, name + "-" + lang + "-" + (seen.length + 1))).count);
      }
      expect(seen, lang + " 1/2/3/4 pages").toEqual([1, 2, 3, 4]);
      await expect(page.locator("#scan-print .crp-dim")).toHaveCount(6);
      const plan = await page.locator("#scan-print .crp-impl").innerText();
      const n = await page.locator("#scan-print .crp-item").count();
      if (n) {
        expect(await page.locator("#scan-print .crp-item .crp-facts").count()).toBe(n);
        expect(plan).toMatch(lang === "fr" ? /CONFIANCE/i : /CONFIDENCE/i);
        expect(plan).toMatch(lang === "fr" ? /RETESTER/i : /RETEST/i);
      }
    }
  });
}

test("woptimo: no Google consent command seen means no consent-mode assumption", async ({ page }) => {
  const file = join(repo, ".wrangler", "a10", "woptimo.json");
  test.skip(!existsSync(file), "local a10 report not present");
  const demo = JSON.parse(await readFile(join(root, "checker-demo.json"), "utf8"));
  const body = JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), origin: demo.origin, profile: demo.profile });
  await page.route("**/checker-demo.json", (r) => r.fulfill({ body, contentType: "application/json" }));
  await page.goto(base + "/checker/demo");
  await choose(page, { lang: "en", impl: true });
  const plan = await page.locator("#scan-print .crp-impl").innerText();
  expect(plan).not.toContain("Keep analytics_storage denied");
  expect(plan).not.toMatch(/\bGA4\b/);
});
