import { test, expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { guidance, planRepeats } from "../server/check-guidance.mjs";

async function mocked(body) {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("server/assistant.sql", "utf8"));
  const env = {
    SMART_ROUTER_API_KEY: "mock-only",
    DB: {
      prepare: (query) => ({
        bind: (...args) => ({
          first: () => db.prepare(query).get(...args),
          run: () => db.prepare(query).run(...args),
        }),
      }),
    },
  };
  const calls = [], replies = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "ranker" }] });
    calls.push(JSON.parse(opts.body));
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return Response.json({
      choices: [{ message: { content: JSON.stringify(reply) } }],
      usage: { cost: 0.001 },
    });
  };
  try {
    await body({ env, calls, replies, db });
    expect(JSON.stringify(calls)).not.toMatch(/private|sensitive|12345|G111|mock-only|https:/);
  } finally {
    globalThis.fetch = original;
    db.close();
  }
}

const visit = (scenario, extra) => ({ scenario, observed: true, ...extra });
const vendor = "private";
const changed = { action: "expiry-extended", vendor, writer: "sensitive", ms: 12345 };
const reject = visit("reject", {
  requests: [vendor],
  recordedChoice: "necessary-only",
  observations: { lifecycle: [changed] },
  hits: [{ gcs: "G111", gcd: "private" }],
});
const suggestions = { vendors: [{ name: vendor, purpose: "analytics" }] };
const ranking = { actions: ["reject"], tips: ["verify-storage"] };

test("repeat planner sends enum facts, ranks original scenarios and shares the public quota", async () => {
  await mocked(async ({ env, calls, replies, db }) => {
    const results = [reject, visit("mobile"), visit("accept"), visit("private"),
      visit("withdraw", { observed: false }), visit("partial"), visit("partial")];
    const before = structuredClone(results);
    env.AI_MODEL_PLANNER = "ranker";
    env.AI_CHECK_DAILY_LIMIT = 2;
    replies.push({ scenarios: ["mobile", "reject"] }, ranking);
    expect(await planRepeats(env, results)).toEqual(["mobile", "reject"]);
    expect(results).toEqual(before);
    expect(calls[0].model).toBe("ranker");
    const prompt = calls[0].messages[0].content;
    expect(JSON.parse(prompt.slice(prompt.indexOf('[{"scenario"')))).toEqual([
      expect.objectContaining({ scenario: "reject", writeSeen: true, matchingRequest: true, adGrant: true }),
      expect.objectContaining({ scenario: "mobile", writeSeen: false }),
    ]);
    expect(await guidance(env, { results }, [])).toMatchObject(ranking);
    expect(await planRepeats(env, results)).toEqual([]);
    expect(calls).toHaveLength(2);
    expect(db.prepare("SELECT * FROM assistant_usage WHERE tenant='public'").get())
      .toMatchObject({ calls: 2, pending: 0, micros: 2000 });
  });
});

test("repeat planner rejects invalid input, hidden or duplicate actions, excessive runs and prose", async () => {
  await mocked(async ({ env, calls, replies }) => {
    const results = [reject, visit("initial"), visit("mobile"), visit("partial"),
      visit("mobile-reject"), visit("withdraw", { observed: false }), visit("accept")];
    for (const rows of [undefined, [], [visit("private")], [reject, reject], Array(11).fill(reject)])
      expect(await planRepeats(env, rows)).toEqual([]);
    expect(await planRepeats({ ...env, SMART_ROUTER_API_KEY: undefined }, results)).toEqual([]);
    expect(calls).toEqual([]);
    for (const reply of [
      { scenarios: ["withdraw"] }, { scenarios: ["mobile-initial"] }, { scenarios: ["accept"] },
      { scenarios: ["reject", "reject"] }, { scenarios: ["reject"], note: "private" },
      { scenarios: ["reject", "initial", "mobile", "partial", "mobile-reject"] },
      { scenarios: [1] }, null, new Error("sensitive"),
    ]) {
      replies.push(reply);
      expect(await planRepeats(env, results)).toEqual([]);
    }
    expect(calls).toHaveLength(9);
  });
});

