import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { local } from "../server/local.mjs";
const key = () => randomBytes(32).toString("hex");
const config = {
  name: "Acme",
  origin: "https://acme.example",
  privacyUrl: "https://acme.example/privacy",
  vendors: "Analytics and ads",
  purposes: ["analytics", "marketing"],
  position: "right",
  theme: "auto",
  locale: "en",
  expiresInDays: 30,
};
let server, base, headers;
test.beforeEach(async () => {
  const env = {
    WORKSPACE_KEY: key(),
    SIGNING_KEY: key(),
    DB_PATH: ":memory:",
    SESSION_HOURS: "2",
  };
  server = local(env);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = env.PUBLIC_URL = "http://localhost:" + server.address().port;
  headers = { Authorization: "Bearer " + env.WORKSPACE_KEY };
});
test.afterEach(() => {
  server.close();
});
test("session management leaves this session active and applies configured duration", async ({
  playwright,
}) => {
  const login = async () => {
    const request = await playwright.request.newContext({ baseURL: base });
    const { handle } = await (
      await request.post("/api/auth/session", {
        headers: { ...headers, Origin: base },
        data: {},
      })
    ).json();
    const auth = { Authorization: "Session " + handle, Origin: base };
    return {
      list: () => request.get("/api/auth/sessions", { headers: auth }),
      revoke: () =>
        request.post("/api/auth/sessions", {
          headers: auth,
          data: { action: "revokeOthers" },
        }),
      request,
    };
  };
  const a = await login(),
    b = await login();
  try {
    const active = await (await a.list()).json();
    expect(active).toHaveLength(2);
    expect(active.filter((s) => s.current)).toHaveLength(1);
    expect(active[0].expires - Date.now()).toBeLessThanOrEqual(7200000);
    expect(active[0].expires - Date.now()).toBeGreaterThan(7100000);
    expect((await a.revoke()).status()).toBe(200);
    expect((await b.list()).status()).toBe(401);
    expect(await (await a.list()).json()).toHaveLength(1);
  } finally {
    await a.request.dispose();
    await b.request.dispose();
  }
});
test("notice counters require opt-in, reset on publication and distinguish custom choices", async ({
  request,
}) => {
  const { id } = await (
    await request.post(base + "/api/projects", { data: config, headers })
  ).json();
  const url = base + "/api/public/" + id,
    project = base + "/api/projects/" + id;
  const origin = { Origin: config.origin };
  const notice = async () =>
    (await request.get(url, { headers: origin })).json();
  const send = (data) => request.post(url, { headers: origin, data });
  const status = async () =>
    (await (await request.get(project + "/status", { headers })).json())
      .insights;
  expect(
    (
      await send({
        noticeEvent: "shown",
        policyVersion: (await notice()).policyVersion,
      })
    ).status(),
  ).toBe(400);
  await request.put(project, {
    headers,
    data: { ...config, revision: 1, reportDevice: true, reportFunnel: true },
  });
  const { policyVersion } = await notice();
  for (const noticeEvent of ["shown", "answered"])
    expect((await send({ policyVersion, noticeEvent })).ok()).toBeTruthy();
  for (const analytics of [true, false])
    expect(
      (
        await send({
          policyVersion,
          locale: "en",
          device: "Mobile",
          gpc: false,
          withdrew: !analytics,
          choice: {
            analytics,
            marketing: false,
            replay: false,
            preferences: false,
          },
        })
      ).status(),
    ).toBe(201);
  const data = await status();
  expect(data).toMatchObject({
    funnel: { shown: 1, answered: 1 },
    outcomes: { Customized: 1, Rejected: 1 },
    devices: { Mobile: 2 },
    languages: { en: 2 },
  });
  expect(Object.values(data.withdrawals)).toEqual([1]);
  await request.put(project, { headers, data: { ...config, revision: 2 } });
  expect((await status()).funnel).toBeNull();
});
test("command palette opens from overview and reusable modal designs work", async ({
  request,
  page,
}) => {
  await request.post(base + "/api/projects", { data: config, headers });
  await page.goto(base);
  await page.fill("#token", headers.Authorization.slice(7));
  await page.click("#login button");
  await expect(page.locator("#app")).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.fill("#findText", "acme");
  await page.click('[aria-label="Favorite Acme"]');
  await page.press("#findText", "Enter");
  await expect(page.locator("#projects")).toContainText("★ Acme");
  await page.click("#appearance summary");
  await page.setInputFiles("#loadStyle", {
    name: "design.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        layout: "modal",
        font: "serif",
        radius: 18,
        accent: "#173e32",
        shadow: "deep",
      }),
    ),
  });
  await expect(page.locator("#layout")).toHaveValue("modal");
  await page.click("#preview");
  await expect(page.locator(".consentui dialog:modal")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.click("#regional summary");
  await page.getByText("Coverage by region").click();
  await page
    .locator(".coverageTiles button")
    .filter({ hasText: /^TW$/ })
    .click();
  await expect(page.locator("#region")).toHaveValue("TW");
  await expect(page.locator("#suggestCopy")).toBeVisible();
  await page
    .locator(".coverageTiles button")
    .filter({ hasText: /^DE$/ })
    .click();
  await page.fill("#localText", "Germany only");
  await page.click("#applyMarket");
  const rules = JSON.parse(await page.locator("[name=rules]").inputValue());
  expect(rules).toMatchObject([{ regions: ["DE"], vendors: "Germany only" }]);
});
test("product gallery previews real controls and searches API routes", async ({
  page,
}) => {
  await page.route("https://demo.test/**", (r) =>
    r.fulfill({ path: "docs" + new URL(r.request().url()).pathname }),
  );
  await page.goto("https://demo.test/product.html");
  await page.fill("#search", "/api/projects");
  await expect(page.locator("#resources")).toContainText("GET /api/projects");
  await page.getByText("Preview Journal").click();
  await expect(page.locator("dialog:modal")).toBeVisible();
  await page.getByText("Reject all", { exact: true }).click();
  await expect(page.locator("dialog")).not.toBeVisible();
});
