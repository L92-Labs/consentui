import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { deepAction } from "../server/check-extra.mjs";

const origin = "https://deep.test/";
const sdk = readFileSync("public/index.js");

async function load(page, body) {
  await page.route("**/*", (route) => {
    if (route.request().url() === origin) return route.fulfill({ contentType: "text/html; charset=utf-8", body });
    if (route.request().url() === origin + "sdk.js") return route.fulfill({ contentType: "text/javascript", body: sdk });
    return route.abort();
  });
  await page.goto(origin);
}

const consentui = `<!doctype html><script type=module>
  import { mountConsent } from "/sdk.js";
  window.choices = [];
  mountConsent({ policyVersion: "test", vendors: "Example", privacyUrl: "/privacy",
    storageKey: "custom-key", purposes: ["analytics","replay","preferences","marketing"],
    onChange() {}, onDecision: ({choice}) => choices.push(choice) });
</script>`;

const cb = "CybotCookiebotDialog";
const cbButton = cb + "BodyLevelButton";
const cookiebot = `<!doctype html>
  <div id="${cb}">
    ${["Statistics", "Preferences", "Marketing"].map((key) => `<input type="checkbox" id="${cbButton}${key}Inline">`).join("")}
    <button id="${cb}BodyButtonDecline">Decline</button>
    <button id="${cbButton}LevelOptinAllowAll">Allow all</button>
    <button id="${cbButton}LevelOptinAllowallSelection">Allow selection</button>
  </div>
  <div id="CookiebotWidget" hidden>
    <button class="CookiebotWidget-logo">Privacy</button>
    <button id="CookiebotWidget-btn-change" hidden>Change consent</button>
  </div>
  <script>
    const el = (id) => document.getElementById(id);
    window.choices = [];
    window.Cookiebot = { hasResponse: false, consent: { statistics:false, preferences:false, marketing:false } };
    function record(all) {
      for (const name of ["Statistics", "Preferences", "Marketing"]) {
        const box = el("${cbButton}" + name + "Inline");
        box.checked = all ?? box.checked;
        Cookiebot.consent[name.toLowerCase()] = box.checked;
      }
      Cookiebot.hasResponse = true;
      choices.push({...Cookiebot.consent});
      el("${cb}").hidden = true;
      el("CookiebotWidget").hidden = false;
    }
    el("${cb}BodyButtonDecline").onclick = () => record(false);
    el("${cbButton}LevelOptinAllowAll").onclick = () => record(true);
    el("${cbButton}LevelOptinAllowallSelection").onclick = () => record();
    document.querySelector(".CookiebotWidget-logo").onclick = () => el("CookiebotWidget-btn-change").hidden = false;
    el("CookiebotWidget-btn-change").onclick = () => { el("${cb}").hidden = false; el("CookiebotWidget").hidden = true; };
  </script>`;

const hotel = `<!doctype html><html data-dataguard-model="default"><body>
  <div id="dataguardBanner">
    <button id="btnBannerRefuseAll">Tout refuser</button>
    <button id="btnBannerCustomize">Personnaliser</button>
    <button id="btnBannerAcceptAll">Tout accepter</button>
  </div>
  <div id="dataguardModal" hidden>
    <input type="checkbox" id="toggleAnalytics">
    <input type="checkbox" id="toggleAds">
    <button id="btnModalRefuseAll">Tout refuser</button>
    <button id="btnModalAcceptAll">Tout accepter</button>
    <button id="btnModalSavePreferences">Enregistrer</button>
  </div>
  <button data-dataguard="openModal">Gestion des cookies</button>
  <script>
    const el = (id) => document.getElementById(id);
    window.choices = [];
    const show = () => { el("dataguardBanner").hidden = true; el("dataguardModal").hidden = false; };
    function record(analytics, ads) {
      el("toggleAnalytics").checked = analytics;
      el("toggleAds").checked = ads;
      choices.push({analytics, ads});
      document.cookie = "dataguard_user_consent=" + encodeURIComponent(JSON.stringify({
        preferences: {necessary: true, analytics, ads}
      })) + "; path=/";
      el("dataguardBanner").hidden = el("dataguardModal").hidden = true;
    }
    el("btnBannerRefuseAll").onclick = () => record(false, false);
    el("btnBannerAcceptAll").onclick = el("btnModalAcceptAll").onclick = () => record(true, true);
    el("btnBannerCustomize").onclick = document.querySelector("[data-dataguard]").onclick = show;
    el("btnModalSavePreferences").onclick = () => record(el("toggleAnalytics").checked, el("toggleAds").checked);
  </script>`;

