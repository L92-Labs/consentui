import { test, expect } from "@playwright/test";
import { installObserver, observations, readGoogleQueues } from "../server/check-observations.mjs";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const api = {};
for (const name of ["metrics", "score11"])
  runInNewContext(readFileSync("docs/checker-" + name + ".js", "utf8"), { window: api });
const score = api.auditScore11;
const dimension = (data, id) => score(data).dimensions.find((d) => d.id === id);
const check = (data, id, scenario) => dimension(data, id).checks.find((c) => c.scenario === scenario);

function fixture() {
  const settings = {
    initial: undefined, reject: "necessary-only", accept: "all",
    withdraw: "necessary-only", partial: "analytics-only",
  };
  const vendors = [
    { name: "Google Analytics", purpose: "analytics" },
    { name: "Meta Pixel", purpose: "marketing" },
  ];
  const results = ["", "mobile-"].flatMap((prefix) =>
    Object.entries(settings).map(([step, recordedChoice]) => {
      const initial = step === "initial";
      const scenario = prefix && initial ? "mobile" : prefix + step;
      const ad = step === "accept" ? "granted" : "denied";
      const phase = initial ? "default" : "update";
      return {
        scenario, observed: true, recordedChoice,
        followUp: { observed: true, persisted: true },
        google: { [phase]: {
          analytics_storage: step === "partial" ? "granted" : ad,
          ad_storage: ad, ad_user_data: ad, ad_personalization: ad,
        } },
        evidence: { commands: initial ? ["default", "config"] : ["default", "config", phase] },
        replay: { events: [{ kind: "storage", checkpoint: scenario,
          stores: { cookie: [], localStorage: [], sessionStorage: [], indexedDB: [] } }] },
        observations: {
          storage: [], lifecycle: [],
          timing: { actionStartMs: 100, elapsedMs: 300, finalBoundary: step === "withdraw" },
          commands: [{ kind: phase, ms: 150 }],
          forensics: {
            banner: initial ? {
              accept: true, reject: true, rejectSmaller: false, clipped: false,
              preselected: false, purposes: ["analytics"],
            } : undefined,
            requests: step === "accept" ? [{ vendor: "Google Analytics", kind: "measurement" }] : [],
          },
        },
      };
    })
  );
  for (const row of results) row.observations.actionUpdate = row.google.update;
  return { suggestions: { vendors }, results, deep: { runs: [] } };
}

test("scores use fixed denominators and count persistence once", () => {
  const data = fixture();
  const report = score(data);
  expect(report).toMatchObject({ score: 100, coverage: 100 });
  expect(report.dimensions.map((d) => [d.id, d.weight, d.verified, d.checked, d.total])).toEqual([
    ["consent", 25, 8, 8, 8], ["storage", 25, 8, 8, 8], ["google", 20, 10, 10, 10],
    ["persistence", 15, 8, 8, 8], ["usability", 10, 2, 2, 2], ["disclosure", 5, 2, 2, 2],
  ]);
  data.results[1].followUp.persisted = false;
  expect(dimension(data, "consent").score).toBe(100);
  expect(dimension(data, "persistence").score).toBe(88);
  expect(score(data).score).toBe(98);
  data.results[0].observations.forensics.banner.clipped = true;
  data.results[1].followUp.observed = false;
  expect(check(data, "usability", "initial").status).toBe("conditional");
  expect(score(data)).toMatchObject({ score: null, coverage: 93 });
});

test("empty and silent visits cannot pass. Incomplete perfect scores are withheld", () => {
  expect(score({})).toMatchObject({ score: null, coverage: 0 });
  const data = fixture();
  data.results[0].observations = { storage: [] };
  expect(check(data, "storage", "initial").status).toBe("insufficient");
  expect(score(data).score).toBeNull();
  data.results = data.results.map(({ scenario }) => ({
    scenario, observed: true, hits: [{ gcs: "G100" }], observations: { storage: [] },
  }));
  expect(score(data)).toMatchObject({ score: null, coverage: 0 });
});

test("missing core evidence blocks a global grade even above 70% coverage", () => {
  const data = fixture();
  for (const i of [0, 1, 3]) data.results[i].observations.incompleteStores = ["cookie"];
  data.results[5].observations.forensics.banner.preselected = true;
  expect(dimension(data, "storage")).toMatchObject({ checked: 5, total: 8, score: null });
  expect(score(data)).toMatchObject({ coverage: 90, score: null });
});

test("denied pings, identifiers and AI cannot deduct points or substitute for commands", () => {
  const data = fixture();
  const row = data.results[0];
  const report = score(data);
  row.hits = [{ gcs: "G100" }];
  row.observations.forensics.requests.push({
    vendor: "Google Analytics", kind: "measurement", identifiers: ["client_id"],
  });
  data.ai = { verdict: "issue" };
  expect(score(data)).toEqual(report);
  row.google = {};
  expect(check(data, "google", "initial").status).toBe("insufficient");
  row.evidence.commands = ["event", "default"];
  expect(check(data, "google", "initial").status).toBe("issue");
  row.evidence.regionalDefaults = true;
  expect(check(data, "google", "initial").status).toBe("insufficient");
});

