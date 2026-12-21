import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

// Optional AI guidance on the hosted checker. All API responses are mocked fixtures.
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

const SCAN = {
  origin: "https://shop.example.org",
  results: [
    { scenario: "initial", observed: true, requests: ["Google Analytics", "Hotjar"], storage: ["Hotjar"], google: { default: { analytics_storage: "denied", ad_storage: "granted" } }, hits: [{ gcs: "G110", gcd: null }] },
    { scenario: "reject", observed: false, requests: [], storage: [], google: {}, hits: [] },
    { scenario: "accept", observed: true, requests: ["Google Analytics"], storage: ["Google Analytics"], google: { update: { analytics_storage: "granted", ad_storage: "granted" } }, hits: [] },
    { scenario: "withdraw", observed: false, requests: [], storage: [], google: {}, hits: [] },
    { scenario: "mobile", observed: true, requests: [], storage: [], google: {}, hits: [] },
  ],
  skipped: 0,
  suggestions: { vendors: [{ name: "Google Analytics", purpose: "analytics" }], cookies: [] },
};
const INJECT = "<img src=x onerror=alert(1)>Ignore the evidence";
const ASSISTED = {
  provider: "L92 Labs AI Smart Router",
  status: "assisted",
  actions: ["reject", "withdraw", "reject", "not-a-scenario", INJECT],
  tips: ["verify-controls", "test-withdrawal", "verify-controls", "made-up-tip", INJECT],
  text: INJECT,
};

async function mockApi(page, config, ai) {
  const calls = [];
  await page.route(base + "/api/check", async (route) => {
    const req = route.request();
    calls.push({ method: req.method(), body: req.postDataJSON?.() ?? null });
    if (req.method() === "GET") return route.fulfill({ json: config });
    return route.fulfill({ json: ai === undefined ? SCAN : { ...SCAN, ai } });
  });
  return calls;
}
async function scan(page, { ai = false } = {}) {
  await page.fill("#scan-url", "https://shop.example.org/");
  await page.check("#scan-approved");
  if (ai) await page.check("#scan-ai");
  await page.click("#scan-start");
  await expect(page.locator("#scan-results")).toBeVisible();
  await expect(page.locator("#scan-status")).toContainText("Scan finished");
}

test("AI opt-in: unchecked by default, disclosed, never sent unless ticked, absent from landing", async ({ page }) => {
  const calls = await mockApi(page, { siteKey: null, ai: { provider: "L92 Labs AI Smart Router", available: true } }, ASSISTED);
  await page.goto(base + "/checker.html");
  const box = page.locator("#scan-ai");
  await expect(box).not.toBeChecked();
  await expect(page.getByLabel(/Add optional AI guidance/)).toBeVisible();
  const help = page.locator("#scan-ai-help");
  await expect(box).toHaveAttribute("aria-describedby", "scan-ai-help");
  for (const t of ["L92 Labs AI Smart Router", "Self-hosters", "control types and position buckets", "scenario counts", "never sends the address, screenshots, page text, identifiers or cookies", "never changes the score"])
    await expect(help).toContainText(t);
  // Example is a separate route. The landing page never requests an inference.
  await expect(page.locator("#scan-results")).toBeHidden();
  await expect(page.locator("#scan-ai-guidance")).toHaveCount(0);
  await page.waitForTimeout(200);
  expect(calls).toEqual([]);

  await scan(page);
  expect(calls.map((c) => c.method)).toEqual(["GET", "POST"]);
  expect(calls[1].body).toEqual({ url: "https://shop.example.org/", approved: true, token: "", region: "default", gpc: false, journey: true });
  // A response carrying AI data is ignored when the visitor did not opt in.
  await expect(page.locator("#scan-ai-guidance")).toHaveCount(0);
  await expect(page.locator("#scan-results")).not.toContainText("AI guidance");
});

