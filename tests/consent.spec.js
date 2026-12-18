import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";
import { readFileSync } from "node:fs";

const bundle = buildSync({
  stdin: {
    contents: `
    import React from 'react'
    import {createRoot} from 'react-dom/client'
    import {ConsentUI} from 'consentui/react'
    import {integrations} from 'consentui'
    window.calls = []
    const onChange = integrations(['ga4','posthog','replay'].map(name => ({
      purpose: name === 'replay' ? 'replay' : 'analytics',
      start(signal) {
        calls.push(name)
        fetch('/' + name, {signal}).catch(() => {})
        signal.addEventListener('abort', () => calls.push('-' + name))
      }
    })))
    const root = createRoot(document.getElementById('root'))
    root.render(React.createElement(ConsentUI, {
      vendors:'PostHog, Google Analytics', privacyUrl:'/privacy',
      ...(location.search==='?guard'?{minimumAge:18,volatile:true,services:[{id:'ga4',purpose:'analytics',basis:'consent',destination:'US'}]}:{}),
      policyVersion: 'v1', locale: location.search === '?fr' ? 'fr' : 'en', onChange
    }))
    window.dispose = () => root.unmount()
  `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  define: { "process.env.NODE_ENV": '"production"' },
}).outputFiles[0].text;
const origin = "https://demo.test/";
const css = readFileSync("dist/style.css", "utf8");
const button = (page, name) => page.getByRole("button", { name, exact: true });
const calls = (page) => page.evaluate(() => window.calls);

test.beforeEach(async ({ context }) => {
  await context.route("**/*", (route) =>
    route.request().isNavigationRequest()
      ? route.fulfill({
          contentType: "text/html",
          body: `<style>${css}</style><div id="root"></div><script>${bundle}</script>`,
        })
      : route.fulfill({ body: "" }),
  );
});

test("reject persists without provider requests", async ({ page }) => {
  const requests = [];
  page.on("request", (req) => {
    if (!req.isNavigationRequest()) requests.push(req.url());
  });
  await page.goto(origin);
  await button(page, "Reject all").click();
  await page.reload();
  await expect(button(page, "Privacy settings")).toBeVisible();
  expect(requests).toEqual([]);
  expect(await calls(page)).toEqual([]);
});

test("analytics only, add replay, withdraw everywhere", async ({
  page,
  context,
}) => {
  await page.goto(origin);
  await button(page, "Customize").click();
  await page.getByLabel(/Analytics —/).check();
  await button(page, "Save choices").click();
  expect(await calls(page)).toEqual(["ga4", "posthog"]);
  const tab = await context.newPage();
  await tab.goto(origin);
  await expect.poll(() => calls(tab)).toEqual(["ga4", "posthog"]);
  await button(page, "Privacy settings").click();
  await button(page, "Accept all").click();
  await expect.poll(() => calls(tab)).toEqual(["ga4", "posthog", "replay"]);
  await button(page, "Privacy settings").click();
  await button(page, "Reject all").click();
  for (const p of [tab, page])
    await expect
      .poll(() => calls(p))
      .toEqual(["ga4", "posthog", "replay", "-ga4", "-posthog", "-replay"]);
});

for (const [label, value] of Object.entries({
  malformed: "{",
  wrongVersion: { version: "old" },
  expired: { time: 1 },
  invalid: { analytics: "true" },
}))
  test(label + " fails closed", async ({ page }) => {
    await page.addInitScript(
      (v) =>
        localStorage.setItem(
          "consentui",
          typeof v === "string"
            ? v
            : JSON.stringify({
                version: "v1",
                scope: "analytics,replay",
                preferences: false,
                marketing: false,
                time: Date.now(),
                analytics: true,
                replay: true,
                ...v,
              }),
        ),
      value,
    );
    await page.goto(origin);
    await expect(button(page, "Reject all")).toBeVisible();
    expect(await calls(page)).toEqual([]);
  });

test("blocked storage, French mobile and unmount cleanup", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw Error();
      },
    }),
  );
  await page.goto(origin + "?fr");
  await button(page, "Tout accepter").click();
  expect(await calls(page)).toHaveLength(3);
  await page.evaluate(() => window.dispose());
  expect(await calls(page)).toHaveLength(6);
  await page.reload();
  await expect(button(page, "Tout refuser")).toBeVisible();
});

test("withdrawal during PostHog import cancels init, GA4 disables and clears", async ({
  page,
}) => {
  await page.goto(origin);
  await page.addScriptTag({
    type: "module",
    content: buildSync({
      entryPoints: ["dist/analytics.js"],
      bundle: true,
      write: false,
      format: "iife",
      globalName: "adapter",
      footer: { js: "window.adapter = adapter" },
    }).outputFiles[0].text,
  });
  await page.waitForFunction(() => !!window.adapter);
  const result = await page.evaluate(async () => {
    const log = [];
    const set = window.adapter.analyticsConsent({
      ga4: {
        measurementId: "G-DEMO",
        start: () => log.push("ga"),
        clear: () => log.push("clear"),
      },
      posthog: async () => () => {
        log.push("init");
        return {
          opt_in_capturing: () => log.push("in"),
          opt_out_capturing: () => log.push("out"),
          startSessionRecording: () => log.push("record"),
          stopSessionRecording: () => log.push("stop"),
        };
      },
      onError: (error) => {
        throw error;
      },
    });
    set({ analytics: true, replay: true });
    set({ analytics: false, replay: false });
    await Promise.resolve();
    set({ analytics: true, replay: false });
    await Promise.resolve();
    set({ analytics: true, replay: true });
    set({ analytics: false, replay: true });
    return [log, window["ga-disable-G-DEMO"]];
  });
  expect(result).toEqual([
    ["ga", "clear", "ga", "init", "in", "record", "clear", "stop", "out"],
    true,
  ]);
});

test("restoring a cached page rechecks permissions", async ({ page }) => {
  await page.goto(origin);
  await button(page, "Accept all").click();
  await page.evaluate(() => {
    localStorage.removeItem("consentui");
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    );
  });
  await expect(button(page, "Reject all")).toBeVisible();
  expect(await calls(page)).toEqual([
    "ga4",
    "posthog",
    "replay",
    "-ga4",
    "-posthog",
    "-replay",
  ]);
});
test("React retains service guards and volatile mode", async ({ page }) => {
  await page.goto(origin + "?guard");
  await button(page, "Accept all").click();
  await expect(page.locator('[name="ageConfirmed"]')).toBeVisible();
  await expect(page.locator('[name="transfer-ga4"]')).not.toBeChecked();
  await button(page, "Save choices").click();
  expect(await calls(page)).toEqual([]);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});
