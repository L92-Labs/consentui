import { representativePages, comparePages } from "./check-pages.mjs";
import { bannerSnapshot } from "./check-forensics.mjs";
import { deepAction } from "./check-extra.mjs";
import { installObserver, observations, readGoogleQueues, storageLabel } from "./check-observations.mjs";
import { detectHotel, hotelAction, hotelPersistence } from "./check-hotel.mjs";
import { detectWoptimo, woptimoAction, wallPersistence } from "./check-woptimo.mjs";
import { controls, click, recommend, scopedHints } from "./check-actions.mjs";
import { scanVendors, requestVendor, fromKey, detectorGroups } from "../public/signals.js";
import { summarizeControls } from "./check-controls.mjs";
import { choosePartial } from "./check-partial.mjs";

// DataGuard renders its dialog from two public static files. Preserve
// browser CORS, and never forward query strings or browser credentials.
export function isBannerAsset(url) {
  return url.origin === "https://cdn.assets-dataguard.api-and-you.com" &&
    !url.search && !url.username && !url.password &&
    /^\/default\/(?:templates\/model\.html|languages\/dataguard\.[a-z]{2}(?:-[A-Za-z]{2})?\.json)$/.test(url.pathname);
}

export function target(value) {
  if (typeof value !== "string" || value.length > 2048) throw Error("url");
  const u = new URL(value);
  if (
    u.protocol !== "https:" ||
    u.port ||
    u.username ||
    u.password ||
    !/^(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}$/.test(u.hostname) ||
    /\.(localhost|internal|local|lan|home|arpa|onion|invalid)$/.test(u.hostname)
  )
    throw Error("url");
  u.hash = "";
  return u;
}

// Optional visitor profile: validated before launch so bad input never reaches
// the browser. HTTP locale is applied by the caller's read adapter.
function visitorProfile(profile) {
  if (profile == null) return {};
  if (typeof profile !== "object" || Array.isArray(profile))
    throw Error("profile");
  const { locale, timezoneId, gpc } = profile;
  if (
    (locale !== undefined &&
      (typeof locale !== "string" ||
        !/^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i.test(locale))) ||
    (timezoneId !== undefined &&
      (typeof timezoneId !== "string" ||
        timezoneId.length > 64 ||
        !/^[a-z_]+(?:\/[a-z0-9_+-]+){0,2}$/i.test(timezoneId))) ||
    (gpc !== undefined && typeof gpc !== "boolean")
  )
    throw Error("profile");
  return {
    ...(locale ? { locale } : {}),
    ...(timezoneId ? { timezoneId } : {}),
    gpc: gpc === true,
  };
}

// Consent Replay: privacy-minimal, relative-time events. Only recognized
// catalog vendor names, fixed labels and counts are kept; never URLs, hosts,
// paths, values or unknown key names. See REPLAY.md.
const STORES = ["cookie", "localStorage", "sessionStorage", "indexedDB"];
const REPLAY_CAP = 200;
const RESOURCES = ["script", "xhr", "fetch", "ping", "image"];
export function storageCheckpoint(keysByStore, previous) {
  const stores = {},
    added = {},
    removed = {},
    unrecognized = {};
  for (const store of STORES) {
    const names = new Set();
    let unknown = 0;
    for (const key of keysByStore?.[store] ?? []) {
      const vendor = typeof key === "string" ? storageLabel(key) : null;
      if (vendor) names.add(vendor);
      else unknown++;
    }
    stores[store] = [...names].sort();
    const before = new Set(previous?.[store] ?? []);
    added[store] = stores[store].filter((n) => !before.has(n));
    removed[store] = [...before].filter((n) => !names.has(n)).sort();
    unrecognized[store] = unknown;
  }
  return { stores, added, removed, unrecognized };
}
function replayClock() {
  const start = Date.now();
  let last = 0;
  return () => (last = Math.max(last, Math.round((Date.now() - start) / 100) * 100));
}

