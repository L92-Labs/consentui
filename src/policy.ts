import { purposes, type Purpose, type Choice } from "./core.js";

export type RegionalRule = {
  locale?: import("./messages.js").Locale | "auto";
  vendors?: string;
  privacyUrl?: string;
  regions: readonly string[];
  purposes: readonly Purpose[];
  expiresInDays?: number;
};
export type Policy = {
  purposes: readonly Purpose[];
  expiresInDays?: number;
  rules?: readonly RegionalRule[];
};

/** Region is supplied by the site, never inferred from language. First exact match, then country. */
export function resolvePolicy(policy: Policy, region = "") {
  const raw = region.trim().toUpperCase();
  const code = /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(raw) ? raw : "";
  const find = (value: string) =>
    policy.rules?.find((rule) => rule.regions.includes(value));
  const rule = code && (find(code) ?? find(code.split("-")[0]));
  const selected = rule || policy;
  if (
    !selected.purposes.length ||
    selected.purposes.some((p) => !purposes.includes(p))
  )
    throw Error("Invalid policy purposes");
  return {
    ...(rule
      ? {
          ruleId: policy.rules!.indexOf(rule) + 1,
          ...(rule.locale ? { locale: rule.locale } : {}),
          ...(rule.vendors ? { vendors: rule.vendors } : {}),
          ...(rule.privacyUrl ? { privacyUrl: rule.privacyUrl } : {}),
        }
      : {}),
    ...(code.startsWith("US-") ? { saleOptOut: true } : {}),
    purposes: selected.purposes,
    expiresInDays: selected.expiresInDays ?? policy.expiresInDays ?? 180,
  };
}

