import { test, expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { guidance, planRepeats } from "../server/check-guidance.mjs";

const report = {
  origin: "https://hidden.test",
  suggestions: { vendors: [{ name: "hidden", purpose: "marketing" }] },
  results: [
    { scenario: "initial", observed: true, requests: ["hidden"],
      observations: { lifecycle: [{ action: "created", vendor: "hidden", value: "hidden" }] } },
    { scenario: "reject", observed: true, recordedChoice: "necessary-only", hits: [{ gcs: "G110" }] },
    { scenario: "partial", observed: false },
  ],
  deep: { runs: [{ scenario: "initial", observed: true, writes: ["hidden"] }] },
};
const ranking = { actions: ["reject", "initial", "partial"], tips: ["verify-storage"] };
const agreement = { actions: ["initial", "reject"] };
const reply = (value, finish_reason = "stop") => Response.json({
  choices: [{ message: { content: JSON.stringify(value) }, finish_reason }],
  usage: { cost: 0.001 },
});

async function simulate(responses, settings = {}, source = report, deadline) {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("server/assistant.sql", "utf8"));
  const env = {
    SMART_ROUTER_API_KEY: "hidden",
    AI_CHECK_REVIEW: "true",
    AI_L92_MODEL_REVIEWER: "reviewer",
    AI_L92_MODEL_REVIEWER_FALLBACK: "auto",
    DB: { prepare: (query) => ({
      bind: (...args) => ({
        first: () => db.prepare(query).get(...args),
        run: () => db.prepare(query).run(...args),
      }),
    }) },
    ...settings,
  };
  const requests = [], calls = [];
  const before = structuredClone(source);
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    requests.push(url);
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "reviewer" }] });
    calls.push(JSON.parse(options.body));
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response;
  };
  try {
    const result = Array.isArray(source)
      ? await planRepeats(env, source)
      : await guidance(env, source, [], deadline);
    const usage = db.prepare("SELECT * FROM assistant_usage WHERE tenant='public'").get();
    expect(source).toEqual(before);
    expect(JSON.stringify({ calls, result })).not.toMatch(/hidden|G110|https:|raw-error/);
    expect(requests.every((url) => new URL(url).hostname === "router-api.l92-labs.com")).toBe(true);
    expect(responses).toHaveLength(0);
    return { result, calls, usage };
  } finally {
    globalThis.fetch = original;
    db.close();
  }
}

test("repeat investigator flags only reliable device choice differences", async () => {
  const pair = [
    { scenario: "reject", observed: true, recordedChoice: "necessary-only" },
    { scenario: "mobile-reject", observed: true, recordedChoice: "analytics-only" },
  ];
  for (const truncated of [false, true]) {
    pair[0].evidence = { truncated };
    const scenarios = pair.map((row) => row.scenario);
    const { calls, result } = await simulate([reply({ scenarios })], {}, pair);
    const prompt = calls[0].messages[0].content;
    expect(prompt.match(/"differentSavedChoices":true/g) ?? []).toHaveLength(truncated ? 0 : 2);
    expect(result).toEqual(scenarios);
  }
});

test("reviewer sees evidence in observation order and can challenge only supported candidates", async () => {
  const { result, calls } = await simulate([reply(ranking), reply({ actions: ["initial"] })]);
  expect(result).toMatchObject({
    review: "disputed", reviewedScenarios: ["reject", "initial"], actions: ["initial", "partial"],
    checks: [{ scenario: "initial", evidence: "repeat-write" }],
    challenges: [{ scenario: "reject", evidence: "choice-grant", alternative: "delayed-update", tip: "check-google" }],
  });
  expect(calls.map((call) => call.model)).toEqual(["auto", "reviewer"]);
  expect(calls[0].messages[0].content).toContain('"eligible":[{"scenario":"initial"');
  const prompt = calls[1].messages[0].content;
  expect(prompt).toContain('"candidates":["initial","reject"]');
  expect(prompt).toContain('"writtenAndRequested":{"marketing":1}');
  expect(prompt).not.toMatch(/partial|verify-storage/);
});

