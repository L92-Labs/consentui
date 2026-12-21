import { test, expect } from "@playwright/test";
import { observations, installObserver } from "../server/check-observations.mjs";
import { inspectSite, target } from "../server/check-browser.mjs";

test("script writers and Google indicators stay redacted even for blocked measurement", async ({ playwright }) => {
  const reads = [];
  const report = await inspectSite(target("https://shop.test/"), {
    launch: () => playwright.chromium.launch(),
    signal: new AbortController().signal,
    journey: true, device: "desktop",
    read: async url => {
      reads.push(url.pathname);
      if (url.pathname === "/gtm.js")
        return new Response('document.cookie = "_ga_PRIVATE=PRIVATE";', {
          headers: { "content-type": "application/javascript" },
        });
      return new Response(`<!doctype html><body>
        <script src="https://www.googletagmanager.com/gtm.js?id=GTM-PRIVATE"></script>
        <script>
          document.cookie = "_fbp=PRIVATE";
          document.cookie = "_gcl_au=PRIVATE";
          setTimeout(() => { document.cookie = "_gcl_au=PRIVATE"; }, 5);
          window.dataLayer = [];
          function gtag(){ dataLayer.push(arguments) }
          gtag("config", "G-PRIVATE");
          gtag("config", "G-PRIVATE");
          fetch("/PRIVATE/g/collect?tid=G-PRIVATE&gclid=PRIVATE").catch(() => {});
          fetch("https://www.googleadservices.com/pagead/conversion/123/", {
            method: "POST", body: JSON.stringify({ user_data: { sha256_email_address: "PRIVATE" } })
          }).catch(() => {});
        </script>`, { headers: { "content-type": "text/html" } });
    },
  });
  expect(reads).toEqual(["/", "/gtm.js"]);
  const { storage, indicators } = report.results[0].observations;
  expect(indicators.sort()).toEqual(["advertising-fields", "duplicate-config",
    "enhanced-conversion-fields", "first-party-relay", "gtm"]);
  for (const [name, writer] of [["Google Analytics", "Google Tag Manager"], ["Meta Pixel", "First party"]]) {
    const row = storage.find(s => s.vendor === name);
    expect(row).toMatchObject({ action: "created", writer });
    expect(Number.isInteger(row.ms) && row.ms >= 0 && row.ms <= 3600000).toBe(true);
  }
  expect(storage.find(s => s.vendor === "Google Ads")).toEqual({ vendor: "Google Ads", action: "created" });
  expect(JSON.stringify(report.results)).not.toContain("PRIVATE");
});

test("config requires the same Google target twice in one document", async ({ page }) => {
  await page.addInitScript(installObserver);
  await page.goto("data:text/html,<script>window.dataLayer=[['config','G-ONE']]</script>");
  const samples = await page.evaluate(() => {
    window.dataLayer = window.dataLayer.slice();
    dataLayer.push(["config", "G-TWO"], ["config", "other"], ["config", "other"]);
    const first = window.__consentObservation();
    dataLayer.push(["config", "G-ONE"]);
    return [first, window.__consentObservation(), window.__consentObservation()];
  });
  const recorder = observations();
  expect(samples.map(s => recorder.checkpoint([], s).indicators)).toEqual([[], ["duplicate-config"], []]);
  expect(JSON.stringify(samples)).not.toContain("G-ONE");
});

test("misleading parameters, unknown scripts, mixed writers and invalid times stay unattributed", () => {
  const recorder = observations();
  const vendor = "Google Analytics", host = "www.googletagmanager.com";
  const params = new URLSearchParams("gclid=PRIVATE&em=PRIVATE&tid=G-PRIVATE&id=G-PRIVATE");
  recorder.request(undefined, params, null, { firstParty: true, path: "/g/collect", kind: "document" });
  recorder.request(undefined, params, null, { firstParty: false, path: "/g/collect", kind: "fetch" });
  recorder.request(vendor, params, null, { path: "/gtag/js", kind: "script", host });
  recorder.request("Google Tag Manager", params, null, { path: "/gtm.js", kind: "script", host });
  const hit = { path: "/g/collect", kind: "ping" };
  recorder.request(vendor, new URLSearchParams("note=em&gclid_hint=1"), '{"note":"gclid=PRIVATE"}', hit);
  const cookie = { name: "_ga_PRIVATE" };
  const checkpoint = write => recorder.checkpoint([cookie], { writes: [{ ...cookie, ...write }] });
  const first = checkpoint({ host, ms: 1 });
  expect(first.indicators).toEqual([]);
  expect(first.storage).toEqual([{ vendor, action: "created" }]);
  for (const write of [{ host, ms: 1 }, { writer: "PRIVATE", ms: 1 },
    { firstParty: true, ms: -1 }, { firstParty: true, ms: 3600001 }])
    expect(checkpoint(write).storage).toEqual([{ vendor, action: "renewed" }]);
  recorder.request(vendor, new URLSearchParams("em=PRIVATE"), "gbraid=PRIVATE", hit);
  expect(checkpoint({ firstParty: true, ms: 3.8 })).toMatchObject({
    indicators: ["enhanced-conversion-fields", "advertising-fields"],
    storage: [{ vendor, action: "renewed", writer: "First party", ms: 4 }],
  });
  expect(recorder.checkpoint([cookie])).toMatchObject({ indicators: [], storage: [{ vendor, action: "retained" }] });
  const paths = recorder.checkpoint([cookie, { ...cookie, path: "/other" }], {
    writes: [{ ...cookie, firstParty: true, ms: 4 }],
  });
  expect(paths.storage).toEqual([{ vendor, action: "retained" }, { vendor, action: "created" }]);
});
