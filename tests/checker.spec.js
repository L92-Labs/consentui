import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const root = new URL("../docs/", import.meta.url).pathname;
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
};
let server, base;
test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const route = new URL(req.url, "http://x").pathname;
    const path = normalize(["/checker/demo","/checker/"].includes(route) ? "/checker.html" : route.replace(/^\/checker\//, "/")).replace(/^(\.\.[/\\])+/, "");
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

const SECRET = "SECRETVALUE123";
function har(entries) {
  return JSON.stringify({ log: { version: "1.2", pages: [{ title: "https://shop.example.org/" }], entries } });
}
const entry = (url, extra = {}) => ({
  startedDateTime: extra.t || "2026-12-20T10:00:00.000Z",
  request: { method: "GET", url, cookies: extra.cookies || [], headers: [] },
  response: { status: 200, cookies: [], headers: extra.headers || [], content: extra.content || { mimeType: "image/gif" } },
});

async function open(page) {
  const outside = [];
  page.on("request", (r) => {
    if (!r.url().startsWith(base) && !r.url().startsWith("blob:") && !r.url().startsWith("data:")) outside.push(r.url());
  });
  await page.goto(base + "/checker.html");
  return outside;
}

test("Page source: catalog matches, Consent Mode v2 order and no outside requests", async ({ page }) => {
  const outside = await open(page);
  await page.fill(
    "#paste",
    `<script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('consent', 'default', { ad_storage: 'denied', analytics_storage: 'denied', wait_for_update: 500 });
      gtag('js', new Date());
      gtag('config', 'G-ABC123');
    </script>
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-ABC123"></script>
    <a href="https://www.facebook.com/somepage">Follow us</a>
    <img src="https://google-analytics.com.attacker.test/collect">
    <script src="https://notgoogle-analytics.com/x.js"></script>`,
  );
  await page.click("#evidence-form button[type=submit]");
  await expect(page.locator("#results")).toBeVisible();
  const vendors = page.locator("#vendors");
  await expect(vendors).toContainText("Google Analytics");
  await expect(vendors).toContainText("Google Tag Manager");
  // Facebook page links and lookalike hosts are not trackers.
  await expect(vendors).not.toContainText("Meta Pixel");
  await expect(page.locator("#vendors tr")).toHaveCount(2);
  const findings = page.locator("#findings");
  await expect(findings).toContainText("default comes before Google tags");
  await expect(findings).toContainText("ad_user_data and ad_personalization");
  await expect(page.locator("#signals")).toContainText("denied");
  expect(outside).toEqual([]);
});

test("Default after tags and granted defaults need review", async ({ page }) => {
  await open(page);
  await page.fill(
    "#paste",
    `gtag('config','G-XYZ'); gtag("consent","default",{ad_storage:"granted",analytics_storage:"granted",ad_user_data:"granted",ad_personalization:consentState});`,
  );
  await page.click("#evidence-form button[type=submit]");
  const findings = page.locator("#findings");
  await expect(findings).toContainText("appears after a Google tag");
  await expect(findings).toContainText("grants ad_storage, analytics_storage, ad_user_data");
  await expect(findings).toContainText("set dynamically): ad_personalization");
});

test("HAR: decodes gcs/gcd and never echoes values or query strings", async ({ page }) => {
  await open(page);
  const text = har([
    entry(`https://region1.google-analytics.com/g/collect?v=2&tid=G-ABC&cid=${SECRET}&gcs=G100&gcd=13p3p3p2p5l1`, {
      t: "2026-12-20T10:00:01.000Z",
      cookies: [{ name: "_ga", value: SECRET }, { name: "session_" + "private", value: SECRET }],
    }),
    entry(`https://region1.google-analytics.com/g/collect?v=2&cid=${SECRET}&gcs=G111&gcd=13r3r3r2r5l1`, {
      t: "2026-12-20T10:00:05.000Z",
      headers: [{ name: "Set-Cookie", value: `_fbp=${SECRET}; Path=/` }],
    }),
    entry(`https://www.clarity.ms/tag/abc?ref=${SECRET}`),
  ]);
  await page.setInputFiles("#har-file", { name: "site.har", mimeType: "application/json", buffer: Buffer.from(text) });
  await page.click("#evidence-form button[type=submit]");
  await expect(page.locator("#results")).toBeVisible();
  await expect(page.locator("#vendors")).toContainText("Google Analytics");
  await expect(page.locator("#vendors")).toContainText("Meta Pixel");
  await expect(page.locator("#hits tr")).toHaveCount(2);
  await expect(page.locator("#hits tr").first()).toContainText("analytics denied");
  await expect(page.locator("#hits tr").nth(1)).toContainText("denied → granted");
  await expect(page.locator("#cookie-note")).toContainText("1 other storage name(s) were counted but not shown");
  const body = await page.locator("main").innerText();
  expect(body).not.toContain(SECRET);
  expect(body).not.toContain("session_private");
  expect(body).not.toContain("cid=");
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== "consentui-theme"))).toEqual([]);
});

