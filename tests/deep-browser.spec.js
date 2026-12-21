import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { inspectSite, target } from "../server/check-browser.mjs";

const sdk = readFileSync("public/index.js");
const home = target("https://fixture.test/");
const html = body => new Response("<!doctype html><body>" + body, {
  headers: { "content-type": "text/html" },
});

async function inspect(playwright, options = {}) {
  const reads = [];
  const report = await inspectSite(home, {
    launch: () => playwright.chromium.launch(),
    signal: AbortSignal.timeout(85000), journey: true, deep: true,
    ...options,
    read: async url => {
      reads.push(url.href);
      if (url.href === home.href) return html(`
        <a href="https://other.test/about">Other</a>
        <a href="/about?PRIVATE_ID">Link with query</a>
        <a href="/about">About</a>
        <script type="module">
          import { mountConsent } from "/sdk.js";
          const send = gcs => fetch("https://www.google-analytics.com/g/collect?cid=PRIVATE_ID&gcs=" + gcs)
            .catch(() => {});
          setTimeout(() => send("G100"), 12000);
          mountConsent({
            policyVersion: "v1", privacyUrl: "/privacy", vendors: "Google Analytics",
            purposes: ["analytics", "marketing", "preferences"],
            onChange(state) {
              if (state.analytics) send(state.marketing ? "G111" : "G101");
              if (state.marketing) document.cookie = "_fbp=PRIVATE_VALUE; path=/";
              if (state.preferences) localStorage.setItem("_ga_PRIVATE_ID", "PRIVATE_VALUE");
            }
          });
        </script>`);
      if (url.href === home.origin + "/sdk.js")
        return new Response(sdk, { headers: { "content-type": "text/javascript" } });
      if (url.href === home.origin + "/about")
        return html('<script>document.cookie = "_ga_PRIVATE_ID=PRIVATE_VALUE; path=/";</script>');
      throw Error("unexpected read");
    },
  });
  return { report, reads };
}

test("deep visits isolate both devices, late traffic, storage deltas and changes of mind", async ({ playwright }) => {
  test.setTimeout(90000);
  const { report, reads } = await inspect(playwright, {
    planRepeats: async () => ["reject", "reject", "PRIVATE_ID", "mobile", "accept"],
  });
  const { runs } = report.deep;
  expect(report.results).toHaveLength(10);
  expect(report.deep.requestSkips.external).toBeGreaterThan(0);
  expect(Object.values(report.deep.requestSkips).reduce((a, b) => a + b, 0)).toBe(report.skipped);
  expect(reads).toEqual([home.href, home.origin + "/sdk.js", home.origin + "/about"]);
  expect(JSON.stringify(report)).not.toContain("PRIVATE_");
  for (const prefix of ["", "mobile-"]) {
    const run = action => runs.find(r => r.scenario === prefix + action);
    expect(run("idle")).toMatchObject({ observed: true, gcs: ["G100"] });
    expect(run("idle").elapsedMs).toBeGreaterThanOrEqual(15000);
    expect(run("secondary")).toMatchObject({ observed: true, writes: ["Google Analytics"] });
    expect(run("marketing")).toMatchObject({ observed: true, writes: ["Meta Pixel"], gcs: [] });
    expect(run("preferences")).toMatchObject({ observed: true, writes: ["Google Analytics"] });
    expect(run("reject-accept")).toMatchObject({ observed: true, gcs: ["G111"] });
    expect(run("accept-restrict")).toMatchObject({ observed: true, gcs: ["G101"], writes: [] });
    const base = report.results.find(row => row.scenario === prefix + "accept");
    const { actionStartMs, actionEndMs, elapsedMs } = base.observations.timing;
    expect(actionStartMs).toBeGreaterThan(0);
    expect(actionEndMs).toBeGreaterThanOrEqual(actionStartMs);
    expect(elapsedMs).toBeGreaterThanOrEqual(actionEndMs);
    expect(base.observations.timing.requests).toContainEqual({
      vendor: "Google Analytics", ms: expect.any(Number),
    });
  }
  expect(runs.filter(r => r.scenario === "reject" && r.observed)).toHaveLength(2);
  expect(runs.filter(r => r.scenario === "mobile-initial" && r.observed)).toHaveLength(2);
  expect(runs.some(r => r.scenario === "accept")).toBe(false);
});

test("exhausted budget skips all optional checks without changing base results", async ({ playwright }) => {
  const { report, reads } = await inspect(playwright, { deepBudgetMs: 0, device: "desktop" });
  expect(report.results).toHaveLength(5);
  expect(report.deep.skipped).toEqual({ budget: report.deep.runs.length });
  expect(report.deep.runs.length).toBeGreaterThanOrEqual(6);
  for (const run of report.deep.runs)
    expect(run).toMatchObject({ observed: false, reason: "budget", requests: [], writes: [], gcs: [] });
  expect(reads).toEqual([home.href, home.origin + "/sdk.js"]);
});

