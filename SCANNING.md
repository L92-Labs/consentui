# Browser scanning

Build the SDK and install Chromium, then run the scanner against a site you operate.

```sh
npm ci
npm run build
npx playwright install chromium --only-shell
npm run audit:site -- https://www.example.com/
```

The scanner opens a fresh browser context for each choice. It checks before consent, after rejection, after acceptance and after withdrawal. If the banner offers analytics, it also saves an analytics-only choice and checks that the detected vendors have an analytics purpose. Review is required for missing controls, known vendors detected outside the selected purposes, or vendors outside a configured baseline.

The default observation window is 3,000 ms per choice. `CONSENTUI_OBSERVATION_MS` accepts 250–15,000 ms. The scanner samples cookies and storage early and at the end of each window and records the known vendors first detected after the early sample in `delayedMatches`. Withdrawal waits through the acceptance window before revoking consent. Set `CONSENTUI_ANALYTICS_ONLY=false` to run the four original scenarios.

The local JSON report includes cookie and storage names, request hostnames, and suggestions for cookie declarations and vendor purposes. Review the suggested purpose and add the reason and retention period from your own deployment. Unmatched cookies are marked `review`. Detection uses known hostnames and key prefixes, so treat results as evidence from the scanned page and observation window.

## Scheduled monitoring

Set `CONSENTUI_SITE` to the target page and `CONSENTUI_BASE` to the service URL. Export `CONSENTUI_PROJECT` and `CONSENTUI_MONITOR_KEY` to publish results to a project revision. Run `npm run monitor` locally or use the Consent monitoring workflow. Scheduled reports retain catalog vendor names and scenario outcomes. Dashboard history compares detections with the previous complete scan for the same revision.

To fail a scheduled run when it finds a vendor outside an approved baseline, set `CONSENTUI_KNOWN_VENDORS` to a JSON array of exact catalog names, such as `["Google Analytics", "PostHog"]`. Use `[]` to flag every recognized vendor. The same setting works for the local scanner. Leave the variable unset to omit the baseline comparison.

Set the `CONSENTUI_ALERT_WEBHOOK` secret to an operator-controlled HTTPS endpoint to receive failed-run notifications. The runner sends a JSON `POST` with the event name `consentui.monitor.failed`, the failed check names, the scan state, and the count of new vendors. Requests time out after eight seconds and redirects fail. The report records the delivery result as `sent` or `failed`.

## Managed schedules

The hosted demo runs every six hours. For other approved public sites, the operator can use the **Managed site checks** workflow. Obtain permission, verify site control and review the HTTPS target before enrollment. Operators control the list. Dashboard visitors cannot assign arbitrary targets to a cloud browser.

1. In a trusted deployment repository create one GitHub environment per site. Restrict deployments to main. Public repository Actions logs are visible, so use a private deployment repository if the checks or vendor findings are sensitive.
2. In that environment set variables `MANAGED_SITE` (full HTTPS URL), `MANAGED_PROJECT` (project ID) and optional `MANAGED_KNOWN_VENDORS`. Set the environment secret `MANAGED_MONITOR_KEY` and optionally `MANAGED_ALERT_WEBHOOK`. Never use an owner or member credential. Replace the upload key after each publication.
3. Set repository variable `CONSENTUI_ENVIRONMENTS` to a JSON list of those environment names, for example `["store","docs"]`. Run the workflow manually once. Confirm each result under Monitoring. Remove an environment from the list before retiring it. The workflow is disabled when this variable is unset.

The webhook uses a structured event. Connect an operator-controlled relay to format Slack or email alerts. The scanner observes a limited time window on one configured page per run. Use additional approved paths to test other routes.
