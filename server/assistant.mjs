import { trackerDomain } from "./tracker-domain.mjs";
import { createClient, enabledProviders } from "./smart-router.mjs";
import { scanVendors } from "../public/signals.js";
import { bareTracker, LOCALES, FEATURES } from "../public/assistant.js";

const tasks = {
  explain: "Explain audit findings and what the checks cannot establish.",
  classify:
    "Suggest a likely purpose for the tracker domain. Explain uncertainty.",
  remediate: "Recommend concrete remediation steps and regression checks.",
  compare:
    "Compare current and previous audit counts by scenario. Distinguish missing evidence.",
  copy: "Draft short, neutral consent notice copy in summary. Put balanced accept, reject and customize labels in steps.",
  executive: "Write an executive risk summary and prioritised next steps.",
  developer:
    "Write a developer report with a reproducible verification checklist.",
};
const categories = [
  "analytics",
  "marketing",
  "replay",
  "preferences",
  "necessary",
  "unknown",
];
const purpose = new Map(scanVendors.map((v) => [v.name, v.purpose]));
// Preserve a missing measurement as absent, distinct from an observed zero.
// Never forward an entire stored object, even when it came from Monitoring.
function counters(source, keys) {
  const entries = keys
    .filter((key) => Number.isSafeInteger(source?.[key]) && source[key] >= 0)
    .map((key) => [key, source[key]]);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function metrics(report) {
  const coverage = counters(report.coverage, [
    "pages",
    "scanned",
    "banners",
    "proxyPages",
  ]);
  if (coverage && typeof report.coverage.inventory === "boolean")
    coverage.inventory = report.coverage.inventory;
  return {
    state: ["review", "pass", "unavailable"].includes(report.state)
      ? report.state
      : "unknown",
    coverage,
    verification: counters(report.verification, [
      "scenarios",
      "googleChecked",
      "googleWithheld",
      "googleFailures",
      "serverAttested",
      "serverFailures",
      "replayFailures",
      "storageUnavailable",
    ]),
    dialogQA: counters(report.dialogQA, [
      "checked",
      "accessibilityFailures",
      "prominenceFailures",
    ]),
    visual: counters(report.visual, ["compared", "changed", "missing"]),
    rateAnomaly: report.rateAnomaly === true ? true : undefined,
    reportedNewVendors: Array.isArray(report.newVendors)
      ? report.newVendors.length
      : undefined,
    ...counters(report, ["newVendorCount"]),
    checks: report.checks.map((c) => ({
      scenario: [
        "initial",
        "reject",
        "accept",
        "withdraw",
        "analytics-only",
      ].includes(c.scenario)
        ? c.scenario
        : "unknown",
      complete: c.complete === true,
      violations: c.violations.length,
      servicesByPurpose: Object.fromEntries(
        categories.map((k) => [
          k,
          c.matches.filter((n) => (purpose.get(n) || "unknown") === k).length,
        ]),
      ),
    })),
  };
}
function validate(value, classify) {
  const plain = (v, max) =>
    typeof v === "string" &&
    v.trim() &&
    v.length <= max &&
    !/[<>\x00-\x08\x0b-\x1f]/.test(v);
  if (
    !plain(value?.summary, 1600) ||
    !Array.isArray(value.steps) ||
    value.steps.length < 1 ||
    value.steps.length > 8 ||
    !value.steps.every((s) => plain(s, 500)) ||
    (classify && !categories.includes(value.category)) ||
    Object.keys(value).length !== (classify ? 3 : 2)
  )
    throw Error("Invalid AI result");
  return value;
}

export function budget(db, tenant, env) {
  const day = new Date().toISOString().slice(0, 10);
  const limit = Number(
    (tenant === "public" ? env.AI_CHECK_DAILY_LIMIT : env.AI_DAILY_LIMIT) ?? 50,
  );
  if (!Number.isSafeInteger(limit) || limit < 0) throw Error("AI limit");
  return {
    async usage() {
      const row = await db(
        "SELECT * FROM assistant_usage WHERE tenant=? AND day=?",
        tenant,
        day,
      ).first();
      return {
        calls: row?.calls ?? 0,
        limit,
        unpriced: (row?.unpriced ?? 0) + (row?.pending ?? 0),
        costUsd: (row?.micros ?? 0) / 1e6,
        estimated: !!row?.estimated,
      };
    },
    async reserve() {
      if (
        !limit ||
        !(await db(
          `INSERT INTO assistant_usage(tenant,day,calls,pending) VALUES(?,?,1,1)
        ON CONFLICT(tenant,day) DO UPDATE SET calls=calls+1,pending=pending+1 WHERE calls<? RETURNING calls`,
          tenant,
          day,
          limit,
        ).first())
      )
        throw Error("quota");
    },
    async settle({ cost, estimated }) {
      await db(
        "UPDATE assistant_usage SET micros=micros+?,pending=pending-1,estimated=estimated+?,unpriced=unpriced+? WHERE tenant=? AND day=?",
        Math.round((cost ?? 0) * 1e6),
        Number(estimated),
        Number(cost === null),
        tenant,
        day,
      ).run();
    },
  };
}

export async function infer(client, meter, model, prompt, maxTokens, timeout, checker = false) {
  if (model !== "auto" && !(await client.models()).includes(model))
    throw Error("Model unavailable");
  await meter.reserve();
  let result;
  try {
    result = await client.chat(
      model,
      [{ role: "user", content: prompt }],
      maxTokens,
      timeout,
      checker,
    );
  } finally {
    await meter.settle(result ?? { cost: null, estimated: false });
  }
  if (result.truncated) throw Error("AI output truncated");
  if (typeof result.answer !== "string" || result.answer.length > 12000)
    throw Error("AI output");
  return {
    model: result.model,
    reportCheck: result.reportCheck,
    value: JSON.parse(
      result.answer.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1"),
    ),
  };
}

export async function assistant({
  env,
  db,
  owner,
  id,
  project,
  input,
  reply,
  check,
}) {
  const primary = env.AI_PROVIDER || "l92";
  const unavailable = () =>
    input === undefined
      ? reply({ available: false, models: [] })
      : reply(
          { error: "AI guidance unavailable. Your audit is unchanged." },
          503,
        );
  try {
    const meter = budget(db, owner, env);
    if (input === undefined) {
      const providers = (
        await Promise.all(
          enabledProviders(env).map(async (id) => {
            const client = createClient(env, fetch, id);
            if (!client) return null;
            try {
              return {
                id,
                name: client.provider,
                models: await client.models(),
              };
            } catch {
              return null;
            }
          }),
        )
      ).filter(Boolean);
      if (!providers.length) return unavailable();
      const selected = providers.find((p) => p.id === primary);
      return reply({
        available: true,
        provider: selected?.name,
        models: selected?.models ?? [],
        providers,
        defaultProvider: primary,
        usage: await meter.usage(),
      });
    }
    const idProvider = input.provider === undefined ? primary : input.provider;
    check(enabledProviders(env).includes(idProvider));
    const client = createClient(env, fetch, idProvider);
    if (!client) return unavailable();
    const { feature, model = "auto", locale = "en", tracker } = input;
    check(
      FEATURES.some(([k]) => k === feature) &&
        LOCALES.some(([k]) => k === locale),
    );
    const classify = feature === "classify";
    check(
      Object.keys(input).every((k) =>
        [
          "provider",
          "feature",
          "model",
          "locale",
          ...(classify ? ["tracker"] : []),
        ].includes(k),
      ),
    );
    const evidence = {};
    if (classify) {
      check(
        typeof tracker === "string" &&
          tracker.length > 0 &&
          bareTracker(tracker) === tracker,
      );
      evidence.domain = trackerDomain(tracker);
      check(evidence.domain);
    } else if (feature === "copy") {
      evidence.purposes = JSON.parse(project.config).purposes.filter((p) =>
        categories.includes(p),
      );
    } else {
      const { results } = await db(
        "SELECT revision,report FROM audits WHERE project=? ORDER BY seq DESC LIMIT 2",
        id,
      ).all();
      if (
        results[0]?.revision !== project.revision ||
        (feature === "compare" && !results[1])
      )
        return reply(
          {
            error: "Run a current audit first. Comparison requires two audits.",
          },
          409,
        );
      evidence.current = metrics(JSON.parse(results[0].report));
      if (feature === "compare")
        evidence.previous = metrics(JSON.parse(results[1].report));
    }
    const selected = client.select(feature, model);
    check(selected === "auto" || (await client.models()).includes(selected));
    const prompt = [
      tasks[feature],
      "Write in " +
        locale +
        ". Advisory only. Never certify legal compliance, infer unobserved actions or change the technical verdict.",
      "Return JSON only with exactly summary (plain string up to 1600 characters), steps (1–8 plain strings up to 500 characters each)" +
        (classify ? ", category (one of " + categories.join(", ") + ")" : "") +
        ". No HTML or markdown.",
      "Evidence: " + JSON.stringify(evidence),
    ].join("\n");
    const result = await infer(client, meter, selected, prompt);
    return reply({
      ...validate(result.value, classify),
      model: result.model,
      provider: client.provider,
      usage: await meter.usage(),
    });
  } catch (error) {
    if (error instanceof Response) throw error;
    if (error.message === "quota")
      return reply({ error: "Daily AI request limit reached." }, 429);
    return unavailable();
  }
}
