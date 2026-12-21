import { test, expect } from "@playwright/test";
import { click } from "../server/check-actions.mjs";
import { choosePartial } from "../server/check-partial.mjs";

// Synthetic local fixtures only: every non-fixture request is aborted.
const origin = "https://cmp.test";
async function load(page, body) {
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.fulfill({ body: `<!doctype html><body>${body}`, contentType: "text/html" })
      : route.abort(),
  );
  await page.goto(origin + "/");
}

const hide = "this.closest('[data-root]').hidden=true";
const show = "document.querySelector('[data-root]').hidden=false";
// [name, banner(attrs, buttons), accept, reject, reopen launcher | null]
const fixtures = [
  ["onetrust", (b) => `<div id="onetrust-banner-sdk" data-root>We use cookies ${b}</div>`,
    '<button id="onetrust-accept-btn-handler">OK</button>', '<button id="onetrust-reject-all-handler">No</button>',
    '<button id="ot-sdk-btn" class="ot-sdk-show-settings">⚙</button>'],
  ["didomi", (b) => `<div id="didomi-notice" data-root>cookies ${b}</div>`,
    '<button id="didomi-notice-agree-button">OK</button>', '<button id="didomi-notice-disagree-button">No</button>',
    '<button class="didomi-popup-open">⚙</button>'],
  ["cookiebot", (b) => `<div id="CybotCookiebotDialog" data-root>cookies ${b}</div>`,
    '<button id="CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll">OK</button>', '<button id="CybotCookiebotDialogBodyButtonDecline">No</button>',
    '<div id="CookiebotWidget"><button class="CookiebotWidget-logo">⚙</button></div>'],
  ["axeptio", (b) => `<div id="axeptio_overlay" data-root>cookies ${b}</div>`,
    '<button id="axeptio_btn_acceptAll">OK</button>', '<button id="axeptio_btn_dismiss">No</button>',
    '<button id="axeptio_main_button">⚙</button>'],
  ["complianz", (b) => `<div class="cmplz-cookiebanner" data-root>cookies ${b}</div>`,
    '<button class="cmplz-accept">OK</button>', '<button class="cmplz-deny">No</button>',
    '<button class="cmplz-manage-consent">⚙</button>'],
  ["cookieyes", (b) => `<div class="cky-consent-container" data-root>cookies ${b}</div>`,
    '<button class="cky-btn-accept">OK</button>', '<button class="cky-btn-reject">No</button>',
    '<div class="cky-btn-revisit-wrapper"><button class="cky-btn-revisit">⚙</button></div>'],
  ["iubenda", (b) => `<div id="iubenda-cs-banner" data-root>cookies ${b}</div>`,
    '<button class="iubenda-cs-accept-btn">OK</button>', '<button class="iubenda-cs-reject-btn">No</button>',
    null],
];
const wire = (html, js) => html.replace("<button", `<button onclick="${js}"`);

for (const [name, banner, accept, reject, launcher] of fixtures) {
  test(`${name}: vendor reject/accept verified; reopen/withdraw when launcher is stable`, async ({ page }) => {
    const page1 = banner(wire(accept, hide) + wire(reject, hide));
    await load(page, page1);
    expect(await click(page, "reject")).toBe(true);
    await page.unroute("**/*");
    await load(page, page1);
    expect(await click(page, "accept")).toBe(true);
    if (launcher) {
      await page.evaluate(() => (document.body.insertAdjacentHTML("beforeend", "<span id=l></span>")));
      await page.locator("#l").evaluate((e, h) => (e.outerHTML = h), wire(launcher, show));
      expect(await click(page, "reopen")).toBe(true);
      expect(await click(page, "withdraw")).toBe(true);
    } else {
      expect(await click(page, "reopen")).toBe(false);
    }
    // A vendor button that never closes its banner proves nothing.
    await page.unroute("**/*");
    await load(page, banner(accept + reject));
    expect(await click(page, "reject")).toBe(false);
  });
}

