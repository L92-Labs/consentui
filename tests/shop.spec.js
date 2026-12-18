import { test, expect } from "@playwright/test";

test("cart works before opt-in and withdrawal clears the local log", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const external = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.host !== "shop.test") {
      external.push(url.host);
      return route.abort();
    }
    const name = url.pathname.slice(1) || "index.html";
    const directory = ["index.js", "style.css"].includes(name)
      ? "dist"
      : "examples/shop";
    return route.fulfill({ path: directory + "/" + name });
  });
  await page.goto("https://shop.test/");
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Reject all");
  await page.getByText("Add to bag").first().click();
  await click("Close");
  await click("Inspect consent ↗");
  await expect(page.locator("#content")).not.toContainText("add_to_cart");
  await expect(
    page.locator(".signals div").filter({ hasText: "analytics_storage" }),
  ).toContainText("denied");
  await click("Edit choices");
  await page.getByLabel(/Analytics —/).check();
  await click("Save choices");
  await click("Bag (1)");
  await click("Close");
  await click("Inspect consent ↗");
  await expect(page.locator("#content")).toContainText("view_cart");
  await expect(
    page.locator(".signals div").filter({ hasText: "analytics_storage" }),
  ).toContainText("granted");
  await click("Edit choices");
  await click("Reject all");
  await click("Inspect consent ↗");
  await expect(page.locator("#content")).not.toContainText("view_cart");
  expect(external).toEqual([]);
});
