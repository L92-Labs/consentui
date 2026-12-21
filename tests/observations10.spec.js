import { expect, test } from "@playwright/test";
import { installObserver, observations, readGoogleQueues } from "../server/check-observations.mjs";

const ga = "Google Analytics";
const name = "_ga_PRIVATE";

test("a same-name setter is not proof of a cookie extension or a successful write", () => {
  const recorder = observations();
  const cookie = { name, value: "PRIVATE", path: "/", domain: "PRIVATE", expires: 100 };
  const event = { store: "cookie", name, action: "setter-attempt", firstParty: true, ms: 2.7 };
  const attempt = { writes: [event], events: [event] };
  const first = recorder.checkpoint([], attempt);
  expect(first.storage).toEqual([]);
  expect(first.lifecycle).toEqual([{ store: "cookie", action: "setter-attempt", vendor: ga,
    writer: "First party", writerKind: "first-party", ms: 3 }]);
  expect(recorder.checkpoint([cookie]).lifecycle[0].action).toBe("created");
  const same = recorder.checkpoint([{ ...cookie, value: "changed" }], attempt);
  expect(same.storage).toEqual([{ action: "retained", vendor: ga }]);
  expect(same.lifecycle.map(row => row.action)).toEqual(["retained", "setter-attempt"]);
  const legacy = recorder.checkpoint([cookie], { writes: [event] });
  expect(legacy.lifecycle).toEqual(same.lifecycle);
  expect(legacy.storage[0].action).toBe("renewed");
  const incomplete = recorder.checkpoint([cookie], { writes: [event] }, new Set(), { elapsedMs: 10 });
  expect(incomplete.storage[0].action).toBe("retained");
  const extended = recorder.checkpoint([{ ...cookie, expires: 110 }]);
  expect(extended.lifecycle).toEqual([{ store: "cookie", vendor: ga, action: "expiry-extended" }]);
  expect(extended.storage[0].action).toBe("renewed");
  const moved = recorder.checkpoint([{ ...cookie, expires: 200, path: "/PRIVATE" }]);
  expect(moved.lifecycle.map(row => row.action)).toEqual(["created", "deleted"]);
  recorder.checkpoint([{ ...cookie, expires: -1 }]);
  expect(recorder.checkpoint([cookie]).lifecycle[0].action).toBe("retained");
  expect(JSON.stringify([first, same, extended, moved])).not.toMatch(/PRIVATE|changed/);
});

test("storage snapshots compare keys privately and tolerate missing and capped samples", () => {
  const recorder = observations();
  const checkpoint = data => recorder.checkpoint([], {}, new Set(), undefined, data).lifecycle ?? [];
  const before = { local: [name, "UNKNOWN"], session: [name], idb: [name] };
  expect(checkpoint(before).map(row => row.store)).toEqual(["localStorage", "sessionStorage", "indexedDB"]);
  const after = checkpoint({ local: [name + "2"], session: [], idb: [name] });
  expect(after).toEqual([
    { store: "localStorage", action: "created", vendor: ga },
    { store: "localStorage", action: "deleted", vendor: ga },
    { store: "sessionStorage", action: "deleted", vendor: ga },
    { store: "indexedDB", action: "retained", vendor: ga },
  ]);
  expect(checkpoint({ local: Array(300).fill("UNKNOWN"), session: null, idb: null })).toEqual([]);
  expect(checkpoint(before)).toEqual([]);
  expect(checkpoint({ ...before, idb: [] }).at(-1)).toEqual({ store: "indexedDB", action: "deleted", vendor: ga });
});

test("incomplete store coverage persists for one delta and cannot manufacture deletion", () => {
  const recorder = observations();
  const complete = { local: [name], session: [], idb: [name] };
  const checkpoint = (cookies, data) => recorder.checkpoint(cookies, { events: [] }, undefined, undefined, data);
  expect(checkpoint([{ name }], complete).incompleteStores).toBeUndefined();
  const gap = checkpoint(null, { local: null, session: [], idb: Array(100).fill(name) });
  expect(gap.incompleteStores).toEqual(["cookie", "localStorage", "indexedDB"]);
  expect(gap.lifecycle).toBeUndefined();
  const recovery = checkpoint([], { local: [], session: [], idb: [] });
  expect(recovery.incompleteStores).toEqual(gap.incompleteStores);
  expect(recovery.lifecycle).toBeUndefined();
  expect(checkpoint([], complete).incompleteStores).toBeUndefined();
  expect(observations().checkpoint([]).incompleteStores).toBeUndefined();
});

test("browser and projection limits mark only affected stores and discard arbitrary store names", async ({ page }) => {
  await page.addInitScript(installObserver);
  await page.route("**/*", route => route.fulfill({ contentType: "text/html", body: "<body>" }));
  await page.goto("https://shop.test/");
  const sample = await page.evaluate(() => {
    for (let i = 0; i < 200; i++) localStorage.getItem("other");
    sessionStorage.setItem("_ga_PRIVATE", "PRIVATE");
    return window.__consentObservation();
  });
  expect(sample.incompleteStores).toEqual(["sessionStorage"]);
  expect(await page.evaluate(() => window.__consentObservation().incompleteStores)).toEqual([]);
  const data = { local: [], session: [], idb: [] };
  sample.incompleteStores.push("PRIVATE");
  const recorder = observations();
  const checkpoint = s => recorder.checkpoint([], s, undefined, undefined, data);
  expect(checkpoint(sample).incompleteStores).toEqual(["sessionStorage"]);
  expect(checkpoint({}).incompleteStores).toEqual(["sessionStorage"]);
  expect(checkpoint({}).incompleteStores).toBeUndefined();
  const events = Array.from({ length: 200 }, (_, ms) => ({ store: "cookie", name, ms, action: "setter-attempt" }));
  const capped = recorder.checkpoint([], { events }, undefined, undefined, { ...data, local: [name] });
  expect(capped.lifecycle).toHaveLength(200);
  expect(capped.incompleteStores).toEqual(["cookie"]);
  expect(JSON.stringify(capped)).not.toContain("PRIVATE");
});

