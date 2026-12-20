import { test, expect } from "@playwright/test";
import { local } from "../server/local.mjs";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

// Visual builder 3.0 (ConsentUI 1.9). See BUILDER.md. Synthetic pages only.
let server, base;
const token = randomBytes(32).toString("hex");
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

// A synthetic visitor site that loads the built SDK from public/.
const site = "https://shop.test";
async function visitor(page, width = 1280) {
  await page.setViewportSize({ width, height: 800 });
  await page.route(site + "/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><link rel="stylesheet" href="/style.css"><body><main>Shop</main></body>',
      });
    const file = new URL("../public" + path, import.meta.url);
    try {
      return route.fulfill({
        body: readFileSync(file),
        contentType: path.endsWith(".js")
          ? "text/javascript"
          : path.endsWith(".css")
            ? "text/css"
            : path.endsWith(".svg")
              ? "image/svg+xml"
              : path.endsWith(".woff2")
                ? "font/woff2"
                : "application/octet-stream",
      });
    } catch {
      return route.fulfill({ status: 404 });
    }
  });
  await page.goto(site + "/");
}
const mount = (page, brand, extra = {}) =>
  page.evaluate(
    async ([brand, extra]) => {
      const sdk = await import("/index.js");
      document.querySelector(".consentui")?.remove();
      window.cu = sdk.mountConsent({
        policyVersion: "v1",
        storageKey: "t" + Math.random(),
        volatile: true,
        vendors: "Analytics.",
        privacyUrl: "/privacy",
        purposes: ["analytics", "preferences"],
        onChange() {},
        brand,
        ...extra,
      });
    },
    [brand, extra],
  );
const v18 = {
  accent: "#293b44",
  radius: 8,
  font: "system",
  layout: "panel",
  logo: "/b3/logo-aster.svg",
};

test("old designs validate and render exactly as before", async ({ page }) => {
  await visitor(page);
  const r = await page.evaluate(async (b) => {
    const { validBrand, cleanBrand } = await import("/index.js");
    return {
      ok: validBrand(b),
      clean: cleanBrand({ ...b, junk: 1 }),
      order3: validBrand({ ...b, order: ["policy", "heading", "message"] }),
    };
  }, v18);
  expect(r.ok && r.order3).toBe(true);
  expect(r.clean).toEqual(v18);
  await mount(page, v18);
  // 1.8 placed the logo first and kept the three blocks in default order.
  const kids = await page.$$eval(".consentui dialog > *", (els) =>
    els.slice(0, 4).map((e) => e.tagName + (e.className ? "." + e.className : "")),
  );
  expect(kids).toEqual(["IMG.cu-logo", "STRONG", "P", "A"]);
  expect(await page.getAttribute(".consentui", "data-layout")).toBe("panel");
});

test("safe CSS subset: allowlisted declarations only, scoped to the notice", async ({ page }) => {
  await visitor(page);
  const verdicts = await page.evaluate(async (b) => {
    const { validBrand } = await import("/index.js");
    const t = (parts) => validBrand({ ...b, parts });
    return {
      ok: t({ heading: { "letter-spacing": "0.04em", "text-transform": "uppercase" } }),
      url: t({ dialog: { "background-color": "url(x)" } }),
      importantly: t({ heading: { color: "#000 !important" } }),
      inject: t({ heading: { color: "red;}body{display:none" } }),
      unknownProp: t({ heading: { position: "fixed" } }),
      unknownPart: t({ body: { color: "#000000" } }),
      varFn: t({ heading: { color: "var(--x)" } }),
      expression: t({ heading: { "font-weight": "expression(alert(1))" } }),
      lowContrast: t({ dialog: { "background-color": "#ffffff" }, heading: { color: "#eeeeee" } }),
      badButton: t({ primary: { color: "#ffffff", "background-color": "#eeeeee" } }),
    };
  }, v18);
  expect(verdicts).toEqual({
    ok: true,
    url: false,
    importantly: false,
    inject: false,
    unknownProp: false,
    unknownPart: false,
    varFn: false,
    expression: false,
    lowContrast: false,
    badButton: false,
  });
  await mount(page, {
    ...v18,
    parts: {
      heading: { "text-transform": "uppercase" },
      primary: { "border-radius": "999px" },
    },
  });
  expect(await page.$eval(".consentui dialog > strong", (e) => getComputedStyle(e).textTransform)).toBe("uppercase");
  // No stylesheet was added and the host page is untouched.
  expect(await page.evaluate(() => document.querySelectorAll("style").length)).toBe(0);
  expect(await page.$eval("main", (e) => getComputedStyle(e).textTransform)).toBe("none");
  const accept = page.locator(".consentui button", { hasText: "Accept" }).first();
  await expect(accept).toHaveCSS("border-radius", "999px");
});

