import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";
import {
  markets,
  regionalDefaults,
  marketFor,
  resolvePolicy,
  translations,
} from "../dist/index.js";
import { DatabaseSync } from "node:sqlite";
import { expireReceipts } from "../server/retention.mjs";
const key = randomBytes(32).toString("hex"),
  env = {
    WORKSPACE_KEY: key,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
    TRUST_REGION_HEADER: "true",
  };
const headers = { Authorization: "Bearer " + key };
let server, base;
test.beforeAll(async () => {
  server = local(env);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server.close());
const origin = "https://example.test",
  prefs = ["analytics", "replay", "marketing"];
const config = {
  name: "Global",
  origin,
  privacyUrl: origin + "/policy",
  vendors: "Sample",
  locale: "en",
  theme: "auto",
  position: "left",
  purposes: prefs,
  expiresInDays: 180,
  rules: regionalDefaults(prefs),
};
test("all market presets resolve exact, country and unknown locations", () => {
  const codes = markets.flatMap((m) => m.regions);
  expect(new Set(codes).size).toBe(75);
  for (const market of markets)
    for (const code of market.regions) {
      expect(marketFor(code.toLowerCase())).toBe(market);
      const result = resolvePolicy(config, code);
      expect(result.locale).toBe(market.locale);
      expect(result.purposes).toEqual(prefs);
      if (result.locale !== "auto")
        expect(translations[result.locale]).toBeDefined();
    }
  expect(resolvePolicy(config, "CA-QC").locale).toBe("fr");
  expect(resolvePolicy(config, "CA-ON").locale).toBe("auto");
  expect(resolvePolicy(config, "US-CA").saleOptOut).toBe(true);
  for (const code of ["", "XX", "US-ZZ", "CA-QC-FOO", "TW!"])
    expect(resolvePolicy(config, code).ruleId).toBeUndefined();
});
test("regional disclosures, GPC, signed evidence and stale-region rejection", async ({
  request,
}) => {
  const data = structuredClone(config);
  const tw = data.rules.find((r) => r.regions.includes("TW"));
  tw.vendors = "本網站使用分析服務";
  tw.privacyUrl = origin + "/tw";
  tw.expiresInDays = 60;
  const url = base + "/api/projects";
  const created = await request.post(url, { headers, data });
  expect(created.status()).toBe(201);
  const { id } = await created.json(),
    pub = base + "/api/public/" + id;
  const h = { origin, "X-ConsentUI-Region": "TW", "Sec-GPC": "1" };
  const read = async (region) =>
    (
      await request.get(pub, {
        headers: { ...h, "X-ConsentUI-Region": region },
      })
    ).json();
  const policy = await read("TW");
  expect(policy).toMatchObject({
    locale: "zh-Hant",
    vendors: tw.vendors,
    privacyUrl: tw.privacyUrl,
    expiresInDays: 60,
    gpcSignal: true,
  });
  expect(policy.rules).toBeUndefined();
  expect((await read("BR")).locale).toBe("pt-BR");
  const decision = {
    policyVersion: policy.policyVersion,
    locale: "zh-Hant",
    choice: {
      analytics: true,
      replay: false,
      marketing: true,
      preferences: false,
    },
    gpc: false,
  };
  expect(
    (await request.post(pub, { headers: h, data: decision })).status(),
  ).toBe(400);
  decision.choice.marketing = false;
  expect(
    (
      await request.post(pub, {
        headers: { ...h, "X-ConsentUI-Region": "BR" },
        data: decision,
      })
    ).status(),
  ).toBe(409);
  const receipt = await request.post(pub, { headers: h, data: decision });
  expect(receipt.status()).toBe(201);
  const signed = JSON.parse((await receipt.json()).payload);
  expect(signed.gpc).toBe(true);
  expect(signed.locale).toBe("zh-Hant");
  expect(signed).not.toHaveProperty("region");
  expect(
    (
      await (await request.get(base + "/api/overview", { headers })).json()
    ).find((r) => r.id === id),
  ).toMatchObject({ granted: 1, total: 1 });
  const draft = url + "/" + id + "/draft",
    payload = {
      revision: 1,
      updated: null,
      config: { ...data, name: "Draft" },
    };
  expect((await request.put(draft, { headers, data: payload })).status()).toBe(
    200,
  );
  expect((await request.put(draft, { headers, data: payload })).status()).toBe(
    409,
  );
  expect((await read("TW")).name).toBe("Global");
  const legacy = await request.post(url, {
    headers,
    data: { ...data, rules: [tw, { ...tw, locale: "ko" }] },
  });
  expect((await legacy.json()).config.rules).toEqual([tw]);
  env.TRUST_REGION_HEADER = "false";
  try {
    expect((await read("TW")).locale).toBe("en");
  } finally {
    env.TRUST_REGION_HEADER = "true";
  }
});
test("per-project retention preserves newer rows and legacy defaults", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE projects (id TEXT,config TEXT);CREATE TABLE receipts(project TEXT,created INTEGER);
 INSERT INTO projects VALUES('a','{"retentionDays":1}'),('b','{}');
 INSERT INTO receipts VALUES('a',0),('a',172800000),('b',0)`);
  db.prepare(expireReceipts).run(172800000);
  expect(db.prepare("SELECT COUNT(*) n FROM receipts").get().n).toBe(2);
  db.close();
});
test("California privacy control withdraws marketing and preserves analytics", async ({
  page,
}) => {
  await page.goto(base);
  await page.evaluate(async () => {
    const { mountConsent } = await import("/index.js");
    window.c = mountConsent({
      privacyUrl: "/p",
      vendors: "Test",
      purposes: ["analytics", "marketing"],
      policyVersion: "1",
      saleOptOut: true,
      onChange() {},
    });
    window.c.acceptAll();
    window.c.open();
  });
  await page.locator(".cu-optout").click();
  expect(await page.evaluate(() => window.c.getChoice())).toMatchObject({
    analytics: true,
    marketing: false,
  });
});
test("wizard, region editor, branding, staging, draft and restoration", async ({
  page,
}) => {
  await page.goto(base);
  await page.fill("#token", key);
  await page.click("#login button");
  await page.click("#new");
  for (const [name, value] of Object.entries({
    name: "Stage",
    origin,
    privacyUrl: origin + "/privacy",
    vendors: "Analytics only",
  }))
    await page.fill("[name=" + name + "]", value);
  await page.selectOption("[name=environment]", "staging");
  await page.locator("#regional summary").first().click();
  await page.click("#allMarkets");
  await page.selectOption("#market", "BR");
  await page.fill("#localText", "Exemplo");
  await page.click("#applyMarket");
  await page.click("#appearance summary");
  await page.selectOption("#layout", "bar");
  await page.click("#preview");
  await expect(page.locator(".consentui")).toHaveAttribute("lang", "pt-BR");
  await expect(page.locator(".consentui")).toHaveAttribute(
    "data-layout",
    "bar",
  );
  await page.getByRole("button", { name: "Recusar tudo" }).click();
  await page.click("#save");
  await page.fill("#tag-ga4", "G-123456");
  await expect(page.locator("#code")).toContainText("G-123456");
  await page.click('[data-tab="settings"]');
  await page.locator("#versions summary").click();
  await page.click("#g-site > summary");
  await page.fill("[name=name]", "Staged change");
  await page.click("#versions > summary");
  await page.click("#saveDraft");
  await expect(page.locator("#status")).toContainText("Draft saved");
  await page.click("#restore");
  page.once("dialog", (d) => d.accept());
  await page.locator("#versionsList button").first().click();
  await expect(page.locator("[name=name]")).toHaveValue("Stage");
});
test("automatic language respects language subtags independently of market", async ({
  page,
}) => {
  await page.goto(base);
  for (const [tag, expected] of Object.entries({
    "pt-PT": "pt-PT",
    "pt-BR": "pt-BR",
    "no-NO": "nb",
    "fr-CA": "fr",
    "zh-SG": "zh-Hans",
    "zh-TW": "zh-Hant",
    "ko-KR": "ko",
    "ja-JP": "ja",
    zz: "en",
  })) {
    expect(
      await page.evaluate(async (tag) => {
        Object.defineProperty(navigator, "languages", {
          value: [tag],
          configurable: true,
        });
        return (await import("/index.js")).resolveLocale("auto");
      }, tag),
    ).toBe(expected);
  }
});
test("upgrade quarantines orphan projects and is repeatable", async ({
  request,
}) => {
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(tmpdir() + "/cu11-"),
    dbPath = dir + "/db";
  const db = new DatabaseSync(dbPath);
  const id = crypto.randomUUID();
  for (const f of ["schema", "upgrade-09", "upgrade-10"])
    db.exec(readFileSync("server/" + f + ".sql", "utf8"));
  db.prepare("INSERT INTO projects VALUES(?,?,1,?)").run(
    id,
    "missing",
    JSON.stringify(config),
  );
  db.close();
  try {
    for (let i = 0; i < 2; i++) {
      const old = local({ ...env, DB_PATH: dbPath });
      await new Promise((r) => old.listen(0, "127.0.0.1", r));
      const host = "http://127.0.0.1:" + old.address().port;
      try {
        expect((await request.get(host + "/api/health")).status()).toBe(200);
        expect(
          (
            await request.get(host + "/api/public/" + id, {
              headers: { origin },
            })
          ).status(),
        ).toBe(404);
      } finally {
        await new Promise((r) => old.close(r));
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("withdrawal starts delivery during a pending grant", async ({ page }) => {
  await page.goto(base);
  const decisions = await page.evaluate(async () => {
    const { connect } = await import("/client.js");
    const posts = [];
    window.fetch = async (_url, init) => {
      if (init.method === "POST") {
        posts.push([JSON.parse(init.body).choice.analytics, init.keepalive]);
        return new Promise(() => {});
      }
      return Response.json({
        policyVersion: "demo",
        locale: "en",
        vendors: "Example",
        privacyUrl: "/policy",
        purposes: ["analytics"],
      });
    };
    const instance = await connect(crypto.randomUUID(), () => {});
    instance.acceptAll();
    instance.rejectAll();
    return posts;
  });
  expect(decisions).toEqual([
    [true, true],
    [false, true],
  ]);
});
test("import scan suggestions locally and exclude unknown vendors", async ({
  page,
}) => {
  await page.goto(base);
  await page.fill("#token", key);
  await page.click("#login button");
  await page.click("#new");
  await page.setInputFiles("#scanner", {
    name: "scan.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        origin,
        suggestions: {
          vendors: [{ name: "Unknown" }, { name: "Microsoft Clarity" }],
          cookies: [{ name: "_clck" }],
        },
      }),
    ),
  });
  await page.click("#useScan");
  await expect(page.locator("[name=vendors]")).toHaveValue(
    "Microsoft Clarity (replay)",
  );
  await expect(page.locator("[name=analytics]")).toBeChecked();
  await expect(page.locator("[name=replay]")).toBeChecked();
});
