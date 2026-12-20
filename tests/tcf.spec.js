import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { TCString } from "@iabtcf/core";
import { local } from "../server/local.mjs";
import { randomBytes } from "node:crypto";
let base, server;
test.beforeAll(async () => {
  server = local({
    WORKSPACE_KEY: randomBytes(32).toString("hex"),
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server.close());
test("TCF lab keeps preview local and default build refuses live signals", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/tcf-lab.html");
  await expect(
    page.evaluate(async () => (await import("/tcf.js")).mountTCF({})),
  ).rejects.toThrow(/assigned CMP ID/);
  await page.click("#tryTCF");
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 640 });
    await expect(page.locator(".tcf-dialog")).toBeVisible();
    expect(
      await page
        .locator(".tcf-dialog")
        .evaluate((d) => d.clientWidth >= d.scrollWidth),
    ).toBe(true);
  }
  await page.getByText("Manage choices").click();
  await page.locator('[name="purposeConsents"]').check();
  await page.locator('[name="vendorConsents"]').first().check();
  await page.getByText("Save choices").click();
  await expect(page.locator("#result")).toContainText("Partners allowed · 1");
  await page.click(".tcf-open");
  await page.getByText("Reject all").click();
  await expect(page.locator("#result")).toContainText("Partners allowed · 0");
  expect(errors).toEqual([]);
  expect(
    await page.evaluate(() => [typeof window.__tcfapi, localStorage.length]),
  ).toEqual(["undefined", 0]);
});
test("isolated TCF operator build emits service-specific choices and handles withdrawal", async ({
  page,
}) => {
  const bundle = await build({
    entryPoints: ["tcf/browser.js"],
    bundle: true,
    format: "esm",
    write: false,
    define: { __ASSIGNED_CMP_ID__: "4095" },
  });
  await page.route("**/test-module.js", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: bundle.outputFiles[0].text,
    }),
  );
  async function start(revision = "1") {
    await page.goto(base + "/tcf-lab.html");
    await page.addScriptTag({ url: base + "/tcf-stub.js" });
    await page.evaluate(async (revision) => {
      const { example } = await import("/tcf-lab.js");
      example.lastUpdated = new Date().toISOString();
      window.events = [];
      window.__tcfapi("addEventListener", 2, (d, ok) => {
        if (ok) window.events.push(d);
      });
      await (
        await import("/test-module.js")
      ).mountTCF({ list: example, vendorIds: [1], country: "FR", revision });
    }, revision);
  }
  const last = () => page.evaluate(() => window.events.at(-1));
  await start();
  expect((await last()).eventStatus).toBe("cmpuishown");
  await page.getByText("Accept all").click();
  const record = await last();
  expect(record.eventStatus).toBe("useractioncomplete");
  const signals = await page.evaluate(async () => {
    const { watchVendor } = await import("/partner.js");
    const original = window.__tcfapi;
    const events = [];
    const allowed = window.events.at(-1);
    let handle;
    window.__tcfapi = (command, version, cb, id) => {
      if (command === "addEventListener") handle = cb;
      else {
        events.push("removed");
        cb(true);
      }
    };
    const stop = watchVendor({
      vendorId: 1,
      purposes: [1],
      onChange: (value) => events.push(value),
    });
    handle(allowed, true);
    handle({ ...allowed, tcString: "invalid" }, true);
    handle({ ...allowed, publisher: { restrictions: { 1: { 1: 0 } } } }, true);
    handle({ ...allowed, gdprApplies: false }, true);
    handle({ ...allowed, eventStatus: "cmpuishown" }, true);
    handle(allowed, true);
    handle({ ...allowed, vendor: { consents: { 1: false } } }, true);
    stop();
    window.__tcfapi = original;
    return events;
  });
  expect(signals).toEqual([false, true, false, true, false, "removed"]);
  const decoded = TCString.decode(record.tcString);
  expect(decoded.isServiceSpecific).toBe(true);
  expect(decoded.policyVersion).toBe(5);
  expect(decoded.vendorsDisclosed.has(1)).toBe(true);
  expect(decoded.vendorsDisclosed.has(2)).toBe(false);
  expect(decoded.purposeConsents.has(1)).toBe(true);
  expect(decoded.vendorConsents.has(1)).toBe(true);
  await start();
  expect((await last()).eventStatus).toBe("tcloaded");
  await page.click(".tcf-open");
  await page.getByText("Reject all").click();
  const denied = TCString.decode((await last()).tcString);
  expect(
    denied.vendorConsents.size +
      denied.vendorLegitimateInterests.size +
      denied.purposeConsents.size +
      denied.purposeLegitimateInterests.size,
  ).toBe(0);
  expect(denied.vendorsDisclosed.has(1)).toBe(true);
  await start();
  expect((await last()).eventStatus).toBe("tcloaded");
  expect(TCString.decode((await last()).tcString).vendorConsents.size).toBe(0);
  await start("2");
  expect((await last()).eventStatus).toBe("cmpuishown");
  const ping = await page.evaluate(
    () => new Promise((resolve) => window.__tcfapi("ping", 2, resolve)),
  );
  expect(ping).toMatchObject({
    cmpLoaded: true,
    cmpStatus: "loaded",
    tcfPolicyVersion: 5,
  });
  const before = await page.evaluate(() => window.events.length);
  expect(
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          window.__tcfapi(
            "removeEventListener",
            2,
            resolve,
            window.events.at(-1).listenerId,
          ),
        ),
    ),
  ).toBe(true);
  await page.getByText("Reject all").click();
  expect(await page.evaluate(() => window.events.length)).toBe(before);
});
