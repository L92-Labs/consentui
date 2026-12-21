import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const root = new URL("../docs/", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
let server, base;
test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const path = normalize(new URL(req.url, "http://x").pathname).replace(/^(\.\.[/\\])+/, "");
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

const ORIGIN = "https://shop.example.org";
const DENIED = { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
const KEYS = ["initial", "reject", "accept", "withdraw", "partial", "mobile", "mobile-reject", "mobile-accept", "mobile-withdraw", "mobile-partial"];
function scan({ keys = KEYS, unobserved = [], vendors = true, profile } = {}) {
  return {
    origin: ORIGIN,
    profile,
    results: keys.map((scenario) => ({
      scenario,
      observed: !unobserved.includes(scenario),
      requests: vendors ? ["Google Analytics"] : [],
      storage: vendors && /accept|partial/.test(scenario) ? ["Google Analytics"] : [],
      google: vendors ? { default: DENIED, update: /accept|partial/.test(scenario) ? { ...DENIED, analytics_storage: "granted" } : DENIED } : {},
      hits: [],
    })),
    suggestions: { vendors: vendors ? [{ name: "Google Analytics", purpose: "analytics" }] : [], cookies: [] },
    screenshots: { desktop: "QUJD" },
  };
}

async function open(page) {
  const outside = [];
  page.on("request", (r) => {
    if (!r.url().startsWith(base) && !r.url().startsWith("blob:") && !r.url().startsWith("data:")) outside.push(r.url());
  });
  await page.goto(base + "/checker.html");
  await page.waitForFunction(() => typeof window.renderCheckerReport === "function");
  return outside;
}
const show = (page, data, recs = [], sample = false) =>
  page.evaluate(({ data, recs, sample }) => {
    const r = document.getElementById("scan-results");
    r.hidden = false;
    window.renderCheckerReport({ root: r, data, recs, sample });
  }, { data, recs, sample });

test("Score: full clean evidence earns 100 with full coverage and keeps existing selectors", async ({ page }) => {
  const outside = await open(page);
  await show(page, scan());
  const s = page.locator("#scan-score");
  await expect(s).toHaveAttribute("data-score", "100");
  await expect(s).toHaveAttribute("data-coverage", "100");
  await expect(s).toContainText("Strong");
  await expect(s.locator(".cr-dev")).toHaveCount(2);
  for (const sel of ["#scan-results-title", "#scan-origin", "#scan-summary", "#scan-recs", "#scan-scenarios", "#scan-shots", "#scan-suggestions", "#scan-handoff"])
    await expect(page.locator(sel)).toHaveCount(1);
  expect(outside).toEqual([]);
});

test("Score: missing phone and unsupported choices withhold the total but preserve observed checks", async ({ page }) => {
  await open(page);
  const recs = [{ level: "review", text: "Storage before choice", scenario: "initial", kind: "storage" }];
  await show(page, scan({ keys: KEYS.slice(0, 5), unobserved: ["withdraw"] }), recs);
  const s = page.locator("#scan-score");
  await expect(s).toHaveAttribute("data-score", "none");
  await expect(s.locator(".cr-gauge")).not.toContainText("/100");
  const [partial] = await Promise.all([page.waitForEvent("download"), page.click("#scan-baseline")]);
  const baseline = JSON.parse(Buffer.concat(await (await partial.createReadStream()).toArray()).toString());
  expect(baseline.total).toBeNull();
  expect(baseline.devices[0].points).toBeNull();
  // Desktop coverage 80, phone 0 → 40.
  await expect(s).toHaveAttribute("data-coverage", "40");
  await expect(s).toContainText("Partial evidence");
  const desktop = s.locator('.cr-dev[data-device="desktop"]');
  await expect(desktop.locator('[data-check="withdraw"]')).toContainText("Not observed");
  await expect(desktop.locator('[data-check="initial"]')).toContainText("15/30");
  await expect(s.locator('.cr-dev[data-device="phone"] [data-check="initial"]')).toContainText("Not tested");
});

test("Score: no recognized evidence is not scored, never a perfect score", async ({ page }) => {
  await open(page);
  await show(page, scan({ vendors: false }));
  const s = page.locator("#scan-score");
  await expect(s).toHaveAttribute("data-score", "none");
  await expect(s.locator(".cr-gnum")).toHaveText("—");
  await expect(s).toContainText("Not scored");
});

test("Baseline: sanitized download, same origin+profile compare, untrusted files rejected", async ({ page }) => {
  const outside = await open(page);
  const profile = { label: "France", locale: "fr-FR", timezoneId: "Europe/Paris", gpc: false };
  await show(page, scan({ profile }), [{ level: "review", text: "SECRET finding text", scenario: "reject", kind: "update" }]);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#scan-baseline")]);
  const text = await (await dl.createReadStream()).toArray().then((b) => Buffer.concat(b).toString());
  const saved = JSON.parse(text);
  expect(saved.kind).toBe("consentui-baseline");
  expect(saved.version).toBe(2);
  expect(saved.origin).toBe(ORIGIN);
  expect(text).not.toContain("SECRET");
  expect(text).not.toContain("Google Analytics");
  expect(text).not.toContain("QUJD");

  await show(page, scan({ profile }));
  const input = page.locator(".cr-file");
  await input.setInputFiles({ name: "legacy.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({...saved,version:1})) });
  await expect(page.locator("#scan-compare-status")).toContainText("current scoring version");
  await input.setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await expect(page.locator("#scan-compare")).toBeVisible();
  await expect(page.locator("#scan-compare-score")).toHaveText("94 → 100 (+6)");
  await expect(page.locator("#scan-compare")).toContainText("Needs review → Passed");

  for (const edit of [b => b.devices[0].checks.pop(), b => b.total = 100, b => b.devices[1] = b.devices[0], b => b.devices[0].checks[0].points = 0]) {
    const changed = structuredClone(saved);
    edit(changed);
    await input.setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(changed)) });
    await expect(page.locator("#scan-compare-status")).toContainText("Inconsistent baseline");
    await expect(page.locator("#scan-compare")).toBeHidden();
  }
  const other = JSON.stringify({ ...saved, origin: "https://evil.example" });
  await input.setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(other) });
  await expect(page.locator("#scan-compare-status")).toContainText("different origin");
  await expect(page.locator("#scan-compare")).toBeHidden();

  await input.setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...saved, profile: "default" })) });
  await expect(page.locator("#scan-compare-status")).toContainText("different browser profile");

  await input.setInputFiles({ name: "x.html", mimeType: "text/html", buffer: Buffer.from("<img src=x onerror=alert(1)>") });
  await expect(page.locator("#scan-compare-status")).toContainText("not valid JSON");
  await expect(page.locator("#scan-results img[src='x']")).toHaveCount(0);
  expect(outside).toEqual([]);
});

test("PDF + keyboard: print button, keyboard file picker, sample has no baseline", async ({ page }) => {
  await open(page);
  await page.evaluate(() => { window.__printed = 0; window.print = () => window.__printed++; });
  await show(page, scan());
  await page.focus("#scan-pdf");
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => window.__printed)).toBe(1);
  await page.keyboard.press("Tab");
  await expect(page.locator("#scan-baseline")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(".cr-file")).toBeFocused();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#scan-url")).toBeHidden();
  await expect(page.locator("#paste")).toBeHidden();
  await expect(page.locator(".cr-printhead")).toBeVisible();
  await expect(page.locator("#scan-pdf")).toBeHidden();
  await expect(page.locator("#scan-shots")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await show(page, scan(), [], true);
  await expect(page.locator("#scan-score")).toHaveCount(1);
  await expect(page.locator("#scan-baseline")).toHaveCount(0);
});

test("Phone: score section fits 390px without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await show(page, scan());
  const box = await page.locator("#scan-score").boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
