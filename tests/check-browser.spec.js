import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { inspectSite, target } from "../server/check-browser.mjs";

const sdk = readFileSync("public/index.js");
const css = readFileSync("public/style.css");
const site = target("https://shop.test/");

function inspect(browserType, read) {
  return inspectSite(site, {
    launch: () => browserType.launch(),
    signal: new AbortController().signal,
    read,
  });
}

function html(body) {
  return new Response("<!doctype html><body>" + body, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

test("ConsentUI choices isolate requests, Google states and catalog evidence", async ({
  playwright,
  page,
}) => {
  const reads = [];
  const report = await inspect(playwright.chromium, async (url) => {
    reads.push(url.href);
    switch (url.pathname) {
      case "/":
        return Response.redirect("https://www.shop.test/start", 301);
      case "/index.js":
        return new Response(sdk, {
          headers: { "content-type": "text/javascript" },
        });
      case "/style.css":
        return new Response(css, { headers: { "content-type": "text/css" } });
      case "/start":
        return html(`
          <link rel="stylesheet" href="/style.css">
          <script type="module">
            import { mountConsent, googleConsent } from "/index.js";
            window.dataLayer = [];
            const update = googleConsent((...args) => dataLayer.push(args), true);
            document.cookie = "_fbp=PRIVATE_VALUE; path=/";
            mountConsent({
              policyVersion: "v1", vendors: "Google Analytics", privacyUrl: "/privacy",
              purposes: ["analytics", "marketing"],
              onChange(state) {
                update(state);
                if (state.analytics) {
                  localStorage.setItem("_ga_PRIVATE_SUFFIX", "PRIVATE_VALUE");
                  fetch("https://www.google-analytics.com/g/collect?gcs=G111&gcd=13r3r3r3r5&cid=PRIVATE_ID").catch(() => {});
                } else {
                  localStorage.removeItem("_ga_PRIVATE_SUFFIX");
                }
              }
            });
          </script>`);
      default:
        throw Error("Unexpected read");
    }
  });
  expect(report.origin).toBe("https://www.shop.test");
  expect(reads.sort()).toEqual([
    "https://shop.test/",
    "https://www.shop.test/index.js",
    "https://www.shop.test/start",
    "https://www.shop.test/style.css",
  ]);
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
  expect(report.results.map((r) => r.scenario)).toEqual([
    "initial",
    "reject",
    "accept",
    "withdraw",
    "mobile",
  ]);
  for (const result of report.results) {
    const accepted = result.scenario === "accept";
    expect(result.observed, result.scenario).toBe(true);
    expect(result.google).toEqual({
      default: denied,
      update: accepted ? granted : denied,
    });
    expect(result.requests).toEqual(accepted ? ["Google Analytics"] : []);
    expect(result.hits).toEqual(
      accepted ? [{ gcs: "G111", gcd: "13r3r3r3r5" }] : [],
    );
    expect(result.storage.sort()).toEqual(
      accepted ? ["Google Analytics", "Meta Pixel"] : ["Meta Pixel"],
    );
  }
  expect(report.suggestions.vendors).toEqual(
    expect.arrayContaining([
      { name: "Google Analytics", purpose: "analytics" },
      { name: "Meta Pixel", purpose: "marketing" },
    ]),
  );
  expect(report.suggestions.cookies).toEqual(
    expect.arrayContaining([
      { name: "_ga", vendor: "Google Analytics", purpose: "analytics" },
      { name: "_fbp", vendor: "Meta Pixel", purpose: "marketing" },
    ]),
  );
  expect(JSON.stringify(report)).not.toContain("PRIVATE_");
  for (const [device, dimensions] of [
    ["desktop", [1280, 800]],
    ["mobile", [390, 844]],
  ]) {
    const size = await page.evaluate(async (jpeg) => {
      const image = new Image();
      image.src = "data:image/jpeg;base64," + jpeg;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }, report.screenshots[device]);
    expect(size).toEqual(dimensions);
  }
});

test("unavailable actions cannot claim observations from page load", async ({
  playwright,
}) => {
  const report = await inspect(playwright.chromium, async () =>
    html(`<script>localStorage.setItem("_ga", "PRIVATE_VALUE")</script>
          <form><button class="cc-allow">Accept</button></form>`),
  );
  for (const scenario of ["reject", "accept", "withdraw"]) {
    expect(report.results.find((r) => r.scenario === scenario)).toEqual({
      scenario,
      observed: false,
      requests: [],
      storage: [],
      google: {},
      hits: [],
    });
  }
});

test("off-site redirects stop before a second read", async ({ playwright }) => {
  const reads = [];
  await expect(
    inspect(playwright.chromium, async (url) => {
      reads.push(url.href);
      return Response.redirect("https://other.test/");
    }),
  ).rejects.toThrow("redirect");
  expect(reads).toEqual([site.href]);
});

test("replayed cookies clear on withdrawal and partial Consent Mode updates compose", async ({
  playwright,
}) => {
  const report = await inspect(
    playwright.chromium,
    async () =>
      new Response(
        `<body>
 <button id="onetrust-accept-btn-handler" onclick="this.hidden=true">Yes</button>
 <button class="ot-sdk-show-settings" onclick="this.nextElementSibling.hidden=false">Open</button>
 <button hidden id="reject-all-handler" onclick="this.hidden=true;document.cookie='_ga=; Max-Age=0; path=/'">Reject</button>
 <script>window.dataLayer=[['consent','update',{analytics_storage:'granted'}],['consent','update',{ad_storage:'denied'}]]</script>`,
        {
          headers: {
            "content-type": "text/html",
            "set-cookie": "_ga=PRIVATE; Path=/",
          },
        },
      ),
  );
  expect(report.results[0].storage).toContain("Google Analytics");
  expect(report.results[3].storage).not.toContain("Google Analytics");
  expect(report.results[3].google.update).toEqual({
    analytics_storage: "granted",
    ad_storage: "denied",
  });
});
test("extra confirmation cannot be counted as acceptance", async ({
  playwright,
}) => {
  const report = await inspect(playwright.chromium, async () =>
    html(
      '<div class="consentui"><div class="cu-actions"><button>Reject</button><button>Confirm age first</button></div></div>',
    ),
  );
  expect(report.results[2].observed).toBe(false);
  expect(report.results[3].observed).toBe(false);
});

test("late banner requests stay in the pre-choice phase and font parameters are not consent signals", async ({ playwright }) => {
  const report = await inspect(playwright.chromium, async url =>
    url.hostname === "shop.test" ? html(`<script>
      window.dataLayer = [
        ["consent", "default", {analytics_storage:"denied", region:["FR"]}],
        ["consent", "default", {analytics_storage:"granted"}],
        ["consent", "update", {ad_storage:"denied"}]
      ];
      setTimeout(() => {
        const image = new Image();
        image.src = "https://fonts.gstatic.com/s/example.woff2?gcs=G111";
        new Image().src = "https://www.googletagmanager.com/gtag/js?id=G-TEST&gcs=G111";
      }, 1550);
      setTimeout(() => {
        document.body.insertAdjacentHTML("beforeend",
          '<button class="cc-allow" onclick="this.hidden=true">Accept</button><button class="cc-deny" onclick="this.hidden=true">Reject</button>');
      }, 1900);
    </script>`) : new Response("fixture"));
  const row = key => report.results.find(r => r.scenario === key);
  expect(row("initial").google).toEqual({update:{ad_storage:"denied"}});
  expect(row("initial").requests).toContain("Google Fonts");
  expect(row("initial").hits).toEqual([]);
  for (const action of ["accept", "reject"]) {
    expect(row(action).observed).toBe(true);
    expect(row(action).requests).not.toContain("Google Fonts");
  }
});
