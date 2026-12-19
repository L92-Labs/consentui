import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { local } from "../server/local.mjs";
import { billing } from "../server/billing.mjs";
import { resolvePolicy, googleConsent } from "../dist/index.js";
import { randomBytes } from "node:crypto";
const token = randomBytes(32).toString("hex");
const auth = { Authorization: "Bearer " + token };
let server, base, site, snippet;
test.beforeAll(async () => {
  server = local({
    WORKSPACE_KEY: token,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  site = createServer((req, res) =>
    res
      .writeHead(200, { "Content-Type": "text/html" })
      .end("<!doctype html><body>" + snippet),
  );
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => {
  server.close();
  site.close();
});
test("policy fallback and consent mode", () => {
  const c = {
    purposes: ["marketing"],
    rules: [
      { regions: ["US"], purposes: ["analytics"] },
      { regions: ["US-CA"], purposes: ["preferences"] },
    ],
  };
  expect(resolvePolicy(c, "US-CA").purposes).toEqual(["preferences"]);
  expect(resolvePolicy(c, "US-NY").purposes).toEqual(["analytics"]);
  expect(resolvePolicy(c, "TW").purposes).toEqual(["marketing"]);
  const calls = [];
  const update = googleConsent((...args) => calls.push(args));
  update({ analytics: true, marketing: true });
  expect(calls[0][2].analytics_storage).toBe("denied");
  expect(calls[1][2]).toMatchObject({
    analytics_storage: "granted",
    ad_storage: "denied",
  });
});
test("private projects, origin binding, version history and signed receipts", async ({
  request,
  page,
}) => {
  const url = base + "/api/projects";
  expect((await request.get(url)).status()).toBe(401);
  await page.goto(base);
  await page.fill("#token", token);
  await page.click("#login button");
  const origin = "http://127.0.0.1:" + site.address().port;
  for (const [name, value] of Object.entries({
    name: "Shop",
    origin,
    privacyUrl: origin + "/privacy",
    vendors: "Local analytics",
  }))
    await page.locator("[name=" + name + "]").fill(value);
  await page.click("#save");
  await expect(page.locator("#code")).toContainText("consent.js");
  const projects = await (await request.get(url, { headers: auth })).json();
  const { id, config } = projects.find((p) => p.config.name === "Shop");
  const pub = base + "/api/public/" + id;
  expect(
    (
      await request.get(pub, { headers: { origin: "https://wrong.test" } })
    ).status(),
  ).toBe(403);
  snippet = await page.locator("#code").textContent();
  await page.goto(origin);
  const post = () =>
    page.waitForResponse(
      (r) => r.url() === pub && r.request().method() === "POST",
      { timeout: 5000 },
    );
  const first = post();
  await page.getByRole("button", { name: "Accept all" }).click();
  expect((await first).status()).toBe(201);
  await page.locator(".consentui > button").click();
  const second = post();
  await page.getByRole("button", { name: "Reject all" }).click();
  expect((await second).status()).toBe(201);
  const receipts = await (
    await request.get(url + "/" + id + "/receipts", { headers: auth })
  ).json();
  expect(receipts.map((r) => JSON.parse(r.payload).choice.analytics)).toEqual([
    false,
    true,
  ]);
  expect(receipts.every((r) => r.valid)).toBe(true);
  const edit = () =>
    request.put(url + "/" + id, {
      headers: auth,
      data: { ...config, revision: 1 },
    });
  expect((await edit()).status()).toBe(200);
  expect((await edit()).status()).toBe(409);
  expect(
    (
      await request.post(pub, {
        headers: { origin },
        data: JSON.parse(receipts[0].payload),
      })
    ).status(),
  ).toBe(409);
  expect(
    await (
      await request.get(url + "/" + id + "/history", { headers: auth })
    ).json(),
  ).toHaveLength(2);
});
test("sandbox checkout and subscription status use workspace ID", async () => {
  const env = { POLAR_TOKEN: "test", POLAR_PRODUCT_ID: "pid" };
  expect(await billing({}, "a", false, base)).toEqual({
    plan: "Free",
    configured: false,
  });
  const checkout = await billing(
    env,
    "workspace",
    true,
    base,
    async (url, options) => {
      if (options.method === "GET") return new Response(null, { status: 404 });
      expect(JSON.parse(options.body).external_customer_id).toBe("workspace");
      expect(url).toContain("sandbox-api.polar.sh");
      return Response.json({ url: "https://sandbox.polar.sh/checkout/test" });
    },
  );
  expect(checkout.url).toContain("sandbox.polar.sh");
  expect(
    (
      await billing(env, "workspace", false, base, async () =>
        Response.json({ active_subscriptions: [{ product_id: "pid" }] }),
      )
    ).plan,
  ).toBe("Pro sandbox");
});
test("sample workspace previews a regional override without credentials", async ({
  page,
}) => {
  await page.goto(base);
  await page.click("#sample");
  await page.locator("#regional summary").first().click();
  await page.click("#example");
  await page.click("#preview");
  await page.getByRole("button", { name: "Customize" }).click();
  await expect(page.locator(".consentui input")).toHaveCount(1);
  await expect(page.locator(".consentui input")).toHaveAttribute(
    "name",
    "analytics",
  );
});

test("two workspaces on the same database cannot access each other's projects", async ({
  request,
}, info) => {
  const DB_PATH = info.outputPath("shared.sqlite");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(info.outputDir, { recursive: true });
  const SIGNING_KEY = randomBytes(32).toString("hex");
  const other = randomBytes(32).toString("hex");
  const servers = [token, other].map((WORKSPACE_KEY) =>
    local({ DB_PATH, SIGNING_KEY, WORKSPACE_KEY }),
  );
  try {
    await Promise.all(
      servers.map(
        (s) => new Promise((resolve) => s.listen(0, "127.0.0.1", resolve)),
      ),
    );
    const url =
      "http://127.0.0.1:" + servers[0].address().port + "/api/projects";
    const data = {
      name: "First",
      origin: "https://example.org",
      privacyUrl: "https://example.org/privacy",
      vendors: "Example",
      locale: "auto",
      position: "right",
      theme: "dark",
      purposes: ["analytics"],
      expiresInDays: 90,
    };
    const { id } = await (
      await request.post(url, { headers: auth, data })
    ).json();
    expect(id).toBeTruthy();
    const headers = { Authorization: "Bearer " + other };
    expect(await (await request.get(url, { headers })).json()).toEqual([]);
    expect(
      (await request.get(url + "/" + id + "/receipts", { headers })).status(),
    ).toBe(404);
    expect(
      (await request.get(url + "/" + id + "/history", { headers })).status(),
    ).toBe(404);
    expect(
      (
        await request.put(url + "/" + id, {
          headers,
          data: { ...data, revision: 1 },
        })
      ).status(),
    ).toBe(404);
  } finally {
    servers.forEach((s) => s.close());
  }
});

test("guided sample keeps preview events local and fits a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 760 });
  const calls = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) calls.push(r.url());
  });
  await page.goto(base);
  await page.click("#sample");
  await page.click("#next");
  await page.getByRole("button", { name: "Reject all" }).click();
  await page.click("#next");
  await expect(page.locator("#rows")).toContainText("Rejected all");
  expect(calls).toEqual([base + "/api/auth/options"]);
  const dimensions = await page.evaluate(() => ({
    width: innerWidth,
    page: document.documentElement.scrollWidth,
    records: document.querySelector("#audit").scrollWidth,
    overflow: [...document.querySelectorAll("body *")]
      .filter((el) => el.getBoundingClientRect().right > innerWidth)
      .map((el) => el.id || el.tagName),
  }));
  expect(dimensions.page, JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.width);
  expect(dimensions.records).toBeLessThanOrEqual(dimensions.width);
});

