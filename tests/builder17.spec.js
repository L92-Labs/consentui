import { test, expect } from "@playwright/test";
import { local } from "../server/local.mjs";
import { randomBytes } from "node:crypto";

// Visual builder 2.0 (ConsentUI 1.7). See BUILDER.md.
let server, base;
const token = randomBytes(32).toString("hex");
const auth = { Authorization: "Bearer " + token };
test.beforeAll(async () => {
  server = local({
    WORKSPACE_KEY: token,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server.close());

const title = '#gNotice [data-edit="copyTitle"]';
const intro = '#gNotice [data-edit="copyIntro"]';
const recoveryKeys = (page) =>
  page.evaluate(() =>
    Object.keys(sessionStorage).filter((k) => k.startsWith("cu-b17:")),
  );
const fits = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function sample(page, width = 1280, height = 820) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width, height });
  await page.goto(base);
  await page.click("#sample");
  await expect(page.locator(title)).toBeVisible();
  return errors;
}
async function project(request, name) {
  const res = await request.post(base + "/api/projects", {
    headers: auth,
    data: {
      name,
      origin: "https://" + name.toLowerCase() + ".example",
      privacyUrl: "https://" + name.toLowerCase() + ".example/privacy",
      vendors: "Analytics only",
      locale: "auto",
      position: "left",
      theme: "auto",
      purposes: ["analytics"],
      expiresInDays: 90,
    },
  });
  expect(res.ok()).toBeTruthy();
  return res.json();
}
async function signIn(page, width = 1280, height = 820) {
  await page.setViewportSize({ width, height });
  await page.route("**/snapshot", (route) => route.abort());
  await page.goto(base);
  await page.fill("#token", token);
  await page.click("#login button");
  await page.click("#projectsNav");
  await expect(page.locator("#projectsView")).toBeVisible();
}
// The rail is collapsed at some widths: select through its button directly.
const openProject = (page, name) =>
  page.evaluate((n) => {
    const item = [...document.querySelectorAll("#projects .proj")].find((b) =>
      b.textContent.includes(n),
    );
    if (!item?.classList.contains("selected")) item.click();
  }, name);
const draft = (request, id) =>
  request
    .get(base + "/api/projects/" + id + "/draft", { headers: auth })
    .then((r) => r.json());

