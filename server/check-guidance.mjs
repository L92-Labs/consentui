import { budget, infer } from "./assistant.mjs";
import { createClient } from "./smart-router.mjs";

export const tips = [
  "verify-storage",
  "check-google",
  "verify-controls",
  "inspect-requests",
  "test-withdrawal",
];
const scenarios = [
  "initial",
  "reject",
  "accept",
  "withdraw",
  "partial",
  "mobile",
  "mobile-reject",
  "mobile-accept",
  "mobile-withdraw",
  "mobile-partial",
];
export async function guidance(env, report, controls) {
  const client = createClient(env);
  const empty = {
    provider: client?.provider,
    status: "unavailable",
    actions: [],
    tips: [],
  };
  try {
    const rows = report.results
      .filter((r) => scenarios.includes(r.scenario))
      .map((r) => ({
        scenario: r.scenario,
        observed: r.observed === true,
        requests: r.requests.length,
        storage: r.storage.length,
        googlePings: r.hits.length,
      }));
    const prompt =
      "Prioritize consent checks to repeat manually. Missing evidence does not mean failure. Return only JSON with exactly two fields: actions (up to 5 scenario IDs in evidence), tips (up to 5 of " +
      tips.join(", ") +
      "). " +
      JSON.stringify({ rows, controls });
    const meter = budget(
      (q, ...args) => env.DB.prepare(q).bind(...args),
      "public",
      env,
    );
    const { value } = await infer(
      client,
      meter,
      client.select("checker"),
      prompt,
      350,
      6500,
    );
    const list = (xs, allowed) =>
      Array.isArray(xs) &&
      xs.length <= 5 &&
      xs.every((x) => allowed.includes(x));
    if (
      !list(
        value?.actions,
        rows.map((r) => r.scenario),
      ) ||
      !list(value.tips, tips) ||
      Object.keys(value).length !== 2
    )
      return empty;
    return { ...empty, ...value, status: "assisted" };
  } catch {
    return empty;
  }
}
