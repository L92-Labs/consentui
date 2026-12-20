import { test, expect } from "@playwright/test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { local } from "../server/local.mjs";
import { deliverAgency } from "../server/agency.mjs";

const key = () => randomBytes(32).toString("hex");
const config = {
  name: "North",
  origin: "https://north.example",
  privacyUrl: "https://north.example/privacy",
  vendors: "Internal disclosure",
  locale: "en",
  position: "left",
  theme: "auto",
  purposes: ["analytics"],
  expiresInDays: 30,
};
const branding = {
  brand: "Studio",
  client: "North Co",
  color: "#225533",
  days: 7,
};
const layout = { theme: "dark", position: "center" };
async function fixture(request, work, extra = {}) {
  const dir = mkdtempSync(tmpdir() + "/agency17-");
  const owner = key(),
    agent = key(),
    account = randomUUID();
  const env = {
    DB_PATH: dir + "/db",
    WORKSPACE_KEY: owner,
    SIGNING_KEY: key(),
    ...extra,
  };
  const server = local(env);
  const sqlite = new DatabaseSync(env.DB_PATH);
  try {
    sqlite.exec(
      readFileSync(new URL("../server/agency17.sql", import.meta.url), "utf8"),
    );
    sqlite
      .prepare("INSERT INTO workspaces VALUES(?,?)")
      .run(createHash("sha256").update(agent).digest("hex"), account);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = "http://127.0.0.1:" + server.address().port;
    const call = (
      token,
      path,
      data,
      method = data ? "POST" : "GET",
      workspace,
    ) =>
      request.fetch(base + "/api/" + path, {
        method,
        data,
        headers: {
          ...(token ? { Authorization: "Bearer " + token } : {}),
          ...(workspace ? { "X-ConsentUI-Workspace": workspace } : {}),
        },
      });
    const ok = async (...args) => {
      const response = await call(...args);
      expect(response.ok(), args[1] + " " + response.status()).toBe(true);
      return response.json();
    };
    const [{ id: workspace }] = await ok(owner, "account/workspaces");
    const { id: project } = await ok(owner, "projects", config);
    const grant = async (role = "editor") =>
      (
        await ok(owner, "workspace/grants", {
          kind: "account",
          principal: account,
          label: "North Group",
          role,
        })
      ).id;
    await work({
      owner,
      agent,
      project,
      workspace,
      call,
      ok,
      sqlite,
      env,
      base,
      grant,
    });
  } finally {
    server.close();
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test("folders and kits stay private, require a current grant, and clean up on disconnect", async ({
  request,
}) => {
  await fixture(
    request,
    async ({ agent, owner, ok, call, workspace, grant }) => {
      const folder = await ok(agent, "agency/folders", { name: "Retail" });
      const move = { workspace, folder: folder.id };
      expect((await call(agent, "agency/clients", move)).status()).toBe(409);
      const id = await grant("viewer");
      await ok(agent, "agency/clients", move);
      await ok(agent, "agency/kits", { name: "Brand", ...branding, ...layout });
      expect(
        (
          await call(agent, "agency/kits", {
            name: "Bad",
            ...branding,
            ...layout,
            color: "url(x)",
          })
        ).status(),
      ).toBe(400);
      expect(await ok(agent, "agency")).toMatchObject({
        clients: [move],
        kits: [{ name: "Brand", ...layout }],
      });
      expect(await ok(owner, "agency")).toMatchObject({
        folders: [],
        clients: [],
        kits: [],
      });
      expect(
        (
          await call(owner, "agency/folders/" + folder.id, null, "DELETE")
        ).status(),
      ).toBe(404);
      await ok(owner, "workspace/grants/" + id, null, "DELETE");
      expect((await ok(agent, "agency")).clients).toEqual([]);
    },
  );
});

test("rollback removes only original untouched drafts, even after same-value writes", async ({
  request,
}) => {
  await fixture(
    request,
    async ({ agent, owner, ok, call, project, sqlite, grant }) => {
      const id = await grant();
      const projects = [project];
      for (const name of ["South", "East", "West"])
        projects.push((await ok(owner, "projects", { ...config, name })).id);
      const payload = {
        ...layout,
        sites: projects.map((id) => ({ id, revision: 1 })),
      };
      const { batch } = await ok(agent, "agency/drafts", payload);
      expect((await call(owner, "agency/rollback", { batch })).status()).toBe(
        409,
      );
      sqlite
        .prepare("UPDATE drafts SET updated=updated WHERE project=?")
        .run(project);
      const path = "projects/" + projects[1];
      const draft = await ok(owner, path + "/draft");
      await ok(
        owner,
        path + "/draft",
        { ...draft, config: { ...draft.config, name: "Revised" } },
        "PUT",
      );
      const submitted = "projects/" + projects[2];
      await ok(owner, submitted + "/controls", { approvals: true }, "PUT");
      await ok(owner, submitted + "/proposal", {
        updated: (await ok(owner, submitted + "/draft")).updated,
      });
      expect((await ok(agent, "agency")).batches).toMatchObject([
        { total: 4, remaining: 1 },
      ]);
      expect(await ok(agent, "agency/rollback", { batch })).toEqual({
        removed: 1,
      });
      expect(await ok(owner, "projects/" + projects[3] + "/draft")).toBeNull();
      expect((await ok(owner, path + "/draft")).config.name).toBe("Revised");
      expect(
        (await ok(owner, "projects/" + project + "/draft")).config.theme,
      ).toBe("dark");
      expect(sqlite.prepare("SELECT count(*) n FROM proposals").get().n).toBe(
        1,
      );
      const next = await ok(agent, "agency/drafts", {
        ...layout,
        sites: payload.sites.slice(3),
      });
      await ok(owner, "workspace/grants/" + id, null, "DELETE");
      await grant();
      expect(
        (await call(agent, "agency/rollback", { batch: next.batch })).status(),
      ).toBe(409);
      expect(
        (await ok(owner, "projects/" + projects[3] + "/draft")).revision,
      ).toBe(1);
    },
  );
});

test("preview feedback is link and version bound, retained after editing, advisory only", async ({
  request,
  page,
}) => {
  await fixture(
    request,
    async ({ owner, agent, ok, call, base, project, workspace, grant }) => {
      const id = await grant();
      const path = "projects/" + project;
      await ok(owner, path + "/controls", { approvals: true }, "PUT");
      const draft = await ok(
        agent,
        path + "/draft",
        { updated: null, revision: 1, config },
        "PUT",
        workspace,
      );
      await ok(
        agent,
        path + "/proposal",
        { updated: draft.updated },
        "POST",
        workspace,
      );
      const share = () =>
        ok(agent, "agency", { ...branding, project, kind: "review" });
      const link = await share(),
        other = await share();
      const token = link.link.split("#")[1];
      const entry = {
        token,
        review_id: link.review_id,
        section: "Vendors",
        message: "<img src=x> Check names",
      };
      expect(
        (
          await call(null, "portal/feedback", {
            ...entry,
            review_id: randomUUID(),
          })
        ).status(),
      ).toBe(409);
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(base + link.link);
      await expect(page.locator(".proposal-preview")).toContainText(
        config.vendors,
      );
      await page.getByLabel("Comment on").selectOption("Vendors");
      await page.getByLabel("Feedback", { exact: true }).fill(entry.message);
      await page.getByRole("button", { name: "Send feedback" }).click();
      await expect(page.locator(".portal-feedback li")).toContainText(
        entry.message,
      );
      await expect(page.locator(".portal-feedback img")).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(320);
      expect(
        (await ok(null, "portal", { token: other.link.split("#")[1] }))
          .feedback,
      ).toEqual([]);
      expect((await ok(null, "portal", { token })).feedback).toHaveLength(1);
      await ok(null, "portal/approve", entry);
      expect((await call(null, "portal/feedback", entry)).status()).toBe(409);
      expect((await ok(owner, "projects"))[0].revision).toBe(1);
      await ok(
        owner,
        path + "/draft",
        {
          updated: draft.updated,
          revision: 1,
          config: { ...config, name: "Changed" },
        },
        "PUT",
      );
      expect(
        (
          await call(null, "portal/feedback", {
            ...entry,
            token: other.link.split("#")[1],
          })
        ).status(),
      ).toBe(409);
      for (const key of [agent, owner])
        expect((await ok(key, "agency")).feedback).toMatchObject([
          { section: "Sign-off", current: 0 },
          { section: "Vendors", message: entry.message, current: 0 },
        ]);
      await ok(owner, "workspace/grants/" + id, null, "DELETE");
      expect((await ok(agent, "agency")).feedback).toEqual([]);
    },
  );
});

test("portal host requires exact operator challenge and cannot redirect invitations", async ({
  request,
}) => {
  await fixture(request, async ({ owner, agent, ok, call, project, env }) => {
    for (const host of [
      "127.0.0.1",
      "x.localhost",
      "http://bad.example",
      "*.bad.example",
      "bad.example:123",
      "a@b.example",
      "bad.example/path",
    ])
      expect((await call(owner, "agency/domain", { host })).status()).toBe(400);
    const host = "portal.north.example";
    const row = await ok(owner, "agency/domain", { host, verified: true });
    const share = { ...branding, project, kind: "report", host };
    expect((await call(owner, "agency", share)).status()).toBe(409);
    env.AGENCY_VERIFIED_HOSTS = JSON.stringify({ [host]: row.challenge });
    expect((await ok(owner, "agency")).domain.verified).toBe(true);
    expect((await ok(owner, "agency", share)).link).toMatch(
      /^https:\/\/portal\.north\.example\/portal\.html#[a-f0-9]{64}$/,
    );
    expect(
      (
        await call(owner, "agency", {
          ...share,
          kind: "invite",
          role: "viewer",
        })
      ).status(),
    ).toBe(409);
    expect((await call(agent, "agency", share)).status()).toBe(409);
    await ok(owner, "agency/domain", null, "DELETE");
    await ok(owner, "agency/domain", { host });
    expect((await call(owner, "agency", share)).status()).toBe(409);
  });
});

test("monthly retry uses one idempotency key, bounded attempts, calendar anchor and no live mail", async ({
  request,
}) => {
  const sent = [];
  const env = {
    PUBLIC_URL: "https://app.example",
    AGENCY_MAIL_URL: "https://mail.example",
    AGENCY_MAIL_TOKEN: key(),
    agencyMailFetch: async (url, init) => {
      sent.push({ key: init.headers["Idempotency-Key"], body: init.body });
      return new Response(null, { status: sent.length === 2 ? 202 : 503 });
    },
  };
  await fixture(
    request,
    async ({ owner, ok, sqlite, project }) => {
      const DB = {
        prepare: (q) => ({
          bind: (...args) => ({
            first: () => sqlite.prepare(q).get(...args),
            all: () => ({ results: sqlite.prepare(q).all(...args) }),
            run: () => sqlite.prepare(q).run(...args),
          }),
        }),
      };
      const run = (now) => deliverAgency({ ...env, DB }, now);
      const { id } = await ok(owner, "agency", {
        ...branding,
        project,
        kind: "schedule",
        intervalDays: "monthly",
        recipient: "client@example.org",
      });
      const due = Date.UTC(2027, 1, 28);
      sqlite
        .prepare("UPDATE agency_links SET created=?,due=? WHERE id=?")
        .run(Date.UTC(2027, 0, 31), due, id);
      const state = async () => (await ok(owner, "agency")).links[0];
      await Promise.all([run(due), run(due)]);
      expect(sent).toHaveLength(1);
      expect(await state()).toMatchObject({
        delivery: "retry",
        attempt: 1,
        due: due + 3600000,
      });
      await run(due + 3600000);
      expect(sent[1]).toEqual(sent[0]);
      expect(sent[0].body).not.toContain(config.vendors);
      expect(await state()).toMatchObject({
        delivery: "accepted",
        attempt: null,
        due: Date.UTC(2027, 2, 31),
      });
      for (let i = 0; i < 3; i++) await run((await state()).due);
      expect(sent).toHaveLength(5);
      expect(await state()).toMatchObject({
        delivery: "failed",
        attempt: null,
        due: Date.UTC(2027, 3, 30),
      });
    },
    env,
  );
});

test("grouped portfolio uses saved templates and isolates printed reports across widths", async ({
  request,
  page,
}) => {
  await fixture(request, async ({ owner, ok, workspace, base }) => {
    const folder = await ok(owner, "agency/folders", { name: "North group" });
    await ok(owner, "agency/clients", { folder: folder.id, workspace });
    await ok(owner, "agency/kits", { ...branding, ...layout, name: "My kit" });
    await page.goto(base + "/#agency");
    await page.fill("#token", owner);
    await page.click("#login button");
    const clients = page.locator("#clients");
    await expect(clients.locator(".agency-folder")).toHaveText("North group");
    await clients.getByLabel("Filter by folder").selectOption("none");
    await expect(clients.locator(".client-row")).toHaveCount(0);
    await clients.getByLabel("Filter by folder").selectOption(folder.id);
    await clients.getByText("Create report", { exact: true }).click();
    await clients
      .locator(".client-editor")
      .getByLabel("Saved template")
      .selectOption({ label: "My kit" });
    await expect(clients.getByLabel("Agency name")).toHaveValue(branding.brand);
    await clients.getByLabel("Client name").fill("<script>Test</script>");
    await clients
      .locator(".agency-box")
      .evaluateAll((nodes) => nodes.forEach((n) => (n.open = true)));
    for (const width of [1280, 820, 390, 320]) {
      await page.setViewportSize({ width, height: 860 });
      expect(
        await clients.evaluate((e) => e.scrollWidth - e.clientWidth),
        String(width),
      ).toBeLessThanOrEqual(1);
    }
    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => {
      window.print = () => {
        window.printed = document.body.innerText;
      };
    });
    await clients.getByText("Print or save PDF", { exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => window.printed))
      .toContain("<script>Test</script>");
    const printed = await page.evaluate(() => window.printed);
    expect(printed).toContain(branding.brand);
    expect(printed).not.toMatch(
      /North group|Internal disclosure|Private link|New folder/,
    );
    await expect(page.locator("#agency-print")).toHaveCount(0);
  });
});
