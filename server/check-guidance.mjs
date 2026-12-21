import { INTENTS, SIDES } from "./check-controls.mjs";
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
function meter(env) {
  return budget((q, ...args) => env.DB.prepare(q).bind(...args), "public", env);
}

// Page context is untrusted. Copy only finite, validated layout categories.
function sanitize(summary) {
  if (!Array.isArray(summary) || summary.length > 12) return [];
  const controls = [];
  for (const c of summary) {
    if (
      !INTENTS.includes(c?.intent) ||
      !SIDES.includes(c.side) ||
      !Number.isInteger(c.row) ||
      c.row < 0 ||
      c.row > 7
    )
      return [];
    controls.push({ intent: c.intent, side: c.side, row: c.row });
  }
  return controls;
}

// A ranking is never permission to act. Browser code must check the exact
// intent, uniqueness, containment and resulting state in each fresh visit.
export async function planControls(env, summary) {
  try {
    const available = sanitize(summary).filter(
      (c, _, all) =>
        c.intent !== "other" &&
        all.filter((x) => x.intent === c.intent).length === 1,
    );
    if (!available.length) return [];
    const client = createClient(env);
    if (!client) return [];
    const model =
      env.AI_MODEL_PLANNER ||
      env["AI_" + (env.AI_PROVIDER || "l92").toUpperCase() + "_MODEL_PLANNER"]
        ? client.select("planner")
        : client.select("checker");
    const prompt =
      'Rank distinct consent controls to verify in separate visits, refusal first. Omit uncertain controls. Return only {"intents":[]} with unique intent strings from this list. ' +
      JSON.stringify(available);
    const { value } = await infer(
      client,
      meter(env),
      model,
      prompt,
      model === "auto" ? 1024 : 384,
      4000,
    );
    const ranked = value?.intents;
    if (
      !Array.isArray(ranked) ||
      Object.keys(value).length !== 1 ||
      ranked.length > available.length ||
      new Set(ranked).size !== ranked.length ||
      !ranked.every((intent) => available.some((c) => c.intent === intent))
    )
      return [];
    return ranked;
  } catch {
    return [];
  }
}

const stores = ["cookie", "localStorage", "sessionStorage", "indexedDB"];
const purposes = ["analytics", "marketing", "replay", "preferences", "review"];
const signals = [
  "analytics_storage",
  "ad_storage",
  "ad_user_data",
  "ad_personalization",
];
const vector = (states) =>
  signals
    .map((k) =>
      states?.[k] === "granted" ? "G" : states?.[k] === "denied" ? "D" : "-",
    )
    .join("");
const list = (items) => (Array.isArray(items) ? items : []);
function evidence(report) {
  const categories = new Map(
    list(report.suggestions?.vendors).map((v) => [v?.name, v?.purpose]),
  );
  return list(report.results)
    .filter((r) => scenarios.includes(r?.scenario))
    .slice(0, 10)
    .map((r) => {
      if (r.observed !== true) return { scenario: r.scenario, observed: false };
      const events = list(r.replay?.events).slice(0, 200);
      const requests = events.filter((e) => e?.kind === "request");
      const checkpoint = events.findLast((e) => e?.kind === "storage");
      const byPurpose = (names) => {
        const counts = {};
        for (const name of new Set(list(names))) {
          const category = categories.get(name);
          const k = purposes.includes(category) ? category : "unknown";
          counts[k] = (counts[k] || 0) + 1;
        }
        return counts;
      };
      const delta = (field) =>
        stores.reduce((sum, k) => sum + list(checkpoint[field]?.[k]).length, 0);
      return {
        scenario: r.scenario,
        observed: true,
        ...(["all", "audience-only", "necessary-only", "analytics-only", "analytics-and-ads"].includes(r.recordedChoice)
          ? { recordedChoice: r.recordedChoice }
          : {}),
        storageGrantPings: list(r.hits).filter((h) => typeof h?.gcs === "string" && /^G1(?:1[01-]|[0-]1)$/.test(h.gcs)).length,
        requestedServices: byPurpose(r.requests),
        storedServices: byPurpose(r.storage),
        ...(r.replay
          ? {
              attempts: requests.length,
              sandboxCopies: requests.filter((e) => e.outcome === "delivered")
                .length,
              truncated: r.replay.truncated === true,
            }
          : {}),
        ...(checkpoint
          ? { added: delta("added"), removed: delta("removed") }
          : {}),
        googlePings: list(r.hits).length,
        defaults: vector(r.google?.default),
        updates: vector(r.google?.update),
      };
    });
}
export async function guidance(env, report, controls) {
  const client = createClient(env);
  const empty = {
    provider: client?.provider,
    status: "unavailable",
    actions: [],
    tips: [],
  };
  try {
    if (!client) return empty;
    const rows = evidence(report);
    if (!rows.length) return empty;
    const layouts = list(controls)
      .slice(0, 2)
      .map((group) => ({
        mobile: group?.mobile === true,
        controls: sanitize(group?.controls),
      }));
    const prompt =
      "Prioritize manual consent checks. Compare initial vs reject, accept vs withdraw, partial (analytics only), and phone vs desktop. Compare the saved banner choice with storageGrantPings (requests indicating permission for ad or analytics storage). A request during a change may precede the save. Missing evidence is unknown. Sandbox copies do not prove tracking. Added/removed count service-store pairs. Google defaults/updates encode analytics, ad storage, ad user data, personalization (G granted, D denied, - unseen). Reply with one JSON object only. No reasoning, prose, markdown, or extra keys. " +
      'Use exactly this shape: {"actions":[],"tips":[]}. Each array must contain 0 to 5 distinct strings. ' +
      "For actions choose only from " + JSON.stringify(rows.map((row) => row.scenario)) +
      ". For tips choose only from " + JSON.stringify(tips) +
      ". Select the most useful checks first. Evidence follows. " +
      JSON.stringify({ rows, controls: layouts });
    const model = client.select("checker");
    const { value } = await infer(
      client,
      meter(env),
      model,
      prompt,
      model === "auto" ? 1536 : 640,
      22000,
    );
    const allowed = (xs, options) =>
      Array.isArray(xs) &&
      xs.length <= 5 &&
      new Set(xs).size === xs.length &&
      xs.every((x) => options.includes(x));
    if (
      !allowed(
        value?.actions,
        rows.map((r) => r.scenario),
      ) ||
      !allowed(value.tips, tips) ||
      Object.keys(value).length !== 2
    )
      return empty;
    return { ...empty, ...value, status: "assisted" };
  } catch {
    return empty;
  }
}
