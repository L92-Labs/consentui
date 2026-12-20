import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { identify } from "../tools/audit.mjs";

test("scanner and MCP flag pre-consent analytics storage on a local fixture", async () => {
  test.setTimeout(150000);
  expect(identify("us.i.posthog.com").name).toBe("PostHog");
  expect(identify("notposthog.com")).toBeUndefined();
  const server = createServer((req, res) => {
    if (req.url === "/sdk.js") {
      res.writeHead(200, { "Content-Type": "application/javascript" });
      res.end(readFileSync("dist/index.js"));
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`<!doctype html><body><script type="module">
  import {mountConsent} from '/sdk.js'
  localStorage.setItem("_ga_fixture","never-return-this-value")
  mountConsent({vendors:'test',privacyUrl:'/privacy',policyVersion:'1',onChange(){}})
  </script></body>`);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const site = "http://127.0.0.1:" + server.address().port;
  const proc = spawn(process.execPath, ["tools/mcp.mjs"], {
    env: { ...process.env, CONSENTUI_SITE: site, CONSENTUI_OBSERVATION_MS: "500" },
  });
  try {
    let result = "";
    proc.stdout.on("data", (chunk) => (result += chunk));
    const requests = [
      { method: "initialize" },
      { method: "tools/list" },
      ...["scan_site", "get_violations", "generate_policy", "test_region"].map(
        (name) => ({
          method: "tools/call",
          params: {
            name,
            arguments: name === "test_region" ? { region: "TW" } : {},
          },
        }),
      ),
    ];
    proc.stdin.end(
      requests
        .map((r, id) => JSON.stringify({ ...r, jsonrpc: "2.0", id }))
        .join("\n") + "\n",
    );
    expect((await once(proc, "close"))[0]).toBe(0);
    const results = result
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line).result);
    expect(results[1].tools.map(({ name }) => name)).toEqual(expect.arrayContaining([
      "scan_site", "audit_consent", "get_violations", "generate_policy",
      "inventory_site", "get_remediation", "diff_scans",
    ]));
    expect(result).not.toContain("never-return-this-value");
    expect(JSON.parse(results[3].content[0].text).issues[0].matches).toContain(
      "Google Analytics",
    );
    expect(JSON.parse(results[4].content[0].text).purposes).toContain(
      "analytics",
    );
    expect(JSON.parse(results[5].content[0].text).expiresInDays).toBe(180);
  } finally {
    proc.kill();
    server.close();
  }
});

test("MCP returns market and cookie declarations", async () => {
  const proc = spawn(process.execPath, ["tools/mcp.mjs"]);
  let output = "";
  proc.stdout.on("data", (chunk) => (output += chunk));
  proc.stdin.end(
    ["list_markets", "cookie_declaration"]
      .map((name, id) =>
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name, arguments: {} },
        }),
      )
      .join("\n") + "\n",
  );
  expect((await once(proc, "close"))[0]).toBe(0);
  const responses = output
    .trim()
    .split("\n")
    .map((line) => JSON.parse(JSON.parse(line).result.content[0].text));
  expect(responses[0].length).toBeGreaterThan(0);
  expect(
    responses[1].vendors.some(
      (v) => v.name === "Google Analytics" && v.cookies.includes("_ga"),
    ),
  ).toBeTruthy();
});

test("CLI detects framework, initializes a new snippet, and previews the project deploy script", async () => {
  const cwd = await mkdtemp(resolve(tmpdir(), "consentui-cli-"));
  const run = (...args) => promisify(execFile)(process.execPath, [resolve("tools/cli.mjs"), ...args], { cwd });
  try {
    await writeFile(resolve(cwd, "package.json"), JSON.stringify({
      dependencies: { next: "*" }, scripts: { deploy: "exit 97" },
    }));
    const project = "11111111-1111-1111-1111-111111111111";
    await run("init", "--project", project, "--output", "consent.html");
    const embed = await readFile(resolve(cwd, "consent.html"), "utf8");
    expect(embed).toContain("Next.js");
    expect(embed).toContain(project);
    await expect(run("init", "--project", project, "--output", "consent.html")).rejects.toThrow("EEXIST");
    const doctor = await run("doctor");
    expect(JSON.parse(doctor.stdout)).toMatchObject({ framework: "Next.js", deploy: true });
    const dryRun = await run("deploy");
    expect(dryRun.stdout).toContain("Pass --yes");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("CLI gives an explicitly configured suggestion program aggregate evidence", async () => {
  const dir = await mkdtemp(resolve(tmpdir(), "consentui-suggest-"));
  const program = resolve(dir, "suggest");
  const site = createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end('<script>localStorage.setItem("_ga_private_key", "private_value")</script>');
  });
  await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
  try {
    await writeFile(program, `#!/usr/bin/env node
let input = "";
for await (const chunk of process.stdin) input += chunk;
const context = JSON.parse(input);
if (process.env.CONSENTUI_MONITOR_KEY || input.includes("private")) process.exit(2);
console.log(context.vendors[0].name + ": review the loader");
`, { mode: 0o700 });
    const outcome = await promisify(execFile)(process.execPath, [
      "tools/cli.mjs", "scan", "http://127.0.0.1:" + site.address().port + "/private", "--inventory", "--suggest",
    ], {
      env: {
        ...process.env,
        CONSENTUI_OBSERVATION_MS: "250",
        CONSENTUI_SUGGEST_PROGRAM: program,
        CONSENTUI_MONITOR_KEY: "private",
      },
    }).catch((error) => error);
    expect(outcome.code).toBe(1);
    expect(JSON.parse(outcome.stdout).modelSuggestion).toEqual({
      text: "Google Analytics: review the loader", manualReview: true,
    });
  } finally {
    await new Promise((resolve) => site.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