test("device styles follow the visitor viewport and live resizes", async ({ page }) => {
  await visitor(page, 1280);
  const brand = {
    ...v18,
    illustration: "/b3/wave.svg",
    devices: { mobile: { layout: "drawer", radius: 0, hideIllustration: true }, tablet: { layout: "bar" } },
  };
  await mount(page, brand);
  const root = page.locator(".consentui");
  await expect(root).toHaveAttribute("data-device", "desktop");
  await expect(root).toHaveAttribute("data-layout", "panel");
  await expect(page.locator(".cu-illustration")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(root).toHaveAttribute("data-device", "mobile");
  await expect(root).toHaveAttribute("data-layout", "drawer");
  await expect(page.locator(".cu-illustration")).toBeHidden();
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(root).toHaveAttribute("data-layout", "bar");
  // Forced device for previews.
  await mount(page, brand, { device: "mobile" });
  await expect(page.locator(".consentui")).toHaveAttribute("data-layout", "drawer");
  const bad = await page.evaluate(async (b) => {
    const { validBrand } = await import("/index.js");
    return [
      validBrand({ ...b, devices: { watch: {} } }),
      validBrand({ ...b, devices: { mobile: { radius: 99 } } }),
      validBrand({ ...b, devices: { mobile: { color: "red" } } }),
    ];
  }, v18);
  expect(bad).toEqual([false, false, false]);
});

test("custom font, illustration composition and preference styles render for visitors", async ({ page }) => {
  await visitor(page);
  await mount(page, {
    ...v18,
    typeface: { family: "Schibsted Grotesk", src: "/schibsted.woff2", fallback: "serif" },
    illustration: "/b3/shield.svg",
    order: ["heading", "illustration", "message", "logo", "policy"],
    prefs: { control: "pill", cards: true, columns: 2 },
  });
  const kids = await page.$$eval(".consentui dialog > *", (els) =>
    els.slice(0, 5).map((e) => e.className || e.tagName),
  );
  expect(kids).toEqual(["STRONG", "cu-illustration", "P", "cu-logo", "A"]);
  const font = await page.$eval(".consentui", (e) => e.style.fontFamily);
  expect(font).toContain("Schibsted Grotesk");
  expect(font).toContain("Georgia");
  await page.waitForFunction(() => [...document.fonts].some((f) => f.family.includes("Schibsted") && f.status === "loaded"));
  await expect(page.locator(".consentui")).toHaveAttribute("data-pref-control", "pill");
  await page.getByRole("button", { name: /Customize|Manage|Settings|Choose/i }).first().click();
  const box = page.locator('.cu-fields input[name="analytics"]');
  await box.focus();
  await page.keyboard.press("Space");
  await expect(box).toBeChecked();
  const rejects = await page.evaluate(async (b) => {
    const { validBrand } = await import("/index.js");
    return [
      validBrand({ ...b, typeface: { family: "x;}body{", src: "/a.woff2" } }),
      validBrand({ ...b, typeface: { family: "Brand", src: "https://evil.test/a.woff2" } }),
      validBrand({ ...b, illustration: "//evil.test/a.svg" }),
      validBrand({ ...b, illustration: "/../a.svg" }),
      validBrand({ ...b, order: ["heading", "message"] }),
      validBrand({ ...b, prefs: { control: "slider" } }),
    ];
  }, v18);
  expect(rejects).toEqual([false, false, false, false, false, false]);
});

test("gallery offers 30+ distinct valid looks that render", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/banners.html");
  const names = await page.$$eval("[data-look]", (els) => els.map((e) => e.dataset.look));
  expect(names.length).toBeGreaterThanOrEqual(30);
  expect(new Set(names).size).toBe(names.length);
  const sigs = await page.evaluate(async () => {
    const { looks } = await import("/looks.js");
    const { validBrand } = await import("/index.js");
    return looks.map((l) => [validBrand(l.brand), JSON.stringify([l.theme, l.position, l.brand])]);
  });
  expect(sigs.every(([ok]) => ok)).toBe(true);
  expect(new Set(sigs.map(([, s]) => s)).size).toBe(sigs.length);
  for (const name of ["Harbor", "Pixel", "Grove"]) {
    await page.click('[data-look="' + name + '"]');
    await expect(page.locator("#name")).toHaveText(name);
    const frame = page.frameLocator("#stage iframe");
    await expect(frame.locator(".consentui dialog")).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("audit reports live accessibility findings", async ({ page }) => {
  await visitor(page);
  const r = await page.evaluate(async (b) => {
    const { auditBrand } = await import("/index.js");
    return {
      good: auditBrand(b).filter((f) => f.level === "fail").length,
      bad: auditBrand({ ...b, accent: "#dddddd" }).map((f) => f.level + ":" + f.code),
      modal: auditBrand({ ...b, devices: { mobile: { layout: "modal" } } }).some((f) => f.code === "mobile-modal"),
    };
  }, v18);
  expect(r.good).toBe(0);
  expect(r.bad).toContain("fail:accent");
  expect(r.modal).toBe(true);
});

test("builder 3.0 panel: drag/keyboard composition, devices, safe CSS, presets, saved config", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(base);
  await page.click("#sample");
  await expect(page.locator('#gNotice [data-edit="copyTitle"]')).toBeVisible();
  const panel = page.locator("#builder3");
  await panel.evaluate((d) => (d.open = true));
  await expect(panel.locator("#b3Score")).toContainText(/pass|check|fix/i);
  // Illustration joins the composition list.
  await panel.getByLabel("Illustration", { exact: true }).selectOption("/b3/shield.svg");
  const blocks = () => panel.locator(".b3-block").evaluateAll((els) => els.map((e) => e.dataset.block));
  await expect.poll(blocks).toContain("illustration");
  // Keyboard: move illustration down one with Alt+ArrowDown.
  const start = await blocks();
  await panel.locator('.b3-block[data-block="illustration"]').focus();
  await page.keyboard.press("Alt+ArrowDown");
  const moved = await blocks();
  expect(moved.indexOf("illustration")).toBe(start.indexOf("illustration") + 1);
  await expect(panel.locator('.b3-block[data-block="illustration"]')).toBeFocused();
  await expect(panel.locator(".b3-live")).toContainText("moved to position");
  // Pointer: drag the policy link to the top.
  await panel.locator('.b3-block[data-block="policy"]').dragTo(panel.locator(".b3-block").first());
  await expect.poll(async () => (await blocks())[0]).toBe("policy");
  // Device style: phone layout drawer.
  await panel.getByRole("radio", { name: "Phone" }).click();
  await panel.getByLabel("Layout on this device").selectOption("drawer");
  await expect(page.locator("#gScreen")).toHaveAttribute("data-layout", "drawer");
  // Safe CSS: unsafe refused, safe applied to the canvas.
  await panel.getByLabel("Element to style").selectOption("heading");
  const css = panel.getByLabel("Safe styles for this element");
  await css.fill("position: fixed");
  await css.blur();
  await expect(css).toHaveAttribute("aria-invalid", "true");
  await css.fill("text-transform: uppercase");
  await css.blur();
  await expect(css).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.locator('#gNotice [data-edit="copyTitle"]')).toHaveCSS("text-transform", "uppercase");
  // Presets persist in this browser and re-apply.
  await panel.getByLabel("Preset name").fill("Shop look");
  await panel.locator("#b3SavePreset").click();
  await expect(panel.locator('[data-preset="Shop look"]')).toBeVisible();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("cu-b3-presets")));
  expect(stored[0].brand.illustration).toBe("/b3/shield.svg");
  expect(stored[0].brand.devices.mobile.layout).toBe("drawer");
  expect(stored[0].brand.parts.heading["text-transform"]).toBe("uppercase");
  expect(stored[0].brand.order[0]).toBe("policy");
  expect(errors).toEqual([]);
});

