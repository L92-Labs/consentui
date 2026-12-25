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
function plannerModel(env, client) {
  return env.AI_MODEL_PLANNER ||
    env["AI_" + (env.AI_PROVIDER || "l92").toUpperCase() + "_MODEL_PLANNER"]
    ? client.select("planner")
    : client.select("checker");
}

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
    const model = plannerModel(env, client);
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
const choices = ["all", "audience-only", "necessary-only", "analytics-only", "analytics-and-ads"];
const repeatable = [
  "initial", "reject", "withdraw", "partial",
  "mobile", "mobile-reject", "mobile-withdraw", "mobile-partial",
];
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
// Request clocks and action bounds share the navigation origin. Never
// correlate a particular grant or storage change by proximity alone.
function actionTiming(timing, byPurpose) {
  if (!timing || !Array.isArray(timing.requests) || timing.requests.length >= 200) return;
  const { actionStartMs: start, actionEndMs: end, elapsedMs } = timing;
  if (![start, end, elapsedMs].every(Number.isInteger) ||
      start < 0 || start > end || end > elapsedMs || elapsedMs > 3600000) return;
  const before = [], after = [], uncertain = [];
  for (const request of timing.requests) {
    if (!Number.isInteger(request?.ms) || request.ms < 0 || request.ms > elapsedMs ||
        !validName(request.vendor)) continue;
    if (request.ms <= start - 50) before.push(request.vendor);
    else if (request.ms >= end + 50) after.push(request.vendor);
    else uncertain.push(request.vendor);
  }
  if (before.length || after.length || uncertain.length)
    return { before: byPurpose(before), duringOrNear: byPurpose(uncertain), after: byPurpose(after) };
}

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

// Prefer snapshot changes over legacy setter-derived events. Attempts alone
// cannot establish a renewal. Compare service identities only in this process.
function storageEvents(row) {
  const events = row.observations?.lifecycle;
  if (!Array.isArray(events)) return row.observations?.storage;
  return events.slice(0, 200).map((event) =>
    event?.action === "expiry-extended" ? { action: "renewed", vendor: event.vendor } : event);
}

