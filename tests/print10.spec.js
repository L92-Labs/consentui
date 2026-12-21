import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";

// Print brief v10: executive summary, shared scores (window.auditMetrics10),
// optional page 4 evidence appendix from data.deep. Local fixtures only; the
// .wrangler/a9b reports are replayed through the demo route when present.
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
const row = (scenario, extra = {}) => ({ scenario, observed: true, requests: [], storage: [], google: { default: DENIED }, hits: [], evidence: { commands: ["default"], truncated: false, unknownHosts: 0, firstParty: [] }, ...extra });
const SCENARIOS = ["initial", "reject", "accept", "withdraw", "partial", "mobile", "mobile-reject", "mobile-accept", "mobile-withdraw", "mobile-partial"];
const run = (scenario, extra = {}) => ({ scenario, observed: true, requests: ["Google Analytics"], storage: [], writes: [], gcs: ["G100"], elapsedMs: 4200, ...extra });
const DATA = {
  origin: "https://shop.example.org", created: "2026-12-20T10:00:00.000Z",
  suggestions: { vendors: [{ name: "Google Analytics", purpose: "analytics" }, { name: "Meta Pixel", purpose: "marketing" }], cookies: [] },
  results: SCENARIOS.map((s) => row(s, {
    requests: ["Google Analytics", ...(s === "reject" ? ["Meta Pixel"] : [])],
    storage: s === "reject" ? ["Meta Pixel"] : [],
    recordedChoice: /accept$/.test(s) ? "all" : /partial$/.test(s) ? "analytics-only" : s === "initial" || s === "mobile" ? undefined : "necessary-only",
    ...(s === "reject" ? { observations: { storage: [{ vendor: "Meta Pixel", action: "created", writer: "First party" }] } } : {}),
  })),
  deep: {
    runs: [
      run("reject", { writes: ["Meta Pixel"], storage: ["Meta Pixel"], elapsedMs: 5000 }),
      run("reject", { writes: ["Meta Pixel"], storage: ["Meta Pixel"], elapsedMs: 6000 }),
      run("reject", { writes: ["Meta Pixel"], storage: ["Meta Pixel"], elapsedMs: 9000 }),
      run("withdraw", { elapsedMs: 3000 }), run("withdraw", { writes: ["Meta Pixel"], storage: ["Meta Pixel"], elapsedMs: 3500 }),
      run("mobile-initial", { elapsedMs: 2000 }), run("mobile-initial", { observed: false, reason: "banner not found" }),
    ],
    skipped: { "form post": 3, beacon: 2 },
  },
};
const RECS = [
  { level: "review", scenario: "reject", kind: "storage", text: "After reject, storage matching Meta Pixel was present." },
  { level: "review", scenario: "initial", kind: "attempt", text: "Check attempted requests outside the current choice." },
];
const METRICS = { consent: { score: 88, coverage: 100 }, tracking: { score: 63, coverage: 75 }, coverage: 81 };
const BANNED = /wordpress|plugin|compliant|violat|illegal|breach|GDPR|RGPD|conforme|illégal|infraction|sanction/i;
const CAUSAL = /\bcaused\b|\bbecause of\b|\bleaked\b|\bsent personal data\b|à cause de|a provoqué/i;

