import { test, expect } from "@playwright/test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { local } from "../server/local.mjs";

const randomKey = () => randomBytes(32).toString("hex");
const hash = (s) => createHash("sha256").update(s).digest("hex");

test("workspace grants, rotation, subscription guard and erasure", async ({
  request,
}) => {
  const folder = mkdtempSync(join(tmpdir(), "consentui-governance-"));
  const env = {
    DB_PATH: join(folder, "db"),
    WORKSPACE_KEY: randomKey(),
    SIGNING_KEY: randomKey(),
  };
  const server = local(env);
  const sql = new DatabaseSync(env.DB_PATH);
  const fetchOriginal = globalThis.fetch;
  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    env.PUBLIC_URL = "http://localhost:" + server.address().port;
    const call = (token, path, method = "GET", data) =>
      request.fetch(env.PUBLIC_URL + "/api/" + path, {
        method,
        data,
        headers: { Authorization: "Bearer " + token, Origin: env.PUBLIC_URL },
      });
    const owner = randomKey(),
      id = randomUUID(),
      project = randomUUID();
    sql.prepare("INSERT INTO workspaces VALUES(?,?)").run(hash(owner), id);
    sql.prepare("INSERT INTO projects VALUES(?,?,1,'{}')").run(project, id);
    const create = async (role) => {
      const response = await call(owner, "workspace/members", "POST", {
        label: role,
        role,
      });
      expect(response.status()).toBe(201);
      return response.json();
    };
    const viewer = await create("viewer"),
      editor = await create("editor");
    const resource = "projects/" + project;
    expect(await (await call(viewer.key, "workspace")).json()).toEqual({
      role: "viewer",
    });
    expect(await (await call(editor.key, "projects")).json()).toHaveLength(1);
    expect(
      await (await call(env.WORKSPACE_KEY, "projects")).json(),
    ).toHaveLength(0);
    for (const [path, method] of [
      ["workspace/members", "GET"],
      ["workspace", "DELETE"],
      ["billing", "GET"],
      ["billing/portal", "POST"],
      [resource + "/monitor-key", "GET"],
    ])
      expect((await call(editor.key, path, method)).status()).toBe(403);
    expect((await call(editor.key, "auth/revoke", "POST", {})).status()).toBe(
      401,
    );
    expect((await call(viewer.key, resource, "PUT", {})).status()).toBe(403);
    const config = {
      name: "Shop",
      origin: "https://shop.test",
      privacyUrl: "https://shop.test/privacy",
      vendors: "None",
      locale: "auto",
      position: "left",
      theme: "auto",
      purposes: ["analytics"],
      expiresInDays: 90,
    };
    expect(
      (
        await call(editor.key, resource + "/draft", "PUT", {
          revision: 1,
          updated: null,
          config,
        })
      ).ok(),
    ).toBe(true);
    expect(
      (await (await call(viewer.key, resource + "/draft")).json()).config.name,
    ).toBe("Shop");
    expect(
      (await call(viewer.key, resource + "/draft", "DELETE", {})).status(),
    ).toBe(403);
    expect(
      (
        await call(editor.key, resource, "PUT", { ...config, revision: 1 })
      ).ok(),
    ).toBe(true);
    expect(
      (await call(env.WORKSPACE_KEY, resource + "/history")).status(),
    ).toBe(404);
    expect(
      (
        await call(
          env.WORKSPACE_KEY,
          "workspace/members/" + viewer.id,
          "DELETE",
        )
      ).status(),
    ).toBe(404);
    const members = await (await call(owner, "workspace/members")).json();
    expect(members).toHaveLength(2);
    expect(members[0]).not.toHaveProperty("key");
    expect(members[0]).not.toHaveProperty("key_hash");
    expect(
      (await call(owner, "workspace/members/" + viewer.id, "DELETE")).ok(),
    ).toBe(true);
    expect((await call(viewer.key, "projects")).status()).toBe(401);
    sql
      .prepare("UPDATE workspace_members SET expires=0 WHERE id=?")
      .run(editor.id);
    expect((await call(editor.key, "projects")).status()).toBe(401);
    const active = await create("viewer");
    const session = "cu_" + randomKey();
    sql
      .prepare(
        "INSERT INTO passkeys VALUES('pass',?,'localhost','test',0,NULL)",
      )
      .run(id);
    sql
      .prepare("INSERT INTO sessions VALUES(?,'pass',?,?)")
      .run(hash(session), Date.now() + 60000, env.PUBLIC_URL);
    const rotate = "workspace/recovery";
    expect(
      (
        await call(session, rotate + "/prepare", "POST", {
          recovery: randomKey(),
        })
      ).status(),
    ).toBe(401);
    expect(
      (
        await call(env.WORKSPACE_KEY, "workspace", "DELETE", {
          recovery: env.WORKSPACE_KEY,
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await call(env.WORKSPACE_KEY, rotate + "/prepare", "POST", {
          recovery: env.WORKSPACE_KEY,
        })
      ).status(),
    ).toBe(409);
    const { key } = await (
      await call(session, rotate + "/prepare", "POST", { recovery: owner })
    ).json();
    expect((await call(key, "projects")).status()).toBe(401);
    expect(
      (
        await call(session, rotate, "POST", {
          recovery: owner,
          replacement: key,
        })
      ).ok(),
    ).toBe(true);
    for (const revoked of [session, owner, active.key])
      expect((await call(revoked, "projects")).status()).toBe(401);
    expect((await call(key, "projects")).ok()).toBe(true);
    env.POLAR_TOKEN = "test";
    env.POLAR_PRODUCT_ID = "product";
    globalThis.fetch = async () =>
      Response.json({ active_subscriptions: [{ product_id: "product" }] });
    expect(
      (await call(key, "workspace", "DELETE", { recovery: key })).status(),
    ).toBe(409);
    globalThis.fetch = async () => new Response(null, { status: 503 });
    expect(
      (await call(key, "workspace", "DELETE", { recovery: key })).ok(),
    ).toBe(false);
    globalThis.fetch = async () => new Response(null, { status: 404 });
    sql
      .prepare(
        "INSERT INTO receipts(project,payload,signature,created) VALUES(?,'{}','s',1)",
      )
      .run(project);
    sql
      .prepare(
        "INSERT INTO audits(project,revision,created,report) VALUES(?,1,1,'{}')",
      )
      .run(project);
    sql
      .prepare("INSERT OR REPLACE INTO drafts VALUES(?,1,'{}',1)")
      .run(project);
    expect(
      (await call(key, "workspace", "DELETE", { recovery: key })).ok(),
    ).toBe(true);
    for (const table of [
      "projects",
      "receipts",
      "audits",
      "history",
      "drafts",
      "workspace_members",
      "passkeys",
      "sessions",
      "challenges",
    ])
      expect(sql.prepare("SELECT COUNT(*) AS n FROM " + table).get().n).toBe(0);
    expect((await call(key, "projects")).status()).toBe(401);
    expect((await call(env.WORKSPACE_KEY, "projects")).ok()).toBe(true);
  } finally {
    globalThis.fetch = fetchOriginal;
    await new Promise((resolve) => server.close(resolve));
    sql.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
