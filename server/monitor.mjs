import { vendors } from "../public/index.js";
export const scenarios = ["initial", "reject", "accept", "withdraw"];
// Never persist URLs, cookies, arbitrary error text or storage keys from the runner.
export function summary(input) {
  if (input?.unavailable === true) return { state: "unavailable", checks: [] };
  if (
    !Array.isArray(input?.results) ||
    input.results.length !== scenarios.length
  )
    return null;
  const checks = [];
  for (const scenario of scenarios) {
    const r = input.results.find((row) => row?.scenario === scenario);
    if (
      typeof r?.complete !== "boolean" ||
      !Array.isArray(r.matches) ||
      !r.matches.every((name) => vendors.some((v) => v.name === name))
    )
      return null;
    checks.push({
      scenario,
      complete: r.complete,
      matches: [...new Set(r.matches)],
    });
  }
  const review = checks.some(
    (c) => !c.complete || (c.scenario !== "accept" && c.matches.length),
  );
  return { state: review ? "review" : "pass", checks };
}