const wallKeys = ["mandatory", "audience", "personalization", "ads", "linkCrm", "screenRecord"];
const woptimo = `<!doctype html>
  <div id="ckieBnr_banner">
    <div id="btn_option_deny_banner"><p>Continuer sans accepter</p></div>
    <button id="btn_accept_banner">Tout accepter</button>
    <button id="btn_custom_banner">Voir le détail, finalité par finalité</button>
  </div>
  <button id="trigger-cookie-banner">Gestion des cookies</button>
  <div id="ckieBnr_customize" hidden>
    <button id="btn_register_customize">Enregistrer</button>
    ${wallKeys.map((key, i) => `<div id="switch_p_${key}"><label class="switch"><input type="checkbox" ${i < 2 ? "checked disabled" : ""}></label></div>`).join("")}
  </div>
  <script>
    const el = (id) => document.getElementById(id);
    const keys = ${JSON.stringify(wallKeys)};
    window.choices = [];
    window.dataLayer = [];
    const banner = el("ckieBnr_banner"), menu = el("ckieBnr_customize");
    function record(all) {
      const state = Object.fromEntries(keys.map((key, i) => {
        const box = el("switch_p_" + key).querySelector("input");
        if (all !== undefined) box.checked = i < 2 || all;
        return ["p_" + key, box.checked];
      }));
      choices.push(state);
      dataLayer.push({event:"consentRegistered", purposes: state});
      banner.hidden = menu.hidden = true;
    }
    el("btn_accept_banner").onclick = () => record(true);
    el("btn_option_deny_banner").onclick = () => record(false);
    el("btn_register_customize").onclick = () => record();
    el("btn_custom_banner").onclick = el("trigger-cookie-banner").onclick = () => {
      banner.hidden = true; menu.hidden = false;
    };
  </script>`;

for (const [name, fixture, keys, analytics, marketing] of [
  ["ConsentUI", consentui, ["analytics", "replay", "preferences", "marketing"], "analytics", "marketing"],
  ["Cookiebot", cookiebot, ["statistics", "preferences", "marketing"], "statistics", "marketing"],
  ["Dataguard", hotel, ["analytics", "ads"], "analytics", "ads"],
  ["Woptimo", woptimo, wallKeys.map((key) => "p_" + key), "p_audience", null],
]) {
  for (const action of ["marketing", "preferences", "accept-restrict", "reject-accept"]) {
    test(`${name} ${action}`, async ({ page }) => {
      await load(page, fixture);
      const target = action === "marketing" ? marketing : action === "preferences" ? "preferences" : analytics;
      const supported = !!target && keys.includes(target);
      const before = [];
      const result = await deepAction(page, action, async () => before.push(await page.evaluate(() => choices.length)));
      expect(result).toBe(supported);
      const choices = await page.evaluate(() => window.choices);
      if (!supported) {
        expect(before).toEqual([]);
        expect(choices).toEqual([]);
      } else {
        const count = action.includes("-") ? 2 : 1;
        expect(before).toEqual([count - 1]);
        expect(choices).toHaveLength(count);
        expect(choices.at(-1)).toEqual(Object.fromEntries(keys.map((key) => [key,
          action === "reject-accept" || key === target || key === "p_mandatory",
        ])));
      }
    });
  }
}

test("competing CMP blocks actions", async ({ page }) => {
  await load(page, cookiebot + '<div id="dataguardBanner">Another banner</div>');
  expect(await deepAction(page, "marketing")).toBe(false);
  expect(await page.evaluate(() => choices)).toEqual([]);
});

test("closing a dialog with the wrong saved selection fails", async ({ page }) => {
  await load(page, cookiebot);
  await page.evaluate((id) => { document.getElementById(id).onclick = () => record(true); },
    cbButton + "LevelOptinAllowallSelection");
  expect(await deepAction(page, "marketing")).toBe(false);
});

test("duplicate save controls leave toggles unchanged", async ({ page }) => {
  await load(page, cookiebot.replace("</div>", `<button id="${cbButton}LevelOptinAllowallSelection">Duplicate</button></div>`));
  expect(await deepAction(page, "marketing")).toBe(false);
  await expect(page.locator(`#${cbButton}MarketingInline`)).not.toBeChecked();
  expect(await page.evaluate(() => choices)).toEqual([]);
});

for (const missing of ["before and after", "after rejection"]) {
  test(`Cookiebot response missing ${missing} blocks reject-accept`, async ({ page }) => {
    await load(page, cookiebot);
    await page.evaluate(({ missing, decline }) => {
      if (missing === "before and after") {
        Object.defineProperty(Cookiebot, "hasResponse", { get: () => undefined, set() {} });
      } else {
        const button = document.getElementById(decline);
        button.onclick = () => {
          record(false);
          delete Cookiebot.hasResponse;
        };
      }
    }, { missing, decline: cb + "BodyButtonDecline" });
    let final = false;
    expect(await deepAction(page, "reject-accept", () => { final = true; })).toBe(false);
    expect(final).toBe(false);
    expect(await page.evaluate(() => choices)).toEqual(
      missing === "before and after" ? [] : [{ statistics: false, preferences: false, marketing: false }],
    );
  });
}
