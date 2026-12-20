import { test, expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { insightsData } from "../server/insights.mjs";
import { local } from "../server/local.mjs";

const key = () => randomBytes(32).toString("hex");
const day = 86400000;
const date = (age) =>
  new Date(Date.now() - age * day).toISOString().slice(0, 10);
const start = async (server) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return "http://127.0.0.1:" + server.address().port;
};

test("migration dates only new publications and weekly trends stay independent and scoped", async () => {
  const sql = new DatabaseSync(":memory:");
  try {
    const migrate = (name) =>
      sql.exec(readFileSync("server/" + name + ".sql", "utf8"));
    migrate("schema");
    migrate("upgrade-13");
    sql.exec(
      `INSERT INTO projects VALUES ('a','owner',1,'{}'),('b','other',1,'{}')`,
    );
    migrate("metrics17");
    migrate("metrics17");
    sql.exec(`UPDATE projects SET revision=2 WHERE id='a';
      INSERT INTO variant_counts VALUES ('a',2,'panel',10,8,3,5), ('b',1,'bar',20,1,0,1)`);
    const insert = sql.prepare(
      "INSERT INTO receipts(project,payload,signature,created) VALUES(?,?,'private',?)",
    );
    for (const age of [0, 1, 8, 15])
      for (let i = 0; i < 10; i++) {
        insert.run(
          "a",
          JSON.stringify({
            revision: 2,
            choice: { analytics: i < age },
            locale: "fr",
            market: "FR",
            device: i < 9 ? "Mobile" : "Desktop",
            decisionId: "private",
          }),
          Date.now() - age * day,
        );
      }
    const { history, groups } = await insightsData(
      (q, ...args) => ({
        all: () => ({ results: sql.prepare(q).all(...args) }),
      }),
      "owner",
    );
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      published: date(0),
      variants: [{ variant: "panel", granted: 3, refused: 5 }],
    });
    expect(history[1].published).toBeNull();
    for (const dimension of ["Language", "Country"])
      expect(groups.find((g) => g.dimension === dimension)).toMatchObject({
        total: 40,
        weeks: { prior: 10, recent: 10, priorGrants: 8, recentGrants: 1 },
      });
    expect(groups.filter((g) => g.weeks)).toHaveLength(2);
    expect(JSON.stringify({ history, groups })).not.toMatch(/private|bar/);
    sql.exec("DELETE FROM projects WHERE id='a'");
    for (const table of ["revision_dates", "variant_counts"])
      expect(
        sql.prepare("SELECT * FROM " + table + " WHERE project='a'").all(),
      ).toHaveLength(0);
  } finally {
    sql.close();
  }
});

