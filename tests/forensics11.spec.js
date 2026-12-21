import { test, expect } from "@playwright/test";
import { observations } from "../server/check-observations.mjs";
import { bannerSnapshot } from "../server/check-forensics.mjs";
import { inspectSite, target } from "../server/check-browser.mjs";

const vendor = "Google Analytics", name = "_ga_PRIVATE", host = "www.google-analytics.com";

test("storage deltas require a unique setter, matching private key and complete sample", () => {
  const event = { store: "localStorage", name, action: "setter-attempt", firstParty: true, ms: 7 };
  const run = (events, incompleteStores = []) => observations().checkpoint([], { events, incompleteStores }, undefined,
    { elapsedMs: 20 }, { local: [name], session: [], idb: [] }).lifecycle[0];
  expect(run([event])).toEqual({ vendor, store: "localStorage", action: "created", ms: 7,
    writer: "First party", writerKind: "first-party" });
  for (const events of [[event, event], [{ ...event, name: name + "2" }], [{ ...event, ms: 45 }],
    [{ ...event, firstParty: false, host: "PRIVATE" }], [{ ...event, store: "sessionStorage" }]])
    expect(run(events)).toEqual({ vendor, store: "localStorage", action: "created" });
  expect(run([event], ["localStorage"]).writer).toBeUndefined();
  const setter = { ...event, store: "cookie" };
  const jar = (cookies, responseCookies) => observations().checkpoint(cookies, { events: [setter], writes: [setter] },
    undefined, { elapsedMs: 20 }, { responseCookies }).lifecycle[0];
  expect(jar([{ name }]).writer).toBe("First party");
  expect(jar([{ name }], new Set([name])).writer).toBeUndefined();
  expect(jar([{ name }, { name, path: "/PRIVATE" }]).writer).toBeUndefined();
});

test("classify attempts by endpoint and compare browser clocks only when unambiguous", () => {
  const run = (times, data = {}) => {
    const recorder = observations();
    for (let i = 0; i < times.length; i++)
      recorder.request(vendor, new URLSearchParams("cid=PRIVATE&note=uid&gclid=PRIVATE"),
        '{"nested":{"sha256_email_address":"PRIVATE","session_id":"PRIVATE","PRIVATE":"email"}}',
        { host, path: "/g/collect", kind: "fetch", ms: 80 + i });
    return recorder.checkpoint([], {
      commands: [{ kind: "default", ms: 10 }, { kind: "update", ms: 20 }],
      starts: times.map(ms => ({ host, script: false, ms })),
    }, undefined, { elapsedMs: 100 }, data).forensics.requests;
  };
  for (const [ms, consentOrder] of [[5, "before-default"], [12, "after-default"], [21, "after-update"], [20, "unknown"]]) {
    const rows = run([ms]);
    expect(rows).toEqual([{ vendor, kind: "measurement", ms: 80, consentOrder,
      identifiers: ["client_id", "click_id", "hashed_contact", "session_id"] }]);
    expect(JSON.stringify(rows)).not.toContain("PRIVATE");
  }
  expect(run([5, 21]).every(r => r.consentOrder === "unknown")).toBe(true);
  expect(run([5], { customQueue: true })[0].consentOrder).toBe("unknown");
  const recorder = observations();
  for (const [kind, path] of [["script", "/analytics.js"], ["image", "/logo.png"], ["fetch", "/config.json"],
    ...Array(90).fill(["xhr", "/PRIVATE"])])
    recorder.request(vendor, new URLSearchParams(), null, { kind, path, ms: 1 });
  const report = recorder.checkpoint([], {}, undefined, { elapsedMs: 2 }).forensics;
  expect(report.truncated).toBe(true);
  expect(report.requests).toHaveLength(80);
  expect(report.requests.slice(0, 3).map(r => r.kind)).toEqual(["library", "asset", "configuration"]);
  expect(JSON.stringify(report)).not.toContain("PRIVATE");
});

test("bundled banner reader scopes visible purposes and reports viewport clipping", async ({ page }) => {
  const { build } = await import("esbuild");
  const { outputFiles } = await build({ stdin: { contents: 'export {bannerSnapshot} from "./server/check-forensics.mjs"',
    resolveDir: process.cwd() }, bundle: true, format: "esm", write: false, keepNames: true });
  const bundled = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  await page.setContent('<div role="dialog">Newsletter <button>Accept</button></div>');
  expect(await bannerSnapshot(page)).toBeUndefined();
  await page.setContent('<div id="onetrust-banner-sdk" style="width:150vw">Cookies PRIVATE. Mesure d’audience.' +
    '<span hidden>Marketing</span><span style="opacity:0">Essential</span>' +
    '<label><input type="checkbox" checked>Statistiques</label>' +
    '<button style="width:300px">Tout accepter</button><button>Refuser</button><button>Personnaliser</button></div>');
  expect(await bundled.bannerSnapshot(page)).toEqual({ cmp: "OneTrust", purposes: ["analytics"],
    accept: true, reject: true, settings: true, clipped: true, rejectSmaller: true, preselected: true });
});

test("replay reports timestamped script-created storage and blocked contact fields without payloads", async ({ playwright }) => {
  const reads = [];
  const report = await inspectSite(target("https://shop.test/"), {
    launch: () => playwright.chromium.launch(), signal: new AbortController().signal, journey: true, device: "desktop",
    read: async url => {
      reads.push(url.pathname);
      if (url.pathname === "/gtm.js")
        return new Response('document.cookie="_ga_PRIVATE=PRIVATE";localStorage.setItem("_ga_PRIVATE","PRIVATE");',
          { headers: { "content-type": "application/javascript" } });
      return new Response('<body><div id="cookie-banner">Cookies PRIVATE Analytics and advertising <button>Settings</button></div>' +
        '<script>window.dataLayer=[];dataLayer.push(["consent","default",{ad_storage:"denied"}]);</script>' +
        '<script src="https://www.googletagmanager.com/gtm.js?id=GTM-PRIVATE"></script>' +
        '<script>setTimeout(()=>fetch("https://www.google-analytics.com/g/collect?cid=PRIVATE", ' +
        '{method:"POST",body:"email=PRIVATE&phone_number=PRIVATE"}).catch(()=>{}),50)</script>',
      { headers: { "content-type": "text/html" } });
    },
  });
  expect(reads).toEqual(["/", "/gtm.js"]);
  const { forensics, lifecycle } = report.results[0].observations;
  expect(forensics.banner).toMatchObject({ cmp: "Unknown", purposes: ["analytics", "marketing"], settings: true });
  expect(forensics.requests).toContainEqual(expect.objectContaining({ kind: "measurement",
    identifiers: ["client_id", "phone", "email"], consentOrder: "after-default" }));
  for (const store of ["cookie", "localStorage"])
    expect(lifecycle).toContainEqual({ store, vendor, action: "created", ms: expect.any(Number),
      writer: "Google Tag Manager", writerKind: "tag-manager" });
  expect(JSON.stringify(report.results)).not.toContain("PRIVATE");
});