test("ready probe, decision deduplication, project monitoring and revision isolation", async ({
  request,
  page,
}) => {
  const { monitor } = await import("../tools/monitor.mjs");
  const url = base + "/api/projects";
  expect(await (await request.get(base + "/api/health")).json()).toMatchObject({
    status: "ready",
  });
  const origin = "https://shop.example";
  const config = {
    name: "Monitor test",
    origin,
    privacyUrl: origin + "/privacy",
    vendors: "Example",
    locale: "en",
    position: "left",
    theme: "auto",
    purposes: ["analytics"],
    expiresInDays: 90,
  };
  const { id } = await (
    await request.post(url, { headers: auth, data: config })
  ).json();
  const pub = base + "/api/public/" + id;
  const policy = await (await request.get(pub, { headers: { origin } })).json();
  const data = {
    decisionId: crypto.randomUUID(),
    policyVersion: policy.policyVersion,
    choice: {
      analytics: true,
      replay: false,
      marketing: false,
      preferences: false,
    },
    gpc: false,
  };
  const post = (d) => request.post(pub, { headers: { origin }, data: d });
  const first = await post(data);
  expect(first.status()).toBe(201);
  const retry = await post(data);
  expect(retry.status()).toBe(200);
  expect(await retry.json()).toEqual(await first.json());
  expect((await post({ ...data, gpc: true })).status()).toBe(409);
  const path = url + "/" + id;
  const read = async (action) =>
    (await request.get(path + "/" + action, { headers: auth })).json();
  expect(await read("receipts")).toHaveLength(1);
  const { key } = await read("monitor-key");
  const env = {
    CONSENTUI_SITE: origin,
    CONSENTUI_BASE: base,
    CONSENTUI_PROJECT: id,
    CONSENTUI_MONITOR_KEY: key,
  };
  const fixture = async () => ({
    results: ["initial", "reject", "accept", "withdraw"].map((scenario) => ({
      scenario,
      complete: true,
      matches: scenario === "reject" ? ["Google Analytics"] : [],
      cookies: ["private-value"],
    })),
  });
  const result = await monitor(env, fixture);
  expect(result.checks).toEqual({
    service: true,
    assets: true,
    accounts: true,
    browser: false,
    upload: true,
  });
  expect(result.ok).toBe(false);
  const status = await read("status");
  const overviewRow = async () =>
    (
      await (
        await request.get(base + "/api/overview", { headers: auth })
      ).json()
    ).find((row) => row.id === id);
  expect(await overviewRow()).toMatchObject({
    total: 1,
    granted: 1,
    latestAudit: {
      created: status.audits[0].created,
      state: "review",
      violations: ["Google Analytics"],
    },
  });
  expect(status.audits[0].state).toBe("review");
  expect(JSON.stringify(status)).not.toContain("private-value");
  expect(status.granted).toBe(true);
  expect(status.denied).toBe(false);
  expect(
    (
      await request.get(path + "/receipts", {
        headers: { authorization: "Bearer " + key },
      })
    ).status(),
  ).toBe(401);
  await page.goto(base);
  await page.fill("#token", token);
  await page.click("#login button");
  await page.getByRole("button", { name: "Monitoring" }).click();
  await expect(page.locator("#health")).toContainText("Needs review");
  await expect(page.locator("#runs")).toContainText("Google Analytics");
  expect(
    (
      await request.put(path, {
        headers: auth,
        data: { ...config, revision: 1 },
      })
    ).status(),
  ).toBe(200);
  expect((await monitor(env, fixture)).checks.upload).toBe(false);
  expect(await overviewRow()).toMatchObject({
    total: 0,
    granted: 0,
    latestAudit: null,
  });
  expect(await read("status")).toMatchObject({
    latest: null,
    audits: [],
    revision: 2,
  });
});

