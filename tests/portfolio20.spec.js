// Agency 2.0 command center. Local fixtures only: the module runs in a page
// served by page.route with a stubbed api(); no server, network or scans.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  csvCell,
  rankProblems,
  compareClients,
  filterSites,
  toCsv,
} from "../public/agency-portfolio.js";

const now = Date.UTC(2026, 11, 20, 12);
const day = 86400000;
const site = (id, client_id, client, brand, name, extra) => ({
  id: "p" + id,
  revision: 3,
  name,
  origin: `https://${name.toLowerCase().replace(/\W+/g, "")}.example`,
  brand_id: "b-" + brand,
  brand,
  client_id,
  client,
  total: 100,
  granted: 50,
  draft: false,
  pending: false,
  scanned: now - day,
  issues: [],
  status: "healthy",
  ...extra,
});
const sites = [
  site(1, "f1", "North Co", "Nordic", "North Shop", { total: 400, granted: 300 }),
  site(2, "f1", "North Co", "Nordic", "North Blog", {
    issues: ["Scan older than 7 days"],
    status: "review",
    total: 10,
    granted: 2,
  }),
  site(3, "f2", "Riviera Hotels", "Riviera", "Riviera Main", {
    issues: ["Not scanned at this revision", "No decisions in 30 days"],
    status: "attention",
    scanned: null,
    total: 0,
    granted: 0,
  }),
  site(4, "f2", "Riviera Hotels", "Riviera", "=HYPERLINK(\"x\")", {
    issues: ["Unpublished draft"],
    status: "review",
    draft: true,
  }),
];
const rollup = (list) =>
  [...new Set(list.map((s) => s.client_id))].map((id) => {
    const mine = list.filter((s) => s.client_id === id);
    const count = (k) => mine.filter((s) => s.status === k).length;
    return {
      id,
      name: mine[0].client,
      healthy: count("healthy"),
      review: count("review"),
      attention: count("attention"),
      brands: [{ id: mine[0].brand_id, name: mine[0].brand, sites: mine }],
    };
  });
const state = {
  now,
  sites,
  clients: rollup(sites),
  brands: [
    { id: "b-Nordic", folder: "f1", name: "Nordic", theme: "auto", position: "right" },
    { id: "b-Riviera", folder: "f2", name: "Riviera", theme: "dark", position: "left" },
  ],
  unassigned: [],
  approvals: [],
  access: [],
  whitelabel: { name: "Studio Atlas", color: "#3355aa", footer: "Atlas · Confidential" },
  mail: false,
};
const folders = [
  { id: "f1", name: "North Co" },
  { id: "f2", name: "Riviera Hotels" },
];
const file = (p) => readFileSync(new URL("../public/" + p, import.meta.url), "utf8");
const page_ = `<!doctype html><html><head><link rel="stylesheet" href="/dashboard.css"><link rel="stylesheet" href="/agency-tools.css"></head>
<body><main id="clients"><section id="root"></section></main><script type="module">
import { setupAgency19 } from "/agency-portfolio.js";
const fx = JSON.parse(document.getElementById("fx").textContent);
window.calls = [];
setupAgency19(document.getElementById("root"), async (path, method, data) => {
  calls.push([path, method || "GET"]);
  if (path === "agency/v19") return fx.state;
  if (path === "agency") return { folders: fx.folders };
  throw new Error("unexpected " + path);
});
</script><script type="application/json" id="fx"></script></body></html>`;

async function open(page, width = 1280) {
  await page.setViewportSize({ width, height: 900 });
  await page.route("http://pf20.test/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") {
      const html = page_.replace(
        '<script type="application/json" id="fx"></script>',
        `<script type="application/json" id="fx">${JSON.stringify({ state, folders }).replaceAll("<", "\\u003c")}</script>`,
      );
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
    }
    const types = { js: "text/javascript", css: "text/css" };
    return route.fulfill({
      contentType: types[path.split(".").pop()],
      body: file(path.slice(1)),
    });
  });
  await page.goto("http://pf20.test/");
  await expect(page.locator(".pf20")).toBeVisible();
}

