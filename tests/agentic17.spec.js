import { test, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { createServer } from "node:http";
import { local } from "../server/local.mjs";

async function session(file, site, mode, secrets, work) {
  const child = spawn(process.execPath, ["tools/mcp.mjs"], {
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      CONSENTUI_OBSERVATION_MS: "250",
      CONSENTUI_SITE: site,
      CONSENTUI_AGENT_FILE: file,
      CONSENTUI_AGENT_WRITE: mode === "read" ? "0" : "1",
      CONSENTUI_AGENT_PROPOSE: mode === "proposal" ? "1" : "0",
    },
  });
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  let id = 0,
    err = "";
  child.stderr.on("data", (s) => (err += s));
  async function call(name, args = {}) {
    child.stdin.write(
      JSON.stringify({
        id: ++id,
        jsonrpc: "2.0",
        method: name ? "tools/call" : "tools/list",
        params: { name, arguments: args },
      }) + "\n",
    );
    const { value } = await lines.next();
    for (const secret of secrets) expect(value.includes(secret)).toBe(false);
    const { result, error } = JSON.parse(value);
    if (error) throw Error(error.message);
    if (!name) return result.tools.map((t) => t.name);
    if (result.isError) throw Error(result.content[0].text);
    return JSON.parse(result.content[0].text);
  }
  try {
    await work(call);
  } finally {
    const closed = once(child, "close");
    child.stdin.end();
    expect((await closed)[0]).toBe(0);
    for (const secret of secrets) expect(err.includes(secret)).toBe(false);
  }
}

test("one origin, reviewed plan, explicit proposal, owner-only publication", async ({
  request,
}, info) => {
  // Four cold MCP sessions and two browser scans can exceed a minute on shared runners.
  test.setTimeout(150000);
  const DB_PATH = info.outputPath("test.sqlite"),
    secret = () => randomBytes(32).toString("hex");
  const api = local({
    DB_PATH,
    WORKSPACE_KEY: secret(),
    SIGNING_KEY: secret(),
  });
  const db = new DatabaseSync(DB_PATH);
  const page = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(
      '<meta name="theme-color" content="#103362"><script>document.cookie="_clck=private-value"</script>',
    );
  });
  async function listen(server) {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return "http://127.0.0.1:" + server.address().port;
  }
  try {
    const base = await listen(api),
      site = await listen(page);
    const agent = info.outputPath("site.agent.json"),
      owner = info.outputPath("site.recovery");
    db.exec(
      execFileSync(
        process.execPath,
        ["server/agent-invite.mjs", base, site, owner, agent],
        { encoding: "utf8" },
      ),
    );
    const recovery = readFileSync(owner, "utf8").trim();
    const credentials = JSON.parse(readFileSync(agent));
    const { token, project } = credentials;
    const secrets = [token, recovery, "private-value"];
    const headers = { Authorization: "Bearer " + recovery };
    const path = base + "/api/projects/" + project;
    let ref;
    await session(agent, site, "write", secrets, async (call) => {
      expect(await call()).not.toContain("submit_proposal");
      await call("create_account");
      await expect(call("plan_setup")).rejects.toThrow(/scan_website/);
      await call("scan_website");
      const plan = await call("plan_setup", { layout: "drawer" });
      expect(plan.dryRun).toBe(true);
      expect(plan.suggested.purposes).toEqual(["analytics", "replay"]);
      expect(plan.suggested.addLocales).toEqual(["en", "fr"]);
      expect(plan.installation.join(" ")).toContain("get_install");
      expect((await call("get_project")).draft).toBeNull();
      const args = {
        planId: plan.planId,
        vendors: "Microsoft Clarity",
        purposes: plan.suggested.purposes,
        privacyUrl: site + "/privacy",
      };
      await expect(
        call("save_plan_draft", { ...args, privacyUrl: base + "/privacy" }),
      ).rejects.toThrow(/same-site/);
      const saved = await call("save_plan_draft", args);
      expect(saved).toMatchObject({
        published: false,
        approvalRequested: false,
      });
      ref = { revision: saved.revision, updated: saved.updated };
      await expect(call("save_plan_draft", args)).rejects.toThrow(/plan_setup/);
      const { draft, config } = await call("get_project");
      expect(config.awaitingReview).toBe(true);
      expect(draft.config.brand.layout).toBe("drawer");
      expect(draft.config.copy).toEqual(plan.suggested.copy);
      await expect(call("get_install")).rejects.toThrow(/owner/);
    });
    await session(agent, base, "read", secrets, async (call) => {
      expect(await call()).not.toContain("save_plan_draft");
      await call("scan_website");
      await expect(call("plan_setup")).rejects.toThrow(/origin/);
    });
    expect(
      (
        await request.put(path + "/controls", {
          headers,
          data: { approvals: true },
        })
      ).ok(),
    ).toBe(true);
    await session(agent, site, "proposal", secrets, async (call) => {
      await expect(call("submit_proposal", ref)).rejects.toThrow(/403/);
    });
    const grant = await request.post(base + "/api/workspace/grants", {
      headers,
      data: {
        kind: "api",
        label: "Review",
        project,
        scopes: ["config:read", "draft:write", "proposal"],
      },
    });
    expect(grant.status()).toBe(201);
    const { key, id } = await grant.json();
    secrets.push(key);
    writeFileSync(agent, JSON.stringify({ ...credentials, token: key }));
    await session(agent, site, "proposal", secrets, async (call) => {
      await expect(
        call("submit_proposal", { ...ref, updated: ref.updated - 1 }),
      ).rejects.toThrow(/exact/);
      expect((await call("submit_proposal", ref)).state).toBe(
        "pending_owner_approval",
      );
      await expect(call("submit_proposal", ref)).rejects.toThrow(/409/);
      expect((await call("get_project")).revision).toBe(1);
    });
    const proposal = await (
      await request.get(path + "/proposal", { headers })
    ).json();
    expect(proposal.author).toBe("api:" + id);
    expect(
      (
        await request.post(path + "/approve", {
          headers: { Authorization: "Bearer " + key },
          data: { review_id: proposal.review_id },
        })
      ).status(),
    ).toBe(403);
    expect(
      db
        .prepare(
          "SELECT count(*) AS n FROM admin_events WHERE actor=? AND action LIKE '%/proposal' AND status=201",
        )
        .get("api:" + id).n,
    ).toBe(1);
  } finally {
    api.close();
    page.close();
    db.close();
  }
});