test("funnel consent, first answers, legacy counts, validation and publication reset", async ({
  page,
  request,
}) => {
  const owner = key(),
    headers = { Authorization: "Bearer " + owner };
  const server = local({
    DB_PATH: ":memory:",
    WORKSPACE_KEY: owner,
    SIGNING_KEY: key(),
  });
  const base = await start(server);
  let id;
  const site = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(
      `<script defer src="${base}/consent.js" data-project="${id}"></script>`,
    );
  });
  const origin = await start(site);
  try {
    const data = {
      name: "Acme",
      origin,
      privacyUrl: origin + "/policy",
      vendors: "Metrics",
      locale: "en",
      theme: "auto",
      position: "left",
      purposes: ["analytics"],
      expiresInDays: 30,
      experiment: true,
    };
    const projects = base + "/api/projects";
    id = (await (await request.post(projects, { headers, data })).json()).id;
    const url = base + "/api/public/" + id;
    const policy = async () =>
      (await (await request.get(url, { headers: { Origin: origin } })).json())
        .policyVersion;
    const send = (data) =>
      request.post(url, { headers: { Origin: origin }, data });
    const read = async () =>
      (await (await request.get(base + "/api/insights", { headers })).json())
        .history[0];
    const publish = async (revision, experiment = true) =>
      expect(
        (
          await request.put(projects + "/" + id, {
            headers,
            data: { ...data, experiment, revision, reportFunnel: true },
          })
        ).ok(),
      ).toBeTruthy();
    const signals = [];
    page.on("request", (r) => {
      if (
        r.url() === url &&
        r.method() === "POST" &&
        r.postDataJSON().noticeEvent
      )
        signals.push(r.postDataJSON());
    });
    await page.goto(origin);
    await expect(
      page.getByRole("button", { name: "Reject all" }),
    ).toBeVisible();
    expect(signals).toHaveLength(0);
    expect(
      (
        await send({
          policyVersion: await policy(),
          variant: "bar",
          noticeEvent: "shown",
        })
      ).status(),
    ).toBe(400);
    await publish(1);
    const policyVersion = await policy();
    await page.reload();
    await page.getByRole("button", { name: "Reject all" }).click();
    await expect
      .poll(read)
      .toMatchObject({
        shown: 1,
        answered: 1,
        variants: [{ shown: 1, answered: 1, granted: 0, refused: 1 }],
      });
    const variant = signals[0].variant;
    expect(["panel", "bar"]).toContain(variant);
    expect(signals).toEqual([
      { policyVersion, variant, noticeEvent: "shown" },
      { policyVersion, variant, noticeEvent: "answered", answer: "refused" },
    ]);
    await page.reload();
    await page.waitForFunction(
      async () => !!(await window.ConsentUI?.ready)?.hasChoice(),
    );
    expect(signals).toHaveLength(2);
    for (const body of [
      { variant: "other", noticeEvent: "shown" },
      { variant, noticeEvent: "answered" },
      { variant, noticeEvent: "shown", answer: "refused" },
    ])
      expect((await send({ policyVersion, ...body })).status()).toBe(400);
    for (const body of [
      { noticeEvent: "shown" },
      { noticeEvent: "shown", variant },
      { noticeEvent: "answered", variant, answer: "granted" },
    ])
      expect((await send({ policyVersion, ...body })).ok()).toBeTruthy();
    expect(await read()).toMatchObject({
      shown: 3,
      answered: 2,
      variants: [{ shown: 2, answered: 2, granted: 1, refused: 1 }],
    });
    await publish(2, false);
    expect(
      (await send({ policyVersion, variant, noticeEvent: "shown" })).status(),
    ).toBe(409);
    expect(
      (
        await send({
          policyVersion: await policy(),
          variant,
          noticeEvent: "shown",
        })
      ).status(),
    ).toBe(400);
    expect(await read()).toMatchObject({
      shown: null,
      answered: null,
      variants: [],
    });
  } finally {
    site.close();
    server.close();
  }
});

test("report compares complete windows and withholds unreliable answer intervals", async ({
  page,
}) => {
  const server = local({
    DB_PATH: ":memory:",
    WORKSPACE_KEY: key(),
    SIGNING_KEY: key(),
  });
  try {
    await page.goto((await start(server)) + "/insights.css");
    const history = [
      [200, 200],
      [200, 10],
      [200, 400],
      [200, 201],
    ].map(([a, b], i) => ({
      project: "p",
      revision: 4 - i,
      published: date([8, 16, 21, 25][i]),
      variants: [
        { variant: "panel", shown: a, answered: 100, granted: 60, refused: 40 },
        {
          variant: "bar",
          shown: b,
          answered: [120, 8, 200, 202][i],
          granted: 5,
          refused: [115, 3, 195, 197][i],
        },
      ],
    }));
    const groups = [1, 8, 11].map((age) => ({
      project: "p",
      revision: age === 11 ? 3 : 4,
      dimension: "day",
      label: date(age),
      total: age === 8 ? 999 : 41,
      granted: 20,
    }));
    await page.evaluate(
      async (details) => {
        const { insights } = await import("/insights.js");
        const root = document.createElement("div");
        document.body.replaceChildren(root);
        await insights(root, {
          projects: [
            {
              id: "p",
              revision: 4,
              config: { name: "Test", purposes: ["analytics"], rules: [] },
            },
          ],
          rows: [],
          api: async () => details,
        });
      },
      { history, groups },
    );
    await expect(page.getByText(/bar minus panel \+10.0 pp/)).toContainText(
      "95% confidence interval",
    );
    const after = page.getByRole("row").filter({ hasText: "After · v4" });
    await expect(after).toContainText("41");
    await expect(after).not.toContainText("999");
    for (const [v, text] of [
      ["3", "Waiting for each layout"],
      ["2", "Uneven display split"],
      ["1", "Inconsistent event counts"],
    ]) {
      await page.getByLabel("Analytics revision").selectOption(v);
      await expect(page.getByText(text, { exact: false })).toBeVisible();
      await expect(page.getByText(/95% confidence/)).toHaveCount(0);
    }
  } finally {
    server.close();
  }
});
