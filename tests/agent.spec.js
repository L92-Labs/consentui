import { test, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { local } from "../server/local.mjs";

test("operator reserves one agent account, scoped to staging drafts", async ({
  request,
}, info) => {
  const DB_PATH = info.outputPath("local.sqlite"),
    secret = () => randomBytes(32).toString("hex");
  const server = local({
    DB_PATH,
    WORKSPACE_KEY: secret(),
    SIGNING_KEY: secret(),
  });
  const db = new DatabaseSync(DB_PATH);
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port,
      site = "https://acme.example";
    const agent = info.outputPath("acme.agent.json"),
      owner = info.outputPath("owner.recovery");
    const sql = execFileSync(
      process.execPath,
      ["server/agent-invite.mjs", base, site, owner, agent],
      { encoding: "utf8" },
    );
    db.exec(sql);
    const recovery = readFileSync(owner, "utf8").trim();
    const { token, project } = JSON.parse(readFileSync(agent));
    async function run(write, ...calls) {
      const child = spawn(process.execPath, ["tools/cli.mjs", "mcp"], {
        env: {
          ...process.env,
          CONSENTUI_AGENT_FILE: agent,
          CONSENTUI_AGENT_WRITE: write ? "1" : "0",
        },
      });
      let output = "";
      child.stdout.on("data", (data) => (output += data));
      child.stdin.end(
        calls
          .map(([name, args], id) =>
            JSON.stringify({
              id,
              jsonrpc: "2.0",
              method: name ? "tools/call" : "tools/list",
              params: { name, arguments: args },
            }),
          )
          .join("\n") + "\n",
      );
      expect((await once(child, "close"))[0]).toBe(0);
      for (const key of [token, recovery])
        expect(output + sql).not.toContain(key);
      return output
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line).result);
    }
    const [list] = await run(false, []);
    expect(list.tools.map((t) => t.name)).not.toContain("create_account");
    const update = [
      "save_draft",
      {
        revision: 1,
        updated: null,
        vendors: "PostHog",
        purposes: ["analytics"],
        privacyUrl: site + "/privacy",
      },
    ];
    const [created, replay, saved, conflict, current, install, status] =
      await run(
        true,
        ["create_account"],
        ["create_account"],
        update,
        update,
        ["get_project"],
        ["get_install"],
        ["check_installation"],
      );
    const value = (r) => JSON.parse(r.content[0].text);
    expect(created.isError, created.content[0].text).toBeFalsy();
    expect(value(created).project).toBe(project);
    expect(replay.isError).toBe(true);
    expect(saved.isError, saved.content[0].text).toBeFalsy();
    expect(conflict.isError).toBe(true);
    expect(value(current).draft.config.vendors).toBe("PostHog");
    expect(value(current).config.environment).toBe("staging");
    expect(install.isError).toBe(true);
    const publicProject = () =>
      request.get(base + "/api/public/" + project, {
        headers: { Origin: site },
      });
    expect((await publicProject()).status()).toBe(409);
    const live = await request.put(base + "/api/projects/" + project, {
      headers: { Authorization: "Bearer " + recovery },
      data: { ...value(current).draft.config, revision: 1 },
    });
    expect(live.ok()).toBe(true);
    expect((await publicProject()).status()).toBe(200);
    expect(value((await run(false, ["get_install"]))[0]).script).toContain(
      project,
    );
    expect(value(status).lastVerifiedReceipt).toBeNull();
    const call = (key, path, method = "GET") =>
      request.fetch(base + "/api/" + path, {
        method,
        headers: { Authorization: "Bearer " + key },
      });
    expect((await call(token, "projects/" + project, "PUT")).status()).toBe(
      403,
    );
    expect(
      (await call(token, "projects/" + project + "/receipts")).status(),
    ).toBe(403);
    expect((await call(recovery, "projects")).ok()).toBe(true);
    const grant = db.prepare("SELECT id FROM enterprise_grants").get();
    expect(
      (await call(recovery, "workspace/grants/" + grant.id, "DELETE")).ok(),
    ).toBe(true);
    expect((await run(false, ["get_project"]))[0].isError).toBe(true);
    db.exec("DROP TRIGGER agent_enroll");
    expect((await request.get(base + "/api/health")).status()).toBe(503);
    expect((await call(token, "agent/enroll", "POST")).status()).toBe(503);
  } finally {
    db.close();
    server.close();
  }
});
