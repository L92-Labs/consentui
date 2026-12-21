import { test, expect } from "@playwright/test";
import { detectHotel, hotelAction, hotelPersistence } from "../server/check-hotel.mjs";

const origin = "https://site.test";

// Local stand-in for the Dataguard CMP contract (DOM ids, first-view flag,
// consent cookie shape). Fixtures only: every request is served locally or
// aborted, nothing goes live. The adapter must reach every state by clicking.
const template = `
<div id="dataguardBanner" style="display:none">
  <p>Ce site utilise des cookies</p>
  <button id="btnBannerRefuseAll">Tout refuser</button>
  <button id="btnBannerCustomize">Personnaliser</button>
  <button id="btnBannerAcceptAll">Tout accepter</button>
</div>
<div id="dataguardBackdrop" style="display:none"></div>
<div id="dataguardModal" style="display:none">
  <input type="checkbox" id="toggleAll"><label for="toggleAll">Tout accepter</label>
  <input type="checkbox" id="toggleNecessary" checked disabled>
  <label for="toggleAnalytics">Analytics</label><input type="checkbox" id="toggleAnalytics">
  <label for="toggleAds">Ads</label><input type="checkbox" id="toggleAds">
  <button id="btnModalRefuseAll">Tout refuser</button>
  <button id="btnModalAcceptAll">Tout accepter</button>
  <button id="btnModalSavePreferences">Enregistrer</button>
</div>`;

const cmp = `
(() => {
  const get = (n) => document.cookie.split("; ").find((c) => c.startsWith(n + "="))?.split("=")[1] ?? null;
  if (!get("dataguard_first_view")) document.cookie = "dataguard_first_view=true; path=/";
  document.body.insertAdjacentHTML("beforeend", ${JSON.stringify(template)});
  const $ = (id) => document.getElementById(id);
  const hide = () => ["dataguardBanner", "dataguardModal", "dataguardBackdrop"].forEach((id) => ($(id).style.display = "none"));
  const save = (analytics, ads) => {
    document.cookie = "dataguard_user_consent=" + encodeURIComponent(JSON.stringify({ preferences: { necessary: true, analytics, ads } })) + "; path=/";
    document.cookie = "dataguard_first_view=false; path=/";
    hide();
  };
  const show = () => {
    $("dataguardModal").style.display = "flex";
    $("dataguardBanner").style.display = "none";
    const c = get("dataguard_user_consent");
    if (c) {
      const p = JSON.parse(decodeURIComponent(c)).preferences;
      $("toggleAnalytics").checked = p.analytics;
      $("toggleAds").checked = p.ads;
    }
  };
  $("btnBannerAcceptAll").onclick = $("btnModalAcceptAll").onclick = () => save(true, true);
  $("btnBannerRefuseAll").onclick = $("btnModalRefuseAll").onclick = () => save(false, false);
  $("btnModalSavePreferences").onclick = () => save($("toggleAnalytics").checked, $("toggleAds").checked);
  $("btnBannerCustomize").onclick = show;
  document.querySelectorAll("[data-dataguard='openModal']").forEach((b) => (b.onclick = show));
  if (get("dataguard_first_view") === "true") $("dataguardBanner").style.display = "flex";
})();`;

function page(extra = "") {
  return `<!doctype html><html data-dataguard-model="default"><body>
    <main>Hotel</main>${extra}
    <footer><button class="credits-cookiesBtn" data-dataguard="openModal">Gestion des cookies</button></footer>
    <script src="https://cdn.assets-dataguard.site.test/default/dist/script.min.js"></script>`;
}

async function load(p, body = page(), script = cmp) {
  await p.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.href === "https://cdn.assets-dataguard.site.test/default/dist/script.min.js")
      return route.fulfill({ body: script, contentType: "text/javascript" });
    if (url.origin !== origin) return route.abort();
    if (route.request().resourceType() === "document")
      return route.fulfill({ body, contentType: "text/html" });
    return route.abort();
  });
  await p.goto(origin + "/");
}

async function prefs(p) {
  const c = (await p.context().cookies()).find((x) => x.name === "dataguard_user_consent");
  return c ? JSON.parse(decodeURIComponent(c.value)).preferences : null;
}

