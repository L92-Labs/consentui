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
    domains: ["doubleclick.net", "googleadservices.com"],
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
