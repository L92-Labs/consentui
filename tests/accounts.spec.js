import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";
import { billing } from "../server/billing.mjs";

test("signup, session isolation, replay, sign-out, recovery and revocation", async ({
  page,
  context,
  request,
}) => {
  const env = {
    WORKSPACE_KEY: randomBytes(32).toString("hex"),
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  };
  const server = local(env);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = (env.PUBLIC_URL = "http://localhost:" + server.address().port);
    const post = (path, data, key, origin = base) =>
      request.post(base + "/api/auth/" + path, {
        headers: { origin, Authorization: "Bearer " + key },
        data,
      });
    const projects = (key) =>
      request.get(base + "/api/projects", {
        headers: { Authorization: "Bearer " + key },
      });
    expect((await post("start", { action: "signup" })).status()).toBe(403);
    env.PUBLIC_SIGNUP = "true";
    expect(
      (
        await post("start", { action: "signup" }, null, "https://wrong.test")
      ).status(),
    ).toBe(403);
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(base);
    await page.click("#signup");
    await expect(page.locator("#recovery")).toBeVisible();
    const recovery = await page.inputValue("#recovery");
    expect(recovery).toMatch(/^[0-9a-f]{64}$/);
    expect((await projects(recovery)).status()).toBe(401);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    async function signIn(button) {
      const result = page.waitForResponse(
        (r) => r.url().endsWith("/auth/finish"),
        { timeout: 5000 },
      );
      await page.click(button);
      const response = await result;
      expect(response.status()).toBe(200);
      await expect(page.locator("#app")).toBeVisible();
      expect(
        (await post("finish", response.request().postDataJSON())).status(),
      ).toBe(401);
      return (await response.json()).session;
    }
    const session = await signIn("#finish");
    expect((await post("start", { action: "attach" }, session)).status()).toBe(
      401,
    );
    expect((await post("revoke", {}, session)).status()).toBe(401);
    for (const [name, value] of Object.entries({
      name: "Shop",
      origin: "https://shop.test",
      privacyUrl: "https://shop.test/privacy",
      vendors: "No third parties",
    }))
      await page.locator("[name=" + name + "]").fill(value);
    await page.click("#save");
    await expect(page.locator("#code")).toContainText("consent.js");
    expect(await (await projects(env.WORKSPACE_KEY)).json()).toHaveLength(0);
    expect(await (await projects(recovery)).json()).toHaveLength(1);
    await page.click("#logout");
    await expect(page.locator("#signin")).toBeVisible();
    expect((await projects(session)).status()).toBe(401);
    const next = await signIn("#signin");
    await expect(page.locator("#projectTitle")).toHaveText("Shop");
    expect((await post("revoke", {}, recovery)).ok()).toBe(true);
    expect((await projects(next)).status()).toBe(401);
    await page.reload();
    await page.fill("#token", recovery);
    await page.click("#login button");
    await page.click("#attach");
    await expect(page.locator("#status")).toContainText("Passkey added");
    await page.click("#logout");
    await signIn("#signin");
  } finally {
    server.close();
  }
});

test("production checkout and portal validate merchant, customer, subscription and destination", async () => {
  const env = {
    POLAR_MODE: "production",
    POLAR_PRODUCT_ID: "p",
    POLAR_ORGANIZATION_ID: "org",
    POLAR_TOKEN: "test",
    PUBLIC_URL: "https://console.test",
  };
  const product = {
    id: "p",
    organization_id: "org",
    is_recurring: true,
    is_archived: false,
  };
  let state = null,
    target = "https://polar.sh/checkout/test";
  const mock = async (url, init) => {
    expect(url.startsWith("https://api.polar.sh/v1/")).toBeTruthy();
    expect(init.redirect).toBe("error");
    if (url.endsWith("/products/p")) return Response.json(product);
    if (url.endsWith("/customers/external/w/state"))
      return state ? Response.json(state) : new Response(null, { status: 404 });
    expect(JSON.parse(init.body).external_customer_id).toBe("w");
    if (url.endsWith("/customer-sessions/"))
      return Response.json({
        customer_portal_url: "https://polar.sh/portal/test",
      });
    expect(url.endsWith("/checkouts/")).toBeTruthy();
    return Response.json({ url: target });
  };
  const call = (action) => billing(env, "w", action, env.PUBLIC_URL, mock);
  expect((await call(true)).url).toBe(target);
  target = "https://polar.sh.example.com/";
  await expect(call(true)).rejects.toThrow();
  state = {
    organization_id: "org",
    external_id: "w",
    active_subscriptions: [{ product_id: "p" }],
  };
  expect((await call(false)).plan).toBe("Pro");
  await expect(call(true)).rejects.toMatchObject({ status: 409 });
  expect((await call("portal")).url).toContain("/portal/");
  state.external_id = "other";
  await expect(call("portal")).rejects.toThrow();
  product.organization_id = "other";
  await expect(call(true)).rejects.toThrow("Invalid subscription product");
});

test("v0.9 upgrade preserves workspaces and deletion ends all access", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { readFileSync } = await import("node:fs");
  const db = new DatabaseSync(":memory:");
  try {
    const migrate = (name) =>
      db.exec(readFileSync("server/" + name + ".sql", "utf8"));
    migrate("schema");
    migrate("upgrade-09");
    db.exec("INSERT INTO workspaces VALUES ('hash','w')");
    migrate("upgrade-10");
    migrate("upgrade-10");
    db.exec(
      "INSERT INTO passkeys VALUES('id','w','example.com','pub',0,NULL);INSERT INTO sessions VALUES('digest','id',1,'origin');INSERT INTO challenges VALUES('c','attach','origin','w',NULL,1);DELETE FROM workspaces WHERE id='w'",
    );
    for (const table of ["passkeys", "sessions", "challenges"])
      expect(db.prepare("SELECT COUNT(*) n FROM " + table).get().n).toBe(0);
    expect(() =>
      db.exec(
        "INSERT INTO passkeys VALUES('id','w','example.com','pub',0,NULL)",
      ),
    ).toThrow();
  } finally {
    db.close();
  }
});

test("failed enrollment clears backup and redirects users to recovery", async ({
  page,
}) => {
  const env = {
    WORKSPACE_KEY: randomBytes(32).toString("hex"),
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
    PUBLIC_SIGNUP: "true",
  };
  const server = local(env);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = (env.PUBLIC_URL = "http://localhost:" + server.address().port);
    await page.addInitScript(() =>
      Object.defineProperty(navigator.credentials, "create", {
        value: async () => {
          throw new Error("cancelled");
        },
      }),
    );
    await page.goto(base);
    await page.click("#signup");
    await expect(page.locator("#recovery")).toBeVisible();
    const old = await page.inputValue("#recovery");
    await page.click("#finish");
    await expect(page.locator("#recovery")).toHaveValue("");
    await expect(page.locator("#status")).toContainText("saved key");
    await page.click("#signup");
    await expect(page.locator("#recovery")).toBeVisible();
    expect(await page.inputValue("#recovery")).not.toBe(old);
  } finally {
    server.close();
  }
});