test("detects the banner on a fresh visit", async ({ page: p }) => {
  await load(p);
  expect(await detectHotel(p)).toBe(true);
});

test("does not detect without the CMP marker", async ({ page: p }) => {
  await load(p, page().replace(' data-dataguard-model="default"', "").replace("assets-dataguard", "assets-other"));
  expect(await detectHotel(p)).toBe(false);
});

test("reject saves both purposes off and closes the banner", async ({ page: p }) => {
  await load(p);
  expect(await hotelAction(p, "reject")).toBe(true);
  expect(await prefs(p)).toEqual({ necessary: true, analytics: false, ads: false });
  await expect(p.locator("#dataguardBanner")).toBeHidden();
});

test("accept, reopen and withdraw through the footer control", async ({ page: p }) => {
  await load(p);
  expect(await hotelAction(p, "accept")).toBe(true);
  expect(await prefs(p)).toEqual({ necessary: true, analytics: true, ads: true });
  expect(await hotelAction(p, "reopen")).toBe(true);
  await expect(p.locator("#dataguardModal")).toBeVisible();
  expect(await hotelAction(p, "withdraw")).toBe(true);
  expect(await prefs(p)).toEqual({ necessary: true, analytics: false, ads: false });
});

test("partial grants analytics and refuses ads with real toggles", async ({ page: p }) => {
  await load(p);
  expect(await hotelAction(p, "partial")).toBe(true);
  expect(await prefs(p)).toEqual({ necessary: true, analytics: true, ads: false });
});

test("refuses unknown actions and out-of-order steps", async ({ page: p }) => {
  await load(p);
  expect(await hotelAction(p, "save")).toBe(false);
  expect(await hotelAction(p, "reopen")).toBe(false);
  expect(await hotelAction(p, "withdraw")).toBe(false);
  expect(await hotelAction(p, "reject")).toBe(true);
  // Nothing granted, so nothing to withdraw.
  expect(await hotelAction(p, "withdraw")).toBe(false);
});

test("a stale stored choice blocks first decisions", async ({ page: p }) => {
  await p.context().addCookies([
    { name: "dataguard_user_consent", value: "x", url: origin },
    { name: "dataguard_first_view", value: "true", url: origin },
  ]);
  await load(p);
  for (const action of ["accept", "reject", "partial"])
    expect(await hotelAction(p, action)).toBe(false);
});

test("an unexpected cookie shape fails verification", async ({ page: p }) => {
  await load(p, page(), cmp.replace("{ necessary: true, analytics, ads }", "{ necessary: true, analytics, ads, extra: true }"));
  expect(await hotelAction(p, "accept")).toBe(false);
});

test("a conflicting dialog or age gate blocks every action", async ({ page: p }) => {
  await load(p, page('<div role="dialog" aria-modal="true">Are you over 18?</div>'));
  expect(await detectHotel(p)).toBe(false);
  expect(await hotelAction(p, "reject")).toBe(false);
  expect(await prefs(p)).toBe(null);
});

test("refuses controls inside links or forms", async ({ page: p }) => {
  const accept = '<button id="btnBannerAcceptAll">Tout accepter</button>';
  const wrapped = template.replace(accept, `<form action="/next">${accept}</form>`);
  await load(p, page(), cmp.replace(JSON.stringify(template), JSON.stringify(wrapped)));
  expect(await hotelAction(p, "accept")).toBe(false);
  expect(await prefs(p)).toBe(null);
});

test("a click that navigates fails closed", async ({ page: p }) => {
  await load(p, page(), cmp.replace(
    '$("btnBannerRefuseAll").onclick = $("btnModalRefuseAll").onclick = () => save(false, false);',
    '$("btnBannerRefuseAll").onclick = () => { save(false, false); location.href = "/elsewhere"; };',
  ));
  expect(await hotelAction(p, "reject")).toBe(false);
});

test("DataGuard persistence needs a closed banner and verified flags",async({page:p})=>{
  await load(p);
  expect(await hotelPersistence(p,"analytics-only")).toBeNull();
  expect(await hotelAction(p,"partial")).toBe(true);
  expect(await hotelPersistence(p,"analytics-only")).toBe(true);
  expect(await hotelPersistence(p,"necessary-only")).toBe(false);
});