test("a prior acceptance cannot establish a withdrawal update", () => {
  const data = fixture();
  const row = data.results[3];
  row.google.update.ad_storage = "granted";
  delete row.observations.actionUpdate;
  expect(check(data, "google", "withdraw").status).toBe("insufficient");
  row.observations.actionUpdate = { ad_storage: "granted" };
  expect(check(data, "google", "withdraw").status).toBe("issue");
  row.observations.timing.finalBoundary = false;
  for (const id of ["google", "storage"])
    expect(check(data, id, "withdraw").status).toBe("insufficient");
});

test("action evidence excludes stale keys and never compares server and page clocks", async ({ page }) => {
  await page.evaluate(installObserver);
  const data = fixture();
  const row = data.results[3];
  const recorder = observations();
  const capture = async (updates) => {
    const sample = await page.evaluate((updates) => {
      window.__consentAction();
      for (const update of updates) window.dataLayer.push(["consent", "update", update]);
      return window.__consentObservation();
    }, updates);
    const queue = await page.evaluate(readGoogleQueues);
    const timing = { actionStartMs: 180000, actionEndMs: 181000, elapsedMs: 182000 };
    row.evidence.commands = queue.sequence;
    row.google = queue.google;
    row.observations = recorder.checkpoint([], sample, new Set(), timing, queue);
    row.observations.timing.finalBoundary = true;
    return check(data, "google", "withdraw").status;
  };
  await page.evaluate(() => {
    window.dataLayer = [];
    window.dataLayer.push(["consent", "update", {
      analytics_storage: "granted", ad_storage: "granted",
      ad_user_data: "granted", ad_personalization: "granted",
    }]);
    window.__consentObservation();
  });
  expect(await capture([{ analytics_storage: "denied" }])).toBe("insufficient");
  expect(row.google.update.ad_storage).toBe("granted");
  expect(row.observations.actionUpdate).toEqual({ analytics_storage: "denied" });
  expect(await capture([
    { analytics_storage: "denied", ad_storage: "denied" },
    { ad_user_data: "denied", ad_personalization: "denied" },
  ])).toBe("verified");
  expect(await capture([{ functionality_storage: "granted" }])).toBe("insufficient");
  expect(await capture([{ ad_storage: "granted" }])).toBe("issue");
});

test("analytics needs review even on repeat. A matching marketing write needs three visits", () => {
  const data = fixture();
  const row = data.results[0];
  for (const vendor of ["Google Analytics", "Meta Pixel"]) {
    row.observations.lifecycle = [{ vendor, action: "created" }];
    const repeat = { scenario: "initial", observed: true, writes: [vendor] };
    data.deep.runs = [repeat];
    expect(check(data, "storage", "initial").status).toBe("conditional");
    data.deep.runs.push({ ...repeat });
    const expected = vendor === "Meta Pixel" ? "issue" : "conditional";
    expect(check(data, "storage", "initial").status).toBe(expected);
    const legacy = api.auditMetrics10(data).findings.find((f) => f.scenario === "initial");
    expect(legacy.status).toBe(expected);
    data.deep.runs[1].truncated = true;
    expect(check(data, "storage", "initial").status).toBe("conditional");
    delete data.deep.runs[1].truncated;
  }
  const partial = data.results[4];
  partial.recordedChoice = "audience-only";
  partial.observations.lifecycle = [{ vendor: "Google Analytics", action: "created" }];
  expect(check(data, "storage", "partial").status).toBe("verified");
  delete data.results[3].observations.timing.finalBoundary;
  const tracking = api.auditMetrics10(data).findings.filter((f) => f.category === "tracking");
  for (const finding of tracking)
    expect(check(data, "storage", finding.scenario).status).toBe(finding.status);
  data.results[1].recordedChoice = "audience-only";
  data.results[1].google.update.analytics_storage = "granted";
  for (const id of ["google", "consent"])
    expect(check(data, id, "reject").status).toBe("conditional");
});

test("visible controls and purpose labels stay scoped to each device", () => {
  const data = fixture();
  const banner = data.results[5].observations.forensics.banner;
  banner.rejectSmaller = true;
  banner.purposes = ["marketing"];
  expect(check(data, "usability", "mobile").status).toBe("conditional");
  expect(check(data, "disclosure", "mobile").status).toBe("conditional");
  expect(check(data, "disclosure", "initial").status).toBe("verified");
  data.results[7].observations.forensics.requests[0].kind = "library";
  expect(check(data, "disclosure", "mobile").status).toBe("insufficient");
  data.suggestions.vendors.push({ name: "Microsoft Clarity", purpose: "replay" });
  data.results[7].observations.forensics.requests.push({
    vendor: "Microsoft Clarity", kind: "measurement",
  });
  expect(check(data, "disclosure", "mobile").status).toBe("conditional");
  banner.purposes.push("replay");
  expect(check(data, "disclosure", "mobile").status).toBe("verified");
});
