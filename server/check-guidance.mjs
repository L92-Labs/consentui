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
// Only compare events inside one sample. Near times and multiple updates
// cannot establish which consent state applied to a particular request.
function requestTiming(commands) {
  if (!Array.isArray(commands) || commands.length >= 200) return;
  const times = (kind) => commands
    .filter((e) => e?.kind === kind && Number.isInteger(e.ms) && e.ms >= 0 && e.ms <= 3600000)
    .map((e) => e.ms);
  // Align with the Inspector’s 50 ms ordering uncertainty window.
  const requests = times("request").filter(t => !commands.some(c =>
    ["default","update"].includes(c?.kind) && Math.abs(t - c.ms) < 50));
  const defaults = times("default");
  const updates = times("update");
  if (!requests.length) return;
  const timing = {};
  if (defaults.length)
    timing.beforeFirstDefault = requests.filter((t) => t < Math.min(...defaults)).length;
  if (updates.length === 1) {
    timing.beforeUpdate = requests.filter((t) => t < updates[0]).length;
    timing.afterUpdate = requests.filter((t) => t > updates[0]).length;
  }
  if (Object.keys(timing).length) return timing;
}

function lifecycle(row, byPurpose) {
  const storage = row.observations?.storage;
  if (!Array.isArray(storage)) return;
  const actions = {};
  const writes = new Set();
  for (const event of storage.slice(0, 200)) {
    if (!["created", "renewed", "retained", "deleted", "read"].includes(event?.action)) continue;
    if (typeof event.vendor !== "string" || !event.vendor) continue;
    (actions[event.action] ??= []).push(event.vendor);
    if (event.action === "created" || event.action === "renewed") writes.add(event.vendor);
  }
  const counts = {};
  for (const [action, names] of Object.entries(actions)) counts[action] = byPurpose(names);
  // Match the same service locally. Two services with the same purpose
  // do not independently corroborate a write.
  if (writes.size)
    counts.writtenAndRequested = byPurpose(list(row.requests).filter((name) => writes.has(name)));
  if (storage.length >= 200) counts.possiblyTruncated = true;
  return counts;
}

