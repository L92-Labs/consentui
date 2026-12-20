import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";

// Optional AI guidance on Monitoring. Every /assistant response is a mocked
// fixture; no request leaves the local test server.
const token = randomBytes(32).toString("hex");
const auth = { Authorization: "Bearer " + token };
let server, base, shop, blog;
test.beforeAll(async ({ request }) => {
  server = local({
    WORKSPACE_KEY: token,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
  const make = async (name, origin) => {
    const res = await request.post(base + "/api/projects", {
      headers: auth,
      data: {
        name,
        origin,
        privacyUrl: origin + "/privacy",
        vendors: "Analytics only",
        locale: "auto",
        position: "left",
        theme: "auto",
        purposes: ["analytics"],
        expiresInDays: 90,
      },
    });
    expect(res.ok()).toBeTruthy();
    return res.json();
  };
  shop = await make("Shop", "https://shop.example");
  blog = await make("Blog", "https://blog.example");
});
test.afterAll(() => server.close());

const INJECT = '<img src=x onerror="window.__pwned=1">';
const AUDIT = { created: Date.now() - 60000, state: "review", checks: [] };
const INFO = {
  available: true,
  models: ["auto", "glm-5.3-flash", "claude-sonnet-5"],
  usage: { calls: 3, limit: 50, costUsd: 0.04 },
};

async function mock(page, { info = INFO, reply, audit = AUDIT, role } = {}) {
  const calls = [];
  await page.route(/\/api\/projects\/[^/]+\/status$/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    route.fulfill({ json: { ...json, audits: audit ? [audit] : [] } });
  });
  await page.route(/\/api\/projects\/([^/]+)\/assistant$/, async (route) => {
    const req = route.request();
    const id = new URL(req.url()).pathname.split("/")[3];
    const entry = {
      id,
      method: req.method(),
      body: req.method() === "POST" ? req.postDataJSON() : null,
    };
    calls.push(entry);
    if (req.method() === "GET") return route.fulfill({ json: info });
    const json = await (reply ? reply(entry) : null);
    return route.fulfill({
      json: json || {
        model: "glm-5.3-flash",
        summary: INJECT + " Analytics loaded before choice.",
        steps: ["Block Google Analytics until opt-in.", INJECT],
        usage: { calls: 4, limit: 50, costUsd: 0.05 },
      },
    });
  });
  if (role)
    await page.route(/\/api\/workspace$/, (route) =>
      route.fulfill({ json: { role } }),
    );
  return calls;
}
async function signIn(page) {
  await page.goto(base);
  await page.fill("#token", token);
  await page.click("#login button");
  await expect(page.locator("#app")).toBeVisible();
}
async function monitoring(page, name = "Shop") {
  await page.click("#projectsNav");
  await expect(page.locator("#projectsView")).toBeVisible();
  // The rail is collapsed at some widths: select through its button directly.
  await page.evaluate((n) => {
    const item = [...document.querySelectorAll("#projects .proj")].find((b) =>
      b.textContent.includes(n),
    );
    if (!item?.classList.contains("selected")) item.click();
  }, name);
  await page.click("#tabs [data-tab=monitor]");
  await expect(page.locator("#monitor")).toBeVisible();
}
const panel = (page) => page.locator("#assistant");

test("owner opts in, sends only feature/model/locale and a validated tracker", async ({
  page,
}) => {
  const calls = await mock(page);
  await signIn(page);
  await monitoring(page);
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toContainText("L92 Labs AI Smart Router");
  // Nothing is requested before the explicit disclosure + use button.
  expect(calls).toHaveLength(0);
  await panel(page).locator("summary").click();
  await expect(panel(page)).toContainText(
    "No visitor records, receipts or keys",
  );
  expect(calls).toHaveLength(0);
  await panel(page).getByRole("button", { name: "Use AI guidance" }).click();
  await expect(panel(page).locator("select[name=model] option")).toHaveText([
    "Auto",
    "glm-5.3-flash",
    "claude-sonnet-5",
  ]);
  await expect(panel(page).locator(".ai-usage")).toHaveText(
    "3 of 50 requests used · $0.04 this period",
  );
  expect(calls).toEqual([{ id: shop.id, method: "GET", body: null }]);

  // Tracker field only for classify; URLs/tokens/IPs are refused locally.
  const tracker = panel(page).locator("input[name=tracker]");
  await expect(tracker).toBeHidden();
  await panel(page).locator("select[name=feature]").selectOption("classify");
  await expect(tracker).toBeVisible();
  for (const bad of [
    "https://cdn.vendor.com/pixel.js",
    "cdn.vendor.com/path",
    "user:pw@cdn.vendor.com",
    "cdn.vendor.com:8080",
    "10.0.0.1",
    "localhost",
    "a1b2c3d4e5f6a7b8c9d0.vendor.com",
    "uid-1234567.vendor.com",
    "tracker.internal",
  ]) {
    await tracker.fill(bad);
    await panel(page).getByRole("button", { name: "Ask for guidance" }).click();
    await expect(panel(page).locator(".ai-state")).toContainText(
      "bare public hostname",
    );
    await expect(tracker).toHaveAttribute("aria-invalid", "true");
  }
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);

  await tracker.fill(" CDN.Tracker-Vendor.com ");
  await panel(page).locator("select[name=model]").selectOption("glm-5.3-flash");
  await panel(page).locator("select[name=locale]").selectOption("zh-TW");
  await panel(page).getByRole("button", { name: "Ask for guidance" }).click();
  const output = panel(page).locator(".ai-output");
  await expect(output).toBeVisible();
  expect(calls.at(-1)).toEqual({
    id: shop.id,
    method: "POST",
    body: {
      feature: "classify",
      model: "glm-5.3-flash",
      locale: "zh-TW",
      tracker: "cdn.tracker-vendor.com",
    },
  });
  // Model text is inert: rendered via textContent, never as markup.
  await expect(output.locator(".ai-summary")).toContainText("<img src=x");
  await expect(output.locator("img")).toHaveCount(0);
  await expect(output.locator(".ai-steps li")).toHaveCount(2);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  await expect(output).toContainText("Advisory");
  await expect(panel(page).locator(".ai-state")).toContainText(
    "Nothing was changed or published",
  );
  await expect(panel(page).locator(".ai-usage")).toHaveText(
    "4 of 50 requests used · $0.05 this period",
  );

  // Other features never carry a tracker; default model is auto.
  await panel(page).locator("select[name=feature]").selectOption("executive");
  await expect(output).toBeHidden();
  await panel(page).locator("select[name=model]").selectOption("auto");
  await panel(page).getByRole("button", { name: "Ask for guidance" }).click();
  await expect(output).toBeVisible();
  expect(calls.at(-1).body).toEqual({
    feature: "executive",
    model: "auto",
    locale: "zh-TW",
  });
});

