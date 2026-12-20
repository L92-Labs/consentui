import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { audit, requestVendor, fromKey, proxySignal } from "../tools/audit.mjs";
import { monitorEvidence } from "../tools/scan-evidence.mjs";
test("separate intake, replay, SDK, proxy hints and exact storage names", () => {
  const base = "https://browser-intake-datadoghq.eu/api/v2/";
  for (const [path, name] of [
    ["rum", "Datadog RUM"],
    ["logs", "Datadog Logs"],
    ["replay", "Datadog Session Replay"],
  ])
    expect(requestVendor(new URL(base + path))).toBe(name);
  expect(
    requestVendor(
      new URL("https://browser-intake-datadoghq.eu.example.com/api/v2/rum"),
    ),
  ).toBeUndefined();
  expect(
    requestVendor(
      new URL("https://www.datadoghq-browser-agent.com/us1/v6/datadog-rum.js"),
    ),
  ).toBe("Datadog Browser SDK");
  expect(
    requestVendor(new URL("https://o42.ingest.us.sentry.io/api/1/envelope/")),
  ).toBe("Sentry");
  expect(requestVendor(new URL("https://bam.nr-data.net/events"))).toBe(
    "New Relic Browser",
  );
  expect(
    proxySignal(
      new URL("https://site.example/?ddforward=%2Fapi%2Fv2%2Frum%3Fprivate"),
    ),
  ).toBe("Possible Datadog RUM proxy");
  expect(
    proxySignal(new URL("https://site.example/api/v2/logs")),
  ).toBeUndefined();
  for (const key of ["_dd_s", "_dd_s_v2"])
    expect(fromKey(key)?.name).toBe("Datadog Browser SDK");
  expect(fromKey("_dd_site")).toBeUndefined();
});
test("concierge audit exercises the real choices and redacts proxy parameters", async () => {
  test.setTimeout(90000);
  const server = createServer((req, res) => {
    if (req.url === "/sdk.js") {
      res.setHeader("Content-Type", "text/javascript");
      return res.end(readFileSync("dist/index.js"));
    }
    if (req.url !== "/") return res.end();
    res.setHeader("Content-Type", "text/html");
    res.end(`<!doctype html><body><script type="module">
 import {mountConsent} from "/sdk.js";
 window.DD_RUM={};
 fetch("/telemetry?ddforward=%2Fapi%2Fv2%2Frum%3Ftoken%3Dprivate-marker");
 mountConsent({privacyUrl:"/privacy",policyVersion:"1",vendors:"",purposes:["analytics","marketing"],brand:{font:"system",layout:"concierge",radius:12,accent:"#135631",border:2,fontSize:16,launcher:"right"},onChange(c){if(c.marketing)localStorage.setItem("_fbp","private-marker");else localStorage.removeItem("_fbp")}});
 </script>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const report = await audit("http://127.0.0.1:" + server.address().port, {
      observationMs: 350,
    });
    expect(report.results).toHaveLength(5);
    expect(report.results.every((r) => r.complete)).toBe(true);
    expect(
      report.results
        .filter((r) => r.storageMatches.includes("Meta Pixel"))
        .map((r) => r.scenario),
    ).toEqual(["accept"]);
    expect(report.results[0]).toMatchObject({
      requestMatches: [],
      sdkSignals: ["DD_RUM"],
      proxyIndicators: ["Possible Datadog RUM proxy"],
    });
    expect(monitorEvidence(report).pageReports[0].dialogQA).toBeDefined();
    expect(JSON.stringify(report)).not.toContain("private-marker");
  } finally {
    server.close();
  }
});
import { inventory, parseInventory } from "../public/import.js";
import { vendors } from "../dist/index.js";
test("site discovery excludes plugin URLs and unrelated state, and identifies replay separately", () => {
  for (const key of [
    "_gallery",
    "mp_state",
    "ph_theme",
    "AMP_TOKEN",
    "awc_sn",
    "__kla_off",
    "dtCM_id",
  ])
    expect(fromKey(key)).toBeUndefined();
  expect(
    requestVendor(new URL("https://www.facebook.com/plugins/like.php")),
  ).toBeUndefined();
  expect(requestVendor(new URL("https://www.facebook.com/tr?id=42"))).toBe(
    "Meta Pixel",
  );
  expect(requestVendor(new URL("https://eu.i.posthog.com/s/"))).toBe(
    "PostHog Session Replay",
  );
  expect(
    requestVendor(new URL("https://site.example/intake/v2/rum/events")),
  ).toBe("Elastic APM");
  expect(
    proxySignal(
      new URL("https://example.org/api/123/envelope/?sentry_key=hidden"),
    ),
  ).toBe("Possible Sentry proxy");
});
test("metadata-only inventory imports omit values and unknown keys", () => {
  const rows = parseInventory(
    'Cookie Name,Domain,Value\r\n"_dd_s",".example.org","private, data"\r\nawc_sn,example.org,private',
  );
  const suggestions = inventory(
    rows,
    "https://example.org",
    vendors,
  ).suggestions;
  expect(JSON.stringify(suggestions)).not.toContain("private");
  expect(suggestions.vendors.map((v) => v.name)).toEqual([
    "Datadog Browser SDK",
  ]);
  expect(
    inventory(
      { categories: [{ cookies: [{ cookie_name: "_ga" }] }] },
      "https://example.org",
      vendors,
    ).suggestions.vendors.map((v) => v.name),
  ).toEqual(["Google Analytics"]);
});
