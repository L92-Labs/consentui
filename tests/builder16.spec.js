import { test, expect } from "@playwright/test";
import { local } from "../server/local.mjs";
import { randomBytes } from "node:crypto";
import { snapshot } from "../server/snapshot.mjs";
import { validBrand } from "../public/index.js";
import { looks } from "../public/looks.js";
let server, base;
const workspaceKey = randomBytes(32).toString("hex");
test.beforeAll(async () => {
  server = local({
    WORKSPACE_KEY: workspaceKey,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server.close());
test("Gallery exercises every real banner without saved decisions", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/banners.html");
  const frame = page.frameLocator("iframe");
  for (const item of looks) {
    expect(validBrand(item.brand)).toBeTruthy();
    await page.click('[data-look="' + item.name + '"]');
    await expect(
      frame.locator('[data-layout="' + item.brand.layout + '"] dialog'),
    ).toBeVisible();
  }
  await page.click('[data-look="Maison"]');
  const buttons = await frame
    .locator(".cu-actions button:visible")
    .evaluateAll((items) =>
      items.map((el) => [
        el.offsetTop,
        el.offsetWidth,
        getComputedStyle(el).backgroundColor,
      ]),
    );
  expect(buttons).toHaveLength(3);
  expect(buttons[0]).toEqual(buttons[2]);
  await frame.locator(".cu-accept").click();
  await expect(page.locator("#result")).toContainText("2 of 2");
  await page.click("#reset");
  await page.selectOption("#language", "en");
  await expect(frame.locator("dialog")).toBeVisible();
  await page.setViewportSize({ width: 360, height: 740 });
  await page.selectOption("#size", "375");
  await expect(frame.locator(".cu-accept")).toBeVisible();
  expect(
    await page.evaluate(() => [
      document.documentElement.scrollWidth <= innerWidth,
      localStorage.length,
    ]),
  ).toEqual([true, 0]);
  expect(errors).toEqual([]);
});
test("Design changes undo, redo and move blocks", async ({ page }) => {
  await page.goto(base);
  await page.click("#sample");
  await page.click("#browseLooks");
  await page.click('[data-look="Maison"]');
  await expect(page.locator("#layout")).toHaveValue("concierge");
  await expect(page.locator("#designName")).toHaveText("Maison");
  await page.click("#undoStyle");
  await expect(page.locator("#designName")).toHaveText("Orselle");
  await page.click("#redoStyle");
  await expect(page.locator("#layout")).toHaveValue("concierge");
  await page.click("#appearance summary");
  await page.click('[aria-label="Move Heading down"]');
  await expect(page.locator("#blockOrder>div").first()).toHaveAttribute(
    "data-part",
    "message",
  );
  await page.click("#undoStyle");
  await expect(page.locator("#blockOrder>div").first()).toHaveAttribute(
    "data-part",
    "heading",
  );
  await page.setInputFiles("#loadStyle", {
    name: "Dusk.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(looks.at(-1))),
  });
  await expect(page.locator("#layout")).toHaveValue("modal");
  await expect(page.locator("[name=theme]:checked")).toHaveValue("dark");
  expect(
    validBrand({ ...looks[0].brand, order: ["heading", "heading", "policy"] }),
  ).toBeFalsy();
});
test("Saved-site discovery returns reviewed vendor names and design only", async () => {
  let listener,
    closed = false;
  const origin = "https://fold.company";
  const page = {
    setViewport() {},
    setRequestInterception() {},
    on(_, fn) {
      listener = fn;
    },
    url: () => origin,
    goto() {
      for (const host of [
        "us.i.posthog.com",
        "fakeposthog.com",
        "unknown.company",
      ])
        listener({
          url: () => "https://" + host + "/a.js?private=value",
          method: () => "GET",
          resourceType: () => "script",
          continue: async () => {},
          abort: async () => {},
        });
      return { ok: () => true };
    },
    waitForNetworkIdle: async () => {},
    evaluate: () => ({ font: "serif", accent: "#235467", text: "private" }),
  };
  expect(
    await snapshot({ origin, width: 1024, path: "/", discover: true }, () => ({
      newPage: () => page,
      close() {
        closed = true;
      },
    })),
  ).toEqual({
    origin,
    suggestions: {
      vendors: [{ name: "PostHog" }],
      cookies: [],
      font: "serif",
      accent: "#235467",
    },
  });
  expect(closed).toBeTruthy();
});

test("Orselle keeps the inspector usable, checks contrast and previews exact device sizes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(base);
  await page.click("#sample");
  const box = async (id) => page.locator("#" + id).boundingBox();
  expect((await box("inspectorHead")).x).toBeGreaterThan(
    (await box("gScreen")).x,
  );
  await page.click('[data-device="375"]');
  await expect(page.locator("#viewport")).toHaveValue("375");
  expect((await box("gScreen")).width).toBeLessThanOrEqual(375);
  await expect(page.locator("#shortState")).toHaveText("Sample");
  await page.click('[data-device="768"]');
  await expect(page.locator("#viewport")).toHaveValue("768");
  await page.click('[data-section-link="copyTitle"]');
  await expect(page.locator("#copyTitle")).toBeFocused();
  await page.click('[data-section-link="banner"]');
  await page.locator("#bannerWidth").press("ArrowRight");
  await expect(page.locator("#widthValue")).toHaveText("461 px");
  await page.click("#undoStyle");
  await expect(page.locator("#widthValue")).toHaveText("460 px");
  await page.locator("#ink").fill("#ffffff");
  await expect(page.locator("#inkCheck")).toContainText("Need 4.5");
  await page.click("#preview");
  await expect(page.locator(".screen")).toHaveCount(0);
  await page.click("#autoInk");
  await expect(page.locator("#inkCheck")).not.toContainText("Need");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#gScreen")).toBeVisible();
  expect((await box("inspectorHead")).y).toBeGreaterThan(
    (await box("gScreen")).y,
  );
  await page.click('[data-section-link="copyIntro"]');
  await expect(page.locator("#copyIntro")).toBeFocused();
  await page.click('[data-section-link="banner"]');
  await expect(page.locator("#gScreen")).toBeVisible();
});
test("Only safe color pairs and bounded dimensions are valid", () => {
  const design = looks[0].brand;
  for (const edit of [
    { surface: design.ink },
    { ink: undefined },
    { margin: -1 },
    { margin: 41 },
    { width: 90 },
    { width: 790 },
    { width: 401.5 },
  ])
    expect(validBrand({ ...design, ...edit })).toBe(false);
});

test("Published designs retain geometry and reject illegible replacements", async ({
  request,
}) => {
  const headers = { Authorization: "Bearer " + workspaceKey };
  const origin = "https://villa.example";
  const data = {
    ...looks[0],
    name: "Villa",
    origin,
    privacyUrl: origin + "/privacy",
    vendors: "Site analytics",
    locale: "en",
    purposes: ["analytics"],
    expiresInDays: 90,
  };
  const created = await request.post(base + "/api/projects", { headers, data });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const invalid = await request.put(base + "/api/projects/" + id, {
    headers,
    data: {
      ...data,
      revision: 1,
      brand: { ...data.brand, ink: data.brand.surface },
    },
  });
  expect(invalid.status()).toBe(400);
  const live = await request.get(base + "/api/public/" + id, {
    headers: { Origin: origin },
  });
  expect((await live.json()).brand).toEqual(data.brand);
});
