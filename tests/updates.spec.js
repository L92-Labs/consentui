import { test, expect } from "@playwright/test";
import { headlines } from "../server/reports.mjs";
import { local } from "../server/local.mjs";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
test("official bulletins accept only same-origin plain links", () => {
  const item = (href) =>
    "<item><title><![CDATA[Bulletin &amp; news]]></title><link>" +
    href +
    "</link><pubDate>Thu, 10 Dec 2026 08:00:00 GMT</pubDate></item>";
  const rows = headlines(
    item("https://other.example/") +
      item("/news/today") +
      item("javascript:hello"),
    "EDPB",
  );
  expect(rows).toEqual([
    {
      title: "Bulletin & news",
      href: "https://www.edpb.europa.eu/news/today",
      date: Date.UTC(2026, 11, 10, 8),
    },
  ]);
  expect(() => headlines("invalid", "CNIL")).toThrow();
});
test("custom wording translation requires review and ignores obsolete results", async ({
  page,
}) => {
  const key = () => randomBytes(32).toString("hex");
  const server = local({
    DB_PATH: ":memory:",
    WORKSPACE_KEY: key(),
    SIGNING_KEY: key(),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await page.addInitScript(() =>
      Object.defineProperty(window, "Translator", {
        value: {
          create: async ({ targetLanguage }) => ({
            translate: async (s) => targetLanguage + " " + s,
            destroy() {},
          }),
        },
      }),
    );
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.click("#sample");
    await page.click("#center > summary");
    await page.getByText("Translate custom wording", { exact: true }).click();
    await page.selectOption("#copyLang", "en");
    await page.fill("#copyTitle", "Your options");
    await page.click("#translate");
    await expect(page.locator("#translationReview")).toContainText(
      "fr Your options",
    );
    await expect(page.locator("#copyTitle")).toHaveValue("Your options");
    await page.fill("#copyTitle", "Privacy");
    await expect(page.locator("#applyTranslation")).toBeHidden();
    await page.click("#translate");
    await page.click("#applyTranslation");
    await expect(page.locator("#copyLang")).toHaveValue("fr");
    await expect(page.locator("#copyTitle")).toHaveValue("fr Privacy");
  } finally {
    server.close();
  }
});
