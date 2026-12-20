import { test, expect } from "@playwright/test";
import { randomBytes, createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { local } from "../server/local.mjs";
import { deliverAgency } from "../server/agency.mjs";

const key = () => randomBytes(32).toString("hex");
const config = {
  name: "Atlas",
  origin: "https://atlas.example",
  privacyUrl: "https://atlas.example/privacy",
  vendors: "Private disclosure",
  locale: "auto",
  position: "left",
  theme: "auto",
  purposes: ["analytics"],
  expiresInDays: 30,
};
const branding = {
  brand: "Agency & Co",
  client: "Client A",
  color: "#234567",
  days: 7,
};
async function fixture(request, fn, extra = {}) {
  const dir = mkdtempSync(tmpdir() + "/portal-"),
    DB_PATH = dir + "/db",
    owner = key(),
    agent = key(),
    account = randomUUID();
  const server = local({
    DB_PATH,
    WORKSPACE_KEY: owner,
    SIGNING_KEY: key(),
    ...extra,
  });
  const sqlite = new DatabaseSync(DB_PATH);
  try {
    sqlite.exec(
      readFileSync(
        new URL("../server/upgrade-16.sql", import.meta.url),
        "utf8",
      ),
    );
    sqlite
      .prepare("INSERT INTO workspaces VALUES(?,?)")
      .run(createHash("sha256").update(agent).digest("hex"), account);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const base = "http://127.0.0.1:" + server.address().port;
    const call = (token, path, method = "GET", data, workspace) =>
      request.fetch(base + "/api/" + path, {
        method,
        data,
        headers: {
          ...(token ? { Authorization: "Bearer " + token } : {}),
          ...(workspace ? { "X-ConsentUI-Workspace": workspace } : {}),
        },
      });
    async function ok(...args) {
      const res = await call(...args);
      expect(res.ok(), args[1] + " " + res.status()).toBe(true);
      return res.json();
    }
    const [{ id: workspace }] = await ok(owner, "account/workspaces");
    const { id: project } = await ok(owner, "projects", "POST", config);
    await fn({
      sqlite,
      base,
      owner,
      agent,
      account,
      workspace,
      project,
      ok,
      call,
    });
  } finally {
    server.close();
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
test("client accepts invitation, signs one proposal, owner alone publishes", async ({
  request,
  page,
}) => {
  await fixture(
    request,
    async ({ base, owner, agent, workspace, project, ok, call, sqlite }) => {
      const invite = await ok(agent, "agency", "POST", {
        ...branding,
        kind: "invite",
        role: "editor",
      });
      await page.goto(base + invite.link);
      await page.fill("#token", owner);
      await page.click("#login button");
      await page
        .getByRole("button", { name: "Grant editor access" })
        .click({ timeout: 6000 });
      await expect(page.locator("#clients")).toContainText("Agency connected");
      expect(
        (
          await call(owner, "agency/invitation", "POST", {
            token: invite.link.split("=")[1],
            accept: true,
          })
        ).status(),
      ).toBe(409);
      const path = "projects/" + project;
      await ok(owner, path + "/controls", "PUT", { approvals: true });
      const draft = await ok(
        agent,
        path + "/draft",
        "PUT",
        {
          revision: 1,
          updated: null,
          config: { ...config, name: "New Atlas" },
        },
        workspace,
      );
      await ok(
        agent,
        path + "/proposal",
        "POST",
        { updated: draft.updated },
        workspace,
      );
      const share = () =>
        ok(agent, "agency", "POST", { ...branding, project, kind: "review" });
      const stale = await share();
      const next = await ok(
        agent,
        path + "/draft",
        "PUT",
        {
          revision: 1,
          updated: draft.updated,
          config: { ...config, name: "Final Atlas" },
        },
        workspace,
      );
      await ok(
        agent,
        path + "/proposal",
        "POST",
        { updated: next.updated },
        workspace,
      );
      expect(
        (
          await call(null, "portal", "POST", {
            token: stale.link.split("#")[1],
          })
        ).status(),
      ).toBe(404);
      const link = await share(),
        token = link.link.split("#")[1];
      expect(
        sqlite
          .prepare("SELECT token_hash FROM agency_links WHERE id=?")
          .get(link.id).token_hash,
      ).not.toBe(token);
      expect(
        (
          await call(null, "portal/approve", "POST", {
            token,
            review_id: stale.review_id,
          })
        ).status(),
      ).toBe(409);
      await page.setViewportSize({ width: 320, height: 740 });
      await page.goto(base + link.link);
      await expect(page.locator("#content")).toContainText("Final Atlas");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(320);
      await page.getByRole("button", { name: "Approve this proposal" }).click();
      await expect(page.locator("#status")).toContainText("Approval recorded");
      const payload = { token, review_id: link.review_id };
      expect(
        (await call(null, "portal/approve", "POST", payload)).status(),
      ).toBe(409);
      expect(
        (await call(null, path + "/approve", "POST", payload)).status(),
      ).toBe(401);
      expect((await ok(owner, "projects"))[0].revision).toBe(1);
      expect(
        (await ok(agent, "agency")).links.find((l) => l.id === link.id).used,
      ).toBeTruthy();
      expect(
        (await ok(owner, path + "/approve", "POST", payload)).revision,
      ).toBe(2);
      expect(
        (await ok(owner, "workspace/audit")).some(
          (e) => e.actor === "portal:" + link.id,
        ),
      ).toBe(true);
      await ok(owner, "workspace/grants/" + invite.id, "DELETE");
      expect(
        (await ok(agent, "agency")).links.some((l) => l.id === invite.id),
      ).toBe(false);
    },
  );
});
test("report scope, TTL, revocation, disconnected accounts and atomic bulk drafts", async ({
  request,
}) => {
  await fixture(
    request,
    async ({ sqlite, owner, agent, account, project, ok, call }) => {
      const report = { ...branding, kind: "report", project };
      expect(
        (
          await call(owner, "agency", "POST", {
            ...report,
            recipient: "private@example.org",
          })
        ).status(),
      ).toBe(503);
      const grant = await ok(owner, "workspace/grants", "POST", {
        kind: "account",
        principal: account,
        role: "viewer",
        label: "A",
      });
      expect((await call(agent, "agency", "POST", report)).status()).toBe(409);
      const create = () => ok(owner, "agency", "POST", report);
      const view = (link) =>
        call(null, "portal", "POST", { token: link.link.split("#")[1] });
      const a = await create(),
        b = await create();
      expect(await (await view(a)).text()).not.toMatch(
        /Private disclosure|token_hash|recipient|review_id/,
      );
      expect((await call(agent, "agency/" + a.id, "DELETE")).status()).toBe(
        404,
      );
      await ok(owner, "agency/" + a.id, "DELETE");
      expect((await view(a)).status()).toBe(404);
      sqlite.prepare("UPDATE agency_links SET expires=0 WHERE id=?").run(b.id);
      expect((await view(b)).status()).toBe(404);
      await ok(owner, "workspace/grants/" + grant.id, "DELETE");
      const editor = await ok(owner, "workspace/grants", "POST", {
        kind: "account",
        principal: account,
        role: "editor",
        label: "A",
      });
      const shared = await ok(agent, "agency", "POST", report);
      const { id } = await ok(owner, "projects", "POST", {
        ...config,
        name: "Other",
      });
      const batch = {
        theme: "dark",
        position: "center",
        sites: [
          { id, revision: 1 },
          { id: project, revision: 2 },
        ],
      };
      expect((await call(agent, "agency/drafts", "POST", batch)).status()).toBe(
        409,
      );
      expect(await ok(owner, "projects/" + id + "/draft")).toBeNull();
      batch.sites[1].revision = 1;
      expect((await ok(agent, "agency/drafts", "POST", batch)).created).toBe(2);
      expect((await call(agent, "agency/drafts", "POST", batch)).status()).toBe(
        409,
      );
      expect((await ok(owner, "projects/" + id + "/draft")).config.theme).toBe(
        "dark",
      );
      expect((await ok(owner, "projects"))[0].config.theme).toBe("auto");
      await ok(owner, "workspace/grants/" + editor.id, "DELETE");
      expect((await view(shared)).status()).toBe(404);
    },
  );
});
test("operator adapter receives fixed templates and claims each scheduled run once", async ({
  request,
}) => {
  const messages = [];
  const env = {
    AGENCY_MAIL_URL: "https://mail.example/send",
    AGENCY_MAIL_TOKEN: key(),
    PUBLIC_URL: "https://dashboard.example",
    agencyMailFetch: async (url, init) => {
      expect(url).toBe("https://mail.example/send");
      messages.push(JSON.parse(init.body));
      return new Response(null, { status: 202 });
    },
  };
  await fixture(
    request,
    async ({ sqlite, owner, project, ok }) => {
      const DB = {
        prepare: (q) => ({
          bind: (...args) => ({
            first: () => sqlite.prepare(q).get(...args),
            all: () => ({ results: sqlite.prepare(q).all(...args) }),
            run: () => sqlite.prepare(q).run(...args),
          }),
        }),
      };
      const data = { ...branding, project, recipient: "client@example.org" };
      await ok(owner, "agency", "POST", { ...data, kind: "report" });
      expect(messages[0].text).toContain(
        "https://dashboard.example/portal.html#",
      );
      const schedule = await ok(owner, "agency", "POST", {
        ...data,
        kind: "schedule",
        intervalDays: 7,
      });
      const now = Date.now() + 8 * 86400000;
      await Promise.all([1, 2].map(() => deliverAgency({ ...env, DB }, now)));
      expect(messages).toHaveLength(2);
      expect(messages[1].text).toContain("atlas.example");
      expect(messages[1].text).not.toContain("Private disclosure");
      await ok(owner, "agency/" + schedule.id, "DELETE");
      await deliverAgency({ ...env, DB }, now + 8 * 86400000);
      expect(messages).toHaveLength(2);
    },
    env,
  );
});
