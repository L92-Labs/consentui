import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { matrix, plan } from "../tools/check-matrix.mjs";

const base = {
  approved: true,
  origin: "https://shop.example",
  paths: ["/book"],
  profiles: ["fr"],
  devices: ["tablet"],
  runner: "paris-1",
  gpc: true,
  revisit: true,
};

test("only explicit approved pages and bounded browser combinations", () => {
  for (const change of [
    { approved: false },
    { paths: ["//foreign.example/"] },
    { paths: ["/?key=1"] },
    { paths: ["/../foo"] },
    { paths: ["/#checkout"] },
    { paths: ["/", "/"] },
    { devices: ["ipad"] },
    { profiles: ["__proto__"] },
    { runner: "../../x" },
    {
      paths: ["/a", "/b", "/c", "/d", "/e"],
      devices: ["desktop", "mobile", "tablet"],
    },
  ])
    expect(() => plan({ ...base, ...change })).toThrow();
  expect(
    plan({
      ...base,
      paths: ["/", "/pay"],
      profiles: ["fr", "tw"],
      devices: ["desktop", "tablet", "mobile"],
    }),
  ).toHaveLength(12);
});

test("tablet replay records changes on reload with minimal evidence", async ({
  playwright,
}) => {
  const sdk = readFileSync("public/index.js");
  const report = await matrix(base, {
    launch: () => playwright.chromium.launch(),
    read: async (url, signal, profile) => {
      if (profile.locale !== "fr-FR" || !profile.gpc) throw Error();
      if (url.pathname === "/index.js")
        return new Response(sdk, {
          headers: { "content-type": "text/javascript" },
        });
      if (url.pathname !== "/book") throw Error();
      return new Response(
        `<meta name="viewport" content="width=device-width"><body>
        <script type="module">
          import { mountConsent } from "/index.js";
          if (innerWidth !== 820 || !navigator.globalPrivacyControl) throw Error();
          window.dataLayer = [["config","PRIVATE_ID"],["consent","default",{ad_storage:"denied"}]];
          fetch("/g/collect?tid=G-SECRET&cid=SECRET").catch(()=>{});
          fetch("https://private.example/path").catch(()=>{});
          mountConsent({onChange(c) { if (c.analytics) localStorage.setItem("_ga", "SECRET"); else localStorage.removeItem("_ga"); }, policyVersion:"1", privacyUrl:"/privacy", purposes:["analytics","marketing"], vendors:"Analytics"});
        </script>`,
        { headers: { "content-type": "text/html" } },
      );
    },
  });
  const [run] = report.runs;
  expect(run.status, JSON.stringify(run.results)).toBe("observed");
  expect(run.results.map((r) => r.scenario)).toEqual([
    "initial",
    "reject",
    "reject-reload",
    "accept",
    "accept-reload",
    "withdraw",
    "withdraw-reload",
    "partial",
    "partial-reload",
  ]);
  const stored = (key) => run.results.find((r) => r.scenario === key).storage;
  expect(stored("reject-reload")).toEqual([]);
  expect(stored("accept-reload")).toEqual(["Google Analytics"]);
  expect(stored("withdraw-reload")).toEqual([]);
  expect(stored("partial-reload")).toEqual(["Google Analytics"]);
  expect(run.results[0].evidence).toEqual({
    commands: ["config", "default"],
    truncated: false,
    unknownHosts: 1,
    firstParty: ["Google measurement"],
  });
  expect(JSON.stringify(report)).not.toMatch(
    /SECRET|PRIVATE_ID|private\.example|\/book|screenshots/,
  );
});

test("unavailable page never counts as observed", async () => {
  const report = await matrix(base, {
    launch: async () => {
      throw Error("PRIVATE");
    },
  });
  expect(report.runs[0].status).toBe("unavailable");
  expect(JSON.stringify(report)).not.toContain("PRIVATE");
});
