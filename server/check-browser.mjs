import { scanVendors, requestVendor, fromKey } from "../public/signals.js";
import { choosePartial } from "./check-partial.mjs";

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

const controls = {
  accept:
    ".consentui .cu-actions:not(:has(.cu-accept)) > button:nth-child(2),.consentui .cu-accept,#onetrust-accept-btn-handler,#didomi-notice-agree-button,#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll,.cmplz-accept,.cc-allow",
  reject:
    ".consentui .cu-actions > button:first-child,#onetrust-reject-all-handler,#didomi-notice-disagree-button,#CybotCookiebotDialogBodyButtonDecline,.cmplz-deny,.cc-deny",
  reopen:
    ".consentui > button,.ot-sdk-show-settings,.didomi-popup-open,.cmplz-manage-consent",
  withdraw:
    ".consentui .cu-actions > button:first-child,#reject-all-handler,.didomi-components-button--secondary[data-testid=disagree-button],.cmplz-deny",
};
async function click(page, key) {
  const element = page.locator(controls[key]).filter({ visible: true }).first();
  try {
    if (
      !(await element.count()) ||
      (await element.evaluate((e) => !!e.closest("a,form")))
    )
      return false;
    const ours = await element.evaluate((e) => !!e.closest(".consentui"));
    await element.click({ timeout: 1800 });
    await page.waitForTimeout(800);
    return (
      !ours ||
      key === "reopen" ||
      (await page.locator(".consentui > button").isVisible())
    );
  } catch {
    return false;
  }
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

// No browser network access. Only bounded HTTPS reads are replayed into the
// isolated context. Record attempted calls even when no data is forwarded.
export async function inspectSite(
  site,
  { launch, read, signal, journey, profile, device, revisit = false },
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
      const page = await ctx.newPage();
      ctx.on("page", (extra) => {
        if (extra !== page) void extra.close().catch(() => {});
      });
      let names = new Set(),
        hits = [],
        unknown = new Set(),
        proxyHints = new Set(),
        first = true;
      try {
        await ctx.route("**/*", async (route) => {
          try {
            const req = route.request(),
              u = target(req.url()),
              kind = req.resourceType();
            const vendor = requestVendor(u);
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
              hits.length < 12 &&
              vendor?.startsWith("Google") &&
              (/^G1[01-]{2}$/.test(gcs) || /^[0-9a-z]{5,32}$/i.test(gcd))
            )
              hits.push({
                gcs: /^G1[01-]{2}$/.test(gcs) ? gcs : null,
                gcd: /^[0-9a-z]{5,32}$/i.test(gcd) ? gcd : null,
              });
            if (first && kind === "document" && u.href === home.href) {
              first = false;
              return await route.fulfill({
                status: 200,
                headers: html.headers,
                body: html.body,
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
              (["xhr", "fetch"].includes(kind) && u.origin !== origin) ||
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
          } catch {
            skipped++;
            await route.abort().catch(() => {});
          }
        });
        await page.goto(home.href, {
          waitUntil: "domcontentloaded",
          timeout: 15000,
        });
        await page.waitForTimeout(1400);
        const record = async (scenario, observed) => {
          const data = await page.evaluate(() => {
            const google = {},
              sequence = [];
            const queue = Array.isArray(window.dataLayer)
              ? window.dataLayer
              : [];
            const truncated = queue.length > 250;
            for (const cmd of queue.slice(-250)) {
              if (cmd?.[0] === "config" || cmd?.[0] === "event")
                sequence.push(cmd[0]);
              if (
                cmd?.[0] !== "consent" ||
                !["default", "update"].includes(cmd[1])
              )
                continue;
              sequence.push(cmd[1]);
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
            return {
              google,
              sequence,
              truncated,
              keys: [
                ...Object.keys(localStorage),
                ...Object.keys(sessionStorage),
              ].slice(0, 300),
            };
          });
          const keys = [
            ...data.keys,
            ...(await ctx.cookies()).map((c) => c.name),
          ];
          const stored = new Set();
          for (const key of keys) {
            const vendor = fromKey(key);
            if (!vendor) continue;
            stored.add(vendor.name);
            const name = vendor.cookies
              .filter((p) => key.startsWith(p))
              .sort((a, b) => b.length - a.length)[0];
            if (name)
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
          results.push({
            scenario,
            observed,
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
                    truncated: data.truncated === true,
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
        };
        // Initial rows and screenshots come only from the reject visit (or
        // the legacy mobile load), each in a fresh context.
        if (!choice || choice === "reject") {
          await record(mobile ? "mobile" : "initial", true);
          if (!device)
            screenshots[mobile ? "mobile" : "desktop"] = await page
              .screenshot({ type: "jpeg", quality: 55, timeout: 5000 })
              .then((b) => b.toString("base64"))
              .catch(() => null);
        }
        if (!choice) return;
        const prefix = mobile ? "mobile-" : "";
        unknown.clear();
        proxyHints.clear();
        names.clear();
        hits = [];
        // The matrix runner can replay the original page in the same context.
        // Keep these separate from the first-visit observations. A reload
        // measures state only, not whether a specific decision was remembered.
        const recheck = async (key, observed) => {
          if (!device || !revisit || !observed) return;
          first = true;
          await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
          await page.waitForTimeout(1400);
          await record(prefix + key + "-reload", true);
        };
        if (choice === "partial") {
          const applied = await partial(page);
          await record(prefix + "partial", applied);
          await recheck(choice, applied);
          return;
        }
        const clicked = await click(page, choice);
        await record(prefix + choice, clicked);
        await recheck(choice, clicked);
        if (choice === "accept") {
          const opened = clicked && (await click(page, "reopen"));
          unknown.clear();
          proxyHints.clear();
          names.clear();
          hits = [];
          const withdrawn = opened && (await click(page, "withdraw"));
          await record(prefix + "withdraw", withdrawn);
          await recheck("withdraw", withdrawn);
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
