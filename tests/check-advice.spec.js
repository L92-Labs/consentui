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
const conflicting = {
  suggestions: input.suggestions,
  results: [
    { scenario: "initial", observed: true, observations: { storage: [] } },
    { scenario: "mobile", observed: true, observations: {
      storage: [{ vendor: "private", action: "renewed", value: "sensitive" }],
    } },
    { scenario: "reject", observed: true, recordedChoice: "necessary-only", hits: [{ gcs: "G101" }] },
    { scenario: "accept", observed: true, recordedChoice: "all" },
    { scenario: "withdraw", observed: false },
  ],
};

test("review intersects evidence-backed choices and preserves the original order and checks", async () => {
  await mocked(async ({ env, calls, replies, usage }) => {
    const before = structuredClone(conflicting);
    const first = { ...advice, actions: ["reject", "accept", "mobile", "initial", "withdraw"] };
    env.AI_CHECK_REVIEW = "true";
    replies.push(first, { actions: ["initial", "reject"] });
    expect(await guidance(env, conflicting, [{ controls }])).toMatchObject({
      status: "assisted",
      review: "disputed",
      reviewedScenarios: ["reject", "mobile", "initial"],
      actions: ["reject", "accept", "initial", "withdraw"],
      tips: first.tips,
    });
    expect(conflicting).toEqual(before);
    expect(usage()).toMatchObject({ calls: 2, micros: 2000, pending: 0 });
    expect(calls[1]).toMatchObject({ model: "auto", router: { pool: "hybrid" } });
    const prompt = calls[1].messages[0].content;
    expect(prompt).not.toMatch(/private|sensitive|G101|https:|mock-only|controls|"accept"|"withdraw"/);
    expect(prompt).toContain("writesSeenPhoneOnly");
    expect(prompt).toContain("analyticsGrantPings");
    replies.push(advice, { actions: ["initial", "reject"] });
    expect(await guidance(env, conflicting, [])).toMatchObject({
      ...advice, review: "agreed", reviewedScenarios: advice.actions,
    });
  });
});

test("review requires explicit opt-in, a disputed action and reliable paired evidence", async () => {
  await mocked(async ({ env, calls, replies }) => {
    for (const setting of [undefined, false, true, "false"]) {
      env.AI_CHECK_REVIEW = setting;
      replies.push(advice);
      expect(await guidance(env, conflicting, [])).not.toHaveProperty("review");
    }
    env.AI_CHECK_REVIEW = "true";
    const write = { vendor: "private", action: "created" };
    for (const [left, right] of [
      [[write], [write]],
      [Array(200).fill(write), []],
      [[write], undefined],
    ]) {
      replies.push(advice);
      const report = { suggestions: input.suggestions, results: [
        { scenario: "initial", observed: true, observations: { storage: left } },
        { scenario: "mobile", observed: true, observations: { storage: right } },
        { scenario: "reject", observed: true, recordedChoice: "audience-only", hits: [{ gcs: "G101" }] },
      ] };
      expect(await guidance(env, report, [])).not.toHaveProperty("review");
    }
    replies.push({ ...advice, actions: ["accept", "withdraw"] });
    expect(await guidance(env, conflicting, [])).not.toHaveProperty("review");
    expect(calls).toHaveLength(8);
  });
});

test("review links each candidate to a saved choice or device comparison", async () => {
  await mocked(async ({ env, calls, replies }) => {
    env.AI_CHECK_REVIEW = "true";
    const row = (scenario, extras) => ({ scenario, observed: true, recordedChoice: "analytics-only", ...extras });
    const storage = [{ action: "created", vendor: "private" }];
    const results = [
      row("initial", { observations: { storage } }),
      row("partial", { google: { update: { ad_storage: "granted" } } }),
      row("reject", { recordedChoice: "necessary-only" }),
      row("mobile-reject"),
      row("withdraw", { hits: [{ gcs: "G110" }], evidence: { truncated: true } }),
      row("accept", { observations: { storage } }),
      row("mobile-accept", { observations: { storage: [] }, evidence: { truncated: true } }),
    ];
    const first = { ...advice, actions: ["initial", "partial", "reject", "withdraw", "mobile-accept"] };
    replies.push(first, { actions: [] });
    expect(await guidance(env, { results, suggestions: input.suggestions }, [])).toMatchObject({
      review: "disputed",
      reviewedScenarios: ["initial", "partial", "reject"],
      actions: ["withdraw", "mobile-accept"],
    });
    const prompt = calls[1].messages[0].content;
    expect(prompt).toContain("differentSavedChoices");
    expect(prompt).not.toMatch(/withdraw|mobile-accept|private/);

    replies.push(advice);
    const ambiguous = [row("initial", { observations: { storage } }), row("initial"), row("reject")];
    expect(await guidance(env, { results: ambiguous, suggestions: input.suggestions }, [])).not.toHaveProperty("review");
    expect(calls).toHaveLength(3);
  });
});

test("invalid, unavailable or over-quota review leaves first-pass advice intact", async () => {
  await mocked(async ({ env, calls, replies, usage }) => {
    env.AI_CHECK_REVIEW = "true";
    const original = { ...advice, status: "assisted", review: "unavailable" };
    for (const invalid of [
      { actions: ["accept"] },
      { actions: ["mobile"] }, // observed counterpart, absent from the ranking
      { actions: ["reject", "reject"] },
      { actions: ["initial"], note: "sensitive" },
      new Error("provider unavailable"),
    ]) {
      replies.push(advice, invalid);
      expect(await guidance(env, conflicting, [])).toMatchObject(original);
    }
    env.AI_CHECK_DAILY_LIMIT = 11;
    replies.push(advice);
    expect(await guidance(env, conflicting, [])).toMatchObject(original);
    expect(calls).toHaveLength(11);
    expect(usage()).toMatchObject({ calls: 11, pending: 0, unpriced: 1 });
  });
});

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

