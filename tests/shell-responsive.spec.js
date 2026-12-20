// Responsive shell audit (docs/ui-audit-20261220.md): signed-out, Overview and
// Projects at phone/tablet/desktop widths. Local server, in-memory DB and
// synthetic /api/overview rows only; nothing leaves 127.0.0.1.
//
// Visual regression goldens live in tests/shell-responsive.spec.js-snapshots/.
// Refresh them after an intended visual change with:
//   npx playwright test tests/shell-responsive.spec.js --update-snapshots
import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";

const token = randomBytes(32).toString("hex");
let server, base;
test.beforeEach(async () => {
  server = local({
    WORKSPACE_KEY: token,
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterEach(() => server.close());

const VIEWPORTS = [
  [320, 640],
  [390, 844],
  [768, 1024],
  [1280, 800],
];

// WCAG 2.2 2.5.8 (24px) + 1.4.10 reflow, measured in the page.
function audit() {
  const out = { overflow: document.documentElement.scrollWidth - innerWidth };
  out.small = [];
  for (const el of document.querySelectorAll(
    "button, a[href], select, [role=button], [role=tab], summary",
  )) {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    if (!r.width || !r.height || st.visibility === "hidden") continue;
    if (el.closest("#preview, .consentui, [inert], [aria-hidden=true]")) continue;
    // Inline links inside a sentence are exempt from 2.5.8.
    if (el.tagName === "A" && st.display === "inline") continue;
    // Native selects styled as invisible overlays are exempt (label is target).
    if (el.tagName === "SELECT" && r.width < 4) continue;
    if (r.width < 24 || r.height < 24)
      out.small.push(
        `${el.tagName}#${el.id} ${Math.round(r.width)}x${Math.round(r.height)} "${el.textContent.trim().slice(0, 24)}"`,
      );
  }
  return out;
}
const boxes = (page, a, b) =>
  page.evaluate(
    ([a, b]) => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect();
      const x = r(a),
        y = r(b);
      if (!x || !y || !x.width || !y.width) return 0;
      const w = Math.min(x.right, y.right) - Math.max(x.left, y.left);
      const h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
      return w > 0 && h > 0 ? Math.round(w * h) : 0;
    },
    [a, b],
  );

async function signIn(page) {
  await page.goto(base);
  await page.fill("#token", token);
  await page.click("#login button");
}

for (const [width, height] of VIEWPORTS) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height }, reducedMotion: "reduce" });

    test("signed-out: reflows, 24px targets, labelled key field", async ({
      page,
    }) => {
      await page.goto(base);
      await expect(page.locator("#token")).toBeVisible();
      const r = await page.evaluate(audit);
      expect(r.overflow, "horizontal overflow").toBeLessThanOrEqual(0);
      expect(r.small, "targets under 24px").toEqual([]);
      // The key field has an accessible name and focus is visible.
      await expect(page.locator("#token")).toHaveAccessibleName(/.+/);
      await page.locator("#token").focus();
      const outline = await page
        .locator("#token")
        .evaluate((e) => getComputedStyle(e).outlineStyle + getComputedStyle(e).boxShadow);
      expect(outline).not.toBe("nonenone");
      await expect(page).toHaveScreenshot(`signed-out-${width}.png`, {
        fullPage: false,
        animations: "disabled",
        maxDiffPixelRatio: 0.02,
      });
    });

    test("projects shell: no overlap, reflows, 24px targets", async ({
      page,
    }) => {
      await signIn(page);
      await expect(page.locator("#projectsView")).toBeVisible({ timeout: 15000 });
      await expect(page.locator("#chooseSite")).toBeVisible();
      expect(
        await boxes(page, "#projectState .pill", "#new"),
        "Draft pill under New project",
      ).toBe(0);
      const r = await page.evaluate(audit);
      expect(r.overflow, "horizontal overflow").toBeLessThanOrEqual(0);
      // Controls owned by the editor canvas (preview chrome) are exempt; the
      // shell controls are not.
      expect(
        r.small.filter((s) => /#(chooseSite|new|logout|\w+Nav|undoStyleCompact|redoStyleCompact) /.test(s)),
        "shell targets under 24px",
      ).toEqual([]);
      await expect(page).toHaveScreenshot(`projects-${width}.png`, {
        fullPage: false,
        animations: "disabled",
        mask: [page.locator("#canvasStage"), page.locator("#subtitle")],
        maxDiffPixelRatio: 0.02,
      });
    });
  });
}

test("overview empty data: reflows at 320 and 1280 with synthetic rows", async ({
  browser,
  request,
}) => {
  const res = await request.post(base + "/api/projects", {
    headers: { Authorization: "Bearer " + token },
    data: {
      name: "Synthetic shop",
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
  const { id } = await res.json();
  for (const width of [320, 1280]) {
    const page = await browser.newPage({
      viewport: { width, height: 800 },
      reducedMotion: "reduce",
    });
    await page.route("**/api/overview", (r) =>
      r.fulfill({
        json: [{ id, revision: 1, day: null, total: 0, granted: 0, latestAudit: null }],
      }),
    );
    await signIn(page);
    await expect(page.locator("#overviewView")).toBeVisible();
    const r = await page.evaluate(audit);
    expect(r.overflow, `${width} overflow`).toBeLessThanOrEqual(0);
    await page.close();
  }
});

test("overview loading + error recovery panels are announced and retryable", async ({
  page,
}) => {
  await page.goto(base);
  const result = await page.evaluate(async () => {
    const m = await import("/overview.js");
    const root = document.createElement("div");
    document.body.append(root);
    m.renderOverviewLoading(root);
    const busy = root.getAttribute("aria-busy");
    let calls = 0;
    m.renderOverviewError(root, {
      message: "Server returned 503.",
      retry: () => calls++,
    });
    const alert = root.querySelector("[role=alert]");
    const button = alert.querySelector("button");
    button.click();
    return {
      busy,
      afterBusy: root.getAttribute("aria-busy"),
      heading: alert.querySelector("h2").textContent,
      text: alert.textContent,
      calls,
      disabled: button.disabled,
    };
  });
  expect(result.busy).toBe("true");
  expect(result.afterBusy).toBeNull();
  expect(result.heading).toMatch(/didn.t load/);
  expect(result.text).toContain("Server returned 503.");
  expect(result.calls).toBe(1);
  expect(result.disabled).toBe(true);
});
