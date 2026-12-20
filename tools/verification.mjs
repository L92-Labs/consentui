import { scanVendors as vendors } from "../public/signals.js";
import { detectorGroups, requestVendor, fromKey } from "../public/signals.js";
import { violationsFor } from "../server/monitor.mjs";

const purposes = new Map(vendors.map((v) => [v.name, v.purpose]));
const googleTags = new Set([
  "Google Analytics",
  "Google Ads",
  "Google Tag Manager",
]);
const fields = [
  "analytics_storage",
  "ad_storage",
  "ad_user_data",
  "ad_personalization",
];

// Keep only the ordered consent commands, never event payloads or identifiers.
async function commands(page) {
  return page
    .evaluate((keys) => {
      const out = [];
      if (!Array.isArray(window.dataLayer)) return out;
      for (const item of window.dataLayer.slice(0, 2000)) {
        if (
          item?.[0] === "consent" &&
          ["default", "update"].includes(item[1])
        ) {
          out.push({
            type: item[1],
            values: keys.map((k) => {
              const v = item[2]?.[k];
              return v === undefined
                ? null
                : v === "granted" || v === "denied"
                  ? v
                  : "invalid";
            }),
            regional: !!item[2]?.region,
          });
        } else if (
          ["config", "event"].includes(item?.[0]) ||
          item?.event === "gtm.js"
        )
          out.push({ type: "dispatch" });
      }
      if (window.dataLayer.length > 2000) out.push({ type: "incomplete" });
      return out;
    }, fields)
    .catch(() => [{ type: "incomplete" }]);
}

export function googleCheck(events, allowed, mode, loaded, required = false) {
  if (!events.length && !loaded && !required) return "unverified";
  // Basic implementations can withhold the entire tag until opt-in.
  if (
    !events.length &&
    !loaded &&
    mode === "basic" &&
    !allowed.includes("analytics")
  )
    return "withheld";
  if (
    events[0]?.type !== "default" ||
    events[0].values.some((v) => v !== "denied")
  )
    return "review";
  const state = [...events[0].values];
  for (const e of events) {
    if (e.type === "incomplete" || e.regional) return "review";
    if (e.type === "dispatch") continue;
    if (e.type === "default" && e.values.includes("granted")) return "review";
    for (const [i, v] of e.values.entries()) {
      if (
        v === "invalid" ||
        (v === "granted" && !allowed.includes(i ? "marketing" : "analytics"))
      )
        return "review";
      if (v) state[i] = v;
    }
  }
  return (state[0] === "granted") === allowed.includes("analytics")
    ? "checked"
    : "review";
}