test("advice matches cookie changes to requests locally and compares device purposes", async () => {
  await mocked(async ({ env, calls, replies }) => {
    replies.push(advice);
    const changed = (vendor, action) => ({ vendor, action, value: "private" });
    const report = {
      suggestions: { vendors: [
        { name: "private1", purpose: "marketing" },
        { name: "private2", purpose: "marketing" },
        { name: "private3", purpose: "analytics" },
        { name: "private4", purpose: "replay" },
      ] },
      results: [
        { scenario: "initial", observed: true, requests: ["private1", "private3"],
          observations: {
            storage: [
              changed("private1", "created"), changed("private1", "created"),
              changed("private2", "renewed"), changed("private3", "retained"),
              changed("private4", "read"), changed("private4", "deleted"),
              changed("private4", "private"), changed("Unknown", "jar-read"),
            ],
            fields: [
              { vendor: "private3", kind: "uid", value: "private" },
              { vendor: "private3", kind: "email" },
              { vendor: "private4", kind: "private" },
            ],
            commands: [
              { kind: "request", vendor: "private1", ms: 12245 },
              { kind: "default", ms: 12346 }, { kind: "update", ms: 12347 },
              { kind: "request", ms: 12347 }, { kind: "request", ms: 12348 }, { kind: "request", ms: 12448 },
              { kind: "request", ms: -1 }, { kind: "request", ms: "private" },
            ],
          } },
        { scenario: "mobile", observed: true, observations: { storage: [
          changed("private2", "created"), changed("private4", "created"),
        ] } },
        { scenario: "reject", observed: true, requests: ["private2"],
          observations: { storage: [changed("private1", "renewed")] } },
        { scenario: "mobile-reject", observed: true,
          observations: { storage: [changed("private1", "retained")] } },
      ],
    };
    const before = structuredClone(report);
    expect(await guidance(env, report, [])).toMatchObject({ ...advice, status: "assisted" });
    expect(report).toEqual(before);
    const prompt = calls[0].messages[0].content;
    expect(prompt).not.toMatch(/private|1234|uid|email/);
    const { rows, comparisons } = JSON.parse(prompt.slice(prompt.indexOf('{"rows"')));
    expect(rows[0].lifecycle).toEqual({
      created: { marketing: 1 }, renewed: { marketing: 1 }, retained: { analytics: 1 },
      read: { replay: 1 }, deleted: { replay: 1 }, writtenAndRequested: { marketing: 1 },
    });
    expect(rows[0].fieldHintServices).toEqual({ analytics: 1 });
    expect(rows[0].googleRequestTiming).toEqual({ beforeFirstDefault: 1, beforeUpdate: 1, afterUpdate: 1 });
    expect(rows[2].lifecycle.writtenAndRequested).toEqual({});
    expect(comparisons).toEqual([
      { desktop: "initial", phone: "mobile", writesOnBoth: ["marketing"], writesSeenPhoneOnly: ["replay"] },
      { desktop: "reject", phone: "mobile-reject", writesSeenDesktopOnly: ["marketing"] },
    ]);
  });
});

test("advice skips unreliable timing and unpaired or incomplete lifecycle comparisons", async () => {
  await mocked(async ({ env, calls, replies }) => {
    replies.push(advice);
    const storage = [{ vendor: "private", action: "created" }];
    const commands = [{ kind: "request", ms: 1 }, { kind: "update", ms: 2 }];
    const visit = (scenario, extras) => ({ scenario, observed: true, observations: { storage }, ...extras });
    await guidance(env, { suggestions: input.suggestions, results: [
      visit("initial", { observations: { storage, commands: [...commands, { kind: "update", ms: 3 }] } }),
      visit("mobile", { observed: false }),
      visit("reject", { evidence: { truncated: true }, observations: { storage, commands } }),
      visit("mobile-reject", { observations: undefined }),
      visit("withdraw", { recordedChoice: "necessary-only" }),
      visit("mobile-withdraw", { recordedChoice: "analytics-only" }),
      visit("accept", { observations: { storage: Array(200).fill(storage[0]) } }),
      visit("mobile-accept"),
    ] }, []);
    const prompt = calls[0].messages[0].content;
    expect(prompt).not.toContain("private");
    const { rows, comparisons } = JSON.parse(prompt.slice(prompt.indexOf('{"rows"')));
    expect(rows[0]).not.toHaveProperty("googleRequestTiming");
    expect(rows[1]).toEqual({ scenario: "mobile", observed: false });
    expect(rows[2]).not.toHaveProperty("googleRequestTiming");
    expect(rows[3]).not.toHaveProperty("lifecycle");
    expect(comparisons).toEqual([
      { desktop: "withdraw", phone: "mobile-withdraw", differentSavedChoices: true },
    ]);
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
    expect(rows[1]).toMatchObject({ recordedChoice: "audience-only", storageGrantPings: 1, analyticsGrantPings: 1, adGrantPings: 0 });
    expect(rows[2]).toMatchObject({ recordedChoice: "necessary-only", storageGrantPings: 1 });
  });
});
