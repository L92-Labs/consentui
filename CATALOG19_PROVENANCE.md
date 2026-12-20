# Scanner catalog provenance

`public/signals.js` exports 545 detectors as `scanVendors`. The 62 base
entries from `public/index.js` come first, followed by 162 vendor documentation
entries in `public/catalog19.js` and 321 host-based entries in `public/catalog20.js`.
`identify` checks complete DNS labels and keeps the earliest matching catalog
entry. `fromKey` checks only entries with storage rules.

## Alpha.3 host expansion (2026-12-20)

The 321 new detectors cover 562 distinct observed hostnames. Each detector
represents one named entity in Patrick Hulce's
[third-party-web 0.30.0](https://www.npmjs.com/package/third-party-web/v/0.30.0).
Each `vendorInfo[name].url` links to the entity's line in the
[pinned source](https://github.com/patrickhulce/third-party-web/blob/a631d7a773c9338a20446ba0d106fabc0f87b732/data/entities.js).
The source names, categories and host mappings are adapted under the
[MIT license](https://github.com/patrickhulce/third-party-web/blob/a631d7a773c9338a20446ba0d106fabc0f87b732/LICENSE).
Retain the full copyright and permission notice embedded in
`public/catalog20.js` when redistributing the data, including in bulk exports.
The project uses [HTTP Archive](https://httparchive.org/) measurements
as described in its [methodology](https://github.com/patrickhulce/third-party-web#methodology).

| Upstream category | Scanner purpose | Entities |
|---|---|---:|
| ad | marketing | 188 |
| marketing | marketing | 26 |
| analytics | analytics | 77 |
| customer-success | review | 23 |
| consent-provider | review | 4 |
| tag-manager | review | 3 |

### Selection and limits

- Use named entities with more than 50 total occurrences in the package's
  `dist/entities.json`. This threshold applies to the entity across all its
  hosts. It gives no minimum traffic estimate for an individual host.
- Require a `dist/domain-map.csv` row with the observed host, the entity's
  canonical domain (first listed domain) and matching category. Also require
  the host to fall within the entity's explicit wildcard scope. Select one
  or two concrete hosts per entity and retain the scanner's DNS subdomain
  behavior within that scope. For example, `ping.chartbeat.net` matches,
  while `www.chartbeat.com` and `chartbeat.com` remain unclaimed.
- Omit overlapping rules and obvious duplicates, shared infrastructure,
  customer-specific labels and ambiguous services during review. This is a
  curated subset. The published data supplies both cross-checks and can
  contain outdated names or misattributions. No live site was scanned.
- A match identifies an attributed host. Inspect the actual request and
  consent state before drawing conclusions about tracking. No storage
  prefixes, retention periods or replay claims were added. Cabin, Judge.me
  and Permutive now have evidence from this dataset, separate from the
  documentation review in alpha.2.

### Recheck the snapshot

Run from the repository root with Node 24. These commands download only
the two pinned source artifacts. The audit verifies SHA-256 digests for the
source text, both data files and the license, then checks every attribution,
purpose, source line and host. It reads upstream code as text. The scanner
and regular fixture tests require no upstream package or network access.

```sh
set -eu
snapshot=$(mktemp -d)
curl -fsSL https://registry.npmjs.org/third-party-web/-/third-party-web-0.30.0.tgz -o "$snapshot/source.tgz"
echo "1ad015c9187d88d6adfe0ab7d5b9febefa7a093b776bdf97d43ba138f4179041  $snapshot/source.tgz" | sha256sum -c -
tar -xzf "$snapshot/source.tgz" -C "$snapshot" package/LICENSE package/dist/entities.json package/dist/domain-map.csv
curl -fsSL https://raw.githubusercontent.com/patrickhulce/third-party-web/a631d7a773c9338a20446ba0d106fabc0f87b732/data/entities.js -o "$snapshot/entities.js"
node tests/catalog20-source.mjs "$snapshot"
node_modules/.bin/playwright test tests/catalog19.spec.js tests/catalog20.spec.js
```

The fixture suites cover all added hosts and subdomains, lookalikes,
unrelated siblings, shared hosts, query and userinfo decoys, source links,
storage exclusions and equivalence with the original ordered lookup.

## Original catalog through alpha.2

The following notes describe the original 224 entries.

### What each entry records

| Field | Meaning |
|---|---|
| `name` | Vendor or product name. Unique across `scanVendors`. |
| `purpose` | Same classes as the base catalog: `analytics`, `replay`, `marketing`, `review`. RUM, APM, error tracking, chat, CMP, embed, payment, font and booking widgets use `review`, as the base catalog does for New Relic, Sentry, Intercom and the booking engines. |
| `domains` | Hosts the vendor serves its script, beacon, widget or booking engine from. A host matches when it equals the domain or is a subdomain of it. |
| `cookies` | Storage key prefixes (cookie or localStorage) named in vendor documentation. They are matched by `keyMatches`, which treats a prefix with no special case as a prefix. |
| `vendorInfo[name].url` | Vendor documentation or product page for documentation-based entries. |
| `vendorInfo[name].description` | One line on what the vendor does on a page. |
| `vendorInfo[name].retention` | Documented browser cookie lifetime, when confirmed. |
| `legacyInfo[name]` | Same metadata for selected base vendors. |

### Evidence for cookie lifetimes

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

### Coverage by category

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

### How entries were chosen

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

### What was not verified in this change

- The lifetime review covered the sources above. Other links, hostnames
  and storage keys have not all been independently rechecked.
- Several hospitality entries (Koddi, Revinate, HotelRunner, Hostaway and the
  chatbots) match on the vendor's whole domain. On those domains, requests
  for the vendor's own marketing site are also attributed to the vendor.

### Tests

`tests/catalog19.spec.js` covers:

- the catalog has at least 150 distinct vendors and keeps base order;
- every extra entry has the right shape, a purpose and a `vendorInfo` entry
  with an https URL;
- positive fixtures: every extra domain and subdomain, every extra
  cookie prefix, and named RUM, hospitality, consent and ad URLs and keys;
- negative fixtures: lookalike hosts (`<domain>.attacker.test`,
  `evil<domain>`), generic first-party keys (`session`, `cart_id`, `lang`
  and others), and base keys still resolving to their base vendors.

### Alpha.2 expansion (2026-12-20)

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
