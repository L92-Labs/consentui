import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { choosePartial } from "../server/check-partial.mjs";

const sdk = readFileSync("public/index.js");
const css = readFileSync("public/style.css");
const origin = "https://site.test";

// Fixtures only: every request is served locally or aborted, nothing goes live.
async function load(page, body) {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/index.js")
      return route.fulfill({ body: sdk, contentType: "text/javascript" });
    if (url.pathname === "/style.css")
      return route.fulfill({ body: css, contentType: "text/css" });
    if (url.pathname === "/")
      return route.fulfill({
        body: `<!doctype html><link rel="stylesheet" href="/style.css"><body>${body}`,
        contentType: "text/html",
      });
    return route.abort();
  });
  await page.goto(origin + "/");
}

function mount(options) {
  return `<script type="module">
    import { mountConsent } from "/index.js";
    window.states = [];
    mountConsent({
      policyVersion: "v1", vendors: "Example", privacyUrl: "/privacy",
      ...${JSON.stringify(options)},
      onChange(state, permissions) { states.push({ state, permissions }); },
    });
  </script>`;
}

const last = (page) => page.evaluate(() => window.states.at(-1));

test("ConsentUI: analytics only, everything else refused, policy link untouched", async ({ page }) => {
  await load(page, mount({ purposes: ["analytics", "replay", "preferences", "marketing"] }));
  expect(await choosePartial(page)).toBe(true);
  expect((await last(page)).state).toEqual({
    analytics: true,
    replay: false,
    preferences: false,
    marketing: false,
  });
  expect(page.url()).toBe(origin + "/");
  await expect(page.locator(".consentui > dialog")).not.toHaveAttribute("open", "");
});

test("ConsentUI: translated banner on a phone viewport takes the same path", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await load(page, mount({ locale: "fr", device: "phone", purposes: ["analytics", "marketing"] }));
  await expect(page.locator(".consentui")).toHaveAttribute("lang", "fr");
  expect(await choosePartial(page)).toBe(true);
  expect((await last(page)).state).toMatchObject({ analytics: true, marketing: false });
});

test("ConsentUI: analytics vendors granted, other vendors and transfers refused", async ({ page }) => {
  await load(
    page,
    mount({
      purposes: ["analytics", "marketing"],
      services: [
        { id: "ga4", purpose: "analytics", basis: "consent", destination: "US" },
        { id: "meta", purpose: "marketing", basis: "consent", destination: "US" },
      ],
    }),
  );
  expect(await choosePartial(page)).toBe(true);
  const { state, permissions } = await last(page);
  expect(state).toMatchObject({ analytics: true, marketing: false });
  expect(permissions).toEqual({ ga4: true, meta: false });
});

test("ConsentUI: no split, no analytics or an age claim all return false without saving", async ({ browser }) => {
  for (const options of [
    { purposes: ["analytics"] },
    { purposes: ["replay", "marketing"] },
    { purposes: ["analytics", "marketing"], minimumAge: 16 },
  ]) {
    const page = await browser.newPage();
    await load(page, mount(options));
    expect(await choosePartial(page)).toBe(false);
    expect(await page.evaluate(() => window.states.some((s) => s.state.analytics))).toBe(false);
    await page.close();
  }
});

test("ConsentUI: two banners are ambiguous", async ({ page }) => {
  await load(
    page,
    mount({ purposes: ["analytics", "marketing"] }) +
      mount({ purposes: ["analytics", "marketing"], storageKey: "second" }),
  );
  expect(await choosePartial(page)).toBe(false);
});

const cookiebot = (cats, { inForm = false } = {}) => `
  <div id="CybotCookiebotDialog">
    ${inForm ? "<form>" : ""}
    <input type="checkbox" id="CybotCookiebotDialogBodyLevelButtonNecessaryInline" checked disabled>
    ${cats
      .map((c) => `<label><input type="checkbox" id="CybotCookiebotDialogBodyLevelButton${c}Inline" checked> ${c}</label>`)
      .join("")}
    <button id="CybotCookiebotDialogBodyButtonDecline">Decline</button>
    <button id="CybotCookiebotDialogBodyLevelButtonLevelOptinAllowallSelection">Allow selection</button>
    <button id="CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll">Allow all</button>
    ${inForm ? "</form>" : ""}
  </div>
  <script>
    window.Cookiebot = { consent: {} };
    const box = (c) => document.getElementById("CybotCookiebotDialogBodyLevelButton" + c + "Inline");
    const close = (all) => {
      for (const c of ["Statistics", "Preferences", "Marketing"])
        Cookiebot.consent[c.toLowerCase()] = all || !!box(c)?.checked;
      document.getElementById("CybotCookiebotDialog").hidden = true;
    };
    document.getElementById("CybotCookiebotDialogBodyLevelButtonLevelOptinAllowallSelection").onclick = (e) => { e.preventDefault(); close(false); };
    document.getElementById("CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll").onclick = (e) => { e.preventDefault(); close(true); };
  </script>`;

test("Cookiebot: statistics only via its own selection controls", async ({ page }) => {
  await load(page, cookiebot(["Preferences", "Statistics", "Marketing"]));
  expect(await choosePartial(page)).toBe(true);
  expect(await page.evaluate(() => Cookiebot.consent)).toEqual({
    statistics: true,
    preferences: false,
    marketing: false,
  });
});

test("Cookiebot: missing statistics, no split or controls inside a form return false", async ({ browser }) => {
  for (const [cats, opts] of [
    [["Preferences", "Marketing"], {}],
    [["Statistics"], {}],
    [["Statistics", "Marketing"], { inForm: true }],
  ]) {
    const page = await browser.newPage();
    await load(page, cookiebot(cats, opts));
    expect(await choosePartial(page)).toBe(false);
    expect(await page.evaluate(() => Cookiebot.consent.statistics)).toBeUndefined();
    await page.close();
  }
});

test("Unknown banners are never clicked, even with tempting text", async ({ page }) => {
  await load(
    page,
    `<div class="cookie-banner">
       <a href="/elsewhere" id="link">Analytics only</a>
       <button id="b" onclick="window.clicked=true">Accept analytics only</button>
     </div>`,
  );
  const started = Date.now();
  expect(await choosePartial(page)).toBe(false);
  expect(Date.now() - started).toBeLessThan(10000);
  expect(await page.evaluate(() => window.clicked)).toBeUndefined();
  expect(page.url()).toBe(origin + "/");
});