test("ConsentUI scan converts to a sanitized dashboard import", async ({ page }) => {
  await open(page);
  const scan = {
    origin: "https://shop.example.org",
    mode: "audit",
    review: true,
    pages: [{ state: "review" }, { state: "unavailable" }],
    suggestions: {
      vendors: [{ name: "Hotjar", purpose: "replay" }, { name: "Invented Vendor", purpose: "analytics" }],
      cookies: [{ name: "_hjSessionUser_1", vendor: "Hotjar", purpose: "replay" }, { name: "cart_token", purpose: "review" }],
      proxyIndicators: ["/metrics/g/collect"],
      sdkSignals: [],
    },
    verification: { google: "review" },
  };
  await page.setInputFiles("#scan-file", { name: "scan.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(scan)) });
  await page.click("#evidence-form button[type=submit]");
  const findings = page.locator("#findings");
  await expect(findings).toContainText("marked this site for review");
  await expect(findings).toContainText("1 scanned page(s) could not be loaded");
  await expect(findings).toContainText("Hotjar records sessions");
  await expect(page.locator("#origin")).toHaveValue("https://shop.example.org");
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#convert-form button")]);
  const data = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(data.origin).toBe("https://shop.example.org");
  expect(data.suggestions.vendors.map((v) => v.name)).toEqual(["Hotjar"]);
  expect(JSON.stringify(data)).not.toContain("cart_token");
  expect(JSON.stringify(data)).not.toContain("Invented");
  await page.click("#evidence-form button[type=reset]");
  await expect(page.locator("#results")).toBeHidden();
});

test("Command builder needs an approved HTTPS or localhost URL", async ({ page }) => {
  await open(page);
  await expect(page.locator("#local > summary")).toBeVisible();
  await page.click("#local > summary");
  await page.fill("#site", "http://example.org/");
  await page.click("#command-form button[type=submit]");
  await expect(page.locator("#command-status")).toContainText("Enter an HTTPS URL");
  await page.fill("#site", "https://www.example.org/shop?utm=1#top");
  await page.click("#command-form button[type=submit]");
  await expect(page.locator("#command-status")).toContainText("approval");
  await expect(page.locator("#command-box")).toBeHidden();
  await page.check("#approved");
  await page.check("#discover");
  await page.selectOption("#google-mode", "advanced");
  await page.click("#command-form button[type=submit]");
  await expect(page.locator("#command")).toContainText(
    "CONSENTUI_GOOGLE_MODE=advanced npx consentui scan 'https://www.example.org/shop' --discover --max-pages 3 --output consentui-scan.json",
  );
  await expect(page.locator("#command")).not.toContainText("utm");
});

test("Playground and mobile layout stay usable", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await open(page);
  await expect(page.locator("#sim-out")).toContainText("gcs=G100");
  await page.check("#sim input[value=analytics_storage]");
  await expect(page.locator("#sim-out")).toContainText("gcs=G101");
  await expect(page.locator("#sim-code")).toContainText("analytics_storage: 'granted'");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

// ---------- hosted scan ----------
const PIXEL = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";
const SCAN = {
  origin: "https://shop.example.org",
  results: [
    {
      scenario: "initial",
      observed: true,
      requests: ["Google Analytics", "Hotjar"],
      storage: ["Hotjar"],
      google: { default: { analytics_storage: "denied", ad_storage: "granted" } },
      hits: [{ gcs: "G110", gcd: null }],
    },
    { scenario: "reject", observed: false, requests: [], storage: [], google: {}, hits: [] },
    {
      scenario: "accept",
      observed: true,
      requests: ["Google Analytics"],
      storage: ["Google Analytics"],
      google: { update: { analytics_storage: "granted", ad_storage: "granted" } },
      hits: [],
    },
    { scenario: "withdraw", observed: false, requests: [], storage: [], google: {}, hits: [] },
    { scenario: "mobile", observed: true, requests: [], storage: [], google: {}, hits: [] },
  ],
  screenshots: { desktop: PIXEL, mobile: PIXEL },
  skipped: 7,
  suggestions: {
    vendors: [{ name: "Google Analytics", purpose: "analytics" }, { name: "Hotjar", purpose: "replay" }],
    cookies: [{ name: "_hjSessionUser_", vendor: "Hotjar", purpose: "replay" }],
  },
};

async function mockApi(page, { config, result = SCAN, status = 200 }) {
  const calls = [];
  await page.route(base + "/api/check", async (route) => {
    const req = route.request();
    calls.push({ method: req.method(), body: req.postDataJSON?.() ?? null });
    if (req.method() === "GET") return route.fulfill({ json: config });
    return route.fulfill({ status, json: result });
  });
  await page.route(base + "/api/check/challenge", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<button id="ok">I am human</button><script>document.getElementById("ok").onclick=()=>parent.postMessage({type:"consentui-token",token:"tok-1"},"*")</script>`,
    }),
  );
  return calls;
}

test("Hosted scan: disclosed, only on start, scenarios and dashboard handoff", async ({ page }) => {
  const calls = await mockApi(page, { config: { siteKey: null, dashboard: base + "/dash/" } });
  const outside = await open(page);
  await expect(page.locator("#scan-disclosure")).toContainText("without its query or fragment");
  await expect(page.locator("#scan-disclosure")).toContainText("processed on that server");
  await expect(page.locator("#scan-disclosure")).toContainText("POST requests");
  await expect(page.locator("#scan-disclosure")).toContainText("recognized consent banners");
  await page.waitForTimeout(300);
  expect(calls).toEqual([]);

  await page.fill("#scan-url", "http://shop.example.org/");
  await page.click("#scan-start");
  await expect(page.locator("#scan-status")).toContainText("HTTPS");
  await page.fill("#scan-url", "https://shop.example.org/?private=omit#top");
  await page.click("#scan-start");
  await expect(page.locator("#scan-status")).toContainText("approval");
  expect(calls).toEqual([]);

  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-results")).toBeVisible();
  expect(calls.map((c) => c.method)).toEqual(["GET", "POST"]);
  expect(calls[1].body).toEqual({ url: "https://shop.example.org/", approved: true, token: "", region: "default", gpc: false, journey: true });
  await expect(page.locator("#scan-challenge")).toBeHidden();

  await expect(page.locator("#scan-origin")).toHaveText("https://shop.example.org");
  await expect(page.locator("#scan-scenarios .scenario")).toHaveCount(5);
  const initial = page.locator('[data-scenario="initial"]');
  await expect(initial).toContainText("Google Analytics, Hotjar");
  await expect(initial.locator(".v-granted")).toHaveCount(1);
  await expect(initial).toContainText("gcs=G110 (ad granted, analytics denied)");
  await expect(page.locator('[data-scenario="reject"]')).toContainText("Incomplete");
  await expect(page.locator('[data-scenario="withdraw"]')).toContainText("Incomplete");
  const recs = page.locator("#scan-recs");
  await expect(recs).toContainText("Storage matching Hotjar was present before any choice");
  await expect(recs).toContainText("default grants ad_storage");
  await expect(recs).toContainText("No default was captured for ad_user_data, ad_personalization");
  await expect(recs).toContainText("No recognized reject button");
  await expect(recs).toContainText("could not be reopened");
  await expect(recs).toContainText("7 request(s) were skipped");
  await expect(page.locator("#scan-summary")).toContainText("Incomplete2");
  await expect(page.locator("#scan-shots img")).toHaveCount(2);
  await expect(page.locator("#scan-suggestions")).toContainText("_hjSessionUser_");
  // Evidence from step 2 stays separate and untouched.
  await expect(page.locator("#results")).toBeHidden();

  await expect(page.locator("#scan-handoff")).toHaveText("Create project in dashboard");
  const [popup] = await Promise.all([page.waitForEvent("popup"), page.click("#scan-handoff")]);
  const url = new URL(popup.url());
  expect(url.origin + url.pathname).toBe(base + "/dash/");
  expect(url.hash.startsWith("#scan=")).toBe(true);
  expect(JSON.parse(decodeURIComponent(url.hash.slice(6)))).toEqual({
    origin: "https://shop.example.org",
    vendors: ["Google Analytics", "Hotjar"],
  });
  expect(outside.filter((u) => !u.startsWith(base))).toEqual([]);
});

test("Hosted scan: challenge token from the frame only, download without dashboard", async ({ page }) => {
  const calls = await mockApi(page, { config: { siteKey: "0xSITE", dashboard: null } });
  await open(page);
  await page.fill("#scan-url", "https://shop.example.org/");
  await page.check("#scan-approved");
  await page.click("#scan-start");
  const frame = page.frameLocator("#scan-challenge iframe");
  await expect(frame.locator("#ok")).toBeVisible();
  await expect(page.locator("#scan-status")).toContainText("human check");
  // A message from another source must be ignored.
  await page.evaluate(() => window.postMessage({ type: "consentui-token", token: "forged" }, "*"));
  await page.waitForTimeout(200);
  expect(calls.map((c) => c.method)).toEqual(["GET"]);
  await frame.locator("#ok").click();
  await expect(page.locator("#scan-results")).toBeVisible();
  expect(calls[1].body).toEqual({ url: "https://shop.example.org/", approved: true, token: "tok-1", region: "default", gpc: false, journey: true });
  await expect(page.locator("#scan-challenge")).toBeHidden();
  await expect(page.locator("#scan-handoff")).toHaveText("Download suggestions (JSON)");
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#scan-handoff")]);
  const data = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(data.origin).toBe("https://shop.example.org");
  expect(data.suggestions.vendors.map((v) => v.name)).toEqual(["Google Analytics", "Hotjar"]);
});

test("Hosted scan: server errors are shown as text", async ({ page }) => {
  await mockApi(page, { config: { siteKey: null, dashboard: null }, status: 400, result: { error: "<b>redirect</b>" } });
  await open(page);
  await page.fill("#scan-url", "https://shop.example.org/");
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-status")).toContainText("The scan failed: <b>redirect</b>");
  await expect(page.locator("#scan-results")).toBeHidden();
  await expect(page.locator("#scan-start")).toBeEnabled();
});

test("Hosted scan results fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await mockApi(page, { config: { siteKey: null, dashboard: null } });
  await open(page);
  await page.fill("#scan-url", "https://shop.example.org/");
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-results")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

test("Example is local, responsive, and replaced entirely by a live report", async ({ page }) => {
  const calls = await mockApi(page, { config: { dashboard: null } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const outside = await open(page);
  const report = page.locator("#scan-results");
  await expect(report).toBeHidden();
  await page.locator(".cs-sample").click();
  await expect(page).toHaveURL(base + "/checker/demo");
  await expect(report).toHaveAttribute("data-report", "sample");
  await expect(report.locator("#scan-ai-guidance")).toBeVisible();
  await expect(report.locator("#scan-shots img")).toHaveCount(2);
  await expect(report).toContainText("10 of 10 scenarios observed");
  await expect(report).toContainText(/sample|synthetic/i);
  await expect(report).toContainText("foldpress.example");
  await expect(report.locator("#scan-handoff")).toHaveCount(0);
  await expect(report.locator(".scenario")).toHaveCount(10);
  const replay = report.locator(".cr-replay:visible");
  await expect(replay).toBeVisible();
  await replay.locator(".cr-event-row").first().click();
  await expect(replay.locator(".cr-event-context")).toBeVisible();
  const toggle = replay.locator('button[data-kind="action"]');
  await toggle.click();
  await expect(replay.locator(".is-action").first()).toBeHidden();
  await toggle.click();
  await expect(replay.locator(".is-action").first()).toBeVisible();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  expect(calls).toEqual([]);
  expect(outside).toEqual([]);
  await page.getByRole("button", {name:"Check your site"}).click();
  await expect(page).toHaveURL(base + "/checker/");
  await page.fill("#scan-url", "shop.example.org/catalog?q=private#token");
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(report).toHaveAttribute("data-report", "live");
  await expect(report).toBeVisible();
  expect(calls[1].body.url).toBe("https://shop.example.org/catalog");
  await expect(report).not.toContainText("foldpress.example");
  await expect(report).not.toContainText("0.84");
  await expect(report.locator("#scan-handoff")).toBeVisible();
  expect(errors).toEqual([]);
});

test("Cancelling the challenge clears the example and permits a fresh scan", async ({ page }) => {
  const calls = await mockApi(page, { config: { siteKey: "test" } });
  await open(page);
  await page.fill("#scan-url", "https://shop.example.org");
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-challenge iframe")).toBeVisible();
  await page.click("#scan-cancel");
  await expect(page.locator("#scan-status")).toContainText("cancelled");
  await expect(page.locator("#scan-challenge iframe")).toHaveCount(0);
  await expect(page.locator("#scan-results")).toBeHidden();
  expect(calls.map((call) => call.method)).toEqual(["GET"]);
  await page.click("#scan-start");
  await page.frameLocator("#scan-challenge iframe").locator("#ok").click();
  await expect(page.locator("#scan-origin")).toHaveText(SCAN.origin);
  expect(calls.map((call) => call.method)).toEqual(["GET", "POST"]);
});

test("Missing scenarios never produce a reassuring report or handoff", async ({ page }) => {
  await mockApi(page, { config: {}, result: { ...SCAN, results: [] } });
  await open(page);
  await page.fill("#scan-url", SCAN.origin);
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-status")).toContainText("incomplete report");
  await expect(page.locator("#scan-results")).toBeHidden();
  await expect(page.locator("#scan-handoff")).toHaveCount(0);
});

test("Review flags follow the evidence in each scenario", async ({ page }) => {
  const result = structuredClone(SCAN);
  Object.assign(result.results[1], { observed: true, hits: [{ gcs: "G101", gcd: "13q3q3q3q1" }] });
  result.results[4].google = { update: { ad_user_data: "granted" } };
  await mockApi(page, { config: {}, result });
  await open(page);
  await page.fill("#scan-url", SCAN.origin);
  await page.check("#scan-approved");
  await page.fill("#scan-url", "www.shop.example.org");
  await expect(page.locator("#scan-approved")).not.toBeChecked();
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-origin")).toHaveText(SCAN.origin);
  const tabs = page.locator("#scan-results [role=tab]");
  await expect(tabs).toHaveCount(5);
  for (const i of [0, 1, 4]) await expect(tabs.nth(i)).toContainText("Review");
  await tabs.first().focus();
  await page.keyboard.press("ArrowDown");
  const reject = page.locator('[data-scenario="reject"]');
  await expect(reject).toBeVisible();
  await expect(reject).toContainText("gcd=13q3q3q3q1");
  await expect(page.locator("#scan-recs")).not.toContainText("No recognized storage");
  await page.keyboard.press("End");
  await expect(page.locator('[data-scenario="mobile"]')).toBeVisible();
  await page.locator("#scan-shots button").first().click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#scan-shots button").first()).toBeFocused();
});

test("A report for a different host is never offered for import", async ({ page }) => {
  await mockApi(page, { config: {}, result: { ...SCAN, origin: "https://foldpress.example" } });
  await open(page);
  await page.fill("#scan-url", SCAN.origin);
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-status")).toContainText("incomplete report");
  await expect(page.locator("#scan-results")).toBeHidden();
});

test("Stopping a submitted scan prevents a late report from appearing", async ({ page }) => {
  let finish;
  const delayed = new Promise((resolve) => { finish = resolve; });
  await page.route(base + "/api/check", async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: {} });
    await delayed;
    await route.fulfill({ json: SCAN });
  });
  await open(page);
  await page.fill("#scan-url", SCAN.origin);
  await page.check("#scan-approved");
  const submitted = page.waitForRequest((r) => r.method() === "POST");
  await page.click("#scan-start");
  await submitted;
  await expect(page.locator("#scan-url")).not.toBeEditable();
  await expect(page.locator("#scan-approved")).toBeDisabled();
  await page.click("#scan-cancel");
  finish();
  await expect(page.locator("#scan-status")).toContainText("server may still finish");
  await expect(page.locator("#scan-results")).toBeHidden();
  await expect(page.locator("#scan-url")).toBeEditable();
});

test("Timeline is illustrative and scan details are available before submitting", async ({ page }) => {
  const calls = await mockApi(page, { config: {} });
  await open(page);
  await page.getByRole("button", { name: "Banner shown" }).click();
  await expect(page.locator("#cs-time")).toHaveText("1.41 s");
  await page.getByRole("button", { name: "Analytics", exact: true }).click();
  await expect(page.locator("#cs-time")).toHaveText("0.84 s");
  await page.getByRole("link", { name: "How it works" }).click();
  await expect(page.locator("#scan-api")).toBeVisible();
  expect(calls).toEqual([]);
});

test("CMP comparison uses the first visit for reject and accept, then acceptance for withdrawal", async ({ page }) => {
  const result = structuredClone(SCAN);
  Object.assign(result.results[1], { observed: true });
  Object.assign(result.results[3], {
    observed: true,
    storage: ["Google Analytics"],
    google: { update: { analytics_storage: "denied" } },
  });
  await mockApi(page, { config: {}, result });
  await open(page);
  await page.fill("#scan-url", SCAN.origin);
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-origin")).toHaveText(SCAN.origin);
  const report = page.locator("#scan-results");
  const diff = report.locator(".cr-changes:visible");
  await report.locator('[data-key="reject"]').click();
  await expect(diff).toContainText("Storage matches only before: Hotjar");
  await report.locator('[data-key="accept"]').click();
  await expect(diff).toContainText("Storage matches only after: Google Analytics");
  await expect(diff).toContainText("analytics_storage: denied → granted");
  await report.locator('[data-key="withdraw"]').click();
  await expect(diff).toContainText("Storage matched at both checks: Google Analytics");
  await expect(diff).toContainText("analytics_storage: granted → denied");
  await expect(diff).not.toContainText("Hotjar");
  await expect(report).toContainText("cannot certify legal compliance");
});

test("phone partial consent and withdrawal use their own market and baseline", async ({ page }) => {
  const result = structuredClone(SCAN);
  result.profile = { id: "fr", label: "France", locale: "fr-FR", timezoneId: "Europe/Paris", gpc: true };
  const record = (scenario, storage, update = {}) => ({ scenario, storage, observed: true, google: { update }, requests: [], hits: [] });
  result.results.push(record("partial", ["Google Analytics"], { analytics_storage: "granted" }),
    record("mobile-reject", []), record("mobile-accept", ["Hotjar"], { analytics_storage: "granted" }),
    record("mobile-withdraw", [], {analytics_storage: "denied"}), record("mobile-partial", ["Hotjar"], {ad_storage: "granted"}));
  result.network = {runner:"eu", colo:"DUB"};
  const calls = await mockApi(page, {config:{runners:["eu"]}, result});
  await page.setViewportSize({width: 320, height: 750});
  await open(page);
  await page.fill("#scan-url", result.origin);
  await page.selectOption("#scan-region", "fr");
  await page.locator("#network-picker").evaluate(el => el.hidden = false);
  await page.selectOption("#scan-runner", "eu");
  await page.check("#scan-gpc");
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-origin")).toHaveText(result.origin);
  expect(calls[1].body).toMatchObject({region:"fr", runner:"eu", journey:true, gpc:true});
  await expect(page.locator("#scan-results")).toContainText("DUB");
  await expect(page.locator("#scan-results")).toContainText("Europe/Paris");
  await expect(page.locator("#scan-results [role=tab]")).toHaveCount(10);
  await page.locator('[data-key="mobile-withdraw"]').click();
  await expect(page.locator(".cr-changes:visible")).toContainText("Storage matches only before: Hotjar");
  await page.locator('[data-key="mobile-partial"]').click();
  await expect(page.locator(".cr-changes:visible")).toContainText("ad_storage");
  await expect(page.locator("#scan-recs")).toContainText("Phone · Analytics only");
  await expect(page.locator('[data-key="partial"]')).not.toContainText("Review");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
});

test("hosted evidence separates command order and first-party hints from delivery", async ({ page }) => {
  const result = structuredClone(SCAN);
  result.results[0].evidence = { commands: ["config","default","update"], unknownHosts: 2, firstParty: ["Google measurement"] };
  await mockApi(page, { config: {}, result });
  await open(page);
  await page.fill("#scan-url", result.origin);
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-origin")).toHaveText(result.origin);
  await page.locator('[data-key="initial"]').click();
  await page.locator(".check-order summary").click();
  await expect(page.locator(".check-order li")).toHaveText(["config", "default", "update"]);
  await expect(page.locator("#scan-recs")).toContainText("initialization order");
  await expect(page.locator(".scenario:visible")).toContainText("Unclassified external hosts · 2");
  await expect(page.locator(".scenario:visible")).toContainText("cannot confirm downstream delivery");
});

test("silent phone, late defaults, denied acceptance and marketing requests cannot earn a perfect score", async ({ page }) => {
  const result = structuredClone(SCAN);
  result.profile = { id:"default", locale:"en-US", label:"Browser default", timezoneId:"UTC", gpc:false };
  result.suggestions.vendors = [{ name:"Meta Pixel", purpose:"marketing" }];
  result.results = ["initial","accept","reject","partial","withdraw","mobile","mobile-accept","mobile-reject","mobile-withdraw","mobile-partial"].map(scenario => ({
    scenario, observed: true, requests: scenario === "reject" ? ["Meta Pixel"] : [], storage: [], hits: [],
    google: scenario.startsWith("mobile") ? {} : { default:{ analytics_storage:"denied", ad_storage:"denied", ad_user_data:"denied", ad_personalization:"denied" } },
    evidence: { commands:[...Array(101).fill("event"), "default"] },
  }));
  result.results.find(r => r.scenario === "mobile").evidence.commands = [];
  await mockApi(page, { config:{}, result });
  await open(page);
  await page.fill("#scan-url", result.origin);
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-origin")).toHaveText(result.origin);
  await expect(page.locator("#scan-recs")).toContainText("initialization order");
  await expect(page.locator("#scan-recs")).toContainText("no granted Consent Mode update");
  await expect(page.locator("#scan-recs")).toContainText("Meta Pixel");
  await expect(page.locator('[data-device="phone"] .cr-devpts')).toContainText("—");
  await expect(page.locator("#scan-score")).toHaveAttribute("data-coverage", "50");
});

test("First-load evidence separates shared cookies, resource requests and denied pings", async ({ page }) => {
  const result = structuredClone(SCAN);
  result.profile = { id: "default", locale: "en-US", label: "Browser default", timezoneId: "UTC", gpc: false };
  result.suggestions.vendors = ["Matomo Cloud", "Piwik PRO", "Google Fonts", "Google Ads", "PostHog"]
    .map(name => ({ name, purpose: name === "Google Fonts" ? "review" : "analytics" }));
  result.suggestions.cookies = [{ name: "_pk_id.", vendor: "Matomo Cloud", purpose: "analytics" }];
  const events = [100, 150, 200, 210, 230].map(t => ({
    t, kind: "request", basis: "observed", vendor: "Google Fonts", outcome: "delivered",
  }));
  result.results = ["initial", "reject", "accept", "withdraw", "partial", "mobile", "mobile-reject", "mobile-accept", "mobile-withdraw", "mobile-partial"]
    .map(scenario => ({
      scenario, observed: ["initial", "mobile"].includes(scenario),
      requests: [], storage: [], google: {}, hits: [],
    }));
  Object.assign(result.results[0], {
    requests: ["Google Fonts", "Google Ads", "Piwik PRO"],
    storage: ["Matomo Cloud", "PostHog"],
    hits: Array(4).fill({ gcs: "G100" }),
    replay: { version: 1, mode: "simulation", events },
  });
  result.results[5].requests = ["Google Fonts"];
  await mockApi(page, { config: {}, result });
  await open(page);
  await page.fill("#scan-url", result.origin);
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-origin")).toHaveText(result.origin);
  await expect(page.locator("#scan-score")).toHaveAttribute("data-score", "none");
  await expect(page.locator("#scan-score")).not.toContainText("/100");
  await expect(page.locator("#scan-recs")).toContainText("G100");
  await expect(page.locator("#scan-recs")).not.toContainText("Phone · The scanner did not capture");
  await expect(page.locator("#scan-results")).not.toContainText("Deny every signal by default");
  await expect(page.locator("#scan-suggestions")).not.toContainText("Matomo Cloud");
  const desktop = page.locator('[data-scenario="initial"]');
  await expect(desktop).toContainText("Matomo or Piwik PRO");
  await expect(desktop).toContainText("analytics denied) ×4");
  const replay = page.locator(".cr-replay:visible");
  await expect(replay.locator(".cr-event-row")).toHaveText([/Google Fonts ×5/]);
  await replay.locator(".cr-event-row").click();
  await expect(replay).toContainText("100, 150, 200, 210, 230");
  await expect(page.locator(".cr-fix").filter({ hasText: "Test the action manually" })).toHaveCount(1);
});

test("a granted default remains in effect after refusal unless overridden", async ({page})=>{
  const result=structuredClone(SCAN);
  for(const row of result.results.filter(r=>["reject","withdraw"].includes(r.scenario))){
    row.observed=true;
    row.google={default:{ad_storage:"granted", analytics_storage:"granted"},update:{analytics_storage:"denied"}};
  }
  await mockApi(page,{config:{},result});
  await open(page);
  await page.fill("#scan-url",result.origin);
  await page.check("#scan-approved");
  await page.click("#scan-start");
  for(const stage of ["After reject","After withdrawal"])
    await expect(page.locator("#scan-recs")).toContainText(stage + ", the default still grants ad_storage with no overriding update observed.");
  await expect(page.locator("#scan-recs")).not.toContainText("No recognized storage or granted update");
});

test("static report presents actual evidence without triggering a scan, live AI or a project write",async({page})=>{
  const apiCalls=[];
  page.on("request",req=>{if(req.url().includes("/api/")||req.method()!=="GET")apiCalls.push(req.method())});
  await page.setViewportSize({width:390,height:844});
  await page.goto(base+"/checker/demo");
  await expect(page.locator("#scan-score")).toHaveAttribute("data-coverage","100");
  await expect(page.locator("#scan-ai-attribution")).toContainText("Illustrative");
  await expect(page.locator("#scan-ai-attribution")).not.toContainText("Suggested by");
  await expect(page.locator("#ce-details")).toBeHidden();
  await page.locator(".cr-jump select").selectOption("scan-observations");
  await expect(page.locator("#ce-details")).toBeVisible();
  await expect(page.locator("#scan-vendors details").first()).toBeAttached();
  await expect(page.locator("#scan-evidence")).not.toContainText("None000");
  await expect(page.locator("#scan-gaps")).toContainText("Meta Pixel");
  const desktop=page.locator('.cr-evdev[data-device="desktop"]');
  await desktop.locator("select").selectOption("3");
  expect(await desktop.locator(".is-services thead th:visible").last().evaluate(th => th.clientWidth)).toBeGreaterThan(120);
  await expect(desktop.locator('[data-service="Meta Pixel"] .is-stored:visible')).toHaveCount(1);
  await desktop.locator(".is-services [data-evkey=withdraw]").click();
  await expect(page.locator(".scenario[data-scenario=withdraw]")).toBeVisible();
  await page.locator(".cr-jump select").selectOption("scan-ai-guidance");
  await expect(page.locator("#scan-ai-guidance")).toBeInViewport();
  await expect(page.locator("#scan-baseline,#scan-handoff")).toHaveCount(0);
  expect(apiCalls).toEqual([]);
});

test("saved audience measurement after refusal is visible even without recognized storage", async ({page})=>{
  const result=structuredClone(SCAN);
  for(const row of result.results.filter(r=>["reject","withdraw"].includes(r.scenario))){
    Object.assign(row,{observed:true, google:{}, storage:[], requests:[], hits:[], recordedChoice:"audience-only"});
  }
  await mockApi(page,{config:{},result});
  await open(page);
  await page.fill("#scan-url",result.origin);
  await page.check("#scan-approved");
  await page.click("#scan-start");
  await expect(page.locator("#scan-recs")).toContainText("After refusal, the banner still recorded audience measurement as on");
  await expect(page.locator("#scan-recs")).toContainText("After withdrawal, the banner still recorded audience measurement as on");
  await expect(page.locator("#scan-recs")).not.toContainText("No recognized storage or granted update");
});

for (const mode of ["advanced", "ping only", "gcd only", "mixed", "retained", "grant", "accept mismatch", "partial mismatch", "truncated", "field hint", "blank acceptance"]) {
  test("Consent Mode evidence · " + mode, async ({ page }) => {
    const denied = { analytics_storage:"denied", ad_storage:"denied", ad_user_data:"denied", ad_personalization:"denied" };
    const result = structuredClone(SCAN);
    result.profile = { id:"default", locale:"en-US", label:"Browser default", timezoneId:"UTC", gpc:false };
    result.suggestions = { vendors:[{ name:"Google Analytics", purpose:"analytics" }], cookies:[] };
    result.results = ["initial","reject","accept","withdraw","partial","mobile","mobile-reject","mobile-accept","mobile-withdraw","mobile-partial"].map(scenario => {
      const yes = /accept|partial/.test(scenario);
      return { scenario, observed:true, requests:["Google Analytics"], storage:[],
        hits:[{ gcs:yes ? "G101" : "G100" }],
        google:{ default:denied, update:yes ? {...denied, analytics_storage:"granted"} : denied } };
    });
    const initial = result.results[0];
    if (mode === "ping only") initial.google = {};
    if (mode === "gcd only") {
      initial.google = {};
      initial.hits = [{gcs:null, gcd:"13p3p3p3p5l1"}];
    }
    if (mode === "mixed") initial.hits.push({gcs:"G111"});
    if (mode === "accept mismatch") result.results[2].hits = [{gcs:"G100"}];
    if (mode === "partial mismatch") result.results[4].hits = [{gcs:"G100"}];
    if (mode === "field hint") initial.observations = { fields:[{vendor:"Google Analytics",kind:"uid"}], commands:[], storage:[] };
    if (mode === "blank acceptance") Object.assign(result.results[2], {google:{},hits:[],requests:[]});
    if (mode === "truncated") initial.evidence = {truncated:true};
    if (mode === "retained") result.results[3].storage = ["Google Analytics"];
    if (mode === "grant") {
      initial.google.default = {...denied, analytics_storage:"granted"};
      initial.hits = [{gcs:"G101"}];
    }
    await mockApi(page, {config:{}, result});
    await open(page);
    await page.fill("#scan-url", result.origin);
    await page.check("#scan-approved");
    await page.click("#scan-start");
    const score = page.locator("#scan-score");
    await expect(score).toHaveAttribute("data-coverage","100");
    await expect(score).toHaveAttribute("data-score",mode === "advanced" ? "100" : mode === "grant" ? "93" : "none");
    await expect(score.locator('a[href*="consent-debugging"]')).toHaveCount(1);
    if (mode === "advanced" || mode === "ping only") {
      await expect(page.locator("#scan-gaps")).not.toContainText("Google Analytics (desktop)");
      await expect(page.locator("#scan-print")).toContainText("does not establish anonymity");
      await expect(page.locator("#scan-recs")).not.toContainText("signaled granted storage");
    }
    if (mode === "gcd only") await expect(page.locator("#scan-print")).toContainText("Devices differ");
    if (mode === "mixed") await expect(page.locator("#scan-recs")).toContainText("signaled granted storage");
    if (mode === "retained") await expect(page.locator("#scan-recs")).toContainText("cannot establish a new write");
  });
}

test("Regional source and gcd-only HAR do not establish an applicable Google state", async ({ page }) => {
  await open(page);
  const raw = har([entry("https://www.google-analytics.com/g/collect?gcd=13r3r3r2r5l1")]);
  await page.setInputFiles("#har-file", { name: "example.har", mimeType: "application/json", buffer: Buffer.from(raw) });
  await page.fill("#paste", `gtag("consent","default",{analytics_storage:"granted",region:["US"]});
    gtag("consent","default",{analytics_storage:"denied"});`);
  await page.click("#evidence-form button[type=submit]");
  await expect(page.locator("#findings")).toContainText("Regional defaults found");
  await expect(page.locator("#hits")).toContainText("denied → granted");
  await expect(page.locator("#signals")).not.toContainText(/denied|granted/);
});

test("opt-in page evidence, score drilldown and visual timeline share the current report", async ({page})=>{
 const result=structuredClone(SCAN);
 const first={requests:["Hotjar","Meta Pixel"],storage:[],writes:[],gcs:[]};
 result.results[3] = {...result.results[2], scenario:"withdraw", observations:{forensics:{requests:[],truncated:false},actionUpdate:{analytics_storage:"denied"}}};
 result.pageChecks=[{kind:"contact",observed:true,initial:first,reject:{...first,writes:["Meta Pixel"]}}];
 result.results[0].observations={forensics:{requests:[{vendor:"Hotjar",ms:123,kind:"library",identifiers:[],consentOrder:"unknown"}],truncated:false}};
 const calls=await mockApi(page,{config:{siteKey:null},result});
 await open(page);
 await page.fill("#scan-url",SCAN.origin);
 await page.check("#scan-approved");
 await page.check("#scan-pages");
 await page.click("#scan-start");
 await expect(page.locator("#technical-assessment .i11-dimension")).toHaveCount(6);
 expect(calls.at(-1).body.pages).toBe(true);
 await expect(page.locator("#scan-recs")).not.toContainText("After withdrawal, the latest observed Consent Mode update shows");
 await expect(page.locator(".i11-table").first()).toContainText("Meta Pixel");
 await page.locator(".i11-dimension").nth(2).locator("summary").click();
 await page.locator(".i11-dimension").nth(2).getByRole("button",{name:"Desktop · First visit"}).click();
 await expect(page.locator("#visual-timeline select").first()).toBeVisible();
 await page.locator(".i11-traces > summary").click();
 await page.locator(".i11-traces details summary").first().click();
 await expect(page.locator(".i11-traces table").first()).toContainText("123 ms");
 for(const width of [1440,820,390,320]){
  await page.setViewportSize({width,height:860});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
 }
});