test("real browser storage methods preserve results and attribute script attempts only", async ({ page }) => {
  await page.addInitScript(installObserver);
  await page.route("**/*", route => route.fulfill({ contentType: "text/html", body: `<script>
    localStorage.setItem("_ga_PRIVATE", "PRIVATE");
    window.saved = localStorage.getItem("_ga_PRIVATE");
    sessionStorage.setItem("_ga_PRIVATE", "PRIVATE");
    sessionStorage.removeItem("_ga_PRIVATE");
    indexedDB.deleteDatabase("_ga_PRIVATE");
    document.cookie = "_ga_PRIVATE=PRIVATE";
  </script>` }));
  await page.goto("https://shop.test/");
  expect(await page.evaluate(() => window.saved)).toBe("PRIVATE");
  const sample = await page.evaluate(() => window.__consentObservation());
  const rows = observations().checkpoint([], sample).lifecycle;
  expect(rows.map(({ store, action }) => [store, action])).toEqual([
    ["localStorage", "setter-attempt"], ["localStorage", "read"], ["sessionStorage", "setter-attempt"],
    ["sessionStorage", "delete-attempt"], ["indexedDB", "delete-attempt"], ["cookie", "setter-attempt"],
  ]);
  expect(rows.every(row => row.writerKind === "first-party" && Number.isInteger(row.ms))).toBe(true);
  expect(JSON.stringify(rows)).not.toMatch(/PRIVATE|shop\.test/);
  expect(await page.evaluate(() => window.__consentObservation().events)).toEqual([]);
});

test("writer classification and request timing reject untrusted labels and invalid clocks", () => {
  const recorder = observations();
  const params = new URLSearchParams("id=GTM-PRIVATE");
  const host = "www.googletagmanager.com";
  recorder.request("Google Tag Manager", params, "", { host, path: "/gtm.js", kind: "script", ms: 1 });
  recorder.request(ga, params, "", { host: "www.google-analytics.com", kind: "script", ms: 1 });
  recorder.request(ga, params, "", { kind: "fetch", ms: 4.6 });
  recorder.request(ga, params, "", { kind: "image", ms: 99 });
  recorder.request("PRIVATE", params, "", { kind: "xhr", ms: 5 });
  const events = [host, "www.google-analytics.com", "PRIVATE"].map(host =>
    ({ host, name, store: "cookie", action: "setter-attempt", writer: "PRIVATE", ms: 4 }));
  const row = recorder.checkpoint([], { events: [...events, { ...events[0], action: "PRIVATE" }] }, new Set(),
    { elapsedMs: 10, actionStartMs: 7, actionEndMs: 8 }, { queueIndicators: ["PRIVATE"] });
  expect(row.lifecycle.map(e => e.writerKind)).toEqual(["tag-manager", "vendor", undefined]);
  expect(row.timing).toEqual({ elapsedMs: 10, actionStartMs: 7, actionEndMs: 8, requests: [{ vendor: ga, ms: 5 }] });
  expect(JSON.stringify(row)).not.toMatch(/PRIVATE|google-analytics\.com|googletagmanager\.com/);
  expect(recorder.checkpoint([], {}, undefined, { elapsedMs: 10, actionStartMs: 7, actionEndMs: 6 }).timing)
    .toEqual({ elapsedMs: 10, requests: [] });
});

test("bundled Google reader honors explicit queue names, redacts flags and avoids merging queue histories", async ({ page }) => {
  const { build } = await import("esbuild");
  const { outputFiles } = await build({
    stdin: { contents: 'export {readGoogleQueues} from "./server/check-observations.mjs"', resolveDir: process.cwd() },
    write: false, bundle: true, keepNames: true, format: "esm", target: "es2022",
  });
  const bundled = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  await page.route("**/*", route => route.abort());
  await page.setContent(`<script src="https://www.googletagmanager.com.invalid/gtm.js?id=GTM-X&l=PRIVATE"></script>
    <script>window.PRIVATE = [
      ["consent","default",{analytics_storage:"denied",wait_for_update:500}],
      ["set","ads_data_redaction",true], ["set",{url_passthrough:true}], ["config","G-PRIVATE"],
      ["consent","update",{ad_storage:"PRIVATE",analytics_storage:"granted"}]
    ]</script>`);
  expect((await page.evaluate(readGoogleQueues)).sequence).toEqual([]);
  await page.evaluate(() => { document.scripts[0].src = "https://www.googletagmanager.com/gtm.js?id=GTM-X&l=PRIVATE"; });
  const data = await page.evaluate(bundled.readGoogleQueues);
  expect(data.google).toEqual({ default: { analytics_storage: "denied" }, update: { analytics_storage: "granted" } });
  expect(data.sequence).toEqual(["default", "config", "update"]);
  expect(observations().checkpoint([], {}, undefined, undefined, data).indicators.sort())
    .toEqual(["ads-data-redaction", "custom-queue", "url-passthrough", "wait-for-update"]);
  expect(JSON.stringify(data)).not.toContain("PRIVATE");
  await page.evaluate(() => { window.dataLayer = [["consent", "default", { ad_storage: "granted" }]]; });
  expect(await page.evaluate(readGoogleQueues)).toMatchObject({ google: {}, sequence: [], truncated: true });
});
