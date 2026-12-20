// Dashboard shell 20: red identity, /home/ + /checker/ navigation, individual
// vs agency onboarding, English/French shell copy and empty states.
// Local server and in-memory DB only; each test gets its own server because
// the sign-in rate limit trips after a few logins on one server.
import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";

let server, base, token;
test.beforeEach(async () => {
  token = randomBytes(32).toString("hex");
  server = local({
    WORKSPACE_KEY: token,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterEach(() => server.close());
test.use({ reducedMotion: "reduce" });

async function signIn(page) {
  await page.fill("#token", token);
  await page.click("#login button");
  await expect(page.locator("#app")).toBeVisible({ timeout: 15000 });
}
// Visible shell targets under 24px (WCAG 2.2 2.5.8); inline sentence links exempt.
const smallTargets = (page, scope) =>
  page.evaluate((scope) => {
    const out = [];
    for (const el of document.querySelectorAll(
      scope.map((s) => s + " :is(a[href], button, input[type=radio])").join(","),
    )) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (el.tagName === "A" && getComputedStyle(el).display === "inline") continue;
      const box = el.type === "radio" ? el.closest("label").getBoundingClientRect() : r;
      if (box.width < 24 || box.height < 24)
        out.push(el.tagName + " " + el.textContent.trim().slice(0, 20));
    }
    return out;
  }, scope);

test("signed-out shell links home and checker and reflows at every width", async ({
  page,
}) => {
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(base);
    await expect(page.locator("#token")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      "overflow at " + width,
    ).toBeLessThanOrEqual(0);
    expect(await smallTargets(page, [".topbar", "#welcome", ".foot"]), String(width)).toEqual([]);
    const top = page.getByRole("navigation", { name: "ConsentUI", exact: true });
    const explore = page.getByRole("navigation", { name: "Explore ConsentUI" });
    const links = width > 760 ? top : explore;
    await expect(links).toBeVisible();
    await expect(width > 760 ? explore : top).toBeHidden();
    await expect(links.locator('a[href="/home/"]')).toBeVisible();
    await expect(links.locator('a[href="/checker/"]')).toBeVisible();
    await expect(page.locator('.foot a[href="/home/"]')).toBeVisible();
    await expect(page.locator('.foot a[href="/checker/"]')).toBeVisible();
    await expect(page.locator(".brand")).toHaveAttribute("href", "/home/");
  }
  // Red identity: the brand accent drives the eyebrow and the selected audience.
  const red = await page.evaluate(() => {
    const [r, g, b] = getComputedStyle(document.querySelector("#welcome .eyebrow"))
      .color.match(/\d+/g)
      .map(Number);
    return r > 150 && g < 90 && b < 80;
  });
  expect(red).toBe(true);
});

test("audience choice switches onboarding copy by keyboard and persists", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  const group = page.getByRole("group", { name: "Who are you setting up for?" });
  const mine = group.getByRole("radio", { name: /My own sites/ });
  const clients = group.getByRole("radio", { name: /Client sites/ });
  await expect(mine).toBeChecked();
  await expect(page.locator("#welcomeSteps li")).toHaveCount(3);
  await expect(page.locator("#welcomeSteps")).toHaveAccessibleName("How it works");
  await expect(page.locator("#welcomeSteps")).toContainText("Install and verify");
  await mine.focus();
  await page.keyboard.press("ArrowRight");
  await expect(clients).toBeChecked();
  await expect(page.locator("#welcomeLede")).toContainText("every client");
  await expect(page.locator("#welcomeSteps")).toContainText("Add a space per client");
  const outline = await page
    .locator(".audience label:has(:checked)")
    .evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe("none");
  await page.reload();
  await expect(clients).toBeChecked();
  await expect(page.locator("#welcomeSteps")).toContainText("Share branded reports");
  // Existing entry points still work.
  await expect(page.locator("#sample")).toBeVisible();
  await expect(page.locator("#token")).toHaveAccessibleName(/Workspace key/);
});

test("French shell: welcome, navigation and footer, persisted and reversible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(base);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  const lang = page.locator("#uiLang");
  await expect(lang).toHaveAccessibleName(/Français/);
  await expect(lang).toHaveAttribute("lang", "fr");
  await lang.click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator("#welcome h1")).toHaveText("Le consentement,au même endroit.");
  await expect(page.locator("#sample")).toContainText("Essayer un projet");
  await expect(page.locator("#token")).toHaveAccessibleName(/Clé d’espace/);
  await expect(page.getByRole("group", { name: /Pour qui/ })).toBeVisible();
  await expect(page.locator('.foot a[href="/checker/"]')).toHaveText("Vérificateur gratuit");
  await expect(lang).toHaveAccessibleName(/English/);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  // Signed in: the dashboard navigation and view title follow the language.
  await signIn(page);
  await expect(page.locator("#projectsNav")).toHaveText("Projets");
  await expect(page.locator("#overviewNav")).toHaveText("Aperçu");
  await expect(page.getByRole("navigation", { name: "Tableau de bord" })).toBeVisible();
  await expect(page.locator("#logout")).toHaveText("Déconnexion");
  // Brand, language, theme and sign-out keep one row at 320px.
  const rows = await page.evaluate(() => {
    const b = document.querySelector(".brand").getBoundingClientRect(),
      t = document.querySelector(".tools").getBoundingClientRect();
    return [t.top < b.bottom, document.documentElement.scrollWidth <= innerWidth];
  });
  expect(rows).toEqual([true, true]);
  expect(
    await page.locator("#views").evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await page.click("#overviewNav");
  await expect(page.locator("#viewTitle")).toHaveText("Aperçu");
  await page.locator("#uiLang").click();
  await expect(page.locator("#viewTitle")).toHaveText("Overview");
  await expect(page.locator("#projectsNav")).toHaveText("Projects");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("empty workspace: start guide switches individual vs agency and opens client workspaces", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(base);
  await signIn(page);
  await page.click("#overviewNav");
  await expect(page.locator("#overview")).toContainText("No sites yet");
  const guide = page.getByRole("region", { name: "Get started" });
  await expect(guide).toBeVisible();
  await expect(guide.locator("#startSteps > li")).toHaveCount(3);
  const switcher = guide.getByRole("group", { name: "Workspace type" });
  const mine = switcher.getByRole("button", { name: "My own sites" });
  const clients = switcher.getByRole("button", { name: "Client sites" });
  await expect(mine).toHaveAttribute("aria-pressed", "true");
  await expect(guide.locator('a[href="/checker/"]')).toBeVisible();
  await clients.click();
  await expect(clients).toHaveAttribute("aria-pressed", "true");
  await expect(mine).toHaveAttribute("aria-pressed", "false");
  await expect(guide).toContainText("Add a client workspace");
  const open = guide.getByRole("button", { name: "Open client workspaces" });
  const info = guide.locator('a[href="/home/"]');
  await expect(open.or(info)).toBeVisible();
  if (await open.isVisible()) {
    await open.click();
    await expect(page.locator("#agency")).toHaveAttribute("open", "");
  }
  // The rail mentions client projects once the agency audience is chosen.
  await page.click("#projectsNav");
  await expect(page.locator(".rail-empty")).toContainText("per client site");
  // Signed in, the brand returns to Overview instead of leaving the app.
  await page.locator(".brand").click();
  await expect(page.locator("#overviewView")).toBeVisible();
  await expect(page).toHaveURL(new RegExp("^" + base + "/?$"));
});

test("records empty state offers install steps and the free checker; guide hides with projects", async ({
  page,
  request,
}) => {
  const res = await request.post(base + "/api/projects", {
    headers: { Authorization: "Bearer " + token },
    data: {
      name: "Shop",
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
  expect(res.ok()).toBeTruthy();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  await signIn(page);
  await expect(page.locator("#overviewView")).toBeVisible();
  await expect(page.locator("#startGuide")).toBeHidden();
  await page.click("#projectsNav");
  await page.click("[data-tab=audit]");
  const blank = page.locator("#rows .blank");
  await expect(blank).toContainText("No receipts yet");
  await expect(blank.locator('a[href="/checker/"]')).toBeVisible();
  await blank.getByRole("button", { name: "Open install steps" }).click();
  await expect(page.locator("#install")).toBeVisible();
  await expect(page.locator("#audit")).toBeHidden();
});
