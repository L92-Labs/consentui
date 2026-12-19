import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";

let server, base;
test.beforeAll(async () => {
  server = local({
    WORKSPACE_KEY: randomBytes(32).toString("hex"),
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server.close());

test("Status distinguishes an outage from a failed check, retains theme and recovers", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(base + "/status.html");
  const state = page.locator("#state");
  const retry = page.getByRole("button", { name: "Check again" });
  await expect(state).toHaveText("Operational");
  await page.locator("#night").click();
  await page.reload();
  await expect(page.locator("#night")).toHaveAttribute("aria-pressed", "true");
  await expect(state).toHaveText("Operational");
  await page.route(
    "**/api/health",
    (r) => r.fulfill({ status: 503, json: { status: "unavailable" } }),
    { times: 1 },
  );
  await retry.click();
  await expect(state).toHaveText("Service unavailable");
  await page.route("**/api/health", (r) => r.abort(), { times: 1 });
  await retry.click();
  await expect(state).toHaveText("Status unknown");
  await retry.click();
  await expect(state).toHaveText("Operational");
  await expect(page.locator("#checked")).toHaveAttribute("datetime", /^\d{4}-/);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});

test("Notice choices stay equally prominent, keyboard accessible and within the viewport", async ({
  page,
}) => {
  await page.route(base + "/visitor", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/style.css"><body></body>',
    }),
  );
  await page.goto(base + "/visitor");
  for (const [width, theme, layout] of [
    [320, "dark", "panel"],
    [768, "light", "bar"],
    [1280, "dark", "bar"],
  ]) {
    await page.setViewportSize({ width, height: 620 });
    await page.evaluate(
      async ({ theme, layout }) => {
        window.notice?.destroy();
        const { mountConsent } = await import("/index.js");
        window.notice = mountConsent({
          policyVersion: "v1",
          locale: "en",
          theme,
          position: "center",
          brand: { font: "system", layout, radius: 12, accent: "#23573a" },
          vendors: "Analytics and replay",
          privacyUrl: "/privacy",
          purposes: ["analytics", "replay"],
          onChange: () => {},
        });
      },
      { theme, layout },
    );
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const [reject, accept] = await dialog
      .locator(".cu-actions button:nth-child(-n+2)")
      .evaluateAll((buttons) =>
        buttons.map((b) => {
          const style = getComputedStyle(b);
          return [
            b.offsetHeight,
            b.offsetWidth,
            style.backgroundColor,
            style.color,
            style.fontWeight,
          ];
        }),
      );
    expect(reject).toEqual(accept);
    expect(reject[0]).toBeGreaterThanOrEqual(44);
    await page.getByRole("button", { name: "Customize" }).click();
    const choice = dialog.getByRole("checkbox").first();
    await expect(choice).toBeFocused();
    await page.keyboard.press("Space");
    await expect(choice).toBeChecked();
    expect(
      await dialog.evaluate(
        (d) =>
          d.scrollWidth <= d.clientWidth &&
          d.getBoundingClientRect().bottom <= innerHeight,
      ),
    ).toBeTruthy();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Customize" })).toBeFocused();
  }
});

test("Passkeys recover from a failed request without signing the owner out", async ({
  page,
}) => {
  const env = {
    WORKSPACE_KEY: randomBytes(32).toString("hex"),
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  };
  const instance = local(env);
  await new Promise((resolve) => instance.listen(0, "127.0.0.1", resolve));
  try {
    env.PUBLIC_URL = "http://localhost:" + instance.address().port;
    await page.setViewportSize({ width: 360, height: 780 });
    await page.route("**/api/auth/passkeys", (route) => route.abort(), {
      times: 1,
    });
    await page.goto(env.PUBLIC_URL);
    await page.fill("#token", env.WORKSPACE_KEY);
    await page.click("#login button");
    const list = page.locator("#passkeyList");
    await expect(list).toContainText("Could not load passkeys");
    await expect(page.locator("#attach")).toBeHidden();
    await list.getByRole("button", { name: "Try again" }).click();
    await expect(list).toContainText("No passkeys yet");
    await expect(page.locator("#attach")).toBeVisible();
    await expect(page.locator("#revoke")).toBeVisible();
    await expect(page.locator("#logout")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
  } finally {
    instance.close();
  }
});

test("Editor keeps preview settings separate and locks the submitted revision until saved", async ({
  page,
}) => {
  const token = randomBytes(32).toString("hex");
  const instance = local({
    WORKSPACE_KEY: token,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((resolve) => instance.listen(0, "127.0.0.1", resolve));
  let finish;
  const held = new Promise((resolve) => {
    finish = resolve;
  });
  try {
    const origin = "http://127.0.0.1:" + instance.address().port;
    await page.goto(origin);
    await page.fill("#token", token);
    await page.click("#login button");
    await page.click("#projectsNav");
    const form = page.locator("#settings");
    await page.selectOption("#viewport", "375");
    await page.click("#appearance > summary");
    await page.getByLabel("Dark", { exact: true }).check();
    await page.getByLabel("Right", { exact: true }).check();
    await expect(page.locator("#gScreen")).toHaveAttribute(
      "data-theme",
      "dark",
    );
    await expect(page.locator("#gScreen")).toHaveAttribute(
      "data-position",
      "right",
    );
    for (const [field, value] of Object.entries({
      name: "First site",
      origin: "https://studio.example",
      vendors: "Site analytics",
      privacyUrl: "https://studio.example/privacy",
    }))
      await form.locator('[name="' + field + '"]').fill(value);
    await page.locator("#regional summary").click();
    await page.click("#example");
    await expect(page.locator("#ruleCount")).toHaveText("1");
    await page.route("**/api/projects", async (route) => {
      if (route.request().method() === "POST") await held;
      await route.continue();
    });
    await page.click("#save");
    await expect(form).toHaveAttribute("inert", "");
    await expect(form).toHaveAttribute("aria-busy", "true");
    finish();
    await expect(page.locator("#install")).toBeVisible();
    await expect(form).not.toHaveAttribute("inert", "");
    await page.locator('[data-tab="settings"]').click();
    await expect(page.getByLabel("Dark", { exact: true })).toBeChecked();
    await expect(page.getByLabel("Right", { exact: true })).toBeChecked();
    await page.selectOption("#viewport", "768");
    await expect(page.locator("#saveState")).toHaveText("Live · revision 1");
    await page.click("#chooseSite");
    await page.locator("#shortcuts").uncheck();
    await page.keyboard.press("Escape");
    await page.locator("#viewTitle").focus();
    await page.keyboard.press("1");
    await expect(page.locator("#projectsView")).toBeVisible();
    await page.click("#chooseSite");
    await page.locator("#shortcuts").check();
    await page.keyboard.press("Escape");
    await page.locator("#viewTitle").focus();
    await page.keyboard.press("1");
    await expect(page.locator("#overviewView")).toBeVisible();
  } finally {
    finish();
    instance.close();
  }
});
