// Regenerate deliberately, never on a visitor request. From the project root:
// node tools/check-demo.mjs (requires the built public SDK and Playwright Chromium).
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { inspectSite, target } from "../server/check-browser.mjs";
import { profiles } from "../docs/check-profiles.js";

const site = target("https://foldpress.example/");
const profile = { ...profiles.default, gpc: false };
const readText = (path) => readFileSync(path, "utf8");

// Reuse the storefront and its artwork. The real SDK dispatches changes to a
// deliberately flawed, fictional tag integration. All vendor URLs are intercepted
// by inspectSite and the only resource adapter below reads local files.
const storefront = readText("examples/shop/shop.js");
const start = storefront.indexOf("const repeat =");
const end = storefront.indexOf("function update()", start);
assert.ok(start >= 0 && end > start, "Fold Press artwork changed");
const artwork = storefront.slice(start, end);
const fixture = `
import { mountConsent, googleConsent } from "./index.js";

window.dataLayer = [];
const signal = googleConsent((...args) => dataLayer.push(args), true);
const ping = url => fetch(url).catch(() => {});
function library(src) {
  const script = document.createElement("script");
  script.src = src;
  document.head.append(script);
}
library("https://www.googletagmanager.com/gtm.js");
dataLayer.push(["config", "G-DEMO"]);

// Fault 1: a tag writes an analytics cookie despite denied defaults.
document.cookie = "_ga=fixture; path=/";
let first = true;
mountConsent({
  policyVersion: "demo-1",
  storageKey: "fold-press-demo",
  privacyUrl: "#privacy",
  theme: "light",
  position: "right",
  brand: { layout:"panel", accent:"#b83420", radius:14, font:"system", shadow:"deep" },
  purposes: ["analytics","replay","marketing"],
  vendors: "This demo simulates Google Analytics, Hotjar replay and Meta ads. No data goes to these services.",
  onChange(choice) {
    if (first) {
      first = false;
      ping("https://www.google-analytics.com/g/collect?gcs=G100");
      return;
    }
    signal(choice);
    const gcs = "G1" + Number(choice.marketing) + Number(choice.analytics);
    ping("https://www.google-analytics.com/g/collect?gcs=" + gcs);
    if (choice.analytics) {
      document.cookie = "_ga=fixture; path=/";
      localStorage.setItem("_ga_DEMO", "fixture");
    } else {
      document.cookie = "_ga=; Max-Age=0; path=/";
      localStorage.removeItem("_ga_DEMO");
    }
    if (choice.replay) {
      sessionStorage.setItem("_hjSession_1", "fixture");
      library("https://static.hotjar.com/c/hotjar-demo.js");
    } else sessionStorage.removeItem("_hjSession_1");
    if (choice.marketing) {
      // Fault 2: this identifier is never cleared after withdrawal.
      document.cookie = "_fbp=fixture; path=/";
      ping("https://www.facebook.com/tr");
    }
  }
});
${artwork}
for(const [name,price,art] of prints) {
  const card = document.createElement("article");
  card.innerHTML = '<button class="art"><svg viewBox="0 0 300 375">' + art + '</svg></button>' +
    '<div class="caption"><div><b>' + name + '</b><small>40 × 50 cm · $' + price +
    '</small></div><button>Add to bag</button></div>';
  document.getElementById("prints").append(card);
}
`;

const assets = new Map([
  ["/", ["text/html; charset=utf-8", readText("examples/shop/index.html")]],
  ["/shop.js", ["text/javascript", fixture]],
  ["/shop.css", ["text/css", readText("examples/shop/shop.css")]],
  ["/index.js", ["text/javascript", readText("public/index.js")]],
  ["/style.css", ["text/css", readText("public/style.css")]],
]);
const report = await inspectSite(site, {
  profile,
  journey: true,
  signal: AbortSignal.timeout(90000),
  launch: () =>
    chromium.launch({
      args: ["--proxy-server=http://127.0.0.1:1", "--disable-quic"],
    }),
  async read(url) {
    const [type, body] =
      url.origin === site.origin
        ? (assets.get(url.pathname) ?? [])
        : ["text/javascript", "/* inert local demo library */"];
    if (!type) throw Error("Missing local demo asset");
    return new Response(body, { headers: { "content-type": type } });
  },
});

report.profile = profile;
// Illustrative, fixed recommendations. No inference or credentials are needed.
report.ai = {
  provider: "L92 Labs AI Smart Router",
  status: "assisted",
  actions: ["initial", "reject", "accept", "withdraw", "mobile-withdraw"],
  tips: [
    "verify-storage",
    "inspect-requests",
    "check-google",
    "test-withdrawal",
  ],
};

const by = Object.fromEntries(report.results.map((row) => [row.scenario, row]));
assert.equal(report.results.length, 10);
for (const row of report.results) {
  assert.ok(row.observed && row.replay?.events.length, row.scenario);
}
for (const prefix of ["", "mobile-"]) {
  assert.deepEqual(by[prefix ? "mobile" : "initial"].storage, [
    "Google Analytics",
  ]);
  assert.deepEqual(by[prefix + "reject"].storage, []);
  assert.deepEqual(by[prefix + "accept"].storage.toSorted(), [
    "Google Analytics",
    "Hotjar",
    "Meta Pixel",
  ]);
  assert.deepEqual(by[prefix + "withdraw"].storage, ["Meta Pixel"]);
  assert.deepEqual(by[prefix + "partial"].storage, ["Google Analytics"]);
  for (const [scenario, gcs] of [
    [prefix ? "mobile" : "initial", "G100"],
    [prefix + "reject", "G100"],
    [prefix + "accept", "G111"],
    [prefix + "withdraw", "G100"],
    [prefix + "partial", "G101"],
  ])
    assert.equal(by[scenario].hits[0].gcs, gcs);
}
for (const device of ["desktop", "mobile"])
  assert.ok(report.screenshots[device]?.length > 5000);
writeFileSync("docs/checker-demo.json", JSON.stringify(report, null, 2) + "\n");
console.log("Saved offline Fold Press demo with ten observed scenarios.");