test("ranking, comparison, filters and safe cells are pure and deterministic", () => {
  const ranked = rankProblems(sites);
  expect(ranked.map((p) => p.issue)).toEqual([
    "Not scanned at this revision",
    "Scan older than 7 days",
    "No decisions in 30 days",
    "Unpublished draft",
  ]);
  const cmp = compareClients(sites);
  expect(cmp.map((c) => [c.name, c.score, c.optIn, c.delta])).toEqual([
    ["Riviera Hotels", 0, 50, -19],
    ["North Co", 50, 74, 5],
  ]);
  expect(filterSites(sites, { q: "riviera" }).length).toBe(2);
  expect(filterSites(sites, { q: "older" }).map((s) => s.name)).toEqual(["North Blog"]);
  expect(filterSites(sites, { client: "f1", status: "healthy" }).length).toBe(1);
  expect(filterSites(sites, { issue: "Unpublished draft" }).length).toBe(1);
  for (const bad of ["=1+1", "+1", "-1", "@SUM(A1)", "\tx"])
    expect(csvCell(bad).startsWith(`"'`)).toBe(true);
  expect(csvCell('a "b"\nc')).toBe('"a ""b"" c"');
  const csv = toCsv(sites);
  expect(csv).not.toContain("p1");
  expect(csv).not.toContain("b-Nordic");
  expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
});

test("command center compares clients, prioritises problems and filters live data", async ({ page }) => {
  await open(page);
  const box = page.locator(".pf20");
  await expect(box.locator(".pf20-kpi").first()).toContainText("4 of 4");
  const rows = box.locator(".pf20-compare tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Riviera Hotels");
  await expect(rows.first()).toContainText("-19 pts");
  const first = box.locator(".pf20-problems li").first();
  await expect(first).toContainText("Not scanned at this revision");
  await expect(first).toContainText("Next: Run a scan");

  await box.getByLabel("Search sites, origins, brands or issues").fill("north");
  await expect(box.locator(".pf20-count")).toHaveText("2 sites match.");
  await expect(rows).toHaveCount(1);
  await expect(box.locator(".pf20-problems li")).toHaveCount(1);

  await box.getByRole("button", { name: "Clear" }).click();
  await box.getByLabel("Status filter").selectOption("attention");
  await expect(box.locator(".pf20-count")).toHaveText("1 site matches.");
  await box.getByLabel("Status filter").selectOption("");

  await box.getByRole("button", { name: "Focus North Co" }).click();
  await expect(box.getByLabel("Client filter")).toHaveValue("f1");
  await expect(box.locator("tr.selected")).toContainText("North Co");
  // Existing 1.9 tools still render below, and no writes happened.
  await expect(page.getByText("Clients, brands and sites")).toBeVisible();
  const calls = await page.evaluate(() => window.calls);
  expect(calls.every(([, m]) => m === "GET")).toBe(true);
});

test("selected client summary is branded, CSP-locked and scoped to one client", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Print or save summary PDF for North Co" }).click();
  const frame = page.locator('iframe[title="Print preview"]');
  await expect(frame).toHaveCount(1);
  const src = await frame.getAttribute("srcdoc");
  expect(src).toContain("default-src 'none'");
  // 352 grants / 510 decisions, consistent with the dashboard benchmark.
  expect(src).toContain("<td>Opt-in rate</td><td>74%</td><td>69%</td>");
  expect(src).toContain("Studio Atlas");
  expect(src).toContain("--accent: #3355aa");
  expect(src).toContain("North Co · Consent summary");
  expect(src).toContain("North Blog — Scan older than 7 days");
  expect(src).toContain("Atlas · Confidential");
  expect(src).not.toContain("Riviera Main");
  expect(src).not.toMatch(/<script|<img|https?:\/\/(?!north)/);
});

test("export is safe and follows the filtered view", async ({ page }) => {
  await open(page);
  await page.getByLabel("Client filter").selectOption("f2");
  const [csv] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  expect(csv.suggestedFilename()).toBe("portfolio-2026-12-20.csv");
  const text = readFileSync(await csv.path(), "utf8");
  expect(text.split("\r\n").filter(Boolean)).toHaveLength(3);
  expect(text).toContain(`"'=HYPERLINK(""x"")"`);
  expect(text).not.toContain("North");
  expect(text).not.toMatch(/"p\d"|b-Riviera/);
  const [json] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export JSON" }).click(),
  ]);
  const data = JSON.parse(readFileSync(await json.path(), "utf8"));
  expect(data.sites.map((s) => s.site)).toEqual(["Riviera Main", '=HYPERLINK("x")']);
  expect(Object.keys(data.sites[0])).not.toContain("id");
});

test("responsive day and night layouts stay readable", async ({ page }) => {
  await open(page, 375);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const ink = () =>
    page.locator(".pf20-kpi.attention b").evaluate((n) => getComputedStyle(n).color);
  const day_ = await ink();
  await page.evaluate(() => document.body.classList.add("night"));
  expect(await ink()).not.toBe(day_);
});