test("vendor classes outside the vendor root, inside links or forms are refused", async ({ page }) => {
  for (const body of [
    '<div role="dialog">Checkout <button class="cky-btn-accept" onclick="window.hit=1">Buy</button></div>',
    '<button class="iubenda-cs-accept-btn" onclick="window.hit=1">Pay</button>',
    '<div id="iubenda-cs-banner">cookies <a href="#x"><button class="iubenda-cs-accept-btn" onclick="window.hit=1">OK</button></a></div>',
    '<div id="axeptio_overlay">cookies <form><button id="axeptio_btn_acceptAll" onclick="window.hit=1">OK</button></form></div>',
    '<div class="cky-consent-container">Verify your age cookies <button class="cky-btn-accept" onclick="window.hit=1">OK</button></div>',
  ]) {
    await page.setContent(body);
    expect(await click(page, "accept")).toBe(false);
    expect(await page.evaluate(() => window.hit)).toBeUndefined();
  }
});

test("usercentrics buttons inside the open shadow root are found and verified", async ({ page }) => {
  await page.setContent('<div id="usercentrics-root"></div>');
  await page.evaluate(() => {
    const root = document.querySelector("#usercentrics-root").attachShadow({ mode: "open" });
    root.innerHTML = `<div id="uc-center-container" role="dialog">cookies
      <button data-testid="uc-accept-all-button">OK</button>
      <button data-testid="uc-deny-all-button">No</button></div>`;
    for (const b of root.querySelectorAll("button"))
      b.onclick = () => (root.querySelector("#uc-center-container").hidden = true);
  });
  expect(await click(page, "reject")).toBe(true);
  // Same testids in an unrelated shadow host are ignored.
  await page.setContent('<div id="other"></div>');
  await page.evaluate(() => {
    const root = document.querySelector("#other").attachShadow({ mode: "open" });
    root.innerHTML = '<div id="uc-center-container">cookies <button data-testid="uc-deny-all-button">No</button></div>';
  });
  expect(await click(page, "reject")).toBe(false);
});

const ckyPrefs = (cookie) => `<div class="cky-consent-container">cookies
  <button class="cky-btn-customize" onclick="document.querySelector('.cky-preference-center').hidden=false">Customize</button></div>
  <div class="cky-preference-center" hidden>
    <input type="checkbox" id="ckySwitchanalytics"><input type="checkbox" id="ckySwitchadvertisement" checked>
    <button class="cky-btn-preferences" onclick="document.cookie='cookieyes-consent='+encodeURIComponent(${cookie});document.querySelectorAll('.cky-consent-container,.cky-preference-center').forEach(e=>e.hidden=true)">Save</button>
  </div>`;
const cmplzPrefs = (stats) => `<div class="cmplz-cookiebanner">cookies
  <button class="cmplz-view-preferences" onclick="document.querySelector('.cmplz-categories').hidden=false">Prefs</button>
  <div class="cmplz-categories" hidden>
    <input type="checkbox" class="cmplz-consent-checkbox cmplz-statistics"><input type="checkbox" class="cmplz-consent-checkbox cmplz-marketing" checked>
    <button class="cmplz-save-preferences" onclick="document.cookie='cmplz_statistics=${stats}';document.cookie='cmplz_marketing='+(this.parentElement.querySelector('.cmplz-marketing').checked?'allow':'deny');this.closest('.cmplz-cookiebanner').hidden=true">Save</button>
  </div></div>`;

test("analytics-only: CookieYes and Complianz verified through their consent cookie", async ({ page }) => {
  const okCky = `'analytics:'+(ckySwitchanalytics.checked?'yes':'no')+',advertisement:'+(ckySwitchadvertisement.checked?'yes':'no')`;
  for (const [body, want] of [
    [ckyPrefs(okCky), true],
    [ckyPrefs("'analytics:no,advertisement:no'"), false], // CMP ignored the choice
    [cmplzPrefs("allow"), true],
    [cmplzPrefs("deny"), false],
  ]) {
    await page.context().clearCookies();
    await page.unroute("**/*");
    await load(page, body);
    expect(await choosePartial(page)).toBe(want);
  }
  // Analytics-less or duplicated banners stay unobserved.
  await page.unroute("**/*");
  await load(page, ckyPrefs(okCky).replace('<input type="checkbox" id="ckySwitchanalytics">', ""));
  expect(await choosePartial(page)).toBe(false);
  await page.unroute("**/*");
  await load(page, cmplzPrefs("allow") + cmplzPrefs("allow"));
  expect(await choosePartial(page)).toBe(false);
});
