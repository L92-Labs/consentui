import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync, statSync } from "node:fs";
import { audit } from "../tools/audit.mjs";
import { monitor } from "../tools/monitor.mjs";
import { monitorEvidence } from "../tools/scan-evidence.mjs";

test("approved inventory suggests a theme and isolates the PNG from uploaded evidence", async ({}, info) => {
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(
      '<meta name="theme-color" content="#144336"><div class="consentui"><dialog open>Example notice</dialog></div>',
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const bannerFile = info.outputPath("notice.png");
  try {
    const report = await audit("http://127.0.0.1:" + server.address().port, {
      inventory: true,
      observationMs: 350,
      bannerFile,
    });
    expect(report.suggestions.accent).toBe("#144336");
    expect(readFileSync(bannerFile).subarray(1, 4).toString()).toBe("PNG");
    expect(statSync(bannerFile).mode & 0o077).toBe(0);
    const evidence = JSON.stringify(monitorEvidence(report));
    expect(evidence).not.toContain("notice.png");
    expect(evidence).not.toContain("#144336");
  } finally {
    server.close();
  }
});
test("alert retries record delivery metadata without endpoint details", async () => {
  let attempts = 0;
  const result = await monitor(
    {
      CONSENTUI_BASE: "https://dashboard.example",
      CONSENTUI_SITE: "https://acme.example",
      CONSENTUI_ALERT_WEBHOOK: "https://alerts.example/private-path",
      CONSENTUI_ALERT_RETRIES: "2",
    },
    async () => ({ unavailable: true }),
    async (url) => {
      if (url.hostname === "alerts.example")
        return new Response(null, { status: ++attempts === 1 ? 503 : 204 });
      return new Response(null, { status: 503 });
    },
  );
  expect(result.deliveries.map(({ attempt, sent }) => [attempt, sent])).toEqual(
    [
      [1, false],
      [2, true],
    ],
  );
  expect(JSON.stringify(result)).not.toContain("private-path");
});
