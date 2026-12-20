import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn, execFileSync } from "node:child_process";
import { writeFile, readFile, mkdir, symlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {
  inspectRepository,
  regression,
  proposeInstallation,
} from "../tools/repository.mjs";
import { vendors } from "../dist/index.js";

async function mcp(env, calls) {
  const proc = spawn(process.execPath, ["tools/mcp.mjs"], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
  });
  let text = "";
  proc.stdout.on("data", (c) => (text += c));
  proc.stdin.end(
    calls
      .map(([name, args], id) =>
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          method: name ? "tools/call" : "tools/list",
          params: { name, arguments: args },
        }),
      )
      .join("\n") + "\n",
  );
  expect((await once(proc, "close"))[0]).toBe(0);
  expect(text).not.toContain("PRIVATE-MARKER");
  return text
    .trim()
    .split("\n")
    .map((line) => {
      const { result, error } = JSON.parse(line);
      return (
        error ||
        (result.isError && result) ||
        result.tools ||
        JSON.parse(result.content[0].text)
      );
    });
}

test("review is operator-scoped, detects gates, emits only safe metadata and refuses symlinks", async ({}, info) => {
  const root = info.outputPath("site");
  const env = { CONSENTUI_REPOSITORY: root };
  await mkdir(root + "/src/app", { recursive: true });
  await writeFile(
    root + "/package.json",
    JSON.stringify({
      dependencies: { next: "*" },
      scripts: { postinstall: "PRIVATE-MARKER" },
    }),
  );
  await writeFile(
    root + "/src/app/layout.tsx",
    `<head>
<meta charset="utf-8" />
<script type="text/plain" data-consent="analytics" src="https://www.google-analytics.com/analytics.js?PRIVATE-MARKER"></script>
<script>posthog.capture('PRIVATE-MARKER')</script>
</head>
`,
  );
  const [tools, review, error] = await mcp(env, [
    [],
    ["review_repository"],
    ["review_repository", { path: "/" }],
  ]);
  expect(tools.map((t) => t.name)).toContain("review_repository");
  expect(tools.map((t) => t.name)).not.toContain("propose_installation");
  expect(error.code).toBe(-32602);
  expect(review).toMatchObject({
    framework: "Next.js",
    entry: "src/app/layout.tsx",
    findings: [
      { check: "declared_gate", line: 3 },
      { check: "review_event_gate", line: 4 },
    ],
  });
  expect(review.recommendations.purposes).toEqual(["analytics"]);
  await expect(
    inspectRepository(
      { ...env, CONSENTUI_REVIEW_FILES: '["../index.html"]' },
      vendors,
    ),
  ).rejects.toThrow(/relative source/);
  await symlink(root + "/src/app/layout.tsx", root + "/index.html");
  await expect(inspectRepository(env, vendors)).rejects.toThrow(/regular/);
  const [disabled] = await mcp({}, [[]]);
  expect(disabled.map((t) => t.name)).not.toContain("review_repository");
});