test("project switch clears output and drops in-flight answers", async ({
  page,
}) => {
  let release;
  const gate = new Promise((r) => (release = r));
  const calls = await mock(page, {
    reply: async () => {
      await gate;
      return {
        model: "auto",
        summary: "Stale answer for Shop",
        steps: [],
        usage: { calls: 1, limit: 50, costUsd: null },
      };
    },
  });
  await signIn(page);
  await monitoring(page, "Shop");
  await panel(page).locator("summary").click();
  await panel(page).getByRole("button", { name: "Use AI guidance" }).click();
  await panel(page).getByRole("button", { name: "Ask for guidance" }).click();
  await expect.poll(() => calls.some((c) => c.method === "POST")).toBe(true);
  await monitoring(page, "Blog");
  release();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).locator("details")).not.toHaveAttribute("open", "");
  await page.waitForTimeout(300);
  await expect(panel(page)).not.toContainText("Stale answer");
  await expect(panel(page).locator(".ai-output")).toBeHidden();
  // Next GET targets the newly selected project only.
  await panel(page).locator("summary").click();
  await panel(page).getByRole("button", { name: "Use AI guidance" }).click();
  await expect(panel(page).locator("form")).toBeVisible();
  expect(calls.at(-1)).toEqual({ id: blog.id, method: "GET", body: null });
});

test("unavailable router and missing audit keep the ask button disabled", async ({
  page,
}) => {
  await mock(page, {
    info: {
      available: false,
      models: [],
      usage: { calls: 0, limit: 0, costUsd: null },
    },
  });
  await signIn(page);
  await monitoring(page);
  await panel(page).locator("summary").click();
  await panel(page).getByRole("button", { name: "Use AI guidance" }).click();
  await expect(panel(page).locator(".ai-state")).toContainText("not available");
  await expect(
    panel(page).getByRole("button", { name: "Ask for guidance" }),
  ).toBeDisabled();
  await page.unrouteAll({ behavior: "ignoreErrors" });

  const second = await mock(page, { audit: null });
  await signIn(page);
  await monitoring(page);
  await panel(page).locator("summary").click();
  await panel(page).getByRole("button", { name: "Use AI guidance" }).click();
  await expect(panel(page).locator(".ai-state")).toContainText(
    "Run a browser check first",
  );
  await expect(
    panel(page).getByRole("button", { name: "Ask for guidance" }),
  ).toBeDisabled();
  expect(second.filter((c) => c.method === "POST")).toHaveLength(0);
});

test("viewers and sample projects never see the AI panel", async ({ page }) => {
  const calls = await mock(page, { role: "viewer" });
  await signIn(page);
  await monitoring(page);
  await expect(panel(page)).toBeHidden();

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.goto(base);
  await page.click("#sample");
  await expect(page.locator("#app")).toBeVisible();
  await expect(panel(page)).toBeHidden();
  expect(calls).toHaveLength(0);
});

