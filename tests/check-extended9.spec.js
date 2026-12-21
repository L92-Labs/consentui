import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { inspectSite, target } from "../server/check-browser.mjs";

const sdk = readFileSync("public/index.js");
const html = body => new Response("<!doctype html><body>" + body, {
  headers: { "content-type": "text/html" },
});

async function run(playwright, landing, next, options = {}) {
  const reads = [];
  const report = await inspectSite(target("https://site.test/"), {
    launch: () => playwright.chromium.launch(),
    signal: AbortSignal.timeout(50000),
    extended: true,
    journey: true,
    ...options,
    read: async url => {
      reads.push(url.href);
      if (url.pathname === "/") return html(landing);
      if (url.pathname === "/about") return next();
      if (url.pathname === "/sdk.js")
        return new Response(sdk, { headers: { "content-type": "text/javascript" } });
      throw Error("unexpected read");
    },
  });
  return { reads, rows: Object.fromEntries(report.results.map(r => [r.scenario, r])) };
}

const sdkPage = `
  <style>.consentui > button, .consentui > dialog { position: fixed; top: 0; }</style>
  <script type="module">
    import { mountConsent } from "/sdk.js";
    mountConsent({
      policyVersion: "v1", privacyUrl: "/privacy", vendors: "Google Analytics",
      purposes: ["analytics", "marketing"],
      onChange(state) {
        if (state.analytics)
          fetch("https://www.google-analytics.com/g/collect?cid=PRIVATE_ID").catch(() => {});
      }
    });
  </script>`;

test("extended journeys isolate scroll, rejection navigation, reload and returning choices", async ({ playwright }) => {
  const { reads, rows } = await run(playwright, `
    <a href="https://other.test/about">Offsite</a>
    <a href="/logout">Exit</a>
    <a href="/about?PRIVATE_TOKEN">Token</a>
    <a download href="/contact">Download</a>
    <form><a href="/rooms">Form</a></form>
    <a onclick="fetch('/clicked')" href="/about">About</a>
    <a href="/contact">Contact</a>
    <div style="height:3000px"></div>
    <script>
      addEventListener("scroll", () => {
        fetch("https://www.facebook.com/tr/?id=PRIVATE_ID").catch(() => {});
      }, {once:true});
    </script>
    ${sdkPage}`, () => html(`
      <video></video>
      <iframe src="https://www.google.com/maps/embed?PRIVATE_LOCATION"></iframe>
      <iframe data-src="https://www.opentable.com/PRIVATE_GUEST"></iframe>
      <script>localStorage.setItem("_ga_PRIVATE_SUFFIX", "PRIVATE_VALUE");</script>
      ${sdkPage}`));
  expect(reads).toEqual(["https://site.test/", "https://site.test/sdk.js", "https://site.test/about"]);
  expect(Object.keys(rows)).toHaveLength(10);
  for (const prefix of ["", "mobile-"]) {
    const initial = rows[prefix ? "mobile" : "initial"];
    expect(initial.requests).toEqual([]);
    expect(initial.followUp).toMatchObject({
      kind: "scroll", observed: true, requests: ["Meta Pixel"], persisted: null,
    });
    const reject = rows[prefix + "reject"];
    expect(reject.storage).toEqual([]);
    expect(reject.followUp).toMatchObject({
      kind: "navigate", observed: true, persisted: true, storage: ["Google Analytics"],
      widgets: ["video", "map", "booking"],
    });
    expect(rows[prefix + "accept"].followUp).toMatchObject({
      kind: "reload", observed: true, requests: ["Google Analytics"], persisted: true,
    });
    for (const choice of ["withdraw", "partial"])
      expect(rows[prefix + choice].followUp).toMatchObject({
        kind: "return", observed: true, persisted: true,
        requests: choice === "withdraw" ? [] : ["Google Analytics"],
      });
    expect(rows[prefix + "withdraw"].requests).toEqual([]);
  }
  expect(JSON.stringify(rows)).not.toContain("PRIVATE_");
});

test("a redirect stays unobserved, a closed generic banner proves no persistence", async ({ playwright }) => {
  const { reads, rows } = await run(playwright, `
    <a href="/about">About</a>
    <div role="dialog">Cookies
      <button onclick="this.parentNode.remove()">Accept all</button>
      <button onclick="this.parentNode.remove()">Reject all</button>
    </div>`, () => Response.redirect("https://site.test/contact"), { device: "desktop" });
  expect(reads).toEqual(["https://site.test/", "https://site.test/about"]);
  expect(rows.reject.observed).toBe(true);
  expect(rows.reject.followUp).toEqual({
    kind: "navigate", observed: false, requests: [], storage: [], widgets: [], persisted: null,
  });
  expect(rows.accept.followUp).toMatchObject({ observed: true, persisted: null });
  expect(rows.withdraw.followUp.observed).toBe(false);
  expect(rows.partial.followUp.observed).toBe(false);
});
