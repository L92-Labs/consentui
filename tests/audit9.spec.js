import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const api = {};
runInNewContext(readFileSync("docs/checker-audit.js", "utf8"), { window: api });
const audit = api.consentAudit9;
const denied = {
  analytics_storage: "denied",
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
};
const fixture = () => ({
  results: [
    "initial",
    "reject",
    "accept",
    "partial",
    "withdraw",
    "mobile",
    "mobile-reject",
    "mobile-accept",
    "mobile-partial",
    "mobile-withdraw",
  ].map((scenario) => ({
    scenario,
    observed: true,
    google: {
      default: denied,
      update: /accept|partial/.test(scenario)
        ? { ...denied, analytics_storage: "granted" }
        : denied,
    },
    followUp: { observed: true, persisted: true },
  })),
});
test("weight only explicit results and compare identical coverage", () => {
  const d = fixture(),
    base = api.auditBaseline9(d);
  expect(audit(d)).toMatchObject({ score: 100, coverage: 100, google: 100 });
  d.results[6].google.update = { ...denied, ad_user_data: "granted" };
  expect(audit(d)).toMatchObject({ score: 75, google: 80 });
  expect(api.auditDelta9(d, base)).toContain("100 → 75/100");
  d.results[4].followUp.persisted = false;
  expect(audit(d).score).toBe(65);
  d.results[0].observed = false;
  expect(api.auditDelta9(d, base)).toContain("insufficient comparable");
  expect(api.auditDelta9(d, ["<html>", "PPPPP"])).toBe("");
});
test("a denied ping, unknown script and possible exemptions cannot prove failure", () => {
  const d = fixture();
  for (const r of d.results) {
    if (/reject|withdraw/.test(r.scenario)) r.recordedChoice = "audience-only";
    if (r.scenario === "initial") {
      r.google = {};
      r.hits = [{ gcs: "G100" }];
      r.observations = {
        indicators: ["gtm", "other"],
        storage: [{ vendor: "Analytics", action: "renewed" }],
      };
    }
  }
  expect(audit(d)).toMatchObject({ score: null, google: null, coverage: 35 });
  expect(audit(d).checks.some((c) => c.status === "fail")).toBe(false);
  expect(audit(d).writes[0].writer).toBe("Unknown");
  expect(audit(d).findings).toHaveLength(1);
  expect(audit(d).mode).toContain("advanced");
});
test("regional and conflicting signals remain open and saved mismatches stay independent", () => {
  const d = fixture();
  d.results[0].evidence = { regionalDefaults: true };
  d.results[3].hits = [{ gcs: "G100" }];
  d.results[6].recordedChoice = "all";
  const a = audit(d);
  expect(a.checks.map((c) => c.status)).toEqual([
    "unknown",
    "fail",
    "pass",
    "unknown",
    "pass",
    "pass",
  ]);
  expect(a.googleChecks[1].status).toBe("pass");
});

test("a pre-choice update and an old acceptance need different treatment", () => {
  const d = fixture();
  d.results[0].google.update = { ...denied, ad_personalization: "granted" };
  d.results[4].google.update = { ...denied, ad_storage: "granted" };
  d.results[4].observations = { commands: [] };
  expect(audit(d).googleChecks.map((c) => c.status)).toEqual([
    "fail",
    "pass",
    "pass",
    "pass",
    "unknown",
  ]);
  expect(audit(d, "fr").checks[0].reason).toContain("Ordinateur");
});

test("partial return evidence cannot pass the full return check", () => {
  const d = fixture();
  expect(audit(d, "fr").checks.at(-1).reason).toContain("Les quatre choix");
  d.results[9].followUp.persisted = null;
  expect(audit(d, "fr").checks.at(-1).reason).toContain("3 sur 4");
  expect(audit(d).coverage).toBe(90);
  expect(audit(d).checks.at(-1).status).toBe("unknown");
  d.results[7].followUp.persisted = false;
  expect(audit(d).checks.at(-1).status).toBe("fail");
});
