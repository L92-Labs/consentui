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
  await expect(page.locator("#code")).toContainText("connect(");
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
    plan: "Beta",
    configured: false,
  });
  const checkout = await billing(
    env,
    "workspace",
    true,
    base,
    async (url, options) => {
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
  await page.locator("summary").first().click();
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