function lifecycle(row, byPurpose) {
  const storage = storageEvents(row);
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
  if (storage.length >= 200 || list(row.observations?.incompleteStores).length) counts.possiblyTruncated = true;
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

const validGrant = (gcs) => typeof gcs === "string" && /^G1(?:1[01-]|[0-]1)$/.test(gcs);
const validName = (name) => typeof name === "string" && name.length > 0 && name !== "Unknown";

// Compare explicit states only. A missing ping or mixed states within a
// single visit cannot establish a difference between visits.
function pingState(values, index) {
  const states = new Set(values.filter((value) =>
    typeof value === "string" && /^G1[01-]{2}$/.test(value) && value[index] !== "-",
  ).map((value) => value[index]));
  if (states.size === 1) return states.has("1") ? "granted" : "denied";
}

function repeatEvidence(row, runs, byPurpose) {
  if (!repeatable.includes(row.scenario)) return;
  const id = row.scenario === "mobile" ? "mobile-initial" : row.scenario;
  const matches = list(runs).slice(0, 32).filter((run) => run?.scenario === id).slice(0, 2);
  if (!matches.length) return;
  const events = storageEvents(row);
  const original = new Set(list(events).slice(0, 200)
    .filter((e) => ["created", "renewed"].includes(e?.action))
    .map((e) => e.vendor));
  const pings = list(row.hits).slice(0, 200).map((hit) => hit?.gcs);
  const grants = pings.filter(validGrant);
  return matches.map((run) => {
    if (run.observed !== true || run.truncated === true || run.evidence?.truncated === true)
      return { observed: false };
    const fresh = { observed: true };
    if (choices.includes(run.recordedChoice)) fresh.recordedChoice = run.recordedChoice;
    if (Array.isArray(run.requests)) fresh.requestedServices = byPurpose(run.requests);
    if (Array.isArray(run.storage)) fresh.storedServices = byPurpose(run.storage);
    if (!list(run.incompleteStores).length && !list(row.observations?.incompleteStores).length &&
        (!row.scenario.endsWith("withdraw") || (row.observations?.timing?.finalBoundary && run.finalBoundary)) &&
        Array.isArray(run.writes) && run.writes.length < 200 && run.writes.every(validName)) {
      fresh.writes = byPurpose(run.writes);
      if (Array.isArray(events) && events.length < 200 && [...original].every(validName)) {
        fresh.sameServiceWrites = byPurpose(run.writes.filter((name) => original.has(name)));
        fresh.differentWrites = run.writes.some((name) => !original.has(name)) ||
          [...original].some((name) => !run.writes.includes(name));
      }
    }
    if (Array.isArray(run.gcs) && run.gcs.length < 200) {
      const seen = run.gcs.filter(validGrant);
      fresh.differentGrants = [2, 3].some((index) => {
        const before = pingState(pings, index), after = pingState(run.gcs, index);
        return before && after && before !== after;
      });
      fresh.adGrant = seen.some((gcs) => gcs[2] === "1");
      fresh.analyticsGrant = seen.some((gcs) => gcs[3] === "1");
      fresh.sameGrantType = (fresh.adGrant && grants.some((gcs) => gcs[2] === "1")) ||
        (fresh.analyticsGrant && grants.some((gcs) => gcs[3] === "1"));
    }
    return fresh;
  });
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
      const grants = list(r.hits).filter((h) => validGrant(h?.gcs));
      const fieldHints = list(r.observations?.fields).slice(0, 200)
        .filter((f) => ["uid", "user_id", "email", "custom_dimension"].includes(f?.kind))
        .map((f) => f.vendor);
      const delta = (field) =>
        stores.reduce((sum, k) => sum + list(checkpoint[field]?.[k]).length, 0);
      return {
        scenario: r.scenario,
        observed: true,
        ...(choices.includes(r.recordedChoice)
          ? { recordedChoice: r.recordedChoice }
          : {}),
        storageGrantPings: grants.length,
        ...(grants.length ? {
          adGrantPings: grants.filter((h) => h.gcs[2] === "1").length,
          analyticsGrantPings: grants.filter((h) => h.gcs[3] === "1").length,
        } : {}),
        lifecycle: lifecycle(r, byPurpose),
        repeats: repeatEvidence(r, report.deep?.runs, byPurpose),
        ...(fieldHints.length ? { fieldHintServices: byPurpose(fieldHints) } : {}),
        ...(r.evidence?.truncated === true
          ? { signalsTruncated: true }
          : {
              googleRequestTiming: requestTiming(r.observations?.commands),
              actionTiming: actionTiming(r.observations?.timing, byPurpose),
            }),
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
        updates: vector(r.observations?.forensics && !["initial", "mobile"].includes(r.scenario)
          ? r.observations.actionUpdate : r.google?.update),
      };
    });
}

// Scanner owns the visit budget and execution. Only rank existing journeys,
// using categorical facts (no vendor names, timings, counts or page text).
export async function planRepeats(env, results) {
  try {
    if (!Array.isArray(results) || results.length > scenarios.length) return [];
    const rows = evidence({ results });
    const unique = rows.filter((row) =>
      row.observed && repeatable.includes(row.scenario) &&
      rows.filter((other) => other.scenario === row.scenario).length === 1);
    const { differences } = reviewCandidates(rows);
    const candidates = unique.map((row) => {
      const differentChoice = differences.some((pair) => pair.differentSavedChoices &&
        (pair.desktop === row.scenario || pair.phone === row.scenario));
      return {
        scenario: row.scenario,
        recordedChoice: row.recordedChoice,
        ...(differentChoice ? { differentSavedChoices: true } : {}),
        writeSeen: !!(row.lifecycle?.created || row.lifecycle?.renewed),
        matchingRequest: !!Object.keys(row.lifecycle?.writtenAndRequested ?? {}).length,
        adGrant: !!row.adGrantPings,
        analyticsGrant: !!row.analyticsGrantPings,
        updates: row.updates,
        requestBeforeDefault: !!row.googleRequestTiming?.beforeFirstDefault,
        requestAfterAction: !!Object.keys(row.actionTiming?.after ?? {}).length,
        truncated: !!(row.signalsTruncated || row.truncated || row.lifecycle?.possiblyTruncated),
      };
    });
    if (!candidates.length) return [];
    const client = createClient(env);
    if (!client) return [];
    const model = plannerModel(env, client);
    const prompt =
      "Choose up to four fresh visits to resolve uncertainty. Prioritize writes with matching requests, grants inconsistent with saved choices and requests before defaults. " +
      "When differentSavedChoices is true, include both desktop and phone scenarios to retest that discrepancy. Do not infer writes from a grant. " +
      "Updates encode analytics, ad storage, ad user data and personalization (G granted, D denied, - unseen). False means unseen. Truncation can hide evidence. " +
      'Return only {"scenarios":[]} with distinct scenario strings from these candidates. ' +
      JSON.stringify(candidates);
    const { value } = await infer(client, meter(env), model, prompt, model === "auto" ? 1024 : 384, 4000);
    if (!allowed(value?.scenarios, candidates.map((row) => row.scenario)) ||
        value.scenarios.length > 4 || Object.keys(value).length !== 1) return [];
    return value.scenarios;
  } catch {
    return [];
  }
}

