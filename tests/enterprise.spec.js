import { test, expect } from "@playwright/test";
import { randomBytes, createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { local } from "../server/local.mjs";

const key = () => randomBytes(32).toString("hex");
const config = {
  name: "Site",
  origin: "https://example.org",
  privacyUrl: "https://example.org/privacy",
  vendors: "None",
  locale: "auto",
  position: "left",
  theme: "auto",
  purposes: ["analytics"],
  expiresInDays: 30,
};

test("organization proof, scoped keys, permanent accounts, approval, inheritance, backup and gateway", async ({
  request,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "enterprise-"));
  const DB_PATH = join(dir, "workspace.db"),
    owner = key(),
    teammate = key(),
    account = randomUUID(),
    gateway = key();
  const server = local({
    DB_PATH,
    WORKSPACE_KEY: owner,
    SIGNING_KEY: key(),
    SSO_GATEWAY_SECRET: gateway,
  });
  const db = new DatabaseSync(DB_PATH);
  db.prepare("INSERT INTO workspaces VALUES(?,?)").run(
    createHash("sha256").update(teammate).digest("hex"),
    account,
  );
  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const base = "http://127.0.0.1:" + server.address().port + "/api/";
    const call = (token, path, method = "GET", data, workspace) =>
      request.fetch(base + path, {
        method,
        data,
        headers: {
          Authorization: "Bearer " + token,
          ...(workspace ? { "X-ConsentUI-Workspace": workspace } : {}),
        },
      });
    const ok = async (...args) => {
      const result = await call(...args);
      expect(
        result.ok(),
        args[1] + " returned " + result.status() + " " + (await result.text()),
      ).toBe(true);
      return result.json();
    };
    const [{ id: workspace }] = await ok(owner, "account/workspaces");
    const { id } = await ok(owner, "projects", "POST", config);
    const path = "projects/" + id;
    expect(
      (
        await call(owner, "workspace/organization", "POST", {
          label: "Business",
          recovery: key(),
        })
      ).status(),
    ).toBe(409);
    await ok(owner, "workspace/organization", "POST", {
      label: "Business",
      recovery: teammate,
    });
    expect((await ok(teammate, "workspace/organization")).organization).toBe(
      workspace,
    );
    expect(await ok(teammate, "projects")).toHaveLength(0);
    expect(
      (await call(teammate, "projects", "GET", undefined, workspace)).status(),
    ).toBe(403);
    const grant = await ok(owner, "workspace/grants", "POST", {
      kind: "account",
      label: "Editorial",
      role: "editor",
      principal: account,
    });
    const edit = (end, method, data) =>
      ok(teammate, end, method, data, workspace);
    expect(await edit("projects")).toHaveLength(1);
    expect(
      (
        await call(teammate, "workspace/grants", "GET", undefined, workspace)
      ).status(),
    ).toBe(403);
    const scoped = await ok(owner, "workspace/grants", "POST", {
      kind: "api",
      label: "Automation",
      project: id,
      scopes: ["draft:write"],
    });
    expect((await call(scoped.key, path + "/receipts")).status()).toBe(403);
    expect((await call(scoped.key, "workspace/grants")).status()).toBe(403);
    expect(
      (
        await call(scoped.key, "projects/" + randomUUID() + "/draft", "PUT", {})
      ).status(),
    ).toBe(403);
    await ok(owner, path + "/controls", "PUT", { approvals: true });
    const updatedConfig = { ...config, name: "Reviewed site" };
    const draft = await ok(scoped.key, path + "/draft", "PUT", {
      revision: 1,
      updated: null,
      config: updatedConfig,
    });
    expect(
      (
        await call(owner, path, "PUT", { revision: 1, ...updatedConfig })
      ).status(),
    ).toBe(409);
    await ok(owner, path + "/proposal", "POST", { updated: draft.updated });
    const own = await ok(owner, path + "/proposal");
    expect(
      (
        await call(owner, path + "/approve", "POST", {
          review_id: own.review_id,
        })
      ).status(),
    ).toBe(409);
    const next = await edit(path + "/draft", "PUT", {
      updated: draft.updated,
      revision: 1,
      config: updatedConfig,
    });
    await edit(path + "/proposal", "POST", { updated: next.updated });
    expect(
      (
        await call(owner, path + "/approve", "POST", {
          review_id: own.review_id,
        })
      ).status(),
    ).toBe(409);
    const reviewed = await ok(owner, path + "/proposal");
    expect(
      (
        await ok(owner, path + "/approve", "POST", {
          review_id: reviewed.review_id,
        })
      ).revision,
    ).toBe(2);
    const copy =
      "projects/" +
      (await ok(owner, path + "/duplicate", "POST", { name: "Copy" })).id;
    expect(await ok(owner, copy + "/controls")).toEqual({
      approvals: true,
      parent: id,
    });
    await ok(owner, copy + "/inherit", "POST", { revision: 1 });
    expect((await ok(owner, copy + "/draft")).config.name).toBe("Copy");
    expect(
      (await call(owner, copy + "/inherit", "POST", { revision: 1 })).status(),
    ).toBe(409);
    const backup = await ok(owner, "workspace/backup");
    expect(backup.projects.length).toBe(2);
    expect(
      (
        await call(teammate, "workspace/restore", "POST", {
          ...backup,
          projects: [config, {}],
        })
      ).status(),
    ).toBe(400);
    expect(await ok(teammate, "projects")).toHaveLength(0);
    const restored = await ok(teammate, "workspace/restore", "POST", backup);
    expect(restored.ids).toHaveLength(2);
    expect(restored.ids).not.toContain(id);
    const sso = await ok(owner, "workspace/grants", "POST", {
      kind: "sso",
      label: "IdP user",
      role: "viewer",
      principal: "idp/example",
    });
    expect(
      (
        await call(teammate, "auth/gateway", "POST", {
          workspace,
          subject: "idp/example",
        })
      ).status(),
    ).toBe(401);
    const session = await ok(gateway, "auth/gateway", "POST", {
      workspace,
      subject: "idp/example",
    });
    expect(await ok(session.key, "projects")).toHaveLength(2);
    expect((await call(session.key, path, "PUT", config)).status()).toBe(403);
    await ok(owner, "workspace/grants/" + sso.id, "DELETE");
    expect((await call(session.key, "projects")).status()).toBe(401);
    await ok(owner, "workspace/grants/" + grant.id, "DELETE");
    expect(
      (await call(teammate, "projects", "GET", undefined, workspace)).status(),
    ).toBe(403);
    const audit = await ok(owner, "workspace/audit");
    expect(
      audit.some(
        (e) =>
          e.actor === "account:" + grant.id && e.action.endsWith("/proposal"),
      ),
    ).toBe(true);
    expect(JSON.stringify(audit)).not.toContain(scoped.key);
  } finally {
    await new Promise((r) => server.close(r));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