test("abort during the optional phase preserves the completed journey", async ({ playwright }) => {
  const controller = new AbortController();
  const { report } = await inspect(playwright, {
    device: "desktop", signal: controller.signal,
    planRepeats: async () => {
      setTimeout(() => controller.abort(), 100);
      throw Error("PRIVATE_ID");
    },
  });
  expect(report.results.map(row => row.scenario)).toEqual(["initial", "reject", "accept", "withdraw", "partial"]);
  expect(report.deep.skipped).toEqual({ aborted: report.deep.runs.length });
  expect(report.deep.runs.length).toBeGreaterThanOrEqual(6);
  expect(JSON.stringify(report)).not.toContain("PRIVATE_");
});

test("withdrawal evidence starts at save and never infers changes across an unreadable store", async ({ playwright }) => {
  test.setTimeout(90000);
  const report = await inspectSite(home, {
    launch: () => playwright.chromium.launch(), signal: AbortSignal.timeout(85000),
    journey: true, device: "desktop", deep: true,
    read: async url => {
      if (url.href !== home.href) throw Error("unexpected read");
      return html(`
        <div id="ckieBnr_banner">
          <div id="btn_option_deny_banner"><p>Continue without accepting</p></div>
          <button id="btn_accept_banner">Accept all</button>
          <button id="btn_custom_banner">See the details, purpose by purpose</button>
        </div>
        <button id="trigger-cookie-banner">Cookie settings</button>
        <div id="ckieBnr_customize" hidden>
          <button id="btn_register_customize">Save</button>
        </div>
        <script>
          const get = id => document.getElementById(id);
          const banner = get("ckieBnr_banner"), menu = get("ckieBnr_customize");
          const keys = ["mandatory", "audience", "personalization", "ads", "linkCrm", "screenRecord"];
          const session = window.sessionStorage;
          session.setItem("_ga_PRIVATE_ID", "PRIVATE_VALUE");
          let editing = false, reopening = false;
          Object.defineProperty(window, "sessionStorage", { get() {
            if (editing) throw Error("unavailable");
            return session;
          } });
          const controls = keys.map((key, index) => {
            const row = document.createElement("div");
            row.id = "switch_p_" + key;
            row.innerHTML = '<label class="switch"><input type="checkbox"></label>';
            menu.append(row);
            const box = row.querySelector("input");
            box.checked = box.disabled = index < 2;
            box.onchange = () => {
              editing = true;
              localStorage.setItem("_ga_PRIVATE_ID", "PRIVATE_VALUE");
              fetch("https://www.google-analytics.com/g/collect?gcs=G111").catch(() => {});
            };
            return box;
          });
          window.dataLayer = [];
          const commit = all => {
            if (all !== undefined) controls.forEach((box, i) => box.checked = i < 2 || all);
            const purposes = Object.fromEntries(keys.map((key, i) => ["p_" + key, controls[i].checked]));
            dataLayer.push({ event: "consentRegistered", purposes });
            banner.hidden = menu.hidden = true;
            editing = all === false;
            if (reopening) {
              document.cookie = "_fbp=PRIVATE_VALUE; path=/";
              fetch("https://www.facebook.com/tr/?id=PRIVATE_ID").catch(() => {});
            }
          };
          get("btn_accept_banner").onclick = () => commit(true);
          get("btn_option_deny_banner").onclick = () => commit(false);
          get("btn_register_customize").onclick = () => commit();
          get("btn_custom_banner").onclick = get("trigger-cookie-banner").onclick = () => {
            reopening = banner.hidden;
            banner.hidden = true;
            menu.hidden = false;
          };
        </script>`);
    },
  });
  const rejected = report.results.find(row => row.scenario === "reject");
  expect(rejected.observations.incompleteStores).toEqual(["sessionStorage"]);
  expect(rejected.replay.events.find(event => event.kind === "storage").removed.sessionStorage).toEqual([]);
  const row = report.results.find(row => row.scenario === "withdraw");
  expect(row).toMatchObject({
    observed: true, requests: ["Meta Pixel"], hits: [],
    observations: { timing: { finalBoundary: true }, incompleteStores: ["sessionStorage"] },
  });
  const snapshot = row.replay.events.find(event => event.kind === "storage");
  expect(snapshot.added).toMatchObject({ localStorage: [], sessionStorage: [], cookie: ["Meta Pixel"] });
  expect(snapshot.removed.sessionStorage).toEqual([]);
  expect(row.replay.events.filter(event => event.kind === "request").map(event => event.vendor)).toEqual(["Meta Pixel"]);
  const repeats = report.deep.runs.filter(run => run.scenario === "withdraw");
  expect(repeats).toHaveLength(2);
  for (const repeat of repeats) expect(repeat).toMatchObject({
    observed: true, finalBoundary: true, incompleteStores: ["sessionStorage"],
    requests: ["Meta Pixel"], writes: ["Meta Pixel"], gcs: [],
  });
  expect(JSON.stringify(report)).not.toContain("PRIVATE_");
});
