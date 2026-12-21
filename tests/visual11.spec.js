import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";

// Screenshot + timeline inspector (docs/checker-visual.js). Synthetic fixtures
// shaped like stored scan rows, served locally under the Inspector CSP.
const root = new URL("../docs/", import.meta.url).pathname;
const a10 = new URL("../.wrangler/a10/", import.meta.url).pathname;
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; form-action 'none'; base-uri 'none'";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Visual fixture</title>
<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/checker-report.css"><link rel="stylesheet" href="/checker-visual.css">
<script src="/checker-visual.js"></script></head><body><main id="main"><div class="cr"><div id="v"></div></div></main></body></html>`;

let server, base;
test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const route = new URL(req.url, "http://x").pathname;
    if (route === "/fixture") return res.writeHead(200, { "Content-Type": "text/html", "Content-Security-Policy": CSP }).end(page);
    const path = normalize(route).replace(/^(\.\.[/\\])+/, "");
    try { res.writeHead(200, { "Content-Type": types[extname(path)] || "application/octet-stream" }).end(await readFile(join(root, path))); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server?.close());

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const XSS = '<img src=x onerror="window.__pwned=1">';
const stores = (cookie = [], ls = []) => ({ cookie, localStorage: ls, sessionStorage: [], indexedDB: [] });
const none = stores();
function row(scenario, { gcs, reqs = [], added = none, removed = none, action = "load", timed = [] } = {}) {
  const events = [{ t: 0, kind: "action", action, applied: true, basis: "simulated" }];
  reqs.forEach((v, i) => events.push({ t: 200 + i * 100, kind: "request", vendor: v, resource: "script", outcome: "delivered", basis: "observed" }));
  if (gcs) events.push({ t: 2500, kind: "signal", signal: "google-gcs", gcs, basis: "observed" });
  events.push({ t: 2600, kind: "storage", checkpoint: scenario, stores: added, added, removed, unrecognized: { cookie: 2, localStorage: 0, sessionStorage: 0, indexedDB: 0 }, basis: "inferred" });
  return {
    scenario, observed: true, requests: reqs,
    replay: { version: 1, mode: "simulation", clock: "relative-ms", truncated: false, events: events.reverse() },
    observations: { timing: { elapsedMs: 3000, requests: timed, ...(action !== "load" ? { actionStartMs: 1000, actionEndMs: 1500 } : {}) }, lifecycle: [{ store: "cookie", vendor: "Google Analytics", action: "created", ms: 1200, writer: "First party" }], storage: [], commands: [], indicators: [], fields: [] },
    storage: [], hits: [], evidence: { commands: [], truncated: false, unknownHosts: 1, firstParty: [] },
  };
}
function data() {
  return {
    origin: "https://example.test",
    screenshots: { desktop: PNG, mobile: PNG },
    suggestions: { vendors: [{ name: "Google Analytics", purpose: "analytics" }, { name: "Google Ads", purpose: "marketing" }, { name: XSS, purpose: "replay" }] },
    results: [
      row("initial", { gcs: "G100", reqs: ["Google Ads", "Google Analytics", XSS], added: stores(["Google Analytics"]), timed: [{ vendor: "Google Ads", ms: 700 }, { vendor: "Google Ads", ms: 760 }, { vendor: "Google Analytics", ms: 1400 }, { vendor: XSS, ms: 1900 }] }),
      row("reject", { action: "reject", gcs: "G100", removed: stores(["Google Analytics"]) }),
      row("accept", { action: "accept", gcs: "G111", reqs: ["Google Ads"], added: stores(["Google Ads"]), timed: [{ vendor: "Google Ads", ms: 1700 }] }),
      row("mobile", { gcs: "G100", reqs: ["Google Ads"], timed: [{ vendor: "Google Ads", ms: 900 }] }),
      row("mobile-reject", { action: "reject", gcs: "G100" }),
    ],
  };
}
async function mount(p, d) {
  await p.goto(base + "/fixture");
  await p.evaluate((d) => window.renderVisual11(document.getElementById("v"), d), d);
  return p.locator("#v");
}

test("renders static screenshot, sorted timeline and consent state", async ({ page: p }) => {
  const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  const v = await mount(p, data());
  await expect(v.getByRole("heading", { name: "Screenshot and timeline" })).toBeVisible();
  await expect(v.locator(".v11-shot img")).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(v.locator(".v11-shot figcaption")).toContainText("Static capture");
  await expect(v.locator(".v11-shot figcaption")).toContainText("does not change");
  await expect(v.locator(".v11-note").first()).toContainText("not measured latency");
  const times = await v.locator(".v11-t").allTextContents();
  expect(times[0]).toBe("0 ms");
  // Step to the last event: consent signal decoded from stored gcs only.
  const range = v.locator(".v11-range");
  await range.focus(); await p.keyboard.press("End");
  await expect(v.locator(".v11-now")).toContainText("G100 (ad_storage denied, analytics_storage denied)");
  await expect(v.locator(".v11-now")).toContainText("Requests so far3");
  await expect(v.locator(".v11-range")).toBeFocused();
  await v.locator(".v11-now summary").click();
  await expect(v.locator(".v11-now .v11-drill")).toContainText("Derived from storage names");
  expect(errors).toEqual([]);
  expect(await p.evaluate(() => window.__pwned)).toBeUndefined();
  await expect(v.locator(".v11-lanes")).toContainText(XSS);
});

test("later scenarios say the screenshot is not their state; filters narrow waterfall", async ({ page: p }) => {
  const v = await mount(p, data());
  await v.getByLabel("Scenario", { exact: true }).selectOption("accept");
  await expect(v.locator(".v11-shot figcaption")).toContainText("does not show the page after “Accept”");
  await expect(v.locator(".v11-note", { hasText: "Shaded: checker action" })).toBeVisible();
  await v.getByLabel("Scenario", { exact: true }).selectOption("initial");
  await expect(v.locator(".v11-lanes li")).toHaveCount(3);
  await v.getByLabel("Purpose").selectOption("marketing");
  await expect(v.locator(".v11-lanes li")).toHaveCount(1);
  await expect(v.locator(".v11-lanes li")).toContainText("2× · 700 ms–760 ms");
  await expect(v.locator(".v11-wfset .v11-note").first()).toContainText("2 hidden by filters");
  await v.getByLabel("Purpose").selectOption("");
  await v.getByLabel("Vendor").selectOption("Google Analytics");
  await expect(v.locator(".v11-lanes li")).toHaveCount(1);
  await expect(v.locator(".v11-ev.v11-dim").first()).toBeVisible();
  // Transition table drives scenario selection.
  await v.locator(".v11-tr").getByRole("button", { name: "Reject" }).click();
  await expect(v.getByLabel("Scenario", { exact: true })).toHaveValue("reject");
  await expect(v.locator(".v11-tr tr.v11-sel")).toContainText("Google Analytics");
});

test("phone and compare views", async ({ page: p }) => {
  const v = await mount(p, data());
  await v.getByRole("button", { name: "Phone" }).click();
  await expect(v.getByRole("button", { name: "Phone" })).toHaveAttribute("aria-pressed", "true");
  await expect(v.getByLabel("Scenario", { exact: true }).locator("option")).toHaveText(["First load", "Reject"]);
  await v.getByRole("button", { name: "Compare" }).click();
  await expect(v.locator(".v11-cmp img")).toHaveCount(2);
  await expect(v.locator(".v11-cmpt tr.v11-diff")).not.toHaveCount(0);
  await expect(v.locator(".v11-wfset h5")).toHaveText(["Desktop", "Phone"]);
});

test("empty and missing data stay honest", async ({ page: p }) => {
  let v = await mount(p, {});
  await expect(v).toContainText("nothing to replay");
  const d = data(); delete d.screenshots; d.results[0].replay = null; d.results[0].observations = {};
  v = await mount(p, d);
  await expect(v.locator(".v11-noshot")).toContainText("No desktop screenshot");
  await expect(v.locator(".v11-tl")).toContainText("No replay was recorded");
  await expect(v.locator(".v11-wfset .v11-note").first()).toContainText("Vendors listed without timing");
});

test("phone viewport has no horizontal overflow", async ({ page: p }) => {
  await p.setViewportSize({ width: 360, height: 780 });
  await mount(p, data());
  const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
  await p.screenshot({ path: test.info().outputPath("phone.png"), fullPage: true });
});

for (const name of ["woptimo", "api-and-you"]) {
  test(`stored a10 evidence: ${name}`, async ({ page: p }) => {
    const file = join(a10, `${name}.json`);
    test.skip(!existsSync(file), "local a10 evidence absent");
    const errors = []; p.on("pageerror", (e) => errors.push(e.message));
    await p.setViewportSize({ width: 1280, height: 900 });
    const v = await mount(p, JSON.parse(await readFile(file, "utf8")));
    await expect(v.locator(".v11-shot img")).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
    await expect(v.locator(".v11-ev")).not.toHaveCount(0);
    await expect(v.locator(".v11-lanes li")).not.toHaveCount(0);
    await v.getByRole("button", { name: "Compare" }).click();
    await expect(v.locator(".v11-cmp img")).toHaveCount(2);
    await v.getByRole("button", { name: "Desktop" }).click();
    await p.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
    expect(errors).toEqual([]);
  });
}
