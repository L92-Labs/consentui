// Agency alpha.3 pure helpers. No server, network or API writes.
import { test, expect } from "@playwright/test";
import {
  environmentOf,
  hierarchy,
  technicalScore,
  portfolioTechnicalScore,
  normalizeVendors,
  loadVendors,
  saveVendors,
  authorizedSites,
  qaPlan,
} from "../public/agency-alpha3.js";
import { filterSites } from "../public/agency-portfolio.js";

const now = Date.UTC(2026, 11, 20, 12);
const s = (id, origin, extra = {}) => ({
  id: "p" + id, revision: 4, name: "Site " + id, origin, client_id: "c1", client: "Acme",
  brand_id: "b1", brand: "Main", total: 100, granted: 40, issues: [], status: "healthy", ...extra,
});
const prod = s(1, "https://shop.example");
const stage = s(2, "https://staging.shop.example", { issues: ["Not scanned at this revision", "Unpublished draft"], status: "attention" });
const tagged = s(3, "https://shop2.example", { environment: "staging" });

test("environment: explicit field wins, else host heuristic", () => {
  expect(environmentOf(prod)).toBe("production");
  expect(environmentOf(stage)).toBe("staging");
  expect(environmentOf(tagged)).toBe("staging");
  expect(environmentOf(s(4, "http://localhost:8080"))).toBe("staging");
  expect(environmentOf(s(5, "not a url"))).toBe("production");
  expect(environmentOf({ origin: "https://x.example", environment: "evil" })).toBe("production");
});

test("hierarchy groups client › brand › environment", () => {
  const [c] = hierarchy([prod, stage, tagged]);
  expect(c.name).toBe("Acme");
  expect(c.brands[0].environments.production.map((x) => x.id)).toEqual(["p1"]);
  expect(c.brands[0].environments.staging.map((x) => x.id)).toEqual(["p2", "p3"]);
});

test("filterSites accepts env filter", () => {
  expect(filterSites([prod, stage, tagged], { env: "staging" }).map((x) => x.id)).toEqual(["p2", "p3"]);
  expect(filterSites([prod, stage], { env: "production" }).map((x) => x.id)).toEqual(["p1"]);
});

test("technical score is weighted and production-heavy", () => {
  expect(technicalScore(prod)).toBe(100);
  expect(technicalScore(stage)).toBe(55);
  expect(technicalScore({ issues: ["Unknown", "Not scanned at this revision", "Monitoring needs review", "Scan older than 7 days", "No decisions in 30 days"] })).toBe(0);
  const mixed = portfolioTechnicalScore([prod, stage]);
  expect(mixed).toBeGreaterThan(77); // production weighs double
  expect(mixed).toBeLessThan(100);
  expect(portfolioTechnicalScore([])).toBeNull();
});

test("vendor library is bounded, deduped and plain text", () => {
  const v = normalizeVendors([
    { name: " GA4 ", category: "analytics", purpose: "stats\u0007" },
    { name: "ga4", category: "marketing" },
    { name: "", category: "analytics" },
    { name: "X".repeat(99), category: "bogus" },
  ]);
  expect(v).toHaveLength(2);
  expect(v.find((x) => x.name === "GA4")).toEqual({ name: "GA4", category: "analytics", purpose: "stats" });
  expect(v.find((x) => x.name.startsWith("X")).name).toHaveLength(60);
  expect(v.find((x) => x.name.startsWith("X")).category).toBe("functional");
  expect(normalizeVendors("nope")).toEqual([]);
  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, val) => mem.set(k, val) };
  saveVendors([{ name: "Hotjar", category: "replay" }], store);
  expect(loadVendors(store)).toEqual([{ name: "Hotjar", category: "replay", purpose: "" }]);
  expect(loadVendors({ getItem: () => "{bad" })).toEqual([]);
});

test("QA plan: authorized selection only, no ids, explicit no-publish", () => {
  const chosen = authorizedSites([prod, stage], new Set(["p2", "p999"]));
  expect(chosen.map((x) => x.id)).toEqual(["p2"]);
  const md = qaPlan(chosen, [{ name: "Hotjar", category: "replay", purpose: "" }], now);
  expect(md).toContain("# Consent QA plan · 2026-12-20");
  expect(md).toContain("This file changes nothing");
  expect(md).toContain("## Site 2 (staging)");
  expect(md).toContain("- [ ] Resolve: Not scanned at this revision");
  expect(md).toContain("- [ ] Hotjar (replay) blocked until opt-in");
  expect(md).not.toContain("p2");
  expect(md).not.toMatch(/revision 4|token|https:\/\/[^ ]*#/);
});
