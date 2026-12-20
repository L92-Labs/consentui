# ConsentUI 1.2 operator guide

For optional [AI guidance](AI.md), apply [assistant.sql](server/assistant.sql) to D1 after agency19.sql before deploying. Without credentials, guidance stays disabled.


[Dashboard](https://consentui-beta.loiu92.workers.dev/) · [Builder](https://consentui-beta.loiu92.workers.dev/docs/) · [Demo store](https://consent-demo.loiu92.com/)

Choose **Explore a sample project** for a local preview without credentials. A workspace key enables persistent configuration, installation snippets, revision history and receipt export. Treat it like a password. Never paste it into a website or client SDK. Sign out clears dashboard memory. The generated public installation uses the project ID only.

## Accounts and domain changes

Select **Create workspace**. Save the private recovery key in a password manager before creating a passkey. Finish within five minutes. If interrupted, try that key before starting over. There is no email reset. Losing both credentials can lock you out permanently.

Use **Sign in with a passkey** on subsequent visits. With PUBLIC_URL configured, owner sign-ins by passkey or recovery key survive refresh for up to eight hours from sign-in. Refresh preserves the selected workspace and never extends expiry. The dashboard uses a SameSite=Strict, HttpOnly cookie (Secure on HTTPS) paired with a tab handle in sessionStorage. Neither works alone. The recovery key is never written to either. A later sign-in in another tab replaces the cookie, so an earlier tab may need to sign in again on refresh. Browser storage restrictions can prevent restoration. Sign out before leaving a shared device. Temporary invitations, gateway credentials and project API keys stay page-only. The private workspace key grants full access including **Add passkey** and **Revoke all passkeys**. Revocation ends all passkey sessions. It leaves the recovery key intact. Rotate compromised keys at the database and revoke passkeys. The service stores credential public keys and digests of bearer secrets. Expired sessions and challenges are rejected immediately and purged daily.

The passkey management API lists credentials for the current hostname and personal workspace. Labels are private display names of 1–64 characters. Renaming does not change the entry in a password manager. Existing credentials show unknown dates until new usage is recorded. Removing a passkey ends sessions established with that credential and leaves other authenticators available. Remove the local entry separately in the password manager if desired.

With a passkey session, supply the owner's recovery key in the JSON `recovery` field for both attach requests and for each individual removal. Keep the value in memory only for the operation. A fresh workspace recovery-key login already provides this proof. After refresh the dashboard holds a limited-duration session, so it asks for the recovery key again for these operations. To revoke all passkeys, sign out and sign in with the recovery key. Never include a key in a URL. Passkey management rejects delegated workspace selection.

Set `PUBLIC_URL` to the exact dashboard origin without a trailing slash. Use HTTPS, or `http://localhost:8787` in development. Without this setting Node accepts workspace keys only. Set `PUBLIC_SIGNUP=true` only if you intend to allow self-service workspaces. Use a current passkey-capable browser. The hosted Worker limits authentication starts to six per minute per source IP in addition to the general API limit. Self-hosted Node needs equivalent proxy controls.

**Moving domains** — Preserve the database and signing key. Confirm owners have recovery keys before cutover. Change `PUBLIC_URL`, update installed snippet URLs and monitoring endpoints, and keep the old public API available while sites migrate. On the new dashboard use the recovery key and **Add passkey**. Test sign-in on the new host. Old credentials are bound to the original hostname. To remove them, revoke all before enrolling on the new host. Recheck receipts and audits before retiring old endpoints.

## First project

1. Enter a name, exact HTTPS origin, privacy URL and a vendor disclosure. Use separate projects for distinct origins. HTTP localhost is available for development.
2. Enable only applicable purposes. Preview the notice and regional overrides. Publishing a revision asks returning visitors again on their next load.
3. Paste the Install snippet on the configured origin. Use the [integration wizard](DEVELOPERS.md) or supply your own callback. Keep optional SDKs disabled until the callback enables them. If the client cannot load, no callback can protect independent tags.
4. Test denial, acceptance, partial selection and withdrawal. Open Records to view a batch of 100 signed submissions. Load older records before exporting to include them. Export notice history separately.

Choose a template for GA4, PostHog, or both to prefill the purposes and disclosure. Confirm the wording describes your own processing. Templates never start a tracker.

**Install → Check for receipts** looks for server-signed submissions for the current revision among the most recent 100. The two choice types may come from different browsers or synthetic checks. This verifies receipt delivery only. Use a browser audit to test tracking behavior.

### Region handling

The Cloudflare Worker uses country and subdivision metadata. No raw visitor location is stored in the receipt. The local server uses the default policy unless configured behind a trusted region proxy. See [market routing and review](MARKETS.md). The browser SDK also accepts explicit country or subdivision codes via `resolvePolicy`. A specific code wins over a country match. The first matching rule of the same specificity wins.

```json
[{"regions":["US-CA"],"purposes":["analytics"],"expiresInDays":90}]
```

This is an example configuration. All purposes still start disabled. Operators are responsible for reviewing disclosures, legal bases, transfer requirements and retention. The rules do not implement a complete GDPR, PIPA, PDPA or US state-law program.

## Website preview

For saved HTTPS projects, **Website** uses an isolated Cloudflare Browser Run session to capture the public home page. On phones, open **Show canvas** to start. The editor overlays your working notice. Enter a public path such as `/pricing` and press Enter or Refresh. Query strings, fragments, alternate origins and nonstandard ports are excluded. Changing the viewport requests another capture. No dashboard credential, visitor cookie or draft is sent to the site. The dashboard holds one image in memory and clears it on project changes. The site will receive a page visit. Use only sites you are authorized to manage.

**Preview notice** tests the current draft over the snapshot with temporary choices. **Open site** opens the actual page with the installed snippet’s preview fragment and the published policy. **Live page** asks before contacting the site from your browser. It uses a sandboxed frame with scripts and forms disabled. Sites that require JavaScript or disallow framing may appear blank. Switch back to Website or Sample to continue. External assets, login-only content and redirects can make the snapshot differ from your own browser.

The Worker uses the BROWSER and CAPTURE_LIMIT bindings in `wrangler.beta.jsonc`. Browser time may incur charges. Capture requests are limited to six per workspace per minute per Cloudflare location. Deployments without these bindings, including local Node by default, fall back to the sample artwork. New projects use Sample until saved.

## Self-hosting

Use Node 24.10+ or Docker and the full source checkout. The SDK tarball contains browser modules only. Run the full locked install for the source server, including the passkey library listed under development dependencies to keep the browser package dependency-free. Do not use npm ci --omit=dev at the repository root. Docker bundles the authentication module in a separate build stage.

```sh
umask 077
# Generate once on a new installation. Back up this file separately.
test ! -e .env.local && printf 'WORKSPACE_KEY=%s\nSIGNING_KEY=%s\n' \
  "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env.local
npm ci --include=dev
node --env-file=.env.local server/local.mjs
```

Open http://127.0.0.1:8787 and use the workspace key from the private file. Keep the key stable. A different key provisions a separate workspace and does not revoke the prior key. SQLite defaults to `consentui.sqlite`. Set `DB_PATH` for another path.

```sh
docker build -t consentui:1.2.0 .
docker run --rm --env-file .env.local -p 127.0.0.1:8787:8787 \
  -v consentui-data:/data consentui:1.2.0
```

Before exposing the Node service, add TLS, rate limits, backups and access controls. Preserve the signing key. Changing it invalidates verification of older signatures. Workspace keys are stored as SHA-256 digests. To revoke one, replace its digest while preserving its ID and revoke passkeys. Deleting a workspace also removes projects, drafts, history, receipts and sessions. Older orphaned projects are quarantined from public endpoints. Review them before any manual cleanup. See [owner, editor and viewer permissions](GOVERNANCE.md).

### Cloudflare

Use your own Worker name, D1 database and rate limit namespace in a private copy of the supplied Wrangler configuration. Replace PUBLIC_URL and set PUBLIC_SIGNUP to false for a private installation. Allocate distinct LIMIT and AUTH_LIMIT namespaces. Never run the sample against an unrelated production database. Bind the new database as DB. Apply `server/schema.sql` followed by `server/upgrade-09.sql`, `server/upgrade-10.sql`, `server/upgrade-11.sql`, `server/upgrade-12.sql`, `server/upgrade-passkeys.sql`, `server/upgrade-13.sql`, `server/upgrade-16.sql`, `server/metrics17.sql`, `server/agency17.sql` and `server/agency19.sql` in order, set the SIGNING_KEY Worker secret to a separate high-entropy key, and deploy the Worker with the matching configuration. Its scheduled handler purges old receipts daily. Use this command to generate an additional invite and apply only the resulting SQL to your own database.

```sh
umask 077
node server/invite.mjs /secure/path/workspace.key > /secure/path/invite.sql
```

The script creates the key file exclusively. The SQL contains only a digest and a random workspace ID. Deliver the key privately. The hosted dashboard uses a rate limit of 60 requests per minute per source IP, including configuration and receipt requests.

## Publication and reporting

Use one project per exact origin. A staging project has its own public ID, notice, history, monitoring and records. The label does not restrict traffic or promote settings automatically. Use **Drafts and previous versions** to save or load a draft. Load an existing draft before updating it. Restore a version into the editor, preview it and publish as a new revision. Revise regional overrides when changing your default vendors or purposes.

**All sites** groups submissions on each current revision by UTC day over the last 30 days. Any optional grant counts as opt-in. A visitor can submit more than once. Counts include test traffic and are operational totals. Check signatures in Records before relying on individual receipts.

See [scanner reports and managed schedules](SCANNING.md) and [role access](GOVERNANCE.md). For disaster recovery, keep encrypted exports separately and rehearse restoration. Review [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) when setting your backup retention and deletion process.

## Receipts and limitations

The connected client submits on deliberate saves, including rejection and withdrawal. Loading stored choices, reset, expiry and component teardown do not produce a new receipt. Browser choices remain local even if receipt delivery fails. The optional third argument to `connect` handles delivery errors. Subscribe to the `consentui:receipt` window event to retain an acknowledgment. The connected client retries network failures and 5xx responses twice while the page remains active. The same decision ID returns the original receipt on retry. Conflicting submissions return 409. Delivery does not survive closing the page. Monitor delivery errors separately.

The server signs the exact UTF-8 payload string with HMAC-SHA256. Records include server time, a random receipt ID, choices, GPC, policy version, project, locale and the SHA-256 digest of the project configuration. Match the digest and revision with exported history. Verification establishes payload integrity for the operator. Anyone can imitate a browser submission. An origin check does not authenticate a person. Anonymous receipts cannot reconstruct an individual visitor's complete history.

The daily sweep uses each project’s current retention setting (1–365 days, default 180). Reducing it applies to existing records. Backup copies follow the operator’s separate retention policy. Config history persists separately. Hosting and network providers may process operational metadata. The service does not put IP addresses or browsing URLs in receipt payloads.

## API

Authenticated endpoints require `Authorization: Bearer <workspace-key>`. Write requests use JSON.

| Route | Method | Purpose |
|---|---|---|
| /api/overview | GET | Current-revision daily totals across owned sites |
| /api/projects/{id}/draft | GET, PUT, DELETE | One shared draft, guarded by revision and updated timestamp |
| /api/workspace | GET, DELETE | Role lookup or owner-confirmed deletion |
| /api/workspace/members | GET, POST | List active grants or issue a team credential |
| /api/health | GET | Public readiness for schema and signing, 503 when unavailable |
| /api/projects/{id}/snapshot | POST | Workspace-only public page capture. Send path and width (375, 768, 1024 or 1440). Returns a JPEG. |
| /api/projects/{id}/status | GET | Recent signatures, choice types and revision-specific browser history |
| /api/projects/{id}/monitor-key | GET | Retrieve a revision-specific upload credential |
| /api/monitor/{id} | POST | Submit a bounded summary using the upload credential |
| /api/projects | GET, POST | List or create projects |
| /api/projects/{id} | PUT | Publish complete configuration with current revision, 409 on conflict |
| /api/projects/{id}/history | GET | Export immutable revision snapshots |
| /api/projects/{id}/receipts | GET | Read newest first, use ?before=seq for older rows |
| /api/billing | GET, POST | Check subscription or start checkout |
| /api/billing/portal | POST | Create customer portal session |
| /api/auth/options | GET | Discover enabled login methods |
| /api/auth/start, /api/auth/finish | POST | Begin and consume a signup, login or attach challenge |
| /api/auth/session | POST | Bind an owner session to the dashboard cookie. Send an empty JSON object with bearer authentication and matching Origin. Use the returned handle with the cookie and the Session authorization scheme on refresh |
| /api/auth/passkeys | GET | List id, label, created, lastUsed and current. Times use epoch milliseconds or null |
| /api/auth/passkeys/{id} | PATCH | Rename with a JSON label |
| /api/auth/passkeys/{id} | DELETE | Remove one credential. Send a JSON object and check signedOut before continuing |
| /api/auth/logout, /api/auth/revoke | POST | End current session or revoke all passkeys with a workspace key |
| /api/public/{id} | GET, POST | Fetch effective policy or submit a choice from the configured origin |

## Optional billing

With no credentials, billing is disabled. Pro is a supporting subscription. Consent, records and monitoring remain available regardless of status. No paid-only features or usage charges are enabled.

1. In a dedicated Polar sandbox organization, configure a recurring product. Set `POLAR_MODE=sandbox`, `POLAR_PRODUCT_ID`, `PUBLIC_URL` and a secret `POLAR_TOKEN`. Grant product and customer read, checkout write and customer session write access. Keep tokens out of Wrangler files and Git.
2. Test checkout, sign in again after the redirect, open **Manage billing**, cancel and check subscription state again. The dashboard queries [customer state](https://polar.sh/docs/api-reference/customers/state-external) on entry. It does not store a local billing ledger. Checkout and [portal sessions](https://polar.sh/docs/api-reference/customer-portal/sessions/create) use the authenticated workspace ID.
3. Before activating payments confirm the intended merchant, subscription terms, pricing and refund process. Use the matching live credentials, set `POLAR_ORGANIZATION_ID` and an exact HTTPS `PUBLIC_URL`. Enable `POLAR_MODE=production` last. The adapter checks product ownership, recurring status and customer identity. Removing the token disables new sessions. Existing subscriptions still require management in Polar.

## Tracker scanner and MCP

From the checkout, run `npm ci`, `npm run build` and `npx playwright install --with-deps chromium --only-shell`.

```sh
npm run audit:site -- https://consent-demo.loiu92.com/
```

Use only sites you operate or have permission to audit. The scanner opens fresh Chromium contexts, loads real resources, clicks ConsentUI controls and observes short windows after actions. It reports hostnames, cookie names and storage keys. Treat those names as potentially sensitive. Unknown third parties still need review. Known signatures before consent, after rejection or after withdrawal, and missing controls cause a review exit code of 1. The scanner cannot establish compliance, identify every first-party proxy or discover delayed behavior reliably.

For MCP, launch `node /absolute/path/to/consentui/tools/mcp.mjs` over stdio. Set CONSENTUI_SITE in the operator environment to the approved URL. Tools cannot change it. Set CONSENTUI_POLICY to a JSON object containing purposes and optional rules to test a region. No hosted browser execution is exposed.

| Tool | Result |
|---|---|
| list_markets | Market codes and review notes |
| cookie_declaration | Vendor signatures and market context |
| list_trackers | Known signatures and likely purposes |
| scan_site | Four-scenario browser report |
| audit_consent | Fresh report filtered to findings |
| get_violations | Findings from this process's last scan |
| generate_policy | Suggested purposes from the last scan for human review |
| test_region | Effective policy for the supplied region |

## Monitoring

The [scheduled workflow](https://github.com/L92-Labs/consentui/actions/workflows/monitor.yml) targets the Fold Press demo at 00:23, 06:23, 12:23 and 18:23 UTC. Execution can be delayed by the runner queue. A failed check fails the workflow. Use GitHub Actions notification settings for alerts. There is no separate email or pager integration. The dashboard flags a report as overdue after 12 hours.

For another site, run an independent job in your own environment. A project does not automatically authorize remote navigation. Use a dedicated public test page that you operate. The runner opens four fresh sessions and exercises consent controls, including acceptance. This can trigger real tags and synthetic receipts.

1. Install Node, dependencies and Chromium as described in the scanner section.
2. In **Monitoring → Set up automated audits**, copy the project variables. Store the upload key as a masked CI secret. It allows submissions for that revision only. Never provide the workspace or signing key to the runner.
3. Set the variables below in CI, then run the check manually. Use a schedule after it passes.

```sh
export CONSENTUI_BASE=https://consentui-beta.loiu92.workers.dev
export CONSENTUI_SITE=https://your-site.example
export CONSENTUI_PROJECT=your-project-id
# Inject CONSENTUI_MONITOR_KEY from your CI secret store.
npm run monitor
```

Set `CONSENTUI_EXPECT_SIGNUP=true` to require public onboarding. Omit both project and key for a local-only report. The runner checks service readiness, asset delivery, account availability, and the initial, rejected, accepted and withdrawn states. It returns a nonzero exit code on review, incomplete checks, service failure or rejected upload. The job artifact retains a sanitized report for 14 days. The project stores at most 30 browser summaries across revisions and displays only the current revision. Summaries exclude cookie names, storage keys, arbitrary hosts and page paths. They reflect what the runner reported. Monitor keys cannot read projects or receipts.

### Passkey metadata migration

On an existing 1.2 database, back up first and run `server/upgrade-passkeys.sql` before deploying the updated Worker. Node applies this migration on startup. The migration can run repeatedly. It adds a metadata table and maintenance triggers. Credentials and recovery keys stay unchanged.

### Incident and upgrade checklist

- **Review** — Inspect the specific scenario, reproduce in a clean browser, and check network and storage. A signature match may be benign. Unknown or proxied trackers still require manual review.
- **Unavailable or overdue** — Check the latest run, the origin, browser dependencies and the upload key. Every published revision invalidates the previous upload key. Replace it in CI and rerun. A successful browser check does not prove API uptime.
- **Signature errors** — Preserve evidence, compare the signing key against a secure backup and inspect changes before trusting affected records. Do not regenerate the key as a first response.
- **Database upgrade** — Back up the database and signing key separately. The Node server applies the additive schema at startup. For D1, apply `server/upgrade-12.sql` to 1.1, then `server/upgrade-passkeys.sql` before deploying the passkey management dashboard. For 1.3 ensure the passkey migration is present and apply `server/upgrade-13.sql` before updating the Worker. Earlier installations must first apply missing migrations in order. The passkey migration preserves credentials and sessions. Existing passkeys have unknown creation dates. Check `/api/health`, exercise a test project and confirm historical signatures. Keep the previous image or previous Worker version for rollback. Leave the additive schema in place to preserve new records.
- **Production boundary** — Each workspace has one full-access recovery key and can have multiple passkeys. Issue revocable seven-day credentials for viewers or editors. Put self-hosted deployments behind TLS and rate limiting. Restrict operator access, protect backups and review retention, legal requirements and incident ownership before handling real traffic.

## Deployment location and residency

Choose the location when provisioning the database and backups. For strict separation, operate a separate installation, database, signing key and monitoring environment per approved location. Serve the snippet from that installation with `consentui init --base https://your-installation.example --project UUID`. The browser uses the script origin for API calls. Avoid the shared beta and default proxy upstream when separation is needed. Review edge routing, logs, subprocessors, mail and backups independently. A market override changes the notice only. Existing records stay in their original database.

## 1.3 dashboard and reporting

Apply `server/upgrade-13.sql` after the previous migrations before updating D1 deployments. Check readiness before admitting traffic. Back up first. Use [agent setup](AGENT-SETUP.md) for scoped MCP access.

Set `SESSION_HOURS` to an integer from 1 to 24. The default is eight hours. Existing sessions retain their expiry. Passkeys → Active sessions lists up to 100 unexpired browser sessions on this dashboard origin. Sign out other sessions preserves the current session. Invitations use the local mail client and omit the access key.

Ctrl or Command + K finds projects and actions. Folders and favorites are browser-local. A production project's version panel can load staging settings for manual review. Check regional privacy links and service destinations before publishing. On loopback sites only, add `data-debug="true"` to the installed loader to inspect local choices and vendor permissions.

Decision details cover the current revision among the latest 100 submissions. Outcomes describe granted purposes and vendors rather than button clicks. Withdrawal indicates a client-reported reduction in permissions. Layout intervals describe submitted choices only. A viewport group is optional and does not identify hardware.

Initial-prompt counting is off by default. Enabling it sends an aggregate event before the first choice and a second event for the first answer on that page. ConsentUI stores two counters per published project revision, cleared on publication or deletion. No per-visitor identifier is stored for these events. Open tabs, network loss, repeated loads and synthetic events affect counts. Review your deployment's request logs and privacy requirements before enabling it.

### Regulator news and translations

Overview shows recent items from the [European Data Protection Board](https://www.edpb.europa.eu/feed/news_en), [CNIL](https://www.cnil.fr/fr/rss.xml) and [Office of the Privacy Commissioner of Canada](https://www.priv.gc.ca/en/rss/news/). These are agency announcements in their original languages. Coverage is limited to these sources. Publication of a news item does not determine which laws apply or alter existing rules. Read state stays in the browser. Refresh failures keep the last successful results and display a warning.

The hosted Worker refreshes news and demo checks every six hours and after a stale report request. A database lease limits refresh attempts. Node installations without scheduled refreshes show no news by default. To enable news on a Worker, include the `27 */6 * * *` trigger from the beta configuration. Keep the daily retention trigger.

Under Privacy center → Notice translations, choose the source language, edit the heading and introduction, then open Translate custom wording. Choose a target and generate a draft. The [browser's Translator API](https://developer.chrome.com/docs/ai/translator-api) may request a language pack download. The dashboard sends no wording to a translation service. Review terminology before applying or publishing. Browser and language support varies. Manual editing remains available.

## 1.4 Notice review and TCF preview

In Projects → Notice, choose Compare under the canvas. On phones open Show canvas first. Compare the published and draft notice at the same viewport and region. Expand changed fields to see the values. The existing screenshot is reused only at its captured width. Other widths show a neutral surface. Review uses temporary notices and leaves the draft unchanged.

Projects → Install links to the [TCF web preview](TCF.md). Existing embeds keep their current behavior. No database changes are needed from 1.3. Rebuild and deploy the Worker and public assets together.

## 1.5 Client workspaces and editions

Open [Editions](https://consentui-beta.loiu92.workers.dev/editions) or serve `/editions.html` from your installation. The MIT core, self-hosted server and hosted dashboard use the same notice format. This release needs no database migration from 1.4. Rebuild the public assets with `npm ci && npm run build` before updating the server.

### Running an agency

1. Give each client a separate workspace. The client keeps its own recovery key and passkeys. Sign in to your personal account, open Overview → Client workspaces and branded reports → Connect a client workspace and share the displayed account ID.
2. The client owner opens Team and account settings → Organization and publishing controls, then grants that ID Viewer or Editor access. Use Viewer for reporting. Editor can also publish unless the project requires independent approval. Linking organizations alone grants no access.
3. Open the portfolio from your personal workspace. Search by workspace label, site name or origin. Open a client to work there. Switch back to your personal workspace to see the portfolio again.
4. Choose Create report and check the included domains. The first site is selected by default. Choose all sites only if they belong to the same recipient. Enter the name and accent, optionally choose a PNG or JPEG up to 256 KB, and download the file. Open it locally to print or save as PDF. Client branding inputs stay in the tab. Review and share the file privately. Previously downloaded reports cannot be recalled.
5. The API rechecks access at download time. The report includes the last 30 UTC calendar days on each current revision, including repeat decisions, and latest scan status. It omits receipt payloads, credentials, access labels and project configuration. Monitor status is not a compliance determination.

GET `/api/account/portfolio` uses a personal account credential without a workspace selector. It returns the personal workspace and direct account grants only. A selected workspace, scoped key, temporary invitation or gateway session cannot retrieve an account portfolio.

### Operator settings

Self-hosted and unmetered deployments get portfolio access by default. Operators can edit the public settings in `public/identity.js` before deployment to replace the dashboard and status wordmark, set an HTTPS support link and hide product links in the dashboard footer. This is instance-wide. Client report branding is per export. Keep the software and third-party license notices when redistributing. Never put private information in public assets.

For an optional paid Agency plan, configure the existing Polar integration and add a distinct recurring product ID in `POLAR_AGENCY_PRODUCT_ID`. Test in sandbox first. Setting this ID gates GET `/api/account/portfolio` on an active Agency subscription belonging to the personal account. This does not restrict existing grants, consent delivery or ordinary workspace switching. The Pro subscription remains a support option. Owners on Free can initiate Agency checkout from the portfolio panel using POST `/api/billing/agency`. Existing subscribers use the billing portal or contact the operator to change plans. Configure product switching with the provider. Never remove an active product configuration until subscriptions have been migrated or ended. This release creates no products, sets no prices and activates no payments.

## Upgrading to 1.6

Back up D1, then apply `server/upgrade-16.sql` before deploying the Worker. Health checks require both agency tables and their triggers. Keep the additive tables on rollback. Node runs the migration on startup. Project caps in `server/operations.sql` are optional. See [agency setup](AGENCY.md) and [operations](OPERATIONS.md).

### Design and preview

In **Projects → Notice**, the preview sits beside the Design inspector on desktop and above it on tablets and tall phones. Use **Show canvas** on shorter screens. Select an element on the preview or choose **Title**, **Text** or **Buttons** to focus its control. **Banner** returns to layout settings. The sample starts with the Orselle template. Existing sites keep their saved styles.

Width accepts 300–760 px and margin accepts 0–40 px. Mobile screens constrain both to fit. Drawers and ribbons keep their fixed placement, and modals remain centered. Custom background and text colors apply across themes. Choose **Use theme colors** to restore automatic colors. Publishing requires 4.5:1 contrast between text and surface, and between white action labels and the action color.

Try **Banner gallery** without signing in. The fictional hotel loads only local assets. Its consent settings are temporary. Download a design and import it in **Projects → Appearance & layout → Reuse a template**. For an existing brand, use **Banner templates** in the editor to preserve the current logo and block order. Undo and redo cover appearance changes within the open project. Reorder the heading, disclosure and privacy link with drag or keyboard buttons. Select **All devices** in the comparison dialog to check the draft at three widths.

On a saved site, use **Scan saved site for vendors and style** only with permission. This checks the published homepage in the isolated preview browser. Requests are restricted, so detection is incomplete. It reports known vendor names, a font category and an optional color. Confirm disclosures and tags separately. Use the [local scanner](SCANNING.md) for browser storage and pre-consent evidence. Scanning does not publish changes.

## Upgrading to 1.9

Back up each database and keep a restorable copy. After 1.7 or 1.8, apply [agency19.sql](server/agency19.sql) to D1 before deploying the Worker. Node applies it on startup. For the 1.9.1 hosted checker, also apply [checker.sql](server/checker.sql) before enabling CHECK_LIMIT. See [scanner deployment](CHECKER.md) for the independent Docker service. The SDK and CLI remain at 1.9.0. Check `/api/health` for 1.9.1 and run a recovery drill. Keep these additive objects if rolling the Worker back. Use a private runner with a fresh baseline for each visual profile.

## Upgrading to 1.7

Back up each database. After the 1.6 migration, apply [metrics17.sql](server/metrics17.sql) and then [agency17.sql](server/agency17.sql) **before** deploying the Worker. The local Node server applies both automatically. Check the version and readiness at `/api/health`. Keep the additive tables during a code rollback. Review [agency host and delivery requirements](AGENCY.md), [aggregate counters](INSIGHTS.md), [monitoring](MONITORING.md) and [recovery drills](PRODUCTION.md) before opting in.

For a new project, open Site settings. Enter a domain and choose a starting design under Guided setup. Prepare from domain fills editable fields locally. Verify the suggested policy link. On a site you operate, run the displayed inventory command from a built checkout and import the report. Review the vendor list, language, appearance and regional overrides in Preview. Creating a project and installing its snippet are separate manual steps.

The importer accepts JSON cookie lists, nested categories and vendor cookie lists, and comma- or semicolon-separated CSV with Cookie Name and optional Domain columns. Export cookie metadata only. For CookieYes or Didomi, use the cookie inventory matching these fields. No visitor choices, vendor code or legal bases are migrated.