function allowed(xs, options) {
  return Array.isArray(xs) &&
    xs.length <= 5 &&
    new Set(xs).size === xs.length &&
    xs.every((x) => options.includes(x));
}

// A second opinion can only corroborate a manual check. A grant or a write
// may predate the saved choice, so none of these are compliance verdicts.
function choiceConflict(row) {
  const necessary = row.recordedChoice === "necessary-only";
  if (!necessary && !["analytics-only", "audience-only"].includes(row.recordedChoice)) return;
  const wrote = (purpose) => row.lifecycle?.created?.[purpose] || row.lifecycle?.renewed?.[purpose];
  if (wrote("marketing") || wrote("replay") || wrote("preferences") ||
      (necessary && wrote("analytics"))) return "choice-write";
  if (row.adGrantPings > 0 || row.updates.slice(1).includes("G") ||
      (necessary && (row.analyticsGrantPings > 0 || row.updates[0] === "G"))) return "choice-grant";
}

// These alternatives are hypotheses to test, never findings or model text.
const checks = {
  "repeat-difference": ["variable-loading", "inspect-requests"],
  "repeat-write": ["shared-trigger", "verify-storage"],
  "repeat-grant": ["delayed-update", "check-google"],
  "request-before-default": ["late-default", "check-google"],
  "request-after-action": ["cookieless-request", "inspect-requests"],
  "choice-write": ["exempt-service", "verify-storage"],
  "choice-grant": ["delayed-update", "check-google"],
  "device-difference": ["different-layout", "verify-controls"],
};

function checkFor(row, paired) {
  const repeats = list(row.repeats).filter((run) => run.observed);
  if (repeats.some((run) => run.differentWrites || run.differentGrants ||
      (row.recordedChoice && run.recordedChoice && row.recordedChoice !== run.recordedChoice)))
    return "repeat-difference";
  if (repeats.some((run) => Object.keys(run.sameServiceWrites ?? {}).length)) return "repeat-write";
  if (repeats.some((run) => run.sameGrantType)) return "repeat-grant";
  if (row.googleRequestTiming?.beforeFirstDefault) return "request-before-default";
  const conflict = choiceConflict(row);
  if (conflict) return conflict;
  if (paired) return "device-difference";
  if (repeatable.includes(row.scenario) && Object.keys(row.actionTiming?.after ?? {}).length)
    return "request-after-action";
}

// Never expose raw error text, HTTP bodies, model names or parse offsets.
function diagnosis(error) {
  if (error?.message === "quota") return "quota";
  if (error?.message === "Model unavailable") return "model";
  if (error?.message === "AI output truncated") return "truncated";
  if (error instanceof SyntaxError || error?.message === "AI output") return "invalid-output";
  if (["provider", "timeout", "model", "rate-limit", "invalid-output"].includes(error?.reason))
    return error.reason;
  return "metering";
}

// Both passes use the same deterministic eligibility rules. No model can
// invent the supporting observation or supply its own alternative explanation.
function reviewCandidates(rows) {
  const reliable = rows.filter((row) =>
    row.observed && !row.signalsTruncated && !row.truncated &&
    !row.lifecycle?.possiblyTruncated &&
    rows.filter((other) => other.scenario === row.scenario).length === 1);
  const differences = compareDevices(reliable).filter((pair) =>
    pair.differentSavedChoices || pair.writesSeenDesktopOnly || pair.writesSeenPhoneOnly);
  const paired = new Set(differences.flatMap((pair) => [pair.desktop, pair.phone]));
  const eligible = [];
  for (const row of reliable) {
    const scenario = row.scenario;
    const evidence = checkFor(row, paired.has(scenario));
    if (!evidence) continue;
    const [alternative, tip] = checks[evidence];
    eligible.push({ scenario, evidence, alternative, tip });
  }
  return { eligible, reliable, differences };
}