test("Inline heading and introduction editing keeps click-to-focus, locale and full undo", async ({
  page,
}) => {
  const errors = await sample(page);
  // Single click still focuses the matching inspector field.
  await page.click(title);
  await expect(page.locator("#copyTitle")).toBeFocused();
  const original = await page.locator(title).textContent();

  // Double click edits in place. Enter saves into the notice copy.
  await page.dblclick(title);
  const box = page.locator("#gNotice .b17-inline");
  await expect(box).toBeFocused();
  await expect(box).toHaveValue(original);
  await box.fill("Your privacy, your call");
  await expect(page.locator(title)).toHaveText("Your privacy, your call");
  await box.press("Enter");
  await expect(box).toHaveCount(0);
  await expect(page.locator(title)).toBeFocused();
  await expect(page.locator("#copyTitle")).toHaveValue(
    "Your privacy, your call",
  );
  await expect(page.locator("#b17Live")).toContainText("Heading saved");
  await expect(page.locator("#undoStyle")).toHaveAttribute(
    "aria-label",
    /Undo heading text/,
  );

  // Escape cancels without changing anything.
  await page.locator(title).focus();
  await page.keyboard.press("F2");
  await box.fill("Discard me");
  await box.press("Escape");
  await expect(page.locator(title)).toHaveText("Your privacy, your call");

  // Empty text is refused.
  await page.dblclick(title);
  await box.fill("   ");
  await box.press("Enter");
  await expect(page.locator(title)).toHaveText("Your privacy, your call");
  await expect(page.locator("#b17Live")).toContainText("cannot be empty");

  // Full undo/redo restores copy, which 1.6 design-only history could not.
  await page.click("#undoStyle");
  await expect(page.locator(title)).toHaveText(original);
  await expect(page.locator("#b17Live")).toContainText("Undid heading text");
  await page.click("#redoStyle");
  await expect(page.locator(title)).toHaveText("Your privacy, your call");

  // Explicit text mode: one click/tap edits the introduction in place.
  await page.click("#b17Inline");
  await expect(page.locator("#b17Inline")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.click(intro);
  await expect(box).toBeFocused();
  await box.fill("We ask before any analytics run.");
  await page.click("#canvasHint"); // blur saves
  await expect(page.locator(intro)).toHaveText(
    "We ask before any analytics run.",
  );
  await page.click("#b17Inline");

  // Locale: a French notice edits the French copy only.
  const locale = (lang) =>
    page.evaluate((value) => {
      const select = document.querySelector("[name=locale]");
      select.value = value;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }, lang);
  await locale("fr");
  await expect(page.locator("#gNotice")).toHaveAttribute("lang", "fr");
  const french = await page.locator(title).textContent();
  expect(french).not.toBe("Your privacy, your call");
  await page.dblclick(title);
  await expect(box).toHaveAttribute("lang", "fr");
  await box.fill("Vos choix de confidentialité");
  await box.press("Enter");
  await expect(page.locator("#copyLang")).toHaveValue("fr");
  await locale("en");
  await expect(page.locator(title)).toHaveText("Your privacy, your call");
  await locale("fr");
  await expect(page.locator(title)).toHaveText("Vos choix de confidentialité");

  // Sample projects never persist recovery drafts or offer server autosave.
  expect(await recoveryKeys(page)).toEqual([]);
  await expect(page.locator("#b17Autosave")).toBeHidden();
  expect(errors).toEqual([]);
});

test("Drag snaps the notice and the keyboard alternative matches, with shortcut undo", async ({
  page,
}) => {
  const errors = await sample(page);
  const handle = page.locator("#b17Move");
  const screen = page.locator("#gScreen");
  const start = await screen.getAttribute("data-position");
  await handle.focus();
  await page.keyboard.press("End");
  await expect(screen).toHaveAttribute("data-position", "right");
  await expect(handle).toHaveAttribute("aria-valuetext", "Right");
  await expect(page.locator("input[name=position][value=right]")).toBeChecked();
  await page.keyboard.press("ArrowLeft");
  await expect(screen).toHaveAttribute("data-position", "center");
  await expect(page.locator("#b17Live")).toContainText("moved center");

  // Pointer drag to the left third shows guides and snaps left.
  const land = await page.locator("#gScreen .land").boundingBox();
  const grip = await handle.boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(land.x + land.width * 0.1, grip.y + 4, { steps: 8 });
  await expect(page.locator(".b17-guides")).toBeVisible();
  await expect(page.locator('.b17-guides [data-snap="left"]')).toHaveClass(
    /on/,
  );
  await page.mouse.up();
  await expect(page.locator(".b17-guides")).toBeHidden();
  await expect(screen).toHaveAttribute("data-position", "left");
  await expect(page.locator("#b17Live")).toContainText("snapped left");

  // Ctrl+Z / Ctrl+Shift+Z outside text fields walk the same history.
  await handle.focus();
  await page.keyboard.press("Control+z");
  await expect(screen).toHaveAttribute("data-position", "center");
  await page.keyboard.press("Control+Shift+z");
  await expect(screen).toHaveAttribute("data-position", "left");
  // Inside text fields the browser keeps native text undo.
  await page.locator("[name=vendors]").focus();
  await page.keyboard.press("Control+z");
  await expect(screen).toHaveAttribute("data-position", "left");
  expect(start).toBeTruthy();
  expect(errors).toEqual([]);
});

test("Full undo covers non-design settings typed in the inspector", async ({
  page,
}) => {
  await sample(page);
  const vendors = page.locator("[name=vendors]");
  const before = await vendors.inputValue();
  await vendors.fill("Plausible Analytics, hosted in the EU.");
  await expect(page.locator("#undoStyle")).toBeEnabled();
  await page.click("#undoStyle");
  await expect(vendors).toHaveValue(before);
  await page.click("#redoStyle");
  await expect(vendors).toHaveValue("Plausible Analytics, hosted in the EU.");
});

test("Recovery drafts stay private to the tab, scoped by workspace and revision", async ({
  page,
  request,
}) => {
  const site = await project(request, "Harbour");
  await signIn(page);
  await openProject(page, "Harbour");
  await expect(page.locator("#projectTitle")).toHaveText("Harbour");
  await page.locator("[name=vendors]").fill("Recovered disclosure text");
  await expect
    .poll(() => recoveryKeys(page), { timeout: 5000 })
    .toHaveLength(1);
  const [k] = await recoveryKeys(page);
  // Key: hashed scope + project + revision. No secret, name or origin in it.
  expect(k).toMatch(new RegExp("^cu-b17:[a-f0-9]{16}:" + site.id + ":1$"));
  expect(k).not.toContain(token);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).some((x) => x.includes("b17")),
    ),
  ).toBe(false);

  // A reload in the same tab offers the changes; nothing was published.
  page.on("dialog", (d) => d.accept());
  await page.reload();
  // Local server: no persisted tab handle, so sign in again (same account scope).
  if (await page.locator("#token").isVisible()) {
    await page.fill("#token", token);
    await page.click("#login button");
    await page.click("#projectsNav");
  }
  await openProject(page, "Harbour");
  await expect(page.locator("#b17Recover")).toBeVisible();
  await expect(page.locator("#b17Recover")).toContainText(
    "Nothing was published",
  );
  await expect(page.locator("[name=vendors]")).toHaveValue("Analytics only");
  await page.click("#b17Recover >> text=Restore");
  await expect(page.locator("[name=vendors]")).toHaveValue(
    "Recovered disclosure text",
  );
  await expect(page.locator("#shortState")).toHaveText("Unsaved");
  // Undo returns to the published settings.
  await page.click("#undoStyle");
  await expect(page.locator("[name=vendors]")).toHaveValue("Analytics only");
  await page.click("#redoStyle");

  // Publishing a new revision drops the old revision's recovery draft.
  await page.click("#save");
  await expect(page.locator("#saveState")).toContainText("revision 2");
  await expect.poll(() => recoveryKeys(page)).toEqual([]);
  expect((await draft(request, site.id)) ?? null).toBeNull();

  // Another tab (new sessionStorage) sees nothing.
  const other = await page.context().newPage();
  await other.goto(base);
  expect(await recoveryKeys(other)).toEqual([]);
  await other.close();
});

