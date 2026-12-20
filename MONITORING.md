# Scheduled consent QA

Use only public, synthetic pages you operate and have approved for repeated
browser visits. A real run exercises real buttons and may generate analytics
events. Keep customer accounts, personal content, credentials and private
paths out of fixtures. The dashboard stores reports and never launches a
browser against a submitted URL.

## Configure the runner

The Consent monitoring workflow runs at minute 23 every six hours UTC and
supports manual dispatch. It uses the demo site and beta service by default.
In a fork, configure the target and trusted service before enabling Actions.
Use repository variables for these settings.

- `CONSENTUI_SITE` is the starting page. Set `CONSENTUI_BASE` to the trusted
  ConsentUI service origin that should receive the project key.
- `CONSENTUI_SCAN_PATHS` accepts a JSON array such as `["/checkout","/help"]`.
  `CONSENTUI_MAX_PAGES` caps coverage at five including the starting page.
  Set `CONSENTUI_DISCOVER=true` only if same-origin discovery is approved.
- `CONSENTUI_OBSERVATION_MS` sets the observation window per scenario
  (250–15000 ms, default 3000). Keep the run within the six-minute browser
  deadline. `CONSENTUI_KNOWN_VENDORS` accepts a JSON array of catalog names.
- Set `CONSENTUI_EXPECT_SIGNUP=false` for a service with signup disabled.
- To retain dashboard history, set `CONSENTUI_PROJECT` and add the matching
  current revision's `CONSENTUI_MONITOR_KEY` as a secret. Refresh the key after
  revision changes. Without a project the workflow still produces a report.

After installing dependencies, building and installing Playwright Chromium,
run `npm run monitor` with the same exported settings for a local schedule.
The workflow labels runs `scheduled`. Local `CONSENTUI_RUNNER` labels must be
1–32 letters, digits, underscores or hyphens. Use a non-sensitive label.

## Read results

The runner probes health, assets and account options and checks before choice,
rejection, acceptance, withdrawal and analytics-only where offered. A failure
or review exits nonzero even when alert delivery succeeds. Check the workflow
itself for setup errors or missed runs. The dashboard marks runs overdue
after 12 hours.

For open ConsentUI dialogs, the initial audit checks names, keyboard eligibility,
enabled state, visibility, viewport intersection and 24 × 24 CSS pixel minimum
targets for reject and accept. Equal prominence requires widths and heights
within 10% of the larger value and matching computed font size, weight, text
and background colors, background image and opacity. Either concern triggers
review. Counts cover tested dialogs only. Older reports and inventory scans
may omit these checks. Manually verify contrast, keyboard behavior, assistive
technology, responsive layouts and language. These heuristics cannot certify
accessibility or legal compliance.

Download history (JSON) exports the dashboard's current revision, up to 30
retained reports. Expand a run for its individual JSON. The workflow retains
only `monitor.json` for 14 days, including failed checks. Uploads contain the
site origin, optional runner label, catalog evidence, scenario flags, offered
grants and dialog flags. History aggregates dialog failures. No screenshot,
page path, cookie or storage key, DOM text or alert endpoint belongs in uploads.

## Failure alerts

Store endpoints and signing keys in Actions secrets. The runner sends only
failed check names, state and limited counts. Configure any combination.

- `CONSENTUI_SLACK_WEBHOOK` accepts Slack incoming hooks. Discord uses
  `CONSENTUI_DISCORD_WEBHOOK`.
- `CONSENTUI_ALERT_WEBHOOK` receives JSON. Set `CONSENTUI_ALERT_SECRET` for a
  signed request.
- For hosted email set `CONSENTUI_EMAIL_TO`, `CONSENTUI_EMAIL_WEBHOOK` and
  `CONSENTUI_EMAIL_SECRET`. Your HTTPS mail adapter receives a signed JSON
  object with `to`, `subject` and `text`. Only this adapter gets the recipient.
  Return 2xx on acceptance. With only a recipient, the local runner invokes
  `/usr/sbin/sendmail -i -t`. Hosted runners need a configured relay.

Signing secrets require at least 32 characters. Verify the hex HMAC-SHA256
of `X-ConsentUI-Timestamp` (Unix seconds), a dot and the exact body against
`X-ConsentUI-Signature` after its `sha256=` prefix. Reject stale requests.
HTTP deliveries require HTTPS, reject redirects and time out after eight
seconds. Set `CONSENTUI_ALERT_RETRIES` to 0, 1 or 2 (scheduled default 2,
local default 0). Each channel stops on success or retries after 500 ms
then 1000 ms. Handle duplicate delivery. Reports record channel, attempt,
time and success only.

## Local screenshots

On a trusted local runner set `CONSENTUI_EVIDENCE_DIR` to a dedicated private
directory outside the checkout. New directories use mode 0700. Existing
directories must deny group and other access. Each available initial dialog
gets a separate 0600 PNG with a random run identifier and page ordinal.
Treat pixels as sensitive. Never include the directory in CI artifacts or
backups without an explicit retention policy. The scheduled workflow leaves
capture off. `CONSENTUI_EVIDENCE_DAYS` accepts 1–90, default 7. At the next
run, expired matching PNGs are removed by modification time. If monitoring
stops, remove remaining images manually. The older single-file
`CONSENTUI_BANNER_FILE` option has no automatic expiry.

