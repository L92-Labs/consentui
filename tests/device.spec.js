import { test, expect, devices } from "@playwright/test";
import { readFileSync } from "node:fs";

const types = { html: "text/html", js: "text/javascript", css: "text/css" };
const serve = async (page) => {
  await page.route("http://device.test/**", (route) => {
    let path = new URL(route.request().url()).pathname;
    if (path.endsWith("/")) path += "index.html";
    try {
      const body = readFileSync("public" + path);
      route.fulfill({ body, contentType: types[path.split(".").pop()] ?? "application/octet-stream" });
    } catch {
      route.fulfill({ status: 404, body: "" });
    }
  });
  const external = [];
  page.on("request", (r) => { if (!r.url().startsWith("http://device.test/") && !r.url().startsWith("blob:")) external.push(r.url()); });
  return external;
};

for (const name of ["iPhone 13", "Pixel 7"]) {
  test.describe(name, () => {
    const { defaultBrowserType, ...device } = devices[name];
    test.use(device);
    test(`device QA runs persist, reload and revoke on ${name}`, async ({ page }) => {
      const external = await serve(page);
      await page.goto("http://device.test/device/");
      await expect(page.locator("#env")).toContainText("SDK loaded");
      await page.click('[data-test="persist"]');
      await expect(page.locator('#results li[data-id="persist"]')).toHaveClass("pass");
      await page.click('[data-test="reload"]');
      await expect(page.locator('#results li[data-id="reload"]')).toHaveClass("pass");
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("consentui-device-qa")).marketing)).toBe(true);
      await page.click('[data-test="revoke"]');
      await expect(page.locator('#results li[data-id="revoke"]')).toHaveClass("pass");
      expect(await page.evaluate(() => localStorage.getItem("consentui-device-qa"))).toBeNull();
      expect(await page.evaluate(() => localStorage.getItem("consentui"))).toBeNull();

      await expect(page.locator("#vendors li")).toHaveCount(9);
      await page.check("#v-posthog");
      const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
      const evidence = JSON.parse(readFileSync(await download.path(), "utf8"));
      expect(evidence.checks.map((c) => `${c.id}:${c.pass}`).sort()).toEqual(["persist:true", "reload:true", "revoke:true"]);
      expect(evidence.vendors.find((v) => v.id === "posthog").checkedOnStaging).toBe(true);
      const text = JSON.stringify(evidence);
      expect(text).not.toContain(await page.evaluate(() => navigator.userAgent));
      expect(Object.keys(evidence.device).sort()).toEqual(["browser", "os", "standalone", "touch"]);
      expect(evidence.generatedAt).toMatch(/:00\.000Z$/);
      expect(external).toEqual([]);
    });
  });
}

test("synthetic form choice saves and buttons fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await serve(page);
  await page.goto("http://device.test/device/");
  await page.check('input[name="replay"]');
  await page.click('button[type="submit"]');
  await expect(page.locator("#state")).toContainText("granted");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("consentui-device-qa")).replay)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const small = await page.$$eval("button", (bs) => bs.filter((b) => b.getBoundingClientRect().height < 44).length);
  expect(small).toBe(0);
});
