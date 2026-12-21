import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";

const token = randomBytes(32).toString("hex");
let server, base;
const origin = "https://shop.example";
const report = {
  origin,
  results: [
    {
      observed: true,
      requests: ["Google Analytics"],
      storage: ["Meta Pixel"],
      evidence: { unknownHosts: 2 },
      observations: { forensics: { banner: {
        cmp: "Example CMP",
        purposes: ["preferences", "custom purpose", "preferences"],
        accept: true,
        reject: false,
        settings: true,
        clipped: false,
      } } },
    },
    {
      observed: true,
      requests: [],
      observations: { forensics: { banner: { accept: true, reject: true } } },
    },
    { observed: false, requests: ["Unobserved vendor"], observations: {
      forensics: { banner: { cmp: "Unobserved CMP", purposes: ["marketing"] } },
    } },
  ],
  suggestions: { vendors: [
    { name: "Google Analytics", purpose: "analytics" },
    { name: "Meta Pixel", purpose: "marketing" },
    { name: "PostHog", purpose: "analytics" },
  ] },
};

test.beforeAll(async () => {
  server = local({
    WORKSPACE_KEY: token,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + server.address().port;
});

test.afterAll(() => server.close());

async function render(page, data, dashboard) {
  await page.route(base + "/fixture", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><main class="cr"></main><script src="/docs/checker-migrate.js"></script>',
  }));
  await page.goto(base + "/fixture");
  await page.evaluate(({ data, dashboard }) => {
    window.renderMigrate11(document.querySelector(".cr"), data, dashboard);
  }, { data, dashboard });
  const summary = page.locator("summary");
  await summary.focus();
  await summary.press("Enter");
}

async function login(page) {
  await page.locator("#token").fill(token);
  await page.locator("#login button").click();
  await expect(page.locator("#suggestions")).toBeVisible();
}

test("migration disclosure opens a local unsaved draft with declared optional purposes", async ({ page }) => {
  const writes = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/projects") && request.method() !== "GET")
      writes.push(request.method());
  });
  await render(page, report, base);
  await expect(page.getByRole("row", { name: /Platform/ })).toContainText("Example CMP");
  await expect(page.getByRole("row", { name: /Reject control/ })).toContainText("Varied");
  await expect(page.getByRole("row", { name: /Optional choices preselected/ })).toContainText("Unknown");
  await expect(page.getByRole("row", { name: /Declared purposes/ })).toContainText("Preferences, custom purpose");
  await expect(page.locator("dl")).toContainText("Google Analytics");
  await expect(page.locator("dl")).toContainText("Meta Pixel");
  await expect(page.locator("main")).not.toContainText(/Unobserved|PostHog/);
  await expect(page.locator("main")).toContainText("Unclassified hosts");

  const cta = page.getByRole("link", { name: "Open migration draft" });
  const destination = new URL(await cta.getAttribute("href"));
  expect(destination.origin).toBe(base);
  expect(JSON.parse(decodeURIComponent(destination.hash.slice(6)))).toEqual({
    origin, vendors: ["Google Analytics"], migration: true, purposes: ["preferences"],
  });
  await cta.focus();
  await cta.press("Enter");
  await login(page);
  expect(new URL(page.url()).hash).toBe("");
  await expect(page.locator("[name=origin]")).toHaveValue(origin);
  await expect(page.locator("#purposes input:checked")).toHaveCount(1);
  await expect(page.locator("[name=preferences]")).toBeChecked();
  await expect(page.locator("[name=vendors]")).toHaveValue("");
  await expect(page.locator("#declaration")).toContainText("Google Analytics");
  await expect(page.locator("#shortState")).toHaveText("Unsaved");
  expect(writes).toEqual([]);
});

test("unknown banner evidence remains unknown and unsafe dashboard links are omitted", async ({ page }) => {
  await render(page, { origin, results: [{ observed: true, storage: [] }] }, "javascript:alert(1)");
  await expect(page.locator("main")).toContainText("Banner evidence is unavailable");
  await expect(page.getByRole("row", { name: /Platform/ })).toContainText("Unknown");
  await expect(page.locator("dl")).toContainText("No recognized storage matches captured");
  await expect(page.getByRole("link", { name: "Open migration draft" })).toHaveCount(0);
});

for (const [name, migration, checked] of [
  ["legacy handoff ignores optional purposes without migration opt-in", undefined, ["analytics"]],
  ["explicit handoff accepts only exact allowlisted optional purposes", true, ["replay"]],
]) {
  test(name, async ({ page }) => {
    const payload = { origin, vendors: ["Google Analytics"], migration,
      purposes: ["replay", "replay", "necessary", "constructor", "MARKETING", { preferences: true }] };
    await page.goto(base + "/#scan=" + encodeURIComponent(JSON.stringify(payload)));
    await login(page);
    expect(await page.locator("#purposes input:checked").evaluateAll(
      (inputs) => inputs.map((input) => input.name),
    )).toEqual(checked);
    await expect(page.locator("#scanDraftApply")).toBeDisabled();
  });
}
