import { installObserver, observations, storageLabel } from "./check-observations.mjs";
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

// No browser network access. Only bounded HTTPS reads are replayed into the
// isolated context. Record attempted calls even when no data is forwarded.
export async function inspectSite(
  site,
  { launch, read, signal, journey, profile, device, controlSummary, planControls, revisit = false, scroll = false, extended = false },
) {
  const { gpc, ...visitor } = visitorProfile(profile);
  if (
    device !== undefined &&
    (!journey || !["desktop", "tablet", "mobile"].includes(device))
  )
    throw Error("device");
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
  async function resource(url) {
    if (signal.aborted || ++requests > 100 || bytes > 15e6)
      throw Error("budget");
    const res = await read(url, signal, profile);
    const chunks = [];
    let length = 0;
    try {
      if (res.body)
        for await (const chunk of res.body) {
          length += chunk.length;
          bytes += chunk.length;
          if (length > 3e6 || bytes > 16e6) throw Error("budget");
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
    async function visit(mobile, choice) {
      if (signal.aborted) throw Error("timeout");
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
      await ctx.addInitScript(installObserver);
      const page = await ctx.newPage();
      ctx.on("page", (extra) => {
        if (extra !== page) void extra.close().catch(() => {});
      });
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
        await ctx.route("**/*", async (route) => {
          try {
            const req = route.request(),
              u = target(req.url()),
              kind = req.resourceType();
            const vendor = requestVendor(u);
            observer.request(vendor, u.searchParams, req.method() === "POST" ? req.postData() : null, {
              host: u.hostname, path: u.pathname, firstParty: u.origin === origin, kind,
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
              return await route.fulfill({
                status: 200,
                headers: document.headers,
                body: document.body,
              });
            }
            if (
              req.method() !== "GET" ||
              ![
                "script",
                "stylesheet",
                "image",
                "font",
                "xhr",
                "fetch",
              ].includes(kind) ||
              (["xhr", "fetch"].includes(kind) && u.origin !== origin && !isBannerAsset(u)) ||
              /\/(collect|beacon|track|tr|events?)(\/|$)/i.test(u.pathname)
            ) {
              skipped++;
              return await route.abort();
            }
            if (!cache.has(u.href)) cache.set(u.href, resource(u));
            const asset = await cache.get(u.href);
            if (asset.status !== 200) throw Error("asset");
            await route.fulfill({
              status: 200,
              headers: asset.headers,
              body: asset.body,
            });
            if (attempt) attempt.outcome = "delivered";
          } catch {
            skipped++;
            await route.abort().catch(() => {});
          }
        });
        emit({ kind: "action", action: "load", applied: true, basis: "simulated" });
        await page.goto(home.href, {
          waitUntil: "domcontentloaded",
          timeout: 15000,
        });
        await page.waitForTimeout(1400);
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
        let custom = choice ? await adapter() : null;
        // Let late CMPs mount before recording first-load evidence. Waiting
        // inside click() would misattribute pre-choice requests to the action.
        if (!custom && choice) {
          const waitingFor = choice === "partial"
            ? ".consentui > dialog[open],#CybotCookiebotDialog,.cky-consent-container,.cmplz-cookiebanner"
            : controls[choice];
          await page.locator(waitingFor + ",#ckieBnr_banner,#dataguardBanner button#btnBannerCustomize").filter({ visible: true }).first()
            .waitFor({ state: "visible", timeout: 1600 })
            .catch(error => { if (error.name !== "TimeoutError") throw error; });
        }
        if (choice && !custom) custom = await adapter();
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
        const act = async (action, run) => {
          const event = emit({ kind: "action", action, applied: false, basis: "simulated" });
          const applied = await run();
          if (event) event.applied = applied === true;
          return applied;
        };
        // Only trusted adapter checks can supply a recorded choice. The
        // generic dismissal heuristic does not establish a saved preference.
        let recordedChoice;
        const record = async (scenario, observed) => {
          const data = await page.evaluate(async () => {
            const google = {},
              sequence = [];
            const queue = Array.isArray(window.dataLayer)
              ? window.dataLayer
              : [];
            const truncated = queue.length > 250;
            let regionalDefaults = false;
            for (const cmd of queue.slice(-250)) {
              if (cmd?.[0] === "config" || cmd?.[0] === "event")
                sequence.push(cmd[0]);
              if (
                cmd?.[0] !== "consent" ||
                !["default", "update"].includes(cmd[1])
              )
                continue;
              sequence.push(cmd[1]);
              if (cmd[1] === "default" && cmd[2]?.region != null) regionalDefaults = true;
              const states = {};
              for (const k of [
                "analytics_storage",
                "ad_storage",
                "ad_user_data",
                "ad_personalization",
              ])
                if (["denied", "granted"].includes(cmd[2]?.[k]))
                  states[k] = cmd[2][k];
              google[cmd[1]] = { ...google[cmd[1]], ...states };
            }
            // Browser locale cannot resolve which geographic rule Google applied.
            if (regionalDefaults) delete google.default;
            return {
              google,
              sample: window.__consentObservation?.(),
              regionalDefaults,
              sequence,
              truncated,
              keys: [
                ...Object.keys(localStorage),
                ...Object.keys(sessionStorage),
              ].slice(0, 300),
              local: Object.keys(localStorage).slice(0, 300),
              session: Object.keys(sessionStorage).slice(0, 300),
              // Database names only; never opened, never read.
              idb: await Promise.race([
                indexedDB?.databases?.()
                  .then((d) => d.map((x) => x?.name).filter((n) => typeof n === "string").slice(0, 100))
                  .catch(() => []) ?? [],
                new Promise((r) => setTimeout(r, 500, [])),
              ]),
            };
          });
          const jar = await ctx.cookies();
          const checkpoint = storageCheckpoint(
            {
              cookie: jar.map((c) => c.name),
              localStorage: Array.isArray(data.local) ? data.local : [],
              sessionStorage: Array.isArray(data.session) ? data.session : [],
              indexedDB: Array.isArray(data.idb) ? data.idb : [],
            },
            lastStores,
          );
          lastStores = checkpoint.stores;
          const evidence = observer.checkpoint(jar, data.sample, names);
          // A null scenario is a private, same-visit pre-action baseline.
          // Never emit a result row or add it to the suggested vendors.
          if (scenario === null) return;
          const keys = [
            ...data.keys,
            ...jar.map((c) => c.name),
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
            if (name && observed)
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
          results.push({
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
          return results.at(-1);
        };
        let scope;
        const follow = async (row, kind, decision) => {
          if (extended !== true) return;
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
              if (kind === "reload") await page.reload(options);
              else await page.goto(url.href, options);
              if (pending) return;
            }
            await page.waitForTimeout(900);
            if (page.url() !== url.href) return;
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
        if (!choice || choice === "reject") {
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
        if ((controlSummary || planControls) && choice === "reject") {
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
        const perform = async (key, hints) => {
          recordedChoice = undefined;
          if (!custom) return key === "partial" ? partial(page) : click(page, key, hints);
          try {
            return (await custom(page, key, (value) => { recordedChoice = value; })) === true;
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
            await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
            return true;
          });
          await page.waitForTimeout(1400);
          await record(prefix + key + "-reload", true);
        };
        if (choice === "partial") {
          const applied = await act("partial", () => perform("partial"));
          const row = await record(prefix + "partial", applied);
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
            const sample = await page.evaluate(() => window.__consentObservation?.());
            observer.checkpoint(await ctx.cookies(), sample, names);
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
          await recheck("withdraw", withdrawn);
          await follow(withdrawal, "return", "withdraw");
        }
      } finally {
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
    return {
      origin,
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
  } finally {
    signal.removeEventListener("abort", close);
    await close();
  }
}
