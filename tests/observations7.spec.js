import { test, expect } from "@playwright/test";
import { fieldKinds, observations } from "../server/check-observations.mjs";
import { inspectSite, target } from "../server/check-browser.mjs";

test("only exact key classes survive query, form and JSON inspection", () => {
  const query = new URLSearchParams("user%5Fid=secret&cd4=secret&cid=secret");
  expect(fieldKinds(query, "uid=secret&email=secret")).toEqual(["user_id", "custom_dimension", "uid", "email"]);
  expect(fieldKinds(query, '{"items":[{"email":"secret","userId":"secret"}]}')).toEqual(["user_id", "custom_dimension", "email"]);
  for (const body of ['{"note":"email=secret"}', '{"email":', "name=uid%3Dsecret", "email_optin=1", "cd=1", "uid=" + "x".repeat(66000)])
    expect(fieldKinds(new URLSearchParams("next=email&tuid=secret"), body)).toEqual([]);
});

test("per-context cookie lifecycle excludes values, key suffixes and untrusted labels", () => {
  const recorder = observations();
  const cookie = { name: "_ga_PRIVATE", value: "SECRET", expires: 100, domain: "private.test" };
  const checkpoint = (cookies, sample) => recorder.checkpoint(cookies, sample).storage;
  const ga = action => ({ vendor: "Google Analytics", action });
  expect(checkpoint([cookie], { jar: true })).toEqual([{ vendor: "Unknown", action: "jar-read" }, ga("created")]);
  expect(checkpoint([cookie], { reads: ["_ga_PRIVATE", "secret"] })).toEqual([ga("read"), ga("retained")]);
  expect(checkpoint([cookie], { writes: ["_ga_PRIVATE"] })).toEqual([ga("renewed")]);
  expect(checkpoint([{ ...cookie, expires: 200 }])).toEqual([ga("renewed")]);
  expect(checkpoint([])).toEqual([ga("deleted")]);
  expect(recorder.checkpoint([], { commands: [{ kind: "PRIVATE", ms: 2 }, { kind: "update", ms: -1 }] }).commands).toEqual([]);
});

test("ordered pushes and blocked POSTs remain separate from replay payloads", async ({ playwright }) => {
  const reads = [];
  const report = await inspectSite(target("https://shop.test/"), {
    launch: () => playwright.chromium.launch(),
    signal: new AbortController().signal,
    journey: true, device: "desktop",
    read: async url => {
      reads.push(url.href);
      return new Response(`<!doctype html><body><script>
        window.dataLayer = window.dataLayer || [];
        dataLayer.push(["consent", "default", { analytics_storage: "denied" }]);
        document.cookie = "_ga_PRIVATE=PRIVATE";
        document.cookie = "_pk_id.123.PRIVATE=PRIVATE";
        void document.cookie;
        cookieStore.get("_ga_PRIVATE");
        setTimeout(async () => {
          await Promise.all(Array.from({ length: 13 }, (_, i) =>
            fetch("https://www.google-analytics.com/g/collect?user_id=PRIVATE&n=" + i,
              { method: "POST", body: "email=PRIVATE&cd1=PRIVATE" }).catch(() => {})));
          dataLayer.push(["consent", "update", { analytics_storage: "denied" }]);
        }, 50);
      </script>`, { headers: { "content-type": "text/html" } });
    },
  });
  expect(reads).toEqual(["https://shop.test/"]);
  const initial = report.results[0];
  expect(initial.hits).toEqual(Array(12).fill({ gcs: null, gcd: null }));
  expect(initial.evidence.truncated).toBe(true);
  const { storage, fields, commands } = initial.observations;
  expect(storage.map(s => s.action)).toEqual(["jar-read", "read", "created", "created"]);
  expect(initial.storage).toContain("Matomo or Piwik PRO");
  expect(JSON.stringify(report.results)).not.toContain("Matomo Cloud");
  expect(JSON.stringify(report.suggestions)).not.toContain("Matomo Cloud");
  expect(fields.map(f => f.kind)).toEqual(["user_id", "email", "custom_dimension"]);
  expect(commands[0].kind).toBe("default");
  expect(commands.at(-1).kind).toBe("update");
  expect(commands.some(c => c.kind === "request")).toBe(true);
  expect(JSON.stringify(report.results)).not.toContain("PRIVATE");
  for (const row of report.results.slice(1)) expect(row.observations).toBeUndefined();
});

test("the Worker-bundled observer runs in a separate page without bundler helpers", async ({ page }) => {
  const { build } = await import("esbuild");
  const { outputFiles } = await build({
    stdin: { contents: 'export {installObserver} from "./server/check-observations.mjs"', resolveDir: process.cwd() },
    write:false, bundle:true, keepNames:true, format:"esm", target:"es2022",
  });
  const { installObserver } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  await page.addInitScript(installObserver);
  await page.goto("data:text/html,<script>window.dataLayer=[];dataLayer.push(['consent','default',{}])</script>");
  expect(await page.evaluate(() => window.__consentObservation().commands.map(c => c.kind))).toEqual(["default"]);
});
