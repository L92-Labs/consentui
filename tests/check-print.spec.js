import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

// One-page A4 print brief for the Inspector. Local synthetic fixtures only:
// the bundled demo (10/10 journeys) plus hand-built partial, empty and clean runs.
const root = new URL("../docs/", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const FIXTURE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Print fixture</title>
<link rel="stylesheet" href="style.css"><link rel="stylesheet" href="checker-shell.css"><link rel="stylesheet" href="checker-report.css"><link rel="stylesheet" href="checker-print.css">
<script src="checker-report.js"></script><script src="checker-print.js"></script></head>
<body><main id="main"><header class="site">Site navigation</header><div class="checker"><p class="intro">Inspector intro</p><section id="scan-results"></section></div></main><footer>Site footer</footer></body></html>`;
let server, base;
test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const route = new URL(req.url, "http://x").pathname;
    if (route === "/checker/print-fixture") return res.writeHead(200, { "Content-Type": "text/html" }).end(FIXTURE);
    const path = normalize(["/checker/demo", "/checker/"].includes(route) ? "/checker.html" : route.replace(/^\/checker\//, "/")).replace(/^(\.\.[/\\])+/, "");
    try {
      const body = await readFile(join(root, path === "/" ? "index.html" : path));
      res.writeHead(200, { "Content-Type": types[extname(path)] || "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server.close());

const DENIED = { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
const GRANTED = { analytics_storage: "granted", ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" };
const row = (scenario, extra = {}) => ({ scenario, observed: true, requests: [], storage: [], google: { default: DENIED }, hits: [], evidence: { commands: ["default"], truncated: false, unknownHosts: 0, firstParty: [] }, ...extra });
const SCENARIOS = ["initial", "reject", "accept", "withdraw", "partial", "mobile", "mobile-reject", "mobile-accept", "mobile-withdraw", "mobile-partial"];
const vendors = [{ name: "Google Analytics", purpose: "analytics" }, { name: "Meta Pixel", purpose: "marketing" }, { name: "Google Tag Manager", purpose: "review" }];
const FIXTURES = {
  partial: {
    data: {
      origin: "https://shop.example.org", created: "2026-12-20T10:00:00.000Z", skipped: 3,
      profile: { label: "Browser default", locale: "fr-FR", timezoneId: "Europe/Paris", gpc: false },
      suggestions: { vendors, cookies: [] },
      results: [
        row("initial", { requests: ["Google Tag Manager", "Google Analytics"], storage: ["Google Analytics"], unknownCookies: 2 }),
        row("reject", { requests: ["Meta Pixel"], storage: ["Meta Pixel"], recordedChoice: "audience-only" }),
      ],
    },
    recs: [
      { level: "review", scenario: "initial", kind: "storage", text: "Storage matching Google Analytics was present before any choice." },
      { level: "review", scenario: "reject", kind: "storage", text: "After reject, storage matching Meta Pixel was present." },
      { level: "review", scenario: "reject", kind: "attempt", text: "Check attempted requests outside the current choice · Meta Pixel." },
      { level: "info", text: "3 request(s) were skipped." },
    ],
  },
  empty: {
    data: { origin: "https://empty.example", results: [row("initial", { observed: false })], suggestions: { vendors: [], cookies: [] } },
    recs: [{ level: "incomplete", scenario: "initial", kind: "action", text: "The initial visit was not observed." }],
  },
  clean: {
    data: {
      origin: "https://clean.example", suggestions: { vendors: [vendors[0]], cookies: [] },
      results: SCENARIOS.map((s) => /accept$|partial$/.test(s)
        ? row(s, { requests: ["Google Analytics"], storage: ["Google Analytics"], google: { default: DENIED, update: /accept$/.test(s) ? GRANTED : { ...DENIED, analytics_storage: "granted" } }, recordedChoice: /accept$/.test(s) ? "all" : undefined })
        : row(s, { requests: ["Google Analytics"], hits: [{ gcs: "G100" }] })),
    },
    recs: [],
  },
};

const BANNED = /wordpress|plugin|compliant|violat|illegal|breach|GDPR|RGPD|conforme|illégal|infraction|sanction/i;
async function checkPrint(page, info, name, pages = 1) {
  await expect(page.locator("#scan-results > .crp")).toHaveCount(1);
  await expect(page.locator(".crp")).toBeHidden(); // screen: live report only
  await page.setViewportSize({ width: 688, height: 1000 }); // A4 width minus print margins
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".crp")).toBeVisible();
  await expect(page.locator("#scan-results > .cr")).toBeHidden();
  const audit = await page.evaluate(() => {
    const crp = document.querySelector(".crp");
    const box = crp.getBoundingClientRect();
    const stray = [], clipped = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const t = walker.currentNode;
      if (!t.textContent.trim() || crp.contains(t)) continue;
      const r = t.parentElement.getBoundingClientRect();
      if (r.width && r.height && getComputedStyle(t.parentElement).visibility !== "hidden") stray.push(t.textContent.trim().slice(0, 40));
    }
    for (const e of crp.querySelectorAll("*")) {
      const r = e.getBoundingClientRect();
      if (r.right > box.right + 1 || r.left < box.left - 1 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline")
        clipped.push((e.className || e.tagName) + " " + Math.round(r.right - box.right) + "/" + (e.scrollWidth - e.clientWidth));
    }
    return { stray, clipped, text: crp.innerText };
  });
  expect(audit.stray, "only the brief prints").toEqual([]);
  expect(audit.clipped, "nothing overflows").toEqual([]);
  if (process.env.PRINT_SHOTS) await page.screenshot({ path: join(process.env.PRINT_SHOTS, name + ".png"), fullPage: true });
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  await writeFile(info.outputPath(name + ".pdf"), pdf);
  if (process.env.PRINT_SHOTS) await writeFile(join(process.env.PRINT_SHOTS, name + ".pdf"), pdf);
  const count = pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g).length;
  if (pages === "2+") expect(count, "brief + implementation page + appendix").toBeGreaterThanOrEqual(2);
  else expect(count, "exactly " + pages + " A4 page(s)").toBe(pages);
  expect(audit.text).not.toMatch(BANNED);
  const titles = await page.locator("#scan-print :is(h1, h3)").allTextContents();
  for (const t of titles) expect(t, "no vendor names in headline or actions").not.toMatch(/Analytics,|Hotjar|Meta Pixel|PostHog|Microsoft|Google (Analytics|Ads)| and others/);
  return audit.text;
}

test("demo report prints a one-page brief with 10/10 journeys, score and priorities", async ({ page }, info) => {
  await page.goto(base + "/checker/demo");
  await expect(page.locator("#scan-score")).toBeVisible();
  const score = await page.locator("#scan-score").getAttribute("data-score");
  const text = await checkPrint(page, info, "demo");
  expect(text).toContain("Synthetic sample");
  expect(text.toLowerCase()).toContain("foldpress.example");
  expect(text).toContain("10 of 10 visitor journeys completed");
  expect(await page.locator("#scan-print .crp-num").textContent()).toBe(score === "none" ? "10/10" : score + "/100");
  const headline = await page.locator("#scan-print h1").textContent();
  expect(headline).not.toMatch(/^\d/); // specific finding, not a count
  expect(text).toMatch(/start with these/i);
  const actions = await page.locator("#scan-print .crp-action").count();
  expect(actions).toBeGreaterThan(0);
  expect(actions).toBeLessThanOrEqual(3);
  expect(text).not.toMatch(/\bWho\b|Done when/);
  expect(text).toContain("Hotjar");
  expect(text).toMatch(/Limits\./);
});

test("partial 2/10 run: audience measurement after refusal leads, audience case separated, gaps listed", async ({ page }, info) => {
  await page.goto(base + "/checker/print-fixture");
  await page.evaluate(({ data, recs }) => {
    const root = document.getElementById("scan-results");
    window.renderCheckerReport({ root, data, recs, scenario: null });
    window.renderCheckerPrint({ root, data, recs });
    window.renderCheckerPrint({ root, data, recs }); // idempotent
  }, FIXTURES.partial);
  const text = await checkPrint(page, info, "partial");
  expect(text).toContain("2 of 10 visitor journeys completed");
  expect(await page.locator(".crp-num").textContent()).toBe("2/10");
  const first = await page.locator("#scan-print .crp-action h3").first().textContent();
  expect(first).toBe("Find out which tools still count visits");
  expect(text).toContain("document any exemption");
  await expect(page.locator(".crp-france a").first()).toHaveAttribute("href", "https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience");
  expect(await page.locator("#scan-print h1").textContent()).toBe("The banner keeps audience measurement enabled after refusal");
  expect(text).toContain("Audience on");
  expect(text).toContain("Check which tags start on arrival");
  expect(text).toContain("Storage matching Google Analytics was present on the first visit");
  expect(text).toContain("Not tested");
  expect(text).toContain("Not checked:");
  expect(text).toContain("3 requests not replayed");
  expect(text).toContain("2 cookies or outside servers, counted, not named");
  expect(text).toContain("fr-FR, Europe/Paris");
});

test("empty and clean runs print honest one-page briefs", async ({ page }, info) => {
  await page.goto(base + "/checker/print-fixture");
  for (const name of ["empty", "clean"]) {
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(({ data, recs }) => {
      const root = document.getElementById("scan-results");
      window.renderCheckerReport({ root, data, recs, scenario: null });
      window.renderCheckerPrint({ root, data, recs });
    }, FIXTURES[name]);
    const text = await checkPrint(page, info, name);
    if (name === "empty") {
      expect(text).toContain("The check could not complete any visitor journey");
      expect(text).toContain("0 of 10 visitor journeys completed");
      expect(text).toContain("Test these choices by hand");
    } else {
      expect(text).toContain("Visitor choices held in every journey tested");
      expect(text).toContain("10 of 10 visitor journeys completed");
      expect(text).toContain("All purposes");
      expect(text).not.toMatch(/start with these/i);
    }
  }
});

test("saved choices and cookie changes stay independent when AI orders observed cases", async ({ page }, info) => {
  await page.goto(base + "/checker/print-fixture");
  const data = {
    origin: "https://shop.example.org", suggestions: { vendors },
    results: SCENARIOS.map((scenario) => {
      const step = scenario.replace(/^mobile-?/, "") || "initial";
      const action = { initial: "created", reject: "renewed", withdraw: "renewed", partial: "retained" }[step];
      return row(scenario, {
        recordedChoice: { reject:"necessary-only", withdraw:"necessary-only", partial:"analytics-only", accept:"all" }[step],
        observations: { storage: action ? [{vendor:"Meta Pixel",action}] : [] },
        storage: ["Meta Pixel"],
      });
    }),
  };
  await page.evaluate(data => {
    const root = document.getElementById("scan-results");
    const recs = [];
    window.renderCheckerReport({root,data,recs,scenario:null});
    window.renderCheckerPrint({root,data,recs,ai:{status:"assisted",actions:["partial","withdraw"]}});
  }, data);
  const text = await checkPrint(page, info, "cookie-changes");
  expect(await page.locator(".crp-num").textContent()).toBe("8/8");
  expect(text).toContain("Cookie changes: 6/8");
  expect(text).toContain("Kept");
  expect(await page.locator(".crp-action").first().textContent()).toContain("after both rejection and withdrawal on both devices");
  expect(text).not.toContain("not scored");
});

// ---------- language and implementation page ----------
const AUDIT9 = {
  score: 62, coverage: 40, google: null,
  checks: [
    { name: "Reject stops optional storage", weight: 20, status: "fail", reason: "Meta Pixel storage after reject" },
    { name: "Accept enables Google signals", weight: 10, status: "unknown", reason: "Accept journey not observed" },
    { name: "Default denied before tags", weight: 15, status: "pass", reason: "Default command seen first" },
  ],
  findings: [{ title: "Storage after refusal", detail: "Meta Pixel storage present after reject", scenario: "reject" }],
};
async function renderFixture(page, fixture, opts = {}) {
  await page.goto(base + "/checker/print-fixture");
  await page.evaluate(({ data, recs, audit, ai }) => {
    if (audit !== undefined) window.consentAudit9 = () => audit;
    const root = document.getElementById("scan-results");
    window.renderCheckerReport({ root, data, recs, scenario: null });
    window.renderCheckerPrint({ root, data, recs, ai });
  }, { ...fixture, audit: opts.audit, ai: opts.ai });
}
// User-visible controls sit beside "Save as PDF" and re-render the brief.
async function choose(page, { lang, impl, appendix }) {
  const box = page.locator("#scan-pdf + .crp-controls");
  await expect(box).toBeVisible();
  if (lang) await box.getByLabel("Report language").selectOption(lang);
  if (impl != null) await box.getByLabel("Implementation page").setChecked(impl);
  if (appendix != null) await box.getByLabel("Technical appendix").setChecked(appendix);
}

test("controls default to the one-page English brief; appendix needs the implementation page", async ({ page }) => {
  await renderFixture(page, FIXTURES.partial);
  const box = page.locator("#scan-pdf + .crp-controls");
  await expect(box.getByLabel("Report language")).toHaveValue("en");
  await expect(box.getByLabel("Implementation page")).not.toBeChecked();
  await expect(box.getByLabel("Technical appendix")).toBeDisabled();
  await expect(page.locator("#scan-print")).toHaveAttribute("lang", "en");
  await expect(page.locator("#scan-print .crp-impl")).toHaveCount(0);
  await choose(page, { impl: true });
  await expect(box.getByLabel("Technical appendix")).toBeEnabled();
  await expect(page.locator("#scan-results > .crp")).toHaveCount(1);
  await expect(page.locator("#scan-print .crp-impl")).toHaveCount(1);
  await choose(page, { impl: false });
  await expect(page.locator("#scan-print .crp-impl")).toHaveCount(0);
});

test("French partial brief stays one page with audience exemption and CNIL guidance", async ({ page }, info) => {
  await renderFixture(page, FIXTURES.partial);
  await choose(page, { lang: "fr" });
  await expect(page.locator("#scan-print")).toHaveAttribute("lang", "fr");
  const text = await checkPrint(page, info, "partial-fr");
  expect(await page.locator("#scan-print h1").textContent()).toBe("Le bandeau garde la mesure d’audience activée après le refus");
  expect(await page.locator("#scan-print .crp-action h3").first().textContent()).toBe("Identifier les outils qui comptent encore les visites");
  expect(text).toContain("En France, documentez toute exemption");
  expect(text).toContain("Quand la mesure peut-elle rester active");
  await expect(page.locator(".crp-france a").first()).toHaveAttribute("href", "https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience");
  expect(text).toContain("2 parcours visiteur sur 10 terminés");
  expect(text).toContain("Mesure d’audience seule");
  expect(text).toContain("Non testé");
  expect(text).toContain("Non vérifié :");
  expect(text).toContain("3 requêtes non rejouées");
  expect(text).toContain("Un stockage correspondant à Google Analytics était présent dès la première visite");
  expect(await page.locator(".crp-num").textContent()).toBe("2/10");
  expect(text).not.toMatch(/Start with these|What each choice did|Services seen|Limits\.|visitor journeys|Not tested/);
});

test("English implementation page: evidence, fix, owner, retest, links and audit score/coverage", async ({ page }, info) => {
  await renderFixture(page, FIXTURES.partial, { audit: AUDIT9 });
  await choose(page, { impl: true });
  const text = await checkPrint(page, info, "partial-impl", 2);
  const impl = await page.locator("#scan-print .crp-impl").innerText();
  expect(impl).toContain("Implementation page");
  expect(impl).toMatch(/Score\s*62\/100/);
  expect(impl).toMatch(/Coverage\s*40%/);
  expect(impl).not.toContain("Google consent"); // google: null is not shown as a number
  expect(impl).toContain("1 passed · 1 failed · 1 unknown");
  for (const label of ["Evidence", "Fix", "Owner", "Retest passes when", "Links"]) expect(impl).toContain(label);
  expect(impl).toContain("Clicks “Reject” · desktop · storage present: Meta Pixel · site recorded: Audience only");
  await expect(page.locator(".crp-impl .crp-facts a").first()).toHaveText("CNIL audience measurement guidance");
  expect(impl).toContain("Analytics lead with the privacy contact");
  expect(impl).toContain("only tools with a documented exemption still measure");
  expect(impl).toContain("Storage matching Google Analytics was present on the first visit");
  expect(impl).toContain("When can measurement stay on?");
  await expect(page.locator(".crp-impl a[href^='https://www.cnil.fr/']").first()).toBeVisible();
  expect(text).toContain("on the implementation page.");
  expect(await page.locator("#scan-print .crp-impl").textContent()).not.toContain("Technical appendix");
});

test("French implementation page with appendix lists audit checks and raw journey values", async ({ page }, info) => {
  await renderFixture(page, FIXTURES.partial, { audit: { ...AUDIT9, score: null } });
  await choose(page, { lang: "fr", impl: true, appendix: true });
  await checkPrint(page, info, "partial-impl-fr", "2+");
  const impl = await page.locator("#scan-print .crp-impl").textContent(); // headings print uppercase
  expect(impl).toContain("Page de mise en œuvre");
  expect(impl).toMatch(/Score\s*Non noté/); // null score is never shown as a number
  expect(impl).toMatch(/Couverture\s*40 %/);
  for (const label of ["Éléments", "Correction", "Responsable", "Le retest est réussi si", "Liens", "Annexe technique", "Contrôles du moteur d’audit", "Constats du moteur d’audit"]) expect(impl).toContain(label);
  expect(impl).toContain("Reject stops optional storage");
  expect(impl).toContain("Échec");
  expect(impl).toContain("Responsable analytics, avec le référent données personnelles");
  expect(impl).toContain("DDDD → —");
  expect(impl).not.toMatch(/\bOwner\b|Retest passes|Evidence\b/);
});

test("implementation page keeps cookie writes apart from cookies kept unchanged, both layouts in both languages", async ({ page }, info) => {
  await page.goto(base + "/checker/print-fixture");
  const data = {
    origin: "https://shop.example.org", suggestions: { vendors },
    results: SCENARIOS.map((scenario) => {
      const step = scenario.replace(/^mobile-?/, "") || "initial";
      const action = { initial: "created", reject: "renewed", withdraw: "renewed", partial: "retained" }[step];
      return row(scenario, {
        recordedChoice: { reject: "necessary-only", withdraw: "necessary-only", partial: "analytics-only", accept: "all" }[step],
        observations: { storage: action ? [{ vendor: "Meta Pixel", action }] : [] },
        storage: ["Meta Pixel"],
      });
    }),
  };
  await page.evaluate(data => {
    const root = document.getElementById("scan-results");
    window.renderCheckerReport({ root, data, recs: [], scenario: null });
    window.renderCheckerPrint({ root, data, recs: [] });
  }, data);
  const one = await checkPrint(page, info, "cookies-en-1");
  expect(one).toContain("Cookie changes: 6/8");
  await page.emulateMedia({ media: "screen" });
  await choose(page, { impl: true });
  await checkPrint(page, info, "cookies-en-2", 2);
  let impl = await page.locator("#scan-print .crp-impl").innerText();
  expect(impl).toContain("cookie created: Meta Pixel");
  expect(impl).toContain("cookie refreshed: Meta Pixel");
  expect(impl).toContain("cookie kept unchanged (not a new write): Meta Pixel");
  expect(impl).toContain("that alone does not show new tracking");
  await page.emulateMedia({ media: "screen" });
  await choose(page, { lang: "fr" });
  await checkPrint(page, info, "cookies-fr-2", 2);
  impl = await page.locator("#scan-print .crp-impl").innerText();
  expect(impl).toContain("cookie créé : Meta Pixel");
  expect(impl).toContain("cookie rafraîchi : Meta Pixel");
  expect(impl).toContain("cookie conservé inchangé (pas une nouvelle écriture) : Meta Pixel");
  await page.emulateMedia({ media: "screen" });
  await choose(page, { impl: false });
  const fr = await checkPrint(page, info, "cookies-fr-1");
  expect(fr).toContain("Changements de cookies : 6/8");
  expect(fr).toContain("Conservé");
});

test("demo report prints both layouts in English and French", async ({ page }, info) => {
  await page.goto(base + "/checker/demo");
  await expect(page.locator("#scan-score")).toBeVisible();
  for (const [lang, impl, pages] of [["fr", false, 1], ["fr", true, 2], ["en", true, 2]]) {
    await page.emulateMedia({ media: "screen" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await choose(page, { lang, impl });
    const text = await checkPrint(page, info, "demo-" + lang + "-" + pages, pages);
    expect(text).toContain(lang === "fr" ? "Exemple synthétique" : "Synthetic sample");
    expect(text).toContain(lang === "fr" ? "10 parcours visiteur sur 10 terminés" : "10 of 10 visitor journeys completed");
    if (impl) expect(await page.locator("#scan-print .crp-item").count()).toBeGreaterThan(0);
  }
});
