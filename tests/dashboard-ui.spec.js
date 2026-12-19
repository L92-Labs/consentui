import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";

const token = randomBytes(32).toString("hex");
const auth = { Authorization: "Bearer " + token };
let server, base;
test.beforeAll(async () => {
  server = local({
    WORKSPACE_KEY: token,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server.close());

const day = (offset) =>
  new Date((Math.floor(Date.now() / 86400000) - offset) * 86400000)
    .toISOString()
    .slice(0, 10);
const fits = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function project(request, name, origin) {
  const res = await request.post(base + "/api/projects", {
    headers: auth,
    data: {
      name,
      origin,
      privacyUrl: origin + "/privacy",
      vendors: "Analytics only",
      locale: "auto",
      position: "left",
      theme: "auto",
      purposes: ["analytics"],
      expiresInDays: 90,
    },
  });
  expect(res.ok()).toBeTruthy();
  return res.json();
}

test("live overview: issues first, real totals, site filter, decisions, monitoring link", async ({
  page,
  request,
}) => {
  const shop = await project(request, "Shop", "https://shop.example");
  const blog = await project(request, "Blog", "https://blog.example");
  const audit = {
    created: Date.now() - 60000,
    state: "review",
    violations: ["Google Analytics"],
  };
  const rows = [
    {
      id: shop.id,
      revision: 1,
      day: day(0),
      total: 10,
      granted: 6,
      latestAudit: audit,
    },
    {
      id: shop.id,
      revision: 1,
      day: day(3),
      total: 4,
      granted: 1,
      latestAudit: audit,
    },
    {
      id: shop.id,
      revision: 1,
      day: day(40),
      total: 99,
      granted: 99,
      latestAudit: audit,
    },
    {
      id: blog.id,
      revision: 1,
      day: null,
      total: 0,
      granted: 0,
      latestAudit: null,
    },
  ];
  await page.route("**/api/overview", (route) => route.fulfill({ json: rows }));
  await page.goto(base);
  await page.fill("#token", token);
  await page.click("#login button");
  await expect(page.locator("#overviewView")).toBeVisible();
  await expect(page.locator("#overviewNav")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.locator("#viewTitle")).toHaveText("Overview");
  // Issue-first content, from latestAudit only.
  const issue = page.locator(".issue").first();
  await expect(issue).toContainText("Shop: latest browser scan needs review");
  await expect(issue).toContainText("Google Analytics");
  // 30-day window excludes the 40-day-old row: 14 decisions, 7 opted in.
  await expect(page.locator(".bigstat strong")).toHaveText("14");
  await expect(page.locator(".bigstat .chip")).toHaveText("10 today");
  await expect(page.locator(".gauge-center strong")).toHaveText("50%");
  await expect(page.locator(".split-legend")).toContainText(
    "Refused all optional purposes",
  );
  await expect(page.locator(".split-legend")).not.toContainText("Accept");
  await expect(page.locator(".sites-sec tbody tr")).toHaveCount(2);
  await expect(page.locator(".sites-sec")).toContainText("Needs review");
  await expect(page.locator(".sites-sec")).toContainText("Not set up");
  // Site filter
  await page.locator(".seg button", { hasText: "Blog" }).click();
  await expect(page.locator(".bigstat strong")).toHaveText("0");
  await expect(page.locator(".gauge-center strong")).toHaveText("—");
  await page.locator(".seg button", { hasText: "All sites" }).click();
  // Keyboard readout on the trend chart.
  await page.locator("#trend").focus();
  await page.keyboard.press("End");
  await expect(page.locator(".readout")).toContainText("10 decisions");
  await expect(page.locator(".readout")).toContainText("4 refused all");
  // Decisions view
  await page.click("#decisionsNav");
  await expect(page.locator("#decisionsView tbody tr")).toHaveCount(2);
  await expect(page.locator("#decisionRecords")).toBeDisabled();
  await page.selectOption("#decisionSite", { label: "Shop" });
  await expect(page.locator("#decisionRecords")).toBeEnabled();
  await page.click("#decisionRecords");
  await expect(page.locator("#audit")).toBeVisible();
  await expect(page.locator("#projectTitle")).toHaveText("Shop");
  expect(await fits(page)).toBe(true);
  // Issue link opens the project's monitoring tab.
  await page.click("#overviewNav");
  await page.getByRole("button", { name: "Open monitoring" }).click();
  await expect(page.locator("#projectsView")).toBeVisible();
  await expect(page.locator("#monitor")).toBeVisible();
  await expect(page.locator("#projectTitle")).toHaveText("Shop");
  // Passkeys are off on this server (no PUBLIC_URL): no dead navigation.
  await expect(page.locator("#passkeyNav")).toBeHidden();
  await expect(page.locator("#passkeyPanel")).toBeHidden();
  // Overview on a phone
  await page.setViewportSize({ width: 360, height: 780 });
  await page.click("#overviewNav");
  await expect(page.locator(".issue").first()).toBeVisible();
  expect(await fits(page)).toBe(true);
});

test("theme toggle is icon-only, follows the system and persists", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(base);
  const night = page.locator("#night");
  await expect(page.locator("body")).toHaveClass(/night/);
  await expect(night).toHaveAttribute("aria-pressed", "true");
  await expect(night).toHaveAccessibleName("Dark theme");
  expect((await night.textContent()).trim()).toBe("");
  await night.click();
  await expect(page.locator("body")).not.toHaveClass(/night/);
  await expect(night).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  await expect(page.locator("body")).not.toHaveClass(/night/);
  const bg = () =>
    page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await bg();
  await page.setViewportSize({ width: 1600, height: 1450 });
  const canvas = () =>
    page.evaluate(
      () => getComputedStyle(document.documentElement).backgroundColor,
    );
  expect(await canvas()).toBe(light);
  await night.click();
  await expect(page.locator("body")).toHaveClass(/night/);
  expect(await bg()).not.toBe(light);
  expect(await canvas()).toBe(await bg());
  await page.reload();
  await expect(page.locator("body")).toHaveClass(/night/);
});

test("sample opens the editor, labels illustrative overview data and hides passkeys", async ({
  page,
}) => {
  const calls = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) calls.push(r.url());
  });
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto(base);
  await page.click("#sample");
  await expect(page.locator("#settings")).toBeVisible();
  await expect(page.locator("#passkeyNav")).toBeHidden();
  await page.click("#overviewNav");
  await expect(page.locator(".illustrative").first()).toContainText(
    "Illustrative data",
  );
  await expect(page.locator(".bigstat strong")).not.toHaveText("0");
  await expect(
    page.getByRole("button", { name: "Open monitoring" }),
  ).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  await page.click("#projectsNav");
  await expect(page.locator("#next")).toBeVisible();
  expect(calls).toEqual([base + "/api/auth/options"]);
});

