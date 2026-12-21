import { scanVendors as vendors } from "../public/signals.js";
import {
  inspectRepository,
  proposeInstallation,
  regression,
} from "./repository.mjs";
import { agentTools, runAgent } from "./agent.mjs";
import { createInterface } from "node:readline";
import {
  resolvePolicy,
  purposes,
  markets,
  marketFor,
} from "../dist/index.js";
import { audit, scanOptions } from "./audit.mjs";
import { reviewIntegration } from "./repository.mjs";
import { frameworks, snippetFor, defaultBase } from "./init.mjs";
import {
  clientReport,
  suggestConfiguration,
  diffScans,
} from "./scan-evidence.mjs";

const policy = JSON.parse(
  process.env.CONSENTUI_POLICY || '{"purposes":["analytics"]}',
);
const target = process.env.CONSENTUI_SITE;
const noArgs = { type: "object", properties: {}, additionalProperties: false };
const repositoryTools = process.env.CONSENTUI_REPOSITORY
  ? [
      [
        "review_repository",
        "Detect the framework and review selected local source files for consent gates. Returns metadata only.",
      ],
      ...(target
        ? [
            [
              "check_consent_regression",
              "Audit the configured site and review its local checkout. Compare new vendors against the previous audit in this session.",
            ],
          ]
        : []),
      ...(target && agentTools.length
        ? [
            [
              "propose_installation",
              "Build an owner-reviewed installation diff for the published project. Never changes source or publishes.",
            ],
          ]
        : []),
    ]
  : [];
const tools = [
  ...repositoryTools,
  ...agentTools,
  [
    "scan_website",
    "Inventory only the operator-configured pages and suggest a draft. No banner interaction or write.",
  ],
  [
    "suggest_configuration",
    "Build a review-only disclosure and purpose patch from the most recent local scan.",
  ],
  [
    "generate_client_report",
    "Summarize the most recent scan without paths, cookies or visitor identifiers.",
  ],
  [
    "check_regional_coverage",
    "Compare requested regions against operator policy or the published project. Defaults indicate no matching override, not a legal conclusion.",
    {
      type: "object",
      properties: {
        regions: {
          type: "array",
          minItems: 1,
          maxItems: 200,
          uniqueItems: true,
          items: { type: "string", pattern: "^[A-Z]{2}(-[A-Z0-9]{1,3})?$" },
        },
        source: { enum: ["policy", "project"] },
      },
      additionalProperties: false,
    },
  ],
  [
    "integration_snippet",
    "Return a framework-aware install snippet for a project ID. Offline; writes nothing.",
    {
      type: "object",
      properties: {
        project: { type: "string", pattern: "^[a-f0-9-]{36}$" },
        framework: { enum: frameworks },
        base: { type: "string", maxLength: 200 },
      },
      required: ["project"],
      additionalProperties: false,
    },
  ],
  [
    "review_integration",
    "Statically review proposed install code or a diff for loader, project, teardown and ungated trackers. Offline, read-only.",
    {
      type: "object",
      properties: { source: { type: "string", maxLength: 65536 } },
      required: ["source"],
      additionalProperties: false,
    },
  ],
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
  if (name === "review_repository")
    return (await inspectRepository(process.env, vendors)).report;
  if (name === "propose_installation") {
    const installation = await runAgent("get_install", {});
    if (new URL(target).origin !== installation.site)
      throw Error("Project and site origins must match.");
    return proposeInstallation(
      await inspectRepository(process.env, vendors),
      installation,
    );
  }
  if (name === "integration_snippet")
    return {
      framework: args.framework || "html",
      snippet: snippetFor(args.framework || "html", args.project, args.base || (await defaultBase())),
      manualReview: true,
    };
  if (name === "review_integration") return reviewIntegration(args.source);
  if (name === "setup_guide")
    return {
      enrollment: agentTools.some(([t]) => t === "create_account")
        ? "Run get_project first. Only use create_account with an unused operator reservation."
        : agentTools.length
          ? "A project credential is configured in read-only mode."
          : "Ask the owner to create a workspace with a passkey and issue a project key, or request an operator reservation. Never ask for the recovery key.",
      siteConfigured: Boolean(target),
      repositoryTools: repositoryTools.map(([name]) => name),
      steps: [
        "Run scan_website against your configured site. Review suggested vendors, consent purposes and check_regional_coverage.",
        "Use generate_client_report for aggregate findings only.",
        "With a project credential, run plan_setup for a bilingual dry run. Review and save with save_plan_draft if authorized. Hand off to the owner for publication.",
        "Install get_install output once, replacing direct trackers. Run audit_consent, then check_installation. Missing evidence is inconclusive.",
      ],
      tools: agentTools.map(([name]) => name),
    };
  if (agentTools.some(([tool]) => tool === name))
    return runAgent(name, args, last);
  if (name === "check_regional_coverage") {
    const {
      regions = unique(...markets.map((m) => m.regions)),
      source = "policy",
    } = args;
    if (
      !["policy", "project"].includes(source) ||
      !Array.isArray(regions) ||
      !regions.length ||
      regions.length > 200 ||
      new Set(regions).size !== regions.length ||
      regions.some(
        (c) => typeof c !== "string" || !/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(c),
      )
    )
      throw Error(
        "Supply unique uppercase country or subdivision codes and a valid source.",
      );
    if (source === "project" && !agentTools.length)
      throw Error("Set CONSENTUI_AGENT_FILE for project coverage.");
    const project =
      source === "project" ? await runAgent("get_project", {}) : null;
    const selected = project?.config ?? policy;
    const rows = regions.map((region) => {
      const resolved = resolvePolicy(selected, region);
      const match = selected.rules?.[resolved.ruleId - 1];
      const market = marketFor(region);
      return {
        region,
        market: market?.name ?? null,
        review: market?.review ?? null,
        match: match
          ? match.regions.includes(region)
            ? "exact"
            : "country"
          : "default",
        purposes: resolved.purposes,
        expiresInDays: resolved.expiresInDays,
        locale: resolved.locale || selected.locale || "auto",
      };
    });
    return {
      source,
      revision: project?.revision,
      manualReview: true,
      defaults: rows.filter((r) => r.match === "default").map((r) => r.region),
      rows,
    };
  }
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
  if (
    [
      "scan_site",
      "scan_website",
      "audit_consent",
      "inventory_site",
      "check_consent_regression",
    ].includes(name)
  ) {
    if (!target) throw Error("Set CONSENTUI_SITE to a site you operate");
    const repository =
      name === "check_consent_regression"
        ? await inspectRepository(process.env, vendors)
        : null;
    const prior = last;
    last = undefined;
    const report = await audit(target, {
      ...scanOptions(process.env),
      inventory: name === "inventory_site" || name === "scan_website",
    });
    previous = prior;
    last = report;
    if (repository) return regression(repository.report, last, previous);
    if (name === "scan_website")
      return { ...suggestConfiguration(last), report: clientReport(last) };
    if (name !== "audit_consent") return last;
  }
  if (!last) throw Error("Run scan_site first");
  if (name === "suggest_configuration") return suggestConfiguration(last);
  if (name === "generate_client_report") return clientReport(last);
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
      serverInfo: { name: "consentui", version: "2.0.0-alpha.10" },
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
