import { createInterface } from "node:readline";
import {
  vendors,
  resolvePolicy,
  purposes,
  markets,
  marketFor,
} from "../dist/index.js";
import { audit } from "./audit.mjs";

const policy = JSON.parse(
  process.env.CONSENTUI_POLICY || '{"purposes":["analytics"]}',
);
const target = process.env.CONSENTUI_SITE;
const noArgs = { type: "object", properties: {}, additionalProperties: false };
const tools = [
  ["list_markets", "List supported markets."],
  [
    "cookie_declaration",
    "List known vendor cookie declarations and optional market context.",
    {
      type: "object",
      properties: { region: { type: "string" } },
      additionalProperties: false,
    },
  ],
  ["list_trackers", "List known vendor signatures and default purposes."],
  ["scan_site", "Inspect the configured site in isolated Chromium sessions."],
  [
    "audit_consent",
    "Run consent checks and flag possible leaks on the configured site.",
  ],
  [
    "get_violations",
    "Return findings from the most recent audit in this session.",
  ],
  [
    "generate_policy",
    "Suggest opt-in purposes from observed vendors. Review before use.",
  ],
  [
    "test_region",
    "Resolve configured purposes and expiry for a region.",
    {
      type: "object",
      properties: {
        region: { type: "string", pattern: "^[A-Z]{2}(-[A-Z0-9]{1,3})?$" },
      },
      required: ["region"],
      additionalProperties: false,
    },
  ],
].map(([name, description, inputSchema]) => ({
  name,
  description,
  inputSchema: inputSchema || noArgs,
}));
let last;
async function call(name, args) {
  if (name === "list_markets") return markets;
  if (name === "cookie_declaration") {
    if (
      args.region !== undefined &&
      (typeof args.region !== "string" ||
        !/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(args.region))
    )
      throw Error("Expected a country or subdivision code");
    return {
      market: args.region ? (marketFor(args.region) ?? null) : null,
      vendors: vendors.map(({ name, purpose, cookies }) => ({
        name,
        purpose,
        cookies,
      })),
      manualReview: true,
    };
  }
  if (name === "test_region") {
    if (!/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(args.region))
      throw Error("Expected a country or subdivision code");
    return resolvePolicy(policy, args.region);
  }
  if (name === "list_trackers") return vendors;
  if (name === "scan_site" || name === "audit_consent") {
    if (!target) throw Error("Set CONSENTUI_SITE to a site you operate");
    last = await audit(target);
    if (name === "scan_site") return last;
  }
  if (!last) throw Error("Run scan_site first");
  const issues = last.results.filter(
    (r) =>
      !r.complete ||
      (r.violations
        ? r.violations.length
        : r.scenario !== "accept" && r.matches.length),
  );
  if (name === "get_violations" || name === "audit_consent")
    return { review: last.review, issues };
  const seen = vendors.filter((v) =>
    last.results.some((r) => r.matches.includes(v.name)),
  );
  return {
    purposes: purposes.filter((p) => seen.some((v) => v.purpose === p)),
    vendors: seen.map((v) => v.name),
    manualReview: true,
  };
}
async function handle(msg) {
  if (msg.method === "initialize")
    return {
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "consentui", version: "1.1.0" },
    };
  if (msg.method === "ping") return {};
  if (msg.method === "tools/list") return { tools };
  if (msg.method !== "tools/call")
    throw { code: -32601, message: "Unknown method" };
  const { name, arguments: args = {} } = msg.params || {};
  if (!tools.some((t) => t.name === name))
    throw { code: -32602, message: "Unknown tool" };
  try {
    const result = await call(name, args);
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  } catch (error) {
    return { isError: true, content: [{ type: "text", text: error.message }] };
  }
}
for await (const line of createInterface({ input: process.stdin })) {
  let id = null;
  try {
    const msg = JSON.parse(line);
    if (!Object.hasOwn(msg, "id")) continue;
    id = msg.id;
    console.log(
      JSON.stringify({ jsonrpc: "2.0", id, result: await handle(msg) }),
    );
  } catch (e) {
    console.log(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        error: { code: e.code ?? -32700, message: e.message },
      }),
    );
  }
}
