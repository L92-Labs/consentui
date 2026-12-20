# Scanner catalog 1.9: provenance

`public/catalog19.js` adds 162 vendors to the 62 in the base catalog
(`vendors` from `public/index.js`). `public/signals.js` exports the combined
list as `scanVendors` (224 entries, base first). `identify` and `fromKey`
search that list.

## What each entry records

| Field | Meaning |
|---|---|
| `name` | Vendor or product name. Unique across `scanVendors`. |
| `purpose` | Same classes as the base catalog: `analytics`, `replay`, `marketing`, `review`. RUM, APM, error tracking, chat, CMP, embed, payment, font and booking widgets use `review`, as the base catalog does for New Relic, Sentry, Intercom and the booking engines. |
| `domains` | Hosts the vendor serves its script, beacon, widget or booking engine from. A host matches when it equals the domain or is a subdomain of it. |
| `cookies` | Storage key prefixes (cookie or localStorage) named in vendor documentation. They are matched by `keyMatches`, which treats a prefix with no special case as a prefix. |
| `vendorInfo[name].url` | Vendor documentation or product page, the place to check the entry. |
| `vendorInfo[name].description` | One line on what the vendor does on a page. |
| `vendorInfo[name].retention` | Documented browser cookie lifetime, when confirmed. |
| `legacyInfo[name]` | Same metadata for selected base vendors. |

## Evidence for cookie lifetimes

Each entry links directly to its source in the catalog. The values describe
the named cookies only. A browser can shorten the lifetime, and a site can
configure different settings. Cookie expiry does not establish how long a
vendor stores data on its servers.

