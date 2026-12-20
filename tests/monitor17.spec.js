import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  utimesSync,
  readdirSync,
  statSync,
} from "node:fs";
import { monitor } from "../tools/monitor.mjs";
import { dialogQA } from "../tools/evidence17.mjs";
import { scenarios, summary } from "../server/monitor.mjs";

const settings = {
  CONSENTUI_BASE: "https://service.example",
  CONSENTUI_SITE: "https://example.test/private",
  CONSENTUI_MONITOR_KEY: "private-token",
  CONSENTUI_PROJECT: "11111111-1111-1111-1111-111111111111",
};
const rows = scenarios.map((scenario) => ({
  scenario,
  complete: true,
  matches: [],
  proxyIndicators: [],
}));
const qa = { accessible: true, equalProminence: false };
test("only validated dialog flags reach uploads and only counts survive history", async () => {
  let body;
  const result = await monitor(
    settings,
    async () => ({
      pages: [
        {
          banner: true,
          path: "private",
          results: [
            { ...rows[0], dialogQA: { ...qa, html: "private" } },
            ...rows.slice(1),
          ],
        },
      ],
    }),
    async (url, options) => {
      if (url.pathname.startsWith("/api/monitor/")) body = options.body;
      return new Response(null, { status: 201 });
    },
  );
  expect(body).not.toContain("private");
  expect(result.report).toMatchObject({
    state: "review",
    dialogQA: { checked: 1, accessibilityFailures: 0, prominenceFailures: 1 },
  });
  const input = JSON.parse(body);
  expect(summary(input)).toEqual(result.report);
  input.pageReports[0].dialogQA.accessible = "private";
  expect(summary(input)).toBeNull();
});
test("email relay, Slack and webhook retry independently without exposing endpoints", async () => {
  const calls = new Map();
  const result = await monitor(
    {
      ...settings,
      CONSENTUI_EMAIL_TO: "private@example.test",
      CONSENTUI_EMAIL_WEBHOOK: "https://mail.example/private",
      CONSENTUI_EMAIL_SECRET: "x".repeat(32),
      CONSENTUI_ALERT_WEBHOOK: "https://alerts.example/private",
      CONSENTUI_SLACK_WEBHOOK: "https://hooks.slack.com/services/private",
      CONSENTUI_ALERT_RETRIES: "2",
    },
    async () => ({ unavailable: true }),
    async (url, options) => {
      if (url.hostname === "service.example")
        return new Response(null, { status: 503 });
      const list = calls.get(url.hostname) ?? [];
      calls.set(url.hostname, list);
      list.push(options);
      return new Response(null, { status: list.length === 1 ? 503 : 204 });
    },
  );
  expect(calls.size).toBe(3);
  for (const [host, list] of calls) {
    expect(list).toHaveLength(2);
    expect(list[0].redirect).toBe("error");
    if (host === "mail.example")
      expect(list[0].headers["X-ConsentUI-Signature"]).toMatch(/^sha256=/);
    else expect(list[0].body).not.toContain("private");
  }
  expect(result.notifications).toEqual({ email: "sent", slack: "sent" });
  expect(result.notification).toBe("sent");
  expect(JSON.stringify(result)).not.toContain("private");
});
test("ConsentUI naming, keyboard access and visual parity", async ({
  page,
}) => {
  await page.setContent(
    '<style>button{width:100px;height:44px}</style><div class="consentui"><dialog open aria-label="Cookies"><div class="cu-actions"><button>Reject</button><button>Settings</button><button class="cu-accept">Accept</button></div></dialog></div>',
  );
  const dialog = page.locator("dialog");
  expect(await dialogQA(dialog)).toEqual({
    accessible: true,
    equalProminence: true,
  });
  await page
    .locator(".cu-accept")
    .evaluate((button) => (button.style.width = "140px"));
  expect(await dialogQA(dialog)).toEqual(qa);
  await page
    .locator("button")
    .first()
    .evaluate((button) => (button.tabIndex = -1));
  expect((await dialogQA(dialog)).accessible).toBe(false);
  await dialog.evaluate((root) => root.removeAttribute("aria-label"));
  expect((await dialogQA(dialog)).accessible).toBe(false);
});
test("multiple operator pages retain only private local dialog PNGs", async ({}, info) => {
  // Two pages, each with a fresh browser context per consent scenario.
  test.setTimeout(150000);
  const dir = info.outputPath("private");
  mkdirSync(dir, { mode: 0o700 });
  const expired = "consentui-11111111-1111-1111-1111-111111111111-1.png";
  for (const name of [expired, "unrelated.png"]) {
    writeFileSync(dir + "/" + name, "old");
    utimesSync(dir + "/" + name, 1, 1);
  }
  const server = createServer((req, res) => {
    if (req.url === "/sdk.js") {
      res.setHeader("Content-Type", "text/javascript");
      return res.end(readFileSync("dist/index.js"));
    }
    res.setHeader("Content-Type", "text/html");
    res.end(`<style>button{width:120px;height:44px} ${req.url === "/second" ? ".cu-actions button:first-child{opacity:.4}" : ""}</style><body><script type="module">
    import {mountConsent} from "/sdk.js";
    mountConsent({privacyUrl:"/privacy",policyVersion:"1",vendors:"",purposes:["analytics"],onChange() {}});
    </script>`);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const result = await monitor(
      {
        ...settings,
        CONSENTUI_SITE: "http://127.0.0.1:" + server.address().port,
        CONSENTUI_EVIDENCE_DIR: dir,
        CONSENTUI_SCAN_PATHS: '["/second"]',
        CONSENTUI_OBSERVATION_MS: "300",
      },
      undefined,
      async () => new Response(null, { status: 201 }),
    );
    expect(result.report.dialogQA).toEqual({
      checked: 2,
      accessibilityFailures: 0,
      prominenceFailures: 1,
    });
    const files = readdirSync(dir);
    expect(files).toContain("unrelated.png");
    expect(files).not.toContain(expired);
    expect(files).toHaveLength(3);
    for (const name of files.filter((n) => n.startsWith("consentui-"))) {
      expect(statSync(dir + "/" + name).mode & 0o077).toBe(0);
      expect(
        readFileSync(dir + "/" + name)
          .subarray(1, 4)
          .toString(),
      ).toBe("PNG");
      expect(JSON.stringify(result)).not.toContain(name);
    }
  } finally {
    server.close();
  }
});
test("historical JSON exports use current revision and retained reports", async ({
  page,
}) => {
  await page.setContent(
    '<p id="monitorState"></p><div id="health"></div><div id="runs"></div><pre id="command"></pre>',
  );
  const url =
    "data:text/javascript;base64," +
    readFileSync("public/monitor.js").toString("base64");
  await page.evaluate(async (url) => {
    const { renderChecks } = await import(url);
    renderChecks(
      {
        invalid: 0,
        audits: [1, 2].map((created) => ({
          created,
          state: "unavailable",
          checks: [],
          private: "omit",
        })),
      },
      { revision: 4, config: {} },
    );
  }, url);
  for (const [label, count] of [
    ["Download history", 2],
    ["Download report", 1],
  ]) {
    if (count === 1)
      await page.locator("details").last().locator("summary").click();
    const pending = page.waitForEvent("download");
    await page.getByRole("button", { name: new RegExp(label) }).click();
    const output = JSON.parse(
      readFileSync(await (await pending).path(), "utf8"),
    );
    expect(output.revision).toBe(4);
    expect(output.reports).toHaveLength(count);
    expect(JSON.stringify(output)).not.toContain("omit");
  }
});