export const vendors = [
  {
    name: "Google Analytics",
    purpose: "analytics",
    domains: ["google-analytics.com", "analytics.google.com"],
    cookies: ["_ga", "_gid", "_gat"],
  },
  {
    name: "Google Tag Manager",
    purpose: "review",
    domains: ["googletagmanager.com"],
    cookies: [],
  },
  {
    name: "PostHog",
    purpose: "analytics",
    domains: ["posthog.com", "posthog.net"],
    cookies: ["ph_"],
  },
  {
    name: "Meta Pixel",
    purpose: "marketing",
    domains: ["connect.facebook.net", "www.facebook.com"],
    cookies: ["_fbp", "_fbc"],
  },
  {
    name: "Google Ads",
    purpose: "marketing",
    domains: [
      "doubleclick.net",
      "googleadservices.com",
      "googlesyndication.com",
      "googletraveladservices.com",
    ],
    cookies: ["_gcl_"],
  },
  {
    name: "Microsoft Clarity",
    purpose: "replay",
    domains: ["clarity.ms"],
    cookies: ["_clck", "_clsk"],
  },
  {
    name: "Hotjar",
    purpose: "replay",
    domains: ["hotjar.com", "hotjar.io"],
    cookies: ["_hj"],
  },
  {
    name: "Plausible",
    purpose: "analytics",
    domains: ["plausible.io"],
    cookies: [],
  },
  {
    name: "Segment",
    purpose: "analytics",
    domains: ["segment.com", "segment.io"],
    cookies: ["ajs_"],
  },
  {
    name: "Mixpanel",
    purpose: "analytics",
    domains: ["mixpanel.com"],
    cookies: ["mp_"],
  },
  {
    name: "Datadog Browser SDK",
    purpose: "review",
    domains: ["datadoghq-browser-agent.com"],
    cookies: ["_dd_s", "_dd_s_v2"],
  },
  {
    name: "Datadog RUM",
    purpose: "analytics",
    domains: [
      "browser-intake-datadoghq.com",
      "browser-intake-datadoghq.eu",
      "browser-intake-us3-datadoghq.com",
      "browser-intake-us5-datadoghq.com",
      "browser-intake-ap1-datadoghq.com",
      "browser-intake-ap2-datadoghq.com",
      "browser-intake-ddog-gov.com",
    ],
    cookies: [],
  },
  { name: "Datadog Logs", purpose: "review", domains: [], cookies: [] },
  {
    name: "Datadog Session Replay",
    purpose: "replay",
    domains: [],
    cookies: [],
  },
  {
    name: "New Relic Browser",
    purpose: "review",
    domains: ["nr-data.net", "js-agent.newrelic.com"],
    cookies: [],
  },
  {
    name: "Sentry",
    purpose: "review",
    domains: [
      "ingest.sentry.io",
      "ingest.us.sentry.io",
      "ingest.de.sentry.io",
      "browser.sentry-cdn.com",
      "js.sentry-cdn.com",
    ],
    cookies: [],
  },
  {
    name: "Dynatrace",
    purpose: "review",
    domains: ["js-cdn.dynatrace.com", "bf.dynatrace.com"],
    cookies: ["dtCookie", "dtPC", "dtSa", "rxVisitor", "rxvt", "dtLatC"],
  },
  { name: "Elastic APM", purpose: "review", domains: [], cookies: [] },
  {
    name: "Grafana Faro",
    purpose: "review",
    domains: [
      "faro-collector-prod-eu-west-0.grafana.net",
      "faro-collector-prod-us-central-0.grafana.net",
    ],
    cookies: [],
  },
  {
    name: "FullStory",
    purpose: "replay",
    domains: ["rs.fullstory.com", "edge.fullstory.com"],
    cookies: ["fs_uid"],
  },
  {
    name: "LogRocket",
    purpose: "replay",
    domains: ["lr-ingest.io", "lr-in.com", "cdn.logrocket.io"],
    cookies: ["_lr_hb_"],
  },
  {
    name: "Heap",
    purpose: "analytics",
    domains: ["heapanalytics.com", "heap-api.com"],
    cookies: ["_hp2_"],
  },
  {
    name: "Amplitude",
    purpose: "analytics",
    domains: [
      "api2.amplitude.com",
      "api.eu.amplitude.com",
      "cdn.amplitude.com",
    ],
    cookies: ["AMP_"],
  },
  {
    name: "Contentsquare",
    purpose: "replay",
    domains: ["contentsquare.net", "contentsquare.com"],
    cookies: ["_cs_id", "_cs_s"],
  },
  {
    name: "Microsoft Ads",
    purpose: "marketing",
    domains: ["bat.bing.com"],
    cookies: ["_uetvid", "_uetsid"],
  },
  {
    name: "TikTok Pixel",
    purpose: "marketing",
    domains: ["analytics.tiktok.com"],
    cookies: ["_ttp", "_tt_enable_cookie"],
  },
  {
    name: "LinkedIn Insight",
    purpose: "marketing",
    domains: ["snap.licdn.com", "px.ads.linkedin.com"],
    cookies: ["li_fat_id"],
  },
  {
    name: "Pinterest Tag",
    purpose: "marketing",
    domains: ["ct.pinterest.com", "s.pinimg.com"],
    cookies: ["_pin_unauth"],
  },
  {
    name: "Snap Pixel",
    purpose: "marketing",
    domains: ["tr.snapchat.com", "sc-static.net"],
    cookies: ["_scid"],
  },
  {
    name: "Matomo Cloud",
    purpose: "analytics",
    domains: ["matomo.cloud"],
    cookies: ["_pk_id.", "_pk_ses."],
  },
  {
    name: "Fathom",
    purpose: "analytics",
    domains: ["cdn.usefathom.com"],
    cookies: [],
  },
  {
    name: "Umami",
    purpose: "analytics",
    domains: ["cloud.umami.is", "analytics.umami.is"],
    cookies: [],
  },
  {
    name: "HubSpot Analytics",
    purpose: "analytics",
    domains: ["hs-analytics.net", "track.hubspot.com"],
    cookies: ["hubspotutk", "__hstc"],
  },
  {
    name: "Adobe Analytics",
    purpose: "analytics",
    domains: ["omtrdc.net", "2o7.net"],
    cookies: ["s_vi", "s_fid"],
  },
  {
    name: "Bugsnag",
    purpose: "review",
    domains: ["notify.bugsnag.com", "sessions.bugsnag.com"],
    cookies: [],
  },
  {
    name: "Rollbar",
    purpose: "review",
    domains: ["api.rollbar.com", "cdn.rollbar.com"],
    cookies: [],
  },
  {
    name: "Mouseflow",
    purpose: "replay",
    domains: ["mouseflow.com"],
    cookies: ["mf_user"],
  },
  {
    name: "Smartlook",
    purpose: "replay",
    domains: ["rec.smartlook.com", "web-sdk.smartlook.com"],
    cookies: ["SL_C_"],
  },
  {
    name: "Intercom",
    purpose: "review",
    domains: [
      "widget.intercom.io",
      "js.intercomcdn.com",
      "api-iam.intercom.io",
      "api-iam.eu.intercom.io",
      "api-iam.au.intercom.io",
    ],
    cookies: ["intercom-session-"],
  },
  {
    name: "Criteo",
    purpose: "marketing",
    domains: ["criteo.net", "gum.criteo.com"],
    cookies: [],
  },
  {
    name: "Taboola",
    purpose: "marketing",
    domains: ["trc.taboola.com", "cdn.taboola.com"],
    cookies: ["_taboola"],
  },
  {
    name: "PostHog Session Replay",
    purpose: "replay",
    domains: [],
    cookies: [],
  },
  {
    name: "Amazon Ads",
    purpose: "marketing",
    domains: ["amazon-adsystem.com"],
    cookies: [],
  },
  {
    name: "X Ads",
    purpose: "marketing",
    domains: ["static.ads-twitter.com", "analytics.twitter.com"],
    cookies: [],
  },
  {
    name: "Klaviyo",
    purpose: "marketing",
    domains: ["static.klaviyo.com", "a.klaviyo.com"],
    cookies: ["__kla_id"],
  },
  {
    name: "Zendesk",
    purpose: "review",
    domains: ["static.zdassets.com"],
    cookies: ["__zlcmid"],
  },
  {
    name: "AppsFlyer",
    purpose: "marketing",
    domains: ["websdk.appsflyersdk.com", "websdk.appsflyer.com"],
    cookies: ["afUserId"],
  },
  {
    name: "Awin",
    purpose: "marketing",
    domains: ["dwin1.com"],
    cookies: ["awc"],
  },
  {
    name: "Mews Booking Engine",
    purpose: "review",
    domains: ["booking.mews.com", "api.mews.com"],
    cookies: [],
  },
  {
    name: "SynXis Booking Engine",
    purpose: "review",
    domains: ["be.synxis.com"],
    cookies: [],
  },
  {
    name: "SiteMinder",
    purpose: "review",
    domains: ["direct-book.com"],
    cookies: [],
  },
  {
    name: "Cloudbeds",
    purpose: "review",
    domains: ["hotels.cloudbeds.com"],
    cookies: [],
  },
  {
    name: "YouTube",
    purpose: "review",
    domains: ["youtube.com", "youtube-nocookie.com"],
    cookies: [],
  },
  {
    name: "Vimeo",
    purpose: "review",
    domains: ["player.vimeo.com"],
    cookies: [],
  },
  {
    name: "Google Maps",
    purpose: "review",
    domains: ["maps.googleapis.com", "maps.google.com"],
    cookies: [],
  },
  {
    name: "Spotify",
    purpose: "review",
    domains: ["open.spotify.com"],
    cookies: [],
  },
  {
    name: "Calendly",
    purpose: "review",
    domains: ["assets.calendly.com", "calendly.com"],
    cookies: [],
  },
  {
    name: "Typeform",
    purpose: "review",
    domains: ["embed.typeform.com", "form.typeform.com"],
    cookies: [],
  },
  { name: "Disqus", purpose: "review", domains: ["disqus.com"], cookies: [] },
  {
    name: "Sojern",
    purpose: "marketing",
    domains: ["beacon.sojern.com"],
    cookies: [],
  },
  {
    name: "Reddit Pixel",
    purpose: "marketing",
    domains: ["alb.reddit.com", "www.redditstatic.com"],
    cookies: [],
  },
  {
    name: "The Trade Desk",
    purpose: "marketing",
    domains: ["insight.adsrvr.org", "js.adsrvr.org"],
    cookies: [],
  },
] as const;

/** Call before loading tags. Ads remain denied unless explicitly mapped. */
export function googleConsent(
  send: (
    command: "consent",
    mode: "default" | "update",
    values: Record<string, string>,
  ) => void,
  mapAdvertising = false,
) {
  function emit(mode: "default" | "update", choice?: Choice) {
    const ads = mapAdvertising && choice?.marketing ? "granted" : "denied";
    send("consent", mode, {
      analytics_storage: choice?.analytics ? "granted" : "denied",
      ad_storage: ads,
      ad_user_data: ads,
      ad_personalization: ads,
    });
  }
  emit("default");
  return (choice: Choice, grants?: Readonly<Record<string, boolean>>) =>
    emit("update", {
      ...choice,
      analytics:
        choice.analytics && grants?.ga4 !== false && grants?.gtm !== false,
      marketing: choice.marketing && grants?.gtm !== false,
    });
}
