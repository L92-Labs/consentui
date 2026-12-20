import { test, expect } from "@playwright/test";
import { inspectSite, target, storageCheckpoint } from "../server/check-browser.mjs";

const site = target("https://shop.test/");

test("storage checkpoints keep vendor names and counts only", () => {
  const first = storageCheckpoint({ cookie: ["_ga", "secret-session-id"], sessionStorage: ["_ga_X"] }, null);
  expect(first.stores.cookie).toEqual(["Google Analytics"]);
  expect(first.unrecognized.cookie).toBe(1);
  expect(first.added.sessionStorage).toEqual(["Google Analytics"]);
  const next = storageCheckpoint({ cookie: [] }, first.stores);
  expect(next.removed.cookie).toEqual(["Google Analytics"]);
  expect(JSON.stringify([first, next])).not.toContain("secret-session-id");
});

test("replay records relative, privacy-minimal events per scenario", async ({ playwright }) => {
  const report = await inspectSite(site, {
    launch: () => playwright.chromium.launch(),
    signal: new AbortController().signal,
    read: async (url) =>
      url.hostname === "shop.test"
        ? new Response(
            '<!doctype html><body><script>document.cookie="_ga=GA1.1.42";sessionStorage.setItem("private-token","v");</script>' +
              '<script src="https://www.googletagmanager.com/gtag/js?id=G-ABC123&uid=u-77"></script>',
            { headers: { "content-type": "text/html" } },
          )
        : new Response("window.dataLayer=window.dataLayer||[];dataLayer.push(['consent','default',{analytics_storage:'denied'}]);", {
            headers: { "content-type": "text/javascript" },
          }),
  });
  const initial = report.results.find((r) => r.scenario === "initial");
  const { replay } = initial;
  expect(replay).toMatchObject({ version: 1, mode: "simulation", clock: "relative-ms" });
  const kinds = replay.events.map((e) => e.kind);
  expect(kinds).toContain("request");
  expect(kinds).toContain("action");
  expect(kinds).toContain("storage");
  const ts = replay.events.map((e) => e.t);
  expect(ts).toEqual([...ts].sort((a, b) => a - b));
  expect(ts.every((t) => t % 100 === 0)).toBe(true);
  const req = replay.events.find((e) => e.kind === "request");
  expect(req).toMatchObject({ outcome: "delivered", basis: "observed" });
  expect(replay.events.find((e) => e.signal === "google-default")).toMatchObject({ states: { analytics_storage: "denied" }, basis: "observed" });
  const storage = replay.events.find((e) => e.kind === "storage");
  expect(storage.basis).toBe("inferred");
  expect(storage.stores.cookie).toContain("Google Analytics");
  expect(storage.unrecognized.sessionStorage).toBe(1);
  // Unavailable controls leave an unobserved row with no replay evidence.
  const accept = report.results.find((r) => r.scenario === "accept");
  expect(accept.observed).toBe(false);
  expect(accept.replay).toBeUndefined();
  const text = JSON.stringify(report.results.map((r) => r.replay));
  for (const leak of ["googletagmanager", "shop.test", "G-ABC123", "u-77", "private-token", "GA1.1.42", "http"]) expect(text).not.toContain(leak);
});
