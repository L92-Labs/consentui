import { test, expect } from "@playwright/test";
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { drill } from "../tools/restore-drill.mjs";
import { measure, prepare } from "../tools/release-sdk.mjs";
import { probe } from "../tools/release-health.mjs";

test("a new database and an offline config copy survive backup, restart and receipt verification", async ({}, info) => {
  expect(await drill()).toMatchObject({
    status: "passed",
    mode: "synthetic",
    verifiedSyntheticReceipts: 1,
  });
  const file = info.outputPath("fixture.json");
  const project = {
    name: "Sandbox",
    origin: "https://sandbox.invalid",
    privacyUrl: "https://sandbox.invalid/privacy",
    vendors: "None",
    locale: "auto",
    position: "left",
    theme: "auto",
    purposes: ["analytics"],
    expiresInDays: 30,
  };
  const contents = JSON.stringify({
    format: "consentui-config-1",
    projects: [project, { ...project, name: "Second" }],
  });
  writeFileSync(file, contents);
  expect(await drill(file)).toMatchObject({
    status: "passed",
    mode: "offline-config",
    projects: 2,
  });
  expect(readFileSync(file, "utf8")).toBe(contents);
  writeFileSync(
    file,
    JSON.stringify({
      format: "consentui-config-1",
      projects: [{ name: "No origin" }],
    }),
  );
  await expect(drill(file)).rejects.toThrow("Drill API failed");
});

test("the actual offline package generates a versioned, immutable SDK with integrity hashes", async ({}, info) => {
  test.setTimeout(100000);
  const out = info.outputPath("cdn");
  const { target, version } = prepare(out);
  const manifest = JSON.parse(readFileSync(join(target, "manifest.json")));
  expect(version).toBe(JSON.parse(readFileSync("package.json")).version);
  expect(manifest.version).toBe(version);
  expect(manifest.initialGzip).toBeLessThanOrEqual(21500);
  for (const [name, asset] of Object.entries(manifest.assets)) {
    const bytes = readFileSync(join(target, name));
    expect(asset.integrity).toBe(
      "sha384-" + createHash("sha384").update(bytes).digest("base64"),
    );
    expect(asset.bytes).toBe(bytes.length);
  }
  expect(() => measure("index.js", randomBytes(24000))).toThrow(/budget/);
  writeFileSync(join(target, "index.js"), "changed");
  expect(() => prepare(out)).toThrow(/existing release/);
  expect(readFileSync(join(target, "index.js"), "utf8")).toBe("changed");
});

const env = {
  CONSENTUI_BASE: "https://consent.invalid",
  CONSENTUI_EXPECT_VERSION: "1.7.0",
  CONSENTUI_RELEASE_WEBHOOK: "https://alerts.invalid/token",
};
function fixture(url) {
  if (url.pathname === "/api/health")
    return Response.json({ status: "ready", version: "1.7.0" });
  return new Response(readFileSync("public" + url.pathname), {
    headers: {
      "content-type": url.pathname.endsWith(".css")
        ? "text/css"
        : "text/javascript; charset=utf-8",
      "access-control-allow-origin": "*",
    },
  });
}
test("release probe covers the SDK and sends no alert on success", async () => {
  const calls = [];
  const result = await probe(env, async (url, options) => {
    calls.push([url.hostname, options.redirect]);
    return fixture(url);
  });
  expect(result).toMatchObject({ status: "passed", failed: [] });
  expect(calls).toEqual(Array(7).fill(["consent.invalid", "error"]));
});
test("release probe reports stale versions, bad assets and transport errors without leaking bodies or webhook URLs", async () => {
  const alerts = [];
  const result = await probe(
    { ...env, CONSENTUI_EXPECT_VERSION: "1.7.1" },
    async (url, options) => {
      if (options.method === "POST") {
        alerts.push(options);
        return new Response(null, { status: 204 });
      }
      if (url.pathname === "/client.js")
        return new Response("<html>private</html>");
      if (url.pathname === "/tags.js") throw Error("private");
      if (url.pathname === "/style.css")
        return new Response(".consentui", {
          headers: { "content-type": "text/css" },
        });
      return fixture(url);
    },
  );
  expect(result).toMatchObject({
    status: "failed",
    failed: ["api/health", "client.js", "tags.js", "style.css"],
    alert: "sent",
  });
  expect(alerts).toHaveLength(1);
  expect(alerts[0].redirect).toBe("error");
  expect(alerts[0].body).not.toMatch(/private|token/);
  expect(JSON.parse(alerts[0].body).failed).toEqual(result.failed);
  expect(
    await probe(env, async () => {
      throw Error("Offline");
    }),
  ).toMatchObject({ status: "failed", alert: "failed" });
  await expect(
    probe({ ...env, CONSENTUI_BASE: "http://consent.invalid" }, fixture),
  ).rejects.toThrow();
});