test("empty workspace lands in the editor", async ({ page }) => {
  const empty = randomBytes(32).toString("hex");
  const other = local({
    WORKSPACE_KEY: empty,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((r) => other.listen(0, "127.0.0.1", r));
  try {
    await page.goto("http://127.0.0.1:" + other.address().port);
    await page.fill("#token", empty);
    await page.click("#login button");
    await expect(page.locator("[name=name]")).toBeVisible();
    await expect(page.locator("#projectsNav")).toHaveAttribute(
      "aria-current",
      "page",
    );
  } finally {
    other.close();
  }
});

test("recovery-key owner lands on Passkeys with the shared panel", async ({
  page,
}) => {
  const owner = randomBytes(32).toString("hex");
  const env = {
    WORKSPACE_KEY: owner,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  };
  const other = local(env);
  await new Promise((r) => other.listen(0, "127.0.0.1", r));
  try {
    const url = (env.PUBLIC_URL = "http://localhost:" + other.address().port);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(url);
    await expect(page.locator("#signin")).toBeInViewport({ ratio: 1 });
    await page.fill("#token", owner);
    await page.click("#login button");
    await expect(page.locator("#passkeyNav")).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.locator("#passkeyPanel")).toBeVisible();
    await expect(page.locator("#passkeyPanel #attach")).toBeVisible();
    await expect(page.locator("#passkeyPanel #revoke")).toBeAttached();
    await expect(page.locator("#passkeyPanel #passkeyList")).toBeAttached();
    await expect(page.locator("#new")).toBeHidden();
    expect(await fits(page)).toBe(true);
    await expect(page.locator(".pk-bulk")).toBeVisible();
    for (const width of [320, 390, 820, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      expect(
        await page
          .locator("#views")
          .evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
      const bulk = await page.locator(".pk-bulk").boundingBox();
      const sessions = await page.locator("#passkeyList details").boundingBox();
      expect(sessions.y - bulk.y - bulk.height).toBeGreaterThanOrEqual(12);
    }
    await page.click("#projectsNav");
    await expect(page.locator("[name=name]")).toBeVisible();
  } finally {
    other.close();
  }
});

test("Canvas edits notice fields without saving a visitor choice", async ({
  page,
}) => {
  await page.goto(base);
  await page.click("#sample");
  await page.click("[data-edit=copyTitle]");
  await expect(page.locator("#copyTitle")).toBeFocused();
  await page.fill("#copyTitle", "Your privacy at Fold");
  await expect(page.locator("[data-edit=copyTitle]")).toHaveText(
    "Your privacy at Fold",
  );
  await page.locator("[data-edit=vendors]").press("Enter");
  await expect(page.locator("[name=vendors]")).toBeFocused();
  await page.fill("[name=vendors]", "Only analytics");
  await expect(page.locator("[data-edit=vendors]")).toHaveText(
    "Only analytics",
  );
  await page.click("[data-edit=accent]");
  await expect(page.locator("#accent")).toBeFocused();
  await page.click("[data-edit=purposes]");
  await expect(page.locator("#purposes input").first()).toBeFocused();
  await page.click("[data-tab=audit]");
  await expect(page.locator("#rows")).toContainText("No sample choices yet");
  await page.click("[data-tab=settings]");
  await page.setViewportSize({ width: 390, height: 800 });
  await page.click("#canvasToggle");
  const privacy = page.locator("[data-edit=privacyUrl]");
  const before = await privacy.boundingBox();
  await privacy.hover();
  expect((await privacy.boundingBox()).y).toBeCloseTo(before.y, 0);
  await page.mouse.move(0, 0);
  await page.click("[data-edit=privacyUrl]");
  await expect(page.locator("[name=privacyUrl]")).toBeFocused();
  await expect(page.locator("#canvasStage")).toBeHidden();
  await page.fill("[name=privacyUrl]", "invalid");
  await page.click("#appearance summary");
  await page.click("#preview");
  await expect(page.locator("[name=privacyUrl]")).toBeFocused();
  expect(await fits(page)).toBeTruthy();
});

test("Decision history keeps scope, totals and paging across device sizes and record visits", async ({
  page,
  request,
}) => {
  const site = await project(
    request,
    "Northwind Outdoor Supply Co. — European storefront",
    "https://europe.example",
  );
  const rows = Array.from({ length: 16 }, (_, i) => ({
    id: site.id,
    day: day(i),
    total: 100,
    granted: 65,
    revision: 1,
    latestAudit: null,
  }));
  await page.route("**/api/overview", (r) => r.fulfill({ json: rows }));
  await page.goto(base);
  await page.fill("#token", token);
  await page.click("#login button");
  await expect(page.locator("#overviewView")).toBeVisible();
  await page.click("#decisionsNav");
  await page.selectOption("#decisionSite", site.id);
  const body = page.locator("#decisions tbody tr");
  const older = page.locator(".decision-pages").first().getByText("Older");
  await expect(body).toHaveCount(7);
  await expect(page.locator(".decision-summary")).toContainText("1,600");
  await older.press("Enter");
  await expect(body.first().locator("time")).toHaveAttribute(
    "datetime",
    day(7),
  );
  await page.click("#decisionRecords");
  await expect(page.locator("#audit")).toBeVisible();
  await page.click("#decisionsNav");
  await expect(page.locator("#decisionSite")).toHaveValue(site.id);
  await expect(body.first().locator("time")).toHaveAttribute(
    "datetime",
    day(7),
  );
  await page.locator(".decision-pages").last().getByText("Older").click();
  await expect(body).toHaveCount(2);
  await expect(older).toBeDisabled();
  await expect(page.locator(".decision-summary")).toContainText("65%");
  await page.selectOption("#decisionSite", "all");
  await expect(body.first().locator("time")).toHaveAttribute(
    "datetime",
    day(0),
  );
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("#night")).toHaveAttribute(
      "aria-pressed",
      String(colorScheme === "dark"),
    );
    for (const [width, height] of [
      [1440, 900],
      [1024, 768],
      [901, 820],
      [900, 820],
      [820, 1180],
      [768, 1024],
      [390, 844],
      [320, 640],
    ]) {
      await page.setViewportSize({ width, height });
      for (const id of ["overview", "decisions"]) {
        await page.click("#" + id + "Nav");
        await expect(page.locator("#" + id + " .tbl-wrap")).toBeVisible();
        const issues = await page.evaluate(() =>
          [
            document.documentElement,
            ...document.querySelectorAll(
              ".tbl-wrap, .site-select, .decision-log, .history li, .sec",
            ),
          ]
            .filter((e) => e.scrollWidth > e.clientWidth + 1)
            .map((e) => e.className || e.tagName),
        );
        expect(issues, id + " at " + width).toEqual([]);
      }
    }
  }
});

test("Touch readers can pin a chart day and return to the full period", async ({
  browser,
}) => {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    await page.goto(base);
    await page.click("#sample");
    await page.click("#overviewNav");
    const cursor = page.locator("#trend .cursor");
    await expect(cursor).toHaveAttribute("visibility", "hidden");
    await page.locator("#trend").tap();
    await expect(cursor).toHaveAttribute("visibility", "visible");
    await expect(page.locator(".readout b")).not.toHaveText("30 days");
    await page.getByRole("button", { name: "Show 30 days" }).tap();
    await expect(page.locator(".readout b")).toHaveText("30 days");
    await expect(cursor).toHaveAttribute("visibility", "hidden");
  } finally {
    await context.close();
  }
});
