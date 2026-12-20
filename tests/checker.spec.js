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
  expect(calls[1].body).toEqual({ url: "https://shop.example.org/", approved: true, token: "" });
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
  await expect(recs).toContainText("Storage from Hotjar was set before any choice");
  await expect(recs).toContainText("default grants ad_storage");
  await expect(recs).toContainText("does not set ad_user_data, ad_personalization");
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
  expect(calls[1].body).toEqual({ url: "https://shop.example.org/", approved: true, token: "tok-1" });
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