function compareDevices(rows) {
  const comparisons = [];
  for (const desktop of rows) {
    if (!desktop.observed || desktop.scenario.startsWith("mobile")) continue;
    const name = desktop.scenario === "initial" ? "mobile" : "mobile-" + desktop.scenario;
    const phone = rows.find((row) => row.scenario === name);
    if (!phone?.observed) continue;
    const comparison = { desktop: desktop.scenario, phone: name };
    if (desktop.recordedChoice && phone.recordedChoice && desktop.recordedChoice !== phone.recordedChoice) {
      comparison.differentSavedChoices = true;
    } else if ([desktop, phone].every((row) => row.lifecycle && !row.lifecycle.possiblyTruncated)) {
      const wrote = (row, purpose) => row.lifecycle.created?.[purpose] || row.lifecycle.renewed?.[purpose];
      for (const purpose of purposes) {
        const left = wrote(desktop, purpose), right = wrote(phone, purpose);
        if (!left && !right) continue;
        const key = left && right ? "writesOnBoth" : left ? "writesSeenDesktopOnly" : "writesSeenPhoneOnly";
        (comparison[key] ??= []).push(purpose);
      }
    } else continue;
    if (Object.keys(comparison).length > 2) comparisons.push(comparison);
  }
  return comparisons;
}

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
          if (typeof name !== "string" || !name) continue;
          const category = categories.get(name);
          const k = purposes.includes(category) ? category : "unknown";
          counts[k] = (counts[k] || 0) + 1;
        }
        return counts;
      };
      const grants = list(r.hits).filter((h) =>
        typeof h?.gcs === "string" && /^G1(?:1[01-]|[0-]1)$/.test(h.gcs));
      const fieldHints = list(r.observations?.fields).slice(0, 200)
        .filter((f) => ["uid", "user_id", "email", "custom_dimension"].includes(f?.kind))
        .map((f) => f.vendor);
      const delta = (field) =>
        stores.reduce((sum, k) => sum + list(checkpoint[field]?.[k]).length, 0);
      return {
        scenario: r.scenario,
        observed: true,
        ...(["all", "audience-only", "necessary-only", "analytics-only", "analytics-and-ads"].includes(r.recordedChoice)
          ? { recordedChoice: r.recordedChoice }
          : {}),
        storageGrantPings: grants.length,
        ...(grants.length ? {
          adGrantPings: grants.filter((h) => h.gcs[2] === "1").length,
          analyticsGrantPings: grants.filter((h) => h.gcs[3] === "1").length,
        } : {}),
        lifecycle: lifecycle(r, byPurpose),
        ...(fieldHints.length ? { fieldHintServices: byPurpose(fieldHints) } : {}),
        ...(r.evidence?.truncated === true
          ? { signalsTruncated: true }
          : { googleRequestTiming: requestTiming(r.observations?.commands) }),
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

function allowed(xs, options) {
  return Array.isArray(xs) &&
    xs.length <= 5 &&
    new Set(xs).size === xs.length &&
    xs.every((x) => options.includes(x));
}

// A second opinion can only corroborate a manual check. A grant or a write
// may predate the saved choice, so none of these are compliance verdicts.
function contradictsChoice(row) {
  const necessary = row.recordedChoice === "necessary-only";
  if (!necessary && !["analytics-only", "audience-only"].includes(row.recordedChoice))
    return false;
  const wrote = (purpose) => row.lifecycle?.created?.[purpose] || row.lifecycle?.renewed?.[purpose];
  return row.adGrantPings > 0 || row.updates.slice(1).includes("G") ||
    wrote("marketing") || wrote("replay") || wrote("preferences") ||
    (necessary && (row.analyticsGrantPings > 0 || row.updates[0] === "G" || wrote("analytics")));
}

async function reviewAdvice(env, client, model, advice, rows) {
  const reliable = rows.filter((row) =>
    row.observed && !row.signalsTruncated && !row.truncated &&
    !row.lifecycle?.possiblyTruncated &&
    rows.filter((other) => other.scenario === row.scenario).length === 1);
  const pairs = compareDevices(reliable).filter((pair) =>
    (pair.differentSavedChoices || pair.writesSeenDesktopOnly || pair.writesSeenPhoneOnly) &&
    (advice.actions.includes(pair.desktop) || advice.actions.includes(pair.phone)));
  const relevant = new Set(pairs.flatMap((pair) => [pair.desktop, pair.phone]));
  for (const row of reliable)
    if (advice.actions.includes(row.scenario) && contradictsChoice(row))
      relevant.add(row.scenario);
  const reviewedScenarios = advice.actions.filter((id) => relevant.has(id));
  if (!reviewedScenarios.length) return advice;

  const prompt =
    "Independently verify which candidates merit a manual consent check. " +
    "Require a device difference by purpose or saved choice, or a saved choice inconsistent with a creation, renewal, Google update or grant ping. " +
    "Updates encode analytics, ad storage, ad user data and personalization (G granted, D denied, - unseen). Audience-only allows measurement for this comparison. " +
    "Missing or truncated evidence is unknown. A difference does not prove absence. Timing cannot establish a violation. " +
    'Return only {"actions":[]} with distinct supported candidate IDs. Omit uncertain cases. ' +
    JSON.stringify({
      candidates: reviewedScenarios,
      rows: reliable.filter((row) => relevant.has(row.scenario)).map((row) => ({
        scenario: row.scenario,
        recordedChoice: row.recordedChoice,
        created: row.lifecycle?.created,
        renewed: row.lifecycle?.renewed,
        adGrantPings: row.adGrantPings,
        analyticsGrantPings: row.analyticsGrantPings,
        updates: row.updates,
      })),
      comparisons: pairs,
    });
  try {
    const { value } = await infer(client, meter(env), model, prompt, model === "auto" ? 1024 : 384, 6000);
    if (!allowed(value?.actions, reviewedScenarios) || Object.keys(value).length !== 1)
      return { ...advice, review: "unavailable" };
    const actions = advice.actions.filter((id) => !relevant.has(id) || value.actions.includes(id));
    return {
      ...advice,
      actions,
      review: actions.length === advice.actions.length ? "agreed" : "disputed",
      reviewedScenarios,
    };
  } catch {
    return { ...advice, review: "unavailable" };
  }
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
      "Rank manual consent checks by evidence. First check optional cookie creation or renewal before choice, on refusal or withdrawal, or outside the saved choice. " +
      "Favor matching requests (writtenAndRequested counts same services), repeated evidence and desktop/phone differences. Device comparisons are by purpose, not identity. Single-device observations do not prove absence elsewhere. " +
      "Compare initial vs reject, accept vs withdraw, and partial (analytics only). Audience-only records a measurement setting. After refusal or withdrawal it proves neither a breach nor an exemption. Check cookie changes independently. Retained, read, deleted, stored or inferred added/removed service-store pairs do not establish new writes. " +
      "Compare saved choices with Google storage grant pings by type. Google defaults/updates encode analytics, ad storage, ad user data, personalization (G granted, D denied, - unseen). " +
      "Google request timing counts relative to observed commands cannot date individual grants or prove the save happened first. Requests may be cookieless. Sandbox copies and field hints prove neither identification nor delivery. " +
      "Missing or truncated evidence is unknown. Use unobserved visits only for manual control checks. Reply with one JSON object only. No reasoning, prose, markdown, or extra keys. " +
      'Use exactly this shape: {"actions":[],"tips":[]}. Each array must contain 0 to 5 distinct strings. ' +
      "For actions choose only from " + JSON.stringify(rows.map((row) => row.scenario)) +
      ". For tips choose only from " + JSON.stringify(tips) +
      ". Select the most useful checks first. Evidence follows. " +
      JSON.stringify({ rows, comparisons: compareDevices(rows), controls: layouts });
    const model = client.select("checker");
    const { value } = await infer(
      client,
      meter(env),
      model,
      prompt,
      model === "auto" ? 1536 : 640,
      35000,
    );
    if (
      !allowed(
        value?.actions,
        rows.map((r) => r.scenario),
      ) ||
      !allowed(value.tips, tips) ||
      Object.keys(value).length !== 2
    )
      return empty;
    const advice = { ...empty, ...value, status: "assisted" };
    return env.AI_CHECK_REVIEW === "true"
      ? reviewAdvice(env, client, model, advice, rows)
      : advice;
  } catch {
    return empty;
  }
}
