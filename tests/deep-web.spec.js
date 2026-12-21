import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

// Deep audit section (docs/checker-deep.js). Local synthetic fixtures only,
// served under the Inspector CSP; no live requests.
const root = new URL("../docs/", import.meta.url).pathname;
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; form-action 'none'; base-uri 'none'";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const fixture = (report) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Deep fixture</title>
<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/checker-report.css"><link rel="stylesheet" href="/checker-deep.css"><link rel="stylesheet" href="/checker-print.css">
<script src="/checker-metrics.js"></script><script src="/checker-deep.js"></script></head>
<body><main id="main"><section id="scan-results" data-report="${report}"><div class="cr"><p>Summary</p><div id="scan-deep-results"></div></div><article class="crp" id="scan-print"></article></section></main></body></html>`;

let server, base, demo;
test.beforeAll(async () => {
  demo = JSON.parse(await readFile(join(root, "checker-demo.json"), "utf8"));
  server = createServer(async (req, res) => {
    const route = new URL(req.url, "http://x").pathname;
    if (route === "/live" || route === "/sample") return res.writeHead(200, { "Content-Type": "text/html", "Content-Security-Policy": CSP }).end(fixture(route.slice(1)));
    const path = normalize(route).replace(/^(\.\.[/\\])+/, "");
    try {
      res.writeHead(200, { "Content-Type": types[extname(path)] || "application/octet-stream" }).end(await readFile(join(root, path)));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(() => server?.close());

const XSS = '<img src=x onerror="window.__pwned=1">';
function deepData() {
  const d = structuredClone(demo);
  delete d.screenshots;
  const reject = d.results.find((r) => r.scenario === "reject");
  reject.recordedChoice = "necessary-only";
  const same = { requests: reject.requests, storage: reject.storage, writes: [], gcs: ["G100"] };
  d.deep = {
    runs: [
      { scenario: "reject", observed: true, ...same, recordedChoice: "necessary-only", elapsedMs: 4100 },
      { scenario: "reject", observed: true, ...same, recordedChoice: "necessary-only", elapsedMs: 3900 },
      { scenario: "accept", observed: true, requests: ["Google Analytics", XSS], storage: [], writes: ["Google Analytics"], gcs: ["G111"], elapsedMs: 5000 },
      { scenario: "accept", observed: false, reason: "timeout", requests: [], storage: [], writes: [], gcs: [] },
    ],
    skipped: { budget: 2, [XSS]: 1 },
  };
  return d;
}
async function open(page, report, data) {
  const violations = [];
  page.on("console", (m) => { if (/Content Security Policy|Refused/.test(m.text())) violations.push(m.text()); });
  await page.goto(base + "/" + report);
  await page.evaluate(() => document.addEventListener("securitypolicyviolation", (e) => (window.__csp = (window.__csp || []).concat(e.violatedDirective))));
  await page.evaluate((d) => window.renderDeep10(document.getElementById("scan-deep-results"), d), data);
  return violations;
}
async function snapshotFrom(page) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download snapshot" }).click()]);
  return { name: dl.suggestedFilename(), json: JSON.parse(await readFile(await dl.path(), "utf8")) };
}
async function upload(page, obj) {
  await page.locator(".dp-file input[type=file]").setInputFiles({ name: "snap.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(obj)) });
}

test("sample: scores, collapsed details, no downloads or storage access, CSP clean", async ({ page }) => {
  await page.addInitScript(() => {
    window.__storage = 0;
    for (const k of ["getItem", "setItem", "removeItem"]) {
      const orig = Storage.prototype[k];
      Storage.prototype[k] = function (...a) { window.__storage++; return orig.apply(this, a); };
    }
  });
  const violations = await open(page, "sample", demo);
  const dp = page.locator("#scan-deep-results > .dp");
  await expect(dp).toHaveCount(1);
  await expect(dp.locator(".dp-score")).toHaveCount(3);
  await expect(dp.locator('[data-score="tracking"] .dp-score-label')).toHaveText("Tracking · observed storage");
  const m = await page.evaluate((d) => window.auditMetrics10(d), demo);
  for (const k of ["consent", "tracking"]) {
    const num = dp.locator(`[data-score="${k}"] .dp-score-num`);
    if (m[k].score === null) await expect(num).toHaveText("Not scored");
    else await expect(num).toHaveText(m[k].score + "/100");
  }
  await expect(dp.getByRole("button", { name: /Download/ })).toHaveCount(0);
  await expect(dp.locator("input[type=file]")).toHaveCount(0);
  await expect(dp.getByText("Snapshots are off for the synthetic sample.", { exact: false })).toBeVisible();
  // Details collapsed unless an issue exists.
  const runs = dp.locator("details", { hasText: "Runs and repeatability" });
  await expect(runs).not.toHaveAttribute("open", "");
  expect(await page.evaluate(() => window.__storage)).toBe(0);
  // Rendering twice replaces the section.
  await page.evaluate((d) => window.renderDeep10(document.getElementById("scan-deep-results"), d), demo);
  await expect(page.locator("#scan-deep-results > .dp")).toHaveCount(1);
  expect(await page.evaluate(() => window.__storage)).toBe(0);
  expect(violations).toEqual([]);
  expect(await page.evaluate(() => window.__csp || [])).toEqual([]);
});

test("deep runs: repeatability, missing evidence, untrusted text stays text", async ({ page }) => {
  await open(page, "live", deepData());
  const dp = page.locator(".dp");
  await expect(dp).toHaveAttribute("data-deep", "deep");
  await dp.locator("summary", { hasText: "Runs and repeatability" }).click();
  const rows = dp.locator(".dp-runs tbody tr");
  await expect(rows.filter({ hasText: "Reject" }).locator(".dp-rep")).toHaveText("Stable on 3 runs");
  await expect(rows.filter({ hasText: "Accept" }).locator(".dp-rep")).toHaveText("2 of 3 runs observed");
  await dp.locator("summary", { hasText: "Missing evidence" }).click();
  const missing = dp.locator(".dp-missing");
  await expect(missing).toContainText("The page did not settle in time.");
  await expect(missing).toContainText("2 deep runs skipped The deep audit time budget ran out.");
  await expect(dp).toContainText("onerror");
  expect(await page.evaluate(() => [document.querySelectorAll(".dp img").length, window.__pwned])).toEqual([0, undefined]);
});

test("snapshot: sanitized versioned download, opt-in storage, before/after diff", async ({ page }) => {
  const data = deepData();
  data.origin = "https://foldpress.example/path?q=secret#x";
  data.network = { runner: "eu", colo: "FRA" };
  await open(page, "live", data);
  // Stub the shared metrics with decisive results so every transition is exercised.
  await page.evaluate((d) => {
    window.auditMetrics10 = () => ({
      consent: { score: 75, coverage: 75 }, tracking: { score: null, coverage: 50 }, coverage: 63,
      findings: [
        { category: "consent", scenario: "reject", status: "verified", reason: "Choice matched." },
        { category: "consent", scenario: "accept", status: "issue", reason: "Saved purposes differ." },
        { category: "consent", scenario: "withdraw", status: "insufficient", reason: "No confirmed action." },
        { category: "tracking", scenario: "reject", status: "issue", reason: "GA storage changed." },
        { category: "tracking", scenario: "partial", status: "conditional", reason: "Needs attribution." },
      ],
    });
    window.renderDeep10(document.getElementById("scan-deep-results"), d);
  }, data);
  expect(await page.evaluate(() => Object.keys(localStorage).length)).toBe(0);
  const { name, json } = await snapshotFrom(page);
  expect(name).toMatch(/^consentui-deep-snapshot-foldpress\.example-default-\d{8}T\d{6}\.json$/);
  expect(json.schema).toBe("consentui.deep-snapshot");
  expect(json.version).toBe(2);
  expect(json.scope).toEqual({
    origin: "https://foldpress.example",
    profile: { id: "default", label: "Browser default", locale: "en-US", timezoneId: "UTC", gpc: false },
    mode: "deep", device: "all", runner: "eu", colo: "fra", metrics: "audit10",
  });
  expect(Object.keys(json).sort()).toEqual(["findings", "savedAt", "schema", "scope", "scores", "version"]);
  expect(JSON.stringify(json)).not.toMatch(/secret|screenshots|replay|onerror/);
  expect(await page.evaluate(() => Object.keys(localStorage).length)).toBe(0);

  const set = (snap, cat, sc, st) => { snap.findings.find((f) => f.category === cat && f.scenario === sc).status = st; };
  const cmp = page.locator(".dp-cmp");
  const group = (g) => cmp.locator(`[data-group="${g}"] li`);

  // A: the same checks are decisive in both scans -> deltas allowed.
  // consent/reject issue->verified resolved, consent/accept verified->issue
  // regressed, tracking/partial insufficient->conditional is evidence only.
  const before = structuredClone(json);
  before.savedAt = "2026-12-01T10:00:00.000Z";
  before.scores = { ...before.scores, consent: 65, tracking: null };
  set(before, "consent", "reject", "issue");
  set(before, "consent", "accept", "verified");
  set(before, "tracking", "partial", "insufficient");
  await upload(page, before);
  await expect(group("resolved")).toHaveText(["Consent · Reject: Issue → Verified"]);
  await expect(group("regressed")).toHaveText(["Consent · Accept: Verified → Issue"]);
  await expect(group("remaining")).toHaveText(["Tracking · Reject: Issue → Issue"]);
  await expect(cmp.locator('[data-group="evidence"] li')).toHaveText(["Tracking · Partial: Insufficient evidence → Conditional"]);
  await expect(cmp.locator('[data-delta="consent"] .dp-delta-num')).toHaveText("+10");
  await expect(cmp.locator('[data-delta="tracking"] .dp-delta-num')).toHaveText("n/a");
  await expect(cmp.locator(".dp-nodelta")).toHaveCount(0);
  await expect(page.locator('[data-score="tracking"] .dp-score-num')).toHaveText("Not scored");
  await expect(page.locator('[data-score="tracking"] .dp-score-sub')).toHaveText("Needs 70% evidence coverage; this scan has 50%.");

  // B: decisive sets differ -> no deltas; conditional<->issue and lost
  // evidence make no claim.
  const shifted = structuredClone(json);
  shifted.savedAt = "2026-12-02T10:00:00.000Z";
  shifted.scores = { ...shifted.scores, consent: 50 };
  set(shifted, "consent", "withdraw", "issue");   // issue -> insufficient
  set(shifted, "tracking", "partial", "issue");   // issue -> conditional
  set(shifted, "tracking", "reject", "conditional"); // conditional -> issue
  await upload(page, shifted);
  await expect(group("resolved")).toHaveCount(0);
  await expect(group("regressed")).toHaveCount(0);
  await expect(cmp.locator('[data-group="evidence"] li')).toHaveText([
    "Consent · Withdraw: Issue → Insufficient evidence",
    "Tracking · Reject: Conditional → Issue",
    "Tracking · Partial: Issue → Conditional",
  ]);
  for (const k of ["consent", "tracking", "coverage"]) await expect(cmp.locator(`[data-delta="${k}"] .dp-delta-num`)).toHaveText("n/a");
  await expect(cmp.locator(".dp-nodelta")).toBeVisible();
  await upload(page, before);

  // Comparison export + print-only-comparison.
  const [cdl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download comparison" }).click()]);
  const c = JSON.parse(await readFile(await cdl.path(), "utf8"));
  expect(c.schema).toBe("consentui.deep-comparison");
  expect(c.comparable).toBe(true);
  expect(c.resolved).toHaveLength(1);
  expect(c.regressed).toHaveLength(1);
  expect(c.evidenceChanged).toEqual([{ category: "tracking", scenario: "partial", before: "insufficient", after: "conditional" }]);
  await page.evaluate(() => { window.print = () => { window.__printed = document.documentElement.classList.contains("dp-print"); }; });
  await page.getByRole("button", { name: "Print comparison" }).click();
  expect(await page.evaluate(() => window.__printed)).toBe(true);
  await page.emulateMedia({ media: "print" });
  await expect(cmp).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator(".dp")).toBeHidden();
  await page.emulateMedia({ media: "screen" });

  // Any change in profile, mode, devices, runner/colo or scoring version is refused.
  const variants = [
    ["browser profile", (x) => { x.scope.profile.gpc = true; }],
    ["scan mode", (x) => { x.scope.mode = "extended"; }],
    ["devices", (x) => { x.scope.device = "mobile"; }],
    ["network runner", (x) => { x.scope.colo = "AMS"; }],
    ["scoring version", (x) => { x.scope.metrics = "audit9"; }],
  ];
  for (const [what, mutate] of variants) {
    const other = structuredClone(json);
    mutate(other);
    await upload(page, other);
    await expect(page.locator(".dp-base-status")).toContainText("Not compared: the " + what + " differs");
  }
  const old = structuredClone(json);
  old.version = 1;
  await upload(page, old);
  await expect(page.locator(".dp-base-status")).toContainText("not a ConsentUI deep audit snapshot (version 2)");

  // Remember only on explicit click; replacing needs confirmation.
  await page.getByRole("button", { name: "Remember in this browser" }).click();
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(["consentui.deep10.snapshots.v1"]);
  const first = await page.evaluate(() => localStorage.getItem("consentui.deep10.snapshots.v1"));
  await page.getByRole("button", { name: "Replace remembered snapshot" }).click();
  await expect(page.locator(".dp-base-status")).toContainText("Confirm replace");
  expect(await page.evaluate(() => localStorage.getItem("consentui.deep10.snapshots.v1"))).toBe(first);
  await page.getByRole("button", { name: "Forget remembered snapshot" }).click();
  expect(await page.evaluate(() => Object.keys(localStorage).length)).toBe(0);
});

test("remembered snapshot compares a later scan; legacy labels untouched", async ({ page }) => {
  await open(page, "live", deepData());
  await page.getByRole("button", { name: "Remember in this browser" }).click();
  await page.evaluate((d) => window.renderDeep10(document.getElementById("scan-deep-results"), d), deepData());
  await expect(page.locator(".dp-cmp")).toContainText("snapshot remembered in this browser");
  await expect(page.locator('.dp-cmp [data-group="resolved"] li')).toHaveCount(0);
  await expect(page.locator('.dp-cmp [data-group="regressed"] li')).toHaveCount(0);
  await expect(page.locator(".dp").getByText(/^(Download baseline|Compare with baseline)$/)).toHaveCount(0);
});

test("mobile layout has no horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page, "live", deepData());
  for (const s of await page.locator(".dp summary").all()) await s.click();
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
});
