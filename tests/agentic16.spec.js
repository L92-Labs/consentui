import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { writeFile, readFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";

async function withSite(handler, fn) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await fn("http://127.0.0.1:" + server.address().port);
  } finally {
    server.close();
  }
}
async function cli(args, env, calls = []) {
  const proc = spawn(process.execPath, ["tools/cli.mjs", ...args], {
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      CONSENTUI_OBSERVATION_MS: "250",
      ...env,
    },
  });
  let out = "",
    err = "";
  proc.stdout.on("data", (x) => (out += x));
  proc.stderr.on("data", (x) => (err += x));
  proc.stdin.end(
    calls
      .map(([name, args], id) =>
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          method: name ? "tools/call" : "initialize",
          params: { name, arguments: args },
        }),
      )
      .join("\n") + "\n",
  );
  const [code] = await once(proc, "close");
  return { out, code, err };
}
const parse = (out) =>
  out
    .trim()
    .split("\n")
    .map((line) => {
      const { error, result } = JSON.parse(line);
      return error || result.isError || !result.content
        ? error || result
        : JSON.parse(result.content[0].text);
    });

test("configured discovery yields an importable draft and a metadata-only report", async ({}, info) => {
  test.setTimeout(60000);
  await withSite(
    (req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(
        '<meta name="theme-color" content="#103362"><script>document.cookie="_clck=private-value"; localStorage.setItem("_ga_hidden", "private-value")</script>',
      );
    },
    async (origin) => {
      const output = info.outputPath("review.json");
      const path = "/private-page";
      const run = await cli(
        ["init", "--site", origin + path, "--output", output],
        {},
      );
      expect(run.code, run.err).toBe(1);
      const report = JSON.parse(await readFile(output, "utf8"));
      expect(report.suggestions.vendors.map((v) => v.name)).toContain(
        "Microsoft Clarity",
      );
      expect(report.onboarding.draft.purposes).toEqual(
        expect.arrayContaining(["analytics", "replay"]),
      );
      expect(report.onboarding.draft.accent).toBe("#103362");
      const { out } = await cli(["mcp"], { CONSENTUI_SITE: origin + path }, [
        [],
        ["scan_website", { url: "https://other.example" }],
        ["scan_website"],
        ["suggest_configuration"],
        ["generate_client_report"],
      ]);
      const [hello, error, scan, patch, aggregate] = parse(out);
      expect(hello.serverInfo.version).toBe(JSON.parse(await readFile("package.json","utf8")).version);
      expect(error.code).toBe(-32602);
      expect(scan.manualReview).toBe(true);
      expect(patch.draft).toEqual(report.onboarding.draft);
      expect(aggregate).toEqual(report.clientReport);
      expect(aggregate.beforeChoice).toContain("Microsoft Clarity");
      expect(out).not.toMatch(/private-value|private-page|_ga_hidden|_clck/);
    },
  );
});
test("regional coverage differentiates exact, country and fallback rules", async () => {
  const { out } = await cli(
    ["mcp"],
    {
      CONSENTUI_POLICY: JSON.stringify({
        purposes: ["analytics"],
        rules: [
          { regions: ["CA"], purposes: ["preferences"] },
          { regions: ["CA-QC"], purposes: ["marketing"] },
        ],
      }),
    },
    [
      ["check_regional_coverage", { regions: ["CA-QC", "CA-ON", "FR"] }],
      ["check_regional_coverage", { regions: ["invalid"] }],
    ],
  );
  const [coverage, error] = parse(out);
  expect(coverage.rows.map((r) => r.match)).toEqual([
    "exact",
    "country",
    "default",
  ]);
  expect(coverage.defaults).toEqual(["FR"]);
  expect(error.isError).toBe(true);
});
test("agent compares origin-matched revisions and requires fresh full audit plus both choices", async ({}, info) => {
  const token = randomBytes(32).toString("hex"),
    site = "https://client.example",
    file = info.outputPath("client.agent.json");
  let calls = 0;
  await withSite(
    (req, res) => {
      const revisions = [site, site, "https://other.example"].map(
        (origin, i) => ({
          revision: 3 - i,
          config: JSON.stringify({
            origin,
            purposes: ["analytics"],
            vendors: i ? "Earlier" : "Current",
          }),
        }),
      );
      const checks = ["initial", "reject", "accept", "withdraw"].map(
        (scenario) => ({ scenario, complete: true, violations: [] }),
      );
      res.setHeader("Content-Type", "application/json");
      if (
        req.method !== "GET" ||
        req.headers.authorization !== "Bearer " + token
      ) {
        res.writeHead(403);
        res.end();
        return;
      }
      if (req.url.endsWith("status")) {
        calls++;
        res.end(
          JSON.stringify({
            revision: 3,
            latest: Date.now(),
            invalid: 0,
            granted: true,
            denied: calls !== 1,
            audits: [
              {
                state: calls === 3 ? "review" : "pass",
                checks,
                created: Date.now(),
                coverage: { inventory: calls === 2 },
              },
            ],
          }),
        );
      } else if (req.url.endsWith("draft")) res.end("null");
      else res.end(JSON.stringify(revisions));
    },
    async (base) => {
      await writeFile(
        file,
        JSON.stringify({ base, site, project: randomUUID(), token }),
        { mode: 0o600 },
      );
      const { out } = await cli(["mcp"], { CONSENTUI_AGENT_FILE: file }, [
        ["compare_revisions"],
        ["compare_revisions", { from: 1 }],
        ["verify_installation"],
        ["verify_installation"],
        ["verify_installation"],
        ["verify_installation"],
        ["check_regional_coverage", { source: "project", regions: ["FR"] }],
      ]);
      const [diff, blocked, first, second, third, fourth, coverage] =
        parse(out);
      expect(diff.changes).toEqual([
        { field: "vendors", before: "Earlier", after: "Current" },
      ]);
      expect(blocked.isError).toBe(true);
      expect(first.missing).toContain("rejection");
      expect(second.state).toBe("inconclusive");
      expect(third.state).toBe("review");
      expect(fourth.state).toBe("verified");
      expect(coverage.revision).toBe(3);
      expect(out).not.toContain(token);
    },
  );
});
