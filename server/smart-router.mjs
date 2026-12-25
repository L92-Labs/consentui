import { prices } from "./router-prices.mjs";

const providers = {
  l92: [
    "L92 Labs AI Smart Router",
    "https://router-api.l92-labs.com/v1",
    "SMART_ROUTER_API_KEY",
  ],
  openai: ["OpenAI", "https://api.openai.com/v1", "OPENAI_API_KEY"],
  anthropic: ["Anthropic", "https://api.anthropic.com/v1", "ANTHROPIC_API_KEY"],
  openrouter: [
    "OpenRouter",
    "https://openrouter.ai/api/v1",
    "OPENROUTER_API_KEY",
  ],
};
const alias = (s) =>
  typeof s === "string" && /^[\w./:-]{1,128}$/.test(s) && s !== "auto";
// Transport details and provider bodies must never reach public reports.
const failure = (reason = "provider", retryable = false) =>
  Object.assign(Error("AI provider unavailable"), { reason, retryable });

// Credential presence alone never opts a deployment into another provider.
export function enabledProviders(env) {
  const primary = env.AI_PROVIDER || "l92";
  return [
    ...new Set([
      primary,
      ...(env.AI_PROVIDERS || "").split(",").map((v) => v.trim()),
    ]),
  ].filter((id) => Object.hasOwn(providers, id));
}

