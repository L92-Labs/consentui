import { test, expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { scanner } from "../server/check-node.mjs";
import { checker } from "../server/check-api.mjs";

test("shared inspector report is opt-in, screenshot-free, expires and opens without a scan", async ({
  page,
  browser,
}, info) => {
  const path = info.outputPath("reports.sqlite");
  const srv = scanner({ CHECK_DB_PATH: path });
  await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + srv.address().port;
  const sql = new DatabaseSync(path);
  const DB = {
    prepare: (q) => ({
      bind: (...args) => ({ run: () => sql.prepare(q).run(...args) }),
    }),
  };
  const origin = "https://shop.example.org";
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const run = (share) =>
    checker(
      new Request(base + "/api/check", {
        method: "POST",
        headers: { origin: base, "content-type": "application/json" },
        body: JSON.stringify({
          url: origin + "/private?key=omit",
          approved: true,
          share,
          runner: "eu",
          journey: true,
        }),
      }),
      { DB },
      {
        reserve: () => true,
        runners: {
          eu: async () => ({
            origin,
            network: { runner: "eu", colo: "DUB" },
            screenshots: { desktop: "PRIVATE" },
            skipped: 0,
            suggestions: { vendors: [], cookies: [] },
            results: [
              "initial",
              "reject",
              "accept",
              "withdraw",
              "partial",
              "mobile",
              "mobile-reject",
              "mobile-accept",
              "mobile-withdraw",
              "mobile-partial",
            ].map((scenario) => ({
              scenario,
              observed: ["initial", "mobile"].includes(scenario),
              requests: [],
              storage: [],
              google: {},
              hits: [],
            })),
          }),
        },
      },
    );
  try {
    expect((await run("yes")).status).toBe(400);
    expect((await (await run(false)).json()).share).toBeUndefined();
    expect(sql.prepare("SELECT count(*) n FROM checker_reports").get().n).toBe(
      0,
    );
    const data = await (await run(true)).json();
    const { id, created, expires } = data.share;
    expect(expires - created).toBe(86400000);
    const endpoint = base + "/api/check/reports/" + id;
    const response = await page.request.get(endpoint);
    expect(response.headers()["cache-control"]).toBe("no-store");
    expect(await response.text()).not.toMatch(
      /PRIVATE|screenshots|private|omit/,
    );
    await page.route(base + "/api/check", async (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: { runners: ["eu"] } });
      expect(route.request().postDataJSON().share).toBe(true);
      await gate;
      await route.fulfill({ json: { ...data, network: undefined } });
    });
    await page.setViewportSize({ width: 390, height: 820 });
    await page.goto(base + "/checker/");
    await page.fill("#scan-url", origin);
    await page.check("#scan-approved");
    await page.check("#scan-share");
    await page.click("#scan-start");
    await expect(page.locator("#scan-progress")).toBeVisible();
    for (const width of [320, 768, 1280]) {
      await page.setViewportSize({ width, height: 760 });
      await expect(page.locator("#scan-cancel")).toBeInViewport();
      expect(
        await page
          .locator("#scan-progress")
          .evaluate((n) => n.scrollWidth <= n.clientWidth),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath("pending-" + width + ".png"),
      });
    }
    release();
    await expect(page).toHaveURL(base + "/checker/" + id);
    await expect(page.locator("#scan-results-title")).toBeFocused();
    await expect(page.locator(".report-strip")).toBeInViewport();
    const other = await browser.newPage({
      viewport: { width: 360, height: 740 },
      colorScheme: "dark",
    });
    let posts = 0;
    other.on("request", (r) => {
      if (r.method() === "POST") posts++;
    });
    await other.goto(page.url());
    await expect(other.locator(".report-strip")).toContainText("2 of 10");
    await expect(other.locator("#scan-origin")).toBeInViewport();
    expect(
      await other.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await other.screenshot({ path: info.outputPath("report.png") });
    sql.prepare("UPDATE checker_reports SET expires=0 WHERE id=?").run(id);
    await other.reload();
    await expect(other.locator("#scan-results")).toContainText("expired");
    expect(posts).toBe(0);
    await other.close();
  } finally {
    release();
    sql.close();
    srv.close();
  }
});
