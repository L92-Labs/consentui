import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";
const key = randomBytes(32).toString("hex");
const headers = { Authorization: "Bearer " + key };
const origin = "https://press.company";
let base, server, capture;
test.beforeAll(async ({ request, browser }) => {
  server = local({
    WORKSPACE_KEY: key,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
  const project = await (
    await request.post(base + "/api/projects", {
      headers,
      data: {
        name: "Fold Press",
        origin,
        privacyUrl: origin + "/privacy",
        vendors: "Anonymous site analytics",
        locale: "en",
        position: "center",
        theme: "light",
        purposes: ["analytics", "preferences"],
        expiresInDays: 90,
      },
    })
  ).json();
  const pub = base + "/api/public/" + project.id;
  const { policyVersion } = await (
    await request.get(pub, { headers: { Origin: origin } })
  ).json();
  for (let i = 0; i < 4; i++)
    expect(
      (
        await request.post(pub, {
          headers: { Origin: origin },
          data: {
            policyVersion,
            gpc: false,
            choice: {
              analytics: i % 2 === 0,
              preferences: i > 0,
              replay: false,
              marketing: false,
            },
          },
        })
      ).status(),
    ).toBe(201);
  // A desktop-sized capture whose edges and bottom color can be checked.
  const site = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  await site.setContent(
    '<body style="margin:0;height:900px;background:rgb(240,200,40)"><header style="height:80px;background:#111">',
  );
  capture = await site.screenshot({ type: "png" });
  await site.close();
});
test.afterAll(() => server.close());
async function open(page, width, height) {
  await page.setViewportSize({ width, height });
  await page.route("**/snapshot", (route) =>
    route.fulfill({ contentType: "image/png", body: capture }),
  );
  await page.goto(base);
  await page.fill("#token", key);
  await page.click("#login button");
  await page.click("#projectsNav");
  await expect(page.locator("#projectsView")).toBeVisible();
}
test("Website captures keep both edges and continue in the page color", async ({
  page,
}) => {
  for (const [width, height] of [
    [1024, 768],
    [1440, 900],
  ]) {
    await open(page, width, height);
    await expect(page.locator("#siteImage")).toBeVisible();
    const fit = await page.evaluate(() => {
      const image = document.getElementById("siteImage");
      const land = image.parentElement;
      const a = image.getBoundingClientRect(),
        b = land.getBoundingClientRect();
      return {
        left: Math.round(a.left - b.left),
        right: Math.round(b.right - a.right),
        ratio: +(a.width / a.height).toFixed(2),
        fill: getComputedStyle(land).backgroundColor,
      };
    });
    expect(fit).toEqual({
      left: 0,
      right: 0,
      ratio: 1.6,
      fill: "rgb(240, 200, 40)",
    });
  }
});
test("Section tabs stay put across sections and phone headers keep the title", async ({
  page,
}) => {
  await open(page, 1440, 900);
  const spots = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("#tabs button")].map((b) =>
        Math.round(b.getBoundingClientRect().left),
      ),
    );
  const notice = await spots();
  for (const tab of ["install", "audit", "monitor"]) {
    await page.click(`#tabs [data-tab=${tab}]`);
    expect(await spots()).toEqual(notice);
  }
  await page.click("#tabs [data-tab=install]");
  const tops = await page
    .locator("#install .checklist b")
    .evaluateAll((items) =>
      items.map((b) => Math.round(b.getBoundingClientRect().top)),
    );
  expect(new Set(tops).size).toBe(1);
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [820, 1180],
    [900, 820],
  ]) {
    await page.setViewportSize({ width, height });
    for (const id of ["projectTitle", "subtitle"])
      expect(
        await page
          .locator("#" + id)
          .evaluate((e) => e.scrollWidth <= e.clientWidth),
        `${id} at ${width}px`,
      ).toBe(true);
  }
});
test("Monitoring keeps report actions beside the heading and names languages", async ({
  page,
}) => {
  await open(page, 1280, 800);
  await page.click("#tabs [data-tab=monitor]");
  const head = page.locator(".insight-head");
  await expect(head.locator("h3")).toHaveText("Signed choices · 4");
  // The status refresh replaces the header. Measure one rendered frame.
  await expect(head.locator("button").first()).toBeVisible();
  const [title, csv, hint] = await page.evaluate(() =>
    ["h3", "button", ".hint"].map((selector) => {
      const element = document.querySelector(".insight-head " + selector);
      const { y, height } = element.getBoundingClientRect();
      return { y, height };
    }),
  );
  expect(csv.height).toBeGreaterThan(0);
  expect(csv.y).toBeLessThan(title.y + title.height);
  expect(hint.y).toBeGreaterThanOrEqual(csv.y + csv.height);
  await expect(
    page.locator("fieldset.insight", { hasText: "Languages" }),
  ).toContainText("English");
  await page.setViewportSize({ width: 390, height: 844 });
  const cards = await page
    .locator("#health > *")
    .evaluateAll((items) =>
      items.map((e) => Math.round(e.getBoundingClientRect().width)),
    );
  expect(cards[0]).toBeGreaterThan(cards[1] * 1.8);
  expect(Math.abs(cards[1] - cards[2])).toBeLessThanOrEqual(1);
});
test("Compare renders both revisions, keeps edits and fits device controls", async ({
  page,
}) => {
  await open(page, 1280, 850);
  await page.fill("[name=vendors]", "New disclosure");
  await expect(page.locator("#shortState")).toHaveText("Unsaved");
  for (const width of [1280, 1024, 901, 820, 600, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    if (width < 600) await page.click("#canvasToggle");
    expect(
      await page
        .locator("#publishBar")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
      String(width),
    ).toBeLessThanOrEqual(1);
    if (width >= 600 && width <= 900)
      expect(
        await page
          .locator("#preview")
          .evaluate(
            (el) =>
              el.getBoundingClientRect().right <=
              document.querySelector("#saveState").getBoundingClientRect().left,
          ),
      ).toBe(true);
    await page.click("#compareNotice");
    await expect(page.locator(".notice-compare iframe")).toHaveCount(2);
    await expect(
      page.frameLocator('[title="Draft notice"]').locator(".consentui"),
    ).toContainText("New disclosure");
    await expect(
      page.frameLocator('[title="Published notice"]').locator(".consentui"),
    ).toContainText("Anonymous site analytics");
    await page.getByLabel("Comparison device").selectOption("375");
    await expect(
      page.locator(".notice-compare iframe").first(),
    ).toHaveAttribute("width", "375");
    await page.getByLabel("Comparison device").selectOption("all");
    await expect(page.locator(".notice-compare iframe")).toHaveCount(3);
    await expect(
      page.frameLocator('[title="Mobile notice"]').locator(".consentui"),
    ).toContainText("New disclosure");
    if (width === 1280) await page.keyboard.press("Escape");
    else await page.locator(".notice-compare header button").click();
    await expect(page.locator(".notice-compare")).toHaveCount(0);
    if (width < 600) await page.click("#canvasToggle");
  }
  await expect(page.locator("[name=vendors]")).toHaveValue("New disclosure");
});
