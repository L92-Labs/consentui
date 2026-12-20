// French dashboard copy beyond the shell (public/ui-copy.js): overview empty
// state, decisions, onboarding panels, agency summary and editor folds; dynamic
// renders follow the language and switching back restores English.
// Local server and in-memory DB only.
import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";

let server, base, token;
test.beforeEach(async () => {
  token = randomBytes(32).toString("hex");
  server = local({
    WORKSPACE_KEY: token,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterEach(() => server.close());
test.use({ reducedMotion: "reduce" });

test("French dashboard: overview, decisions, editor and agency copy, reversible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  await page.locator("#uiLang").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await page.fill("#token", token);
  await page.click("#login button");
  await expect(page.locator("#app")).toBeVisible({ timeout: 15000 });

  // Overview: dynamic empty state rendered after the switch is French.
  await page.click("#overviewNav");
  await expect(page.locator("#overview")).toContainText("Aucun site pour l’instant");
  await expect(page.getByRole("button", { name: "Créer un projet" })).toBeVisible();
  await expect(page.locator("#insightsPanel > summary")).toHaveText("Marchés et statistiques");
  await expect(page.locator("#agency > summary")).toHaveText(
    "Espaces clients et rapports à votre marque",
  );
  await expect(page.locator("#new")).toHaveAccessibleName("Nouveau projet");

  // Decisions view meta.
  await page.click("#decisionsNav");
  await expect(page.locator("#decisionsView > .meta")).toContainText("Décisions enregistrées par jour UTC");

  // Editor folds (static markup, nested sub-titles keep their structure).
  const fold = page.locator("#appearance .fold-title");
  await expect(fold).toContainText("Apparence et mise en page");
  await expect(fold.locator(".fold-sub")).toHaveText("Couleur d’action, angles, typographie et logo");

  // No horizontal overflow from longer French copy at phone width.
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);

  // Back to English restores originals, including dynamic content.
  await page.click("#overviewNav");
  await page.locator("#uiLang").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("#overview")).toContainText("No sites yet");
  await expect(page.locator("#insightsPanel > summary")).toHaveText("Markets and analytics");
  await expect(page.locator("#new")).toHaveAccessibleName("New project");
  await expect(fold).toContainText("Appearance & layout");
});

test("ui-copy: phrases are unique keys and leave user content alone", async ({ page }) => {
  await page.goto(base);
  const out = await page.evaluate(async () => {
    const { fr, localizeTree } = await import("/ui-copy.js");
    const box = document.createElement("div");
    box.innerHTML =
      '<p>No sites yet</p><p>My shop · No sites yet</p><code>Close</code><button aria-label="Close">x</button>';
    localizeTree(box, "fr");
    const french = [...box.children].map((n) => n.textContent + "|" + (n.getAttribute("aria-label") || ""));
    localizeTree(box, "en");
    const english = [...box.children].map((n) => n.textContent + "|" + (n.getAttribute("aria-label") || ""));
    const empty = Object.entries(fr).filter(([k, v]) => !k.trim() || !v.trim()).length;
    return { french, english, empty };
  });
  expect(out.empty).toBe(0);
  expect(out.french).toEqual([
    "Aucun site pour l’instant|",
    "My shop · No sites yet|",
    "Close|",
    "x|Fermer",
  ]);
  expect(out.english).toEqual(["No sites yet|", "My shop · No sites yet|", "Close|", "x|Close"]);
});
