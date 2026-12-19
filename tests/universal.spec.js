import { test, expect } from "@playwright/test";
import { local } from "../server/local.mjs";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
const key = randomBytes(32).toString("hex");
const headers = { Authorization: "Bearer " + key };
const start = async (s) => {
  await new Promise((resolve) => s.listen(0, "127.0.0.1", resolve));
  return "http://127.0.0.1:" + s.address().port;
};
test("One script, age check, independent transfers, privacy history and ephemeral preview", async ({
  page,
  request,
}) => {
  const api = local({
    WORKSPACE_KEY: key,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
    TRUST_REGION_HEADER: "true",
  });
  const base = await start(api);
  let id;
  const site = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(
      `<section data-consentui-center></section><script defer src="${base}/consent.js" data-project="${id}" data-tags="%7B%22ga4%22%3A%22G-123456%22%7D"></script>`,
    );
  });
  const origin = await start(site);
  try {
    const projects = base + "/api/projects";
    const config = {
      origin,
      name: "Example",
      privacyUrl: origin + "/policy",
      vendors: "Quality",
      locale: "en",
      theme: "auto",
      position: "left",
      purposes: ["analytics"],
      expiresInDays: 30,
      minimumAge: 16,
      experiment: true,
      reportCountry: true,
      services: [{ id: "ga4", basis: "consent", destination: "US" }],
      privacyEmail: "privacy@example.org",
      copy: { en: { title: "Example notice", intro: "Measure usage?" } },
    };
    const create = await request.post(projects, { headers, data: config });
    expect(create.ok()).toBeTruthy();
    id = (await create.json()).id;
    let requests = 0;
    await page.route("https://www.googletagmanager.com/**", (route) => {
      requests++;
      return route.fulfill({ body: "", contentType: "text/javascript" });
    });
    await page.goto(origin);
    await expect(page.getByText("Example notice")).toBeVisible();
    const draft = page.getByRole("textbox", { name: "Request details" });
    await draft.fill("Please send a copy");
    await page.getByText("Accept all", { exact: true }).click();
    await page.getByText("Save choices").click();
    await expect(page.getByText("Download receipt")).toHaveCount(1);
    await expect(draft).toHaveValue("Please send a copy");
    expect(
      await page.evaluate(
        async () => (await window.ConsentUI.ready).getChoice().analytics,
      ),
    ).toBe(false);
    await page.getByText("Manage privacy settings").click();
    for (const n of ["analytics", "ageConfirmed", "vendor-ga4"])
      await page.check('[name="' + n + '"]');
    await page.getByText("Save choices").click();
    await expect(page.getByText("Download receipt")).toHaveCount(2);
    expect(requests).toBe(0);
    await page.getByText("Manage privacy settings").click();
    for (const n of ["vendor-ga4", "transfer-ga4"])
      await page.check('[name="' + n + '"]');
    await page.getByText("Save choices").click();
    await expect.poll(() => requests).toBe(1);
    await expect(page.getByText("Download receipt")).toHaveCount(3);
    const dl = page.waitForEvent("download");
    await page.getByText("Download receipt").first().click();
    expect((await dl).suggestedFilename()).toContain("receipt");
    const list = async () =>
      (
        await request.get(projects + "/" + id + "/receipts", { headers })
      ).json();
    const rows = await list();
    expect(rows.every((r) => r.valid)).toBeTruthy();
    const signed = JSON.parse(rows[0].payload);
    expect(signed).toMatchObject({
      ageConfirmed: true,
      permissions: { ga4: true },
      transfers: { ga4: true },
    });
    expect(["bar", "panel"]).toContain(signed.variant);
    expect(
      (
        await request.post(base + "/api/public/" + id, {
          headers: { origin },
          data: { ...signed, transfers: { ga4: false } },
        })
      ).status(),
    ).toBe(400);
    await page.goto(origin + "/other#consentui-preview=" + id);
    await page.getByText("Reject all").click();
    expect(requests).toBe(1);
    expect((await list()).length).toBe(3);
    await page.goto(origin);
    await expect.poll(() => requests).toBe(2);
    await expect(page.getByText("Download receipt")).toHaveCount(3);
    const report = await (
      await request.get(projects + "/" + id + "/status", { headers })
    ).json();
    expect(report.insights.decisions).toEqual({ granted: 2, denied: 1 });
  } finally {
    site.close();
    api.close();
  }
});
test("Studio reorder, dark mode and constrained preview remain keyboard accessible", async ({
  page,
}) => {
  const api = local({
    WORKSPACE_KEY: key,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  try {
    await page.goto(await start(api));
    await page.click("#sample");
    await page.click("#night");
    await page.getByLabel("Move replay up").press("Enter");
    await expect(page.locator("#purposes input").first()).toHaveAttribute(
      "name",
      "replay",
    );
    await expect(page.locator("#purposes input").first()).toBeFocused();
    await page.selectOption("#viewport", "375");
    await page.click("#preview");
    expect(
      (await page.locator(".screen dialog").boundingBox()).width,
    ).toBeLessThanOrEqual(375);
    const actions = page.locator(".screen .cu-actions button");
    expect((await actions.nth(1).boundingBox()).y).toBeGreaterThan(
      (await actions.first().boundingBox()).y,
    );
    await page.getByRole("button", { name: "Customize", exact: true }).click();
    await expect(page.locator(".cu-fields input").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Customize", exact: true }),
    ).toBeFocused();
  } finally {
    api.close();
  }
});
test("Cookie inventory recognizes metadata and ignores consent fields", async () => {
  const { inventory } = await import("../public/import.js");
  const { vendors } = await import("../dist/index.js");
  for (const data of [
    { Cookies: [{ Name: "_ga_abc", accepted: true }] },
    {
      DomainData: {
        Groups: [
          { Cookies: [{ Name: "other", Host: ".google-analytics.com" }] },
        ],
      },
    },
  ]) {
    const result = inventory(data, "https://example.org", vendors);
    expect(result.suggestions.vendors.map((v) => v.name)).toContain(
      "Google Analytics",
    );
    expect(JSON.stringify(result)).not.toContain("accepted");
  }
});
test("Analytics adapter withdraws vendors independently", async ({ page }) => {
  await page.setContent("<body></body>");
  const results = await page.evaluate(
    async (source) => {
      const { analyticsConsent } = await import(
        URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
      );
      const log = [];
      const update = analyticsConsent({
        ga4: {
          measurementId: "G-TEST",
          start: () => log.push("ga"),
          clear: () => log.push("clear"),
        },
        posthog: async () => () => ({
          opt_in_capturing: () => log.push("ph"),
          opt_out_capturing: () => log.push("out"),
        }),
        onError: (err) => {
          throw err;
        },
      });
      const choice = { analytics: true, replay: false };
      update(choice, { ga4: false, posthog: true });
      await Promise.resolve();
      update(choice, { ga4: true, posthog: false });
      return log;
    },
    await (
      await import("node:fs/promises")
    ).readFile("dist/analytics.js", "utf8"),
  );
  expect(results).toEqual(["clear", "ph", "ga", "out"]);
});
test("Apex and sibling sites propagate only withdrawal, including vendor-only changes", async ({
  context,
}) => {
  const id = crypto.randomUUID();
  const config = {
    locale: "en",
    vendors: "GA4",
    privacyUrl: "/policy",
    policyVersion: "1",
    purposes: ["analytics"],
    services: [{ id: "ga4", purpose: "analytics", basis: "consent" }],
  };
  await context.route("https://**.example.test/**", respond);
  await context.route("https://example.test/**", respond);
  async function respond(route) {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (path.startsWith("/api/public/"))
      return route.fulfill({
        json:
          req.method() === "POST"
            ? { payload: JSON.stringify({ project: id, choice: {} }) }
            : config,
      });
    if (path.endsWith(".js") || path.endsWith(".css"))
      return route.fulfill({ path: "public" + path });
    return route.fulfill({
      contentType: "text/html",
      body: `<script src="/consent.js" data-project="${id}" data-share-domain="example.test" defer></script>`,
    });
  }
  const a = await context.newPage(),
    b = await context.newPage();
  await a.goto("https://example.test");
  await b.goto("https://app.example.test");
  const accept = (p) =>
    p.evaluate(async () => (await window.ConsentUI.ready).acceptAll());
  const revoke = (p) =>
    p.evaluate(async () =>
      (await window.ConsentUI.ready).save(
        { analytics: true },
        { permissions: { ga4: false } },
      ),
    );
  const allowed = (p) =>
    p.evaluate(async () => {
      window.dispatchEvent(new Event("focus"));
      return (await window.ConsentUI.ready).getChoice().analytics;
    });
  await accept(a);
  expect(await allowed(b)).toBe(false);
  await revoke(b);
  await a.reload();
  expect(await allowed(a)).toBe(false);
  await accept(a);
  expect(await allowed(a)).toBe(true);
  await revoke(b);
  expect(await allowed(a)).toBe(false);
});
