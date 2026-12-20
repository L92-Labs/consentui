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

test("enrollment to staged draft, verification and a read-only owner handoff", async ({
  request,
}, info) => {
  // Four cold MCP sessions and one browser scan on shared runners.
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
  const count = (table) =>
    db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  const writes = () =>
    db
      .prepare(
        "SELECT p.revision, d.updated FROM projects p LEFT JOIN drafts d ON d.project=p.id",
      )
      .get();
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
    let staged;

    await session(agent, site, "write", secrets, async (call) => {
      const tools = await call();
      expect(tools).toContain("prepare_handoff");
      expect(tools).not.toContain("submit_proposal");
      await call("create_account");

      // Enrolled, nothing staged: installation is blocked on the owner.
      const fresh = await call("prepare_handoff");
      expect(fresh).toMatchObject({
        project,
        site,
        revision: 1,
        updated: null,
        stage: "staged_draft",
        published: false,
        approval: { route: "owner_review", request: null, requested: false },
      });
      expect(fresh.stages).toEqual([
        { stage: "enrollment", state: "complete" },
        { stage: "staged_draft", state: "missing" },
        { stage: "owner_approval", state: "pending_owner" },
        { stage: "installation", state: "blocked" },
      ]);
      expect(fresh.diff.changes).toEqual([]);
      expect(fresh.verification.missing).toContain("owner_publication");
      expect(fresh.nextSteps.join(" ")).toContain("plan_setup");

      await call("scan_website");
      const plan = await call("plan_setup", { layout: "drawer" });
      const saved = await call("save_plan_draft", {
        planId: plan.planId,
        vendors: "Microsoft Clarity",
        purposes: plan.suggested.purposes,
        privacyUrl: site + "/privacy",
      });
      expect(saved.state).toBe("draft_saved");
      staged = writes();

      // Staged draft: review-ready diff, owner message, still no write.
      const handoff = await call("prepare_handoff");
      expect(handoff.updated).toBe(saved.updated);
      expect(handoff.stage).toBe("staged_draft");
      expect(handoff.stages[1].state).toBe("ready_for_review");
      expect(handoff.stages[3].state).toBe("blocked");
      expect(handoff.diff).toMatchObject({
        from: "published",
        to: "draft",
        untrusted: true,
      });
      const byField = Object.fromEntries(
        handoff.diff.changes.map((c) => [c.field, c]),
      );
      expect(byField.vendors.after).toBe("Microsoft Clarity");
      expect(handoff.diff.changes.every((c) => c.field !== "origin")).toBe(
        true,
      );
      expect(byField.brand.after.layout).toBe("drawer");
      expect(Object.keys(byField.copy.after)).toEqual(["en", "fr"]);
      expect(handoff.approval.route).toBe("owner_review");
      expect(handoff.ownerMessage).toContain("Changed fields: ");
      expect(handoff.ownerMessage).toContain("vendors");
      // Disclosure strings stay in the flagged diff, never in the message.
      expect(handoff.ownerMessage).not.toContain("Microsoft Clarity");
      expect(handoff.ownerMessage).toContain("Nothing was published");
      expect(handoff.nextSteps.join(" ")).toContain("Load draft");
      expect(handoff.nextSteps.join(" ")).not.toContain("submit_proposal");
      expect(writes()).toEqual(staged);
      await expect(call("get_install")).rejects.toThrow(/owner/);
    });

    // A read-only credential session sees the same handoff and cannot write.
    await session(agent, site, "read", secrets, async (call) => {
      const tools = await call();
      expect(tools).toContain("prepare_handoff");
      for (const tool of ["save_draft", "save_plan_draft", "create_account"])
        expect(tools).not.toContain(tool);
      const handoff = await call("prepare_handoff");
      expect(handoff.updated).toBe(staged.updated);
      expect(handoff.diff.changes.length).toBeGreaterThan(0);
      await expect(call("save_draft", {})).rejects.toThrow(/Unknown tool/);
    });
    expect(writes()).toEqual(staged);
    expect(count("proposals")).toBe(0);

    // Formal approval needs the owner's switch and a dedicated grant.
    expect(
      (
        await request.put(path + "/controls", {
          headers,
          data: { approvals: true },
        })
      ).ok(),
    ).toBe(true);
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
    const { key } = await grant.json();
    secrets.push(key);
    writeFileSync(agent, JSON.stringify({ ...credentials, token: key }), {
      mode: 0o600,
    });
    await session(agent, site, "proposal", secrets, async (call) => {
      const handoff = await call("prepare_handoff");
      expect(handoff.approval).toEqual({
        route: "submit_proposal",
        request: { revision: 1, updated: staged.updated },
        requested: false,
      });
      expect(count("proposals")).toBe(0);
      expect(handoff.nextSteps.join(" ")).toContain("submit_proposal");
      const proposal = await call("submit_proposal", handoff.approval.request);
      expect(proposal).toMatchObject({
        state: "pending_owner_approval",
        published: false,
      });
      expect((await call("prepare_handoff")).revision).toBe(1);
    });
    expect(count("proposals")).toBe(1);
    expect(writes().revision).toBe(1);

    // Only the owner publishes. The agent then sees installation evidence gaps.
    const { review_id } = await (
      await request.get(path + "/proposal", { headers })
    ).json();
    const approved = await request.post(path + "/approve", {
      headers,
      data: { review_id },
    });
    expect(approved.ok(), await approved.text()).toBe(true);
    await session(agent, site, "read", secrets, async (call) => {
      const handoff = await call("prepare_handoff");
      expect(handoff.revision).toBe(2);
      expect(handoff.stages[2].state).toBe("complete");
      expect(handoff.stage).toBe("installation");
      expect(handoff.stages[3].state).toBe("inconclusive");
      expect(handoff.verification.missing).toEqual(
        expect.arrayContaining(["verified_receipt", "complete_audit"]),
      );
      expect(handoff.verification.missing).not.toContain("owner_publication");
      expect(handoff.nextSteps.join(" ")).toContain("get_install");
      expect(handoff.ownerMessage).toContain(
        "Installation evidence: inconclusive",
      );
      expect((await call("get_install")).publishedRevision).toBe(2);

      const checks = ["initial", "accept", "reject", "withdraw"].map(
        (scenario) => ({ scenario, complete: true, violations: [] }),
      );
      const audit = (runner, state) =>
        db.prepare(
          "INSERT INTO audits(project,revision,created,report) VALUES(?,2,?,?)",
        ).run(project, Date.now(), JSON.stringify({ runner, state, checks }));
      audit("west", "review");
      audit("east", "pass");
      expect((await call("prepare_handoff")).verification).toMatchObject({
        state: "review",
        findings: ["monitor_review"],
      });
      audit("west", "pass");
      expect(await call("verify_installation")).toMatchObject({
        state: "inconclusive",
        findings: [],
      });
    });
  } finally {
    api.close();
    page.close();
    db.close();
  }
});
