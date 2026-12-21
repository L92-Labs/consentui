import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const origin = "http://localhost:34111";
const historyKey = "consentui.audit11.history.v1";
const markup = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Local history fixture</title><link rel="stylesheet" href="/checker-deep.css">
<script src="/checker-deep.js" defer></script></head><body><main id="report"></main></body></html>`;

test.beforeEach(async ({ context, page }) => {
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({
      contentType: "text/html",
      headers: { "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'" },
      body: markup,
    });
    const type = { "checker-deep.js": "text/javascript", "checker-deep.css": "text/css",
      "detectors.json": "application/json" }[url.pathname.slice(1)];
    if (!type) return route.abort();
    return route.fulfill({
      contentType: type,
      body: await readFile(new URL("../docs" + url.pathname, import.meta.url)),
    });
  });
  await page.goto(origin);
});

function scan(overrides = {}) {
  return {
    origin: "https://customer@example.test/customer-path?token=customer-token",
    profile: { id: "default", label: "customer-label" },
    results: [{ scenario: "initial", observed: true, requests: ["Hotjar", "person@example.test"], storage: [] }],
    pageChecks: [{ kind: "product", observed: true, url: "https://example.test/private-page" }],
    score: 80,
    checkState: "verified",
    ...overrides,
  };
}

async function render(page, data, { sample = false } = {}) {
  await page.evaluate(({ data, sample }) => {
    window.auditScore11 = () => ({
      score: data.score, coverage: data.checkState === "insufficient" ? 50 : 100,
      dimensions: [{ id: "storage", label: "Storage changes", weight: 25, coverage: 100,
        checks: [{ scenario: "initial", status: data.checkState, reason: "private-report-reason" },
          { scenario: "reject", status: data.otherState || "issue", reason: "private-cookie-value" }] }],
    });
    window.renderDeep10(document.getElementById("report"), data, { sample });
  }, { data, sample });
}

async function stored(page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key)), historyKey);
}

test("explicit opt-in, stable fingerprints, comparable scores, named services and decisive check changes", async ({ page }) => {
  const data = scan();
  await render(page, data, { sample: true });
  await expect(page.getByRole("heading", { name: "Local monitoring" })).toHaveCount(0);
  await render(page, data);
  await expect(page.getByRole("button", { name: "Enable local history" })).toBeVisible();
  expect(await stored(page)).toBeNull();
  await page.getByRole("button", { name: "Enable local history" }).click();
  const history = page.getByRole("region", { name: "Saved scans for this scope" });
  await expect(history).toContainText("First scan");

  await render(page, scan({
    origin: "https://example.test/other?x=another-secret",
    profile: { id: "default", label: "alternate display label" },
    results: [{ scenario: "initial", observed: true, requests: ["person@example.test", "Hotjar", "Hotjar"], storage: [], elapsedMs: 20 }],
  }));
  await expect(history.getByRole("row")).toHaveCount(3);
  const [first, equivalent] = (await stored(page)).records;
  expect(first.scope).toBe(equivalent.scope);
  expect(first.fingerprint).toBe(equivalent.fingerprint);

  await page.reload();
  await render(page, scan({ score: 65, checkState: "issue", otherState: "verified",
    results: [{ scenario: "initial", observed: true, requests: ["Meta Pixel"], storage: [] }],
  }));
  await expect(history.getByRole("row").nth(1)).toContainText("-15");
  const changes = page.locator(".dp-history .dp-cmp-col");
  await expect(changes.filter({ hasText: "New services" })).toContainText("Meta Pixel");
  await expect(changes.filter({ hasText: "Removed services" })).toContainText("Hotjar");
  await expect(changes.filter({ hasText: "Regressions" })).toContainText("Storage changes · First visit");
  await expect(changes.filter({ hasText: "Resolved checks" })).toContainText("Storage changes · Reject");

  await render(page, scan({ score: 70, checkState: "insufficient" }));
  await expect(history.getByRole("row").nth(1)).toContainText("Unavailable");
  await expect(changes.filter({ hasText: "Resolved checks" })).toContainText("None observed.");
  await render(page, scan({ score: 80, pageChecks: [{ kind: "product", observed: false }] }));
  await expect(history.getByRole("row").nth(1)).toContainText("Unavailable");
  await expect(changes.filter({ hasText: "New services" })).toContainText("Scan observations differ.");

  const state = await stored(page);
  expect(JSON.stringify(state)).not.toMatch(/https?:|example\.test|customer-|private-|another-secret/);
  expect(state.records[2].fingerprint).not.toBe(first.fingerprint);

  await render(page, scan({ device: "mobile" }));
  await expect(history).toContainText("First scan");
  await expect(history.getByRole("row")).toHaveCount(2);
  expect((await stored(page)).records.at(-1).scope).not.toBe(first.scope);
  await render(page, scan({ pageChecks: [{ kind: "checkout", observed: true }] }));
  await expect(history.getByRole("row")).toHaveCount(2);
  await expect.poll(async () => (await stored(page)).records.length).toBe(7);
  expect((await stored(page)).records.at(-1).scope).not.toBe(first.scope);
});

test("detail retention purges prior details, applies to subsequent scans and clear disables writing", async ({ page }) => {
  await render(page, scan());
  await page.getByRole("button", { name: "Enable local history" }).click();
  const history = page.getByRole("region", { name: "Saved scans for this scope" });
  await expect(history).toBeVisible();
  const retention = page.getByRole("checkbox", { name: "Retain service and check details" });
  await retention.uncheck();
  await expect.poll(async () => (await stored(page)).records[0].evidence).toBeUndefined();
  await render(page, scan({ score: 73 }));
  await expect(history).toContainText("-7");
  await expect(page.getByText("Service and check changes require details from both scans.")).toBeVisible();
  expect((await stored(page)).records.every((record) => !record.evidence)).toBe(true);

  await retention.check();
  await render(page, scan({ score: 65 }));
  await expect(history).toContainText("-8");
  const records = (await stored(page)).records;
  expect(records[2]).toHaveProperty("evidence");
  expect(records[1]).not.toHaveProperty("evidence");

  await page.getByRole("button", { name: "Clear and disable history" }).click();
  await expect(page.getByText("Local history cleared and disabled.")).toBeVisible();
  expect(await stored(page)).toBeNull();
  await page.reload();
  await render(page, scan());
  await expect(page.getByRole("button", { name: "Enable local history" })).toBeVisible();
  expect(await stored(page)).toBeNull();
});

test("scores-only opt-in, retained scan limit and reopening a saved report on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const start = Date.now() - 60_000;
  await render(page, scan({ created: start }));
  await page.getByRole("checkbox", { name: "Retain service and check details" }).uncheck();
  await page.getByRole("button", { name: "Enable local history" }).click();
  const history = page.getByRole("region", { name: "Saved scans for this scope" });
  await expect(history).toBeVisible();
  expect((await stored(page)).records[0]).not.toHaveProperty("evidence");

  for (let i = 1; i <= 11; i++) {
    await render(page, scan({ created: start + i, score: 80 + i }));
    await expect(history.getByRole("row").nth(1)).toContainText(80 + i + "/100");
  }
  await page.reload();
  await render(page, scan({ created: start + 11, score: 91 }));
  await expect(history.getByRole("row")).toHaveCount(11);
  const records = (await stored(page)).records;
  expect(records.map((record) => record.scores[0])).toEqual([82, 83, 84, 85, 86, 87, 88, 89, 90, 91]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test("simultaneous scans in two tabs both reach local history", async ({ context, page }) => {
  await render(page, scan());
  await page.getByRole("button", { name: "Enable local history" }).click();
  await expect(page.getByRole("region", { name: "Saved scans for this scope" })).toBeVisible();

  const second = await context.newPage();
  await second.goto(origin);
  await Promise.all([render(page, scan({ score: 76 })), render(second, scan({ score: 83 }))]);
  await expect.poll(async () => (await stored(page)).records.map((record) => record.scores[0]).sort())
    .toEqual([76, 80, 83]);
});

test("changing the entry page isolates same-origin history", async ({page})=>{
 await render(page,scan({pageScope:"a".repeat(64)}));
 await page.getByRole("button",{name:"Enable local history"}).click();
 await expect(page.locator(".dp-history")).toContainText("First scan");
 await render(page,scan({pageScope:"b".repeat(64)}));
 await expect.poll(async()=>(await stored(page)).records.length).toBe(2);
 const [a,b]=(await stored(page)).records;
 expect(a.scope).not.toBe(b.scope);
});