export function delivery(response, url) {
  const request = response.request();
  if (
    !response.ok() ||
    request.method() !== "POST" ||
    request.redirectedFrom() ||
    new URL(response.url()).origin !== url.origin ||
    (url.protocol !== "https:" &&
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  )
    return;
  const headers = response.headers();
  const vendor = headers["x-consentui-vendor"],
    status = headers["x-consentui-delivery"];
  if (
    purposes.has(vendor) &&
    ["blocked", "forwarded", "confirmed"].includes(status)
  )
    return { vendor, status };
}

async function surfaces(page) {
  const raw = await page.evaluate(async () => {
    const names = async (get) => {
      try {
        return await Promise.race([
          get(),
          new Promise((resolve) => setTimeout(() => resolve(null), 650)),
        ]);
      } catch {
        return null;
      }
    };
    const [db, cache] = await Promise.all([
      names(async () => (await indexedDB.databases()).map((d) => d.name)),
      names(() => caches.keys()),
    ]);
    const links = [];
    for (const node of [
      ...document.querySelectorAll("a[href],iframe[src]"),
    ].slice(0, 500)) {
      try {
        const u = new URL(node.href || node.src);
        if (/^https?:$/.test(u.protocol))
          links.push({
            host: u.hostname,
            path: u.pathname.slice(0, 128),
            frame: node.tagName === "IFRAME",
            linker: u.searchParams.has("_gl"),
          });
      } catch {}
    }
    return { db: db?.slice(0, 500), cache: cache?.slice(0, 500), links };
  });
  const bookingLinks = new Set(),
    frames = new Set(),
    linker = new Set();
  for (const { host, path, frame, linker: hasLinker } of raw.links) {
    const name = requestVendor(new URL("https://" + host + path));
    if (detectorGroups.booking.includes(name)) {
      if (!frame) bookingLinks.add(name);
      if (hasLinker) linker.add(name);
    }
    if (frame && name) frames.add(name);
  }
  const storageMatches = [
    ...new Set(
      [...(raw.db || []), ...(raw.cache || [])]
        .map((k) => k && fromKey(k)?.name)
        .filter(Boolean),
    ),
  ];
  return {
    bookingLinks: [...bookingLinks],
    frames: [...frames],
    linker: [...linker],
    storageMatches,
    databases: raw.db?.length ?? null,
    caches: raw.cache?.length ?? null,
  };
}

export function observe(
  page,
  url,
  { googleMode = "auto", verifyServer = false },
) {
  let before = [],
    accepted = [],
    loaded = false,
    earlyTag = false,
    earlyDelivery = false;
  const pixels = new Set(),
    receipts = new Map(),
    priorReplay = new Set();
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (!["http:", "https:"].includes(u.protocol)) return;
    const name = requestVendor(u);
    if (googleTags.has(name)) loaded = true;
    if (name && req.resourceType() === "image") pixels.add(name);
  });
  if (verifyServer)
    page.on("response", (res) => {
      const r = delivery(res, url);
      if (r) receipts.set(r.vendor + " " + r.status, r);
    });
  return {
    async beforeChoice() {
      before = await commands(page);
      earlyTag = loaded;
      earlyDelivery = [...receipts.values()].some(
        (r) => r.status !== "blocked",
      );
    },
    async beforeWithdrawal(observed) {
      accepted = await commands(page);
      for (const name of observed)
        if (purposes.get(name) === "replay") priorReplay.add(name);
      receipts.clear();
      pixels.clear();
      loaded = false;
    },
    async snapshot() {
      const [evidence, events] = await Promise.all([
        surfaces(page),
        commands(page),
      ]);
      return {
        evidence,
        events,
        receipts: [...receipts.values()],
        pixels: [...pixels],
        loaded,
      };
    },
    finish(snapshot, scenario, granted, observed) {
      const {
        evidence,
        events,
        receipts: rows,
        pixels,
        loaded: tag,
      } = snapshot;
      const allowed =
        scenario === "analytics-only" ? ["analytics"] : granted || [];
      const withdrawn = scenario === "withdraw";
      const required =
        googleMode !== "auto" ||
        before.length > 0 ||
        accepted.length > 0 ||
        earlyTag;
      // A reload can reset the queue. Otherwise check only commands after withdrawal.
      const continued =
        withdrawn &&
        accepted.length &&
        events.length >= accepted.length &&
        accepted.every(
          (v, i) => JSON.stringify(v) === JSON.stringify(events[i]),
        );
      const finalEvents = continued
        ? [accepted[0], ...events.slice(accepted.length)]
        : events;
      let google = googleCheck(finalEvents, allowed, googleMode, tag, required);
      if (
        (earlyTag && !before.length) ||
        (googleMode === "basic" && (earlyTag || (!allowed.length && tag))) ||
        (before.length &&
          googleCheck(before, [], googleMode, earlyTag) === "review") ||
        (withdrawn &&
          required &&
          (googleCheck(
            accepted,
            ["analytics", "marketing"],
            googleMode,
            true,
          ) !== "checked" ||
            (continued &&
              !finalEvents.some(
                (e) => e.type === "update" && e.values[0] === "denied",
              ))))
      )
        google = "review";
      const sent = rows
        .filter((r) => r.status !== "blocked")
        .map((r) => r.vendor);
      const server = !verifyServer
        ? "unverified"
        : earlyDelivery ||
            !rows.length ||
            violationsFor(scenario, sent, granted).length
          ? "review"
          : "attested";
      const replay = [...observed].filter((n) => purposes.get(n) === "replay");
      return {
        ...evidence,
        google,
        server,
        deliveries: rows,
        pixels,
        replayBeforeWithdrawal: [...priorReplay],
        replay,
        replayConcern: violationsFor(scenario, replay, granted).length > 0,
      };
    },
  };
}
