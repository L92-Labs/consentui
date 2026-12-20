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
const failure = () => Error("AI provider unavailable");

export function createClient(env, transport = fetch) {
  const id = env.AI_PROVIDER || "l92";
  if (!Object.hasOwn(providers, id)) return null;
  const [provider, base, variable] = providers[id];
  const key = env[variable];
  if (!key || (id !== "l92" && !alias(env.AI_MODEL))) return null;
  const anthropic = id === "anthropic";
  const headers = {
    "content-type": "application/json",
    ...(anthropic
      ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
      : { authorization: "Bearer " + key }),
  };
  async function request(path, body, timeout) {
    // Retry discovery once. Never replay a potentially billed request.
    for (let i = 0; i < (body ? 1 : 2); i++) {
      try {
        const response = await transport(base + path, {
          method: body ? "POST" : "GET",
          headers,
          redirect: "error",
          signal: AbortSignal.timeout(timeout),
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        if (response.ok)
          return { data: await response.json(), headers: response.headers };
        if (response.status < 500 && response.status !== 429) break;
      } catch {
        /* discard provider payloads and transport details */
      }
    }
    throw failure();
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
    if (!list.length || (id !== "l92" && !list.includes(env.AI_MODEL)))
      throw failure();
    return (catalog =
      id === "l92"
        ? list
        : list.filter(
            (m) =>
              m === env.AI_MODEL ||
              Object.entries(env).some(
                ([k, v]) => k.startsWith("AI_MODEL_") && v === m,
              ),
          ));
  }
  function select(feature, requested = "auto") {
    return requested !== "auto"
      ? requested
      : env["AI_MODEL_" + feature.toUpperCase()] || env.AI_MODEL || "auto";
  }
  async function chat(model, messages, maxTokens = 1000, timeout = 18000) {
    if (model !== "auto" && !(await models()).includes(model)) throw failure();
    if (model === "auto" && id !== "l92") throw failure();
    const body = {
      model,
      messages,
      ...(id === "openai" ? { response_format: { type: "json_object" } } : {}),
      ...(model === "auto" ? { router: { pool: "hybrid" } } : {}),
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
    if (env.AI_PRICES_JSON) {
      try {
        const custom = JSON.parse(env.AI_PRICES_JSON);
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
      model: actual,
      estimated,
      cost: Number.isFinite(cost) && cost >= 0 && cost < 10000 ? cost : null,
    };
  }
  return { provider, models, select, chat };
}
