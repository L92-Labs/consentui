import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { audit } from "../tools/audit.mjs";
import { monitor } from "../tools/monitor.mjs";
import { scenarios, summary } from "../server/monitor.mjs";

const checks = () =>
  scenarios.map((scenario) => ({ scenario, complete: true, matches: [] }));

test("scanner checks a partial choice and finds a delayed marketing cookie", async () => {
  const server = createServer((req, res) => {
    if (req.url === "/sdk.js") {
      res.writeHead(200, { "Content-Type": "text/javascript" });
      res.end(readFileSync("dist/index.js"));
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`<!doctype html><body><script type="module">
      import { mountConsent } from '/sdk.js';
      document.cookie = 'site_locale=en; Path=/';
      mountConsent({
        privacyUrl: '/privacy', policyVersion: '1', vendors: '',
        purposes: ['analytics', 'marketing'],
        onChange(choice) {
          if (choice.analytics) document.cookie = '_ga_fixture=private-cookie-value; Path=/';
          else document.cookie = '_ga_fixture=; Max-Age=0; Path=/';
          if (choice.marketing) sessionStorage.setItem('_gcl_fixture', 'private-storage-value');
          else sessionStorage.removeItem('_gcl_fixture');
          if (choice.analytics && !choice.marketing)
            setTimeout(() => { document.cookie = '_fbp_fixture=private-cookie-value; Path=/'; }, 850);
        },
      });
    </script></body>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const report = await audit(`http://127.0.0.1:${server.address().port}`, {
      knownVendors: ["Google Analytics", "Google Ads"],
      observationMs: 1600,
    });
    expect(report.results.map((row) => row.scenario)).toEqual([
      ...scenarios,
      "analytics-only",
    ]);
    expect(report.results.every((row) => row.complete)).toBe(true);
    expect(report.results.filter((row) => row.violations.length)).toMatchObject(
      [
        {
          scenario: "analytics-only",
          matches: ["Google Analytics", "Meta Pixel"],
          delayedMatches: ["Meta Pixel"],
          violations: ["Meta Pixel"],
        },
      ],
    );
    expect(report.newVendors).toEqual(["Meta Pixel"]);
    expect(report.suggestions.cookies).toEqual(
      expect.arrayContaining([
        { name: "_fbp_fixture", vendor: "Meta Pixel", purpose: "marketing" },
        { name: "site_locale", vendor: null, purpose: "review" },
      ]),
    );
    expect(report.suggestions.vendors).toContainEqual({
      name: "Google Analytics",
      purpose: "analytics",
    });
    expect(JSON.stringify(report)).not.toContain("private-cookie-value");
    expect(JSON.stringify(report)).not.toContain("private-storage-value");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("monitor summary accepts legacy runs and derives violations from sanitized evidence", () => {
  const results = checks();
  expect(summary({ results }).state).toBe("pass");
  results.push({
    scenario: "analytics-only",
    complete: true,
    matches: ["Google Analytics"],
    violations: ["raw-vendor-name"],
    cookies: ["raw-cookie-name"],
  });
  expect(summary({ results }).state).toBe("pass");
  expect(JSON.stringify(summary({ results }))).not.toContain("raw-");
  expect(summary({ results, newVendors: ["Google Analytics"] }).state).toBe(
    "review",
  );
  expect(summary({ results, newVendors: ["Meta Pixel"] })).toBeNull();
  results.at(-1).matches.push("Meta Pixel");
  results.at(-1).delayedMatches = ["Meta Pixel"];
  expect(summary({ results })).toMatchObject({ state: "review" });
  expect(summary({ results }).checks.at(-1)).toMatchObject({
    violations: ["Meta Pixel"],
    delayedMatches: ["Meta Pixel"],
  });
  results.at(-1).delayedMatches.push("raw-vendor-name");
  expect(summary({ results })).toBeNull();
});

test("failure webhook uses an allowlisted payload, never follows redirects, and is skipped on success", async () => {
  const env = {
    CONSENTUI_BASE: "https://service.example",
    CONSENTUI_SITE: "https://site.example/private?raw-location=1",
    CONSENTUI_PROJECT: "11111111-1111-1111-1111-111111111111",
    CONSENTUI_MONITOR_KEY: "sensitive-upload-key",
    CONSENTUI_ALERT_WEBHOOK: "https://alerts.example/private-webhook-key",
  };
  const notifications = [];
  let uploadFails = true;
  const request = async (url, options) => {
    if (url.hostname === "alerts.example") {
      notifications.push({ url, options });
      return new Response(null, { status: 204 });
    }
    if (url.pathname === "/api/health")
      return Response.json({ status: "ready" });
    if (url.pathname === "/api/auth/options")
      return Response.json({ enabled: true, signup: true });
    if (url.pathname.startsWith("/api/monitor/")) {
      expect(JSON.parse(options.body).origin).toBe("https://site.example");
      expect(options.body).not.toContain("raw-cookie-name");
      expect(options.headers.Authorization).toBe("Bearer sensitive-upload-key");
      if (uploadFails) throw new Error("fixture upload failure");
      return new Response(null, { status: 201 });
    }
    return new Response("a".repeat(150), {
      headers: {
        "Content-Type": url.pathname.endsWith(".js")
          ? "text/javascript"
          : "text/css",
        "Access-Control-Allow-Origin": "*",
      },
    });
  };
  const failure = await monitor(
    env,
    async () => {
      const results = checks();
      results[0].matches.push("Meta Pixel");
      results[0].cookies = ["raw-cookie-name"];
      return { results, newVendors: ["Meta Pixel"] };
    },
    request,
  );
  expect(failure).toMatchObject({
    ok: false,
    checks: { browser: false, upload: false },
    notification: "sent",
  });
  expect(notifications).toHaveLength(1);
  const [{ options }] = notifications;
  expect(options).toMatchObject({
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
  });
  expect(options.headers.Authorization).toBeUndefined();
  expect(JSON.parse(options.body)).toEqual({
    event: "consentui.monitor.failed",
    failed: ["browser", "upload"],
    state: "review",
    newVendorCount: 1,
  });
  expect(JSON.stringify(failure)).not.toContain("private-webhook-key");

  const insecure = {
    ...env,
    CONSENTUI_ALERT_WEBHOOK: "http://alerts.example/",
  };
  expect(
    await monitor(insecure, async () => ({ results: checks() }), request),
  ).toMatchObject({ notification: "failed" });
  expect(notifications).toHaveLength(1);

  uploadFails = false;
  expect(
    await monitor(env, async () => ({ results: checks() }), request),
  ).toMatchObject({ ok: true });
  expect(notifications).toHaveLength(1);
});

test("monitoring history compares known vendors with the previous complete scan", async ({
  page,
}) => {
  await page.setContent(
    '<p id="monitorState"></p><div id="health"></div><div id="runs"></div><pre id="command"></pre>',
  );
  const source = readFileSync("public/monitor.js", "utf8");
  const moduleUrl =
    "data:text/javascript;base64," + Buffer.from(source).toString("base64");
  const accepted = checks();
  accepted[2].matches = ["PostHog"];
  await page.evaluate(
    async ({ moduleUrl, accepted, previous }) => {
      const { renderChecks } = await import(moduleUrl);
      const created = Date.now();
      renderChecks(
        {
          invalid: 0,
          audits: [
            { created, state: "pass", checks: accepted },
            { created: created - 1, state: "unavailable", checks: [] },
            { created: created - 2, state: "pass", checks: previous },
          ],
        },
        {
          id: "fixture",
          revision: 1,
          config: { origin: "https://site.example" },
        },
      );
    },
    { moduleUrl, accepted, previous: checks() },
  );
  await expect(page.locator("#health")).toContainText("New vendor detected");
  await expect(page.locator("#runs")).toContainText(
    "New since previous complete scan · PostHog",
  );
});

test("Accept all covers only purposes actually offered", () => {
  const results = checks();
  const accept = results.find((r) => r.scenario === "accept");
  accept.granted = ["analytics"];
  accept.matches = ["Google Analytics", "Meta Pixel", "Microsoft Clarity"];
  expect(
    summary({ results }).checks.find((c) => c.scenario === "accept").violations,
  ).toEqual(["Meta Pixel", "Microsoft Clarity"]);
  accept.granted = ["unknown"];
  expect(summary({ results })).toBeNull();
});