test("interrupted receipt delivery retries with a stable ID", async ({
  page,
  request,
}) => {
  const origin = "http://127.0.0.1:" + site.address().port;
  const { id } = await (
    await request.post(base + "/api/projects", {
      headers: auth,
      data: {
        origin,
        name: "Retry",
        privacyUrl: origin + "/privacy",
        vendors: "Local",
        theme: "light",
        position: "left",
        locale: "en",
        expiresInDays: 30,
        purposes: ["analytics"],
      },
    })
  ).json();
  snippet =
    '<script type="module">import {connect} from "' +
    base +
    '/client.js";window.addEventListener("consentui:receipt",()=>window.delivered=true);await connect("' +
    id +
    '",()=>{})</script>';
  const attempts = [];
  await page.route(base + "/api/public/" + id, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    attempts.push(route.request().postDataJSON().decisionId);
    const response = await route.fetch();
    await route.fulfill({
      response,
      status: attempts.length === 1 ? 503 : response.status(),
    });
  });
  await page.goto(origin);
  await page.getByRole("button", { name: "Accept all" }).click();
  await page.waitForFunction(() => window.delivered === true, null, {
    timeout: 8000,
  });
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toBe(attempts[1]);
  expect(
    await (
      await request.get(base + "/api/projects/" + id + "/receipts", {
        headers: auth,
      })
    ).json(),
  ).toHaveLength(1);
});
