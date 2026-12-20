import { vendors } from "./index.js";
import { extraVendors } from "./catalog19.js";

// Base catalog first so its entries win on any overlap.
export const scanVendors = [...vendors, ...extraVendors];

// Walk DNS labels instead of scanning every rule on every request.
// Store catalog positions to preserve first-match order across suffixes.
const domainIndex = new Map();
let longestDomain = 0;
for (const [index, vendor] of scanVendors.entries())
  for (const domain of vendor.domains) {
    if (!domainIndex.has(domain)) domainIndex.set(domain, index);
    longestDomain = Math.max(longestDomain, domain.length);
  }
const storageVendors = scanVendors.filter((vendor) => vendor.cookies.length);

export function identify(host) {
  let first = scanVendors.length;
  // Bound suffix lookups even when the URL parser accepts oversized hosts.
  let dot = host.length;
  while (dot > 0) {
    dot = host.lastIndexOf(".", dot - 1);
    if (host.length - dot - 1 > longestDomain) break;
    const index = domainIndex.get(host.slice(dot + 1));
    if (index !== undefined && index < first) first = index;
  }
  return scanVendors[first];
}

export function requestVendor(u) {
  const vendor = identify(u.hostname)?.name;
  const path = u.pathname;
  if (vendor === "YouTube" && !path.startsWith("/embed/")) return;
  if (vendor === "Vimeo" && !path.startsWith("/video/")) return;
  if (vendor === "Spotify" && !path.startsWith("/embed/")) return;
  if (
    vendor === "Reddit Pixel" &&
    u.hostname === "www.redditstatic.com" &&
    path !== "/ads/pixel.js"
  )
    return;
  if (u.hostname === "www.google.com" && path.startsWith("/maps/embed"))
    return "Google Maps";
  if (vendor === "Meta Pixel") {
    if (u.hostname === "www.facebook.com" && !/^\/tr\/?$/.test(path)) return;
    if (
      u.hostname === "connect.facebook.net" &&
      !/\/(fbevents\.js|signals\/)/.test(path)
    )
      return;
  }
  if (vendor === "PostHog" && /^\/s\/?$/.test(path))
    return "PostHog Session Replay";
  if (
    u.hostname === "www.google.com" &&
    path.startsWith("/pagead/1p-conversion/")
  )
    return "Google Ads";
  if (/^faro-collector-prod-[a-z0-9-]+\.grafana\.net$/.test(u.hostname))
    return "Grafana Faro";
  if (/\/intake\/v[23]\/rum\/events\/?$/.test(path)) return "Elastic APM";
  if (vendor === "Datadog RUM") {
    if (/^\/api\/v2\/logs\/?$/.test(u.pathname)) return "Datadog Logs";
    if (/^\/api\/v2\/replay\/?$/.test(u.pathname))
      return "Datadog Session Replay";
    if (!/^\/api\/v2\/rum\/?$/.test(u.pathname)) return "Datadog Browser SDK";
  }
  if (
    vendor === "Pinterest Tag" &&
    u.hostname === "s.pinimg.com" &&
    !u.pathname.startsWith("/ct/")
  )
    return;
  if (vendor === "Google Tag Manager" && u.pathname === "/gtag/js") {
    const id = u.searchParams.get("id") || "";
    if (/^G-[A-Z0-9]+$/.test(id)) return "Google Analytics";
    if (id.startsWith("AW-")) return "Google Ads";
  }
  return vendor;
}

export function proxySignal(u) {
  if (
    /\/api\/\d+\/envelope\/?$/.test(u.pathname) &&
    u.searchParams.has("sentry_key")
  )
    return "Possible Sentry proxy";
  if (/\/(?:rb_[a-zA-Z0-9_-]+|ruxitagentjs_[^/]+\.js)$/.test(u.pathname))
    return "Possible Dynatrace proxy";
  if (/^\/(posthog|ingest)\/s\/?$/.test(u.pathname))
    return "Possible PostHog replay proxy";
  const path = u.searchParams.get("ddforward") || u.pathname;
  const match = /^\/api\/v2\/(rum|replay|logs)(?:\?|\/|$)/.exec(path);
  if (
    match &&
    (u.searchParams.has("ddforward") ||
      match[1] === "rum" ||
      u.searchParams.get("ddsource") === "browser")
  )
    return (
      "Possible Datadog " + (match[1] === "rum" ? "RUM" : match[1]) + " proxy"
    );
}
export function keyMatches(key, prefix) {
  if (!key.startsWith(prefix)) return false;
  switch (prefix) {
    case "_ga":
      return /^_ga(?:_|$)/.test(key);
    case "mp_":
      return /^mp_.+_mixpanel$/.test(key);
    case "ph_":
      return /^ph_.+_posthog(?:_|$)/.test(key);
    case "AMP_":
      return /^AMP_(?:MKTG_)?[a-f0-9]{10}$/i.test(key);
    case "_dd_s":
    case "_dd_s_v2":
    case "awc":
    case "afUserId":
    case "__kla_id":
    case "__zlcmid":
      return key === prefix;
    default:
      return true;
  }
}
export function fromKey(key) {
  return storageVendors.find((vendor) =>
    vendor.cookies.some((prefix) => keyMatches(key, prefix)),
  );
}

export const detectorGroups = {
  booking: [
    "Mews Booking Engine",
    "Cloudbeds",
    "SiteMinder",
    "SynXis Booking Engine",
    "Amadeus iHotelier","D-EDGE Booking Engine","Profitroom","Little Hotelier","WebRezPro","HotelRunner","Lodgify","Guesty","Hostaway",
    "OpenTable","SevenRooms","Resy","TheFork","FareHarbor","Rezdy","Bokun","Checkfront",
  ],
  embed: [
    "YouTube",
    "Spotify",
    "Vimeo",
    "Calendly",
    "Google Maps",
    "Typeform",
    "Disqus",
  ],
};