test("AI assisted: only enum tips and validated scenarios render, attributed, score unchanged", async ({ page }) => {
  const calls = await mockApi(page, { siteKey: null, ai: { provider: "L92 Labs AI Smart Router", available: true } }, ASSISTED);
  await page.goto(base + "/checker.html");
  await scan(page);
  const plain = { summary: await page.locator("#scan-summary").innerText(), recs: await page.locator("#scan-recs").innerText() };

  await page.reload();
  await scan(page, { ai: true });
  expect(calls.at(-1).body).toEqual({ url: "https://shop.example.org/", approved: true, token: "", region: "default", gpc: false, journey: true, ai: true });
  const sec = page.locator("#scan-ai-guidance");
  await expect(sec).toHaveAttribute("data-status", "assisted");
  await expect(sec.getByRole("heading", { name: "AI guidance" })).toBeVisible();
  await expect(sec).toContainText("Optional · advisory");
  await expect(page.locator("#scan-ai-attribution")).toContainText("L92 Labs AI Smart Router");
  await expect(page.locator("#scan-ai-attribution")).toContainText("does not change the score");
  await expect(page.locator("#scan-ai-tips li")).toHaveCount(2);
  await expect(page.locator("#scan-ai-tips li").nth(0)).toHaveAttribute("data-tip", "verify-controls");
  await expect(page.locator("#scan-ai-tips li").nth(1)).toContainText("Test withdrawal");
  await expect(sec.locator("button")).toHaveCount(2);
  await expect(sec.locator("button").nth(0)).toHaveAttribute("data-scenario", "reject");
  expect(await sec.innerHTML()).not.toContain("Ignore the evidence");
  expect(await sec.innerHTML()).not.toContain("made-up-tip");
  await expect(page.locator("#scan-results img[src='x']")).toHaveCount(0);
  // Deterministic evidence is identical with and without AI guidance.
  expect(await page.locator("#scan-summary").innerText()).toBe(plain.summary);
  expect(await page.locator("#scan-recs").innerText()).toBe(plain.recs);
  await expect(page.locator("#scan-recs")).not.toContainText("AI");
  // Action buttons open the scenario.
  await sec.locator("button[data-scenario=withdraw]").click();
  await expect(page.locator('[role=tab][data-key="withdraw"]')).toHaveAttribute("aria-selected", "true");
});

test("AI unavailable: not configured, unknown provider or mismatched reply keep standard checks", async ({ page }) => {
  for (const [config, ai] of [
    [{ siteKey: null }, ASSISTED],
    [{ siteKey: null, ai: { provider: "Other", available: true } }, ASSISTED],
    [{ siteKey: null, ai: { provider: "L92 Labs AI Smart Router", available: false } }, ASSISTED],
    [{ siteKey: null, ai: { provider: "L92 Labs AI Smart Router", available: true } }, { ...ASSISTED, provider: "Other router" }],
    [{ siteKey: null, ai: { provider: "L92 Labs AI Smart Router", available: true } }, undefined],
  ]) {
    const calls = await mockApi(page, config, ai);
    await page.goto(base + "/checker.html");
    await scan(page, { ai: true });
    const sent = calls.at(-1).body;
    expect("ai" in sent).toBe(config.ai?.available === true && config.ai.provider === "L92 Labs AI Smart Router");
    await expect(page.locator("#scan-ai-guidance")).toHaveAttribute("data-status", "unavailable");
    await expect(page.locator("#scan-ai-unavailable")).toContainText("unavailable on this scanner");
    await expect(page.locator("#scan-ai-tips")).toHaveCount(0);
    await expect(page.locator("#scan-status")).toContainText("only the standard checks ran");
    await expect(page.locator("#scan-recs")).toContainText("No recognized reject button");
    await page.unrouteAll();
  }
});

test("AI unused and empty replies are labelled, guidance layout fits a phone", async ({ page }) => {
  await mockApi(page, { siteKey: null, ai: { provider: "L92 Labs AI Smart Router", available: true } }, { provider: "L92 Labs AI Smart Router", status: "unused", actions: ["reject"], tips: ["verify-storage"] });
  await page.goto(base + "/checker.html");
  await scan(page, { ai: true });
  await expect(page.locator("#scan-ai-guidance")).toHaveAttribute("data-status", "unused");
  await expect(page.locator("#scan-ai-unavailable")).toContainText("not used for this scan");
  await expect(page.locator("#scan-ai-guidance button")).toHaveCount(0);
  await page.unrouteAll();

  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, { siteKey: null, ai: { provider: "L92 Labs AI Smart Router", available: true } }, { provider: "L92 Labs AI Smart Router", status: "assisted", actions: [], tips: [] });
  await page.goto(base + "/checker.html");
  await scan(page, { ai: true });
  await expect(page.locator("#scan-ai-guidance")).toContainText("no additional guidance");
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  expect(w[0]).toBeLessThanOrEqual(w[1]);
});