async function partial(page) {
  let timer;
  try {
    return (
      (await Promise.race([
        choosePartial(page),
        new Promise((resolve) => (timer = setTimeout(resolve, 10000, false))),
      ])) === true
    );
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// Inspect a bounded sample of public content links. Validate outside the
// page and never click links, run their event handlers or follow redirects.
async function contentLink(page, home) {
  const links = await page.evaluate(() =>
    Array.from(document.links).slice(0, 60)
      .filter(a => a.matches("a[href]:not([download])") && !a.closest("form"))
      .map(a => a.href).filter(h => h.length <= 2048),
  );
  if (!Array.isArray(links)) return;
  for (const href of links.slice(0, 60)) {
    if (typeof href !== "string" || /[?#]/.test(href)) continue;
    let url;
    try { url = target(href); } catch { continue; }
    if (url.origin !== home.origin || url.pathname === home.pathname) continue;
    if (/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:about(?:-us)?|contact|services|rooms|chambres|blog|news|faq|privacy(?:-policy)?|legal|mentions-legales|a-propos|confidentialite|page-?2)\/?$/i.test(url.pathname))
      return url;
  }
}

// A widget can be present even when the sandbox blocks its frame or
// the site defers loading until interaction. Never play or submit it.
async function passiveWidgets(page, names) {
  const { video, sources } = await page.evaluate(() => ({
    video: !!document.querySelector("video"),
    sources: Array.from(document.querySelectorAll("iframe,script[data-src]"))
      .slice(0, 60).map(e => e.getAttribute("data-src") || e.src)
      .filter(s => s && s.length <= 2048),
  }));
  const vendors = new Set(names);
  if (Array.isArray(sources))
    for (const source of sources.slice(0, 60)) {
      try { vendors.add(requestVendor(target(source))); } catch { /* local embed */ }
    }
  const labels = [];
  if (video === true || vendors.has("YouTube") || vendors.has("Vimeo")) labels.push("video");
  if (vendors.has("Google Maps")) labels.push("map");
  if (vendors.has("Calendly") || detectorGroups.booking.some(v => vendors.has(v))) labels.push("booking");
  return labels;
}

// Compare explicit purpose switches on a verified reopen. A hidden banner,
// retained storage key or lack of tracking alone says nothing about consent.
async function purposeState(page, choice, reopened = false) {
  return page.evaluate(({ choice, reopened }) => {
    const roots = document.querySelectorAll(".consentui > dialog .cu-fields");
    if (roots.length !== 1 || (reopened &&
        (!roots[0].closest("dialog[open]") || !roots[0].getClientRects().length))) return null;
    const inputs = [...roots[0].querySelectorAll("input")];
    if (!inputs.length || new Set(inputs.map(i => i.name)).size !== inputs.length ||
        inputs.some(i => i.type !== "checkbox" || i.disabled ||
          !["analytics", "marketing", "replay", "preferences"].includes(i.name))) return null;
    if (choice === "partial" && (inputs.length < 2 || !inputs.some(i => i.name === "analytics"))) return null;
    return {
      scope: inputs.map(i => i.name).sort().join(","),
      matches: inputs.every(i => i.checked === (choice === "accept" || (choice === "partial" && i.name === "analytics"))),
    };
  }, { choice, reopened });
}

async function remembered(page, choice, scope) {
  if (!scope) return null;
  const state = await purposeState(page, choice, true);
  return state?.scope === scope && typeof state.matches === "boolean" ? state.matches : null;
}

const extraChoices = ["marketing", "preferences", "reject-accept", "accept-restrict"];

function confirmedWrites(row) {
  return [...new Set((row.observations?.lifecycle ?? [])
    .filter(item => ["created", "expiry-extended"].includes(item.action))
    .map(item => item.vendor))];
}

function deepPlan(results, device) {
  const devices = device ? [device === "mobile"] : [false, true];
  const task = (mobile, action) => ({
    mobile, action, scenario: (mobile ? "mobile-" : "") + action,
  });
  const eligible = results.filter(row => row.observed &&
    /^(?:mobile|(?:mobile-)?(?:initial|reject|withdraw|partial))$/.test(row.scenario));
  const suspicious = eligible.filter(row => {
    const partial = row.scenario.endsWith("partial");
    return [...row.requests, ...confirmedWrites(row)].some(name =>
      !partial || !scanVendors.some(v => v.name === name && v.purpose === "analytics")) ||
      row.hits.some(hit => partial ? /^G11/.test(hit.gcs) : /^G1.*1/.test(hit.gcs));
  }).map(row => row.scenario);
  const repeat = name => task(name.startsWith("mobile"),
    name === "mobile" ? "initial" : name.replace(/^mobile-/, ""));
  const retry = suspicious.map(repeat);
  const jobs = [
    ...devices.map(m => task(m, "idle")),
    ...retry,
    ...retry,
    ...["secondary", ...extraChoices].flatMap(action => devices.map(m => task(m, action))),
  ];
  const appendSuggestions = selected => {
    if (!Array.isArray(selected)) return;
    const extra = [...new Set(selected.slice(0, 16))]
      .filter(name => !suspicious.includes(name) && eligible.some(row => row.scenario === name))
      .map(repeat);
    jobs.push(...extra, ...extra);
  };
  return { jobs, appendSuggestions };
}

function skippedRun(scenario, reason) {
  return { scenario, observed: false, reason, requests: [], storage: [], writes: [], gcs: [] };
}

// Two isolated contexts at most. Both share the base asset cache, byte and
// request limits. Keep the plan order even when visits finish out of order.
async function runDeep({ jobs, appendSuggestions }, visit, signal, deadline, controller, suggest) {
  const completed = new Map();
  let cursor = 0, timer;
  const stop = () => controller.abort();
  const expired = () => signal.aborted || controller.signal.aborted || Date.now() >= deadline;
  const worker = async () => {
    while (!expired() && cursor < jobs.length) {
      const index = cursor++;
      const { mobile, action, scenario } = jobs[index];
      if (action === "idle" && deadline - Date.now() < 15000) {
        completed.set(index, skippedRun(scenario, "budget"));
        continue;
      }
      const choice = action === "withdraw" ? "accept"
        : ["secondary", "initial"].includes(action) ? "reject" : action;
      try {
        const row = await visit(mobile, choice, action);
        if (expired()) return;
        completed.set(index, row?.observed ? {
          scenario, observed: true, requests: row.requests, storage: row.storage,
          ...(row.evidence?.truncated || row.replay?.truncated || row.observations?.forensics?.truncated ? {truncated:true} : {}),
          writes: confirmedWrites(row), gcs: [...new Set(row.hits.map(h => h.gcs).filter(Boolean))],
          ...(row.recordedChoice ? { recordedChoice: row.recordedChoice } : {}),
          elapsedMs: row.observations.timing?.elapsedMs,
          ...(row.observations.timing?.finalBoundary ? { finalBoundary: true } : {}),
          ...(row.observations.incompleteStores ? { incompleteStores: row.observations.incompleteStores } : {}),
        } : skippedRun(scenario, row?.reason ?? (action === "secondary" && !row ? "navigation" : "unconfirmed")));
      } catch {
        if (!expired()) completed.set(index, skippedRun(scenario, "failed"));
      }
    }
  };
  try {
    if (!expired()) {
      signal.addEventListener("abort", stop, { once: true });
      timer = setTimeout(stop, deadline - Date.now());
      const stopped = new Promise(resolve => controller.signal.addEventListener("abort", () => resolve(), { once: true }));
      // Ask during idle visits. Neither planner latency nor its recommendations
      // can displace deterministic checks, including both repeat rounds.
      const recommendations = async () => {
        if (!suggest) return;
        let timeout;
        try {
          return await Promise.race([stopped, suggest(),
            new Promise(resolve => { timeout = setTimeout(resolve, 5000); })]);
        } catch { /* Optional planning is best effort. */ }
        finally { clearTimeout(timeout); }
      };
      const first = await Promise.race([stopped, Promise.all([worker(), worker(), recommendations()])]);
      if (first && !expired()) {
        appendSuggestions(first[2]);
        await Promise.race([stopped, Promise.all([worker(), worker()])]);
      }
    }
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    stop();
  }
  const skipped = {};
  const runs = jobs.map(({ scenario }, index) => {
    const run = completed.get(index) ?? skippedRun(scenario, signal.aborted ? "aborted" : "budget");
    if (!run.observed) skipped[run.reason] = (skipped[run.reason] ?? 0) + 1;
    return run;
  });
  return { runs, skipped };
}

// No browser network access. Only bounded HTTPS reads are replayed into the
// isolated context. Record attempted calls even when no data is forwarded.
export async function inspectSite(
  site,
  { launch, read, signal, journey, profile, device, controlSummary, planControls, revisit = false, scroll = false, extended = false,
    pages = false, deep = false, deepBudgetMs = 165000, planRepeats },
) {
  const { gpc, ...visitor } = visitorProfile(profile);
  if (
    device !== undefined &&
    (!journey || !["desktop", "tablet", "mobile"].includes(device))
  )
    throw Error("device");
  const deadline = Date.now() + (Number.isFinite(deepBudgetMs) ? Math.min(165000, deepBudgetMs) : 0);
  const browser = await launch();
  let closing;
  const close = () => (closing ??= browser.close().catch(() => {}));
  signal.addEventListener("abort", close, { once: true });
  const cache = new Map(),
    results = [],
    screenshots = {},
    cookies = new Map();
  let origin = site.origin,
    bytes = 0,
    requests = 0,
    skipped = 0;
  const requestSkips = { method: 0, resource: 0, external: 0, measurement: 0, failed: 0 };
  let readSignal = signal;
  // Only the three eligible HTML documents may draw on this extra budget.
  // Their scripts and assets continue to use the original shared limits.
  let documentBytes = 0, documentCount = 0;
  async function resource(url, comparisonDocument = false) {
    if (readSignal.aborted || (comparisonDocument ? ++documentCount > 3 || documentBytes >= 6000000 : ++requests > 100 || bytes > 15e6))
      throw Error("budget");
    const res = await read(url, readSignal, profile);
    const chunks = [];
    let length = 0;
    try {
      if (res.body)
        for await (const chunk of res.body) {
          length += chunk.length;
          if (comparisonDocument) documentBytes += chunk.length;
          else bytes += chunk.length;
          if (readSignal.aborted || length > 3e6 || (comparisonDocument ? documentBytes > 6e6 : bytes > 16e6)) throw Error("budget");
          chunks.push(chunk);
        }
      const setCookies =
        res.headers.getSetCookie?.() ??
        res.headers.getAll?.("Set-Cookie") ??
        [];
      return {
        status: res.status,
        headers: {
          ...(setCookies.length ? { "set-cookie": setCookies.join("\n") } : {}),
          "content-type":
            res.headers.get("content-type") || "application/octet-stream",
          ...Object.fromEntries(
            [
              "access-control-allow-origin",
              "content-security-policy",
              "x-content-type-options",
            ]
              .filter((k) => res.headers.has(k))
              .map((k) => [k, res.headers.get(k)]),
          ),
        },
        body: Buffer.concat(chunks),
        location: res.headers.get("location"),
      };
    } finally {
      if (!res.bodyUsed) await res.body?.cancel();
    }
  }
  try {
    if (signal.aborted) throw Error("timeout");
    let home = site,
      html;
    for (let i = 0; i < 5; i++) {
      html = await resource(home);
      if (html.status < 300 || html.status >= 400) break;
      if (!html.location) throw Error("redirect");
      home = target(new URL(html.location, home).href);
      if (
        home.hostname.replace(/^www\./, "") !==
        site.hostname.replace(/^www\./, "")
      )
        throw Error("redirect");
    }
    if (
      html.status !== 200 ||
      !html.headers["content-type"].includes("text/html")
    )
      throw Error("page");
    origin = home.origin;
    let plan, nextPage;
    const entry = home, initialDoc = html;
    let links = [];
    async function visit(mobile, choice, extra, home = entry, html = initialDoc, pageSignal) {
      const rows = extra ? [] : results;
      if (readSignal.aborted) throw Error("timeout");
      const ctx = await browser.newContext({
        viewport:
          device === "tablet"
            ? { width: 820, height: 1180 }
            : mobile
              ? { width: 390, height: 844 }
              : { width: 1280, height: 800 },
        isMobile: mobile || device === "tablet",
        hasTouch: mobile || device === "tablet",
        serviceWorkers: "block",
        acceptDownloads: false,
        ...visitor,
      });
      if (gpc)
        await ctx.addInitScript(() =>
          Object.defineProperty(Navigator.prototype, "globalPrivacyControl", {
            get: () => true,
            configurable: true,
          }),
        );
      const observer = observations();
      const responseCookies = new Set();
      let responseOverflow = false;
      const noteCookies = headers => {
        for (const line of (headers["set-cookie"] || "").split("\n")) {
          const end = line.indexOf("=");
          if (responseCookies.size >= 200) {
            responseOverflow = true;
            break;
          }
          if (end > 0 && end <= 256) responseCookies.add(line.slice(0, end).trim());
        }
      };
      let navigationStart, actionStartMs, actionEndMs, finalBoundary;
      const elapsed = () => Math.max(0, Date.now() - navigationStart);
      const startNavigation = () => {
        navigationStart = Date.now();
        actionStartMs = actionEndMs = undefined;
      };
      await ctx.addInitScript(installObserver);
      const page = await ctx.newPage();
      ctx.on("page", (extra) => {
        if (extra !== page) void extra.close().catch(() => {});
      });
      const stopPage = () => { void ctx.close().catch(() => {}); };
      pageSignal?.addEventListener("abort", stopPage, { once:true });
      const clock = replayClock();
      let events = [],
        eventsTruncated = false,
        lastStores = null;
      const emit = (event) => {
        if (events.length >= REPLAY_CAP) {
          eventsTruncated = true;
          return null;
        }
        const e = { t: clock(), ...event };
        events.push(e);
        return e;
      };
      if (gpc) emit({ kind: "signal", signal: "gpc", basis: "simulated" });
      let names = new Set(),
        hits = [],
        hitsTruncated = false,
        unknown = new Set(),
        proxyHints = new Set(),
        pending = { url: home, document: html };
      try {
        if (pageSignal?.aborted) throw Error("budget");
        await ctx.route("**/*", async (route) => {
          try {
            const req = route.request(),
              u = target(req.url()),
              kind = req.resourceType();
            const vendor = requestVendor(u);
            observer.request(vendor, u.searchParams, req.method() === "POST" ? req.postData() : null, {
              host: u.hostname, path: u.pathname, firstParty: u.origin === origin, kind, ms: elapsed(),
            });
            const attempt = vendor
              ? emit({
                  kind: "request",
                  vendor,
                  resource: RESOURCES.includes(kind) ? kind : "other",
                  outcome: "attempted",
                  basis: "observed",
                })
              : null;
            if (vendor) names.add(vendor);
            // Retain counts and fixed labels only. Hostnames, paths and query
            // parameters can contain identifiers, even on first-party URLs.
            else if (
              u.origin !== origin &&
              unknown.size < 100 &&
              ["script", "xhr", "fetch", "ping"].includes(kind)
            )
              unknown.add(u.hostname);
            if (u.origin === origin) {
              if (
                /\/(?:g|mp)\/collect\/?$/.test(u.pathname) &&
                /^G-[A-Z0-9]+$/.test(u.searchParams.get("tid") || "")
              )
                proxyHints.add("Google measurement");
              if (
                /\/api\/\d+\/envelope\/?$/.test(u.pathname) &&
                u.searchParams.has("sentry_key")
              )
                proxyHints.add("Sentry envelope");
              if (/\/intake\/v[23]\/rum\/events\/?$/.test(u.pathname))
                proxyHints.add("Elastic RUM");
            }
            const gcs = u.searchParams.get("gcs"),
              gcd = u.searchParams.get("gcd");
            if (
              kind !== "script" &&
              ["Google Analytics", "Google Ads"].includes(vendor) &&
              !/\.(?:js|css|woff2?)$/i.test(u.pathname) &&
              !["/gtag/js", "/gtm.js"].includes(u.pathname) &&
              (/^G1[01-]{2}$/.test(gcs) || /^[0-9a-z]{5,32}$/i.test(gcd) ||
                /^\/(?:[gj]\/|mp\/)?collect\/?$/.test(u.pathname) ||
                /^\/pagead\/(?:1p-)?(?:viewthrough)?conversion(?:\/|$)/.test(u.pathname))
            ) {
              if (hits.length >= 12) hitsTruncated = true;
              else hits.push({
                gcs: /^G1[01-]{2}$/.test(gcs) ? gcs : null,
                gcd: /^[0-9a-z]{5,32}$/i.test(gcd) ? gcd : null,
              });
              if (/^G1[01-]{2}$/.test(gcs))
                emit({ kind: "signal", signal: "google-gcs", gcs, basis: "observed" });
            }
            if (kind === "document" && pending?.url.href === u.href &&
                req.method() === "GET" && req.frame() === page.mainFrame()) {
              const { document } = pending;
              pending = null;
              noteCookies(document.headers);
              return await route.fulfill({
                status: 200,
                headers: document.headers,
                body: document.body,
              });
            }
            let reason;
            if (req.method() !== "GET") reason = "method";
            else if (!["script", "stylesheet", "image", "font", "xhr", "fetch"].includes(kind))
              reason = "resource";
            else if (["xhr", "fetch"].includes(kind) && u.origin !== origin && !isBannerAsset(u))
              reason = "external";
            else if (/\/(collect|beacon|track|tr|events?)(\/|$)/i.test(u.pathname))
              reason = "measurement";
            if (reason) {
              skipped++;
              requestSkips[reason]++;
              return await route.abort().catch(() => {});
            }
            if (!cache.has(u.href)) cache.set(u.href, resource(u));
            const asset = await cache.get(u.href);
            if (asset.status !== 200) throw Error("asset");
            noteCookies(asset.headers);
            await route.fulfill({
              status: 200,
              headers: asset.headers,
              body: asset.body,
            });
            if (attempt) attempt.outcome = "delivered";
          } catch {
            skipped++;
            requestSkips.failed++;
            await route.abort().catch(() => {});
          }
        });
        emit({ kind: "action", action: "load", applied: true, basis: "simulated" });
        startNavigation();
        await page.goto(home.href, {
          waitUntil: "domcontentloaded",
          timeout: 15000,
        });
        await page.waitForTimeout(extra === "idle" ? 15000 : 1400);
        // Detect by live controls, never by the hostname. A known banner
        // must pass its own verification and cannot fall back to generic clicks.
        const adapter = async () => {
          const [woptimo, marker] = await Promise.all([
            detectWoptimo(page),
            page.locator('html[data-dataguard-model], #dataguardBanner, script[src*="assets-dataguard"][src*="/dist/script.min.js"]').count(),
          ]);
          const hotel = marker > 0 && await detectHotel(page);
          if (woptimo && hotel) return async () => false;
          return woptimo ? woptimoAction : hotel ? hotelAction : null;
        };
        const needsControl = choice && extra !== "idle" && !extraChoices.includes(extra);
        let custom = needsControl ? await adapter() : null;
        // Let late CMPs mount before recording first-load evidence. Waiting
        // inside click() would misattribute pre-choice requests to the action.
        if (!custom && needsControl) {
          const waitingFor = choice === "partial"
            ? ".consentui > dialog[open],#CybotCookiebotDialog,.cky-consent-container,.cmplz-cookiebanner"
            : controls[choice];
          await page.locator(waitingFor + ",#ckieBnr_banner,#dataguardBanner button#btnBannerCustomize").filter({ visible: true }).first()
            .waitFor({ state: "visible", timeout: 1600 })
            .catch(error => { if (error.name !== "TimeoutError") throw error; });
        }
        if (needsControl && !custom) custom = await adapter();
        let scrollCheck;
        if (scroll && extended !== true && (!choice || choice === "reject")) {
          const before = new Set(names);
          const moved = await page.evaluate(() => {
            const y = window.scrollY;
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
            return window.scrollY > y;
          });
          await page.waitForTimeout(900);
          scrollCheck = { scrolled: moved, vendors: moved ? [...names].filter(n => !before.has(n)) : [] };
        }
        // Reserve the action before it can trigger requests, then record its result.
        // Mark the action in the same document as the dataLayer pushes.
        // Interception timestamps and performance.now() have different origins.
        const markConsentAction = () => page.evaluate(() => {
          window.__consentAction?.();
        }).catch(() => {});
        const act = async (action, run) => {
          const event = emit({ kind: "action", action, applied: false, basis: "simulated" });
          if (["reject", "accept", "withdraw", "partial"].includes(action)) await markConsentAction();
          actionStartMs = elapsed();
          actionEndMs = undefined;
          finalBoundary = false;
          const applied = await run();
          if (applied === true && actionStartMs !== undefined) actionEndMs = elapsed();
          if (event) event.applied = applied === true;
          return applied;
        };
        // Only trusted adapter checks can supply a recorded choice. The
        // generic dismissal heuristic does not establish a saved preference.
        let recordedChoice;
        const record = async (scenario, observed) => {
          const [queue, snapshot, banner] = await Promise.all([
            page.evaluate(readGoogleQueues),
            page.evaluate(async () => {
              const keys = name => {
                try { return Object.keys(window[name]).slice(0, 300); }
                catch { return null; }
              };
              let idb = null;
              try {
                // Database names only; never opened, never read.
                idb = await Promise.race([
                  indexedDB.databases().then(d => d.map(x => x?.name)
                    .filter(n => typeof n === "string").slice(0, 100)),
                  new Promise(resolve => setTimeout(resolve, 500, null)),
                ]);
              } catch { /* Missing store data cannot establish deletion. */ }
              return {
                sample: window.__consentObservation?.(),
                local: keys("localStorage"), session: keys("sessionStorage"), idb,
              };
            }),
            observed && (scenario === "initial" || scenario === "mobile")
              ? bannerSnapshot(page).catch(() => undefined) : undefined,
          ]);
          const data = { ...queue, ...snapshot, responseCookies, responseOverflow };
          if (new URL(page.url()).origin !== origin)
            data.local = data.session = data.idb = null;
          const jar = await ctx.cookies().catch(() => null);
          const cookieNames = (jar ?? []).map(c => c.name);
          const checkpoint = storageCheckpoint(
            {
              cookie: cookieNames,
              localStorage: Array.isArray(data.local) ? data.local : [],
              sessionStorage: Array.isArray(data.session) ? data.session : [],
              indexedDB: Array.isArray(data.idb) ? data.idb : [],
            },
            lastStores,
          );
          lastStores = checkpoint.stores;
          const evidence = observer.checkpoint(jar, data.sample, names, {
            actionStartMs, actionEndMs, elapsedMs: elapsed(),
          }, data);
          if (banner && evidence.forensics) evidence.forensics.banner = banner;
          // A capped or unreadable snapshot cannot establish a change in either
          // direction, even if we have a partial list of recognized vendors.
          for (const store of evidence.incompleteStores ?? []) {
            checkpoint.added[store] = [];
            checkpoint.removed[store] = [];
          }
          if (finalBoundary && observed && evidence.timing) evidence.timing.finalBoundary = true;
          // A null scenario is a private, same-visit pre-action baseline.
          // Never emit a result row or add it to the suggested vendors.
          if (scenario === null) return;
          const keys = [
            ...[...(data.local ?? []), ...(data.session ?? [])].slice(0, 300),
            ...cookieNames,
            ...(Array.isArray(data.idb) ? data.idb : []),
          ];
          const stored = new Set();
          for (const key of keys) {
            const vendor = fromKey(key);
            if (!vendor) continue;
            if (vendor.name === "Matomo Cloud") {
              stored.add(storageLabel(key));
              continue;
            }
            stored.add(vendor.name);
            const name = vendor.cookies
              .filter((p) => key.startsWith(p))
              .sort((a, b) => b.length - a.length)[0];
            if (name && observed && !extra)
              cookies.set(name, {
                name,
                vendor: vendor.name,
                purpose: vendor.purpose,
              });
          }
          const google = {};
          for (const phase of ["default", "update"])
            for (const k of [
              "analytics_storage",
              "ad_storage",
              "ad_user_data",
              "ad_personalization",
            ]) {
              const value = data.google?.[phase]?.[k];
              if (["granted", "denied"].includes(value))
                (google[phase] ??= {})[k] = value;
            }
          for (const phase of ["default", "update"])
            if (observed && google[phase])
              emit({
                kind: "signal",
                signal: "google-" + phase,
                states: google[phase],
                basis: "observed",
              });
          emit({ kind: "storage", checkpoint: scenario, ...checkpoint, basis: "inferred" });
          const replay = {
            version: 1,
            mode: "simulation",
            clock: "relative-ms",
            truncated: eventsTruncated,
            events,
          };
          events = [];
          eventsTruncated = false;
          rows.push({
            scenario,
            observed,
            ...(observed && recordedChoice && !scenario.endsWith("-reload") ? { recordedChoice } : {}),
            // Unobserved rows carry no evidence, replay included.
            ...(observed ? { replay, observations: evidence } : {}),
            ...(scrollCheck && ["initial","mobile"].includes(scenario) ? { afterScroll: scrollCheck } : {}),
            requests: observed ? [...names] : [],
            storage: observed ? [...stored] : [],
            google: observed ? google : {},
            hits: observed ? hits : [],
            ...(observed && journey
              ? {
                  evidence: {
                    commands: Array.isArray(data.sequence)
                      ? data.sequence
                          .slice(-250)
                          .filter((k) =>
                            ["default", "update", "config", "event"].includes(
                              k,
                            ),
                          )
                      : [],
                    truncated: data.truncated === true || hitsTruncated,
                    ...(data.regionalDefaults ? { regionalDefaults: true } : {}),
                    unknownHosts: unknown.size,
                    firstParty: [...proxyHints],
                  },
                }
              : {}),
          });
          unknown.clear();
          proxyHints.clear();
          names = new Set();
          hits = [];
          hitsTruncated = false;
          return rows.at(-1);
        };
        let scope;
        const follow = async (row, kind, decision) => {
          if (extended !== true && extra !== "secondary") return;
          const evidence = row.followUp = {
            kind, observed: false, requests: [], storage: [], widgets: [], persisted: null,
          };
          if (!row.observed) return;
          try {
            scope = decision && !custom ? (await purposeState(page, decision))?.scope : null;
            let url = home, document = html;
            if (kind === "navigate") {
              url = await contentLink(page, home);
              if (!url || (nextPage && nextPage.href !== url.href)) return;
              nextPage = url;
              if (!cache.has(url.href)) cache.set(url.href, resource(url));
              document = await cache.get(url.href);
              if (document.status !== 200 || !/^text\/html(?:;|$)/i.test(document.headers["content-type"])) return;
            }
            names.clear();
            if (extra === "secondary") {
              await record(null, false);
              names.clear();
              hits = [];
            }
            if (kind === "scroll") {
              const moved = await page.evaluate(() => {
                const y = window.scrollY;
                window.scrollBy({ top: Math.min(2 * innerHeight, 1800), behavior: "instant" });
                return window.scrollY > y;
              });
              if (!moved) return;
            } else {
              const options = { waitUntil: "domcontentloaded", timeout: 5000 };
              if (kind === "return") await page.goto("about:blank", options);
              pending = { url, document };
              startNavigation();
              if (kind === "reload") await page.reload(options);
              else await page.goto(url.href, options);
              if (pending) return;
            }
            await page.waitForTimeout(900);
            if (page.url() !== url.href) return;
            if (extra === "secondary") return await record("secondary", true);
            const widgets = await passiveWidgets(page, names);
            await record(null, false);
            Object.assign(evidence, {
              observed: true, requests: [...names], widgets,
              storage: [...new Set(Object.values(lastStores).flat())],
            });
            // Acceptance is reopened by the existing withdrawal journey below.
            if (row.recordedChoice && custom === hotelAction)
              evidence.persisted = await hotelPersistence(page, row.recordedChoice);
            if (row.recordedChoice && custom === woptimoAction)
              evidence.persisted = await wallPersistence(page, row.recordedChoice);
            if (scope && decision !== "accept" &&
                await page.locator(".consentui > button").count() === 1 &&
                await click(page, "reopen"))
              evidence.persisted = await remembered(page, decision, scope);
          } catch (error) {
            if (signal.aborted) throw error;
            // A failed optional visit is unobserved, not a clean result.
          } finally {
            pending = null;
          }
        };
        // Initial rows and screenshots come only from the reject visit (or
        // the legacy mobile load), each in a fresh context.
        if (extra === "idle" || extra === "initial") {
          if (page.url() !== home.href) return;
          return await record(extra, true);
        }
        let pageInitial;
        if (extra === "compare") {
          if (pending || page.url() !== home.href) return;
          pageInitial = await record("initial",true);
        }
        if (!extra && (!choice || choice === "reject")) {
          if (pages && !mobile) links = await representativePages(page,home).catch(() => []);
          const initial = await record(mobile ? "mobile" : "initial", true);
          if (!device)
            screenshots[mobile ? "mobile" : "desktop"] = await page
              .screenshot({ type: "jpeg", quality: 55, timeout: 5000 })
              .then((b) => b.toString("base64"))
              .catch(() => null);
          await follow(initial, "scroll");
          if (scroll && initial.followUp)
            initial.afterScroll = {
              scrolled: initial.followUp.observed,
              vendors: initial.followUp.requests.filter(v => !initial.requests.includes(v)),
            };
        }
        if (!choice) return;
        // Snapshot first. Model latency must not change first-load evidence.
        if (!extra && (controlSummary || planControls) && choice === "reject") {
          const summary = await summarizeControls(page).catch(() => []);
          if (summary.length) {
            controlSummary?.push({ mobile: !!mobile, controls: summary });
            if (!custom && planControls && plan === undefined &&
                !(await page.locator(controls.reject).filter({ visible: true }).count()))
              plan = { mobile, layout: JSON.stringify(summary), hints: await recommend(planControls, summary) };
          }
        }
        // Every decision has its own context. Include delayed storage that
        // appeared during planning in the baseline, never as a choice delta.
        await record(null, false);
        const beforeFinal = async () => {
          // Ignore traffic and writes while editing settings. Only activity
          // since the last verified save control belongs to the new choice.
          await record(null, false);
          names.clear();
          hits = [];
          hitsTruncated = false;
          unknown.clear();
          proxyHints.clear();
          events = events.filter(event => event.kind === "action");
          if (events.at(-1)?.action === "withdraw") events.at(-1).t = clock();
          eventsTruncated = false;
          finalBoundary = true;
          await markConsentAction();
          actionStartMs = elapsed();
        };
        const perform = async (key, hints) => {
          recordedChoice = undefined;
          if (!custom) return key === "partial" ? partial(page) : click(page, key, hints);
          try {
            return (await custom(page, key, value => { recordedChoice = value; },
              key === "withdraw" ? beforeFinal : undefined)) === true;
          } catch {
            return false;
          }
        };
        const prefix = mobile ? "mobile-" : "";
        unknown.clear();
        proxyHints.clear();
        names.clear();
        hits = [];
        hitsTruncated = false;
        // Drop load-time activity from the separate acceptance and partial
        // visits, including requests that arrived while taking screenshots.
        events = [];
        eventsTruncated = false;
        // The matrix runner can replay the original page in the same context.
        // Keep these separate from the first-visit observations. A reload
        // measures state only, not whether a specific decision was remembered.
        const recheck = async (key, observed) => {
          if (!device || !revisit || !observed) return;
          pending = { url: home, document: html };
          await act("reload", async () => {
            startNavigation();
            await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
            return true;
          });
          await page.waitForTimeout(1400);
          await record(prefix + key + "-reload", true);
        };
        if (extraChoices.includes(extra)) {
          custom = await adapter();
          if ((custom === woptimoAction && ["marketing","preferences"].includes(extra)) ||
              (custom === hotelAction && extra === "preferences"))
            return skippedRun(prefix + extra, "unsupported");
          const applied = await act(extra, () => deepAction(page, extra, beforeFinal));
          return await record(prefix + extra, applied);
        }
        if (choice === "partial") {
          const applied = await act("partial", () => perform("partial"));
          const row = await record(prefix + "partial", applied);
          if (extra) return row;
          await recheck(choice, applied);
          await follow(row, "return", choice);
          return;
        }
        const currentHints = async () => plan?.mobile === mobile && plan.hints.length
          ? scopedHints(plan, mobile, await summarizeControls(page).catch(() => []))
          : [];
        const hints = await currentHints();
        const clicked = await act(choice, () => perform(choice, hints));
        const row = await record(prefix + choice, clicked);
        if (extra === "compare") {
          if (page.url() !== home.href) return;
          const compact = r => ({
            requests: r.requests, storage: r.storage, writes: confirmedWrites(r),
            ...(r.observations?.incompleteStores ? {incompleteStores:r.observations.incompleteStores} : {}),
            ...(r.recordedChoice ? {recordedChoice:r.recordedChoice} : {}),
            ...(r.observations?.forensics?.banner?.cmp ? {cmp:r.observations.forensics.banner.cmp} : {}),
            gcs:[...new Set(r.hits.map(h => h.gcs).filter(Boolean))],
          });
          return {initial:compact(pageInitial), ...(clicked ? {reject:compact(row)} : {})};
        }
        if (extra === "reject" || (extra === "secondary" && !clicked)) return row;
        if (extra === "secondary") return await follow(row, "navigate", choice);
        await recheck(choice, clicked);
        await follow(row, choice === "accept" ? "reload" : "navigate", choice);
        if (choice === "accept") {
          const opened = clicked && (await act("reopen", () => perform("reopen")));
          if (opened) {
            if (row.followUp?.observed && custom === woptimoAction && row.followUp.persisted === null)
              row.followUp.persisted = await wallPersistence(page, row.recordedChoice, { opened: true }).catch(() => null);
            if (row.followUp?.observed && !custom)
              row.followUp.persisted = await remembered(page, choice, scope).catch(() => null);
            // Exclude reopening from the withdrawal sample without moving
            // the legacy replay baseline away from acceptance.
            const acceptedStores = lastStores;
            await record(null, false);
            lastStores = acceptedStores;
          }
          unknown.clear();
          proxyHints.clear();
          names.clear();
          hits = [];
          hitsTruncated = false;
          events = events.filter(e => e.kind === "action" && e.action === "reopen");
          eventsTruncated = false;
          const withdrawalHints = opened ? await currentHints() : [];
          const withdrawn = opened && (await act("withdraw", () => perform("withdraw", withdrawalHints)));
          const withdrawal = await record(prefix + "withdraw", withdrawn);
          if (extra) return withdrawal;
          await recheck("withdraw", withdrawn);
          await follow(withdrawal, "return", "withdraw");
        }
      } finally {
        pageSignal?.removeEventListener("abort", stopPage);
        await ctx.close().catch(() => {});
      }
    }
    if (journey) {
      for (const mobile of device ? [device === "mobile"] : [false, true])
        for (const choice of ["reject", "accept", "partial"])
          await visit(mobile, choice);
    } else {
      await visit(false, "reject");
      await visit(false, "accept");
      await visit(true);
    }
    const found = new Set(results.flatMap((r) => r.requests.concat(r.storage)));
    // Preserve like-for-like comparison without retaining entry paths or query data.
    const paths = [entry.pathname, ...(pages ? links.map(link => link.url.pathname).sort() : [])];
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([origin, ...paths])));
    const report = {
      origin,
      pageScope: Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join(""),
      ...(device ? { device } : {}),
      results,
      screenshots,
      skipped,
      suggestions: {
        vendors: scanVendors
          .filter((v) => found.has(v.name))
          .map(({ name, purpose }) => ({ name, purpose })),
        cookies: [...cookies.values()],
      },
    };
    if (deep === true) {
      const controller = new AbortController();
      readSignal = controller.signal;
      try {
        report.deep = await runDeep(deepPlan(results, device), visit, signal, deadline, controller,
          planRepeats && (() => planRepeats(results)));
      } catch {
        controller.abort();
        report.deep = { runs: [], skipped: { failed: 1 } };
      }
      report.skipped = skipped;
      report.deep.requestSkips = { ...requestSkips };
    }
    if (pages && journey && !device) {
      const pageController = new AbortController();
      const pageSignal = pageController.signal;
      const stopPages = () => pageController.abort();
      if (signal?.aborted) stopPages();
      signal?.addEventListener("abort", stopPages, { once: true });
      const pageTimer = setTimeout(stopPages, deep ? Math.max(0, Math.min(20000, deadline + 10000 - Date.now())) : 20000);
      readSignal = pageSignal;
      try {
        report.pageChecks = await comparePages(links, async url => {
          // A failed subresource attempt may be cached from a budget-limited visit.
          const cached = await cache.get(url.href)?.catch(() => null);
          return cached || resource(url, true);
        }, (url, doc, stop) => visit(false, "reject", "compare", url, doc, stop), pageSignal);
      } finally {
        clearTimeout(pageTimer);
        signal?.removeEventListener("abort", stopPages);
        readSignal = signal;
      }
      report.skipped = skipped;
    }
    return report;
  } finally {
    signal.removeEventListener("abort", close);
    await close();
  }
}
