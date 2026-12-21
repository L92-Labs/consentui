// Public homepage at /home/: real SDK demo, production CSP, links and responsive layout.
// Serves public/ at / and docs/ at /docs/, the same tree tools/worker-assets.mjs stages.
import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";

const root = process.cwd();
const csp = readFileSync(join(root, "public/_headers"), "utf8").match(
  /^\/\*\n(?:.*\n)*?\s+Content-Security-Policy: (.+)$/m,
)[1];
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json" };

function fileFor(pathname) {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  let file = clean.startsWith("/docs/") ? join(root, "docs", clean.slice(6)) : join(root, "public", clean);
  if (clean === "/checker/" || clean === "/checker/demo") file = join(root, "docs/checker.html");
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  return existsSync(file) ? file : null;
}

let server;
let base;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const file = fileFor(new URL(req.url, "http://x").pathname);
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, {
      "Content-Type": (types[extname(file)] || "application/octet-stream") + "; charset=utf-8",
      "Content-Security-Policy": csp,
      "X-Content-Type-Options": "nosniff",
    });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(() => server?.close());

const html = readFileSync(join(root, "public/home/index.html"), "utf8");
const SUBPAGES = ["/home/agencies/", "/home/self-host/", "/home/releases/"];
const pages = Object.fromEntries(["/home/", ...SUBPAGES].map((p) => [p, readFileSync(join(root, "public", p, "index.html"), "utf8")]));
const NAV = [["Home", "/home/"], ["Inspector", "/checker/"], ["Agencies", "/home/agencies/"], ["Docs", "/docs/guide.html"], ["Self-host", "/home/self-host/"]];
// Anchors earlier homepage versions linked to; they must keep landing on content.
const OLD_ANCHORS = ["demo", "how", "guides", "agencies", "self-host", "limits", "roadmap", "changelog"];

async function open(page) {
  const problems = [];
  const foreign = [];
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("request", (r) => !r.url().startsWith(base) && foreign.push(r.url()));
  await page.goto(base + "/home/");
  await expect(page.locator("#stage .consentui dialog")).toBeVisible();
  return { problems, foreign };
}

test("homepage keeps the strict CSP: no inline code, external scripts or tracking", async ({ page }) => {
  expect(csp).toContain("script-src 'self'");
  for (const [path, doc] of Object.entries(pages)) {
    expect(doc.replace(/<pre[\s\S]*?<\/pre>/g, ""), path).not.toMatch(/\sstyle=|<style|\son[a-z]+=/i);
    for (const [, tag] of doc.matchAll(/<script([^>]*)>/g)) expect(tag, path).toMatch(/src="[^"/:]+\.js"|src="\/[^"]+\.js"/);
  }
  const { problems, foreign } = await open(page);
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
  expect(foreign).toEqual([]);
  const scripts = await page.$$eval("script[src]", (s) => s.map((x) => x.src));
  for (const src of scripts) expect(src.startsWith(base)).toBeTruthy();
});

