import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  parseArgs, discover, googleMode, compareTemplates, remediation,
  inspectPages, templateKey, UsageError,
} from "../tools/inspect-pages.mjs";
import { inspectSite, target } from "../server/check-browser.mjs";

const fx = (n) => readFileSync(new URL("./fixtures/inspect-pages/" + n, import.meta.url), "utf8");
const site = target("https://shop.test/");
const xml = (body) => new Response(body, { headers: { "content-type": "application/xml" } });
const fixtureRead = (map) => async (u) =>
  map[u.href] ? xml(map[u.href]) : new Response("no", { status: 404 });
const sitemaps = {
  "https://shop.test/sitemap.xml": fx("sitemap-index.xml"),
  "https://shop.test/sitemap-pages.xml": fx("sitemap-pages.xml"),
};

test("approval is mandatory and must match the site host", () => {
  expect(() => parseArgs(["--site", "https://shop.test/"])).toThrow(UsageError);
  expect(() => parseArgs(["--site", "https://shop.test/", "--approve", "other.test"])).toThrow(/--approve shop.test/);
  expect(() => parseArgs(["--site", "https://shop.test/", "--approve", "shop.test", "--limit", "25"])).toThrow(/10, 50 or 100/);
  expect(() => parseArgs(["--site", "http://localhost/", "--approve", "localhost"])).toThrow(/public HTTPS/);
  expect(parseArgs(["--site", "https://shop.test/", "--approve", "shop.test", "--limit", "50"]).limit).toBe(50);
});

test("sitemap discovery stays same-origin HTTPS and honors the limit", async () => {
  const seen = [];
  const read = async (u, s) => (seen.push(u.href), fixtureRead(sitemaps)(u, s));
  const pages = await discover(site, { read, limit: 10, signal: new AbortController().signal });
  expect(pages.map((u) => u.href)).toEqual([
    "https://shop.test/",
    "https://shop.test/blog/alpha",
    "https://shop.test/blog/beta",
    "https://shop.test/blog/gamma?x=1&y=2",
  ]);
  expect(seen).not.toContain("https://evil.test/sitemap.xml");
  const two = await discover(site, { read, limit: 2, signal: new AbortController().signal });
  expect(two).toHaveLength(2);
  await expect(discover(site, { read, sitemap: "https://evil.test/s.xml", limit: 10 })).rejects.toThrow();
});

test("Google indicators separate basic, advanced, leak and missing", () => {
  const r = (scenario, hits = [], google = { default: { analytics_storage: "denied" } }) => ({ scenario, observed: true, hits, google, requests: [], storage: [] });
  expect(googleMode([r("initial"), r("reject"), r("accept", [{ gcs: "G111" }])])).toBe("basic");
  expect(googleMode([r("initial", [{ gcs: "G100" }]), r("accept", [{ gcs: "G111" }])])).toBe("advanced");
  expect(googleMode([r("initial", [{ gcs: "G111" }])])).toBe("leak");
  expect(googleMode([r("initial", [{ gcs: null, gcd: "abc12" }], {})])).toBe("missing");
  expect(googleMode([r("initial", [{ gcs: "G100" }], {})])).toBe("advanced");
  expect(googleMode([r("initial", [{ gcs: "G110" }])])).toBe("leak");
  expect(googleMode([r("initial", [{ gcs: "G1--" }])])).toBe("missing");
  expect(googleMode([r("initial", [], {})])).toBe("none");
  expect(googleMode([{...r("initial", [], {}), requests:["Google Analytics"]}])).toBe("missing");
  expect(googleMode([{...r("initial", [{gcs:"G100"}]),evidence:{truncated:true}}])).toBe("missing");
  expect(googleMode([r("initial", [{gcs:"G100"},{gcs:null,gcd:null}])])).toBe("missing");
});

test("template comparison flags drifted pages with actionable fixes", () => {
  const p = (url, fingerprint, extra = {}) => ({ url, template: templateKey(url), status: "observed", fingerprint, ...extra });
  const pages = [
    p("https://shop.test/blog/a", "basic||R"),
    p("https://shop.test/blog/b", "basic||R"),
    p("https://shop.test/blog/c", "leak|Meta Pixel|R", { google: "leak", preConsentVendors: ["Meta Pixel"] }),
  ];
  const t = compareTemplates(pages);
  expect(t).toEqual([{ key: "/blog/:slug", pages: 3, drift: ["https://shop.test/blog/c"] }]);
  const fix = remediation(pages[2]);
  expect(fix.join("\n")).toMatch(/consent','default'/);
  expect(fix.join("\n")).toMatch(/Meta Pixel/);
  expect(fix.join("\n")).toMatch(/Differs from its template/);
});

test("inspectPages runs only approved pages and reports per page", async () => {
  const calls = [];
  const fakeInspect = async (url) => {
    calls.push(url.href);
    if (url.pathname === "/blog/beta") throw Error("budget");
    const pre = url.pathname === "/blog/gamma" ? [{ gcs: "G100" }] : [];
    return { origin: site.origin, results: [
      { scenario: "initial", observed: true, hits: pre, google: { default: { analytics_storage: "denied" } }, requests: [], storage: [] },
      { scenario: "reject", observed: true, hits: pre, google: {}, requests: [], storage: [] },
      { scenario: "accept", observed: true, hits: [{ gcs: "G111" }], google: {}, requests: ["Google Analytics"], storage: [] },
    ] };
  };
  const opts = parseArgs(["--site", "https://shop.test/", "--approve", "shop.test"]);
  const dry = await inspectPages({ ...opts, dryRun: true }, { read: fixtureRead(sitemaps) });
  expect(dry.pages).toHaveLength(4);
  const report = await inspectPages(opts, { read: fixtureRead(sitemaps), launch: async () => ({}), inspectSite: fakeInspect });
  expect(calls).toHaveLength(4);
  expect(report.format).toBe("consentui-inspect-pages/1");
  expect(report.summary).toMatchObject({ pages: 4, unavailable: 1, google: { basic: 2, advanced: 1 } });
  const gamma = report.pages.find((p) => p.url.includes("gamma"));
  expect(gamma.google).toBe("advanced");
  expect(gamma.afterScroll.scrolled).toBe(false);
  expect(gamma.googleNote).toMatch(/cookieless pings/);
  expect(gamma.remediation).toEqual([expect.stringContaining("Differs from its template")]);
});

test.setTimeout(120000);
test("after-scroll evidence: scroll-loaded tag is caught before consent (fixture, no network)", async ({ playwright }) => {
  const page = `<!doctype html><body style="height:5000px">
    <script>addEventListener("scroll",()=>{if(window.__t)return;window.__t=1;
      new Image().src="https://www.google-analytics.com/g/collect?v=2&tid=G-X&gcs=G111";
      document.cookie="_ga=GA1.1.1;path=/";},{passive:true});</script>`;
  const read = async (u) => u.hostname === "shop.test" && u.pathname === "/"
    ? new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } })
    : new Response("", { status: 204 });
  const report = await inspectSite(site, {
    launch: () => playwright.chromium.launch(), scroll: true,
    read, signal: AbortSignal.timeout(50000), journey: true,
  });
  const initial = report.results.find((r) => r.scenario === "initial");
  expect(initial.observed).toBe(true);
  expect(initial.afterScroll).toEqual({scrolled:true,vendors:["Google Analytics"]});
  expect(googleMode(report.results)).toBe("leak");
  const control = await inspectSite(site, {
    launch: () => playwright.chromium.launch(),
    read, signal: AbortSignal.timeout(50000), journey: true,
  });
  expect(googleMode(control.results)).not.toBe("leak");
});
