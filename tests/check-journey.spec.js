import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { inspectSite, target } from "../server/check-browser.mjs";

const sdk = readFileSync("public/index.js");
const css = readFileSync("public/style.css");
const site = target("https://shop.test/");
const journey = [
  "initial",
  "reject",
  "accept",
  "withdraw",
  "partial",
  "mobile",
  "mobile-reject",
  "mobile-accept",
  "mobile-withdraw",
  "mobile-partial",
];
const unobserved = (scenario) => ({
  scenario,
  observed: false,
  requests: [],
  storage: [],
  google: {},
  hits: [],
});
const denied = {
  analytics_storage: "denied",
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
};
const granted = {
  analytics_storage: "granted",
  ad_storage: "granted",
  ad_user_data: "granted",
  ad_personalization: "granted",
};

function inspect(browserType, read, options = {}) {
  let launches = 0;
  const run = inspectSite(site, {
    launch: () => (launches++, browserType.launch()),
    signal: new AbortController().signal,
    read,
    ...options,
  });
  return Object.assign(run, { launches: () => launches });
}

function html(body) {
  return new Response("<!doctype html><body>" + body, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

// ConsentUI fixture: analytics drives GA + gcs hits, marketing drives a
// second vendor cookie. A same-origin probe reports the visitor profile.
function consentSite(probes) {
  return async (url) => {
    switch (url.pathname) {
      case "/index.js":
        return new Response(sdk, {
          headers: { "content-type": "text/javascript" },
        });
      case "/style.css":
        return new Response(css, { headers: { "content-type": "text/css" } });
      case "/probe":
        probes.add(url.search);
        return new Response("{}", {
          headers: { "content-type": "application/json" },
        });
      case "/":
        return html(`
          <link rel="stylesheet" href="/style.css">
          <script type="module">
            import { mountConsent, googleConsent } from "/index.js";
            fetch("/probe?" + new URLSearchParams({
              lang: navigator.language,
              tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
              gpc: String(navigator.globalPrivacyControl),
              mobile: String(navigator.maxTouchPoints > 0),
            })).catch(() => {});
            window.dataLayer = [];
            const update = googleConsent((...args) => dataLayer.push(args), true);
            mountConsent({
              policyVersion: "v1", vendors: "Google Analytics", privacyUrl: "/privacy",
              purposes: ["analytics", "marketing"],
              onChange(state) {
                update(state);
                if (state.analytics) {
                  localStorage.setItem("_ga_PRIVATE_SUFFIX", "PRIVATE_VALUE");
                  fetch("https://www.google-analytics.com/g/collect?gcs=G1" + (state.marketing ? "11" : "01") + "&gcd=13r3r3r3r5&cid=PRIVATE_ID").catch(() => {});
                } else localStorage.removeItem("_ga_PRIVATE_SUFFIX");
                if (state.marketing) document.cookie = "_fbp=PRIVATE_VALUE; path=/";
                else document.cookie = "_fbp=; Max-Age=0; path=/";
              }
            });
          </script>`);
      default:
        throw Error("Unexpected read");
    }
  };
}

test("journey runs desktop and mobile choices in fresh, ordered visits", async ({
  playwright,
}) => {
  const probes = new Set();
  const report = await inspect(playwright.chromium, consentSite(probes), {
    journey: true,
  });
  expect(report.results.map((r) => r.scenario)).toEqual(journey);
  const row = (s) => report.results.find((r) => r.scenario === s);
  for (const device of ["", "mobile-"]) {
    const initial = row(device ? "mobile" : "initial");
    expect(initial.observed).toBe(true);
    expect(initial.requests).toEqual([]);
    expect(initial.storage).toEqual([]);
    expect(initial.google.default).toEqual(denied);
    expect(initial.google.update ?? denied).toEqual(denied);
    for (const s of ["reject", "withdraw"]) {
      expect(row(device + s).observed, device + s).toBe(true);
      expect(row(device + s).requests, device + s).toEqual([]);
      expect(row(device + s).google.update, device + s).toEqual(denied);
      expect(row(device + s).storage, device + s).toEqual([]);
    }
    const accept = row(device + "accept");
    expect(accept.observed).toBe(true);
    for (const action of ["accept", "partial"]) {
      const events = row(device + action).replay.events;
      const start = events.findIndex(e => e.action === action && e.applied);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(events.findIndex(e => e.kind === "request" && e.vendor === "Google Analytics")).toBeGreaterThan(start);
    }
    expect(accept.google.update).toEqual(granted);
    expect(accept.hits).toEqual([{ gcs: "G111", gcd: "13r3r3r3r5" }]);
    expect(accept.storage.sort()).toEqual(["Google Analytics", "Meta Pixel"]);
    // Partial is a fresh visit: analytics only, never accept/withdraw state.
    const partial = row(device + "partial");
    expect(partial.observed, device + "partial").toBe(true);
    expect(partial.requests).toEqual(["Google Analytics"]);
    expect(partial.hits).toEqual([{ gcs: "G101", gcd: "13r3r3r3r5" }]);
    expect(partial.google.update).toEqual({
      ...denied,
      analytics_storage: "granted",
    });
    expect(partial.storage).toEqual(["Google Analytics"]);
  }
  expect(Object.keys(report.screenshots).sort()).toEqual(["desktop", "mobile"]);
  expect(report.screenshots.desktop).toBeTruthy();
  expect(report.screenshots.mobile).toBeTruthy();
  expect([...probes].map((p) => p.includes("mobile=true")).sort()).toEqual([
    false,
    true,
  ]);
  expect(JSON.stringify(report)).not.toContain("PRIVATE_");
});

test("profile sets locale, timezone and GPC; legacy keeps five rows", async ({
  playwright,
}) => {
  const probes = new Set();
  const read = consentSite(probes);
  const sent = [];
  const report = await inspect(playwright.chromium, (url, signal, profile) => {
    sent.push(profile);
    return read(url);
  }, {
    journey: false,
    profile: { locale: "de-DE", timezoneId: "Europe/Berlin", gpc: true },
  });
  expect(sent.length).toBeGreaterThan(1);
  for (const profile of sent) expect(profile).toMatchObject({locale: "de-DE", gpc: true});
  expect(report.results.map((r) => r.scenario)).toEqual([
    "initial",
    "reject",
    "accept",
    "withdraw",
    "mobile",
  ]);
  expect(Object.keys(report.screenshots).sort()).toEqual(["desktop", "mobile"]);
  expect([...probes].sort()).toEqual([
    "?lang=de-DE&tz=Europe%2FBerlin&gpc=true&mobile=false",
    "?lang=de-DE&tz=Europe%2FBerlin&gpc=true&mobile=true",
  ]);
  // ConsentUI honours GPC: accept cannot grant marketing.
  const accept = report.results[2];
  expect(accept.observed).toBe(true);
  expect(accept.google.update).toEqual({
    ...denied,
    analytics_storage: "granted",
  });
  expect(accept.storage).toEqual(["Google Analytics"]);
});

test("without a profile the visitor sends no GPC signal", async ({
  playwright,
}) => {
  const probes = new Set();
  const report = await inspect(playwright.chromium, consentSite(probes));
  expect(report.results).toHaveLength(5);
  expect(probes.size).toBe(2);
  for (const probe of probes) expect(probe).not.toContain("gpc=true");
});

test("partial without a confirmed analytics-only choice is not observed", async ({
  playwright,
}) => {
  const report = await inspect(
    playwright.chromium,
    async () =>
      html(`<script>localStorage.setItem("_ga", "PRIVATE_VALUE")</script>
            <button class="cc-allow">Accept</button>`),
    { journey: true },
  );
  expect(report.results.map((r) => r.scenario)).toEqual(journey);
  expect(report.results[4]).toEqual(unobserved("partial"));
  expect(report.results[9]).toEqual(unobserved("mobile-partial"));
  for (const s of ["reject", "mobile-reject"])
    expect(report.results.find((r) => r.scenario === s)).toEqual(unobserved(s));
});

test("invalid profiles stop before the browser launches", async ({
  playwright,
}) => {
  for (const profile of [
    { locale: "en_US;q=1" },
    { timezoneId: "../etc" },
    { gpc: "yes" },
    "de-DE",
  ]) {
    const run = inspect(playwright.chromium, async () => html(""), {
      profile,
    });
    await expect(run).rejects.toThrow("profile");
    expect(run.launches()).toBe(0);
  }
});
