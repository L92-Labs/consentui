import { test, expect } from "@playwright/test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const project = "00000000-0000-0000-0000-000000000000";
test("setup prints a connected snippet and refuses invalid input", () => {
  const result = execFileSync(
    "node",
    ["tools/init.mjs", "--project", project],
    { encoding: "utf8" },
  );
  expect(result).toContain('data-project="' + project + '"');
  const version = JSON.parse(readFileSync("package.json","utf8")).version;
  const channel = version.includes("-alpha.") ? "alpha" : "beta";
  expect(result).toContain(`https://consentui-${channel}.loiu92.workers.dev/consent.js`);
  expect(
    spawnSync("node", ["tools/init.mjs", "--project", "</script>"]).status,
  ).not.toBe(0);
});
test("setup does not overwrite an existing output", () => {
  const dir = mkdtempSync(join(tmpdir(), "consentui-"));
  try {
    const file = join(dir, "snippet.html");
    execFileSync("node", [
      "tools/init.mjs",
      "--project",
      project,
      "--output",
      file,
    ]);
    const original = readFileSync(file, "utf8");
    expect(
      spawnSync("node", [
        "tools/init.mjs",
        "--project",
        project,
        "--output",
        file,
      ]).status,
    ).not.toBe(0);
    expect(readFileSync(file, "utf8")).toBe(original);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
