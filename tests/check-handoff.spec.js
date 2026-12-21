import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";

const token = randomBytes(32).toString("hex");
let server, base;
test.beforeAll(async () => {
  server = local({
    WORKSPACE_KEY: token,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server.close());

const frag = (data) =>
  "/#scan=" + encodeURIComponent(JSON.stringify(data));
const handoff = {
  origin: "https://shop.example",
  vendors: ["Google Analytics", "Not In Catalog", "PostHog"],
};

async function expectDraft(page) {
  await expect(page.locator("#suggestions")).toBeVisible();
  await expect(page.locator("#declaration")).toContainText(
    "https://shop.example",
  );
  await expect(page.locator("#declaration")).toContainText("Google Analytics");
  await expect(page.locator("#declaration")).toContainText("PostHog");
  await expect(page.locator("#declaration")).not.toContainText(
    "Not In Catalog",
  );
  await expect(page.locator("[name=origin]")).toHaveValue("https://shop.example");
  await expect(page.locator("[name=name]")).toHaveValue("shop.example");
  expect(await page.evaluate(() => location.hash)).toBe("");
}

test("login applies handoff as unsaved new project and clears fragment", async ({
  page,
}) => {
  let writes = 0;
  page.on("request", (r) => {
    if (["POST", "PUT", "PATCH"].includes(r.method()) && /\/api\/projects/.test(r.url()))
      writes++;
  });
  await page.goto(base + frag(handoff));
  expect(await page.evaluate(() => location.hash)).toBe("");
  await page.fill("#token", token);
  await page.click("#login button");
  await expectDraft(page);
  expect(writes).toBe(0);
});

test("ready session restore applies handoff", async ({ page }) => {
  const handle = randomBytes(32).toString("hex");
  await page.route("**/api/auth/options", (route) =>
    route.fulfill({ json: { enabled: true, signup: false } }),
  );
  // The local server has no tab sessions: map the restored handle to the key.
  await page.route("**/api/**", (route) => {
    const headers = route.request().headers();
    if (headers.authorization === "Session " + handle)
      headers.authorization = "Bearer " + token;
    return route.continue({ headers });
  });
  await page.addInitScript((value) => {
    if (!sessionStorage.getItem("consentui-workspace"))
      sessionStorage.setItem(
        "consentui-workspace",
        JSON.stringify({ handle: value, workspace: "" }),
      );
  }, handle);
  await page.goto(base + frag(handoff));

  await expectDraft(page);
});

test("invalid handoffs are ignored but fragment is cleared", async ({
  page,
}) => {
  for (const bad of [
    { origin: "http://shop.example", vendors: [] },
    { origin: "https://shop.example/path", vendors: [] },
    { origin: "https://user@shop.example", vendors: [] },
    { origin: "https://shop.example", vendors: "PostHog" },
  ]) {
    await page.goto("about:blank");
    await page.goto(base + frag(bad));
    expect(await page.evaluate(() => location.hash)).toBe("");
    await page.fill("#token", token);
    await page.click("#login button");
    await expect(page.locator("#app")).toBeVisible();
    await expect(page.locator("[name=origin]")).not.toHaveValue("https://shop.example");
    await expect(page.locator("#suggestions")).toBeHidden();
    await page.evaluate(() => sessionStorage.clear());
  }
  await page.goto("about:blank");
  await page.goto(base + "/#scan=%E0%A4%A");
  expect(await page.evaluate(() => location.hash)).toBe("");
});

test("scan draft needs explicit selection and review, copies EN/FR without saving", async ({
  page,
}) => {
  const writes = [];
  page.on("request", (r) => {
    const api = new URL(r.url()).pathname.startsWith("/api/");
    if (api && (r.method() !== "GET" || /\/assistant$/.test(r.url())) && !/\/api\/auth\//.test(r.url()))
      writes.push(r.method() + " " + new URL(r.url()).pathname);
  });
  await page.goto(base + frag(handoff));
  await page.fill("#token", token);
  await page.click("#login button");
  await expectDraft(page);
  const draft = page.locator("#scanDraft");
  await expect(draft).toBeVisible();
  await expect(draft).not.toContainText("Not In Catalog");
  await expect(draft).not.toContainText("_ga");
  await expect(draft.locator("input[type=checkbox]:checked")).toHaveCount(0);
  await expect(page.locator("#scanDraftApply")).toBeDisabled();
  await expect(page.locator("#scanDraftAi")).toContainText("after you save");

  await draft.getByLabel(/^PostHog/).check();
  await expect(page.locator("#scanDraftPurposes")).toContainText("Analytics");
  await expect(page.locator("#scanDraftApply")).toBeDisabled();
  await page.selectOption("#scanDraftLang", "fr");
  await expect(page.locator("#scanDraftPreview")).toHaveValue(/PostHog — mesure les visites/);
  await expect(page.locator("#scanDraftPreview")).not.toHaveValue(/Google Analytics/);
  await page.selectOption("#scanDraftLang", "both");
  await expect(page.locator("#scanDraftPreview")).toHaveValue(/With your consent[\s\S]*Avec votre accord/);
  await page.check("#scanDraftReviewed");
  await page.click("#scanDraftApply");

  await expect(page.locator("[name=vendors]")).toHaveValue(/PostHog — measures visits[\s\S]*PostHog — mesure/);
  await expect(page.locator("[name=analytics]")).toBeChecked();
  await expect(page.locator("[name=marketing]")).not.toBeChecked();
  expect(writes).toEqual([]);
});