test("counter-review links fresh visits and action windows to supported checks only", async () => {
  await mocked(async ({ env, calls, replies }) => {
    env.AI_CHECK_REVIEW = "true";
    const timing = {
      actionStartMs: 12000, actionEndMs: 12345, elapsedMs: 15000,
      requests: [11000, 12020, 12346, 13000].map((ms) => ({ ms, vendor })),
    };
    const report = {
      suggestions, score: 88,
      results: [reject, visit("mobile", { hits: [{ gcs: "G111" }] }),
        visit("withdraw", { observations: { timing } }),
        visit("partial", { observations: { lifecycle: [changed] } })],
      deep: { skipped: { private: 1 }, runs: [
        visit("reject", { writes: [vendor], requests: [vendor], storage: [vendor], elapsedMs: 12345 }),
        visit("reject", { observed: false, reason: "sensitive", writes: [] }),
        visit("mobile-initial", { gcs: ["G111"] }),
        visit("partial", { writes: ["sensitive"] }),
        visit("private", { writes: ["private"] }),
      ] },
    };
    const before = structuredClone(report);
    const actions = ["reject", "mobile", "withdraw", "partial"];
    replies.push({ actions, tips: [] }, { actions: ["partial", "reject", "withdraw"] });
    const result = await guidance(env, report, []);
    expect(report).toEqual(before);
    expect(result).toMatchObject({
      actions: ["reject", "withdraw", "partial"], review: "disputed", reviewedScenarios: actions,
      checks: [
        { scenario: "reject", evidence: "repeat-write", alternative: "shared-trigger", tip: "verify-storage" },
        { scenario: "withdraw", evidence: "request-after-action", alternative: "cookieless-request", tip: "inspect-requests" },
        { scenario: "partial", evidence: "repeat-difference", alternative: "variable-loading", tip: "inspect-requests" },
      ],
    });
    expect(result).not.toHaveProperty("score");
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      const prompt = call.messages[0].content;
      expect(prompt).toContain('"sameServiceWrites":{"analytics":1}');
      expect(prompt).toContain('"sameGrantType":true');
      expect(prompt).toContain('"actionTiming":{"before":{"analytics":1},"duringOrNear":{"analytics":1},"after":{"analytics":1}}');
    }
    expect(calls[1].messages[0].content).toContain("repeat-grant");
  });
});

test("explicit grant changes merit review, missing pings and mixed states stay inconclusive", async () => {
  await mocked(async ({ env, replies }) => {
    env.AI_CHECK_REVIEW = "true";
    const run = (gcs) => guidance(env, {
      results: [visit("reject", { hits: [{ gcs: "G111" }] })],
      deep: { runs: [visit("reject", { gcs })] },
    }, []);
    replies.push(ranking, { actions: ["reject"] });
    expect(await run(["G100"])).toMatchObject({
      review: "agreed", checks: [{ evidence: "repeat-difference" }],
    });
    for (const gcs of [[], ["G1--"], ["private"]]) {
      replies.push(ranking);
      expect(await run(gcs)).not.toHaveProperty("checks");
    }
    replies.push(ranking, { actions: ["reject"] });
    expect(await run(["G100", "G111"])).toMatchObject({
      checks: [{ evidence: "repeat-grant" }],
    });
  });
});

test("ambiguous timing, setter attempts and missing repeats cannot trigger review", async () => {
  await mocked(async ({ env, calls, replies }) => {
    env.AI_CHECK_REVIEW = "true";
    const timing = { actionStartMs: 100, actionEndMs: 200, elapsedMs: 600, requests: [{ vendor, ms: 249 }] };
    for (const clock of [timing, { ...timing, actionEndMs: 50 }, { ...timing, requests: Array(200).fill({ vendor, ms: 500 }) }]) {
      replies.push(ranking);
      const report = {
        suggestions,
        results: [visit("reject", { recordedChoice: "necessary-only", observations: {
          lifecycle: [{ vendor, action: "setter-attempt" }], storage: [{ vendor, action: "renewed" }],
          timing: clock,
        } })],
        deep: { runs: [visit("reject", { observed: false, writes: [vendor] }), visit("reject")] },
      };
      const result = await guidance(env, report, []);
      expect(result).not.toHaveProperty("review");
      expect(result).not.toHaveProperty("checks");
    }
    expect(calls).toHaveLength(3);
  });
});

test("duplicate, truncated or unattributed writes cannot corroborate repeat activity", async () => {
  await mocked(async ({ env, calls, replies }) => {
    env.AI_CHECK_REVIEW = "true";
    const written = visit("reject", { observations: { lifecycle: [changed] } });
    for (const results of [
      [written, written],
      [visit("reject", { observations: { lifecycle: [changed], incompleteStores: ["cookie"] } })],
      [{ ...written, evidence: { truncated: true } }],
      [visit("reject", { observations: { lifecycle: Array(200).fill(changed) } })],
      [visit("reject", { observations: { lifecycle: [{ ...changed, vendor: "Unknown" }] } })],
    ]) {
      replies.push(ranking);
      const result = await guidance(env, {
        results, suggestions, deep: { runs: [visit("reject", { writes: [vendor] })] },
      }, []);
      expect(result.status).toBe("assisted");
      expect(result).not.toHaveProperty("checks");
      expect(result).not.toHaveProperty("review");
    }
    expect(calls).toHaveLength(5);
  });
});

test("only fixed timeline advice survives a malformed reviewer or disabled review", async () => {
  await mocked(async ({ env, calls, replies }) => {
    const report = { results: [visit("reject", { observations: { commands: [
      { kind: "request", ms: 1 }, { kind: "default", ms: 200 },
    ] } })] };
    replies.push(ranking, ranking, { actions: ["reject"], alternative: "sensitive" });
    const first = await guidance(env, report, []);
    expect(first).toMatchObject({ checks: [{
      scenario: "reject", evidence: "request-before-default", tip: "check-google", alternative: "late-default",
    }] });
    expect(first).not.toHaveProperty("review");
    env.AI_CHECK_REVIEW = "true";
    expect(await guidance(env, report, [])).toEqual({ ...first, review: "unavailable", reviewReason: "invalid-output" });
    expect(calls).toHaveLength(3);
  });
});
