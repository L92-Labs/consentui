import { test, expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { planControls, guidance } from "../server/check-guidance.mjs";

const controls = [
  { intent: "accept", side: "right", row: 0, text: "private" },
  { intent: "reject", side: "left", row: 0, selector: "private" },
];
const input = {
  origin: "https://private.test",
  suggestions: {
    vendors: [
      { name: "private", purpose: "marketing" },
      { name: "sensitive", purpose: "private" },
    ],
  },
  results: [
    {
      scenario: "initial",
      observed: true,
      requests: ["private", "sensitive"],
      storage: ["private"],
      hits: [{ gcs: "private" }],
      google: {
        default: {
          analytics_storage: "denied",
          ad_storage: "granted",
          ad_user_data: "private",
        },
      },
      replay: {
        events: [
          { kind: "request", vendor: "private", outcome: "attempted" },
          { kind: "request", vendor: "sensitive", outcome: "delivered" },
          {
            kind: "storage",
            added: { cookie: ["private"], localStorage: ["private"] },
            removed: { sessionStorage: ["sensitive"] },
          },
        ],
      },
    },
    { scenario: "reject", observed: false, requests: ["private"] },
    { scenario: "private", observed: true },
  ],
};
const advice = {
  actions: ["reject", "initial"],
  tips: ["verify-controls", "verify-storage"],
};
async function mocked(body) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("server/assistant.sql", "utf8"));
  const env = {
    SMART_ROUTER_API_KEY: "mock-only",
    DB: {
      prepare(query) {
        const st = sqlite.prepare(query);
        return {
          bind: (...args) => ({
            first: () => st.get(...args),
            run: () => st.run(...args),
          }),
        };
      },
    },
  };
  const calls = [],
    replies = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (url.endsWith("/models"))
      return Response.json({ data: [{ id: "planner-alias" }] });
    calls.push(JSON.parse(opts.body));
    const value = replies.shift();
    if (value instanceof Error) throw value;
    return Response.json({
      choices: [{ message: { content: JSON.stringify(value) } }],
      usage: { cost: 0.001 },
    });
  };
  try {
    await body({
      env,
      calls,
      replies,
      usage: () =>
        sqlite
          .prepare("SELECT * FROM assistant_usage WHERE tenant='public'")
          .get(),
    });
  } finally {
    globalThis.fetch = original;
    sqlite.close();
  }
}
test("only unique observed intents can be ranked, with public quota shared across planning and advice", async () => {
  await mocked(async ({ env, calls, replies, usage }) => {
    env.AI_CHECK_DAILY_LIMIT = 2;
    replies.push({ intents: ["reject", "accept"] }, advice);
    expect(await planControls(env, controls)).toEqual(["reject", "accept"]);
    const before = structuredClone(input);
    expect(
      await guidance(env, input, [
        { controls, mobile: false, extra: "private" },
      ]),
    ).toMatchObject({ ...advice, status: "assisted" });
    expect(input).toEqual(before);
    expect(await planControls(env, controls)).toEqual([]);
    expect(calls).toHaveLength(2);
    expect(usage()).toMatchObject({
      calls: 2,
      micros: 2000,
      pending: 0,
      unpriced: 0,
    });
    for (const request of calls) {
      expect(request.model).toBe("auto");
      expect(request.max_tokens).toBeGreaterThan(350);
      expect(JSON.stringify(request)).not.toMatch(
        /private|sensitive|mock-only|https:/,
      );
    }
    const prompt = calls[1].messages[0].content;
    const aggregate = JSON.parse(prompt.slice(prompt.indexOf('{"rows"')));
    expect(aggregate.rows).toEqual([
      expect.objectContaining({
        requestedServices: { marketing: 1, unknown: 1 },
        storedServices: { marketing: 1 },
        added: 2,
        removed: 1,
        attempts: 2,
        sandboxCopies: 1,
        defaults: "DG--",
        updates: "----",
        googlePings: 1,
      }),
      { scenario: "reject", observed: false },
    ]);
  });
});
test("control planner skips invalid summaries and refuses unobserved or duplicated intent output", async () => {
  await mocked(async ({ env, calls, replies }) => {
    for (const invalid of [
      [],
      [controls[0], controls[0]],
      [{ ...controls[0], intent: "other" }],
      [{ ...controls[0], row: 8 }],
      [{ ...controls[0], side: "private" }],
      Array(13).fill(controls[0]),
    ])
      expect(await planControls(env, invalid)).toEqual([]);
    expect(calls).toHaveLength(0);
    for (const bad of [
      { intents: ["reject", "reject"] },
      { intents: ["save"] },
      { intents: ["other"] },
      { intents: ["reject"], url: "private" },
      ["reject"],
      null,
      new Error("timeout"),
    ]) {
      replies.push(bad);
      expect(await planControls(env, controls)).toEqual([]);
    }
    expect(calls).toHaveLength(7);
    replies.push({ intents: ["accept"] });
    env.AI_MODEL_PLANNER = "planner-alias";
    expect(await planControls(env, controls)).toEqual(["accept"]);
    expect(calls.at(-1).model).toBe("planner-alias");
    expect(calls.at(-1).router).toBeUndefined();
  });
});
test("advice rejects duplicate codes, invented scenarios and extra fields without mutating checks", async () => {
  await mocked(async ({ env, replies }) => {
    for (const bad of [
      { ...advice, tips: ["check-google", "check-google"] },
      { ...advice, actions: ["mobile"] },
      { ...advice, verdict: "pass" },
    ]) {
      replies.push(bad);
      expect(await guidance(env, input, [])).toMatchObject({
        status: "unavailable",
        tips: [],
        actions: [],
      });
    }
  });
});

test("advice compares saved choices with aggregate grants without sending raw values", async () => {
  await mocked(async ({ env, calls, replies }) => {
    replies.push(advice);
    await guidance(env, { results: [
      { scenario: "initial", observed: true, recordedChoice: "private", hits: [{ gcs: "private" }] },
      { scenario: "reject", observed: true, recordedChoice: "audience-only", hits: [{ gcs: "G101" }, { gcs: "G100" }] },
      { scenario: "withdraw", observed: true, recordedChoice: "necessary-only", hits: [{ gcs: "G111" }] },
    ] }, []);
    const prompt = calls[0].messages[0].content;
    expect(prompt).not.toMatch(/private|G101|G100|G111/);
    const { rows } = JSON.parse(prompt.slice(prompt.indexOf('{"rows"')));
    expect(rows[0]).not.toHaveProperty("recordedChoice");
    expect(rows[0].storageGrantPings).toBe(0);
    expect(rows[1]).toMatchObject({ recordedChoice: "audience-only", storageGrantPings: 1 });
    expect(rows[2]).toMatchObject({ recordedChoice: "necessary-only", storageGrantPings: 1 });
  });
});
