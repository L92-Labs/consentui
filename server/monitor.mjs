import { scanVendors as vendors } from "../public/signals.js";
import { purposes as allowed } from "../public/index.js";

export const scenarios = ["initial", "reject", "accept", "withdraw"];
export const analyticsOnly = "analytics-only";
export const maxScanPages = 5;
const purposes = new Map(vendors.map(({ name, purpose }) => [name, purpose]));
const unique = (values) => [...new Set(values)];

function knownNames(names) {
  return (
    Array.isArray(names) &&
    names.length <= purposes.size &&
    names.every((name) => purposes.has(name))
  );
}

export function violationsFor(scenario, matches, granted) {
  if (scenario === "accept" && granted)
    return matches.filter(
      (name) =>
        !granted.includes(purposes.get(name)) ||
        (name === "Microsoft Clarity" && !granted.includes("analytics")),
    );
  if (scenario === "accept") return [];
  if (scenario === analyticsOnly)
    return matches.filter((name) => purposes.get(name) !== "analytics");
  return matches;
}

function summarizeChecks(results, initialOnly = false) {
  if (!Array.isArray(results)) return null;
  const expected = initialOnly
    ? ["initial"]
    : results.length === scenarios.length + 1
      ? [...scenarios, analyticsOnly]
      : scenarios;
  if (results.length !== expected.length) return null;

  const checks = [];
  for (const scenario of expected) {
    const r = results.find((row) => row?.scenario === scenario);
    if (
      typeof r?.complete !== "boolean" ||
      !knownNames(r.matches) ||
      (r.granted !== undefined &&
        (scenario !== "accept" ||
          !Array.isArray(r.granted) ||
          r.granted.length > allowed.length ||
          !r.granted.every((p) => allowed.includes(p)))) ||
      (r.delayedMatches !== undefined &&
        (!knownNames(r.delayedMatches) ||
          !r.delayedMatches.every((name) => r.matches.includes(name))))
    )
      return null;
    const matches = unique(r.matches);
    checks.push({
      scenario,
      complete: r.complete,
      matches,
      ...(r.granted && { granted: unique(r.granted) }),
      violations: violationsFor(scenario, matches, r.granted),
      ...(r.delayedMatches && { delayedMatches: unique(r.delayedMatches) }),
    });
  }
  return checks;
}

export const verificationKeys = [
  "scenarios",
  "googleChecked",
  "googleWithheld",
  "googleFailures",
  "serverAttested",
  "serverFailures",
  "replayFailures",
  "bookingLinks",
  "frames",
  "pixels",
  "databases",
  "caches",
  "storageUnavailable",
];
export function verificationCounts(value) {
  return Object.fromEntries(verificationKeys.map((k) => [k, value?.[k]]));
}

function summarizePages(inputs, inventory) {
  if (
    !Array.isArray(inputs) ||
    inputs.length === 0 ||
    inputs.length > maxScanPages ||
    typeof inventory !== "boolean"
  )
    return null;

  const pages = [];
  for (const input of inputs) {
    if (input?.unavailable === true) {
      pages.push(null);
      continue;
    }
    if (typeof input?.banner !== "boolean" || typeof input.proxy !== "boolean")
      return null;
    const checks = summarizeChecks(input.results, inventory || !input.banner);
    if (!checks) return null;
    const qa = input.dialogQA;
    if (
      qa !== undefined &&
      (!input.banner ||
        inventory ||
        typeof qa?.accessible !== "boolean" ||
        typeof qa?.equalProminence !== "boolean")
    )
      return null;
    const counts = input.verification;
    if (
      counts !== undefined &&
      (counts?.scenarios !== checks.length ||
        verificationKeys.some(
          (k) =>
            !Number.isSafeInteger(counts[k]) ||
            counts[k] < 0 ||
            counts[k] > checks.length * 500,
        ) ||
        counts.googleChecked + counts.googleWithheld + counts.googleFailures >
          checks.length ||
        counts.serverAttested + counts.serverFailures > checks.length ||
        counts.replayFailures > checks.length ||
        counts.storageUnavailable > checks.length)
    )
      return null;
    pages.push({
      counts,
      banner: input.banner,
      proxy: input.proxy,
      checks,
      qa,
    });
  }

  const available = pages.filter(Boolean);
  const coverage = {
    pages: pages.length,
    scanned: available.length,
    banners: available.filter((page) => page.banner).length,
    proxyPages: available.filter((page) => page.proxy).length,
    inventory,
  };

  const planned = unique(
    available.flatMap((page) => page.checks.map((c) => c.scenario)),
  );
  const checks = planned.map((scenario) => {
    const applicable = available.filter(
      (page) =>
        scenario !== analyticsOnly ||
        page.checks.some((c) => c.scenario === scenario),
    );
    const rows = applicable.map((page) =>
      page.checks.find((c) => c.scenario === scenario),
    );
    const observed = rows.filter(Boolean);
    return {
      scenario,
      complete:
        available.length === pages.length && rows.every((row) => row?.complete),
      matches: unique(observed.flatMap((row) => row.matches)),
      violations: unique(observed.flatMap((row) => row.violations)),
      delayedMatches: unique(
        observed.flatMap((row) => row.delayedMatches ?? []),
      ),
    };
  });
  const tested = available.filter((page) => page.qa);
  const dialogQA = tested.length
    ? {
        checked: tested.length,
        accessibilityFailures: tested.filter((page) => !page.qa.accessible)
          .length,
        prominenceFailures: tested.filter((page) => !page.qa.equalProminence)
          .length,
      }
    : undefined;
  const counted = available.filter((p) => p.counts);
  const verification = counted.length
    ? Object.fromEntries(
        verificationKeys.map((k) => [
          k,
          counted.reduce((n, p) => n + p.counts[k], 0),
        ]),
      )
    : undefined;
  return { checks, coverage, dialogQA, verification };
}

// Retain catalog names and aggregate counts. Drop raw browser evidence.
export function summary(input) {
  if (input?.unavailable === true) return { state: "unavailable", checks: [] };
  const pageSummary =
    input?.pageReports === undefined
      ? null
      : summarizePages(input.pageReports, input.inventory);
  if (input?.pageReports !== undefined && !pageSummary) return null;
  const checks = pageSummary?.checks ?? summarizeChecks(input?.results);
  if (!checks) return null;

  const newVendors = input.newVendors;
  if (
    newVendors !== undefined &&
    (!knownNames(newVendors) ||
      !newVendors.every((name) =>
        checks.some((check) => check.matches.includes(name)),
      ))
  )
    return null;

  const coverage = pageSummary?.coverage;
  const dialogQA = pageSummary?.dialogQA;
  const verification = pageSummary?.verification;
  const review =
    verification?.googleFailures ||
    verification?.serverFailures ||
    verification?.replayFailures ||
    dialogQA?.accessibilityFailures ||
    dialogQA?.prominenceFailures ||
    newVendors?.length ||
    checks.some((c) => !c.complete || c.violations.length) ||
    coverage?.proxyPages ||
    (coverage && !coverage.inventory && coverage.banners < coverage.scanned);
  return {
    state: !checks.length ? "unavailable" : review ? "review" : "pass",
    checks,
    ...(newVendors && { newVendors: unique(newVendors) }),
    ...(verification && { verification }),
    ...(coverage && { coverage }),
    ...(dialogQA && { dialogQA }),
  };
}
