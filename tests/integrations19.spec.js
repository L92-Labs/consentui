import { test, expect } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { transformSync } from "esbuild";
import { runInNewContext } from "node:vm";
import { guides } from "../examples/integrations19/guides.mjs";

const read = (file) => readFileSync("examples/integrations19/" + file, "utf8");
const url = (slug) => pathToFileURL("docs/integrations/" + slug + ".html").href;
const project = "00000000-0000-4000-8000-000000000001";

test("platform guides match source, canonical links and bundled adapters", () => {
  execFileSync(process.execPath, [
    "examples/integrations19/build.mjs",
    "--check",
  ]);
  const listing = readFileSync("docs/integrations/index.html", "utf8");
  expect(new Set(guides.map((g) => g.slug)).size).toBe(11);
  for (const g of guides) {
    expect(listing).toContain('href="' + g.slug + '.html"');
    const html = readFileSync("docs/integrations/" + g.slug + ".html", "utf8");
    expect(html).toContain(
      'rel="canonical" href="https://consentui-beta.loiu92.workers.dev/docs/integrations/' +
        g.slug +
        '.html"',
    );
    for (const path of g.adapters || [])
      expect(existsSync("integrations/" + path)).toBeTruthy();
    expect(html).toContain(g.reference);
    for (const file of g.files) expect(read(file).length).toBeGreaterThan(30);
  }
  transformSync(read("nextjs/layout.tsx"), { loader: "tsx" });
  const config = transformSync(
    read("nuxt/nuxt.config.ts").replace("YOUR_PROJECT_UUID", project),
    { loader: "ts", format: "cjs" },
  ).code;
  const module = { exports: {} };
  runInNewContext(config, { module, defineNuxtConfig: (c) => c });
  expect(module.exports.default.runtimeConfig.public.consentuiProject).toBe(
    project,
  );
});

test("static installation pages fit phones and fill snippets locally", async ({
  page,
}) => {
  test.setTimeout(120000);
  const outbound = [];
  page.on("request", (r) => {
    if (r.url().startsWith("http")) outbound.push(r.url());
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (t) => (window.copied = t) },
    }),
  );
  for (const slug of ["index", ...guides.map((g) => g.slug)]) {
    await page.goto(url(slug));
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      slug,
    ).toBe(320);
    if (slug === "index" || slug === "woocommerce") continue;
    const input = page.locator("article input");
    await input.fill(project);
    await expect(page.locator("article")).toContainText(project);
    await expect(
      page.locator("figure code").filter({ hasText: "YOUR_PROJECT_UUID" }),
    ).toHaveCount(0);
    await page
      .locator("figure")
      .filter({ hasText: project })
      .locator("button")
      .click();
    expect(await page.evaluate(() => window.copied)).toContain(project);
    await input.fill("invalid");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("article")).not.toContainText(project);
  }
  await page.click("#theme");
  for (const width of [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  expect(outbound).toEqual([]);
});

test("Blocks cart analytics only forwards explicit grants and stops on withdrawal", async ({
  page,
}) => {
  await page.addScriptTag({ content: read("woocommerce/cart.js") });
  const hits = await page.evaluate(() => {
    const result = [];
    window.addEventListener("store:cart-analytics", (event) =>
      result.push([event.type, event.detail]),
    );
    const add = () =>
      document.dispatchEvent(
        new CustomEvent("wc-blocks_added_to_cart", {
          detail: { private: "marker" },
        }),
      );
    add();
    for (const analytics of [false, "true", true, false]) {
      dispatchEvent(
        new CustomEvent("consentui:change", { detail: { analytics } }),
      );
      add();
    }
    return result;
  });
  expect(hits).toEqual([["store:cart-analytics", undefined]]);
});

test("commerce head fragments load the configured project exactly once", async ({
  page,
}) => {
  const layout = read("magento/Magento_Theme/layout/default.xml");
  expect(
    await page.evaluate(
      (xml) =>
        new DOMParser()
          .parseFromString(xml, "application/xml")
          .querySelector('referenceContainer[name="after.body.start"] block')
          ?.getAttribute("template"),
      layout,
    ),
  ).toBe("Magento_Theme::consentui.phtml");
  await page.route(
    "https://consentui-beta.loiu92.workers.dev/consent.js",
    (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: "window.projects.push(document.currentScript.dataset.project)",
      }),
  );
  for (const name of [
    "magento/Magento_Theme/templates/consentui.phtml",
    "prestashop/head-fragment.tpl",
    "webflow/head.html",
    "gtm/head.html",
  ]) {
    await page.setContent(
      "<script>window.projects=[]</script>" +
        read(name).replace("YOUR_PROJECT_UUID", project),
    );
    expect(await page.evaluate(() => window.projects)).toEqual([project]);
  }
});
