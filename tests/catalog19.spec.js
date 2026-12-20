import { test, expect } from "@playwright/test";
import { vendors } from "../public/index.js";
import { extraVendors, vendorInfo } from "../public/catalog19.js";
import {
  scanVendors,
  identify,
  fromKey,
  requestVendor,
} from "../public/signals.js";

const purposes = ["analytics", "replay", "preferences", "marketing", "review"];
const baseIdentify = (host) =>
  vendors.find((v) =>
    v.domains.some((d) => host === d || host.endsWith("." + d)),
  );

test("scan catalog has at least 150 distinct vendors, base first", () => {
  expect(scanVendors.length).toBe(vendors.length + extraVendors.length);
  expect(scanVendors.length).toBeGreaterThanOrEqual(150);
  expect(new Set(scanVendors.map((v) => v.name)).size).toBe(scanVendors.length);
  expect(scanVendors.slice(0, vendors.length)).toEqual(vendors);
});

test("extra vendors keep the catalog shape and carry documentation", () => {
  for (const v of extraVendors) {
    expect(Object.keys(v)).toEqual(["name", "purpose", "domains", "cookies"]);
    expect(purposes).toContain(v.purpose);
    expect(v.domains.length + v.cookies.length).toBeGreaterThan(0);
    const info = vendorInfo[v.name];
    expect(info, v.name).toBeTruthy();
    expect(info.url).toMatch(/^https:\/\//);
    expect(info.description.length).toBeGreaterThan(5);
    if ("retention" in info) expect(info.retention.length).toBeGreaterThan(3);
  }
  expect(Object.keys(vendorInfo).sort()).toEqual(
    extraVendors.map((v) => v.name).sort(),
  );
});

test("every extra domain resolves to its vendor; lookalikes do not", () => {
  for (const v of extraVendors)
    for (const d of v.domains) {
      expect(baseIdentify(d), `${d} already claimed by base`).toBeUndefined();
      expect(identify(d)?.name).toBe(v.name);
      expect(identify("x1." + d)?.name).toBe(v.name);
      expect(requestVendor(new URL(`https://${d}/a.js`))).toBe(v.name);
      expect(identify(d + ".attacker.test")).toBeUndefined();
      expect(identify("evil" + d)).toBeUndefined();
    }
});

test("every extra storage key resolves to its vendor without stealing base keys", () => {
  for (const v of extraVendors)
    for (const c of v.cookies) {
      expect(fromKey(c)?.name, c).toBe(v.name);
      expect(fromKey(c + "abc")?.name, c + "abc").toBe(v.name);
    }
  for (const [key, name] of [
    ["_ga", "Google Analytics"],
    ["_ga_ABC123", "Google Analytics"],
    ["_hjSessionUser_1", "Hotjar"],
    ["_fbp", "Meta Pixel"],
    ["_pk_id.1.abcd", "Matomo Cloud"],
    ["_lr_hb_x", "LogRocket"],
    ["__kla_id", "Klaviyo"],
  ])
    expect(fromKey(key)?.name).toBe(name);
  for (const key of ["session", "theme", "cart_id", "lang", "csrftoken"])
    expect(fromKey(key)).toBeUndefined();
});

test("named fixtures across RUM, hospitality, consent and ads", () => {
  for (const [url, name] of [
    ["https://rum-ingest.eu0.signalfx.com/v1/rum", "Splunk RUM"],
    ["https://events.statsigapi.net/v1/rgstr", "Statsig"],
    ["https://cdn.growthbook.io/js/auto.js", "GrowthBook"],
    ["https://js.userpilot.io/sdk/latest.js", "Userpilot"],
    ["https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js", "OneSignal"],
    ["https://script.tapfiliate.com/tapfiliate.js", "Tapfiliate"],
    ["https://r.wdfl.co/rw.js", "Rewardful"],
    ["https://tally.so/widgets/embed.js", "Tally"],
    ["https://js.monitor.azure.com/scripts/b/ai.3.gbl.min.js", "Microsoft Application Insights"],
    ["https://c.go-mpulse.net/boomerang/KEY", "Akamai mPulse"],
    ["https://www.secure-hotel-booking.com/Hotel/1234/", "D-EDGE Booking Engine"],
    ["https://bookings.ihotelier.com/bookings.jsp", "Amadeus iHotelier"],
    ["https://booking.profitroom.com/en/hotel/", "Profitroom"],
    ["https://onboard.triptease.io/bootstrap.js", "Triptease"],
    ["https://www.opentable.com/widget/reservation/loader", "OpenTable"],
    ["https://cdn.cookielaw.org/scripttemplates/otSDKStub.js", "OneTrust"],
    ["https://s.adroll.com/j/roundtrip.js", "AdRoll"],
    ["https://mc.yandex.ru/metrika/tag.js", "Yandex Metrica"],
  ])
    expect(requestVendor(new URL(url)), url).toBe(name);
  for (const [key, name] of [
    ["_splunk_rum_sid", "Splunk RUM"],
    ["ai_user", "Microsoft Application Insights"],
    ["OptanonConsent", "OneTrust"],
    ["__stripe_mid", "Stripe"],
    ["_ym_uid", "Yandex Metrica"],
    ["QuantumMetricSessionID", "Quantum Metric"],
  ])
    expect(fromKey(key)?.name).toBe(name);
  for (const url of [
    "https://signalfx.com.example.org/",
    "https://hotel-booking.example/",
    "https://opentable.com.evil.test/",
    "https://example.com/assets/otSDKStub.js",
  ])
    expect(requestVendor(new URL(url)), url).toBeUndefined();
  // Path rules for base vendors still apply.
  expect(
    requestVendor(new URL("https://www.youtube.com/watch?v=1")),
  ).toBeUndefined();
});