async function reviewAdvice(env, client, model, advice, facts, deadline) {
  const { eligible, reliable, differences } = facts;
  const selected = eligible.filter((item) => advice.actions.includes(item.scenario));
  const supported = advice.actions.map((id) => selected.find((item) => item.scenario === id)).filter(Boolean);
  if (!supported.length) return advice;
  advice = { ...advice, checks: supported };
  if (env.AI_CHECK_REVIEW !== "true") return advice;
  const reviewedScenarios = supported.map((item) => item.scenario);
  const pairs = differences.filter((pair) =>
    reviewedScenarios.includes(pair.desktop) || reviewedScenarios.includes(pair.phone));
  const relevant = new Set([...reviewedScenarios, ...pairs.flatMap((pair) => [pair.desktop, pair.phone])]);

  // Present the candidates in observation order, without the analyst's
  // ranking, tips, or any content from the analyst's model response.
  const prompt =
    "Independently decide which candidates merit a manual consent check. " +
    "Challenge the proposed checks against their alternative explanations. Require a device difference, a saved choice conflict, repeat evidence, a request after the action or one before the first observed default. " +
    "Consider variable loading, shared triggers, different layouts, exemptions, late defaults and delayed consent propagation. Repeats are fresh visits. Compare matching writes and grant types, not cookie identity. " +
    "Updates encode analytics, ad storage, ad user data and personalization (G granted, D denied, - unseen). Audience-only allows measurement for this comparison. " +
    "Action timing counts distinct services by purpose. A request after the action could be cookieless. It does not date a grant or prove the choice took effect. " +
    "Missing or truncated evidence is unknown. A difference does not prove absence. Timing cannot establish a violation. " +
    'Return one JSON object with exactly one key "actions". Its value is an array of distinct strings from candidates. ' +
    'Keep a candidate if its observation warrants testing the alternative. Omit unsupported cases. If none qualify return {"actions":[]}. No analysis or additional keys. ' +
    JSON.stringify({
      candidates: selected.map((item) => item.scenario),
      checks: selected.map(({ scenario, evidence, alternative }) => ({ scenario, evidence, alternative })),
      rows: reliable.filter((row) => relevant.has(row.scenario)).map((row) => ({
        scenario: row.scenario,
        recordedChoice: row.recordedChoice,
        created: row.lifecycle?.created,
        renewed: row.lifecycle?.renewed,
        writtenAndRequested: row.lifecycle?.writtenAndRequested,
        adGrantPings: row.adGrantPings,
        analyticsGrantPings: row.analyticsGrantPings,
        updates: row.updates,
        repeats: row.repeats,
        googleRequestTiming: row.googleRequestTiming,
        actionTiming: row.actionTiming,
      })),
      comparisons: pairs,
    });
  const prefix = "AI_" + (env.AI_PROVIDER || "l92").toUpperCase() + "_MODEL_";
  const primary = env[prefix + "REVIEWER"] || env.AI_MODEL_REVIEWER || model;
  const fallback = env[prefix + "REVIEWER_FALLBACK"] || env.AI_MODEL_REVIEWER_FALLBACK;
  const attempts = [primary];
  if (!advice.rankingFallback && fallback && fallback !== primary) attempts.push(fallback);
  for (const reviewer of attempts) {
    if (Date.now() >= deadline) return { ...advice, review: "unavailable", reviewReason: "timeout" };
    try {
      const { value } = await infer(client, meter(env), reviewer, prompt, 4096, reviewer === primary ? 26000 : 12000);
      if (!allowed(value?.actions, reviewedScenarios) || Object.keys(value).length !== 1)
        throw Error("AI output");
      const challenges = supported.filter((item) => !value.actions.includes(item.scenario));
      return {
        ...advice,
        actions: advice.actions.filter((id) => !reviewedScenarios.includes(id) || value.actions.includes(id)),
        checks: supported.filter((item) => value.actions.includes(item.scenario)),
        review: challenges.length ? "disputed" : "agreed",
        ...(challenges.length ? { challenges } : {}),
        reviewedScenarios,
      };
    } catch (error) {
      const reviewReason = diagnosis(error);
      const canRetry = error?.retryable || ["model", "invalid-output", "truncated"].includes(reviewReason);
      if (reviewer === primary && attempts.length === 2 && canRetry && deadline - Date.now() >= 1000) {
        advice = { ...advice, reviewFallback: true, reviewFallbackReason: reviewReason };
        continue;
      }
      return { ...advice, review: "unavailable", reviewReason };
    }
  }
}