test("device transitions restore layout, focusable action order and modality",async({page})=>{
 await visitor(page,1280);
 const {width,margin,spacing,...base}=v18;
 await mount(page,{...base,devices:{desktop:{layout:"modal",width:650,margin:27,spacing:"airy"},mobile:{layout:"concierge"}}});
 const dialog=page.locator(".consentui dialog");
 await expect(page.locator("dialog:modal")).toHaveCount(1);
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator(".consentui")).toHaveAttribute("data-layout","concierge");
 await expect(page.locator("dialog:modal")).toHaveCount(0);
 await expect(dialog.locator(".cu-actions button:nth-child(3)")).toHaveClass(/cu-accept/);
 expect(await page.locator(".consentui").evaluate(el=>["width","margin","spacing"].every(k=>!el.dataset[k]&&!el.style.getPropertyValue("--cu-"+k)))).toBeTruthy();
 await page.setViewportSize({width:1280,height:900});
 await expect(page.locator("dialog:modal")).toHaveCount(1);
 await expect(dialog.locator(".cu-actions button:nth-child(2)")).toHaveText(/Accept/);
});

test("Builder design export restores the full palette and device previews", async ({ page }) => {
  await page.goto(base);
  await page.click("#sample");
  const panel = page.locator("#builder3");
  await panel.evaluate(d => d.open = true);
  await expect(panel.locator(".b4-device")).toHaveCount(3);
  const download = page.waitForEvent("download");
  await panel.getByText("Export design system", { exact: true }).click();
  const design = JSON.parse(readFileSync(await (await download).path(), "utf8"));
  design.brand.accent = "#193155";
  await panel.getByLabel("Import design system").setInputFiles({
    name: "design.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(design)),
  });
  await expect(page.locator("#accent")).toHaveValue("#193155");
});

test("Design gallery compares two layouts at phone and desktop widths", async ({ page }) => {
  await page.goto(base + "/concepts/index.html");
  await expect(page.locator("#grid article")).toHaveCount(8);
  await page.getByLabel("Select design A", { exact: true }).click();
  await page.getByLabel("Select design H", { exact: true }).click();
  await page.click("#compare");
  await page.check("#reveal");
  for (const width of [320,820,1440]) {
    await page.setViewportSize({width,height:850});
    await page.click('[data-size="'+(width===320?"phone":width===820?"tablet":"wide")+'"]');
    await expect(page.locator("article:visible")).toHaveCount(2);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect.poll(() => page.locator("article:visible img").evaluateAll(imgs=>imgs.every(i=>i.complete && i.naturalWidth>0))).toBe(true);
  }
});
