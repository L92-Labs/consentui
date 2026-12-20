import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { EventEmitter } from "node:events";
import { scanVendors as vendors } from "../public/signals.js";
import { audit, requestVendor } from "../tools/audit.mjs";
import { googleCheck, delivery, observe } from "../tools/verification.mjs";
import { summary } from "../server/monitor.mjs";
import { monitorEvidence } from "../tools/scan-evidence.mjs";

test("public directory covers the scanner without JavaScript, filters locally and fits phones", async ({
  page,
}) => {
  const data = JSON.parse(readFileSync("docs/detectors.json"));
  expect(data.entries.map((v) => v.name).sort()).toEqual(
    vendors.map((v) => v.name).sort(),
  );
  const html = readFileSync("docs/detectors.html", "utf8");
  for (const entry of data.entries)
    expect(html).toContain('id="' + entry.slug + '"');
  expect(
    JSON.parse(html.match(/application\/ld\+json">(.+)<\/script>/)[1])
      .numberOfItems,
  ).toBe(vendors.length);
  await page.goto(pathToFileURL("docs/detectors.html").href);
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await page.locator("input").fill("GA4");
  await expect(page.locator("article:visible")).toHaveCount(1);
  await page.locator("select").selectOption("booking");
  await expect(page.getByRole("status")).toContainText("No matches");
  await page.getByText("Clear", { exact: true }).click();
  await page.locator("select").selectOption("booking");
  await expect(page.locator("article:visible")).toHaveCount(21);
  await page.evaluate(() => (location.hash = "datadog-rum"));
  await expect(page.locator("#datadog-rum")).toBeVisible();
});

test("defaults, updates, missing evidence and delivery trust boundaries", () => {
  const denied = { type: "default", values: Array(4).fill("denied") };
  const update = { type: "update", values: ["granted", null, null, null] };
  const allowed = ["analytics"];
  expect(googleCheck([denied, update], allowed)).toBe("checked");
  expect(googleCheck([{ type: "dispatch" }, denied], [])).toBe("review");
  expect(googleCheck([denied, update], [])).toBe("review");
  expect(
    googleCheck(
      [denied, { type: "update", values: ["granted", "granted", null, null] }],
      allowed,
    ),
  ).toBe("review");
  expect(googleCheck([], [], "basic", false, true)).toBe("withheld");
  expect(googleCheck([], [], "advanced", false, true)).toBe("review");
  expect(googleCheck([], [], "auto", false)).toBe("unverified");
  const url = new URL("https://site.example");
  const sample = {
    request: () => ({ method: () => "POST", redirectedFrom: () => null }),
    url: () => url.href,
    ok: () => true,
    headers: () => ({
      "x-consentui-vendor": "Google Analytics",
      "x-consentui-delivery": "confirmed",
    }),
  };
  expect(delivery(sample, url).status).toBe("confirmed");
  for (const overrides of [
    { url: () => "https://third.example/" },
    {
      headers: () => ({
        "x-consentui-vendor": "unknown",
        "x-consentui-delivery": "confirmed",
      }),
    },
    { ok: () => false },
    { request: () => ({ method: () => "GET" }) },
    { request: () => ({ method: () => "POST", redirectedFrom: () => true }) },
  ])
    expect(delivery({ ...sample, ...overrides }, url)).toBeUndefined();
  expect(
    requestVendor(new URL("https://www.youtube.com/watch?v=example")),
  ).toBeUndefined();
});

test("image pixels and replay after withdrawal trigger review with no raw URLs", async () => {
  const page = new EventEmitter();
  page.evaluate = async () => [];
  const tracker = observe(page, new URL("https://example.org"), {
    verifyServer: true,
  });
  await tracker.beforeWithdrawal(new Set(["PostHog Session Replay"]));
  page.emit("request", {
    resourceType: () => "image",
    url: () => "https://www.facebook.com/tr?private",
  });
  page.emit("response", {
    request: () => ({ method: () => "POST", redirectedFrom: () => null }),
    url: () => "https://example.org/",
    ok: () => true,
    headers: () => ({
      "x-consentui-vendor": "Meta Pixel",
      "x-consentui-delivery": "forwarded",
    }),
  });
  page.evaluate = async (f) =>
    String(f).includes("indexedDB") ? { links: [] } : [];
  const result = tracker.finish(
    await tracker.snapshot(),
    "withdraw",
    undefined,
    new Set(["Datadog Session Replay"]),
  );
  expect(result).toMatchObject({
    server: "review",
    pixels: ["Meta Pixel"],
    replayBeforeWithdrawal: ["PostHog Session Replay"],
    replayConcern: true,
  });
  expect(JSON.stringify(result)).not.toContain("private");
});

test("real choices verify Google, QA relay, storage and booking handoff without navigating", async () => {
  test.setTimeout(150000);
  const server = createServer((req, res) => {
    if (req.url === "/style.css") {
      res.setHeader("Content-Type", "text/css");
      return res.end(readFileSync("dist/style.css"));
    }
    if (req.url === "/sdk.js") {
      res.setHeader("Content-Type", "text/javascript");
      return res.end(readFileSync("dist/index.js"));
    }
    if (req.method === "POST") {
      res.setHeader("X-ConsentUI-Vendor", "Google Analytics");
      res.setHeader(
        "X-ConsentUI-Delivery",
        req.url === "/allowed" ? "forwarded" : "blocked",
      );
      return res.end();
    }
    res.setHeader("Content-Type", "text/html");
    res.end(`<!doctype html><link rel="stylesheet" href="/style.css"><body><a href="https://be.synxis.com/?_gl=private-marker">Reserve</a>
  <iframe srcdoc="preview" src="https://www.youtube.com/embed/private-marker"></iframe>
  <script type="module">
  import {mountConsent} from "/sdk.js";
  indexedDB.open("_ga_private-marker");caches.open("private-marker");
  window.dataLayer=[];
  function gtag(){dataLayer.push(arguments)}
  gtag("consent","default",{analytics_storage:"denied",ad_storage:"denied",ad_user_data:"denied",ad_personalization:"denied"});
  fetch("/blocked",{method:"POST"});
  mountConsent({privacyUrl:"/privacy",policyVersion:"1",vendors:"",purposes:["analytics","replay","marketing"],onChange(c){
   gtag("consent","update",{analytics_storage:c.analytics?"granted":"denied"});
   fetch(c.analytics?"/allowed":"/blocked",{method:"POST"});
  }});
  </script>`);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const report = await audit("http://127.0.0.1:" + server.address().port, {
      observationMs: 600,
      googleMode: "advanced",
      verifyServer: true,
      checkReload: true,
    });
    expect(report.results).toHaveLength(5);
    for (const result of report.results) {
      expect(result.complete, JSON.stringify(result)).toBeTruthy();
      expect(result.verification).toMatchObject({
        google: "checked",
        server: "attested",
        databases: 1,
        caches: 1,
        bookingLinks: ["SynXis Booking Engine"],
        linker: ["SynXis Booking Engine"],
        frames: ["YouTube"],
        storageMatches: ["Google Analytics"],
      });
      expect(result.matches).not.toContain("SynXis Booking Engine");
      expect(result.matches).not.toContain("YouTube");
    }
    expect(
      report.results.find((r) => r.scenario === "withdraw").verification
        .afterReload.google,
    ).toBe("checked");
    expect(report.results[0].violations).toContain("Google Analytics");
    expect(JSON.stringify(report)).not.toContain("private-marker");
    const wire = monitorEvidence(report);
    expect(summary(wire).verification).toMatchObject({
      googleChecked: 5,
      serverAttested: 5,
      bookingLinks: 5,
    });
    wire.pageReports[0].verification.private = "private-marker";
    expect(JSON.stringify(summary(wire))).not.toContain("private-marker");
    wire.pageReports[0].verification.googleChecked = -1;
    expect(summary(wire)).toBeNull();
  } finally {
    server.close();
  }
});
