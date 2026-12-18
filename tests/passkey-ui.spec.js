import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";

test("Manage individual passkeys, recover and register again on a phone", async ({
  page,
  context,
}) => {
  const key = () => randomBytes(32).toString("hex");
  const env = {
    WORKSPACE_KEY: key(),
    SIGNING_KEY: key(),
    PUBLIC_SIGNUP: "true",
    DB_PATH: ":memory:",
  };
  const server = local(env);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = (env.PUBLIC_URL = "http://localhost:" + server.address().port);
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const authenticator = () =>
      cdp.send("WebAuthn.addVirtualAuthenticator", {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      });
    const first = await authenticator();
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(base);
    await page.click("#signup");
    await expect(page.locator("#recovery")).toBeVisible();
    const recovery = await page.inputValue("#recovery");
    await page.click("#finish");
    await expect(page.locator("#app")).toBeVisible();
    await page.reload();
    await expect(page.locator("#app")).toBeVisible();
    await page.click("#passkeyNav");
    const list = page.locator("#passkeyList"),
      modal = page.locator("dialog.pk-dialog[open]");
    const submit = () => modal.locator('[type="submit"]').click();
    await expect(list).toContainText("Current session");
    await list.getByRole("button", { name: /Rename/ }).click();
    await modal.getByLabel("Passkey name").fill("Work <laptop>");
    await submit();
    await expect(list).toContainText("Work <laptop>");
    await expect(list.locator("laptop")).toHaveCount(0);
    await page.click("#attach");
    await modal.getByLabel("Workspace recovery key").fill(recovery);
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog.pk-dialog")).toHaveCount(0);
    await expect(list.locator(".pk-row")).toHaveCount(1);
    await cdp.send("WebAuthn.removeVirtualAuthenticator", first);
    await authenticator();
    await page.click("#attach");
    await modal.getByLabel("Workspace recovery key").fill(recovery);
    await submit();
    await expect(list.locator(".pk-row")).toHaveCount(2);
    await expect(page.locator("dialog.pk-dialog")).toHaveCount(0);
    await expect(
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).resolves.toBeTruthy();
    await list
      .getByRole("button", { name: "Remove Passkey", exact: true })
      .click();
    await modal.getByLabel("Workspace recovery key").fill(key());
    await submit();
    await expect(list).toContainText(
      /Invalid workspace key|incorrect|could not verify/i,
    );
    await expect(list.locator(".pk-row")).toHaveCount(2);
    await list
      .getByRole("button", { name: "Remove Passkey", exact: true })
      .click();
    await modal.getByLabel("Workspace recovery key").fill(recovery);
    await submit();
    await expect(list.locator(".pk-row")).toHaveCount(1);
    await page.click("#projectsNav");
    await page.locator("[name=name]").fill("Unpublished project");
    await page.click("#passkeyNav");
    await list.getByRole("button", { name: "Remove Work <laptop>" }).click();
    await expect(modal).toContainText("unsaved project changes");
    await expect(modal).toContainText("last passkey");
    await expect(modal).toContainText("signs you out");
    await modal.getByLabel("Workspace recovery key").fill(recovery);
    await submit();
    await expect(page.locator("#signin")).toBeVisible();
    await page.fill("#token", recovery);
    await page.click("#login button");
    await page.click("#passkeyNav");
    await expect(list).toContainText("No passkeys yet");
    await page.click("#revoke");
    await expect(modal).toContainText("all dashboard domains");
    await modal.getByRole("button", { name: "Cancel" }).click();
    await page.click("#attach");
    await expect(list.locator(".pk-row")).toHaveCount(1);
    await page.click("#logout");
    await page.click("#signin");
    await expect(page.locator("#app")).toBeVisible();
    await page.reload();
    await expect(page.locator("#app")).toBeVisible();
    await page.click("#logout");
    await expect(page.locator("#signin")).toBeVisible();
    await page.reload();
    await expect(page.locator("#signin")).toBeVisible();
    await expect(page.locator("#app")).toBeHidden();
  } finally {
    server.close();
  }
});
