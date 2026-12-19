import { test, expect } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { local } from "../server/local.mjs";

test("Recovery sign-in survives refresh without storing the recovery key or extending expiry", async ({
  page,
  context,
  request,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "cu-session-"));
  const key = () => randomBytes(32).toString("hex");
  const env = {
    WORKSPACE_KEY: key(),
    SIGNING_KEY: key(),
    DB_PATH: join(dir, "db"),
  };
  const server = local(env);
  const db = new DatabaseSync(env.DB_PATH);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = (env.PUBLIC_URL = "http://localhost:" + server.address().port);
    const app = page.locator("#app");
    const login = async () => {
      await page.fill("#token", env.WORKSPACE_KEY);
      await page.click("#login button");
      await expect(app).toBeVisible();
    };
    for (let i = 0; i < 6; i++) {
      const origin = "https://studio-" + i + ".example";
      const result = await request.post(base + "/api/projects", {
        headers: { Authorization: "Bearer " + env.WORKSPACE_KEY },
        data: {
          name: "Studio " + i,
          origin,
          privacyUrl: origin + "/privacy",
          vendors: "Analytics only",
          locale: "auto",
          position: "left",
          theme: "auto",
          purposes: ["analytics"],
          expiresInDays: 90,
        },
      });
      expect(result.ok()).toBeTruthy();
    }
    await page.goto(base);
    await login();
    const saved = await page.evaluate(() =>
      JSON.stringify([localStorage, sessionStorage, document.cookie]),
    );
    expect(saved.includes(env.WORKSPACE_KEY)).toBe(false);
    const cookie = (await context.cookies()).find(
      (c) => c.name === "consentui-local",
    );
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe("Strict");
    expect(saved.includes(cookie.value)).toBe(false);
    const handle = await page.evaluate(
      () => JSON.parse(sessionStorage.getItem("consentui-workspace")).handle,
    );
    expect(
      (
        await request.get(base + "/api/projects", {
          headers: { Authorization: "Session " + handle },
        })
      ).status(),
    ).toBe(401);
    expect((await context.request.get(base + "/api/projects")).status()).toBe(
      401,
    );
    const expiry = () =>
      db.prepare("SELECT expires FROM sessions").get()?.expires;
    const first = expiry();
    await page.reload();
    await expect(app).toBeVisible();
    expect(expiry()).toBe(first);
    await page.click("#passkeyNav");
    await expect(page.locator("#passkeyList")).toContainText("No passkeys yet");
    await page.click("#projectsNav");
    await page.click("#chooseSite");
    await page.fill("#projectQuery", "studio-4.example");
    await expect(page.locator("#projects button")).toHaveCount(1);
    const owner = db.prepare("SELECT id FROM workspaces").get().id;
    const team = randomUUID();
    db.prepare("INSERT INTO workspaces VALUES (?,?)").run(key(), team);
    db.prepare(
      "INSERT INTO enterprise_grants VALUES (?,?,'account','Studio',?,'viewer',NULL,'[]')",
    ).run(randomUUID(), team, owner);
    await page.click("#overviewNav");
    await page.locator("#accessPanel > summary").click();
    await page
      .getByText("Organization and publishing controls", { exact: true })
      .click();
    await page
      .locator("#governance select")
      .filter({ has: page.locator('option[value="' + team + '"]') })
      .selectOption(team);
    await page.getByRole("button", { name: "Switch workspace" }).click();
    await expect(page.locator("#plan")).toContainText("VIEWER");
    await expect(page.locator("#projectQuery")).toHaveValue("");
    await page.reload();
    await expect(page.locator("#plan")).toContainText("VIEWER");
    await expect(page.locator("#passkeyNav")).toBeHidden();
    await expect(page.locator("#projectsNav")).toBeHidden();
    await expect(page.locator("#overview")).toContainText("No sites yet");
    await expect(
      page.getByRole("button", { name: "Create a project" }),
    ).toHaveCount(0);
    await expect(page.locator("#upgrade")).toBeHidden();
    await expect(page.locator("#portal")).toBeHidden();
    await page.click("#logout");
    await expect(page.locator("#login")).toBeVisible();
    expect(expiry()).toBeUndefined();
    await login();
    db.exec("UPDATE sessions SET expires=0");
    await page.reload();
    await expect(page.locator("#status")).toContainText("Session ended");
    await expect(app).toBeHidden();
    await login();
    db.prepare("UPDATE workspaces SET key_hash=? WHERE id=?").run(key(), owner);
    await page.reload();
    await expect(page.locator("#status")).toContainText("Session ended");
    await expect(app).toBeHidden();
    expect(expiry()).toBeUndefined();
  } finally {
    db.close();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Choosing the sample after a failed restore forgets the previous workspace", async ({
  page,
}) => {
  const env = {
    WORKSPACE_KEY: randomBytes(32).toString("hex"),
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  };
  const server = local(env);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    env.PUBLIC_URL = "http://localhost:" + server.address().port;
    await page.goto(env.PUBLIC_URL);
    await page.fill("#token", env.WORKSPACE_KEY);
    await page.click("#login button");
    await expect(page.locator("#app")).toBeVisible();
    await page.route(
      "**/api/projects",
      (route) => route.fulfill({ status: 503, json: { error: "Unavailable" } }),
      { times: 1 },
    );
    await page.reload();
    await expect(page.locator("#status")).toContainText("Could not restore");
    await page.click("#sample");
    await expect(page.locator("#app")).toBeVisible();
    await page.reload();
    await expect(page.locator("#login")).toBeVisible();
    await expect(page.locator("#app")).toBeHidden();
    expect(
      await page.evaluate(() => sessionStorage.getItem("consentui-workspace")),
    ).toBeNull();
  } finally {
    server.close();
  }
});