export function createClient(
  env,
  transport = fetch,
  id = env.AI_PROVIDER || "l92",
  deadline = Infinity,
) {
  if (!enabledProviders(env).includes(id)) return null;
  const primary = id === (env.AI_PROVIDER || "l92");
  const prefix = "AI_" + id.toUpperCase() + "_";
  const defaultModel =
    env[prefix + "MODEL"] || (primary ? env.AI_MODEL : undefined);
  const featureModels = Object.fromEntries(
    Object.entries(env)
      .filter(
        ([k]) =>
          k.startsWith(prefix + "MODEL_") ||
          (primary && k.startsWith("AI_MODEL_")),
      )
      .map(([k, v]) => [k, v]),
  );
  if (!Object.hasOwn(providers, id)) return null;
  const [provider, base, variable] = providers[id];
  const key = env[variable];
  if (!key || (id !== "l92" && !alias(defaultModel))) return null;
  const anthropic = id === "anthropic";
  const headers = {
    "content-type": "application/json",
    ...(anthropic
      ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
      : { authorization: "Bearer " + key }),
  };
  async function request(path, body, timeout) {
    // Retry discovery once. Never replay a potentially billed request.
    let error;
    for (let i = 0; i < (body ? 1 : 2); i++) {
      const remaining = Math.min(timeout, deadline - Date.now());
      if (remaining <= 0) throw failure("timeout");
      const signal = AbortSignal.timeout(remaining);
      try {
        const response = await transport(base + path, {
          method: body ? "POST" : "GET",
          headers,
          // Workers supports manual redirects. Reject 3xx below without forwarding credentials.
          redirect: "manual",
          signal,
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        if (response.ok)
          return { data: await response.json(), headers: response.headers };
        const limited = response.status === 429;
        const transient = response.status >= 500 || response.status === 408;
        error = limited ? failure("rate-limit")
          : response.status === 408 ? failure("timeout", true)
          : failure("provider", transient || (body && response.status === 404));
        if (!transient && !limited) break;
      } catch (cause) {
        error = signal.aborted || cause?.name === "TimeoutError"
          ? failure("timeout", true)
          : failure(cause instanceof SyntaxError ? "invalid-output" : "provider", true);
      }
    }
    throw error;
  }
  let catalog;
  async function models() {
    if (catalog) return catalog;
    const { data } = await request(
      anthropic ? "/models?limit=1000" : "/models",
      null,
      2500,
    );
    if (!Array.isArray(data?.data)) throw failure();
    const list = [
      ...new Set(
        data.data.map((m) => m?.id).filter((m) => alias(m) && !m.includes(key)),
      ),
    ];
    if (!list.length || (id !== "l92" && !list.includes(defaultModel)))
      throw failure();
    return (catalog =
      id === "l92"
        ? list
        : list.filter(
            (m) =>
              m === defaultModel || Object.values(featureModels).includes(m),
          ));
  }
  function select(feature, requested = "auto") {
    return requested !== "auto"
      ? requested
      : featureModels[prefix + "MODEL_" + feature.toUpperCase()] ||
          featureModels["AI_MODEL_" + feature.toUpperCase()] ||
          defaultModel ||
          "auto";
  }
  const feedbackKey = env.SMART_ROUTER_FEEDBACK_KEY;
  const verifyChecks = id === "l92" && env.AI_CHECK_FEEDBACK === "true" &&
    typeof feedbackKey === "string" && feedbackKey.trim() && feedbackKey.trim() !== key.trim();
  async function report(headers, passed) {
    const request_id = headers.get("x-router-dedup-source") ?? headers.get("x-router-request-id");
    if (!/^[a-zA-Z0-9_.:-]{1,128}$/.test(request_id ?? "") || typeof passed !== "boolean") return;
    const body = JSON.stringify({
      request_id,
      verification: { validator_version: "consentui-evidence-v1", passed },
    });
    // Activity is written asynchronously. Only retry a possible visibility race.
    try {
      for (const delay of [0, 150]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        const remaining = Math.min(600, deadline - Date.now());
        if (remaining <= 0) return;
        const response = await transport(base + "/router/outcomes", {
          method: "POST", redirect: "manual", body, signal: AbortSignal.timeout(remaining),
          headers: { "content-type": "application/json", authorization: "Bearer " + feedbackKey },
        });
        if (response.status !== 403) return;
      }
    } catch { /* Reporting is best effort. Never discard guidance or repeat chat. */ }
  }
  async function chat(model, messages, maxTokens = 1000, timeout = 18000, checker = false) {
    const tracked = checker && verifyChecks && model === "auto";
    if (model !== "auto" && !(await models()).includes(model)) throw failure();
    if (model === "auto" && id !== "l92") throw failure("model");
    const body = {
      model,
      messages,
      ...(id === "openai" ? { response_format: { type: "json_object" } } : {}),
      ...(model === "auto" ? { router: { pool: "hybrid", ...(tracked ? { workload: "consentui-checks" } : {}) } } : {}),
      ...(id === "openai"
        ? { max_completion_tokens: maxTokens }
        : { max_tokens: maxTokens }),
    };
    const { data, headers: h } = await request(
      anthropic ? "/messages" : "/chat/completions",
      body,
      timeout,
    );
    const answer = anthropic
      ? data?.content?.find((c) => c.type === "text")?.text
      : data?.choices?.[0]?.message?.content;
    const routed = h.get("x-router-model") || data?.model;
    const actual = alias(routed) && !routed.includes(key) ? routed : model;
    const usage = data?.usage;
    let cost = usage?.cost,
      estimated = false;
    let rates =
      id === "l92" && Object.hasOwn(prices, actual) ? prices[actual] : null;
    const priceConfig =
      env[prefix + "PRICES_JSON"] || (primary && env.AI_PRICES_JSON);
    if (priceConfig) {
      try {
        const custom = JSON.parse(priceConfig);
        if (Object.hasOwn(custom, actual)) rates = custom[actual];
        else if (id !== "l92" && Object.hasOwn(custom, model))
          rates = custom[model];
      } catch {
        /* Pricing errors must not discard useful guidance. */
      }
    }
    const input = usage?.prompt_tokens ?? usage?.input_tokens;
    const output = usage?.completion_tokens ?? usage?.output_tokens;
    if (
      cost == null &&
      Array.isArray(rates) &&
      rates.length === 2 &&
      rates.every((n) => Number.isFinite(n) && n >= 0) &&
      [input, output].every((n) => Number.isSafeInteger(n) && n >= 0)
    ) {
      cost = (input * rates[0] + output * rates[1]) / 1e6;
      estimated = true;
    }
    return {
      answer:
        typeof answer === "string" && !answer.includes(key) ? answer : null,
      ...(tracked && data?.choices?.length === 1 && data.choices[0]?.finish_reason === "stop" &&
        !data.choices[0]?.message?.refusal && !data.choices[0]?.message?.tool_calls?.length
        ? { reportCheck: passed => report(h, passed) } : {}),
      model: actual,
      truncated: anthropic
        ? data?.stop_reason === "max_tokens"
        : data?.choices?.[0]?.finish_reason === "length",
      estimated,
      cost: Number.isFinite(cost) && cost >= 0 && cost < 10000 ? cost : null,
    };
  }
  return { provider, models, select, chat, verifyChecks: Boolean(verifyChecks) };
}
