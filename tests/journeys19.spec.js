import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  statSync,
  copyFileSync,
} from "node:fs";
import { join } from "node:path";
import { monitor } from "../tools/monitor.mjs";
import { profiles, journey, compareEvidence } from "../tools/journeys.mjs";
import { scenarios } from "../server/monitor.mjs";

const fixture = {
  CONSENTUI_BASE: "https://service.example",
  CONSENTUI_SITE: "https://site.example/private",
  CONSENTUI_PROJECT: "11111111-1111-1111-1111-111111111111",
  CONSENTUI_MONITOR_KEY: "private",
};
const profile = { locale: "fr-FR", timeZone: "Europe/Paris", device: "mobile" };
const clean = {
  results: scenarios.map((scenario) => ({
    scenario,
    complete: true,
    matches: [],
  })),
};

function service(url) {
  if (url.pathname === "/api/health") return Response.json({ status: "ready" });
  if (url.pathname === "/api/auth/options")
    return Response.json({ enabled: true, signup: true });
  return new Response("a".repeat(200), {
    headers: {
      "Content-Type": url.pathname.endsWith("js")
        ? "application/javascript"
        : "text/css",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
test("profile matrix visits every device, surfaces server alerts and limits Teams evidence", async () => {
  const cards = [],
    contexts = [],
    labels = [];
  const response = await monitor(
    {
      ...fixture,
      CONSENTUI_TEAMS_WEBHOOK:
        "https://workflow.environment.api.powerplatform.com/private",
      CONSENTUI_PROFILES: JSON.stringify([
        profile,
        { ...profile, device: "desktop" },
        { locale: "en-GB", timeZone: "Europe/London", device: "tablet" },
      ]),
    },
    async (_, opts) => {
      contexts.push(opts.browserContext);
      return clean;
    },
    async (url, options) => {
      if (url.hostname !== "service.example") {
        cards.push(JSON.parse(options.body));
        expect(options.redirect).toEqual("error");
        return new Response(null, { status: 202 });
      }
      if (url.pathname.startsWith("/api/monitor/")) {
        labels.push(JSON.parse(options.body).runner);
        return Response.json(
          labels.length === 1
            ? { newVendorCount: 2, rateAnomaly: true, private: "secret" }
            : {},
          { status: 201 },
        );
      }
      return service(url);
    },
  );
  expect(response.ok).toBe(false);
  expect(labels).toEqual([
    "local-fr-FR-mobile",
    "local-fr-FR-desktop",
    "local-en-GB-tablet",
  ]);
  expect(contexts.map((c) => c.viewport.width)).toEqual([390, 1440, 820]);
  expect(response.runs[0]).toMatchObject({
    checks: { newTrackers: false, consentRate: false },
    notifications: { teams: "sent" },
  });
  expect(cards).toHaveLength(1);
  expect(cards[0].attachments[0].content.body[0].text).toContain(
    "Consent rate",
  );
  expect(JSON.stringify([cards, response])).not.toMatch(/secret|private/);
  expect(response.runs.slice(1).every((r) => r.ok)).toBeTruthy();
});
test("approved paths only, no arbitrary context overrides or duplicate labels", () => {
  for (const path of [
    "//other.test",
    "/../admin",
    "/checkout?secret",
    "/foo#bar",
    "https://site.example/demo",
  ]) {
    expect(() =>
      journey(
        { CONSENTUI_JOURNEY: JSON.stringify([{ marker: "step", path }]) },
        {},
      ),
    ).toThrow();
  }
  for (const entries of [
    [profile, profile],
    [{ ...profile, extraHTTPHeaders: {} }],
    [{ ...profile, timeZone: "moon" }],
  ]) {
    expect(() =>
      profiles({ CONSENTUI_PROFILES: JSON.stringify(entries) }),
    ).toThrow();
  }
});
test("marked journey uses same-origin GET links in the selected locale and never clicks forms", async () => {
  test.setTimeout(100000);
  const seen = [];
  const server = createServer((req, res) => {
    seen.push([req.url, req.method, req.headers["accept-language"]]);
    res.setHeader("Content-Type", "text/html");
    if (req.url === "/")
      return res.end(
        '<a data-consentui-next="booking" onclick="fetch(\'/bad\')" href="/booking">Book</a>',
      );
    if (req.url === "/booking")
      return res.end(
        '<h1 data-consentui-step="booking">Dates</h1><a href="/checkout" data-consentui-next="checkout">Check</a>',
      );
    res.end(
      '<h1 data-consentui-step="checkout">Review</h1><form method="post"><button>Pay</button></form><script>document.cookie="_ga=example"</script>',
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const result = await monitor(
      {
        CONSENTUI_BASE: fixture.CONSENTUI_BASE,
        CONSENTUI_SITE: "http://127.0.0.1:" + server.address().port,
        CONSENTUI_INVENTORY: "true",
        CONSENTUI_OBSERVATION_MS: "300",
        CONSENTUI_PROFILES: JSON.stringify([profile]),
        CONSENTUI_JOURNEY: JSON.stringify([
          { marker: "booking", path: "/booking" },
          { marker: "checkout", path: "/checkout" },
        ]),
      },
      undefined,
      service,
    );
    expect(result.runs[0].report.checks[0].matches).toContain(
      "Google Analytics",
    );
    expect(seen.some(([path]) => path === "/checkout")).toBeTruthy();
    expect(
      seen.every(
        ([path, method, lang]) =>
          path !== "/bad" && method === "GET" && lang.startsWith("fr-FR"),
      ),
    ).toBeTruthy();
    expect(JSON.stringify(result)).not.toContain("/booking");
  } finally {
    server.close();
  }
});
test("private visual baseline detects a changed capture without uploading filenames", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const dir = info.outputPath("evidence"),
    base = info.outputPath("baseline");
  for (const d of [dir, base]) mkdirSync(d, { mode: 0o700 });
  const env = {
    ...fixture,
    CONSENTUI_BASELINE_DIR: base,
    CONSENTUI_EVIDENCE_DIR: dir,
  };
  const file = join(dir, "capture.png");
  await page.setViewportSize({ width: 120, height: 60 });
  await page.setContent("<style>body{background:#eee}</style>");
  writeFileSync(file, await page.screenshot(), { mode: 0o600 });
  const missing = await compareEvidence(env, [file], ["/"]);
  expect(missing.counts.missing).toBe(1);
  copyFileSync(file, join(base, missing.details[0].baseline));
  expect((await compareEvidence(env, [file], ["/"])).counts).toEqual({
    compared: 1,
    changed: 0,
    missing: 0,
  });
  await page.setContent("<style>body{background:#335}</style>");
  let uploaded;
  const result = await monitor(
    env,
    async (_, options) => {
      writeFileSync(options.bannerFiles[0], await page.screenshot(), {
        mode: 0o600,
      });
      return {
        pages: [
          {
            banner: true,
            path: "/",
            results: clean.results.map((r) => ({ ...r, proxyIndicators: [] })),
          },
        ],
      };
    },
    async (url, init) => {
      if (url.pathname.startsWith("/api/monitor/")) {
        uploaded = JSON.parse(init.body);
        return Response.json({}, { status: 201 });
      }
      return service(url);
    },
  );
  expect(uploaded.visual).toEqual({ compared: 1, changed: 1, missing: 0 });
  expect(JSON.stringify(uploaded)).not.toContain(".png");
  expect(result.checks.visual).toBe(false);
  expect(result.visualEvidence[0].percent).toBe(100);
  expect(statSync(join(dir, result.visualEvidence[0].diff)).mode & 0o077).toBe(
    0,
  );
});
test("an incident stays open until the matching runner recovers", async ({
  page,
}) => {
  await page.setContent(
    '<div id="health"></div><div id="monitorState"></div><div id="runs"></div><pre id="command"></pre>',
  );
  const url =
    "data:text/javascript;base64," +
    readFileSync("public/monitor.js").toString("base64");
  await page.evaluate(
    async ({ url, checks }) => {
      const { renderChecks } = await import(url);
      const now = Date.now();
      const audits = [
        { created: now, runner: "desktop", state: "pass", checks },
        {
          created: now - 1000,
          runner: "mobile",
          state: "review",
          rateAnomaly: true,
          visual: { compared: 1, changed: 1, missing: 0 },
          checks,
        },
      ];
      renderChecks({ audits, invalid: 0 }, { config: {}, revision: 1 });
    },
    { url, checks: clean.results },
  );
  await expect(page.locator("#health")).toContainText("1 flagged");
  await expect(page.locator("#runs")).toContainText("Awaiting a passing check");
  await expect(page.locator("#runs")).toContainText("Visual change");
  await expect(page.locator("#runs")).toContainText("Consent rate change");
});
