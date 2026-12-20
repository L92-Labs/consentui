import { test, expect } from "@playwright/test";
import { randomBytes, createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { local } from "../server/local.mjs";

const key = () => randomBytes(32).toString("hex");
const sha = (value) => createHash("sha256").update(value).digest("hex");
const migration = readFileSync(
  new URL("../server/operations.sql", import.meta.url),
  "utf8",
);
const site = (name) => ({
  name,
  origin: "https://example.org",
  privacyUrl: "https://example.org/privacy",
  vendors: "None",
  locale: "auto",
  position: "left",
  theme: "auto",
  purposes: ["analytics"],
  expiresInDays: 30,
});
let server, db, base, owner, token, other;
test.beforeEach(async ({}, info) => {
  token = key();
  other = key();
  const DB_PATH = info.outputPath("test.sqlite");
  server = local({ DB_PATH, WORKSPACE_KEY: token, SIGNING_KEY: key() });
  db = new DatabaseSync(DB_PATH);
  owner = db.prepare("SELECT id FROM workspaces").get().id;
  db.prepare("INSERT INTO workspaces VALUES(?,?)").run(
    sha(other),
    randomUUID(),
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterEach(async () => {
  db.close();
  await new Promise((resolve) => server.close(resolve));
});
function call(request, path, data, credential = token, headers = {}) {
  return request.fetch(base + "/api/" + path, {
    method: data ? "POST" : "GET",
    data: data ?? undefined,
    headers: { Authorization: "Bearer " + credential, ...headers },
  });
}

test("optional caps isolate owners and roll back multi-row restores and duplicates", async ({
  request,
}) => {
  const usage = async () => (await call(request, "operations")).json();
  expect(await usage()).toMatchObject({
    projects: 0,
    projectLimit: null,
    receipts: 0,
    audits: 0,
    grants: 0,
  });
  expect(
    (
      await call(request, "operations", null, other, {
        "X-ConsentUI-Workspace": owner,
      })
    ).ok(),
  ).toBe(false);
  db.exec(migration);
  db.prepare("INSERT INTO workspace_limits VALUES(?,?)").run(owner, 2);
  db.exec(migration);
  const { id } = await (await call(request, "projects", site("One"))).json();
  const batch = {
    format: "consentui-config-1",
    projects: [site("Two"), site("Three")],
  };
  expect((await call(request, "workspace/restore", batch)).status()).toBe(409);
  expect(await usage()).toMatchObject({ projects: 1, projectLimit: 2 });
  expect(db.prepare("SELECT count(*) AS n FROM history").get().n).toBe(1);
  const replies = await Promise.all(
    ["A", "B"].map((name) => call(request, "projects", site(name))),
  );
  expect(replies.filter((r) => r.ok())).toHaveLength(1);
  expect(
    (
      await call(request, "projects/" + id + "/duplicate", { name: "Copy" })
    ).ok(),
  ).toBe(false);
  expect((await call(request, "projects", site("Other"), other)).ok()).toBe(
    true,
  );
  expect(await usage()).toMatchObject({ projects: 2, projectLimit: 2 });
  db.prepare("UPDATE workspace_limits SET project_limit=0 WHERE owner=?").run(
    owner,
  );
  expect((await call(request, "projects", site("Over"))).status()).toBe(409);
  expect((await usage()).projects).toBe(2);
});

test("client export isolates one project, verifies locally and checks the restored copy", async ({
  page,
  request,
}) => {
  await call(request, "projects", site("Private"));
  await call(request, "projects", site("Client"));
  async function openWorkspace(credential) {
    await page.goto(base);
    await page.fill("#token", credential);
    await page.click("#login button");
    await page.click("#overviewNav");
    await page.click("#operationsPanel > summary");
    await expect(page.locator(".ops dd").first()).toHaveText("Free");
  }
  await openWorkspace(token);
  await page.getByText("Export a client notice", { exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download selected notice" }).click();
  const path = await (await download).path();
  const bytes = readFileSync(path);
  expect(JSON.parse(bytes).projects.map((p) => p.name)).toEqual(["Client"]);
  await expect(page.locator(".ops code")).toHaveText(sha(bytes));
  await page.evaluate(() => sessionStorage.clear());
  await page.context().clearCookies();
  await page.setViewportSize({ width: 375, height: 812 });
  await openWorkspace(other);
  await page.getByText("Verify and import a backup", { exact: true }).click();
  await page.locator(".ops input[type=file]").setInputFiles(path);
  const hash = page.getByLabel("Expected SHA-256");
  const verify = page.getByRole("button", { name: "Verify file" });
  const restore = page.getByRole("button", { name: "Import as new projects" });
  await hash.fill("0".repeat(64));
  await verify.click();
  await expect(page.locator(".ops")).toContainText("Checksum mismatch");
  await expect(restore).toBeHidden();
  await hash.fill(sha(bytes));
  await verify.click();
  await expect(restore).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    await (await call(request, "projects", null, other)).json(),
  ).toHaveLength(0);
  await restore.click();
  await expect(page.locator(".ops")).toContainText("1 new project verified");
  expect(
    await (await call(request, "projects", null, other)).json(),
  ).toHaveLength(1);
  expect(await (await call(request, "projects")).json()).toHaveLength(2);
});
