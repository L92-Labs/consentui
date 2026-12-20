import { test, expect } from "@playwright/test";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { snippetFor, wizard, frameworks } from "../tools/init.mjs";
import { reviewIntegration } from "../tools/repository.mjs";

const project = "00000000-0000-0000-0000-000000000000";
const base = "https://consent.example.org";

test("init keeps the alpha default and adds framework snippets", () => {
  const plain = execFileSync("node", ["tools/init.mjs", "--project", project], { encoding: "utf8" });
  expect(plain).toContain("https://consentui-alpha.loiu92.workers.dev/consent.js");
  const next = execFileSync("node", ["tools/init.mjs", "--project", project, "--framework", "next"], { encoding: "utf8" });
  expect(next).toContain('"use client"');
  expect(next).toContain("consent?.destroy()");
  for (const framework of frameworks) {
    const text = snippetFor(framework, project, base);
    expect(text).toContain(project);
    expect(text).toContain(base);
    expect(reviewIntegration(text).result).not.toBe("review");
  }
  expect(() => snippetFor("next", "</script>", base)).toThrow();
  expect(() => snippetFor("next", project, "http://evil.example")).toThrow();
  expect(() => snippetFor("cobol", project, base)).toThrow();
  expect(spawnSync("node", ["tools/init.mjs", "--wizard"], { stdio: ["pipe", "pipe", "pipe"] }).status).not.toBe(0);
});

test("wizard uses defaults and validates answers", async () => {
  const answers = [project, "", "", ""];
  const result = await wizard(async () => answers.shift(), { base, framework: "Next.js" });
  expect(result).toEqual({ project, base, framework: "next", output: undefined });
  const bad = [project, "", "cobol", ""];
  await expect(wizard(async () => bad.shift(), { base })).rejects.toThrow("Unsupported");
  const insecure = [project, "http://x.test", "", ""];
  await expect(wizard(async () => insecure.shift(), { base })).rejects.toThrow();
});

test("review_integration flags ungated trackers and stays offline", () => {
  const report = reviewIntegration('<script src="https://www.googletagmanager.com/gtag/js"></script><script>gtag("config","G-1")</script>');
  expect(report.result).toBe("review");
  expect(report.findings.map((f) => f.code)).toEqual(expect.arrayContaining(["missing_loader", "ungated_tracker"]));
  expect(reviewIntegration(`<script defer src="http://cdn.test/consent.js" data-project="${project}"></script>`).findings[0].code).toBe("insecure_origin");
  expect(() => reviewIntegration("")).toThrow();
});

test("MCP lists and runs the new offline tools", () => {
  const input = [
    { jsonrpc: "2.0", id: 1, method: "tools/list" },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "integration_snippet", arguments: { project, framework: "vue", base } } },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "review_integration", arguments: { source: "fbq('init','1')" } } },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "review_integration", arguments: { source: "x", path: "/etc/passwd" } } },
  ].map((m) => JSON.stringify(m)).join("\n") + "\n";
  const env = { PATH: process.env.PATH, HOME: process.env.HOME };
  const out = execFileSync("node", ["tools/mcp.mjs"], { input, encoding: "utf8", env }).trim().split("\n").map((l) => JSON.parse(l));
  const names = out[0].result.tools.map((t) => t.name);
  expect(names).toEqual(expect.arrayContaining(["integration_snippet", "review_integration"]));
  expect(JSON.parse(out[1].result.content[0].text).snippet).toContain("onBeforeUnmount");
  expect(JSON.parse(out[2].result.content[0].text).findings.some((f) => f.vendor === "Meta Pixel")).toBe(true);
  expect(out[3].error.code).toBe(-32602);
});

test("VS Code extension manifest and workflow example are safe", () => {
  const manifest = JSON.parse(readFileSync("extensions/vscode/package.json", "utf8"));
  expect(manifest.private).toBe(true);
  expect(manifest.contributes.commands.map((c) => c.command)).toEqual(["consentui.insertSnippet", "consentui.reviewFile"]);
  expect(readFileSync("extensions/vscode/extension.js", "utf8")).not.toMatch(/fetch\(|https?\.request/);
  const workflow = readFileSync("examples/github-actions/consent-regression.yml", "utf8");
  expect(workflow).toContain("contents: read");
  expect(workflow).not.toMatch(/secrets\.|npm publish|wrangler deploy|consentui deploy/);
  expect(workflow).toContain("--compare consent-baseline.json");
});
