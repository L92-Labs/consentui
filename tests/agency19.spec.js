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
  const dir = mkdtempSync(tmpdir() + "/agency19-");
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
    for (const file of ["agency17.sql", "agency19.sql"])
      sqlite.exec(
        readFileSync(new URL("../server/" + file, import.meta.url), "utf8"),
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


const DBof = (sqlite) => ({
  prepare: (q) => ({
    bind: (...args) => ({
      first: () => sqlite.prepare(q).get(...args),
      all: () => ({ results: sqlite.prepare(q).all(...args) }),
      run: () => sqlite.prepare(q).run(...args),
    }),
  }),
});
async function hierarchy({ agent, owner, ok, workspace, grant }, role) {
  const id = await grant(role);
  const folder = await ok(agent, "agency/folders", { name: "Retail" });
  await ok(agent, "agency/clients", { workspace, folder: folder.id });
  const brand = await ok(agent, "agency/v19/brands", {
    folder: folder.id,
    name: "North Outdoor",
    ...layout,
  });
  return { grantId: id, folder: folder.id, brand: brand.id };
}

test("client → brand → site hierarchy, health and live scope", async ({
  request,
}) => {
  await fixture(request, async (ctx) => {
    const { agent, owner, ok, call, project } = ctx;
    expect((await call(agent, "agency/v19/brands", { folder: randomUUID(), name: "X" })).status()).toBe(409);
    const { grantId, brand, folder } = await hierarchy(ctx, "viewer");
    // Unfiled or foreign brands are rejected.
    expect((await call(agent, "agency/v19/sites", { project, brand: randomUUID() })).status()).toBe(409);
    expect((await ok(agent, "agency/v19")).unassigned).toMatchObject([{ id: project }]);
    await ok(agent, "agency/v19/sites", { project, brand });
    const view = await ok(agent, "agency/v19");
    expect(view.clients).toMatchObject([
      { id: folder, name: "Retail", attention: 1, brands: [{ id: brand, sites: [{ id: project, status: "attention" }] }] },
    ]);
    expect(view.sites[0].issues).toContain("Not scanned at this revision");
    expect(view.unassigned).toEqual([]);
    const other=await ok(agent,"agency/folders",{name:"Second"});
    for(const destination of [other.id,null]){
      await ok(agent,"agency/clients",{workspace:ctx.workspace,folder:destination});
      expect((await ok(agent,"agency/v19")).unassigned).toMatchObject(destination?[{id:project}]:[]);
      await ok(agent,"agency/clients",{workspace:ctx.workspace,folder});
      expect((await ok(agent,"agency/v19")).unassigned).toMatchObject([{id:project}]);
      await ok(agent,"agency/v19/sites",{project,brand});
    }
    // The owner sees none of the agency's hierarchy.
    expect((await ok(owner, "agency/v19")).clients).toEqual([]);
    await ok(owner, "workspace/grants/" + grantId, null, "DELETE");
    expect((await ok(agent, "agency/v19")).clients).toEqual([]);
  });
});

test("brand policy inheritance stages drafts and rolls back one site", async ({
  request,
}) => {
  await fixture(request, async (ctx) => {
    const { agent, owner, ok, call, project } = ctx;
    const { brand } = await hierarchy(ctx, "viewer");
    const other = (await ok(owner, "projects", { ...config, name: "South" })).id;
    const busy = (await ok(owner, "projects", { ...config, name: "East" })).id;
    for (const id of [project, other, busy]) await ok(agent, "agency/v19/sites", { project: id, brand });
    // Viewers cannot inherit.
    expect((await call(agent, "agency/v19/inherit", { brand })).status()).toBe(409);
    for (const g of await ok(owner, "workspace/grants"))
      await ok(owner, "workspace/grants/" + g.id, null, "DELETE");
    // Disconnecting dropped the brand membership; reconnecting as editor needs re-filing.
    expect((await ok(agent, "agency/v19")).sites).toEqual([]);
    await ctx.grant("editor");
    await ok(agent, "agency/clients", { workspace: ctx.workspace, folder: (await ok(agent, "agency")).folders[0].id });
    for (const id of [project, other, busy]) await ok(agent, "agency/v19/sites", { project: id, brand });
    // An existing draft is skipped, never overwritten.
    await ok(owner, "agency/drafts", { theme: "light", position: "right", sites: [{ id: busy, revision: 1 }] });
    const result = await ok(agent, "agency/v19/inherit", { brand });
    expect(result.applied).toBe(2);
    expect(result.skipped).toMatchObject([{ id: busy, name: "East" }]);
    expect((await ok(owner, "projects/" + busy + "/draft")).config.theme).toBe("light");
    expect((await ok(owner, "projects/" + project + "/draft")).config).toMatchObject(layout);
    await ok(agent, "agency/v19/rollback", { project });
    expect(await ok(owner, "projects/" + project + "/draft")).toBeNull();
    expect((await ok(owner, "projects/" + other + "/draft")).config.theme).toBe("dark");
    expect((await call(agent, "agency/v19/rollback", { project })).status()).toBe(409);
    // Policy change affects only the next inheritance.
    await ok(agent, "agency/v19/policy", { brand, theme: "light", position: "left" });
    expect((await ok(owner, "projects/" + other + "/draft")).config.theme).toBe("dark");
    expect((await ok(agent, "agency/v19/inherit", { brand })).applied).toBe(1);
    expect((await ok(owner, "projects/" + project + "/draft")).config.theme).toBe("light");
  });
});

test("expiring client access is read-only, scoped, revocable and host-checked", async ({
  request,
}) => {
  await fixture(request, async (ctx) => {
    const { agent, ok, call, project, sqlite, base } = ctx;
    const { folder, brand } = await hierarchy(ctx, "viewer");
    await ok(agent, "agency/v19/sites", { project, brand });
    expect((await call(agent, "agency/v19/access", { folder, label: "North team", days: 91 })).status()).toBe(400);
    expect((await call(agent, "agency/v19/access", { folder, label: "North team", days: 7, host: "portal.studio.example" })).status()).toBe(409);
    await ok(agent, "agency/v19/whitelabel", { name: "Studio North", color: "#112233", footer: "Prepared by Studio", hideVendor: true });
    const grant = await ok(agent, "agency/v19/access", { folder, label: "North team", days: 7 });
    expect(grant.link).toMatch(/^\/portal\.html#access=[a-f0-9]{64}$/);
    const token = grant.link.split("=")[1];
    const portal = (data) => request.fetch(base + "/api/portal", { method: "POST", data });
    const view = await (await portal({ token, view: "client" })).json();
    expect(view).toMatchObject({
      view: "client",
      label: "North team",
      whitelabel: { name: "Studio North", hide_vendor: true },
      clients: [{ name: "Retail", brands: [{ name: "North Outdoor", sites: [{ name: "North" }] }] }],
    });
    expect(JSON.stringify(view)).not.toContain('"config"');
    expect(sqlite.prepare("SELECT count(*) n FROM agency_access WHERE token_hash=?").get(token).n).toBe(0);
    // A client token cannot act as a review or report capability.
    expect((await portal({ token })).status()).toBe(404);
    expect((await portal({ token, view: "client", review_id: randomUUID() })).status()).toBe(200);
    sqlite.prepare("UPDATE agency_access SET expires=1").run();
    expect((await portal({ token, view: "client" })).status()).toBe(404);
    const again = await ok(agent, "agency/v19/access", { folder, label: "North team", days: 1 });
    await ok(agent, "agency/v19/access/" + again.id, null, "DELETE");
    expect((await portal({ token: again.link.split("=")[1], view: "client" })).status()).toBe(404);
  });
});

test("approval replies reach the portal thread and reminders send without links", async ({
  request,
}) => {
  const sent = [];
  const mail = {
    PUBLIC_URL: "https://app.example",
    AGENCY_MAIL_URL: "https://mail.example",
    AGENCY_MAIL_TOKEN: key(),
    agencyMailFetch: async (url, init) => {
      sent.push({ key: init.headers["Idempotency-Key"], body: JSON.parse(init.body) });
      return new Response(null, { status: 202 });
    },
  };
  await fixture(
    request,
    async ({ owner, ok, call, project, sqlite, base }) => {
      const path = "projects/" + project;
      await ok(owner, path + "/controls", { approvals: true }, "PUT");
      await ok(owner, "agency/drafts", { ...layout, sites: [{ id: project, revision: 1 }] });
      const draft = await ok(owner, path + "/draft");
      await ok(owner, path + "/proposal", { updated: draft.updated });
      const review = await ok(owner, "agency", { ...branding, kind: "review", project, recipient: "client@example.org" });
      expect(sent).toHaveLength(1);
      await ok(owner, "agency/v19/reply", { link: review.id, message: "Updated vendor list as requested." });
      const token = review.link.split("#")[1];
      const info = await (await request.fetch(base + "/api/portal", { method: "POST", data: { token } })).json();
      expect(info.feedback).toMatchObject([{ section: "Agency reply" }]);
      expect((await call(owner, "agency/v19/reminders", { link: review.id, everyDays: 5 })).status()).toBe(400);
      await ok(owner, "agency/v19/reminders", { link: review.id, everyDays: 2 });
      const status = (await ok(owner, "agency/v19")).approvals[0];
      expect(status).toMatchObject({ status: "pending", comments: 1, every_days: 2 });
      const env = { ...mail, DB: DBof(sqlite) };
      await deliverAgency(env, Date.now());
      expect(sent).toHaveLength(1);
      const later = Date.now() + 2 * 86400000 + 1000;
      await deliverAgency(env, later);
      expect(sent).toHaveLength(2);
      expect(sent[1].body.subject).toMatch(/Reminder/);
      expect(sent[1].body.text).not.toContain(token);
      expect(sent[1].body.text).not.toContain("portal.html");
      await deliverAgency(env, later);
      expect(sent).toHaveLength(2);
      // Sign-off ends reminders.
      await request.fetch(base + "/api/portal/approve", { method: "POST", data: { token, review_id: review.review_id } });
      expect(sqlite.prepare("SELECT count(*) n FROM agency_reminders").get().n).toBe(0);
      expect((await ok(owner, "agency/v19")).approvals[0].status).toBe("approved");
    },
    mail,
  );
});

test("portal renders the white-label client view and print control", async ({
  page,
  request,
}) => {
  await fixture(request, async (ctx) => {
    const { agent, ok, project, base } = ctx;
    const { folder, brand } = await hierarchy(ctx, "viewer");
    await ok(agent, "agency/v19/sites", { project, brand });
    await ok(agent, "agency/v19/whitelabel", { name: "Studio North", color: "#112233", footer: "Prepared by Studio" });
    const { link } = await ok(agent, "agency/v19/access", { folder, label: "North team", days: 7 });
    await page.goto(base + link);
    await expect(page.locator("#brand")).toHaveText("Studio North");
    await expect(page.getByRole("heading", { name: "North Outdoor" })).toBeVisible();
    await expect(page.getByText("Attention")).toBeVisible();
    await expect(page.getByText("Prepared by Studio")).toBeVisible();
    await expect(page.getByRole("button", { name: "Print or save PDF" })).toBeVisible();
    expect(page.url()).not.toContain("access=");
    await expect(page).toHaveTitle("Studio North");
  });
});