test("live banner runs the real SDK inside the stage and reports each choice", async ({ page }) => {
  await open(page);
  const dialog = page.locator("#stage .consentui dialog");
  expect(await dialog.evaluate((d) => getComputedStyle(d).position)).toBe("static");
  expect(await page.evaluate(() => document.activeElement === document.body)).toBeTruthy();
  const row = (p) => page.locator(`#states [data-purpose="${p}"]`);
  await expect(row("analytics")).toHaveAttribute("data-state", "pending");
  await expect(row("marketing")).toHaveAttribute("data-state", "unused");

  await dialog.getByRole("button", { name: "Reject all" }).click();
  await expect(row("analytics")).toHaveAttribute("data-state", "blocked");
  await expect(row("replay")).toHaveAttribute("data-state", "blocked");
  await page.click("#send");
  await expect(page.locator("#log")).toContainText("Analytics: blocked, event dropped");
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem("consentui-home")))).toMatchObject({ analytics: false });

  await page.click("#reopen");
  await dialog.getByRole("button", { name: "Accept all" }).click();
  await expect(row("analytics")).toHaveAttribute("data-state", "allowed");
  await page.click("#send");
  await expect(page.locator("#log")).toContainText("Analytics: counted locally (1)");

  await page.click("#reset");
  await expect(row("analytics")).toHaveAttribute("data-state", "pending");
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("consentui-home"))).toBeNull();

  const control = (label) => page.locator("#controls").getByLabel(label, { exact: true });
  await control("Marketing").check();
  await expect(row("marketing")).toHaveAttribute("data-state", "pending");
  await control("Concierge").check();
  await expect(page.locator("#stage .consentui")).toHaveAttribute("data-layout", "concierge");
  await page.selectOption('select[name="locale"]', "fr");
  await expect(page.locator("#stage .consentui")).toContainText("Cette démo");
  await page.selectOption('select[name="locale"]', "ar");
  await expect(page.locator("#stage .consentui")).toHaveAttribute("dir", "rtl");

  await control("Session replay").uncheck();
  await control("Marketing").uncheck();
  await expect(page.locator('#controls [name="purpose"]:checked')).toHaveCount(1);
  await expect(page.locator('#controls [name="purpose"]:checked')).toBeDisabled();

  await dialog.locator("a").first().click();
  await expect(page.locator("#log")).toContainText("privacy policy link");
  expect(new URL(page.url()).pathname).toBe("/home/");
});

test("code tabs switch with keyboard and keep one panel visible", async ({ page }) => {
  await open(page);
  await expect(page.locator(".code-card [role=tabpanel]:visible")).toHaveCount(1);
  await page.locator("#tab-js").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#tab-react")).toBeFocused();
  await expect(page.locator("#panel-react")).toBeVisible();
  await expect(page.locator("#panel-js")).toBeHidden();
  await page.keyboard.press("End");
  await expect(page.locator("#panel-core")).toBeVisible();
});