## Browser profiles and runner locations in 1.9

Set `CONSENTUI_PROFILES` to a JSON array of one to six profiles. For example,

```json
[
  {"device":"desktop","locale":"fr-FR","timeZone":"Europe/Paris"},
  {"device":"tablet","locale":"en-GB","timeZone":"Europe/London"},
  {"device":"mobile","locale":"zh-TW","timeZone":"Asia/Taipei"}
]
```

The monitor runs each profile in sequence with a separate upload. Its JSON
contains `runs` and an overall `ok`. One failing profile fails the job.
Without this setting the single-run output remains unchanged. The locale and
device append to the runner label, such as `scheduled-fr-FR-desktop`. Keep
the combined label unique and within 32 characters. Use distinct labels for
different journeys or locations. Desktop uses 1440×900. Tablet uses 820×1180
and mobile 390×844, both with touch and mobile viewport handling. All use
Chromium. Neither browser locale nor time zone changes IP geolocation.

For region policies based on incoming IP, provision trusted self-hosted
runners with approved egress in the target countries. Set the managed
workflow's `CONSENTUI_RUNNERS` to their unique labels, for example
`["fr-paris","tw-taipei"]`. Verify the region at the target edge before
interpreting results. Each managed runner exercises every profile in its
environment. Use the managed environment variables `MANAGED_PROFILES`,
`MANAGED_JOURNEY` and `MANAGED_BASE` for the settings below and the trusted
service receiving the project key. The managed workflow also accepts
`MANAGED_EMAIL_TO`, `MANAGED_EMAIL_WEBHOOK`, `MANAGED_EMAIL_SECRET` and
`MANAGED_TEAMS_WEBHOOK` as secrets.

## Approved booking and checkout journeys

Use an isolated public QA site with read-only GET routes, synthetic content
and no real transactions. Set `CONSENTUI_SITE` to the start page. Leave
discovery and additional scan paths off. Set `CONSENTUI_JOURNEY` to an
ordered array of up to four transitions, for example

```json
[{"marker":"booking","path":"/booking"},{"marker":"checkout","path":"/checkout"}]
```

Mark exactly one visible link on each source page and a visible checkpoint on
each destination. Place these fragments on the three respective pages.

```html
<!-- Start -->
<a data-consentui-next="booking" href="/booking">Select dates</a>

<!-- Booking -->
<h1 data-consentui-step="booking">Your stay</h1>
<a data-consentui-next="checkout" href="/checkout">Review stay</a>

<!-- Checkout -->
<h1 data-consentui-step="checkout">Review your stay</h1>
```

The runner verifies the link and directly visits the configured same-origin
path without invoking the link handler. Paths permit letters, digits, slash,
underscore and hyphen. Query strings, hash fragments, download links and new
tab targets are rejected. Missing checkpoints and unexpected destinations
fail the run. The monitor repeats this journey in every fresh scenario,
observes requests across transitions, and exercises the consent controls on
the final page. It never types guest information or clicks a booking, submit
or payment button. Use separate runs for intermediate page dialogs.

## Screenshot comparison on private runners

Use separate 0700 folders for `CONSENTUI_EVIDENCE_DIR` (captures and diffs)
and `CONSENTUI_BASELINE_DIR` (approved reference images). Leave both unset
on shared hosted runners. Run once with an empty baseline directory. Missing
baselines intentionally flag the check. Inspect the initial dialog PNG named
by `visualEvidence[].capture` and manually copy an approved version into the
baseline folder with the filename from `visualEvidence[].baseline`. Use 0600
permissions. Reference names depend on the configured site, project, runner,
journey and page. Update approved references explicitly after design changes.

The offline comparator checks PNGs up to 8 MB and 4 million pixels. It counts
pixels with any RGBA channel difference above 12. A changed size or a changed
pixel share above `CONSENTUI_DIFF_PERCENT` (0–100, default 1) flags the check.
The private diff PNG highlights changed pixels in red. A missing capture or
unreadable image also fails the check. Pin browser and font versions for
repeatable results. Automatic evidence cleanup covers captures and diffs,
never approved references. Only counts of compared, changed and missing
images are sent to the dashboard. Keep runner output containing local
filenames private.

## Incident timeline and alerts

Monitoring groups incidents by runner in the current revision's recent
history. A pass on another device does not clear a failure. A successful
project upload can flag a new tracker since the last comparable complete
scan or a consent-rate change of at least 15 percentage points between the
last two seven-day UTC windows, excluding today. Each period requires at
least 30 receipts in the same revision. These alerts need a project upload.
Keep the explicit vendor baseline for persistent warnings until approved.

Set `CONSENTUI_TEAMS_WEBHOOK` to a secret Microsoft Teams workflow URL accepting
[Adaptive Cards](https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/connectors-using).
The adapter accepts HTTPS hosts under environment.api.powerplatform.com,
logic.azure.com and webhook.office.com. Alerts include a non-sensitive profile
label when configured. Notification endpoints receive no raw page content,
vendor IDs, paths or screenshots. Check delivery retries in runner output.
