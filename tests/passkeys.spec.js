import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { local } from "../server/local.mjs";

test("Upgrade preserves old passkeys and never invents usage dates", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const schema = (name) =>
      db.exec(readFileSync("server/" + name + ".sql", "utf8"));
    for (const name of [
      "schema",
      "upgrade-09",
      "upgrade-10",
      "upgrade-11",
      "upgrade-12",
    ])
      schema(name);
    db.exec(
      "INSERT INTO workspaces VALUES('hash','w'); INSERT INTO passkeys VALUES('a','w','localhost','public',9,NULL)",
    );
    schema("upgrade-passkeys");
    schema("upgrade-passkeys");
    expect(
      db.prepare("SELECT label,created,last_used FROM passkey_details").get(),
    ).toEqual({ label: "Passkey", created: null, last_used: null });
    db.exec("DELETE FROM passkeys WHERE id='a'");
    expect(db.prepare("SELECT count(*) n FROM passkey_details").get().n).toBe(
      0,
    );
  } finally {
    db.close();
  }
});

test("Owner manages two authenticators, only removed sessions end", async ({
  page,
  context,
  request,
}) => {
  const generate = () => randomBytes(32).toString("hex");
  const env = {
    WORKSPACE_KEY: generate(),
    SIGNING_KEY: generate(),
    DB_PATH: ":memory:",
    PUBLIC_SIGNUP: "true",
  };
  const server = local(env);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = (env.PUBLIC_URL = "http://localhost:" + server.address().port);
    const call = (token, path = "passkeys", method = "GET", data, extra = {}) =>
      request.fetch(base + "/api/auth/" + path, {
        method,
        headers: { authorization: "Bearer " + token, origin: base, ...extra },
        data,
      });
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const add = () =>
      cdp.send("WebAuthn.addVirtualAuthenticator", {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      });
    const first = await add();
    await page.goto(base);
    const use = (action, token, recovery) =>
      page.evaluate(
        async ({ action, token, recovery }) => {
          const { passkey } = await import("/access.js");
          let saved;
          const api = async (path, method, body) => {
            const r = await fetch("/api/" + path, {
              method,
              headers: {
                "content-type": "application/json",
                ...(token ? { Authorization: "Bearer " + token } : {}),
              },
              body: JSON.stringify({ ...body, recovery }),
            });
            if (!r.ok) throw Error(path + " " + r.status);
            const result = await r.json();
            if (result.recovery) saved = result.recovery;
            return result;
          };
          return { ...(await passkey(api, action)), recovery: saved };
        },
        { action, token, recovery },
      );
    const { session, recovery } = await use("signup");
    const [one] = await (await call(session)).json();
    expect(one).toMatchObject({
      current: true,
      label: "Passkey",
      created: expect.any(Number),
      lastUsed: expect.any(Number),
    });
    expect(Object.keys(one).sort()).toEqual([
      "created",
      "current",
      "id",
      "label",
      "lastUsed",
    ]);
    const path = "passkeys/" + one.id;
    expect(
      (
        await call(session, "passkeys", "GET", undefined, {
          "X-ConsentUI-Workspace": "other",
        })
      ).status(),
    ).toBe(403);
    expect((await call(session, path, "PATCH", { label: "  " })).status()).toBe(
      400,
    );
    expect(
      (
        await call(
          session,
          path,
          "PATCH",
          { label: "Home laptop" },
          { origin: "https://other.test" },
        )
      ).status(),
    ).toBe(403);
    expect(
      (await call(session, path, "PATCH", { label: "Home laptop" })).ok(),
    ).toBeTruthy();
    expect((await call(env.WORKSPACE_KEY, path, "DELETE", {})).status()).toBe(
      404,
    );
    expect(
      (
        await call(env.WORKSPACE_KEY, path, "PATCH", { label: "Other" })
      ).status(),
    ).toBe(404);
    expect(
      (
        await call(session, "start", "POST", {
          action: "attach",
          recovery: env.WORKSPACE_KEY,
        })
      ).status(),
    ).toBe(401);
    await cdp.send("WebAuthn.removeVirtualAuthenticator", first);
    await add();
    const second = await use("attach", session, recovery);
    expect(second.id).toBeTruthy();
    const list = await (await call(recovery)).json();
    expect(list).toHaveLength(2);
    expect(list.find((d) => d.id === one.id).label).toBe("Home laptop");
    expect(list.find((d) => d.id === second.id).lastUsed).toBeNull();
    const login = await use("login");
    expect((await call(session, path, "DELETE", {})).status()).toBe(401);
    expect(
      (
        await call(session, path, "DELETE", { recovery: env.WORKSPACE_KEY })
      ).status(),
    ).toBe(401);
    expect(
      await (await call(session, path, "DELETE", { recovery })).json(),
    ).toEqual({ ok: true, signedOut: true });
    expect((await call(session)).status()).toBe(401);
    const remaining = await (await call(login.session)).json();
    expect(remaining).toMatchObject([
      { current: true, id: second.id, lastUsed: expect.any(Number) },
    ]);
    expect(
      (await call(recovery, "passkeys/" + second.id, "DELETE", {})).ok(),
    ).toBeTruthy();
    expect((await call(login.session)).status()).toBe(401);
    expect(await (await call(recovery)).json()).toEqual([]);
  } finally {
    server.close();
  }
});
