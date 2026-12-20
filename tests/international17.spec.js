import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { local } from "../server/local.mjs";

let server, url;
test.beforeAll(async () => {
  const key = () => randomBytes(32).toString("hex");
  server = local({ DB_PATH: ":memory:", WORKSPACE_KEY: key(), SIGNING_KEY: key() });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server.close());

test("manual translation stays separate until reviewed and applied", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "Translator", { value: undefined }));
  await page.goto(url);
  await page.click("#sample");
  await page.click("#center > summary");
  await page.getByText("Translate custom wording", { exact: true }).click();
  await page.selectOption("#copyLang", "en");
  await page.selectOption("#translateTo", "ar");
  await page.click("#translate");
  await expect(page.locator("#translationReview")).toContainText("unavailable");
  await page.click("#manualTranslation");
  await expect(page.locator("#draftTitle")).toHaveAttribute("dir", "rtl");
  await page.fill("#draftTitle", "خياراتك");
  await expect(page.locator("#copyLang")).toHaveValue("en");
  await page.click("#applyTranslation");
  await expect(page.locator("#copyTitle")).toHaveValue("خياراتك");
  await expect(page.locator("#copyLang")).toHaveValue("ar");
  await expect(page.locator("#translationDraft")).toBeHidden();
});

test("compare and draft preview switch locale and simulate GPC at mobile width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.evaluate(async () => {
    const { compareNotices } = await import("/compare.js");
    const config = {
      purposes: ["analytics", "marketing"],
      vendors: "Example",
      locale: "en",
      privacyUrl: "/policy",
    };
    compareNotices(config, { ...config, copy: { ar: { title: "خياراتك" } } },
      "US-CA", "375", { hidden: true });
  });
  const language = page.getByLabel("Comparison language");
  await language.selectOption("ar");
  const frame = page.frameLocator('[title="Draft notice"]');
  const notice = frame.locator(".consentui");
  await expect(notice).toHaveAttribute("lang", "ar");
  await expect(notice).toHaveAttribute("dir", "rtl");
  await expect(notice).toHaveCSS("direction", "rtl");
  await expect(notice).toContainText("خياراتك");
  await expect(page.frameLocator('[title="Published notice"]').locator(".consentui")).toContainText("خصوصيتك");
  await page.getByLabel("Draft preview").check();
  await expect(page.locator(".notice-compare iframe")).toHaveCount(1);
  await page.getByLabel("Show choices").check();
  await page.getByLabel("Simulate GPC").check();
  await expect(frame.getByRole("checkbox").last()).toBeDisabled();
  await expect(frame.getByRole("checkbox").first()).toBeEnabled();
  await language.selectOption("he");
  await expect(notice).toHaveCSS("direction", "rtl");
  await expect(notice).toContainText("הפרטיות שלך");
  for (const box of [frame.locator("dialog"), page.locator(".notice-compare")])
    expect(await box.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.locator('[title="Draft notice"]').screenshot({
    path: test.info().outputPath("he-mobile-gpc.png"),
  });
  await language.selectOption("");
  await expect(notice).toHaveAttribute("lang", "en");
  await expect(notice).toHaveCSS("direction", "ltr");
});
