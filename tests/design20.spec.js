import { test, expect } from "@playwright/test";
import { local } from "../server/local.mjs";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import {
  validBrand,
  auditBrand,
  contrastWithWhite,
  textContrast,
} from "../public/index.js";
import { looks, looks20, lookGroups } from "../public/looks.js";

// Design tools v2: 60+ templates, local screenshot palettes and revision
// design comparison. Synthetic pages only. Evidence: .wrangler/design20/.
const out = ".wrangler/design20/";
mkdirSync(out, { recursive: true });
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

// The 1.9 gallery order. Shared templates and tests rely on it.
const v19 = "Orselle Maison Signal Index Riviera Nocturne Folio Journal Studio Graphite Atelier Orchid Aster Northwind Pixel Harbor Grove Bakehouse Vault Midnight Ledger Gazette Boutique Terminal Clinic Metro Paper Lagoon Monogram Arcade".split(" ");

test("gallery keeps the 1.9 order and grows to 60+ distinct, valid, legible templates", async ({ page }) => {
  expect(looks.length).toBeGreaterThanOrEqual(60);
  expect(looks.slice(0, v19.length).map((l) => l.name)).toEqual(v19);
  expect(looks.at(-1).name).toBe("Dusk");
  expect(looks.slice(v19.length, v19.length + looks20.length)).toEqual(looks20);
  expect(new Set(looks.map((l) => l.name)).size).toBe(looks.length);
  const sigs = looks.map((l) => JSON.stringify([l.theme, l.position, l.brand]));
  expect(new Set(sigs).size).toBe(looks.length);
  for (const l of looks) expect(validBrand(l.brand), l.name).toBeTruthy();
  for (const l of looks20) {
    const fails = auditBrand(l.brand, l.theme).filter((f) => f.level === "fail");
    expect(fails, l.name).toEqual([]);
    expect(contrastWithWhite(l.brand.accent), l.name).toBeGreaterThanOrEqual(4.5);
    if (l.brand.surface)
      expect(textContrast(l.brand.surface, l.brand.ink), l.name).toBeGreaterThanOrEqual(7);
  }
  // Variety: every layout and theme is represented in the new set.
  expect(new Set(looks20.map((l) => l.brand.layout)).size).toBe(7);
  expect(new Set(looks20.map((l) => l.theme))).toEqual(new Set(["light", "dark", "auto"]));

  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(base + "/banners.html");
  const cards = page.locator(".look-card");
  await expect(cards).toHaveCount(looks.length);
  const bar = page.getByRole("group", { name: "Filter templates" });
  await expect(bar.locator(".look-count")).toHaveText(looks.length + " of " + looks.length + " templates");
  await bar.getByRole("button", { name: "Dark" }).click();
  const dark = looks.filter((l) => lookGroups(l).has("dark")).length;
  await expect(page.locator(".look-card:visible")).toHaveCount(dark);
  await expect(bar.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
  await bar.getByRole("button", { name: "Modals" }).click();
  await expect(page.locator(".look-card:visible")).toHaveCount(
    looks.filter((l) => l.brand.layout === "modal").length,
  );
  await bar.getByRole("button", { name: "All" }).click();
  await expect(page.locator(".look-card:visible")).toHaveCount(looks.length);
  for (const name of ["Alpine", "Ember", "Civic", "Willow"]) {
    await page.click('[data-look="' + name + '"]');
    await expect(page.locator("#name")).toHaveText(name);
    await expect(page.frameLocator("#stage iframe").locator(".consentui dialog")).toBeVisible();
  }
  await page.screenshot({ path: out + "gallery.png" });
  expect(errors).toEqual([]);
});

test("palette math: dominant colors, accessible accents, legible text", async ({ page }) => {
  await page.goto(base + "/banners.html");
  const r = await page.evaluate(async () => {
    const { extractColors, suggestPalettes, accessibleAccent } = await import("/builder3.js");
    const px = (n, rgb) => Array.from({ length: n }, () => [...rgb, 255]).flat();
    const data = new Uint8ClampedArray([
      ...px(500, [255, 255, 255]),
      ...px(250, [29, 78, 216]),
      ...px(150, [251, 191, 36]),
      ...px(100, [40, 40, 44]),
      ...px(50, [0, 0, 0]).map((v, i) => (i % 4 === 3 ? 0 : v)),
    ]);
    const colors = extractColors(data);
    return { colors, palettes: suggestPalettes(colors), same: accessibleAccent("#1d4ed8"), empty: suggestPalettes([]) };
  });
  expect(r.colors[0].hex).toBe("#ffffff");
  expect(r.colors.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1, 2);
  expect(r.same).toBe("#1d4ed8");
  expect(r.empty).toEqual([]);
  expect(r.palettes.length).toBeGreaterThanOrEqual(2);
  for (const p of r.palettes) {
    expect(p.surface).toBe("#ffffff");
    expect(contrastWithWhite(p.accent)).toBeGreaterThanOrEqual(4.5);
    expect(textContrast(p.surface, p.ink)).toBeGreaterThanOrEqual(7);
    expect(validBrand({ ...looks[0].brand, accent: p.accent, surface: p.surface, ink: p.ink })).toBeTruthy();
  }
  expect(r.palettes[0]).toMatchObject({ source: "#1d4ed8", accent: "#1d4ed8", adjusted: false });
  const amber = r.palettes.find((p) => p.source === "#fbbf24");
  expect(amber.adjusted).toBe(true);
  expect(amber.accent).not.toBe("#fbbf24");
});

async function sample(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(base);
  await page.click("#sample");
  await expect(page.locator('#gNotice [data-edit="copyTitle"]')).toBeVisible();
  await page.locator("#builder3").evaluate((d) => (d.open = true));
  return errors;
}

test("screenshot palette stays in the tab and applies accessible colors", async ({ page, browser }) => {
  // A synthetic "site" screenshot: warm off-white page, orange brand header,
  // teal call to action and dark text.
  const site = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await site.setContent(
    '<body style="margin:0;background:#fbf7ef;font:20px sans-serif;color:#1e1b16">' +
      '<header style="height:120px;background:#f08a24"></header>' +
      '<main style="padding:40px"><h1>Bakery</h1><p>Fresh bread daily.</p>' +
      '<a style="display:inline-block;width:260px;height:70px;background:#14b8a6"></a></main></body>',
  );
  const buffer = await site.screenshot();
  await site.close();

  const errors = await sample(page);
  const sent = [];
  page.on("request", (r) => sent.push(r.method() + " " + r.url()));
  const panel = page.locator("#builder3");
  await expect(panel.getByText("never uploaded, saved or sent")).toBeVisible();
  await page.setInputFiles("#b3Shot", { name: "site.png", mimeType: "image/png", buffer });
  const items = panel.locator("#b3Palette li");
  await expect(items.first()).toBeVisible();
  // Decoding and sampling made no network request at all.
  expect(sent).toEqual([]);
  await expect(panel.locator(".b3-shot canvas")).toBeVisible();
  await expect(panel.locator(".b3-live")).toContainText("accessible palettes suggested");
  const pals = await items.evaluateAll((li) => li.map((e) => ({ ...e.dataset, text: e.textContent })));
  expect(pals.length).toBeGreaterThanOrEqual(2);
  for (const p of pals) {
    expect(contrastWithWhite(p.accent)).toBeGreaterThanOrEqual(4.5);
    expect(textContrast(p.surface, p.ink)).toBeGreaterThanOrEqual(7);
  }
  // The warm page background is the surface; the bright orange was darkened.
  expect(textContrast(pals[0].surface, "#fbf7ef")).toBeLessThan(1.1);
  expect(pals.some((p) => /darkened from/.test(p.text))).toBe(true);
  await expect(panel.locator("#b3Found li").first()).toBeVisible();
  await panel.locator("#b3Drop").scrollIntoViewIfNeeded();
  await panel.locator(".b3-section").filter({ has: page.locator("#b3Drop") }).screenshot({ path: out + "palette.png" });

  // Apply all colors: the 1.8 fields change, the preview and audit follow.
  const chosen = pals[0];
  await items.first().getByRole("button", { name: /^Use accent .* background/ }).click();
  await expect(page.locator("#accent")).toHaveValue(chosen.accent);
  await expect(page.locator("#surface")).toHaveValue(chosen.surface);
  await expect(page.locator("#ink")).toHaveValue(chosen.ink);
  await expect(panel.locator(".b3-live")).toContainText("Palette applied");
  await expect(panel.locator('#b3Audit li[data-code="accent"]')).toHaveAttribute("data-level", "pass");
  await expect(panel.locator('#b3Audit li[data-code="text"]')).toHaveAttribute("data-level", "pass");
  // Accent only.
  if (pals[1]) {
    await items.nth(1).getByRole("button", { name: /^Use accent [^,]*\(suggestion 2\)$/ }).click();
    await expect(page.locator("#accent")).toHaveValue(pals[1].accent);
    await expect(page.locator("#surface")).toHaveValue(chosen.surface);
  }
  // Nothing about the image was stored.
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  );
  expect(stored).not.toContain("data:image");
  expect(stored).not.toContain("site.png");

  // Drop and paste use the same local path. A bad file is refused clearly.
  await page.evaluate(async () => {
    const c = Object.assign(document.createElement("canvas"), { width: 40, height: 20 });
    const x = c.getContext("2d");
    x.fillStyle = "#ffffff";
    x.fillRect(0, 0, 40, 20);
    x.fillStyle = "#7c3aed";
    x.fillRect(0, 0, 16, 20);
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "drop.png", { type: "image/png" }));
    document.getElementById("b3Drop").dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await expect(items.first()).toHaveAttribute("data-surface", "#ffffff");
  await page.evaluate(async () => {
    const c = Object.assign(document.createElement("canvas"), { width: 30, height: 30 });
    const x = c.getContext("2d");
    x.fillStyle = "#101418";
    x.fillRect(0, 0, 30, 30);
    x.fillStyle = "#e11d48";
    x.fillRect(0, 0, 10, 30);
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "paste.png", { type: "image/png" }));
    document.getElementById("b3Drop").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(items.first()).toHaveAttribute("data-surface", "#101418");
  const darkInk = await items.first().getAttribute("data-ink");
  expect(textContrast("#101418", darkInk)).toBeGreaterThanOrEqual(7);
  await page.setInputFiles("#b3Shot", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hi") });
  await expect(panel.locator("#b3ShotHelp")).toContainText("Choose a PNG, JPEG, WebP or GIF screenshot");
  await panel.getByRole("button", { name: "Clear screenshot" }).click();
  await expect(items).toHaveCount(0);
  await expect(panel.locator(".b3-shot")).toBeHidden();
  await expect(page.locator("#b3Shot")).toBeFocused();
  expect(errors).toEqual([]);
});

test("revisions compare designs with the editor and with each other", async ({ page, request }) => {
  const origin = "https://compare.example";
  const data = {
    name: "Compare",
    origin,
    privacyUrl: origin + "/privacy",
    vendors: "Analytics only",
    locale: "en",
    purposes: ["analytics"],
    expiresInDays: 90,
    theme: looks[0].theme,
    position: looks[0].position,
    brand: looks[0].brand,
  };
  const created = await request.post(base + "/api/projects", { headers: auth, data });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const harbor = looks.find((l) => l.name === "Harbor");
  const put = (revision, patch) =>
    request.put(base + "/api/projects/" + id, { headers: auth, data: { ...data, ...patch, revision } });
  expect((await put(1, { theme: harbor.theme, position: harbor.position, brand: harbor.brand })).ok()).toBeTruthy();
  expect((await put(2, { theme: harbor.theme, position: harbor.position, brand: harbor.brand, name: "Compare renamed" })).ok()).toBeTruthy();

  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/snapshot", (route) => route.abort());
  await page.goto(base);
  await page.fill("#token", token);
  await page.click("#login button");
  await page.click("#projectsNav");
  await expect(page.locator("#projectsView")).toBeVisible();
  await page.evaluate(() => {
    const item = [...document.querySelectorAll("#projects .proj")].find((b) => b.textContent.includes("Compare"));
    if (!item?.classList.contains("selected")) item.click();
  });
  await expect(page.locator("[name=name]")).toHaveValue("Compare renamed");
  await page.locator("#versions").evaluate((d) => {
    d.hidden = false;
    d.open = true;
  });
  await page.click("#restore");
  const v1 = page.getByRole("button", { name: "Compare the design of v1 with the editor" });
  await expect(v1).toBeVisible();
  // Load stays the first button of each row (older flows click it).
  await expect(page.locator("#versionsList button").first()).toHaveClass(/\bversion\b/);
  await v1.click();
  const box = page.locator("#versionsCompare");
  await expect(box.locator("h3")).toBeFocused();
  await expect(box.locator("h3")).toHaveText("Design: v1 vs");
  await expect(box.locator("#cmpSummary")).toContainText(/\d+ design differences/);
  for (const key of ["layout", "accent", "position", "radius", "illustration"])
    await expect(box.locator('tr[data-key="' + key + '"]')).toHaveCount(1);
  const accentRow = box.locator('tr[data-key="accent"]');
  await expect(accentRow.locator("td").nth(0)).toHaveText(looks[0].brand.accent);
  await expect(accentRow.locator("td").nth(1)).toHaveText(harbor.brand.accent);
  await expect(box.locator("figure")).toHaveCount(2);
  await expect(box.locator('.cu-cmp-frame[data-layout="modal"]')).toHaveAttribute("aria-label", /Editor: modal/);
  await expect(box).toContainText("Also differs outside design: name");
  await box.screenshot({ path: out + "compare.png" });

  // Revision vs revision: v2 carries the same design as the editor.
  await box.locator("#cmpWith").selectOption({ label: "v2 · Compare" });
  await expect(page.locator("#versionsCompare #cmpSummary")).toContainText(/\d+ design differences/);
  await expect(page.locator("#versionsCompare #cmpWith")).toBeFocused();
  const v2 = page.getByRole("button", { name: "Compare the design of v2 with the editor" });
  await v2.click();
  await expect(page.locator("#versionsCompare #cmpSummary")).toHaveText("Same design");
  // An unsaved editor change shows up at once.
  await page.locator("#accent").evaluate((i) => {
    i.value = "#1d4ed8";
    i.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await v2.click();
  await expect(page.locator('#versionsCompare tr[data-key="accent"] td').nth(1)).toHaveText("#1d4ed8");
  // Close returns focus; Load from the comparison asks first.
  await page.locator("#versionsCompare").getByRole("button", { name: "Close comparison" }).click();
  await expect(page.locator("#versionsCompare")).toHaveCount(0);
  await expect(v2).toBeFocused();
  await v1.click();
  page.once("dialog", (d) => d.accept());
  await page.locator("#versionsCompare").getByRole("button", { name: "Load v1 in the editor" }).click();
  await expect(page.locator("[name=name]")).toHaveValue("Compare");
  await expect(page.locator("#accent")).toHaveValue(looks[0].brand.accent);
  expect(errors).toEqual([]);
});