test("bounded same-provider fallback meters timeout, invalid output and completed token-limited replies", async () => {
  for (const [response, reason, priced] of [
    [new DOMException("raw-error", "TimeoutError"), "timeout", false],
    [new Response("raw-error", { status: 503 }), "provider", false],
    [reply({ actions: ["partial"] }), "invalid-output", true],
    [reply(agreement, "length"), "truncated", true],
  ]) {
    const { result, calls, usage } = await simulate([reply(ranking), response, reply(agreement)]);
    expect(result).toMatchObject({ ...ranking, review: "agreed", reviewFallback: true, reviewFallbackReason: reason });
    expect(calls.map((call) => call.model)).toEqual(["auto", "reviewer", "auto"]);
    expect(calls[2].router).toEqual({ pool: "hybrid" });
    expect(calls[2].messages).toEqual(calls[1].messages);
    expect(usage).toMatchObject({ calls: 3, pending: 0, micros: priced ? 3000 : 2000, unpriced: priced ? 0 : 1 });
  }
});

test("catalog mismatch consumes no inference slot and failed fallback keeps first ranking", async () => {
  const { result, calls, usage } = await simulate([reply(ranking), reply({ ...agreement, extra: "raw-error" })],
    { AI_L92_MODEL_REVIEWER: "missing" });
  expect(result).toMatchObject({ ...ranking, review: "unavailable", reviewReason: "invalid-output",
    reviewFallback: true, reviewFallbackReason: "model" });
  expect(calls.map((call) => call.model)).toEqual(["auto", "auto"]);
  expect(usage).toMatchObject({ calls: 2, pending: 0, micros: 2000 });
});

test("never retries refused requests, exhausted budgets or the identical model", async () => {
  for (const [status, reason] of [[429, "rate-limit"], [401, "provider"], [403, "provider"]]) {
    const { result, calls } = await simulate([reply(ranking), new Response("raw-error", { status })]);
    expect(result).toMatchObject({ ...ranking, review: "unavailable", reviewReason: reason });
    expect(calls).toHaveLength(2);
  }
  const same = await simulate([reply(ranking), reply({})], { AI_L92_MODEL_REVIEWER_FALLBACK: "reviewer" });
  expect(same.calls).toHaveLength(2);
  expect(same.result).not.toHaveProperty("reviewFallback");
  const limited = await simulate([reply(ranking), reply({})], { AI_CHECK_DAILY_LIMIT: 2 });
  expect(limited.usage).toMatchObject({ calls: 2, pending: 0 });
  expect(limited.result).toMatchObject({ ...ranking, reviewReason: "quota", reviewFallbackReason: "invalid-output" });
  const exhausted = await simulate([], { AI_CHECK_DAILY_LIMIT: 0 });
  expect(exhausted.result).toMatchObject({ status: "unavailable", reason: "quota" });
  const expired = await simulate([], {}, report, Date.now() - 1);
  expect(expired.calls).toHaveLength(0);
  expect(expired.usage).toBeUndefined();
  expect(expired.result).toMatchObject({ status: "unavailable", reason: "timeout" });
});

test("truncated repeats cannot substantiate a manual priority or trigger review", async () => {
  const source = structuredClone(report);
  source.deep.runs[0].truncated = true;
  const { result, calls } = await simulate([reply({ actions: ["initial"], tips: [] })], {}, source);
  expect(result).not.toHaveProperty("checks");
  expect(calls).toHaveLength(1);
});

test("ranking and review share one metered fallback after output truncation", async () => {
  const {result,calls,usage} = await simulate([reply(ranking,"length"),reply(ranking),reply(agreement,"length")],
    { AI_L92_MODEL_CHECKER:"reviewer", AI_L92_MODEL_CHECKER_FALLBACK:"auto" });
  expect(calls.map(c=>c.model)).toEqual(["reviewer","auto","reviewer"]);
  expect(result).toMatchObject({...ranking,rankingFallback:true,rankingFallbackReason:"truncated",review:"unavailable",reviewReason:"truncated"});
  expect(usage).toMatchObject({calls:3,pending:0});
});

test("the ranking model never receives a previous action’s stale advertising grant",async()=>{
  const row={scenario:"withdraw",observed:true,recordedChoice:"necessary-only",
    google:{update:{ad_storage:"granted",analytics_storage:"denied"}},
    observations:{forensics:{requests:[],truncated:false}, actionUpdate:{analytics_storage:"denied"}}};
  const {calls}=await simulate([reply({actions:[],tips:[]})],{}, {results:[row]});
  expect(calls[0].messages[0].content).not.toContain("choice-grant");
});
