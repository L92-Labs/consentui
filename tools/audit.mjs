import {observer19,instrument,families,compareChoices,inventoryMap} from "./intelligence.mjs";
import { observe } from "./verification.mjs";
import { dialogQA } from "./evidence17.mjs";
import { scanVendors as vendors } from "../public/signals.js";
import { contrastWithWhite } from "../dist/index.js";
import { pathToFileURL } from "node:url";
import {
  analyticsOnly,
  maxScanPages,
  scenarios,
  summary,
  violationsFor,
} from "../server/monitor.mjs";
import { monitorEvidence, remediation, unique } from "./scan-evidence.mjs";

const pathSignatures = [
  [/^\/g\/collect\/?$/i, "Google Analytics collection"],
  [/^\/gtag\/js\/?$/i, "Google tag loader"],
  [
    /^\/posthog\/(?:capture|batch|decide|flags|e|i\/v0\/e)\/?$/i,
    "PostHog-like proxy",
  ],
  [
    /^\/_vercel\/(?:insights|speed-insights)\/(?:view|event|script\.js|vitals)\/?$/i,
    "Vercel Analytics endpoint",
  ],
  [/^\/api\/(?:plausible|analytics)\/event\/?$/i, "Analytics event endpoint"],
];

import {
  identify,
  requestVendor,
  proxySignal,
  fromKey,
} from "../public/signals.js";
export { identify, requestVendor, proxySignal, fromKey };

async function inspect(page, context, seenHosts, observed, indicators) {
  // Sample both stores at the same checkpoint, even on busy QA runners.
  const [cookies, { storage, sdkSignals }] = await Promise.all([
    context.cookies().then((rows) => rows.map(({ name }) => name)),
    page.evaluate(() => ({
      storage: [...Object.keys(localStorage), ...Object.keys(sessionStorage)],
      sdkSignals: [
        "DD_RUM",
        "DD_LOGS",
        "Sentry",
        "posthog",
        "clarity",
        "dtrum",
        "ADRUM",
        "BOOMR",
      ].filter((key) => key in window),
    })),
  ]);
  const hosts = [...seenHosts];
  const matches = unique(
    [...observed],
    [...cookies, ...storage].map((key) => fromKey(key)?.name),
  ).filter(Boolean);
  return {
    hosts,
    storage,
    cookies,
    matches,
    sdkSignals,
    proxyIndicators: [...indicators],
  };
}

function jsonArray(raw, name) {
  if (!raw) return undefined;
  try {
    const value = JSON.parse(raw);
    if (Array.isArray(value)) return value;
  } catch {
    // Report the setting name without echoing operator input.
  }
  throw Error(name + " must be a JSON array");
}

export function scanOptions(env) {
  return {
    cnames:env.CONSENTUI_CNAME_MAP,
    hostLabels:env.CONSENTUI_HOST_LABELS,
    fingerprintIndicators:env.CONSENTUI_FINGERPRINT_INDICATORS==="true",
    googleMode: env.CONSENTUI_GOOGLE_MODE || "auto",
    checkReload: env.CONSENTUI_CHECK_RELOAD === "true",
    verifyServer: env.CONSENTUI_VERIFY_SERVER === "true",
    observationMs: env.CONSENTUI_OBSERVATION_MS
      ? Number(env.CONSENTUI_OBSERVATION_MS)
      : undefined,
    analyticsOnly: env.CONSENTUI_ANALYTICS_ONLY !== "false",
    knownVendors: jsonArray(env.CONSENTUI_KNOWN_VENDORS, "Known vendors"),
    paths: jsonArray(env.CONSENTUI_SCAN_PATHS, "Scan paths"),
    maxPages: env.CONSENTUI_MAX_PAGES
      ? Number(env.CONSENTUI_MAX_PAGES)
      : undefined,
    discover: env.CONSENTUI_DISCOVER === "true",
    bannerFile: env.CONSENTUI_BANNER_FILE,
    inventory: env.CONSENTUI_INVENTORY === "true",
  };
}

