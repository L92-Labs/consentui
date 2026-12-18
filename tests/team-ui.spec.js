import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";

test("Workspace tools support keyboard navigation, private keys and narrow screens", async ({
  page,
  request,
}) => {
  const token = randomBytes(32).toString("hex");
  const server = local({
    WORKSPACE_KEY: token,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = "http://127.0.0.1:" + server.address().port;
    const result = await request.post(base + "/api/projects", {
      headers: { Authorization: "Bearer " + token },
      data: {
        name: "Workspace dashboard",
        origin: "https://shop.example",
        privacyUrl: "https://shop.example/privacy",
        vendors: "Analytics only",
        locale: "auto",
        position: "left",
        theme: "auto",
        purposes: ["analytics"],
        expiresInDays: 90,
      },
    });
    expect(result.ok()).toBeTruthy();
    await page.goto(base);
    await page.fill("#token", token);
    await page.click("#login button");
    await page.click("#overviewNav");
    const panel = page.locator("#governance");
    const button = (name) => panel.getByRole("button", { name, exact: true });
    const tool = (name) => panel.getByRole("radio", { name, exact: true });
    const fits = async () =>
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    await page.locator("#accessPanel > summary").press("Enter");
    const label = panel.getByLabel("Teammate label");
    await label.fill("Review team");
    await label.press("Enter");
    const invite = panel.getByLabel(/Share this workspace key/);
    await expect(invite).toBeFocused();
    await button("Hide key").click();
    await expect(invite).toHaveCount(0);
    await expect(label).toBeFocused();
    await panel
      .getByText("Organization and publishing controls", { exact: true })
      .press("Space");
    await tool("Account workspaces").focus();
    await page.keyboard.press("ArrowDown");
    await expect(button("Require approval")).toBeVisible();
    await button("Require approval").click();
    await expect(button("Require approval")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await button("Review submitted notice").click();
    await expect(panel.getByText("No pending proposal.")).toBeVisible();
    await panel.getByLabel("Copy name").fill("Staging copy");
    await button("Duplicate project").click();
    await expect(page.locator("#projects")).toContainText("Staging copy");
    await expect(page.locator("#projectCount")).toHaveText("2");
    await page.setViewportSize({ width: 320, height: 720 });
    await page.click("#night");
    for (const name of [
      "Project publishing",
      "Permanent team access",
      "Configuration backup",
      "Organization",
      "Project API keys",
    ]) {
      await tool(name).press("Space");
      await expect(
        panel.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
      await fits();
    }
    await panel.getByLabel("Key name").fill("Deploy");
    await button("Issue scoped key").click();
    await expect(
      panel.getByText("Select at least one permission."),
    ).toBeVisible();
    await page.keyboard.press("Space");
    await button("Issue scoped key").click();
    await expect(panel.getByLabel("Copy key now")).toBeFocused();
    await expect(panel.getByLabel("Key name")).toBeDisabled();
    await fits();
    await button("Hide and refresh keys").click();
    await expect(panel.getByLabel("Copy key now")).toHaveCount(0);
    await tool("Active access grants").press("Space");
    await expect(panel.getByText("Deploy")).toBeVisible();
    await fits();
    await tool("Admin audit trail").press("Space");
    await button("Load latest actions").click();
    await expect(
      panel.getByRole("list", { name: "Latest actions" }),
    ).toBeFocused();
    await fits();
    await panel
      .getByText("Recovery and deletion", { exact: true })
      .press("Enter");
    await button("Prepare replacement key").click();
    await expect(
      panel.getByText("Enter the current recovery key."),
    ).toBeVisible();
    await fits();
  } finally {
    server.close();
  }
});
