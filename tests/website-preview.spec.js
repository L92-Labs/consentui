import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";
import { snapshot } from "../server/snapshot.mjs";
const key = randomBytes(32).toString("hex");
const headers = { Authorization: "Bearer " + key };
const origin = "https://press.company";
const data = {
  name: "Fold Press",
  origin,
  privacyUrl: origin + "/privacy",
  vendors: "Anonymous site analytics",
  locale: "en",
  position: "center",
  theme: "light",
  purposes: ["analytics"],
  expiresInDays: 90,
};
let base, server, project;
test.beforeAll(async ({ request }) => {
  server = local({
    WORKSPACE_KEY: key,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
  project = await (
    await request.post(base + "/api/projects", { headers, data })
  ).json();
});
test.afterAll(() => server.close());
test("Snapshots require a workspace project and a supported public page", async ({
  request,
}) => {
  const url = base + "/api/projects/" + project.id + "/snapshot";
  expect((await request.post(url, { data: {} })).status()).toBe(401);
  expect((await request.post(url, { data: {}, headers })).status()).toBe(503);
  for (const path of [
    "https://other.company",
    "//other.company",
    "/private?token=1",
    "/page#foo",
  ]) {
    expect(
      await snapshot({ origin, width: 375, path }, () => {
        throw Error("Browser should not open");
      }),
    ).toBeNull();
  }
});
test("Website canvas, refresh, constrained page and volatile test preserve the draft", async ({
  page,
}) => {
  const captures = [];
  await page.goto(base);
  const image = await page.screenshot({ type: "jpeg" });
  await page.route("**/snapshot", (route) => {
    captures.push(route.request().postDataJSON());
    return route.fulfill({ contentType: "image/jpeg", body: image });
  });
  await page.fill("#token", key);
  await page.click("#login button");
  await page.click("#projectsNav");
  await expect(page.locator("#siteImage")).toBeVisible();
  await expect(page.locator("#save")).toHaveText("Published");
  await page.fill("#pagePath", "/product");
  await page.click("#updatePage");
  await expect(page.locator("#siteImage")).toBeVisible();
  expect(captures.at(-1)).toEqual({ width: 1440, path: "/product" });
  await expect(page.locator("#livePage")).toHaveAttribute(
    "href",
    origin + "/product#consentui-preview=" + project.id,
  );
  await page.selectOption("#viewport", "375");
  await expect(page.locator("#captureState")).toContainText("375 px");
  await expect(page.locator("#save")).toHaveText("Published");
  await page.click("[data-edit=vendors]");
  await page.fill("[name=vendors]", "Updated text");
  await expect(page.locator("#save")).toHaveText("Publish revision");
  await page.click("#preview");
  await expect(page.locator(".try-site .consentui")).toContainText(
    "Updated text",
  );
  await page.getByRole("button", { name: "Reject all", exact: true }).click();
  await page.click(".back-to-edit");
  await expect(page.locator("#siteImage")).toBeVisible();
  await page.route(origin + "/product", (r) =>
    r.fulfill({ contentType: "text/html", body: "<p>Demo page</p>" }),
  );
  page.once("dialog", (d) => d.accept());
  await page.selectOption("#backdrop", "live");
  await expect(
    page.frameLocator("#siteFrame").getByText("Demo page"),
  ).toBeVisible();
  await page.selectOption("#backdrop", "sample");
  await expect(page.locator("#siteFrame")).toBeHidden();
  await expect(page.locator("#hills")).toBeVisible();
  await expect(page.locator("[name=vendors]")).toHaveValue("Updated text");
});
test("Projects fits narrow screens, tablets and desktop without page scrolling", async ({
  page,
}) => {
  await page.goto(base);
  await page.click("#sample");
  for (const [width, height] of [
    [1440, 900],
    [920, 768],
    [820, 1180],
    [600, 790],
    [390, 844],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    if (width < 600) await page.click("#canvasToggle");
    await expect(page.locator("#gScreen")).toBeVisible();
    expect(
      await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.scrollHeight,
      ]),
    ).toEqual([width, height]);
    expect(
      await page
        .locator("#gNotice")
        .evaluate((e) => e.scrollHeight - e.clientHeight),
    ).toBeLessThanOrEqual(1);
    if (width < 600) await page.click("#canvasToggle");
  }
  await page.click("#decisionsNav");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});

test("Capture uses saved origin, serves a private JPEG and closes its browser", async ({
  request,
}) => {
  let closed = 0,
    allowed = true,
    seen;
  const browserPage = {
    setViewport: async () => {},
    setRequestInterception: async () => {},
    on: () => {},
    goto: async (url) => {
      seen = url;
      return { ok: () => true };
    },
    url: () => seen,
    waitForNetworkIdle: async () => {},
    evaluate: async () => {},
    screenshot: async () => new Uint8Array([255, 216, 255, 217]),
  };
  const app = local({
    WORKSPACE_KEY: key,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
    CAPTURE_LIMIT: { limit: async () => ({ success: allowed }) },
    launchBrowser: async (hostname) => {
      expect(hostname).toBe("press.company");
      return {
        newPage: async () => browserPage,
        close: async () => {
          closed++;
        },
      };
    },
  });
  await new Promise((r) => app.listen(0, "127.0.0.1", r));
  try {
    const root = "http://127.0.0.1:" + app.address().port + "/api/projects";
    const saved = await (await request.post(root, { data, headers })).json();
    const url = root + "/" + saved.id + "/snapshot",
      body = { origin: "https://other.company", path: "/pricing", width: 768 };
    const image = await request.post(url, { headers, data: body });
    expect(image.status()).toBe(200);
    expect(image.headers()["content-type"]).toBe("image/jpeg");
    expect(image.headers()["cache-control"]).toContain("no-store");
    expect(seen).toBe(origin + "/pricing");
    expect(closed).toBe(1);
    allowed = false;
    expect((await request.post(url, { headers, data: body })).status()).toBe(
      429,
    );
    expect(closed).toBe(1);
  } finally {
    app.close();
  }
});
