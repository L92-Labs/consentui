import { test, expect } from "@playwright/test";
import { local } from "../server/local.mjs";
import { billing } from "../server/billing.mjs";
import { createHash, randomUUID, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const key = () => randomBytes(32).toString("hex");
test("Agency checkout uses the operator product and prevents duplicate subscriptions", async () => {
  const env = {
    POLAR_PRODUCT_ID: "pro",
    POLAR_AGENCY_PRODUCT_ID: "studio",
    POLAR_TOKEN: "sandbox",
  };
  let active = false;
  const call = (action) =>
    billing(
      env,
      "agency-account",
      action,
      "http://localhost",
      async (url, init) => {
        if (url.endsWith("/state"))
          return Response.json({
            active_subscriptions: active ? [{ product_id: "studio" }] : [],
          });
        expect(JSON.parse(init.body)).toMatchObject({
          products: ["studio"],
          external_customer_id: "agency-account",
        });
        return Response.json({ url: "https://sandbox.polar.sh/checkout/test" });
      },
    );
  expect(await call(false)).toMatchObject({
    agencyAvailable: true,
    portfolio: false,
  });
  expect((await call("agency")).url).toContain("sandbox.polar.sh");
  active = true;
  expect(await call(false)).toMatchObject({
    plan: "Agency sandbox",
    portfolio: true,
  });
  await expect(call(true)).rejects.toMatchObject({ status: 409 });
  await expect(call("agency")).rejects.toMatchObject({ status: 409 });
});
test("Client portfolio respects grant boundaries and exports only the chosen site", async ({
  request,
  page,
}) => {
  const dir = mkdtempSync(tmpdir() + "/agency-"),
    DB_PATH = dir + "/workspace.db",
    owner = key(),
    client = key(),
    clientId = randomUUID();
  const server = local({ DB_PATH, WORKSPACE_KEY: owner, SIGNING_KEY: key() });
  const db = new DatabaseSync(DB_PATH);
  try {
    db.prepare("INSERT INTO workspaces VALUES(?,?)").run(
      createHash("sha256").update(client).digest("hex"),
      clientId,
    );
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const base = "http://127.0.0.1:" + server.address().port;
    const call = (token, path, method = "GET", data) =>
      request.fetch(base + "/api/" + path, {
        headers: { Authorization: "Bearer " + token },
        method,
        data,
      });
    const portfolio = async () =>
      (await (await call(owner, "account/portfolio")).json()).workspaces;
    const [me] = await portfolio();
    for (const name of ["Atlas", "Other"]) {
      const origin = "https://" + name.toLowerCase() + ".example";
      const res = await call(client, "projects", "POST", {
        origin,
        name,
        privacyUrl: origin + "/privacy",
        vendors: "Private disclosure",
        locale: "en",
        position: "left",
        theme: "auto",
        purposes: ["analytics"],
        expiresInDays: 60,
      });
      expect(res.ok()).toBeTruthy();
      const { id } = await res.json();
      db.prepare(
        "INSERT INTO receipts(project,payload,signature,created) VALUES(?,?,?,?)",
      ).run(
        id,
        JSON.stringify({ revision: 1, choice: { analytics: true } }),
        "secret-signature",
        Date.now(),
      );
    }
    expect(await portfolio()).toHaveLength(1);
    const grant = await (
      await call(client, "workspace/grants", "POST", {
        kind: "account",
        principal: me.id,
        label: "News group",
        role: "viewer",
      })
    ).json();
    expect((await portfolio())[1].sites[0]).toMatchObject({
      total: 1,
      granted: 1,
    });
    await page.goto(base + "/#agency");
    await page.fill("#token", owner);
    await page.click("#login button");
    await expect(page.locator("#clients")).toContainText("News group");
    await page.getByText("Create report", { exact: true }).click();
    await page.getByLabel("Agency name").fill("Studio & Co");
    await page.getByLabel("Client name").fill("<script>bad()</script>");
    for (const width of [1280, 820, 390, 320]) {
      await page.setViewportSize({ width, height: 840 });
      expect(
        await page
          .locator("#clients")
          .evaluate((e) => e.scrollWidth - e.clientWidth),
        String(width),
      ).toBeLessThanOrEqual(1);
    }
    const pending = page.waitForEvent("download");
    await page.getByText("Download HTML report").click();
    const html = readFileSync(await (await pending).path(), "utf8");
    expect(html).toContain("Studio &amp; Co");
    expect(html).toContain("atlas.example");
    expect(html).not.toMatch(
      /other.example|secret-signature|<script>|Private disclosure|News group/,
    );
    const other = await page.context().newPage();
    await other.goto(base);
    await other.fill("#token", client);
    await other.click("#login button");
    await other.click("#projectsNav");
    await other.click('[data-tab="install"]');
    await other.click("#partnerSetup summary");
    await expect(other.locator("#code")).toBeHidden();
    await other.fill("#partnerVendor", "755");
    await other.fill("#partnerPurposes", "1,3");
    await expect(other.locator("#partnerCode")).toContainText(
      "purposes: [1, 3]",
    );
    await other.fill("#partnerFeatures", "0");
    await expect(other.locator("#partnerCopy")).toBeDisabled();
    await other.click("#partnerSetup summary");
    await expect(other.locator("#code")).toBeVisible();
    await other.close();
    await call(client, "workspace/grants/" + grant.id, "DELETE");
    expect(await portfolio()).toHaveLength(1);
    await page.getByText("Download HTML report").click();
    await expect(page.locator("#clients")).toContainText(
      "Could not verify access",
    );
  } finally {
    server.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("Edition picker fits narrow screens", async ({ page }) => {
  const s = local({
    WORKSPACE_KEY: key(),
    SIGNING_KEY: key(),
    DB_PATH: ":memory:",
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  try {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("http://127.0.0.1:" + s.address().port + "/editions.html");
    await expect(page.locator(".edition-grid section")).toHaveCount(3);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
  } finally {
    s.close();
  }
});
