import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const script = readFileSync("docs/checker-markets.js", "utf8");
const MARKETS = ["France", "Germany", "Italy", "Spain", "United Kingdom", "California", "Canada / Quebec", "Brazil"];

async function render(page, results, html = '<main><div class="cr"></div></main>') {
  await page.setContent(html);
  await page.addScriptTag({ content: script });
  await page.evaluate(results => {
    const root = document.querySelector("main");
    const data = { origin: "https://example.org", results };
    window.renderCheckerMarkets({ root, data });
    window.renderCheckerMarkets({ root, data });
  }, results);
  return page.locator("#scan-markets");
}

const scan = [
  { scenario: "initial", observed: true, requests: ["Google Analytics", "Meta Pixel"], storage: ["Google Analytics"] },
  { scenario: "reject", observed: true, requests: ["Google Analytics"], storage: [] },
  { scenario: "mobile-withdraw", observed: true, requests: ["PostHog Session Replay"], storage: [] },
  { scenario: "partial", observed: false, requests: [] },
];

test("idempotent section inside .cr with a labelled native selector for eight markets", async ({ page }) => {
  const sec = await render(page, scan);
  await expect(page.locator("#scan-markets")).toHaveCount(1);
  await expect(page.locator(".cr > #scan-markets")).toHaveCount(1);
  await expect(sec).toHaveClass(/cr-sec/);
  const select = page.getByLabel("Market", { exact: true });
  await expect(select).toHaveJSProperty("tagName", "SELECT");
  await expect(select.locator("option:not([value=''])")).toHaveText(MARKETS);
  await expect(page.locator("#scan-markets-panel")).toHaveAttribute("role", "region");
  await expect(page.locator("#scan-markets-panel")).toContainText("Choose a market");
});

test("falls back to root and keeps the chosen market across re-renders", async ({ page }) => {
  await render(page, scan, "<main></main>");
  await expect(page.locator("main > #scan-markets")).toHaveCount(1);
  await page.getByLabel("Market", { exact: true }).selectOption("fr");
  await page.evaluate(() => window.renderCheckerMarkets({ root: document.querySelector("main"), data: { results: [] } }));
  await expect(page.locator("#scan-markets")).toHaveCount(1);
  await expect(page.getByLabel("Market", { exact: true })).toHaveValue("fr");
  await expect(page.locator("#scan-markets-panel")).toContainText("No journey was observed");
});

test("every market cites official https sources, scope, caveats, review date and no verdict", async ({ page }) => {
  await render(page, scan);
  const panel = page.locator("#scan-markets-panel");
  const official = /\.(gouv\.fr|cnil\.fr|gesetze-im-internet\.de|garanteprivacy\.it|aepd\.es|boe\.es|ico\.org\.uk|legislation\.gov\.uk|ca\.gov|legisquebec\.gouv\.qc\.ca|cai\.gouv\.qc\.ca|gov\.br)$/;
  for (const name of MARKETS) {
    await page.getByLabel("Market", { exact: true }).selectOption({ label: name });
    await expect(panel.locator("h5")).toHaveText(name);
    await expect(panel).toContainText("Scope ·");
    await expect(panel).toContainText("Exceptions and caveats");
    await expect(panel).toContainText("Reviewed 2026-12-21");
    await expect(panel).toContainText("not legal advice");
    await expect(panel).not.toContainText(/\b(is compliant|is lawful|certified)\b/i);
    const links = panel.locator("a");
    expect(await links.count()).toBeGreaterThan(0);
    for (const link of await links.all()) {
      const url = new URL(await link.getAttribute("href"));
      expect(url.protocol).toBe("https:");
      expect("." + url.hostname).toMatch(official);
      await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  }
});

test("questions follow observed data and skip unobserved journeys", async ({ page }) => {
  await render(page, scan);
  const panel = page.locator("#scan-markets-panel");
  await page.getByLabel("Market", { exact: true }).selectOption("fr");
  await expect(panel).toContainText("Analytics signals appeared before a choice");
  await expect(panel).toContainText("continued after refusal");
  await expect(panel).toContainText("Some journeys were not observed");
  await expect(panel).toContainText("Before a choice: Google Analytics, Meta Pixel");
  await page.getByLabel("Market", { exact: true }).selectOption("us-ca");
  await expect(panel).toContainText("Do Not Sell or Share");
  await expect(panel).toContainText("Global Privacy Control");
  await page.getByLabel("Market", { exact: true }).selectOption("ca-qc");
  await expect(panel).toContainText("A possible replay service was seen");

  await render(page, [{ scenario: "initial", observed: false, requests: ["Meta Pixel"] }]);
  await page.getByLabel("Market", { exact: true }).selectOption("us-ca");
  await expect(panel).not.toContainText("Do Not Sell");
  await expect(panel).toContainText("No journey was observed");
});

test("review date stays fresh now and warns when stale", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-01-15T00:00:00Z"));
  await render(page, scan);
  await page.getByLabel("Market", { exact: true }).selectOption("de");
  await expect(page.locator("[data-stale]")).toHaveCount(0);
  await page.clock.setFixedTime(new Date("2027-09-01T00:00:00Z"));
  await page.getByLabel("Market", { exact: true }).selectOption("it");
  await expect(page.locator("[data-stale]")).toContainText(/Stale: .* \d+ days ago/);
});