async function pages(page, shot) {
  await page.setViewportSize({ width: 688, height: 1000 });
  await page.emulateMedia({ media: "print" });
  const clipped = await page.evaluate(() => {
    const crp = document.querySelector(".crp"), box = crp.getBoundingClientRect(), out = [];
    for (const e of crp.querySelectorAll("*")) {
      const r = e.getBoundingClientRect();
      if (r.right > box.right + 1 || r.left < box.left - 1) out.push(e.className || e.tagName);
    }
    return out;
  });
  expect(clipped, "nothing overflows").toEqual([]);
  const text = await page.locator("#scan-print").evaluate((n) => [...n.querySelectorAll("*")].filter((e) => !e.children.length).map((e) => e.textContent).join("\n"));
  expect(text).not.toMatch(BANNED);
  expect(text).not.toMatch(CAUSAL);
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  if (process.env.PRINT_SHOTS && shot) {
    await writeFile(join(process.env.PRINT_SHOTS, shot + ".pdf"), pdf);
    await page.screenshot({ path: join(process.env.PRINT_SHOTS, shot + ".png"), fullPage: true });
  }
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
async function fixture(page, metrics) {
  await page.goto(base + "/checker/print-fixture");
  await page.evaluate(({ data, recs, metrics }) => {
    if (metrics) window.auditMetrics10 = () => metrics;
    const root = document.getElementById("scan-results");
    window.renderCheckerReport({ root, data, recs, scenario: null });
    window.renderCheckerPrint({ root, data, recs });
  }, { data: DATA, recs: RECS, metrics });
}

test("brief leads with what works, what to correct and business impact, with shared scores", async ({ page }) => {
  await fixture(page, METRICS);
  const { count, text } = await pages(page);
  expect(count).toBe(1);
  for (const t of ["What works", "Needs correction", "Business impact", "Consent choices", "Tracking control", "Owner: Web team", "Writer seen: site script"]) expect(text).toContain(t);
  expect(await page.locator("#scan-print [data-metric=consent] .crp-num").innerText()).toMatch(/^88\s*\/100$/);
  expect(await page.locator("#scan-print [data-metric=tracking] .crp-num").innerText()).toMatch(/^63\s*\/100$/);
  expect(text).toContain("Coverage 81%");
  expect(await page.locator("#scan-print .crp-action").count()).toBeLessThanOrEqual(3);
  expect(text).not.toContain("Done when");
  expect(text, "attempts stay a question").toContain("confirm what was sent");
});

test("action plan adds success criteria; page 4 evidence covers repeatability, timing, skipped and sources", async ({ page }) => {
  await fixture(page, METRICS);
  const counts = {};
  for (const [name, opts] of [["1", {}], ["2", { impl: true }], ["3", { impl: true, appendix: true }], ["4", { impl: true, appendix: true, evidence: true }], ["1+e", { impl: false, evidence: true }]]) {
    await choose(page, { appendix: false, evidence: false, ...opts });
    counts[name] = (await pages(page)).count;
  }
  expect(counts).toEqual({ "1": 1, "2": 2, "3": 3, "4": 4, "1+e": 2 });
  await choose(page, { impl: true, appendix: true, evidence: true });
  const plan = await page.locator("#scan-print .crp-impl").innerText();
  expect(plan).toContain("Done when: Reject and withdrawal write no new or refreshed optional cookie");
  const ev = await page.locator("#scan-print .crp-evidence").innerText();
  expect(ev).toContain("How we know");
  expect(ev).toContain("17 runs planned across all journeys");
  expect(ev).toContain("3/4 alike");
  expect(ev).toContain("varied · 1/3 alike");
  expect(ev).toContain("6.0 s / 9.0 s");
  expect(ev).toContain("Not observed: First visit, no choice yet · phone (banner not found)");
  expect(ev).toContain("form post × 3");
  expect(ev).toContain("The browser attempted these requests.");
  expect(ev).toMatch(/Sources/);
  await choose(page, { lang: "fr" });
  const { count, text } = await pages(page);
  expect(count).toBe(4);
  for (const t of ["Ce qui fonctionne", "À corriger", "Enjeu business", "Annexe des preuves", "3/4 concordants", "6,0 s / 9,0 s", "Terminé quand :"]) expect(text).toContain(t);
});

test("without shared metrics or deep runs the brief falls back to the live score and single runs", async ({ page }) => {
  await page.goto(base + "/checker/print-fixture");
  await page.evaluate(({ data, recs }) => {
    delete data.deep;
    const root = document.getElementById("scan-results");
    window.renderCheckerReport({ root, data, recs, scenario: null });
    window.renderCheckerPrint({ root, data, recs, evidence: true });
  }, { data: DATA, recs: RECS });
  const { count, text } = await pages(page);
  expect(count).toBe(2);
  expect(text).not.toContain("Tracking control");
  expect(text).toContain("One run per journey. Repeat runs were not part of this report.");
});

for (const [dir, name] of [["a9b", "woptimo"], ["a9b", "api-and-you"], ["a10", "woptimo"], ["a10", "api-and-you"]]) {
  const file = join(repo, ".wrangler", dir, name + ".json");
  test(dir + " " + name + " report prints 1/2/3 pages plus an optional evidence page", async ({ page }) => {
    test.skip(!existsSync(file), "local a9b report not present");
    // The demo route only opens its own origin and profile: relabel, keep the evidence.
    const demo = JSON.parse(await readFile(join(root, "checker-demo.json"), "utf8"));
    const body = JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), origin: demo.origin, profile: demo.profile });
    await page.route("**/checker-demo.json", (r) => r.fulfill({ body, contentType: "application/json" }));
    await page.goto(base + "/checker/demo");
    await expect(page.locator("#scan-print")).toHaveCount(1);
    for (const lang of ["en", "fr"]) {
      const seen = [];
      for (const opts of [{ impl: false, appendix: false, evidence: false }, { impl: true }, { appendix: true }, { evidence: true }]) {
        await choose(page, { lang, ...opts });
        seen.push((await pages(page, dir + "-" + name + "-" + lang + "-" + (seen.length + 1))).count);
      }
      expect(seen.slice(0, 2), lang + " brief, plan").toEqual([1, 2]);
      expect(seen[2], lang + " plan + technical appendix").toBeGreaterThanOrEqual(3);
      expect(seen[3] - seen[2], lang + " evidence appendix adds one page").toBe(1);
      expect(await page.locator("#scan-print").getAttribute("data-pages")).toBe("4");
    }
  });
}
