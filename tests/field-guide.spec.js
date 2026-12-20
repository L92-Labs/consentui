import { test, expect } from "@playwright/test";
import { local } from "../server/local.mjs";

let server, base;
test.beforeAll(async () => {
  server = local({
    WORKSPACE_KEY: "0".repeat(64),
    SIGNING_KEY: "a".repeat(48),
    DB_PATH: ":memory:",
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server.close());

for (const width of [320, 820, 1440]) {
  test("Field guide navigation and theme at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ colorScheme: "light" });
    const failures = [];
    page.on("response", (res) => {
      if (res.status() >= 400) failures.push(res.url());
    });
    await page.goto(base + "/home/");
    await page.locator("[data-theme-toggle]").click();
    await page.locator(".top-nav").getByText("Docs").click();
    await expect(page.locator("html")).toHaveClass(/night/);
    await expect(page.locator(".fg-code pre:visible")).toContainText(
      base + "/consent.js",
    );
    await page.locator('[data-code="cli"]').click();
    await expect(page.locator(".fg-code pre:visible")).toContainText(
      "--base " + base,
    );
    await page.keyboard.press("/");
    const search = page.locator(".fg-search input:visible");
    await expect(search).toBeFocused();
    await search.fill("posthog");
    await expect(page.locator(".fg-smallnav option:not([hidden])")).toHaveCount(
      1,
    );
    await search.press("Enter");
    await expect(page).toHaveURL(/guide.html#tags$/);
    for (const path of [
      "/home/agencies/",
      "/home/self-host/",
      "/home/releases/",
      "/docs/",
      "/docs/product.html",
      "/docs/developers.html",
      "/docs/detectors.html",
      "/checker/",
    ]) {
      await page.goto(base + path);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator("nav[aria-label=Primary] a")).toHaveText([
        "Home",
        "Inspector",
        "Agencies",
        "Docs",
        "Self-host",
      ]);
      await expect(
        page.locator("nav[aria-label=Primary] a").first(),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        path,
      ).toBeLessThanOrEqual(width);
    }
    await expect(page.locator("html")).toHaveClass(/night/);
    expect(failures).toEqual([]);
  });
}
