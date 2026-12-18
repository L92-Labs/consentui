import { vendors, purposes as allowed } from "../public/index.js";
export const scenarios = ["initial", "reject", "accept", "withdraw"];

export const analyticsOnly = "analytics-only";
const purposes = new Map(vendors.map(({ name, purpose }) => [name, purpose]));

function knownNames(names) {
  return Array.isArray(names) && names.every((name) => purposes.has(name));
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
// Never persist URLs, cookies, arbitrary error text or storage keys from the runner.
export function summary(input) {
  if (input?.unavailable === true) return { state: "unavailable", checks: [] };
  if (!Array.isArray(input?.results)) return null;
  const expected =
    input.results.length === scenarios.length + 1
      ? [...scenarios, analyticsOnly]
      : scenarios;
  if (input.results.length !== expected.length) return null;

  const checks = [];
  for (const scenario of expected) {
    const r = input.results.find((row) => row?.scenario === scenario);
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
    const matches = [...new Set(r.matches)];
    checks.push({
      scenario,
      complete: r.complete,
      matches,
      ...(r.granted && { granted: r.granted }),
      violations: violationsFor(scenario, matches, r.granted),
      ...(r.delayedMatches && {
        delayedMatches: [...new Set(r.delayedMatches)],
      }),
    });
  }

  const newVendors = input.newVendors;
  if (
    newVendors !== undefined &&
    (!knownNames(newVendors) ||
      !newVendors.every((name) =>
        checks.some((check) => check.matches.includes(name)),
      ))
  )
    return null;
  const review =
    newVendors?.length ||
    checks.some((c) => !c.complete || c.violations.length);
  return {
    state: review ? "review" : "pass",
    checks,
    ...(newVendors && { newVendors: [...new Set(newVendors)] }),
  };
}