test("Server draft autosave is opt-in and never overwrites a draft it does not own", async ({
  page,
  request,
}) => {
  const site = await project(request, "Quay");
  await signIn(page);
  await openProject(page, "Quay");
  await expect(page.locator("#projectTitle")).toHaveText("Quay");
  const toggle = page.locator("#b17Autosave");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-checked", "false");

  // Off by default: edits never reach the server.
  await page.locator("[name=vendors]").fill("Local only edit");
  await page.waitForTimeout(3200);
  expect(await draft(request, site.id)).toBeNull();

  // Someone else saves a draft first. Declining keeps it untouched.
  const config = (
    await (await request.get(base + "/api/projects", { headers: auth })).json()
  ).find((p) => p.id === site.id).config;
  const theirs = await request.put(
    base + "/api/projects/" + site.id + "/draft",
    {
      headers: auth,
      data: {
        revision: 1,
        updated: null,
        config: { ...config, vendors: "Their draft" },
      },
    },
  );
  expect(theirs.ok()).toBeTruthy();
  const { updated } = await theirs.json();
  page.once("dialog", (d) => d.dismiss());
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.locator("#b17SaveNote")).toContainText("saved draft kept");
  expect((await draft(request, site.id)).config.vendors).toBe("Their draft");

  // Explicit consent adopts it; autosave then writes after a pause.
  page.once("dialog", (d) => d.accept());
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect
    .poll(async () => (await draft(request, site.id)).config.vendors, {
      timeout: 8000,
    })
    .toBe("Local only edit");
  await expect(page.locator("#b17SaveNote")).toContainText("Draft autosaved");

  // Manual Save draft reuses the autosave token instead of failing with 409.
  await page.locator("[name=vendors]").fill("Manual save text");
  await page.click("#draftLink");
  await expect(page.locator("#status")).toContainText("Draft saved");
  expect((await draft(request, site.id)).config.vendors).toBe(
    "Manual save text",
  );

  // A concurrent writer changes the draft: autosave pauses, nothing is overwritten.
  const current = await draft(request, site.id);
  const race = await request.put(base + "/api/projects/" + site.id + "/draft", {
    headers: auth,
    data: {
      revision: 1,
      updated: current.updated,
      config: { ...config, vendors: "Other tab" },
    },
  });
  expect(race.ok()).toBeTruthy();
  await page.locator("[name=vendors]").fill("Late local text");
  await expect(toggle).toHaveAttribute("aria-checked", "false", {
    timeout: 8000,
  });
  await expect(page.locator("#b17SaveNote")).toContainText("paused");
  expect((await draft(request, site.id)).config.vendors).toBe("Other tab");
  expect(updated).toBeGreaterThan(0);
});

for (const [name, width, height] of [
  ["desktop", 1440, 900],
  ["tablet", 820, 1180],
  ["mobile", 390, 844],
])
  test(
    "Builder controls fit and stay reachable on " + name,
    async ({ page }) => {
      const errors = await sample(page, width, height);
      // Stacked phones show a compact strip until the canvas is expanded.
      if ((await page.locator("#canvasToggle").textContent()) === "Expand")
        await page.click("#canvasToggle");
      await expect(page.locator("#b17Inline")).toBeVisible();
      await expect(page.locator("#b17Move")).toBeVisible();
      const grip = await page.locator("#b17Move").boundingBox();
      expect(grip.width).toBeGreaterThanOrEqual(44);
      expect(await fits(page)).toBe(true);
      // Touch-friendly path: explicit text mode, then a single tap edits.
      await page.click("#b17Inline");
      await page.locator(title).click();
      const metrics = await page.locator(title).evaluate((button) => {
        const editor = document.querySelector("#gNotice .b17-inline");
        return [button, editor].map((node) => {
          const css = getComputedStyle(node);
          return [
            css.fontSize,
            css.fontWeight,
            css.textAlign,
            Math.round(node.getBoundingClientRect().height),
          ];
        });
      });
      expect(metrics[1]).toEqual(metrics[0]);
      await expect(page.locator("#gNotice .b17-inline")).toBeFocused();
      await page.keyboard.press("Escape");
      expect(await fits(page)).toBe(true);
      await page.screenshot({
        path: ".wrangler/builder17/shots/" + name + ".png",
      });
      expect(errors).toEqual([]);
    },
  );