function targetPages(target, paths, discover, maxPages) {
  let url;
  try {
    url = new URL(target);
  } catch {
    throw Error("Use an HTTP or HTTPS page URL without credentials");
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw Error("Use an HTTP or HTTPS page URL without credentials");

  url.hash = "";
  if (!Array.isArray(paths) || paths.length >= maxScanPages)
    throw Error("Provide up to four same-origin scan paths");
  if (
    paths.some(
      (path) =>
        typeof path !== "string" ||
        path.length > 1024 ||
        !/^\/(?!\/)[^?#\\\x00-\x20]*$/.test(path) ||
        new URL(path, url.origin).origin !== url.origin,
    )
  )
    throw Error("Scan paths must be origin-relative without query or fragment");
  const queue = [url, ...paths.map((path) => new URL(path, url.origin))];
  const distinct = queue.filter(
    (page, index) =>
      queue.findIndex((candidate) => candidate.pathname === page.pathname) ===
      index,
  );
  const limit = maxPages ?? (discover ? maxScanPages : distinct.length);
  if (
    !Number.isInteger(limit) ||
    limit < distinct.length ||
    limit > maxScanPages
  )
    throw Error(
      "Maximum pages must cover the configured paths and be between 1 and 5",
    );
  return { url, queue: distinct, limit };
}

// Chromium pauses every HTTP document navigation, including redirect hops.
async function guardNavigation(page, context, origin) {
  const client = await context.newCDPSession(page);
  const { frameTree } = await client.send("Page.getFrameTree");
  let blocked = false;
  client.on("Fetch.requestPaused", ({ requestId, request, frameId }) => {
    const deny =
      frameId === frameTree.frame.id &&
      (new URL(request.url).origin !== origin || request.method !== "GET");
    blocked ||= deny;
    const params = deny
      ? { requestId, errorReason: "BlockedByClient" }
      : { requestId };
    void client
      .send(deny ? "Fetch.failRequest" : "Fetch.continueRequest", params)
      .catch(() => {});
  });
  await client.send("Fetch.enable", {
    patterns: [{ resourceType: "Document" }],
  });
  return () => blocked || new URL(page.url()).origin !== origin;
}

async function scenarioResult(
  browser,
  url,
  scenario,
  observationMs,
  inventory,
  discover,
  bannerFile,
  options,
) {
  const context = await browser.newContext({
    ...options.browserContext,
    serviceWorkers: "block",
    acceptDownloads: false,
  });
  try {
    const page = await context.newPage();
    const intelligence=observer19(options);
    if(options.fingerprintIndicators)await instrument(page);
    const observer = observe(page, url, options);
    const leftOrigin = await guardNavigation(page, context, url.origin);
    context.on("page", (popup) => {
      void popup.close().catch(() => {});
    });
    const hosts = new Set(),
      observed = new Set(),
      indicators = new Set();
    let complete = true;
    page.on("request", (request) => {
      const u = new URL(request.url());
      if (!["https:", "http:"].includes(u.protocol)) return;
      const direct = requestVendor(u);
      const alias=intelligence.request(u,direct,url.origin,request.resourceType());
      const name = direct||alias;
      if (u.origin !== url.origin || name) {
        if (hosts.size < 250) hosts.add(u.hostname);
        if (name) observed.add(name);
      } else if (!request.isNavigationRequest()) {
        const proxy = proxySignal(u);
        if (proxy) indicators.add(proxy);
        for (const [pattern, label] of pathSignatures)
          if (pattern.test(u.pathname)) indicators.add(label);
      }
    });
    const res = await page.goto(url.href, {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });
    if (!res?.ok() || leftOrigin())
      throw Error("Page failed to load or left configured origin");

    if(options.journey){
      await options.journey(page,url);
      if(leftOrigin())throw Error("Journey left configured origin");
    }

    async function press(selector) {
      try {
        await page.locator(".consentui " + selector).click({ timeout: 3000 });
      } catch {
        complete = false;
      }
    }

    const action = (position) => {
      const buttons = ".cu-actions";
      if (position === 2 || position === 3)
        return (
          buttons +
          ":has(.cu-accept) button:nth-child(" +
          (5 - position) +
          "), .consentui " +
          buttons +
          ":not(:has(.cu-accept)) button:nth-child(" +
          position +
          ")"
        );
      return buttons + " button:nth-child(" + position + ")";
    };
    async function accept() {
      await press(action(2));
      if (await page.locator(".consentui .cu-fields:visible").count()) {
        for (const box of await page
          .locator(
            '.consentui input:enabled:is([name^="transfer-"],[name="ageConfirmed"])',
          )
          .all())
          await box.check({ timeout: 3000 });
        await press(action(4));
      }
    }
    const inputs = page.locator(".consentui .cu-fields input:enabled");
    const analytics = page.locator(
      '.consentui .cu-fields input[name="analytics"]:enabled',
    );
    const bannerDialog = page.locator(".consentui dialog[open]");
    const bannerReady =
      scenario === "initial" && !inventory
        ? bannerDialog.waitFor({ state: "visible", timeout: 6000 }).then(
            () => true,
            () => false,
          )
        : null;
    let banner = false;
    if (!inventory && scenario !== "initial") {
      try {
        await bannerDialog.waitFor({ state: "visible", timeout: 6000 });
        banner = true;
      } catch {
        complete = false;
      }
      if (scenario === analyticsOnly && !(await analytics.count())) return null;
      if (banner) await observer.beforeChoice();
      if (banner && scenario === "withdraw") {
        await accept();
        await page.waitForTimeout(observationMs);
        await press("> button");
        if (!(await page.locator(".consentui input:enabled:checked").count()))
          complete = false;
        await observer.beforeWithdrawal(observed);
        hosts.clear();
        observed.clear();
        indicators.clear();
        intelligence.reset();
      }
      if (banner && scenario === analyticsOnly) {
        await press(action(3));
        const others = page.locator(
          '.consentui .cu-fields input:enabled:checked:not([name="analytics"])',
        );
        try {
          await analytics.check({ timeout: 3000 });
          const age = page.locator('.consentui input[name="ageConfirmed"]');
          if (await age.count()) await age.check({ timeout: 3000 });
          for (let count = await others.count(); count > 0; count--)
            await others.first().uncheck({ timeout: 3000 });
          await press(action(4));
        } catch {
          complete = false;
        }
      } else if (banner) {
        if (scenario === "accept") await accept();
        else await press(action(1));
      }
    }

    const checkpointMs = Math.min(250, Math.floor(observationMs / 2));
    await page.waitForTimeout(checkpointMs);
    const early = await inspect(page, context, hosts, observed, indicators);
    await page.waitForTimeout(observationMs - checkpointMs);
    if (scenario === "initial")
      banner = bannerReady ? await bannerReady : await bannerDialog.isVisible();
    const snapshot = await observer.snapshot();
    const late = await inspect(page, context, hosts, observed, indicators);
    if (leftOrigin())
      throw Error("Page left configured origin during observation");
    if (banner && scenario !== "initial") {
      if (!(await page.locator(".consentui > button").isVisible()))
        complete = false;
      await press("> button");
      const correct = await inputs.evaluateAll(
        (fields, choice) =>
          fields.length > 0 &&
          (choice !== "analytics-only" ||
            fields.some((field) => field.name === "analytics")) &&
          fields.every(
            (field) =>
              field.checked ===
              (choice === "accept" ||
                (choice === "analytics-only" && field.name === "analytics")),
          ),
        scenario,
      );
      if (!correct) complete = false;
    }
    const granted =
      scenario === "accept"
        ? await inputs.evaluateAll((fields) =>
            fields.filter((f) => f.checked).map((f) => f.name),
          )
        : undefined;
    const verification = observer.finish(snapshot, scenario, granted, observed);
    const matches = unique(
      early.matches,
      late.matches,
      verification.storageMatches,
    );
    const clues=intelligence.result();
    if(options.fingerprintIndicators)clues.apiFamilies=await families(page);
    if(clues.apiFamilies?.length>=3)indicators.add("Multiple device APIs · check for fingerprinting");
    if(clues.tagManager.possibleDuplicate)indicators.add("Possible repeated GTM loader");
    if(clues.unrecognized.some(r=>["analytics","replay","marketing"].includes(r.category)&&
      !(scenario==="analytics-only"&&r.category==="analytics") && !granted?.includes(r.category)))
      indicators.add("Classified host outside allowed purposes");
    const result = {
      scenario,
      intelligence:clues,
      verification,
      complete,
      hosts: unique(early.hosts, late.hosts),
      cookies: unique(early.cookies, late.cookies),
      storage: unique(early.storage, late.storage),
      matches,
      requestMatches: [...observed],
      storageMatches: unique(
        verification.storageMatches,
        ...[early, late].map((r) =>
          [...r.cookies, ...r.storage]
            .map((key) => fromKey(key)?.name)
            .filter(Boolean),
        ),
      ),
      sdkSignals: unique(early.sdkSignals, late.sdkSignals),
      proxyIndicators: unique(early.proxyIndicators, late.proxyIndicators,[...indicators]),
      delayedMatches: late.matches.filter(
        (name) => !early.matches.includes(name),
      ),
      granted,
      violations: violationsFor(scenario, matches, granted),
    };
    if (scenario === "withdraw" && options.checkReload && complete) {
      // Revisit in this same context so persisted preferences and storage survive.
      const response = await page.goto(options.journey?page.url():url.href, {
        waitUntil: "domcontentloaded",
        timeout: 15000,
      });
      if (!response?.ok() || leftOrigin()) throw Error("Reload failed");
      await page.waitForTimeout(observationMs);
      const again = await observer.snapshot();
      const after = await inspect(page, context, hosts, observed, indicators);
      const next = observer.finish(again, "reject", undefined, observed);
      verification.afterReload = {
        google: next.google,
        replay: next.replay,
        storageMatches: next.storageMatches,
      };
      verification.replayConcern ||= next.replayConcern;
      if (next.google === "review") verification.google = "review";
      if (next.server === "review") verification.server = "review";
      verification.deliveries = next.deliveries;
      verification.pixels = next.pixels;
      result.matches = unique(matches, after.matches, next.storageMatches);
      result.violations = violationsFor(scenario, result.matches);
      result.requestMatches = [...observed];
      result.proxyIndicators = [...indicators];
      result.hosts = unique(result.hosts, after.hosts);
      result.cookies = unique(result.cookies, after.cookies);
      result.storage = unique(result.storage, after.storage);
      result.sdkSignals = unique(result.sdkSignals, after.sdkSignals);
      result.storageMatches = unique(
        result.storageMatches,
        next.storageMatches,
        [...after.cookies, ...after.storage]
          .map((k) => fromKey(k)?.name)
          .filter(Boolean),
      );
      result.complete = await page.locator(".consentui > button").isVisible();
      if (result.complete) {
        await press("> button");
        result.complete =
          complete &&
          (await inputs.count()) > 0 &&
          !(await page.locator(".consentui input:enabled:checked").count());
      }
    }
    Object.assign(clues,intelligence.result());
    const links = discover
      ? await page
          .locator("a[href]:not([download])")
          .evaluateAll((anchors) =>
            anchors.slice(0, 250).map((anchor) => anchor.href),
          )
      : [];
    if (leftOrigin())
      throw Error("Page left configured origin during observation");
    let accent, font;
    if (scenario === "initial") {
      if (banner && !inventory)
        result.dialogQA = await dialogQA(bannerDialog.first());
      font = await page.evaluate(() => {
        const family = getComputedStyle(document.body).fontFamily;
        return /monospace|courier/i.test(family)
          ? "mono"
          : /\bgeorgia\b|times new roman|(?:^|,\s*)serif/i.test(family)
            ? "serif"
            : "system";
      });
      const colors = await page.evaluate(() => {
        const meta = document.querySelector(
          'meta[name="theme-color"]',
        )?.content;
        const buttons = [
          ...document.querySelectorAll(
            "button:not(.consentui *),a:not(.consentui *)",
          ),
        ].slice(0, 40);
        return [
          meta,
          ...buttons.map((b) => {
            const rgb = getComputedStyle(b).backgroundColor.match(
              /^rgb\((\d+), (\d+), (\d+)\)$/,
            );
            if (rgb)
              return (
                "#" +
                rgb
                  .slice(1)
                  .map((x) => Number(x).toString(16).padStart(2, "0"))
                  .join("")
              );
          }),
        ];
      });
      accent = colors.find(
        (color) => typeof color === "string" && contrastWithWhite(color) >= 4.5,
      );
      if (bannerFile && (await bannerDialog.count())) {
        const { writeFile } = await import("node:fs/promises");
        const image = await bannerDialog
          .first()
          .screenshot({ type: "png", timeout: 12000, animations: "disabled" });
        await writeFile(bannerFile, image, { mode: 0o600, flag: "wx" });
      }
    }
    return { result, banner, links, accent, font };
  } finally {
    await context.close();
  }
}

// Only a local operator or monitor configuration supplies the target and paths.
export async function audit(target, options = {}) {
  const {
    observationMs = 3000,
    knownVendors,
    maxPages,
    paths = [],
    analyticsOnly: checkAnalytics = true,
    discover = false,
    inventory = false,
    bannerFile,
  } = options;
  if (!["auto", "basic", "advanced"].includes(options.googleMode ?? "auto"))
    throw Error("Invalid Google mode");
  inventoryMap(options.cnames,true);inventoryMap(options.hostLabels);
  const { url, queue, limit } = targetPages(target, paths, discover, maxPages);
  if (
    !Number.isInteger(observationMs) ||
    observationMs < 250 ||
    observationMs > 15000
  )
    throw Error("Observation must be between 250 and 15000 ms");
  if (
    knownVendors !== undefined &&
    (!Array.isArray(knownVendors) ||
      !knownVendors.every((name) =>
        vendors.some((vendor) => vendor.name === name),
      ))
  )
    throw Error("Known vendors must be a JSON array of catalog vendor names");

  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    throw Error("Install Playwright and its Chromium browser to run a scan");
  }
  const browser = await chromium.launch({
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C.UTF-8" },
  });
  const deadline = setTimeout(
    () => {
      void browser.close().catch(() => {});
    },
    6 * 60 * 1000,
  );
  deadline.unref();
  try {
    const pages = [];
    const planned = checkAnalytics ? [...scenarios, analyticsOnly] : scenarios;
    for (const pageUrl of queue) {
      const page = { path: pageUrl.pathname, banner: false, results: [] };
      pages.push(page);
      try {
        const initial = await scenarioResult(
          browser,
          pageUrl,
          "initial",
          observationMs,
          inventory,
          discover,
          options.bannerFiles?.[pages.length - 1] ??
            (pages.length === 1 ? bannerFile : undefined),
          options,
        );
        if (initial.font) page.font = initial.font;
        if (initial.accent) page.accent = initial.accent;
        page.banner = initial.banner;
        page.results.push(initial.result);
        if (discover) {
          for (const link of initial.links) {
            if (queue.length === limit) break;
            let candidate;
            try {
              candidate = new URL(link);
            } catch {
              continue;
            }
            if (
              candidate.origin !== url.origin ||
              candidate.username ||
              candidate.password ||
              candidate.pathname.length > 1024 ||
              queue.some((queued) => queued.pathname === candidate.pathname)
            )
              continue;
            candidate.search = "";
            candidate.hash = "";
            queue.push(candidate);
          }
        }
        if (!inventory && page.banner) {
          for (const scenario of planned.slice(1)) {
            try {
              const outcome = await scenarioResult(
                browser,
                pageUrl,
                scenario,
                observationMs,
                inventory,
                false,
                undefined,
                options,
              );
              if (outcome) page.results.push(outcome.result);
            } catch {
              page.results.push({
                scenario,
                complete: false,
                matches: [],
                hosts: [],
                cookies: [],
                storage: [],
                requestMatches: [],
                storageMatches: [],
                sdkSignals: [],
                proxyIndicators: [],
                delayedMatches: [],
                violations: [],
              });
            }
          }
        }
        page.networkComparison=compareChoices(page.results);
        page.state =
          page.results.some(
            (result) =>
              !result.complete ||
              (result.dialogQA &&
                (!result.dialogQA.accessible ||
                  !result.dialogQA.equalProminence)) ||
              result.verification?.server === "review" ||
              result.verification?.google === "review" ||
              result.violations.length > 0 ||
              result.proxyIndicators.length > 0,
          ) ||
          (!inventory && !page.banner)
            ? "review"
            : "pass";
      } catch {
        page.state = "unavailable";
        page.results = [];
      }
    }

    const rows = pages.flatMap((page) => page.results);
    const matches = unique(...rows.map((result) => result.matches));
    const cookies = unique(...rows.map((result) => result.cookies));
    const newVendors = knownVendors
      ? matches.filter((name) => !knownVendors.includes(name))
      : [];
    const report = {
      origin: url.origin,
      mode: inventory ? "inventory" : "audit",
      pages,
      suggestions: {
        proxyIndicators: unique(...rows.map((r) => r.proxyIndicators)),
        sdkSignals: unique(...rows.map((r) => r.sdkSignals)),
        aliasVendors: unique(...rows.map(r=>r.intelligence?.aliasVendors||[])),
        deviceAPIs: unique(...rows.map(r=>r.intelligence?.apiFamilies||[])),
        unknownHosts: unique(...rows.flatMap(r=>r.intelligence?.unrecognized?.filter(h=>h.category==="unclassified").map(h=>h.host)||[])),
        tagManagerLoads: rows.reduce((n,r)=>n+(r.intelligence?.tagManager.loads||0),0),
        ...(pages[0]?.font && { font: pages[0].font }),
        ...(pages[0]?.accent ? { accent: pages[0].accent } : {}),
        vendors: vendors
          .filter(({ name }) => matches.includes(name))
          .map(({ name, purpose }) => ({ name, purpose })),
        cookies: cookies.map((name) => {
          const vendor = fromKey(name);
          return {
            name,
            vendor: vendor?.name ?? null,
            purpose: vendor?.purpose ?? "review",
          };
        }),
      },
      remediation: remediation(pages),
      newVendors,
    };
    const aggregate = summary(monitorEvidence(report));
    return {
      ...report,
      results: pages.length === 1 ? pages[0].results : aggregate.checks,
      coverage: aggregate.coverage,
      verification: aggregate.verification,
      review: aggregate.state !== "pass",
    };
  } finally {
    clearTimeout(deadline);
    await browser.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const report = await audit(process.argv[2], scanOptions(process.env));
    console.log(JSON.stringify(report, null, 2));
    if (report.review) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
