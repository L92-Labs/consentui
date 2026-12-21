import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

async function render(page, results) {
  await page.setContent('<main id="scan-results"></main>');
  for (const script of ["checker-report", "checker-vendors"]) {
    await page.addScriptTag({ content: readFileSync("docs/" + script + ".js", "utf8") });
  }
  await page.evaluate(results => {
    const root = document.querySelector("main");
    const data = {
      origin: "https://example.org", results,
      suggestions: { vendors: [{ name: "Mixpanel", purpose: "analytics" }] },
    };
    window.renderCheckerReport({ root, data });
    const before = root.querySelector("#report-score, #scan-score")?.textContent;
    window.renderCheckerVendors({ root, data });
    window.renderCheckerVendors({ root, data });
    if (!before || before !== root.querySelector("#report-score, #scan-score")?.textContent)
      throw Error("Missing or changed score");
  }, results);
  return page.locator("#scan-vendors");
}

test("vendor checks use observed rows only and retain ambiguous storage", async ({ page }) => {
  const panel = await render(page, [
    { scenario: "initial", observed: true, storage: ["Matomo Cloud"], requests: ["PostHog"] },
    { scenario: "reject", observed: false, requests: ["Meta Pixel"] },
    { scenario: "mobile-withdraw", observed: true, requests: ["PostHog", "Hotjar"] },
  ]);
  await expect(panel.locator("details")).toHaveCount(3);
  await expect(panel).not.toContainText(/Mixpanel|Meta Pixel/);
  await panel.getByText("› Matomo or Piwik PRO", { exact: true }).click();
  await expect(panel.getByText(/Shared _pk_/)).toBeVisible();
  await expect(panel.locator("details[open] a")).toHaveCount(2);
  await panel.getByText("› PostHog", { exact: true }).click();
  await expect(panel.getByText("Desktop · First load / Phone · Withdraw")).toBeVisible();
  await panel.getByText(/Hotjar · Manual review/).click();
  await expect(panel.getByText(/Vendor guidance unverified/)).toBeVisible();
  await expect(panel.getByText("Detection directory")).toHaveAttribute("href", "detectors.html#hotjar");
});

test("source links use fixed vendor URLs and preserve the score", async ({ page }) => {
  const requests = ["Google Analytics", "Google Ads", "Google Tag Manager", "Google Fonts",
    "Piwik PRO", "Matomo Cloud", "Microsoft Clarity", "Meta Pixel", "Datadog Browser SDK",
    "Datadog RUM", "Datadog Session Replay", "Datadog Logs", "PostHog Session Replay"];
  const panel = await render(page, [{ scenario: "initial", observed: true, requests }]);
  await expect(panel.locator("details:has(a[href^='https://'])")).toHaveCount(requests.length);
  await expect(panel.locator("details[open]")).toHaveCount(0);
  await expect(panel).toContainText(/GA4.*analytics_storage/);
  await expect(panel).toContainText("ad_personalization");
  await expect(panel).toContainText("consentv2");
  await expect(panel).toContainText("setTrackingConsent");
});

test("no guidance on incomplete scans without observed services", async ({ page }) => {
  const panel = await render(page, [{ scenario: "initial", observed: false, requests: ["Google Ads"] }]);
  await expect(panel).toHaveCount(0);
});
