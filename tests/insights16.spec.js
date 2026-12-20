import { test, expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { insightsData } from "../server/insights.mjs";
import { local } from "../server/local.mjs";

test("owner aggregates isolate revisions, respect retention window and omit identifiers", async () => {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync("server/schema.sql", "utf8"));
  sql.exec(readFileSync("server/upgrade-13.sql", "utf8"));
  sql.exec(`INSERT INTO projects VALUES ('a','owner',1,'{"experiment":true}'),('b','other',1,'{}');
 UPDATE projects SET revision=2,config='{}' WHERE id='a'; INSERT INTO notice_counts VALUES ('a',2,40,32);`);
  const insert = sql.prepare(
    "INSERT INTO receipts(project,payload,signature,created) VALUES(?,?,'secret',?)",
  );
  for (const [id, revision, age] of [
    ["a", 1, 0],
    ["a", 2, 0],
    ["b", 1, 0],
    ["a", 1, 31],
  ]) {
    insert.run(
      id,
      JSON.stringify({
        id: "private",
        revision,
        choice: { analytics: revision === 1 },
        locale: "fr",
        ...(revision === 1
          ? {
              device: "Tablet",
              market: "FR",
              variant: "bar",
              outcome: "Accepted",
            }
          : { withdrew: true }),
      }),
      Date.now() - age * 86400000,
    );
  }
  const { history, groups } = await insightsData(
    (q, ...args) => ({ all: () => ({ results: sql.prepare(q).all(...args) }) }),
    "owner",
  );
  expect(history.map((h) => h.revision)).toEqual([2, 1]);
  expect(history[0]).toMatchObject({ shown: 40, answered: 32 });
  expect(history[1].shown).toBeNull();
  expect(groups).toHaveLength(7);
  expect(groups.every((g) => g.project === "a" && g.total === 1)).toBeTruthy();
  expect(groups.find((g) => g.dimension === "Design")).toMatchObject({
    label: "bar",
    granted: 1,
    accepted: 1,
  });
  expect(groups.find((g) => g.revision === 2)).toMatchObject({
    withdrawals: 1,
    granted: 0,
  });
  expect(JSON.stringify(groups)).not.toMatch(/secret|private/);
  sql.close();
});

test("policy map, GPC, weekly anomaly and revision selection", async ({
  page,
}) => {
  const key = randomBytes(32).toString("hex");
  const server = local({
    WORKSPACE_KEY: key,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = "http://127.0.0.1:" + server.address().port + "/api/insights";
    expect((await page.request.get(url)).status()).toBe(401);
    const response = await page.request.get(url, {
      headers: { Authorization: "Bearer " + key },
    });
    expect(await response.json()).toEqual({ history: [], groups: [] });
    await page.goto(
      "http://127.0.0.1:" + server.address().port + "/insights.css",
    );
    await page.evaluate(async () => {
      const { insights } = await import("/insights.js");
      const root = document.createElement("div");
      root.id = "insightsBody";
      document.body.replaceChildren(root);
      const project = "p";
      await insights(root, {
        projects: [
          {
            id: project,
            revision: 2,
            config: {
              name: "Test",
              purposes: ["analytics"],
              rules: [{ regions: ["US"], purposes: ["marketing"] }],
            },
          },
        ],
        rows: [],
        api: async () => ({
          history: [
            { project, revision: 2, shown: 40, answered: 32 },
            { project, revision: 1 },
          ],
          groups: [
            {
              project,
              revision: 2,
              dimension: "day",
              label: new Date(Date.now() - 10 * 86400000)
                .toISOString()
                .slice(0, 10),
              total: 20,
              granted: 15,
              accepted: 10,
              withdrawals: 0,
            },
          ],
        }),
      });
    });
    await expect(page.getByText(/80.0% response ratio/)).toBeVisible();
    await expect(page.locator("svg path")).toHaveCount(175);
    await page.getByLabel("Simulate market").selectOption("US-CA");
    await expect(page.getByText("Rule 1 · US fallback")).toBeVisible();
    await page.getByRole("checkbox").check();
    await expect(page.getByText("GPC blocks marketing.")).toBeVisible();
    await page
      .locator("path")
      .filter({ hasText: "FR · France" })
      .dispatchEvent("click");
    await expect(page.getByLabel("Simulate market")).toHaveValue("FR");
    await expect(page.getByText(/Volume anomaly · -100%/)).toBeVisible();
    await page.getByLabel("Analytics revision").selectOption("1");
    await expect(page.getByText(/Coverage · 0\/30/)).toBeVisible();
  } finally {
    server.close();
  }
});