| Product | Source and scope |
|---|---|
| Yandex Metrica | [Temporary files](https://yandex.com/support/metrica/en/general/cookie-usage) lists a year for the `_ym_uid` cookie. The same name also appears in localStorage. |
| Optimizely | [Experimentation cookies](https://docs.optimizely.com/performance-edge/docs/lZcN-cookies-and-localstorage-in-snippets) measures six months from the most recent page visit. |
| Marketo | [Munchkin lead tracking](https://experienceleague.adobe.com/en/docs/marketo-developer/marketo/javascriptapi/leadtracking/lead-tracking) specifies 730 days. |
| OneTrust | [Banner cookies](https://my.onetrust.com/s/article/UUID-2dc719a8-4be5-8d16-1dc8-c7b4147b88e0?language=en_US) describes the one-year default after interaction. |
| Cookiebot | [Consent expiration](https://support.cookiebot.com/hc/en-us/articles/360023003294-Cookie-consent-expiration-in-Safari-12-1-and-newer) gives the 12-month setting and explains Safari limits. |
| Google Analytics | [GA4 web cookies](https://support.google.com/analytics/answer/11397207) documents two years for both GA4 cookies. |
| Meta Pixel | [Meta cookie examples](https://www.meta.com/en-gb/help/quest/681948573016913/) gives 90 days for `_fbp` only. |
| Microsoft Clarity | [SDK constants](https://github.com/microsoft/clarity/blob/master/packages/clarity-js/types/data.d.ts) and [cookie writes](https://github.com/microsoft/clarity/blob/master/packages/clarity-js/src/data/metadata.ts) map `_clck` to 365 days and `_clsk` to one day. |
| Datadog Browser SDK | [RUM cookies](https://docs.datadoghq.com/real_user_monitoring/reference/troubleshooting/?platform=browser) documents rolling 15-minute renewal and a four-hour cap for v7. |
| PostHog | [JavaScript SDK 1.x](https://posthog.com/docs/libraries/js/1.x.x) gives 365 days for `cookie_expiration`. This setting covers cookies only. |

Splunk RUM and Application Insights document session boundaries. The
catalog omits expiry for those entries and for Baidu Tongji, AdRoll,
Quantcast and Stripe because a default cookie lifetime was unconfirmed.

## Coverage by category

- **RUM, APM and errors (19):** Akamai mPulse, AppDynamics, Raygun, TrackJS,
  Splunk RUM, SpeedCurve LUX, Honeycomb, Sematext, Instana, Application
  Insights, Pingdom RUM, Site24x7 RUM, Request Metrics, plus replay tools
  Highlight, OpenReplay, Quantum Metric, Lucky Orange, Crazy Egg, Inspectlet.
- **Hospitality, travel and restaurants (26):** Amadeus iHotelier, D-EDGE,
  Profitroom, Little Hotelier, WebRezPro, HotelRunner, Lodgify, Guesty,
  Hostaway, TrustYou, ReviewPro, Tripadvisor widgets, Triptease, Revinate,
  Koddi, Asksuite, HiJiffy, Quicktext, OpenTable, SevenRooms, Resy, TheFork,
  FareHarbor, Rezdy, Bokun, Checkfront.
- **Analytics, experimentation, tag managers, CDPs:** Clicky, Yandex Metrica,
  Baidu Tongji, Piwik PRO, Simple Analytics, Pirsch, GoatCounter, Cloudflare
  and Vercel web analytics, Optimizely, VWO, AB Tasty, Kameleoon, Tealium,
  RudderStack, mParticle and others.
- **Advertising, identity, affiliate, marketing automation:** AdRoll,
  Outbrain, Quantcast, Xandr, LiveRamp ATS, ID5, Impact, CJ, Branch, Braze,
  Marketo, Eloqua, Customer.io and others.
- **Consent platforms, chat, embeds, payments, fonts:** OneTrust, Cookiebot,
  Didomi, Usercentrics, TrustArc, iubenda, Drift, LiveChat, Crisp, Wistia,
  Stripe, Google Fonts, Adobe Fonts and others.

## How entries were chosen

- Sources: vendor public documentation, help centres and product pages, as
  linked in `vendorInfo`. No live site was scanned. No restricted or
  licensed tracker list was copied.
- Domains are vendor-owned hostnames. Shared infrastructure that would
  misattribute requests is left out: generic CDNs, `gstatic.com`, and
  `www.google.com` paths, which the base rules already handle.
- No extra domain is a suffix match for a base domain, and no extra cookie
  prefix matches a base vendor's key. Base entries come first, so base
  attribution is unchanged. `tests/catalog19.spec.js` checks both.
- Short or generic first-party names were left out where the documented name
  would match unrelated keys. Examples: Pardot `visitor_id*`, Boomerang `RT`,
  Clicky `heatmaps_g2g_`.

## What was not verified in this change

- The lifetime review covered the sources above. Other links, hostnames
  and storage keys have not all been independently rechecked.
- Several hospitality entries (Koddi, Revinate, HotelRunner, Hostaway and the
  chatbots) match on the vendor's whole domain. On those domains, requests
  for the vendor's own marketing site are also attributed to the vendor.

## Tests

`tests/catalog19.spec.js` covers:

- the catalog has at least 150 distinct vendors and keeps base order;
- every extra entry has the right shape, a purpose and a `vendorInfo` entry
  with an https URL;
- positive fixtures: every extra domain and subdomain, every extra
  cookie prefix, and named RUM, hospitality, consent and ad URLs and keys;
- negative fixtures: lookalike hosts (`<domain>.attacker.test`,
  `evil<domain>`), generic first-party keys (`session`, `cart_id`, `lang`
  and others), and base keys still resolving to their base vendors.

## Alpha.2 expansion (2026-12-20)

Seven vendors were added. Each linked documentation page was fetched and
contains the listed host strings; no cookie keys or lifetimes are claimed.

| Vendor | Purpose | Hosts | Source |
|---|---|---|---|
| Statsig | analytics | api.statsig.com, statsigapi.net, featuregates.org, prodregistryv2.org | [JavaScript SDK](https://docs.statsig.com/client/javascript-sdk) |
| GrowthBook | analytics | cdn.growthbook.io | [JS SDK](https://docs.growthbook.io/lib/js) |
| Userpilot | analytics | js.userpilot.io | [Installation](https://docs.userpilot.com/developer/installation) |
| OneSignal | marketing | cdn.onesignal.com | [Web SDK setup](https://documentation.onesignal.com/docs/web-sdk-setup) |
| Tapfiliate | marketing | script.tapfiliate.com | [JavaScript](https://tapfiliate.com/docs/javascript/) |
| Rewardful | marketing | r.wdfl.co | [JavaScript API](https://developers.rewardful.com/javascript-api/overview) |
| Tally | review | tally.so | [Developer resources](https://tally.so/help/developer-resources) |

Not added because the fetched page did not show the script host: Cabin,
Usermaven, FirstPromoter, Chili Piper, Cal.com, Chameleon, Okendo, Judge.me,
Permutive, AudioEye, Mutiny. Self-hosted collectors (Snowplow, Countly) have
no fixed vendor host.