export async function guidance(env, report, controls, deadline = Date.now() + 50000) {
  const client = createClient(env, fetch, undefined, deadline);
  const empty = {
    provider: client?.provider,
    status: "unavailable",
    actions: [],
    tips: [],
  };
  try {
    if (!client) return { ...empty, reason: "provider" };
    if (Date.now() >= deadline) return { ...empty, reason: "timeout" };
    const rows = evidence(report);
    if (!rows.length) return empty;
    const facts = reviewCandidates(rows);
    const layouts = list(controls)
      .slice(0, 2)
      .map((group) => ({
        mobile: group?.mobile === true,
        controls: sanitize(group?.controls),
      }));
    const prompt =
      "Rank manual consent checks by evidence. Start with eligible checks. Prioritize reproducible writes before choice, on refusal or withdrawal, or outside the saved choice. " +
      "Use recorded choices, same-service write/request matches and fresh visits to distinguish strong leads from timing alone. Include the checks' matching tips. " +
      "Favor matching requests (writtenAndRequested counts same services), repeated evidence and desktop/phone differences. Device comparisons are by purpose, not identity. Single-device observations do not prove absence elsewhere. " +
      "Repeats are fresh visits. sameServiceWrites matches original writes locally, sameGrantType matches storage grant categories. Differences in writes, explicit grant states or saved choices may reflect variable loading. Unobserved repeats are unknown. " +
      "Compare initial vs reject, accept vs withdraw, and partial (analytics only). Audience-only records a measurement setting. After refusal or withdrawal it proves neither a breach nor an exemption. Check cookie changes independently. Retained, read, deleted, stored or inferred added/removed service-store pairs do not establish new writes. " +
      "Compare saved choices with Google storage grant pings by type. Google defaults/updates encode analytics, ad storage, ad user data, personalization (G granted, D denied, - unseen). " +
      "Action timing groups distinct requesting services by purpose before, during or near, and after the action. The action end is not an effective consent timestamp. " +
      "Google request timing counts relative to observed commands cannot date individual grants or prove the save happened first. Requests may be cookieless. Sandbox copies and field hints prove neither identification nor delivery. " +
      "Missing or truncated evidence is unknown. Use unobserved visits only for manual control checks. Reply with one JSON object only. No reasoning, prose, markdown, or extra keys. " +
      'Use exactly this shape: {"actions":[],"tips":[]}. Each array must contain 0 to 5 distinct strings. ' +
      "For actions choose only from " + JSON.stringify(rows.map((row) => row.scenario)) +
      ". For tips choose only from " + JSON.stringify(tips) +
      ". Select the most useful checks first. Evidence follows. " +
      JSON.stringify({ rows, comparisons: compareDevices(rows), controls: layouts, eligible: facts.eligible });
    const primary = client.select("checker");
    const prefix = "AI_" + (env.AI_PROVIDER || "l92").toUpperCase() + "_MODEL_";
    const backup = env[prefix + "CHECKER_FALLBACK"] || env.AI_MODEL_CHECKER_FALLBACK;
    const rank = async (model) => {
      const instruction = client.verifyChecks && model === "auto"
        ? "For actions select only scenarios listed in eligible. If none qualify use an empty array.\n"
        : "";
      const {value, reportCheck} = await infer(client, meter(env), model, instruction + prompt, 4096, 34000, true);
      if (!allowed(value?.actions, rows.map(r=>r.scenario)) || !allowed(value.tips,tips) ||
          Object.keys(value).length !== 2) throw Error("AI output");
      if (reportCheck && value.actions.length && value.actions.every(id => facts.reliable.some(row => row.scenario === id))) {
        const supported = facts.eligible.map(item => item.scenario);
        await reportCheck(value.actions.every(id => supported.includes(id)));
      }
      return { ...empty, ...value, status: "assisted" };
    };
    let advice;
    try {
      advice = await rank(primary);
    } catch (error) {
      const reason = diagnosis(error);
      if (!backup || backup === primary || deadline - Date.now() < 1000 ||
          !(error.retryable || ["model","invalid-output","truncated"].includes(reason))) throw error;
      // Share one fallback slot between ranking and review.
      advice = {...await rank(backup), rankingFallback: true, rankingFallbackReason: reason};
    }
    return reviewAdvice(env, client, advice.rankingFallback ? backup : primary, advice, facts, deadline);
  } catch (error) {
    return { ...empty, reason: diagnosis(error) };
  }
}
