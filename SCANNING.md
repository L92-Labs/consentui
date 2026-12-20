# Browser scanning

Use the [1.9.0 archive](https://consentui-beta.loiu92.workers.dev/downloads/consentui-1.9.0.tgz) in a separate working directory for a standalone scan.

Use ConsentUI on sites you operate or have approval to test. Build the package with `npm ci`, `npm run build` and `npm pack` in this checkout. Install the resulting archive, Playwright and Chromium in the project that runs the scanner.

```sh
npm install -D /path/to/consentui-1.9.0.tgz playwright
npx playwright install chromium --only-shell
npx consentui scan https://www.example.com/
```

From this source repository, run `npm ci` and `npm run build`. Run the CLI with `node tools/cli.mjs` or use the existing `npm run audit:site -- https://www.example.com/` command.

## Start from a site you operate

From your local project, inventory an approved URL before creating a notice.

```sh
npx consentui init --site http://127.0.0.1:3000 --output review.json
```

This mode performs the initial observation only. For an approved multipage inventory add `--path /checkout` or `--discover --max-pages 3`. The output includes the dashboard scanner import, framework and entry-file hints, an `onboarding.draft` suggestion, a manual review checklist and a separate `clientReport` summary. Review exit code 1 alongside the file. Existing files are never overwritten.

Import the full JSON into the notice editor for the matching origin. Check the disclosure, privacy URL, colors and optional purposes. Tag Manager requires individual container review. Clarity requires both analytics and replay. An empty purpose list means no catalog-backed mapping was found. No changes are saved or published by this command. For sharing, use only the reviewed `clientReport` object. The full file can include sensitive paths or storage names.

For the public checker beta and the standalone `Dockerfile.scanner` (Cloud Run, limits, replay constraints), see [CHECKER.md](CHECKER.md).

## Scan coverage

The scanner starts at the supplied URL. Add up to four explicit paths from the same origin with repeated `--path` flags. Enable `--discover` to follow same-origin links encountered on scanned pages. Set `--max-pages` to bound coverage. The maximum is five pages per run. The scanner removes query strings and fragments from discovered links and blocks cross-origin redirects for top-level scan pages. Chromium can load page resources from third parties to observe vendor activity.

```sh
npx consentui scan https://www.example.com/ \
  --path /checkout --discover --max-pages 3 --output audit.json
npx consentui scan https://www.example.com/ \
  --path /checkout --discover --max-pages 3 --compare audit.json
```

The scanner opens a fresh browser context for each choice. It checks before consent, after rejection, after acceptance, and after withdrawal. If the banner offers analytics, it also checks an analytics-only choice. Run `--inventory` before installation to inventory tracking without interacting with consent controls. The initial observation also runs on pages without a banner during a full audit.

The default observation window is 3,000 ms per choice. `CONSENTUI_OBSERVATION_MS` accepts 250–15,000 ms. The scanner samples cookies and storage early and at the end of each observation window. The report lists known vendors first detected after the early sample under `delayedMatches`. Withdrawal waits through the acceptance window before revoking consent. Set `CONSENTUI_ANALYTICS_ONLY=false` to run the four original scenarios. The browser scan has a six-minute deadline.

The local JSON report includes page paths, cookie and storage names, request hostnames, and proposed cookie declarations and remediation. The scanner does not record cookie values, storage values, or network payloads. It labels recognizable same-origin endpoints such as `/g/collect` as possible proxies. Review the endpoint in your own code before attributing it to a vendor. Review cookie purposes, reasons, and retention periods using your deployment details. Unmatched cookies are marked `review`.

The comparison reports added evidence and limits removals to scans with comparable, complete coverage. The command exits with status 1 when the report needs review. Use `--output` to write a new file and keep a report from the previous scan for comparison.

## Developer CLI and MCP

`consentui init --project UUID --output consent.html` generates the hosted embed in a new file. It detects common frameworks and provides placement guidance. For a custom hosted instance, set `--base HTTPS_URL`. `consentui doctor` checks the local framework, common integration file, Chromium availability, and project deploy script. `consentui deploy` previews the project's `npm run deploy` command. Pass `--yes` to execute that project script.

Use `consentui scan URL --suggest` to pass catalog vendor names, aggregate coverage, and remediation codes to a suggestion program you configure. Set `CONSENTUI_SUGGEST_PROGRAM` to the program's absolute path. It receives a JSON line on standard input and returns up to 8 KiB of text on standard output for manual review. Configure model selection and credentials in the program. The CLI supplies `PATH`, `HOME`, and `LANG` to the program and runs it only when you supply `--suggest`.

`npm run mcp` starts the standard input/output MCP server. Set `CONSENTUI_SITE` in its process environment before using the browser tools. Tools include `scan_site`, `inventory_site`, `audit_consent`, `get_violations`, `get_remediation`, and `diff_scans`. The diff compares the last two scans in the session. Site and path configuration comes from the operator environment.

## Scheduled monitoring

Set `CONSENTUI_SITE` to the target page and `CONSENTUI_BASE` to the service URL. Export `CONSENTUI_PROJECT` and `CONSENTUI_MONITOR_KEY` to publish results to a project revision. Run `npm run monitor` locally or use the Consent monitoring workflow. Scheduled reports retain catalog vendor names, scenario outcomes, and aggregate page coverage. Dashboard history compares detections on the same revision with a previous complete scan of the same page count and mode.

Set `CONSENTUI_SCAN_PATHS` to a JSON array of origin-relative paths such as `["/pricing","/checkout"]`. Set `CONSENTUI_DISCOVER=true` to enable link discovery and `CONSENTUI_MAX_PAGES` to cap pages. The same settings work with the CLI and MCP.

Set `CONSENTUI_KNOWN_VENDORS` to a JSON array of catalog names such as `["Google Analytics","PostHog"]` to fail runs when the scanner recognizes a vendor outside the baseline. Use `[]` to flag every recognized vendor. Leave the variable unset to omit the baseline comparison.

Set `CONSENTUI_ALERT_WEBHOOK` to an operator-controlled HTTPS endpoint to receive failed-run notifications. The JSON event includes the failed check names, scan state, and count of new vendors. For signed delivery, set `CONSENTUI_ALERT_SECRET` to a secret of at least 32 characters. The runner sends `X-ConsentUI-Timestamp` as Unix seconds and `X-ConsentUI-Signature` as `sha256=<lowercase hex HMAC>`. Compute HMAC-SHA256 using the shared secret over the exact timestamp header, a period, and the raw request body. Reject timestamps outside a short replay window and compare signatures in constant time. Existing generic webhook configurations without a signing secret receive unsigned events.

Set `CONSENTUI_SLACK_WEBHOOK` and `CONSENTUI_DISCORD_WEBHOOK` for direct failure alerts. Keep all alert URLs and signing keys in secrets. Webhook requests time out after eight seconds and reject redirects. The report records each delivery as `sent` or `failed`.

## Managed schedules

The hosted demo runs every six hours. For other approved public sites, the operator can use the **Managed site checks** workflow. Obtain permission, verify site control, and review the HTTPS target before enrollment. Operators control enrollment and scan paths.

1. Create one GitHub environment per site in a trusted deployment repository. Restrict deployments to main. Public repository Actions logs are visible. Use a private deployment repository if the checks or vendor findings are sensitive.
2. Set environment variables `MANAGED_SITE`, `MANAGED_PROJECT`, and optionally `MANAGED_KNOWN_VENDORS`, `MANAGED_SCAN_PATHS`, `MANAGED_DISCOVER`, and `MANAGED_MAX_PAGES`. Set `MANAGED_MONITOR_KEY` as an environment secret and replace it after each publication. Use `MANAGED_ALERT_WEBHOOK`, `MANAGED_ALERT_SECRET`, `MANAGED_SLACK_WEBHOOK`, and `MANAGED_DISCORD_WEBHOOK` secrets for alerts.
3. Set repository variable `CONSENTUI_ENVIRONMENTS` to a JSON list of approved environment names such as `["store","docs"]`. Run the workflow manually once. Confirm each result under Monitoring. Remove an environment from the list before retiring it. The workflow is disabled when the variable is unset.

On self-hosted runners with local mail transport, set CONSENTUI_EMAIL_TO to a single mailbox. Failure alerts use /usr/sbin/sendmail -i -t. The result indicates local handoff only. GitHub-hosted runners should use a webhook relay or GitHub Actions notifications.

Consent scenarios use synthetic choices. Accept and withdrawal tick age and transfer boxes when offered. Use a staging project to isolate synthetic receipts.

## 1.3 operations

- For an approved local scan, set `CONSENTUI_BANNER_FILE` to a new private PNG path. Only the first page's open notice is captured. The image can contain publisher content. Keep it local. A file collision or capture failure makes that page unavailable. Inventory suggests a high-contrast theme color from page metadata or controls when available.
- Set `CONSENTUI_ALERT_RETRIES` to 1 or 2 for additional delivery attempts. The monitor JSON includes delivery times, channels and results. Consumers should tolerate duplicate events. Logs omit destination URLs and secrets.
- Managed workflow operators can set repository variable `CONSENTUI_RUNNERS` to a JSON array of trusted runner labels, for example `["eu-west","asia-east"]`. Supply isolated machines in those locations with those labels. Labels are 1–32 letters, digits, underscores or hyphens. Default is one ubuntu-latest runner. Each runner handles every enrolled environment, so each must be trusted for all of them. No location is inferred or spoofed. Results are grouped by runner for recovery and vendor comparisons. The seven-day dashboard summary covers the last 30 retained checks for this revision. Additional runners shorten the available history.

### Hosted demo checks

The beta invokes three private Workers via service bindings. Each runs one Browser Run session against the fixed Fold Press demo and checks rejection, acceptance and withdrawal in the demo store. Only the last result, stage on failure, timestamps and observed browser country are retained. No workspace, API keys, site cookies or arbitrary target URLs are passed to these services. The complete tracker audit remains a separate GitHub Actions job.

To operate this optional deployment, install the isolated package with `npm ci --prefix regional`, then deploy `regional/eu.jsonc`, `regional/asia.jsonc` and `regional/us.jsonc` with Wrangler before the main Worker. Each needs a Browser Run binding. Review your account usage budget. The beta schedule is four rounds per day. [Placement hints](https://developers.cloudflare.com/workers/configuration/placement/) guide Worker execution. Browser egress can differ from Worker placement. The status page separates requested regions from country codes observed by the demo origin. This does not relocate the workspace database or guarantee residency.

## Interpreting version 1.7 signals

A request match records an attempted connection, including a blocked request. A storage match is inferred from a key name. The local report separates `requestMatches`, `storageMatches`, `sdkSignals` and `proxyIndicators`. A loaded SDK or an ambiguous storage key cannot establish that a recording took place. Review unknown hostnames locally. Uploaded summaries omit raw paths, keys and URLs.

For Datadog, the scanner distinguishes browser RUM intake, log intake, replay and the browser SDK. It checks session key names and reports possible same-origin forwarding as a hint. See the [proxy format](https://docs.datadoghq.com/real_user_monitoring/guide/proxy-rum-data/) and [RUM storage documentation](https://docs.datadoghq.com/real_user_monitoring/reference/troubleshooting/?platform=browser). Other signatures include Sentry, New Relic, Dynatrace, FullStory, Heap, Amplitude, Matomo Cloud, TikTok and Microsoft Ads.

Coverage is limited to the configured pages, choices and observation period. Test authenticated flows, checkouts, long timers, regional variants and server-side deliveries separately. A clean scan cannot prove absence of tracking. A vendor match is a review prompt. Verify actual processing and purposes with the site operator.

## Verification in 1.8

Browse the [detection directory](https://consentui-beta.loiu92.workers.dev/docs/detectors.html) or [download the registry](docs/detectors.json). Entries describe individual signals. Several entries can belong to the same vendor. A match calls for review. It cannot establish what a vendor stored or whether consent was legally required.

Use a staging site with synthetic data and a test relay that never forwards to production. To require all optional checks on a site configured for advanced Google Consent Mode, run

```sh
CONSENTUI_GOOGLE_MODE=advanced CONSENTUI_VERIFY_SERVER=true CONSENTUI_CHECK_RELOAD=true \
  npx consentui scan https://staging.example.org/ --output audit.json
```

The scheduled and managed workflows read the same three variables. Leave the server flag off unless the site implements the contract below. Set flags per managed environment. No schema upgrade is needed from 1.7. Upgrade the service before the monitor so it recognizes the extra evidence.

### Google consent and withdrawal

The scanner checks the standard window.dataLayer queue. It looks for denied defaults before config, event or GTM startup, then checks analytics_storage, ad_storage, ad_user_data and ad_personalization against the choice. This is a conservative test profile. It expects analytics permission to update when analytics is granted. Advertising may remain denied. It flags regional defaults, malformed values and queues longer than 2,000 entries for manual review.

- `auto` is the default. Missing Google evidence is unverified. Recognized tag requests with missing consent commands need review.
- `basic` permits no tag or queue while denied. Loading a Google measurement tag before the choice needs review.
- `advanced` requires observable commands even while denied. The scanner keeps network matches visible separately. [Google describes cookieless pings](https://developers.google.com/tag-platform/security/concepts/consent-mode) under denial. Inspect these before interpreting a request as tracking. Custom queues, internal GTM state and server-side tag decisions require separate evidence.
- Withdrawal starts with acceptance. The scanner records replay vendors seen during acceptance, reopens preferences, refuses optional purposes and checks for further replay and an updated Google state. With `CONSENTUI_CHECK_RELOAD=true` it revisits the approved URL in the same browser context, rechecks saved preferences, storage and requests, and records the result under `verification.afterReload`. Allow an extra observation window. An empty replay list cannot establish that a recording was deleted.

### Operator-reported delivery

Instrument an existing QA relay. Emit two response headers on successful same-origin POSTs over HTTPS (localhost HTTP is allowed for fixtures). Use exact directory names. Redirects, unknown names and other origins are ignored. Only enable this on a controlled test origin.

```js
// Example Node response after the staging relay has decided the outcome.
response.setHeader("X-ConsentUI-Vendor", "Google Analytics");
response.setHeader("X-ConsentUI-Delivery",
  blocked ? "blocked" : testCollectorAcknowledged ? "confirmed" : "forwarded");
response.end();
```

Use `blocked` if the relay suppressed the event, `forwarded` after dispatch and `confirmed` only after acknowledgement from the test collector. Include blocked outcomes so the runner sees evidence on refusal. Missing evidence when required, forwarding before a choice or forwarding outside the permitted purposes triggers review. A relay may legitimately block every event. An attestation reports only the outcomes observed. It does not independently prove backend behavior or cover silent destinations. The scanner adds no probe calls and reads no delivery bodies. See [Google's server-side consent flow](https://developers.google.com/tag-platform/tag-manager/server-side/consent-mode).

### Browser evidence

- Known image requests appear under `pixels`. A request does not prove the server accepted it. IndexedDB and Cache Storage names use the same rules as cookie names. The report keeps counts and matching vendors only, up to 500 names per store. Null indicates unavailable storage. The scanner does not read database records or cache contents.
- The first 500 links and frames are checked for booking handoffs and recognized frame sources. Entries include Mews, SynXis, SiteMinder and Cloudbeds. The `linker` list indicates a booking URL with a Google linker parameter. Its value is discarded. The scanner does not click reservation links. A separate approved run is required on another origin.
- Local results retain scenario details. Monitoring receives numeric verification totals across page scenarios, plus the existing sanitized vendor checks. The same vendor or database can count once per scenario. Protect local reports as described above.

### Maintain the registry

Edit `src/policy.ts` for host and storage metadata, `public/signals.js` for request constraints and `tools/directory.mjs` for examples and explanations. Add a representative fixture and a lookalike test for each new constraint. Run `npm run platform`, `npm run registry` and `npm run registry:check`. Commit both generated directory files with the SDK copies. Push, pull request and Monday CI check the local fixtures and generated catalog. Human review of vendor documentation and observed changes is still required. CI does not scrape sites or auto-approve rules.

## Request diagnostics in 1.9

The [directory](https://consentui-beta.loiu92.workers.dev/docs/detectors.html) includes 217 fixture-tested entries, including 21 booking services. Read [catalog evidence and limits](CATALOG19_PROVENANCE.md) before using a suggested description. Inspect a saved scan with the [local evidence checker](https://consentui-beta.loiu92.workers.dev/checker/). Use a temporary project folder for its setup commands.

- Each page's `networkComparison` compares recognized request vendors before a decision with each completed scenario. Missing from a finite observation window is not proof of blocking. In each result, `intelligence.tagManager` counts loader requests and distinct container IDs without keeping the IDs. A repeated loader needs investigation. Review tag triggers in Tag Manager itself.
- Review `suggestions.unknownHosts` locally. To apply classifications next run, provide `CONSENTUI_HOST_LABELS='{"events.example.org":"analytics"}'`. Values are analytics, marketing, replay, necessary or review. Labels never remove recognized catalog hits. Classifying an unknown host as optional will raise a review outside its allowed purposes.
- Set `CONSENTUI_CNAME_MAP='{"measure.example.org":"us.i.posthog.com"}'` using approved DNS inventory. The scanner follows up to 12 supplied aliases locally for observed requests and applies path rules. It performs no DNS discovery. The mapping is operator evidence and may be stale.
- `CONSENTUI_FINGERPRINT_INDICATORS=true` enables diagnostic wrappers in the isolated top document. They record API families only. Three or more different families raise a review. Legitimate graphics, media and font usage can produce the same pattern. Wrapping APIs can affect feature detection. Repeat with this option off. The scanner does not create a fingerprint.
- Unknown host names and comparisons stay in local scan files. Monitoring sends catalog names, bounded counts and review flags. Import a matching report in Projects to prepare a disclosure for human review. A suggested purpose never activates a service on its own.
