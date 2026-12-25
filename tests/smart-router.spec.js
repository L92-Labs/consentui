import { test, expect } from "@playwright/test";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { local } from "../server/local.mjs";
import { createClient } from "../server/smart-router.mjs";
import { guidance } from "../server/check-guidance.mjs";
const key = () => randomBytes(32).toString("hex");
const models = () =>
  Response.json({
    data: [
      { id: "example/model" },
      { id: "example/model" },
      { id: "bad alias" },
    ],
  });
const result = (content) =>
  Response.json(
    {
      choices: [{ message: { content: JSON.stringify(content) } }],
      usage: { cost: 0.03 },
    },
    { headers: { "x-router-model": "example/model" } },
  );
test("Worker transport rejects redirects without forwarding credentials or retrying", async () => {
  const calls = [];
  const client = createClient(
    { SMART_ROUTER_API_KEY: "fixture" },
    async (url, opts) => {
      calls.push([url, opts.redirect]);
      return Response.redirect("https://other.example/", 307);
    },
  );
  await expect(client.models()).rejects.toThrow("AI provider unavailable");
  await expect(client.chat("auto", [])).rejects.toThrow(
    "AI provider unavailable",
  );
  expect(calls).toEqual([
    ["https://router-api.l92-labs.com/v1/models", "manual"],
    ["https://router-api.l92-labs.com/v1/chat/completions", "manual"],
  ]);
});
test("L92 dynamic models, explicit selection and hybrid routing", async () => {
  const calls = [];
  const client = createClient(
    {
      SMART_ROUTER_API_KEY: "fixture",
      OPENAI_API_KEY: "ignored",
      AI_MODEL_COPY: "example/model",
    },
    async (url, opts) => {
      expect(opts.headers.authorization).toBe("Bearer fixture");
      expect(opts.redirect).toBe("manual");
      expect(opts.signal).toBeTruthy();
      calls.push([url, opts.body && JSON.parse(opts.body)]);
      return opts.body ? result({}) : models();
    },
  );
  expect(await client.models()).toEqual(["example/model"]);
  expect(client.select("copy")).toBe("example/model");
  const auto = await client.chat("auto", []);
  expect(auto).toMatchObject({ model: "example/model", cost: 0.03 });
  await client.chat("example/model", []);
  await expect(client.chat("unknown", [])).rejects.toThrow();
  expect(calls).toEqual([
    ["https://router-api.l92-labs.com/v1/models", undefined],
    [
      "https://router-api.l92-labs.com/v1/chat/completions",
      {
        model: "auto",
        messages: [],
        router: { pool: "hybrid" },
        max_tokens: 1000,
      },
    ],
    [
      "https://router-api.l92-labs.com/v1/chat/completions",
      { model: "example/model", messages: [], max_tokens: 1000 },
    ],
  ]);
});
test("self-host providers require explicit configuration and never fail over", async () => {
  expect(createClient({ OPENAI_API_KEY: "ignored" })).toBeNull();
  for (const id of ["anthropic", "openai", "openrouter"]) {
    const client = createClient(
      {
        AI_PROVIDER: id,
        [id.toUpperCase() + "_API_KEY"]: "test",
        AI_MODEL: "example/model",
      },
      async (url, opts) => {
        const host = {
          anthropic: "api.anthropic.com",
          openai: "api.openai.com",
          openrouter: "openrouter.ai",
        }[id];
        expect(new URL(url).hostname).toBe(host);
        if (!opts.body) return models();
        expect(JSON.parse(opts.body)).not.toHaveProperty("router");
        if (id === "anthropic") {
          expect(opts.headers["x-api-key"]).toBe("test");
          expect(url.endsWith("/v1/messages")).toBeTruthy();
          return Response.json({ content: [{ type: "text", text: "{}" }] });
        }
        expect(opts.headers.authorization).toBe("Bearer test");
        return result({});
      },
    );
    expect((await client.chat(client.select("copy"), [])).answer).toBe("{}");
  }
});
test("bounded retries and no error leakage or billed replay", async () => {
  let n = 0;
  const client = createClient({ SMART_ROUTER_API_KEY: "test" }, async () => {
    n++;
    throw Error("hidden");
  });
  await expect(client.models()).rejects.toThrow("AI provider unavailable");
  expect(n).toBe(2);
  await expect(client.chat("auto", [])).rejects.toThrow(
    "AI provider unavailable",
  );
  expect(n).toBe(3);
});
test("owner-only workspace guidance, seven tasks, minimized evidence, atomic limit and charges", async ({
  request,
}) => {
  const dir = mkdtempSync(tmpdir() + "/ai-"),
    DB_PATH = dir + "/a.db",
    owner = key(),
    other = key(),
    id = randomUUID();
  const server = local({
    DB_PATH,
    WORKSPACE_KEY: owner,
    SIGNING_KEY: key(),
    SMART_ROUTER_API_KEY: key(),
    AI_DAILY_LIMIT: "9",
  });
  const db = new DatabaseSync(DB_PATH),
    original = globalThis.fetch,
    sent = [];
  try {
    const tenant = db.prepare("SELECT id FROM workspaces").get().id;
    db.prepare("INSERT INTO workspaces VALUES(?,?)").run(
      createHash("sha256").update(other).digest("hex"),
      randomUUID(),
    );
    db.prepare("INSERT INTO projects VALUES(?,?,1,?)").run(
      id,
      tenant,
      JSON.stringify({ name: "private", purposes: ["analytics"] }),
    );
    for (let i = 0; i < 2; i++)
      db.prepare(
        "INSERT INTO audits(project,revision,created,report) VALUES(?,1,?,?)",
      ).run(
        id,
        i,
        JSON.stringify({
          state: "review",
          origin: "private",
          verification: {
            scenarios: 4,
            googleFailures: i,
            serverFailures: 1 - i,
            replayFailures: 0,
            googleChecked: "private",
            raw: "private",
          },
          dialogQA: {
            checked: 1,
            accessibilityFailures: i,
            prominenceFailures: 1 - i,
            title: "private",
          },
          coverage: {
            pages: 1,
            scanned: 1,
            banners: 1,
            proxyPages: i,
            inventory: false,
            url: "private",
          },
          ...(i
            ? {
                visual: {
                  compared: 1,
                  changed: 1,
                  missing: 0,
                  image: "private",
                },
                rateAnomaly: true,
                newVendors: ["private"],
                newVendorCount: 2,
              }
            : {}),
          checks: [
            {
              scenario: "reject",
              violations: [],
              matches: ["private"],
              complete: true,
            },
          ],
        }),
      );
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const call = (token, data) =>
      request.fetch(
        "http://127.0.0.1:" +
          server.address().port +
          "/api/projects/" +
          id +
          "/assistant",
        {
          method: data ? "POST" : "GET",
          headers: { Authorization: "Bearer " + token },
          data,
        },
      );
    globalThis.fetch = async (url, opts) => {
      if (!opts.body) return models();
      sent.push(opts.body);
      return result(
        sent.length === 8
          ? { bad: "private" }
          : {
              summary: "Review",
              steps: ["Inspect"],
              ...(opts.body.includes("tracker domain")
                ? { category: "unknown" }
                : {}),
            },
      );
    };
    expect((await call(other, { feature: "explain" })).status()).toBe(404);
    expect((await (await call(owner)).json()).models).toEqual([
      "example/model",
    ]);
    expect(
      (
        await call(owner, {
          feature: "classify",
          tracker: "https://private.com",
        })
      ).status(),
    ).toBe(400);
    for (const feature of [
      "copy",
      "compare",
      "classify",
      "explain",
      "remediate",
      "developer",
      "executive",
    ]) {
      const r = await call(owner, {
        feature,
        locale: "fr",
        ...(feature === "classify" ? { tracker: "private.vendor.com" } : {}),
      });
      expect(r.status()).toBe(200);
    }
    const evidence = sent.map((body) =>
      JSON.parse(JSON.parse(body).messages[0].content.split("Evidence: ")[1]),
    );
    for (const index of [1, 3, 4, 5, 6]) {
      expect(evidence[index].current).toEqual(
        expect.objectContaining({
          state: "review",
          checks: [expect.objectContaining({ complete: true, violations: 0 })],
          verification: {
            scenarios: 4,
            googleFailures: 1,
            serverFailures: 0,
            replayFailures: 0,
          },
          dialogQA: {
            checked: 1,
            accessibilityFailures: 1,
            prominenceFailures: 0,
          },
          coverage: {
            pages: 1,
            scanned: 1,
            banners: 1,
            proxyPages: 1,
            inventory: false,
          },
          visual: { compared: 1, changed: 1, missing: 0 },
          rateAnomaly: true,
          reportedNewVendors: 1,
          newVendorCount: 2,
        }),
      );
    }
    expect(evidence[1].previous).toMatchObject({
      verification: { googleFailures: 0, serverFailures: 1 },
      dialogQA: { accessibilityFailures: 0, prominenceFailures: 1 },
      coverage: { proxyPages: 0 },
    });
    expect(evidence[1].previous).not.toHaveProperty("visual");
    expect(evidence[0]).toEqual({ purposes: ["analytics"] });
    expect(evidence[2]).toEqual({ domain: "vendor.com" });
    expect(sent.join("")).not.toContain("private");
    expect(sent.join("")).toContain("vendor.com");
    expect((await call(owner, { feature: "copy" })).status()).toBe(503);
    const replies = await Promise.all([
      call(owner, { feature: "copy" }),
      call(owner, { feature: "copy" }),
    ]);
    expect(replies.map((r) => r.status()).sort()).toEqual([200, 429]);
    expect((await (await call(owner)).json()).usage).toMatchObject({
      calls: 9,
      costUsd: 0.27,
    });
  } finally {
    globalThis.fetch = original;
    server.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("checker exposes only fixed advice codes and sends aggregate evidence", async () => {
  const original = globalThis.fetch;
  try {
    const env = {
      SMART_ROUTER_API_KEY: "fixture",
      DB: {
        prepare: () => ({
          bind: () => ({ first: () => ({ calls: 1 }), run: () => ({}) }),
        }),
      },
    };
    const report = {
      origin: "private",
      results: [
        {
          scenario: "reject",
          requests: ["private"],
          storage: ["private"],
          hits: [],
          observed: true,
        },
      ],
    };
    let prompt;
    globalThis.fetch = async (_, opts) => {
      prompt = opts.body;
      return result({ tips: ["verify-controls"], actions: ["reject"] });
    };
    expect((await guidance(env, report, [])).status).toBe("assisted");
    expect(prompt).not.toContain("private");
    globalThis.fetch = async () =>
      result({ tips: ["bad"], actions: ["reject"] });
    expect((await guidance(env, report, [])).status).toBe("unavailable");
  } finally {
    globalThis.fetch = original;
  }
});
test("unpriced and failed calls retain the known daily subtotal", async () => {
  const { budget, infer } = await import("../server/assistant.mjs");
  const { readFileSync } = await import("node:fs");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(readFileSync("server/assistant.sql", "utf8"));
    const meter = budget(
      (sql, ...args) => ({
        first: () => db.prepare(sql).get(...args),
        run: () => db.prepare(sql).run(...args),
      }),
      "one",
      {},
    );
    await expect(
      infer(
        {
          chat: async () => {
            throw Error("offline");
          },
        },
        meter,
        "auto",
        "test",
      ),
    ).rejects.toThrow("offline");
    for (const cost of [null, 0.05])
      await infer(
        { chat: async () => ({ answer: "{}", cost, estimated: false }) },
        meter,
        "auto",
        "test",
      );
    expect(await meter.usage()).toMatchObject({
      calls: 3,
      costUsd: 0.05,
      unpriced: 2,
    });
    expect(
      db.prepare("SELECT pending FROM assistant_usage").get().pending,
    ).toBe(0);
  } finally {
    db.close();
  }
});
test("classification reduces hosts to a public domain, skipping user-controlled private suffixes", async () => {
  const { trackerDomain } = await import("../server/tracker-domain.mjs");
  expect(trackerDomain("events.vendor.co.uk")).toBe("vendor.co.uk");
  for (const host of ["co.uk", "tenant.github.io", "private.invalid"])
    expect(trackerDomain(host)).toBeNull();
  expect(
    createClient({ AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "fixture" }),
  ).toBeNull();
});

test("self-hosted Messages usage uses configured per-million token estimates", async () => {
  const client = createClient(
    {
      AI_PROVIDER: "anthropic",
      ANTHROPIC_API_KEY: "fixture",
      AI_MODEL: "example/model",
      AI_PRICES_JSON: '{"example/model":[2,5]}',
    },
    async (_, opts) =>
      opts.body
        ? Response.json({
            content: [{ type: "text", text: "{}" }],
            usage: { input_tokens: 50, output_tokens: 20 },
          })
        : models(),
  );
  expect(await client.chat("example/model", [])).toMatchObject({
    cost: 0.0002,
    estimated: true,
  });
});

test("four simultaneous connections keep credential, model selection and billing boundaries", async ({
  request,
}) => {
  const dir = mkdtempSync(tmpdir() + "/providers-"),
    DB_PATH = dir + "/db",
    owner = key(),
    id = randomUUID();
  const providers = ["l92", "openai", "anthropic", "openrouter"];
  const host = [
    "router-api.l92-labs.com",
    "api.openai.com",
    "api.anthropic.com",
    "openrouter.ai",
  ];
  const keys = providers.map(() => key());
  const server = local({
    DB_PATH,
    WORKSPACE_KEY: owner,
    SIGNING_KEY: key(),
    AI_PROVIDERS: providers.join(","),
    SMART_ROUTER_API_KEY: keys[0],
    OPENAI_API_KEY: keys[1],
    ANTHROPIC_API_KEY: keys[2],
    OPENROUTER_API_KEY: keys[3],
    AI_OPENAI_MODEL: "shared",
    AI_ANTHROPIC_MODEL: "claude",
    AI_OPENROUTER_MODEL: "shared",
    AI_OPENROUTER_MODEL_COPY: "alternate",
  });
  const db = new DatabaseSync(DB_PATH),
    original = globalThis.fetch,
    sent = [];
  try {
    db.prepare("INSERT INTO projects VALUES(?,?,1,?)").run(
      id,
      db.prepare("SELECT id FROM workspaces").get().id,
      JSON.stringify({ purposes: ["analytics"] }),
    );
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const call = (data) =>
      request.fetch(
        "http://127.0.0.1:" +
          server.address().port +
          "/api/projects/" +
          id +
          "/assistant",
        {
          headers: { Authorization: "Bearer " + owner },
          method: data ? "POST" : "GET",
          data,
        },
      );
    let offline = false;
    globalThis.fetch = async (url, opts) => {
      const i = host.indexOf(new URL(url).hostname);
      if (
        i < 0 ||
        (opts.headers["x-api-key"] || opts.headers.authorization?.slice(7)) !==
          keys[i]
      )
        throw Error("Unexpected connection");
      if (offline && i === 0) return new Response(null, { status: 503 });
      if (!opts.body)
        return Response.json({
          data: ["shared", "alternate", "claude"].map((id) => ({ id })),
        });
      sent.push([i, JSON.parse(opts.body).model]);
      const advice = { summary: "Summary", steps: ["Step"] };
      return i === 2
        ? Response.json({
            content: [{ type: "text", text: JSON.stringify(advice) }],
          })
        : result(advice);
    };
    const meta = await (await call()).json();
    expect(meta.providers.map((p) => p.id)).toEqual(providers);
    expect(meta.providers[1].models).toEqual(["shared"]);
    expect(meta.providers[3].models).toEqual(["shared", "alternate"]);
    expect(keys.some((k) => JSON.stringify(meta).includes(k))).toBe(false);
    for (const provider of providers)
      expect((await call({ provider, feature: "copy" })).status()).toBe(200);
    expect((await call({ provider: "other", feature: "copy" })).status()).toBe(
      400,
    );
    expect(
      (
        await call({ provider: "openai", feature: "copy", model: "alternate" })
      ).status(),
    ).toBe(400);
    offline = true;
    expect((await call({ feature: "copy" })).status()).toBe(503);
    expect(sent).toEqual([
      [0, "auto"],
      [1, "shared"],
      [2, "claude"],
      [3, "alternate"],
    ]);
    const partial = await (await call()).json();
    expect(partial.providers.map((p) => p.id)).toEqual(providers.slice(1));
    expect(partial.usage.calls).toBe(5);
  } finally {
    globalThis.fetch = original;
    server.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("opt-in checker reports evidence support only, using original request and separate credential", async () => {
  const original = globalThis.fetch;
  const env = {
    SMART_ROUTER_API_KEY: "inference", SMART_ROUTER_FEEDBACK_KEY: "feedback", AI_CHECK_FEEDBACK: "true",
    DB: { prepare: () => ({ bind: () => ({ first: () => ({ calls: 1 }), run: () => ({}) }) }) },
  };
  const row = { scenario: "reject", observed: true, hits: [], storage: [], requests: [] };
  const report = { results: [row] };
  const calls = [];
  let actions = ["reject"];
  try {
    globalThis.fetch = async (url, opts) => {
      calls.push({ url, ...opts, body: JSON.parse(opts.body) });
      if (url.endsWith("/outcomes")) return new Response(null, { status: calls.length === 2 ? 403 : 202 });
      return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ actions, tips: [] }) } }] },
        { headers: { "x-router-request-id": "replay", "x-router-dedup-source": "source" } });
    };
    const check = () => guidance(env, report, []);
    const advice = await check();
    expect(advice.status).toBe("assisted");
    expect(JSON.stringify(advice)).not.toMatch(/source|feedback|replay/);
    expect(calls).toHaveLength(3);
    expect(calls[0].body.router.workload).toBe("consentui-checks");
    expect(calls[0].headers.authorization).toBe("Bearer inference");
    expect(calls[1].url).toBe("https://router-api.l92-labs.com/v1/router/outcomes");
    expect(calls[1].redirect).toBe("manual");
    expect(calls[1].headers.authorization).toBe("Bearer feedback");
    expect(calls[1].body).toEqual({ request_id: "source", verification: { validator_version: "consentui-evidence-v1", passed: false } });
    expect(calls[2].body).toEqual(calls[1].body);
    row.observations = { commands: [{kind: "request", ms: 10}, {kind: "default", ms: 200}] };
    await check();
    expect(calls.at(-1).body.verification.passed).toBe(true);
    row.evidence = { truncated: true };
    await check();
    actions = [];
    await check();
    env.AI_CHECK_FEEDBACK = "false";
    await check();
    expect(calls).toHaveLength(8);
    expect(calls.at(-1).body.router).toEqual({ pool: "hybrid" });
  } finally {
    globalThis.fetch = original;
  }
});
