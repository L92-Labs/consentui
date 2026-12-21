# Public checker beta

For optional [AI guidance](AI.md), apply [assistant.sql](server/assistant.sql) to D1 after agency19.sql before deploying. Without credentials, guidance stays disabled.


Operator guide for the public site checker and the independent scanner image (`Dockerfile.scanner`). Results are observations from isolated browser visits, not a compliance verdict.

## Static example

Open [Fold Press](https://consentui-alpha.loiu92.workers.dev/checker/demo) to see the same report layout with a fixed fictional store, recorded SDK interactions and illustrative AI suggestions. No site or model is contacted. Use `node tools/check-demo.mjs` to regenerate the capture locally after an intentional fixture change. The demo never imports into a dashboard.

## Reading the report

The checker opens with a synthetic Fold Press report. The waveform illustrates a timing example. The scanner does not measure those timestamps. The example makes no scan request and cannot be imported into a workspace.

Enter a hostname or HTTPS URL and confirm permission. The browser removes the query and fragment before submitting the page. A completed scan opens a report with ten scenarios, five on each device. Select a scenario to compare attempted requests, matched storage and Google consent signals. Acceptance, analytics-only and rejection use the first visit on the same device as a baseline. Withdrawal uses the accepted state. The acceptance flow runs in a separate browser context, so differences between visits can also reflect page variability. An incomplete action means the checker could not confirm that step. Review it manually. Screenshots show the initial desktop and mobile visits.

With a dashboard configured, the handoff opens an unsaved project using the reported origin and service names. Otherwise the checker offers a suggestions file. Local evidence and the Consent Mode playground remain separate from the hosted scan.

## What it checks

- Public **HTTPS** sites only, on the default port (443). No credentials in the URL, no IP literals, no single-label or local/internal hostnames (`.local`, `.internal`, `.lan`, `.onion`, …).
- One home-page fetch, following up to four redirects within the same host (a `www.` prefix may differ). Redirects elsewhere fail.
- Fresh browser contexts for reject, accept (then withdraw) and analytics-only on both desktop and an emulated phone. It records which known vendors were **attempted** (requests) and which known cookie/storage keys appeared. Attempts are not delivery: a blocked or replayed request is not proof that data left the page.

### Reading the evidence panel

Choose a completed step in **Consent evidence**. Recorded events describe the isolated replay. The comparison checklist for Google Tag Assistant runs in this tab. A human must reproduce the journey independently. Checking a box never changes the score.

- **Cookie lifecycle** compares each context with its prior checkpoint. Created means newly visible. Current reports count an observed expiry extension as renewal. Older reports may include a write attempt. Retained means still visible with no detected renewal. Deleted means no longer visible, including possible expiry. A named lookup records an attempt. A whole-jar read cannot tell which value a script used. A vendor label is inferred from a name pattern. Changes between checkpoints can be missed.
- **Possible identifier fields** checks query names and supported form or JSON POST keys up to 65,536 characters for user ID, UID, email and custom dimension patterns. Only predefined field classes and service labels appear in reports. The checker blocks POST delivery. Values, raw bodies and cookie contents are excluded from this evidence. A category cannot establish that the value was personal or that a server received it.
- **Command timing** compares observed data layer pushes with selected resource start times relative to page navigation. A tag can replace the queue or use a custom layer. The older replay samples commands at checkpoints. Its timestamps cannot prove when consent changed. Commands and requests made during a click can precede the saved setting. Verify their order before acting.
- Service checks link to vendor setup documentation where available. Unmapped services get a manual review link. Scoring remains deterministic and independent of AI suggestions.

## Investigating a decision

Open **Technical assessment** and expand a row. Select a device and choice to see its replay. The screenshot shows the first visit. Later events come from the recording, so moving the timeline does not recreate later screenshots.

The six rows cover saved choices (25%), storage changes (25%), Google signals (20%), return visits (15%), banner controls (10%) and visible purpose labels (5%). Each check gets an equal share of its row. The score divides the weight of verified checks by the weight of all decisive checks. Coverage shows how much weight was decisive. A total requires 70% coverage overall and in both saved choices and storage. A perfect result requires complete evidence. The separate deep audit scores and original device rubric below the assessment use different definitions. Compare like with like.

- A library or font download shows a resource request. A field category records the presence of a parameter name. Neither establishes that a vendor identified a visitor. Request detail is capped at 80 entries per checkpoint.
- Compare the saved choice with an update captured after that action. A denied Google ping alone carries no penalty. Missing commands, mixed queues and partial updates limit what can be concluded.
- Storage changes show a writer only when the instrumentation can match the change. Review any claimed audience measurement exemption separately. A label alone cannot establish eligibility.
- Use **Compare public pages** to include up to three same-origin entry pages from recognized public links on the submitted page. The API requires `journey: true` and `pages: true`. Fresh desktop visits compare first load with refusal, without completing a booking, checkout or form. Core journeys and deep repeats have priority. The comparison has a separate allowance of up to three HTML documents totaling 6 MB, capped at 3 MB each. Assets still share the original request and byte limits. The remaining budget may limit coverage. Page comparisons do not affect the technical score.

**Local monitoring** is opt-in. The browser retains up to ten scans per scope and 100 overall. Use scores only to remove service and check details, or clear and disable history. This records completed scans when you visit the Inspector. It does not schedule background visits. New reports use a digest of the site and selected paths to separate comparisons without saving raw paths. Earlier snapshots lack this field. Start a fresh baseline after upgrading.

The migration preview prepares an unsaved draft when a workspace is configured. Confirm the purposes and vendors before publishing. AI suggestions and second reviews cannot change a technical score.

## Deep audit

Select **Deep audit** in the Inspector or send `journey: true` and `deep: true` in the approved check request. Deep mode includes the extended return visits. Allow up to four minutes for an interactive check. Set proxy timeouts accordingly.

The ten desktop and phone rows stay comparable. Additional visits look for delayed activity after 15 seconds, a same-site follow-up page and changes of mind. Supported controls can isolate marketing or preferences, restrict an earlier acceptance, or accept after rejection. A banner that cannot isolate a purpose leaves that visit incomplete. Extra visits share retrieval limits and a 165-second browser budget. The report separates unavailable actions, timed-out visits and skipped requests.

- **Consent choices** evaluates the saved purposes for four actions on each device, including persistence when a return visit was attempted.
- **Tracking** evaluates recognized browser storage before a choice and after rejection, withdrawal and analytics-only consent. It compares cookies, local storage, session storage and IndexedDB observations. Missing or truncated reads are flagged. A setter attempt alone cannot prove that storage changed.
- **Evidence coverage** counts decisive checks. Each score needs at least 70% coverage in its own category. A conditional storage change prevents a perfect storage rating. A repeatable storage issue requires the same recognized service on the original and two comparable repeats. Withdrawal requires a checkpoint at the final save. A network request alone never deducts points.
- **Before and after** accepts a downloaded snapshot or one explicitly remembered in this browser. Match the origin, browser profile, devices, mode, runner and scoring version. Scores are compared only for matching decisive checks. Check the same page both times. The snapshot omits URL paths and cannot detect a path change.
- **PDF** defaults to a one-page brief in English or French. Add the action plan, technical detail and evidence appendix for the service observations and repeat counts.

The scores describe the replay only. They cannot establish an audience-measurement exemption, server-side delivery or compliance. AI is optional and may suggest additional repeat visits and review guidance. It cannot change the evidence or grades.

## Browser profiles and partial choices

Select one region per run. The profile sets the browser language, time zone and HTTP Accept-Language. Optional GPC sets both the Sec-GPC header and navigator.globalPrivacyControl. Profiles come from [the shared catalog](docs/check-profiles.js). They do not change IP geolocation. Repeat checks from an appropriate network for IP-based rules.

The analytics-only flow selects analytics and refuses the remaining optional purposes. It supports recognizable ConsentUI, Cookiebot, CookieYes, Complianz, Woptimo and API & You DataGuard controls. Missing or ambiguous controls, an age gate or an unconfirmed save produce an incomplete action. A storage match identifies a service by key pattern. Inspect the site by hand to confirm purpose and delivery.

## Limits of `server/check-browser.mjs`

- **Static GET replay.** The browser has no network access. The server fetches the page and each script, stylesheet, image, font, XHR/fetch GET and replays it into Chromium. The page is not live.
- Replay is bounded: 100 requests, 3 MB per resource, about 16 MB total, then extra assets are skipped. Same-origin XHR/fetch only.
- Non-GET requests, other resource types and tracker-looking paths (`/collect`, `/beacon`, `/track`, `/tr`, `/event(s)`) are aborted and counted in `skipped`. Vendors are still recorded by hostname before the abort.
- Chromium processes Set-Cookie headers on the replayed document and assets in each isolated context. No browser cookies are forwarded by the fetch adapter.
- Consent controls are matched by a fixed selector list (ConsentUI, OneTrust, Didomi, Cookiebot, Axeptio, Usercentrics, CookieYes, iubenda, Complianz, CookieConsent, Woptimo and API & You DataGuard). Other banners report "not observed", not "absent". Buttons inside links or forms are never clicked.
- Not covered: login or geo-gated pages, arbitrary navigation, bot walls, server-side tagging, timers beyond about 1.4 s plus 0.8 s after each click, redirects across hosts, non-HTML responses.
- Google Consent Mode is read from `dataLayer` and recognized Google request parameters.
- No per-site authorization is verified. The user ticks `approved` in the UI. Treat the beta as a self-attested tool.

## Endpoints

| Path | Use |
| --- | --- |
| `GET /checker.html` | UI |
| `GET /health` | liveness |
| `GET /api/check` | public config (Turnstile site key, dashboard link) |
| `POST /api/check` | `{"url":"https://example.com","approved":true,"token":"…","journey":true,"region":"fr","gpc":false}` |

The UI sends `journey:true`. API clients omitting it retain the legacy five scenarios. Region defaults to `default` and GPC to false. `POST` is same-origin only. `token` is the Turnstile response when Turnstile is on.

## Environment

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `8080` | Cloud Run also injects it. |
| `CHECK_PUBLIC_URL` | none | Exact public origin, e.g. `https://check.example.org`. **Required** on any remote deployment. Requests from another origin are refused. |
| `CHECK_DASHBOARD_URL` | none | Optional. Enables a "continue in dashboard" project handoff link. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | none | Optional pair. Set both or neither. Keep the secret in a secret store. |
| `CHECK_DAILY_LIMIT` | `40` | Scans per day. On the Node image the counter is **per process** and resets on restart or a new instance, so it is only a soft cap. The Cloudflare beta uses a shared D1 counter. |

Each container runs **one scan at a time**. Set concurrency to 1 so Chromium instances never share a container.

## Independent scanner (Node, no Cloudflare)

`Dockerfile.scanner` builds `node:24-bookworm-slim` with Playwright Chromium (headless shell), runs as `node`, and starts `server/check-node.mjs`. It needs no Cloudflare account or binding.

```sh
docker build -f Dockerfile.scanner -t consentui-checker .
docker run --rm -p 8080:8080 -e CHECK_PUBLIC_URL=http://localhost:8080 consentui-checker
```

Local-origin runs are for development. Scans fetch real third-party sites, so only scan sites you may test. Confirm `/health` before exposing the service.

## Cloudflare Worker

Apply `server/checker.sql` to the dashboard D1 database before deploying. Bind Browser Run as `BROWSER`, add the `CHECK_LIMIT` rate limiter and set `PUBLIC_URL` to the Worker origin. See `wrangler.beta.jsonc`. The same Worker serves the [checker](https://consentui-beta.loiu92.workers.dev/checker/), [documentation](https://consentui-beta.loiu92.workers.dev/docs/), dashboard and API. The Wrangler build runs `node tools/worker-assets.mjs` to assemble static assets. Use `/api/health` for health. A missing browser or limiter disables the endpoint.

## Google Cloud Run (image, private by default)

Push the image to Artifact Registry (build for `linux/amd64`), then deploy. `--no-allow-unauthenticated` keeps it private and avoids the interactive prompt.

```sh
gcloud run deploy consentui-checker \
  --image REGION-docker.pkg.dev/PROJECT/REPO/consentui-checker:TAG \
  --region REGION \
  --no-allow-unauthenticated \
  --concurrency 1 --cpu 2 --memory 2Gi --timeout 300 \
  --max-instances 3 \
  --set-env-vars CHECK_PUBLIC_URL=https://SERVICE_URL
```

- Private means callers need Cloud Run IAM `run.invoker` and an identity token, so a browser cannot open it directly. Use the authenticated proxy (`gcloud run services proxy`) or put an authenticating front end in front. Making it public (`--allow-unauthenticated`) is a separate, deliberate step. Enable Turnstile and a low `CHECK_DAILY_LIMIT` first.
- `CHECK_PUBLIC_URL` must equal the origin users load. Deploy once to learn the service URL, then update the variable (`gcloud run services update --update-env-vars`). A custom domain changes the origin, so set that instead.
- `PORT` is set by Cloud Run. Do not set it manually.
- Memory above 512 MiB needs at least 0.5 vCPU and above 1 GiB needs at least 1 vCPU. 2 vCPU / 2 GiB is a conservative start for Chromium. Tune after measuring.
- Pass the Turnstile secret from Secret Manager (`--set-secrets TURNSTILE_SECRET=NAME:latest`), not as a literal.
- With `--max-instances N` and the in-memory limit, the effective daily cap is up to `N × CHECK_DAILY_LIMIT`, plus restarts.

Docs: [gcloud run deploy](https://docs.cloud.google.com/sdk/gcloud/reference/run/deploy) · [Deploy container images](https://docs.cloud.google.com/run/docs/deploying) · [CPU and memory limits](https://docs.cloud.google.com/run/docs/configuring/services/cpu) · [Quotas](https://docs.cloud.google.com/run/quotas) · [Turnstile server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)

## Pre-launch checklist

- [ ] `/health` returns OK from the deployed origin.
- [ ] Cross-origin `POST /api/check` is refused.
- [ ] `approved:false` and non-HTTPS, port, IP and `.internal` URLs are rejected.
- [ ] Turnstile on, daily limit set, concurrency 1, secrets not in env literals.
- [ ] Results are described as attempts, not delivery.

## Reading the matrix

**Choices saved correctly** counts actions that matched the banner’s own saved settings. Four actions on two devices give up to eight comparisons. Reject and withdraw should save necessary purposes only, analytics only should save audience measurement alone, and accept should enable all available purposes. A first visit has no choice to save. If the banner does not expose a recognized record, that action is outside the denominator. Audience-only records after refusal or withdrawal are also listed separately. In France, a narrowly configured measurement tool may be exempt. Ask for the provider’s configuration evidence against [CNIL guidance and self-assessment](https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience). A scan cannot establish an exemption.

**Cookie changes** counts journeys with at least one new or refreshed cookie matching a service outside the requested choice. Lower is better. A first visit, refusal, withdrawal and analytics-only choice on each device give up to eight checks. Analytics is allowed in the last case. Retained cookies, ambiguous Matomo/Piwik names and network requests alone do not count. Cookie names cannot establish the identity of the writer or prove downstream tracking.

Compare the same page, profile and device actions after changing your banner. A result of 8/8 saved choices can coexist with cookie changes. Fix the banner settings when choices differ, and check tag triggers when the saved setting is correct but cookies still change. If AI is enabled it can prioritize observed examples. Only measured events supply the printed claims.

## Original device score and comparison

The technical score is a ConsentUI heuristic for an opt-in test profile. Google does not define or validate the weights. First load, rejection, withdrawal, analytics-only and acceptance carry 30, 25, 20, 15 and 10 points per device. One distinct configuration finding earns half the points rounded down. Two or more earn zero. Related observations of the same kind count once. The total averages both devices.

Journey coverage measures the weight of observed steps on devices with recognized activity. A completed action can still need verification. Request attempts, storage-name matches and decoded network hints alone never subtract points. A step supported only by these concerns, or missing applicable Google signals, shows **Verify**. Its points, device score and overall score are withheld. A directly observed configuration finding still appears even when the network evidence is incomplete. Version 2 baselines reject earlier scoring rules to prevent misleading comparisons. Capture a new baseline before measuring changes.

### Google evidence and verification

- [Google’s Consent Mode overview](https://developers.google.com/tag-platform/security/concepts/consent-mode) distinguishes Basic mode, where tags wait for consent, from Advanced mode, where denied storage can coexist with event measurements. The presence of a GA4 request alone cannot establish a failure. The same guide documents the scope of gcs and explains why gcd alone cannot establish that Consent Mode is active.
- [Google’s consent reference](https://support.google.com/google-ads/answer/13802165?hl=en) describes analytics cookie behavior and data sent when storage is denied. A custom user_id or dimension can still travel in the request. [Behavioral modeling](https://support.google.com/analytics/answer/11161109?hl=en) describes how GA4 estimates behavior without persistent identifiers for eligible properties. A browser capture cannot verify eligibility, downstream processing or anonymity.
- [Community decoding](https://www.simoahava.com/analytics/consent-mode-v2-google-tags/) interprets G100 as both storage permissions denied, G101 as analytics storage granted, G110 as ad storage granted and G111 as both granted. Google can change the encoding. Do not infer ad_user_data or ad_personalization from gcs. A grant observed during withdrawal can precede the saved update.
- [Google’s cookie reference](https://support.google.com/analytics/answer/11397207?hl=en) documents the default _ga name. A matching name is a clue. It does not establish who set it, whether a tag accessed it or whether it was refreshed. Compare a fresh refusal with acceptance followed by withdrawal, then repeat after reload.
- Follow [Tag Assistant’s troubleshooting steps](https://developers.google.com/tag-platform/security/guides/consent-debugging) to inspect the earliest default and the latest update for each of the four signals. Compare request timing, storage changes, transmitted fields and the saved banner choice. [Regional defaults](https://developers.google.com/tag-platform/security/guides/consent) can differ by location. The replay omits defaults when it detects scoped rules because a locale cannot resolve them. Verify on a network in each target market.
- Inspect custom fields and server forwarding in an authorized environment. The hosted checker deliberately omits raw identifiers, query values and payloads. Skipped requests and tags using a different data layer can leave gaps.

Use **Download baseline** on a report with recognized evidence and **Compare with baseline** after remediation. Keep the URL path, test profile and site configuration comparable. The file omits paths, so the checker can enforce origin and profile equality only. These local files are editable and unsigned. Imports validate the arithmetic and structure. **Save as PDF** opens the print dialog with the report isolated from the input fields. Check the print preview before sharing.

The command history reflects the last 250 entries of an array-backed data layer. It keeps only recognized command types in queue order. Reloads and queue replacement can remove earlier entries. An unknown-host count covers up to 100 distinct unmatched hosts per step for external scripts and data calls. First-party hints match path shapes. Verify any suspected forwarding at the destination with the site operator.

## Operator matrix

Run from a source checkout with Node 24, installed dependencies and Playwright Chromium. Place a runner in each network you control. The runner label is supplied by the operator. Neither a label nor a browser profile proves the IP location.

Save an approved plan outside version control. Choose only public, non-mutating pages you have permission to check. Use paths without personal data, query strings or fragments. Replace the example origin, then explicitly set approved to true.

```json
{
  "approved": false,
  "origin": "https://shop.example",
  "paths": ["/", "/booking"],
  "devices": ["desktop", "tablet", "mobile"],
  "profiles": ["fr", "tw"],
  "runner": "paris-1",
  "gpc": false,
  "revisit": true
}
```

Run `npm run check:matrix -- plan.json report.json`. The operator process runs up to 12 combinations sequentially. Each combination uses one browser and fresh contexts per choice. With revisit enabled, it reloads the cached document in the same context after each confirmed choice. Compare storage and signals after reload. A returned page alone does not prove persistence. A failure after acceptance can prevent withdrawal. The matrix uses Chromium at desktop, tablet or phone dimensions and touch settings. It does not emulate Safari or physical hardware. It never submits checkout or booking forms.

The output uses one-based page numbers in plan order, omits screenshots and request URLs, and refuses to overwrite an existing file. Keep the plan for interpreting the results. Exit 2 means one or more scenarios could not be completed. Exit 0 means the requested actions were observed, including any that raise review concerns.

## Browser API

The [OpenAPI contract](docs/checker.openapi.json) covers the two methods at `/api/check`. Run `npm run api:generate` after changing the contract or profiles. Use the same-origin browser client from the alpha SDK. Call it only from a user-initiated action after explicit permission. The existing challenge flow still applies.

```ts
import { checkerConfig, checkSite } from "consentui/checker";
const config = await checkerConfig();
if (config.siteKey) throw new Error("Use the checker page to complete verification");
if (permissionCheckbox.checked) {
  const report = await checkSite({ url: siteField.value, approved: true, region: "fr" });
  displayReport(report);
}
```

## Regional network runners

On the alpha Worker, select **Network runner** separately from **Simulate region**. Automatic uses the dashboard's normal execution location. The other options request placement near Ireland, Tokyo or Virginia. A French browser can run in any of the three. The independent Cloudflare trace reads only the three-letter location code into the report. Neither placement nor this probe guarantees the IP or country observed by a particular website. Verify country-dependent rules from the actual market.

`GET /api/check` lists available `runners` when configured. Set the optional POST field `runner` to `eu`, `asia` or `us`. Unsupported choices fail before capacity is reserved. A failed regional check never silently retries on another network. The public endpoint validates approval and charges its shared budget once before dispatch. Private services receive only the cleaned page URL, journey flag and browser profile. The evidence baseline includes the runner and trace location. Compare runs from the same page, profile and route.

To reproduce the deployment, use a separate account configuration and distinct names, database and quotas. Install root dependencies with `npm ci`. Deploy the three private `regional/alpha-*.jsonc` configurations before deploying the public Worker. Leave workers.dev and preview URLs disabled on the private services. Update the three RUN_ service bindings and the public URL in your copy of `wrangler.alpha.jsonc`. Configure the dashboard schema, checker budget and private signing key as in the operator guide. The alpha build packs the CLI before staging assets. The included alpha hostnames are specific to the project deployment. For portable runs, launch the matrix job on separate hosts in the desired markets.

## Verifying saved choices

The hosted ten-scenario replay has a 90-second browser budget. Short scans retain the 60-second limit.

For the Woptimo banner, the checker compares the six purpose flags in a new consent event. Refusing all optional controls can still leave audience measurement enabled. For API & You DataGuard it verifies the necessary, analytics and advertising preferences. The report retains only a fixed choice label. These checks cannot prove what an external system did with a request.

The replay allows public, query-free DataGuard language JSON and the banner HTML template from the fixed API & You CDN. Cross-origin data calls remain blocked. The portable runner also decodes gzip, deflate and Brotli in the response stream before counting resource bytes.

## Optional report links

Select **Create a 24-hour report link** before scanning. Sharing is off by default. The POST accepts `share: true` and returns a `share` object with a random UUID, creation time and expiry in milliseconds. A null value means saving failed and the current tab still has the scan.

Anyone with `/checker/<uuid>` can view the result until expiry. Treat the URL as private and keep it out of analytics and access logs. The read-only endpoint `GET /api/check/reports/<uuid>` returns the original origin, observations, browser profile, suggestions and optional AI guidance. It excludes screenshots and the submitted URL path. The viewer renders recommendations from these observations without repeating the scan. Local file analysis is never shared.

Apply `server/check-reports.sql` to the alpha D1 database before deploying. Route `/checker/*` through the Worker. The portable scanner uses `CHECK_DB_PATH` or the existing `AI_DB_PATH` for SQLite. Use a persistent volume and a single instance for SQLite. Without a database the scanner still runs but cannot issue links. Reports over 512,000 bytes are skipped. Reads expire after 24 hours, with deletion on the next save or cleanup run (hourly on Node, every six hours on the alpha Worker).

## Alpha.9 diagnostics

Select **Test return visits and another page**, or send `extended:true` with `journey:true`. This is optional. Each initial visit scrolls up to two screen heights, rejection attempts one allowlisted same-origin content link, acceptance reloads before withdrawal, and withdrawal and partial choices return to the page in the same browser context. Only one additional content URL is eligible across both devices. Redirects from it are refused. Widget checks observe video, map and booking elements without playing media, making bookings or submitting forms.

Each `followUp` reports the action, observation status, catalog request attempts, storage matches, widget categories and a nullable persistence result. A failed follow-up is separate from its original action. A missing banner cannot confirm persistence. The checker compares ConsentUI purpose controls, a validated DataGuard preference record or a single complete Woptimo registration in the new document. When the site restores choices silently, the Woptimo adapter reopens its preferences, reads all six switches and leaves them unchanged. Ambiguous registrations and incomplete controls stay unverified. A same-tab return does not test a browser restart or long-term expiry.

Under **Diagnostics**, consent settings assign 20 points to first load, 25 to rejection, 10 to acceptance, 15 to analytics only, 20 to withdrawal and 10 to persistence. The separate Google check weights each of the five signal stages equally. Neither replaces the saved-choice counts or cookie matrix. Both devices must match to pass a category. An explicit mismatch on either device fails it. Unknown evidence is omitted from the denominator. A score appears from 70% assessed weight and equals 100 × matched weight / assessed weight, rounded to the nearest whole point. These thresholds are product heuristics. A baseline comparison requires the same assessed categories and matching origin, profile and runner.

A denied ping alone cannot prove anonymity or a default command. Audience-only settings after refusal or withdrawal require separate review, including the [CNIL conditions for France](https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience). Market notes cover France, Germany, Italy, Spain, the UK, California, Quebec and Brazil. They prompt a review and never modify scores. Check current official sources before relying on them.

Cookie history shows a writer only for an observed script assignment with attributable source. Inline and same-origin scripts appear as first party. Ambiguous writers stay unknown. A GTM request alone cannot identify which tag wrote a cookie. A matching path, repeated configuration or advertising field name is a diagnostic clue. Confirm its meaning and sequence in [Tag Assistant](https://developers.google.com/tag-platform/security/guides/consent-debugging) and the server container. Field values are excluded.

Print in English or French. The default is a one-page brief. Enable **Action plan** for the top three changes, responsible teams, affected cookies and a device-by-device comparison of restored choices. Unread settings are listed separately from changed settings. Enable the technical appendix for journey details. The dashboard handoff offers reviewed English or French copy for selected services in a draft. It never publishes automatically.
