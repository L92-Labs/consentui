import { test, expect } from "@playwright/test";
import {
  summarizeControls,
  INTENTS,
  SIDES,
} from "../server/check-controls.mjs";

const origin = "https://site.test";

// Fixtures only: the page is served locally and every other request aborted.
async function load(page, body) {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === "/")
      return route.fulfill({
        body: `<!doctype html><html lang="en"><body>${body}`,
        contentType: "text/html; charset=utf-8",
      });
    return route.abort();
  });
  await page.goto(origin + "/");
}

const SAVE = `<script>
  function choose(v) { document.cookie = "choice=" + v; document.getElementById("cmp").hidden = true; }
</script>`;

const EN = `${SAVE}
<main><h1>Shop</h1><button>Add to basket</button></main>
<div id="cmp" role="dialog" aria-label="Cookie consent" style="position:fixed;bottom:0;left:0;right:0;padding:12px">
  <p>We use cookies to measure audience and improve the site.</p>
  <button onclick="choose('reject')">Reject all</button>
  <button onclick="document.getElementById('prefs').hidden=false">Manage preferences</button>
  <button onclick="choose('accept')">Accept all</button>
  <div id="prefs" hidden>
    <label><input type="checkbox" id="a"> Analytics cookies</label>
    <label><input type="checkbox" id="m"> Marketing</label>
    <button onclick="choose('a=' + a.checked + ',m=' + m.checked)">Save preferences</button>
  </div>
</div>`;

const FR = `${SAVE}
<div id="cmp" class="bandeau-cookies" style="position:fixed;bottom:0;width:100%">
  <p>Nous utilisons des cookies (traceurs) pour la mesure d’audience.</p>
  <span role="button" tabindex="0" onclick="choose('refus')">Tout refuser</span>
  <span role="button" tabindex="0" onclick="document.getElementById('p').hidden=false">Personnaliser</span>
  <span role="button" tabindex="0" onclick="choose('ok')">Tout accepter</span>
  <section id="p" hidden>
    <span id="l1">Mesure d’audience</span><span role="switch" aria-checked="false" aria-labelledby="l1"
      onclick="this.setAttribute('aria-checked', String(this.getAttribute('aria-checked') !== 'true'))">o</span>
    <button onclick="choose('stats')">Enregistrer mes choix</button>
  </section>
</div>`;

for (const [language, html] of [
  ["English", EN],
  ["French", FR],
]) {
  test(
    language + " control hints are read-only and contain only enum positions",
    async ({ page }) => {
      await load(page, html);
      const controls = await summarizeControls(page);
      expect(controls.map((c) => c.intent)).toEqual([
        "reject",
        "settings",
        "accept",
      ]);
      for (const c of controls) {
        expect(Object.keys(c)).toEqual(["intent", "side", "row"]);
        expect(INTENTS).toContain(c.intent);
        expect(SIDES).toContain(c.side);
        expect(c.row).toBeGreaterThanOrEqual(0);
        expect(c.row).toBeLessThan(8);
      }
      expect(await page.evaluate(() => document.cookie)).toBe("");
    },
  );
}
test("custom dialogs use accessible titles and precise bilingual control labels", async ({ page }) => {
  await load(page, `
    <h2 id="title">Paramètres des cookies</h2>
    <section role="dialog" aria-labelledby="title">
      <button>Refuser tous les cookies</button>
      <button>Gérer mes choix</button>
      <button>Tout accepter</button>
      <button>Do something else</button>
      <form><button>Reject all</button></form>
      <a href="/"><span role="button">Accept all</span></a>
    </section>
    <div role="dialog" aria-label="Cookie preferences">
      <button>Only essential cookies</button>
      <button>Manage cookie preferences</button>
      <button disabled>Accept</button>
    </div>
    <div role="dialog" aria-label="Account preferences"><button>Accept</button></div>
  `);
  expect((await summarizeControls(page)).map(c => c.intent)).toEqual([
    "reject", "settings", "accept", "other", "reject", "settings",
  ]);
  await page.locator("#title").evaluate(e => { e.textContent = "Cookie settings and age verification"; });
  expect(await summarizeControls(page)).toEqual([]);
});

test("reject arbitrary control labels, geometry and oversized payloads", async () => {
  const page = {
    evaluate: async () => [
      { intent: "private", side: "private", row: 300, text: "private" },
    ],
  };
  expect(await summarizeControls(page)).toEqual([
    { intent: "other", side: "center", row: 7 },
  ]);
  expect(
    await summarizeControls({ evaluate: async () => Array(13).fill({}) }),
  ).toEqual([]);
});