test("owner switches providers explicitly even when model IDs overlap", async ({
  page,
}) => {
  const providers = ["l92", "openai", "anthropic", "openrouter"].map((id) => ({
    id,
    name: id,
    models: ["shared", id + "-only"],
  }));
  const calls = await mock(page, {
    info: { ...INFO, defaultProvider: "l92", providers },
  });
  await signIn(page);
  await monitoring(page);
  const root = panel(page);
  await root.locator("summary").click();
  await root.getByRole("button", { name: "Use AI guidance" }).click();
  const provider = root.locator("select[name=provider]");
  await expect(provider).toHaveValue("l92");
  await provider.selectOption("openrouter");
  await expect(root.locator("select[name=model] option")).toHaveText([
    "Provider default",
    "shared",
    "openrouter-only",
  ]);
  await root.locator("select[name=model]").selectOption("shared");
  await root.getByRole("button", { name: "Ask for guidance" }).click();
  await expect(root.locator(".ai-output")).toBeVisible();
  expect(calls.at(-1).body).toMatchObject({
    provider: "openrouter",
    model: "shared",
  });
  await provider.selectOption("openai");
  await expect(root.locator(".ai-output")).toBeHidden();
  await expect(root.locator("select[name=model]")).toHaveValue("auto");
});

test("a refreshed audit invalidates pending guidance without dropping discovery or a newer answer", async ({
  page,
}) => {
  await page.goto(base);
  const result = await page.evaluate(async (info) => {
    const { mountAssistant } = await import("/assistant.js");
    const root = document.createElement("section");
    document.body.append(root);
    const replies = [];
    const assistant = mountAssistant({
      root,
      api: () => new Promise((resolve) => replies.push(resolve)),
    });
    assistant.reset({ id: "shop" }, true);
    const discovery = root.querySelector(".ai-start").onclick();
    assistant.audit("shop", { created: 1 });
    replies.shift()(info);
    await discovery;
    const form = root.querySelector("form");
    const submit = form.querySelector("button[type=submit]");
    const ask = () => form.onsubmit(new Event("submit"));
    const first = ask();
    assistant.audit("shop", { created: 1 });
    const unchanged =
      submit.disabled && root.textContent.includes("Preparing guidance");
    assistant.audit("shop", { created: 2 });
    const ready = !submit.disabled && !form.hidden;
    const old = replies.shift();
    if (ready) {
      const second = ask();
      replies.shift()({ summary: "New guidance", steps: [] });
      await second;
    }
    old({ summary: "Stale guidance", steps: [] });
    await first;
    const answer = root.querySelector(".ai-output").textContent;
    const third = ask();
    assistant.audit("shop", null);
    replies.shift()({ summary: "Removed audit", steps: [] });
    await third;
    return {
      unchanged,
      ready,
      answer,
      removed: submit.disabled && root.querySelector(".ai-output").hidden,
    };
  }, INFO);
  expect(result).toMatchObject({ unchanged: true, ready: true, removed: true });
  expect(result.answer).toContain("New guidance");
  expect(result.answer).not.toContain("Stale guidance");
});

test("guidance freezes every request field until settlement and clears obsolete results on edits", async ({
  page,
}) => {
  await page.goto(base);
  const states = await page.evaluate(async (info) => {
    const { mountAssistant } = await import("/assistant.js");
    const root = document.createElement("section");
    document.body.append(root);
    let finish;
    const assistant = mountAssistant({
      root,
      api: (_, method) =>
        method === "POST"
          ? new Promise((resolve) => {
              finish = resolve;
            })
          : Promise.resolve(info),
    });
    assistant.reset({ id: "shop" }, true);
    assistant.audit("shop", { created: 1 });
    await root.querySelector(".ai-start").onclick();
    const form = root.querySelector("form");
    const fields = [...form.querySelectorAll("select,input")];
    const edit = (name, value) => {
      const field = form.elements.namedItem(name);
      field.value = value;
      field.dispatchEvent(
        new Event(name === "tracker" ? "input" : "change", { bubbles: true }),
      );
    };
    edit("feature", "classify");
    edit("tracker", "first.vendor.com");
    const states = [];
    for (const [name, value] of [
      ["tracker", "next.vendor.com"],
      ["locale", "fr"],
      ["model", "glm-5.3-flash"],
      ["feature", "explain"],
    ]) {
      const request = form.onsubmit(new Event("submit"));
      const locked = fields
        .filter((f) => f.disabled)
        .map((f) => f.name)
        .sort();
      finish({ summary: "Previous answer", steps: [] });
      await request;
      const output = root.querySelector(".ai-output");
      const restored = fields.every((f) => !f.disabled) && !output.hidden;
      edit(name, value);
      states.push({
        locked,
        restored,
        cleared: output.hidden && !root.textContent.includes("Previous answer"),
      });
    }
    return states;
  }, INFO);
  for (const state of states)
    expect(state).toEqual({
      locked: ["feature", "locale", "model", "provider", "tracker"],
      restored: true,
      cleared: true,
    });
});
