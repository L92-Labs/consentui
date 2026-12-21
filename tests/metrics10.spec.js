import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { checker } from "../server/check-api.mjs";
import { scanner } from "../server/check-node.mjs";
const api = {};
runInNewContext(readFileSync("docs/checker-metrics.js", "utf8"), {
  window: api,
});
const metrics = api.auditMetrics10;
function fixture() {
  const settings = {
    reject: "necessary-only",
    withdraw: "necessary-only",
    accept: "all",
    partial: "analytics-only",
  };
  return {
    suggestions: {
      vendors: [
        { name: "Google Analytics", purpose: "analytics" },
        { name: "Meta Pixel", purpose: "marketing" },
      ],
    },
    results: ["", "mobile-"].flatMap((prefix) =>
      ["initial", ...Object.keys(settings)].map((step) => ({
        scenario: prefix && step === "initial" ? "mobile" : prefix + step,
        observed: true,
        recordedChoice: settings[step],
        hits: [{ gcs: "G100" }],
        observations: { storage: [], lifecycle: [] },
      })),
    ),
    deep: { runs: [] },
  };
}
test("scores require comparable evidence and never consume AI classifications", () => {
  const d = fixture();
  const before = metrics(d);
  expect(before).toMatchObject({
    coverage: 100,
    tracking: { score: 100 },
    consent: { score: 100 },
  });
  d.ai = { status: "assisted", actions: ["reject"], tips: ["check-google"] };
  expect(metrics(d)).toEqual(before);
  const reject = d.results[1];
  reject.observations.lifecycle.push({
    vendor: "Google Analytics",
    action: "setter-attempt",
  });
  expect(metrics(d)).toEqual(before);
  reject.observations.lifecycle.push({
    vendor: "Google Analytics",
    action: "expiry-extended",
  });
  const finding = () =>
    metrics(d).findings.find(
      (f) => f.scenario === "reject" && f.category === "tracking",
    );
  expect(finding().status).toBe("conditional");
  const repeat = {
    scenario: "reject",
    observed: true,
    writes: ["Google Analytics"],
    recordedChoice: "necessary-only",
  };
  d.deep.runs = [repeat, { ...repeat, recordedChoice: "all" }];
  expect(finding().status).toBe("conditional");
  d.deep.runs[1] = { ...repeat };
  expect(finding().status).toBe("issue");
  expect(metrics(d).tracking.score).toBe(88);
  reject.recordedChoice = "audience-only";
  d.deep.runs.forEach((r) => (r.recordedChoice = "audience-only"));
  expect(finding().status).toBe("conditional");
  expect(
    metrics(d).findings.find(
      (f) => f.category === "consent" && f.scenario === "reject",
    ).status,
  ).toBe("conditional");
});
test("absence of evidence cannot become a clean report", () => {
  const d = fixture();
  d.results.forEach((r) => {
    r.observations = undefined;
    r.followUp = { observed: false };
  });
  expect(metrics(d)).toMatchObject({
    coverage: 0,
    tracking: { score: null },
    consent: { score: null },
  });
});
test("deep is opt-in, requires journey, enables follow-ups, shares no screenshots", async () => {
  let payload, stored;
  const DB = {
    prepare: () => ({
      bind: (...args) => ({
        run() {
          if (args.length === 3) stored = JSON.parse(args[2]);
        },
      }),
    }),
  };
  const adapter = {
    reserve: () => true,
    runners: {
      eu: async (p) => {
        payload = p;
        return {
          origin: "https://shop.example.org",
          results: [],
          deep: { runs: [], skipped: {} },
          screenshots: { desktop: "private" },
        };
      },
    },
  };
  const req = (extra) =>
    checker(
      new Request("https://audit.example.org/api/check", {
        method: "POST",
        headers: {
          origin: "https://audit.example.org",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          approved: true,
          url: "https://shop.example.org/?token=mock",
          runner: "eu",
          ...extra,
        }),
      }),
      { DB },
      adapter,
    );
  for (const extra of [{ deep: true }, { deep: "yes", journey: true }])
    expect((await req(extra)).status).toBe(400);
  expect(payload).toBeUndefined();
  expect((await req({ journey: true })).status).toBe(200);
  expect(payload).not.toHaveProperty("deep");
  expect((await req({ journey: true, deep: true, share: true })).status).toBe(
    200,
  );
  expect(payload).toMatchObject({
    deep: true,
    extended: true,
    url: "https://shop.example.org/",
  });
  expect(stored.deep.runs).toEqual([]);
  expect(stored).not.toHaveProperty("screenshots");
});
test("deep control sends a single explicit opt-in and renders the same report on phone", async ({
  page,
}) => {
  const app = scanner({});
  await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + app.address().port;
  const calls = [];
  try {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.route("**/api/check", (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: {} });
      calls.push(route.request().postDataJSON());
      const d = JSON.parse(readFileSync("docs/checker-demo.json", "utf8"));
      d.deep = {
        runs: [
          {
            scenario: "idle",
            observed: true,
            writes: [],
            requests: [],
            storage: [],
            gcs: [],
            elapsedMs: 15000,
          },
        ],
        skipped: {},
      };
      return route.fulfill({ json: d });
    });
    await page.goto(origin + "/checker/");
    await page.fill("#scan-url", "https://foldpress.example/");
    await page.check("#scan-approved");
    await page.check("#scan-deep");
    await expect(page.locator("#scan-extended")).toBeChecked();
    await page.uncheck("#scan-deep");
    await expect(page.locator("#scan-extended")).not.toBeChecked();
    await page.check("#scan-deep");
    await page.click("#scan-start");
    await expect(page.locator("#scan-deep-results")).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      journey: true,
      extended: true,
      deep: true,
      approved: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
  } finally {
    app.close();
    app.closeAllConnections();
  }
});

test("no perfect storage score while a write is pending and no penalty for unread initial settings", () => {
  const d = fixture();
  delete d.deep;
  d.results[0].observations.lifecycle = [
    { vendor: "Meta Pixel", action: "created" },
  ];
  expect(metrics(d).tracking.score).toBeNull();
  d.results[0].observations.incompleteStores = ["indexedDB"];
  d.results[1].followUp = { observed: true, persisted: false };
  delete d.results[1].recordedChoice;
  const m = metrics(d);
  expect(m.findings.find((f) => f.scenario === "initial").status).toBe(
    "insufficient",
  );
  expect(
    m.findings.find((f) => f.scenario === "reject" && f.category === "consent")
      .status,
  ).toBe("insufficient");
});
test("withdrawal must isolate the final save on all three visits", () => {
  const d = fixture();
  const r = d.results.find((r) => r.scenario === "withdraw");
  r.observations.lifecycle = [{ vendor: "Meta Pixel", action: "created" }];
  const x = {
    scenario: "withdraw",
    observed: true,
    writes: ["Meta Pixel"],
    recordedChoice: "necessary-only",
    finalBoundary: true,
  };
  d.deep.runs = [x, { ...x }];
  const state = () =>
    metrics(d).findings.find(
      (f) => f.scenario === "withdraw" && f.category === "tracking",
    ).status;
  expect(state()).toBe("conditional");
  r.observations.timing = { finalBoundary: true };
  expect(state()).toBe("issue");
  x.incompleteStores = ["localStorage"];
  expect(state()).toBe("conditional");
});
