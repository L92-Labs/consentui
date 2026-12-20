import { agentTools, runAgent } from "./agent.mjs";
import { createInterface } from "node:readline";
import {
  vendors,
  resolvePolicy,
  purposes,
  markets,
  marketFor,
} from "../dist/index.js";
import { audit, scanOptions } from "./audit.mjs";
import { diffScans } from "./scan-evidence.mjs";

const policy = JSON.parse(
  process.env.CONSENTUI_POLICY || '{"purposes":["analytics"]}',
);
const target = process.env.CONSENTUI_SITE;
const noArgs = { type: "object", properties: {}, additionalProperties: false };
const tools = [
  ...agentTools,
  [
    "setup_guide",
    "Choose an onboarding path and identify which actions need a human owner.",
  ],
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
    "inventory_site",
    "Inspect the configured pages without acting on a consent banner.",
  ],
  [
    "audit_consent",
    "Run consent checks and flag possible leaks on the configured site.",
  ],
  [
    "get_violations",
    "Return findings from the most recent audit in this session.",
  ],
  ["get_remediation", "Return suggested fixes for the most recent scan."],
  ["diff_scans", "Compare the latest two scans in this session."],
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
let last, previous;
async function call(name, args) {
  if (name === "setup_guide")
    return {
      enrollment: agentTools.some(([t]) => t === "create_account")
        ? "Run get_project first. Only use create_account with an unused operator reservation."
        : agentTools.length
          ? "A project credential is configured in read-only mode."
          : "Ask the owner to create a workspace with a passkey and issue a project key, or request an operator reservation. Never ask for the recovery key.",
      siteConfigured: Boolean(target),
      steps: [
        "On a site you operate, run inventory_site and generate_policy. Review vendor matches and purposes.",
        "Use get_project and save_draft with the exact revision and updated timestamp. Ask the owner to publish.",
        "Install get_install output once, replacing direct trackers. Run audit_consent, then check_installation. Missing evidence is inconclusive.",
      ],
      tools: agentTools.map(([name]) => name),
    };
  if (agentTools.some(([tool]) => tool === name)) return runAgent(name, args);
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
  if (["scan_site", "audit_consent", "inventory_site"].includes(name)) {
    if (!target) throw Error("Set CONSENTUI_SITE to a site you operate");
    const report = await audit(target, {
      ...scanOptions(process.env),
      inventory: name === "inventory_site",
    });
    previous = last;
    last = report;
    if (name !== "audit_consent") return last;
  }
  if (!last) throw Error("Run scan_site first");
  if (name === "get_remediation") return last.remediation;
  if (name === "diff_scans") {
    if (!previous) throw Error("Run two scans first");
    return diffScans(previous, last);
  }
  const issues = last.pages.flatMap((page) =>
    page.results
      .filter(
        (r) => !r.complete || r.violations.length || r.proxyIndicators.length,
      )
      .map((r) => ({ ...r, path: page.path })),
  );
  if (name === "get_violations" || name === "audit_consent")
    return {
      review: last.review,
      issues,
      coverage: last.coverage,
      remediation: last.remediation,
    };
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
      serverInfo: { name: "consentui", version: "1.5.0" },
    };
  if (msg.method === "ping") return {};
  if (msg.method === "tools/list") return { tools };
  if (msg.method !== "tools/call")
    throw { code: -32601, message: "Unknown method" };
  const { name, arguments: args = {} } = msg.params || {};
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw { code: -32602, message: "Unknown tool" };
  if (
    !args ||
    typeof args !== "object" ||
    Array.isArray(args) ||
    Object.keys(args).some(
      (key) => !Object.hasOwn(tool.inputSchema.properties, key),
    )
  )
    throw { code: -32602, message: "Unexpected tool arguments" };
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
