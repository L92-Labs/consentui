import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { identify } from "../tools/audit.mjs";

test("scanner and MCP flag pre-consent analytics storage on a local fixture", async () => {
  test.setTimeout(60000);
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
    env: { ...process.env, CONSENTUI_SITE: site },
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
    expect(results[1].tools).toHaveLength(8);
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
