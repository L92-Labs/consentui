import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

// Consent evidence section (docs/checker-evidence.js). Local synthetic fixtures
// only: the bundled demo plus hand-built observations. No external requests.
const root = new URL("../docs/", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2" };
const FIXTURE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Evidence fixture</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'">
<link rel="stylesheet" href="style.css"><link rel="stylesheet" href="checker-report.css"><link rel="stylesheet" href="checker-evidence.css">
<script src="checker-report.js"></script><script src="checker-evidence.js"></script></head>
<body><main><div class="checker"><section id="scan-results"></section></div></main></body></html>`;
let server, base;
test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const route = new URL(req.url, "http://x").pathname;
    if (route === "/fixture") return res.writeHead(200, { "Content-Type": "text/html" }).end(FIXTURE);
    const path = normalize(route).replace(/^(\.\.[/\\])+/, "");
    try {
      res.writeHead(200, { "Content-Type": types[extname(path)] || "application/octet-stream" }).end(await readFile(join(root, path)));
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(() => server.close());

const demo = async () => JSON.parse(await readFile(join(root, "checker-demo.json"), "utf8"));

async function mount(page, data) {
  const outside = [];
  const errors = [];
  page.on("request", (r) => { if (!r.url().startsWith(base)) outside.push(r.url()); });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(base + "/fixture");
  await page.evaluate((data) => {
    const root = document.getElementById("scan-results");
    window.renderCheckerReport({ root, data, recs: [], sample: false, scenario: "initial" });
    window.renderCheckerEvidence({ root, data });
  }, data);
  const toggle = page.locator(".ce-toggle");
  if (await toggle.count()) await toggle.click();
  return { outside, errors };
}

test("demo replay renders before findings with ordering, uncertainty and basis", async ({ page }) => {
  const { outside, errors } = await mount(page, await demo());
  const sec = page.locator("#scan-observations");
  await expect(sec).toBeVisible();
  // Inserted directly before the Findings section.
  expect(await page.evaluate(() => document.querySelector("#scan-observations").nextElementSibling?.contains(document.querySelector("#scan-recs")))).toBe(true);
  await expect(sec.getByRole("heading", { name: "Consent evidence" })).toBeVisible();
  const picker = sec.getByRole("combobox", { name: "Scenario" });
  await expect(picker.locator("option:checked")).toHaveText("Before any choice");
  const timeline = sec.locator(".ce-timeline li");
  expect(await timeline.count()).toBeGreaterThan(2);
  // Ordered by time.
  const times = await timeline.locator(".ce-t").allTextContents();
  const n = times.map((t) => (t.endsWith(" s") ? parseFloat(t.slice(1)) * 1000 : parseFloat(t.slice(1))));
  expect(n).toEqual([...n].sort((a, b) => a - b));
  await expect(sec.getByText(/rounded to 100 ms/)).toBeVisible();
  await expect(sec.locator(".ce-legend")).toContainText("Observed");
  await expect(sec.locator(".ce-legend")).toContainText("Inferred");
  await expect(sec.getByText(/Possible early request/)).toHaveCount(0);
  // Replay storage checkpoints are inferred, not observed.
  const lifeRows = sec.locator(".ce-table tbody tr");
  if (await lifeRows.count()) await expect(lifeRows.first().locator(".ce-basis")).toHaveText("Inferred");
  // Switching scenario rebuilds the panel.
  await picker.selectOption({ label: "After accept" });
  await expect(sec.getByRole("heading", { name: "Consent commands vs requests" })).toBeVisible();
  await expect(sec.locator(".ce-guide")).toContainText("Click Accept in the banner.");
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

test("observations add commands, storage and field categories; guide stays local", async ({ page }) => {
  const data = await demo();
  const row = data.results.find((r) => r.scenario === "reject");
  // Exact contract shape (tools/check-contract.mjs Observation.observations).
  row.observations = {
    commands: [{ kind: "request", ms: 100, vendor: "Google Analytics" }, { kind: "default", ms: 200 }, { kind: "request", ms: 230, vendor: "Google Analytics" }, { kind: "update", ms: 2200 }, { kind: "request", ms: 2600, vendor: "Google Analytics" }, { kind: "bogus", ms: 5 }],
    storage: [{ vendor: "Google Analytics", action: "created" }, { vendor: "Google Analytics", action: "deleted" }, { vendor: "Meta Pixel", action: "jar-read" }, { vendor: "Meta Pixel", action: "evil" }],
    fields: [{ vendor: "Google Analytics", kind: "user_id" }, { vendor: "Hotjar", kind: "custom_dimension" }, { vendor: "<img src=x onerror=alert(1)>", kind: "email" }, { vendor: "X", kind: "nope" }],
  };
  const { outside, errors } = await mount(page, data);
  const sec = page.locator("#scan-observations");
  await sec.getByRole("combobox", { name: "Scenario" }).selectOption({ label: "After reject" });
  // Timing clock only: replay requests, gcs and actions are not mixed in.
  const items = sec.locator(".ce-timeline li");
  await expect(items).toHaveCount(5);
  await expect(sec.locator(".ce-action")).toHaveCount(0);
  await expect(items.nth(0)).toContainText("Request");
  await expect(items.nth(0)).toContainText("+100 ms");
  await expect(items.nth(1)).toContainText("Consent default");
  // 100 ms before the default: clearly earlier. 30 ms after it: order uncertain.
  await expect(items.nth(0).locator(".ce-unsure")).toHaveCount(0);
  await expect(items.nth(1).locator(".ce-unsure")).toBeVisible();
  await expect(items.nth(2).locator(".ce-unsure")).toBeVisible();
  await expect(items.nth(3).locator(".ce-unsure")).toHaveCount(0);
  await expect(sec.getByText(/Possible early request: 1 Google request/)).toBeVisible();
  await expect(sec.getByText(/Clock: page timing/)).toBeVisible();
  await expect(sec.getByText(/Clock: replay/)).toHaveCount(0);
  const ga = sec.locator(".ce-table tbody tr").filter({ hasText: "Google Analytics" });
  await expect(ga).toContainText("Created");
  await expect(ga).toContainText("Deleted");
  await expect(ga.locator(".ce-basis")).toHaveText("Inferred");
  const meta = sec.locator(".ce-table tbody tr").filter({ hasText: "Meta Pixel" });
  await expect(meta).toContainText("Read cookie jar");
  await expect(meta).not.toContainText("evil");
  await expect(meta.locator(".ce-basis")).toHaveText("Inferred");
  const fields = sec.locator(".ce-fields li");
  await expect(fields).toHaveCount(3);
  await expect(sec.locator(".ce-fields")).toContainText("User ID (user_id)");
  await expect(sec.locator(".ce-fields")).toContainText("Custom dimension");
  await expect(sec.locator(".ce-fields .ce-basis").first()).toHaveText("Inferred");
  // Untrusted strings stay text: no injected element, nothing in attributes.
  expect(await page.locator("#scan-observations img").count()).toBe(0);
  expect(await page.evaluate(() => [...document.querySelectorAll("#scan-observations *")].some((n) => [...n.attributes].some((a) => /onerror|Analytics|Pixel|reject/.test(a.value))))).toBe(false);
  // Guided comparison: checkboxes only count locally, links are official Google pages.
  const guide = sec.locator(".ce-guide");
  await expect(guide).toContainText("Nothing is uploaded");
  await expect(guide.getByRole("status")).toHaveText("0 of 5 steps compared");
  await guide.getByRole("checkbox").first().check();
  await expect(guide.getByRole("status")).toHaveText("1 of 5 steps compared");
  const hrefs = await guide.locator("a").evaluateAll((as) => as.map((a) => [a.href, a.rel, a.target]));
  expect(hrefs.length).toBe(4);
  for (const [href, rel, target] of hrefs) {
    expect(new URL(href).hostname).toMatch(/(^|\.)google\.com$/);
    expect(rel).toContain("noopener");
    expect(target).toBe("_blank");
  }
  await expect(guide.getByRole("link", { name: /Google Tag Assistant/ })).toHaveAttribute("href", "https://tagassistant.google.com/");
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

test("skips gracefully without evidence and does not duplicate on re-render", async ({ page }) => {
  const data = await demo();
  const bare = { ...data, results: data.results.map(({ replay, observations, ...r }) => r) };
  await mount(page, bare);
  await expect(page.locator("#scan-observations")).toHaveCount(0);
  expect(await page.evaluate(() => window.renderCheckerEvidence({ root: null, data: null }))).toBeNull();
  expect(await page.evaluate(() => window.renderCheckerEvidence({ root: document.getElementById("scan-results"), data: { results: "nope" } }))).toBeNull();
  const full = await demo();
  await page.evaluate((data) => {
    const root = document.getElementById("scan-results");
    window.renderCheckerEvidence({ root, data });
    window.renderCheckerEvidence({ root, data });
  }, full);
  await expect(page.locator("#scan-observations")).toHaveCount(1);
});

test("phone width keeps the section inside the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await mount(page, await demo());
  const sec = page.locator("#scan-observations");
  await expect(sec).toBeVisible();
  const overflow = await page.evaluate(() => {
    const s = document.querySelector("#scan-observations");
    return [...s.querySelectorAll("*")].filter((n) => !n.closest(".ce-scroll") && !n.classList.contains("ce-sr") && n.getBoundingClientRect().right > window.innerWidth + 1).length;
  });
  expect(overflow).toBe(0);
});
