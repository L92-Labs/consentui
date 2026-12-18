import { test, expect } from "@playwright/test";
const origin = "https://demo.test/";
test.beforeEach(async ({ page }) => {
  await page.route("**/*", (r) => {
    const name = new URL(r.request().url()).pathname.slice(1) || "index.html";
    const path =
      { "consentui.js": "index.js", "consentui.css": "style.css" }[name] ??
      name;
    return r.fulfill({ path: "docs/" + path });
  });
  await page.goto(origin);
});
const button = (page, name) => page.getByRole("button", { name, exact: true });
test("generated HTML runs independently and respects the selected scope", async ({
  page,
}) => {
  await page.locator("#purposes input[value=replay]").uncheck();
  await page.locator("#purposes input[value=preferences]").check();
  await page.selectOption("#lang", "zh-Hant");
  await button(page, "Dark mode").click();
  const snippet = await page.locator("#snippet").textContent();
  await page.route(origin + "install", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: "<!doctype html><body>" + snippet,
    }),
  );
  await page.goto(origin + "install");
  await button(page, "自訂").click();
  await expect(page.locator(".consentui")).toHaveAttribute(
    "data-theme",
    "dark",
  );
  await expect(page.locator(".consentui input")).toHaveCount(2);
  await button(page, "全部接受").click();
  expect(
    await page.evaluate(() => JSON.parse(localStorage.consentui)),
  ).toMatchObject({
    analytics: true,
    replay: false,
    preferences: true,
    marketing: false,
  });
});
test("GPC prevents marketing consent even when accepting all", async ({
  page,
}) => {
  await page.evaluate(() =>
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true }),
  );
  await page.locator("#purposes input[value=marketing]").check();
  await button(page, "Customize").click();
  await expect(page.locator("input[name=marketing]")).toBeDisabled();
  await button(page, "Accept all").click();
  await expect(page.locator("#marketing")).toHaveText("Blocked");
  await expect(page.locator("#analytics")).toHaveText("Allowed");
});
test("Escape discards draft, restores focus, scope change asks again", async ({
  page,
}) => {
  await button(page, "Reject all").click();
  await button(page, "Privacy settings").click();
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape");
  await expect(button(page, "Privacy settings")).toBeFocused();
  await expect(page.locator("#analytics")).toHaveText("Blocked");
  await page.locator("#purposes input[value=marketing]").check();
  await expect(button(page, "Customize")).toBeVisible();
});
test("all translations fit small screens", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  for (const lang of await page
    .locator("#lang option")
    .evaluateAll((opts) => opts.map((o) => o.value))) {
    await page.selectOption("#lang", lang);
    await page.locator(".cu-actions button:nth-child(3)").click();
    expect(
      await page.evaluate(() =>
        [document.documentElement, document.querySelector("dialog")].every(
          (el) => el.scrollWidth <= el.clientWidth + 1,
        ),
      ),
      lang,
    ).toBe(true);
  }
});
test("headless store expires, resets and ignores unlisted purposes", async ({
  page,
}) => {
  await page.clock.install();
  await page.evaluate(async () => {
    const { createConsent } = await import("/index.js");
    window.api = createConsent({
      policyVersion: "v1",
      purposes: ["preferences"],
      expiresInDays: 1,
      onChange: (c) => (window.choice = c),
    });
    api.save({ analytics: true, preferences: true });
  });
  expect(await page.evaluate(() => window.choice)).toMatchObject({
    analytics: false,
    preferences: true,
  });
  await page.clock.fastForward(86400001);
  expect(await page.evaluate(() => api.hasChoice())).toBe(false);
  expect(
    await page.evaluate(() => {
      api.acceptAll();
      api.reset();
      return [
        api.hasChoice(),
        choice.preferences,
        localStorage.getItem("consentui"),
      ];
    }),
  ).toEqual([false, false, null]);
});

test("GPC overrides a saved grant and persists the restriction", async ({
  page,
}) => {
  await page.locator("#purposes input[value=marketing]").check();
  await button(page, "Accept all").click();
  await expect(page.locator("#marketing")).toHaveText("Allowed");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true });
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    );
  });
  await expect(page.locator("#marketing")).toHaveText("Blocked");
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage["consentui-playground"]).marketing,
    ),
  ).toBe(false);
});

test("builder escapes HTML from custom notices", async ({ page }) => {
  await page.locator(".builder summary").click();
  await page.fill("#title", '</script><script>alert("bad")</script>');
  await page.locator("#title").blur();
  expect(await page.locator("#snippet").textContent()).not.toContain(
    "<script>alert",
  );
  await expect(page.locator(".consentui strong")).toHaveText(
    '</script><script>alert("bad")</script>',
  );
});