test("installation diff applies locally only after explicit owner publication, covers stale and duplicate installs", async ({}, info) => {
  const root = info.outputPath("site");
  await mkdir(root, { recursive: true });
  const initial =
    '<!doctype html>\n<html>\n<head>\n  <meta charset="UTF-8">\n</head>\n<body>PRIVATE-MARKER</body>\n</html>\n';
  await writeFile(root + "/index.html", initial);
  const site = "https://store.example";
  const project = randomUUID(),
    token = "9".repeat(64);
  let pending = true;
  const server = createServer((req, res) => {
    if (
      req.method !== "GET" ||
      req.headers.authorization !== "Bearer " + token ||
      req.url !== "/api/projects/" + project + "/history?latest=1"
    ) {
      res.writeHead(403);
      res.end();
      return;
    }
    res.end(
      JSON.stringify([
        {
          revision: 4,
          config: JSON.stringify({ origin: site, awaitingReview: pending }),
        },
      ]),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const env = {
    CONSENTUI_REPOSITORY: root,
    CONSENTUI_SITE: site,
    CONSENTUI_AGENT_FILE: info.outputPath("local.agent.json"),
  };
  try {
    await writeFile(
      env.CONSENTUI_AGENT_FILE,
      JSON.stringify({
        base: "http://127.0.0.1:" + server.address().port,
        site,
        project,
        token,
      }),
      { mode: 0o600 },
    );
    const call = async (e = env) =>
      (await mcp(e, [["propose_installation"]]))[0];
    expect((await call()).isError).toBe(true);
    pending = false;
    expect(
      (await call({ ...env, CONSENTUI_SITE: "https://other.example" })).isError,
    ).toBe(true);
    const proposal = await call();
    expect(proposal).toMatchObject({
      reviewRequired: true,
      applied: false,
      publishedRevision: 4,
    });
    expect(proposal.patch).toContain(project);
    expect(JSON.stringify(proposal)).not.toContain(token);
    expect(await readFile(root + "/index.html", "utf8")).toBe(initial);
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["apply", "--check", "-"], {
      cwd: root,
      input: proposal.patch,
    });
    await writeFile(
      root + "/index.html",
      initial.replace("<head>", "<head class='new'>"),
    );
    expect(() =>
      execFileSync("git", ["apply", "--check", "-"], {
        cwd: root,
        input: proposal.patch,
        stdio: "pipe",
      }),
    ).toThrow();
    await writeFile(root + "/index.html", initial);
    execFileSync("git", ["apply", "-"], { cwd: root, input: proposal.patch });
    expect(await readFile(root + "/index.html", "utf8")).toContain(project);
    expect((await call()).patch).toBeNull();
    const manual = proposeInstallation(
      {
        report: { framework: "HTML", entry: "index.html", installs: 0 },
        entrySource: "<head>\nPRIVATE-MARKER\n</head>",
      },
      { script: "<script></script>" },
    );
    expect(manual.patch).toBeNull();
    expect(JSON.stringify(manual)).not.toContain("PRIVATE-MARKER");
  } finally {
    server.close();
  }
});

test("regression gate distinguishes complete checks, changed vendors, missing checks and source issues", () => {
  const source = { entry: "index.html", installs: 1, omitted: 0, findings: [] };
  const audit = {
    mode: "audit",
    origin: "https://store.example",
    pages: [
      {
        path: "/",
        banner: true,
        results: ["initial", "accept", "withdraw", "reject"].map(
          (scenario) => ({ scenario, complete: true }),
        ),
      },
    ],
    suggestions: { vendors: [{ name: "PostHog" }] },
  };
  expect(regression(source, audit, audit).state).toBe("pass");
  expect(
    regression(source, audit, { ...audit, suggestions: { vendors: [] } }).added,
  ).toEqual(["PostHog"]);
  expect(
    regression(
      { ...source, installs: 2 },
      { ...audit, review: true, pages: [] },
      audit,
    ).flags,
  ).toEqual([
    "duplicate_install",
    "incomplete_browser_coverage",
    "browser_review",
  ]);
});

test("MCP combines an isolated staging check with an operator-selected source review", async ({}, info) => {
  test.setTimeout(90000);
  const root = info.outputPath("project");
  await mkdir(root, { recursive: true });
  await writeFile(
    root + "/index.html",
    "<html><head></head><body></body></html>",
  );
  await writeFile(
    root + "/tracking.js",
    '<script src="https://www.google-analytics.com/analytics.js?PRIVATE-MARKER" type="text/plain" data-consent="marketing"></script>',
  );
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<html><body>PRIVATE-MARKER</body></html>");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const [review] = await mcp(
      {
        CONSENTUI_REPOSITORY: root,
        CONSENTUI_REVIEW_FILES: '["tracking.js"]',
        CONSENTUI_SITE:
          "http://127.0.0.1:" + server.address().port + "/PRIVATE-MARKER",
        CONSENTUI_OBSERVATION_MS: "250",
      },
      [["check_consent_regression"]],
    );
    expect(review.state).toBe("review");
    expect(review.flags).toEqual(
      expect.arrayContaining([
        "missing_install",
        "check_tracker_gates",
        "incomplete_browser_coverage",
      ]),
    );
    expect(review.source.findings).toEqual([
      {
        file: "tracking.js",
        line: 1,
        vendor: "Google Analytics",
        check: "review_gate_purpose",
      },
    ]);
    expect(review.added).toBeNull();
  } finally {
    server.close();
  }
});