test("internal links resolve to shipped dashboard, checker, playground and docs paths", async ({ request }) => {
  const links = [...new Set([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]))];
  const internal = links.filter((l) => l.startsWith("/"));
  for (const need of ["/", "/checker/", "/docs/", "/docs/guide.html", "/docs/integrations/"]) expect(internal).toContain(need);
  for (const link of internal) {
    const res = await request.get(base + link.split("#")[0]);
    expect(res.status(), link).toBe(200);
  }
  expect(html).toContain('<link rel="canonical" href="https://consentui-beta.loiu92.workers.dev/home/" />');
  const canonical = "https://consentui-beta.loiu92.workers.dev/home/";
  for (const link of links.filter((l) => /^https?:/.test(l) && l !== canonical)) expect(new URL(link).hostname, link).toBe("github.com");
  for (const local of links.filter((l) => !/^(\/|#|https:)/.test(l))) expect(["home.css"]).toContain(local);
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) expect(html, id).toContain(`id="${id}"`);
});

test("internal links on every subpage resolve and in-page anchors exist", async ({ request }) => {
  for (const path of SUBPAGES) {
    const doc = pages[path];
    expect(doc).toContain(`<link rel="canonical" href="https://consentui-beta.loiu92.workers.dev${path}" />`);
    const links = [...new Set([...doc.matchAll(/href="([^"]+)"/g)].map((m) => m[1]))];
    for (const link of links.filter((l) => l.startsWith("/"))) {
      const res = await request.get(base + link.split("#")[0]);
      expect(res.status(), `${path} -> ${link}`).toBe(200);
    }
    for (const link of links.filter((l) => /^https?:/.test(l) && !l.includes(path))) expect(new URL(link).hostname, link).toBe("github.com");
    expect(links.filter((l) => !/^(\/|#|https:)/.test(l)), path).toEqual([]);
    for (const [, id] of doc.matchAll(/href="#([^"]+)"/g)) expect(doc, `${path}#${id}`).toContain(`id="${id}"`);
    // Cross-page deep links must hit a real id on the target page.
    for (const [, target, id] of doc.matchAll(/href="(\/home\/[^"#]*)#([^"]+)"/g)) expect(pages[target], `${target}#${id}`).toContain(`id="${id}"`);
  }
  for (const [, target, id] of html.matchAll(/href="(\/home\/[^"#]*)#([^"]+)"/g)) expect(pages[target], `${target}#${id}`).toContain(`id="${id}"`);
  for (const id of OLD_ANCHORS) expect(html, `#${id}`).toContain(`id="${id}"`);
  expect(pages["/home/releases/"]).toContain('id="roadmap"');
  expect(pages["/home/releases/"]).toContain('id="changelog"');
});

test("primary nav, logo, theme toggle and Workspace match on every page", async ({ page }) => {
  for (const path of ["/home/", ...SUBPAGES]) {
    await page.goto(base + path);
    const nav = page.getByRole("navigation", { name: "Primary" });
    const items = await nav.locator("a").evaluateAll((as) => as.map((a) => [a.textContent.trim(), a.getAttribute("href")]));
    expect(items, path).toEqual(NAV);
    const current = NAV.find(([, h]) => h === path);
    if (current) await expect(nav.getByRole("link", { name: current[0], exact: true })).toHaveAttribute("aria-current", "page");
    else await expect(nav.locator("[aria-current]")).toHaveCount(0);
    await expect(page.locator("header .brand svg")).toBeVisible();
    await expect(page.locator("header a.cta")).toHaveAttribute("href", "/");
    await expect(page.locator("header a.cta")).toHaveText(/Workspace/);
    await expect(page.locator('a[href="/banners.html"]').first()).toBeAttached();
  }
});

test("theme toggle switches light and dark, persists across pages and keeps the banner visible", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await open(page);
  const toggle = page.locator("[data-theme-toggle]");
  await expect(toggle).toHaveAttribute("aria-label", "Switch to dark mode");
  const paper = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await paper();
  await toggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(toggle).toHaveAttribute("aria-label", "Switch to light mode");
  expect(await paper()).not.toBe(light);
  await expect(page.locator("#stage .consentui dialog")).toBeVisible();
  await page.goto(base + "/home/agencies/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.locator("[data-theme-toggle]").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.goto(base + "/home/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("copy avoids pricing, compliance guarantees and fictional metrics", async () => {
  for (const [path, doc] of Object.entries(pages)) {
    const body = doc.replace(/<pre[\s\S]*?<\/pre>/g, "").replace(/<[^>]+>/g, " ");
    expect(body, path).not.toMatch(/pricing|per month|\/mo\b|free trial|[$€£]\s?\d/i);
    expect(body, path).not.toMatch(/(gdpr|ccpa|fully|100%)[ -]compliant|guarantee|certified cmp|trusted by|\d[\d,.]*\+?\s(sites|customers|users|companies)/i);
  }
  const text = html.replace(/<pre[\s\S]*?<\/pre>/g, "").replace(/<[^>]+>/g, " ");
  expect(text).not.toMatch(/pricing|per month|\/mo\b|free trial|[$€£]\s?\d/i);
  expect(text).not.toMatch(/(gdpr|ccpa|fully|100%)[ -]compliant|guarantee|certified cmp|trusted by|\d[\d,.]*\+?\s(sites|customers|users|companies)/i);
  expect(text).toMatch(/not a compliance verdict/);
  expect(text).toMatch(/no certification or registration is claimed/);
});

for (const [name, viewport] of [["phone", { width: 375, height: 812 }], ["tablet", { width: 820, height: 1100 }], ["desktop", { width: 1440, height: 900 }]]) {
  test(`${name} layout has no horizontal overflow`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page);
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const box = await page.locator("#stage .consentui dialog").boundingBox();
    const stage = await page.locator("#stage").boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(stage.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(stage.x + stage.width + 1);
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    for (const path of SUBPAGES) {
      await page.goto(base + path);
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
      await expect(page.getByRole("heading", { level: 1 }), path).toBeInViewport();
    }
  });
}
