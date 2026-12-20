# ConsentUI 1.7 coverage review · 20 December 2026

Current coverage is listed in the [live directory](https://consentui-beta.loiu92.workers.dev/docs/detectors.html). See [1.8 verification](SCANNING.md#verification-in-18) for additional checks since this historical review.
This QA plan combines two independent reviews of the implementation and public documentation. Rules depend on the operation, jurisdiction, purpose and legal basis. Get local review before enabling a policy. No external site scans were run.

## Baseline

The scheduled scanner in tools/audit.mjs tests initial display, reject, accept, withdrawal and analytics-only when available. It captures known requests and cookie/Web Storage names, selected SDK globals and possible proxy paths. MONITORING.md limits a run to five approved pages and a 250–15,000 ms observation window per choice. tools/evidence17.mjs samples two first-layer buttons. The SDK checks browser GPC and syncs stored choices. Compare simulates regional routing and GPC. A simulation cannot confirm delivery.

## What to support next

The [vendor registry](src/policy.ts) and [request matcher](public/signals.js) define the current implementation. Multiple entries can describe one service. For example, Datadog browser SDK, RUM, logs and session replay are separate signals. An SDK global only indicates a possible integration. A network request can be blocked or fail. Browser QA alone cannot confirm downstream processing.

| Area | Signals in 1.7 | Next fixtures or candidates |
|---|---|---|
| Browser performance and errors | Datadog, New Relic, Dynatrace, Sentry, Elastic RUM paths, Grafana Faro, Bugsnag, Rollbar | Splunk RUM, AppDynamics, mPulse, SpeedCurve, Raygun, TrackJS. Test same-origin relays, dropped traffic and error sampling. |
| Analytics and experimentation | Google Analytics, GTM, PostHog, Plausible, Segment, Mixpanel, Amplitude, Heap, Adobe, Matomo Cloud, Umami, Fathom | Piwik PRO, AT Internet, Piano, Snowplow, VWO, Optimizely, AB Tasty. Test proxy routing and late feature flag evaluation. |
| Session recording | Datadog replay, PostHog recording paths, Clarity, Hotjar, FullStory, LogRocket, Contentsquare, Mouseflow, Smartlook | Sentry Replay, Amplitude Replay, Glassbox, Quantum Metric, Inspectlet, Lucky Orange. Assert no recording with analytics alone. |
| Ads and attribution | Google Ads, Meta Pixel, Microsoft Ads, LinkedIn, TikTok, Snap, Pinterest, X, Amazon, Criteo, Taboola, AppsFlyer, Awin | Reddit, The Trade Desk, Sojern, Outbrain, Yahoo, Quora, AdRoll, Branch, Impact, CJ, Rakuten. Verify conversions separately from tag loading. |
| Customer tools | HubSpot Analytics, Intercom, Klaviyo, Zendesk | Marketo, Pardot, Brevo, ActiveCampaign, Braze, OneSignal, Crisp, Tawk.to, Tidio, Drift, Gorgias. Compare initial load with an explicit chat request. |
| Hospitality | Google travel ads host and generic analytics signals | Mews, SynXis, SiteMinder, Cloudbeds. Test booking search, embedded calendar, handoff, booking return and cancellation. Record third-party origins for separate authorization. |
| Embedded content | Third-party host inventory | YouTube including privacy-enhanced mode, Vimeo, Maps, Spotify, social embeds, Calendly, Typeform and Disqus. Check placeholder, load on demand, withdrawal and storage. |

These are candidates for controlled testing. A booking engine can be required for a reservation while its optional conversion tags have separate purposes. Avoid inferring a purpose from a shared domain or generic cookie name. Never record checkout values or send real conversions during QA.

### Source and maintenance rules

- Use [Datadog browser configuration](https://docs.datadoghq.com/real_user_monitoring/application_monitoring/browser/advanced_configuration/), [Sentry loader documentation](https://docs.sentry.io/platforms/javascript/install/loader/), [PostHog proxy reference](https://posthog.com/docs/advanced/proxy/proxy-reference) and [Elastic RUM configuration](https://www.elastic.co/guide/en/apm/agent/rum-js/5.x/configuration.html) to design fixtures. Treat endpoint paths as version-sensitive.
- For each candidate, record the source URL and review date, a positive fixture, a near miss, and which consent states it applies to. Recheck after vendor SDK changes. Keep ambiguous storage or proxy matches subject to manual review.
- Evaluate [Open Cookie Database](https://github.com/jkwakman/Open-Cookie-Database) as an Apache-2.0 source of candidate names, preserving license and notice obligations. [Ghostery TrackerDB](https://github.com/ghostery/trackerdb) has noncommercial licensing terms. No third-party database is bundled here.
- Prioritize integrations actually found on authorized client sites. Adoption statistics can guide sequencing but cannot validate a signature.

## Priorities

| Priority | Gap | Proposed acceptance test |
|---|---|---|
| P0 | Evidence classification | Distinguish library loaded, request attempted, response received, storage changed and confirmed downstream processing. Label uncaptured, unavailable and unknown separately. Never treat an SDK name or a denied-state ping as a legal finding. [Google consent modes](https://developers.google.com/tag-platform/security/concepts/consent-mode) |
| P0 | Google, GA4 and GTM | Record the order and values of analytics_storage, ad_storage, ad_user_data and ad_personalization. Check consent defaults before measurement. Under basic mode block optional tags until grant. Under advanced mode classify denied pings separately and verify storage. Test partial consent and withdrawal. For server GTM, verify consent and destination counters independently with a synthetic sink. [Google server-side guide](https://developers.google.com/tag-platform/tag-manager/server-side/consent-mode) |
| P0 | RUM vs session replay | Add opt-in Datadog lifecycle fixtures. Check initial denial, granted analytics with replay off, separate replay permission, withdrawal and reload. Confirm no later collection on synthetic actions. Exercise PostHog recording stop separately from analytics. [Datadog consent](https://docs.datadoghq.com/real_user_monitoring/application_monitoring/browser/advanced_configuration/) · [PostHog replay](https://posthog.com/docs/session-replay/how-to-control-which-sessions-you-record) |
| P0 | US opt-outs | Exercise both Sec-GPC and navigator.globalPrivacyControl, with fresh and previously granted states. Check sale/sharing in California and sale/targeted advertising in Colorado, including downstream mappings outside the marketing category. An absent signal gives no new permission. [W3C draft](https://www.w3.org/TR/gpc/) · [California AG](https://oag.ca.gov/privacy/ccpa) · [Colorado AG](https://coag.gov/opt-out/) |
| P0 | Lifecycle and state | Run same-profile reject → reload → new tab → partial grant → withdraw → re-grant. Include blocked storage, expired choice, changed notice version, late SDK initialization and single-page navigation. Verify the actual outgoing requests and old-tab behavior. [CNIL FAQ](https://cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/FAQ) |
| P0 | Accessibility | Test keyboard-only open, focus, reject, customize, save, escape and reopen. Check 320 CSS px, 200% text, RTL, screen readers, visible focus, contrast, and target spacing. Exercise all 13 templates and embedded settings. Appearance parity checks alone miss blocked controls. [WCAG 2.2](https://www.w3.org/TR/WCAG22/) |
| P1 | Non-cookie signals | Compare redacted IndexedDB, Cache Storage, service-worker and frame activity before and after each choice. Track pixel, beacon and link-decoration categories. Test first-party forwarding against a synthetic backend. Leave opaque server-only paths unverified. [Browser storage](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) · [EDPB technical scope](https://www.edpb.europa.eu/documents/guideline/guidelines-22023-on-technical-scope-of-art-53-of-eprivacy-directive_en) |
| P1 | Agency integrations | Test booking widgets, maps, video, chat, marketing forms, checkout, payment return and cross-domain reservations on separate approved fixtures. Check fallback content after refusal. Verify a single authoritative source of ad consent. Keep TCF preview isolated until the operator meets registration and validation requirements. [IAB Europe](https://iabeurope.eu/tcf-compliance-programmes/) |

## Regional acceptance criteria

| Market | Review and acceptance criteria |
|---|---|
| France and EEA | Test equal ease of refusal, later changes and refusal retention across visits. France’s six-month period is a recommendation. Review pixels and tracking links as well as cookies. [CNIL retention](https://www.cnil.fr/fr/cnil-direct/question/cookies-si-jai-refuse-ses-cookies-un-site-web-peut-il-me-redemander-de-les) · [EDPB](https://www.edpb.europa.eu/documents/guideline/guidelines-22023-on-technical-scope-of-art-53-of-eprivacy-directive_en) |
| UK | Record justification and conditions for each claimed exception, including applicable objection mechanisms. Avoid generic analytics exemptions. [ICO exceptions](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-the-exceptions/) |
| Canada | Verify disclosure of data, third parties, purposes and meaningful risks. Exercise withdrawal and review provincial differences independently. [OPC](https://www.priv.gc.ca/en/privacy-topics/privacy-for-businesses/appropriate-handling-of-personal-information/collecting-personal-information-and-consent/consent/gl_omc_201805) |
| Brazil | Review optional defaults and visible refusal on both layers with local Portuguese copy. [ANPD guide](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/processo-guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf) |
| Taiwan | Review controller, purposes, categories, duration, region, recipients, use, rights and refusal consequences under Article 8. [Taiwan PDPA](https://law.moj.gov.tw/LawClass/LawAll.aspx?PCode=I0050021) |
| Australia and Singapore | Review pixel data flows and sensitive fields in booking and lead forms. For Singapore distinguish cookie uses involving personal data and review the associated purposes. [OAIC pixels](https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/organisations/tracking-pixels-and-privacy-obligations) · [Singapore PDPC chapter 6](https://www.pdpc.gov.sg/-/media/files/pdpc/pdf-files/advisory-guidelines/ag-on-selected-topics/advisory-guidelines-on-the-pdpa-for-selected-topics-4-oct-2021.ashx) |

## Evidence contract

Only operator-approved synthetic fixtures. No production purchases, customer accounts or real form data. Report each tuple of region, language, browser, device, scenario, revision and vendor with observed evidence class, expected state, result and coverage limits. Keep values, query strings, bodies and identities out of uploads. Require a named reviewer and review date for exceptions and ambiguous signals. Track untested cells separately from passed cells.
