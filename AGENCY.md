# Agency workflows · 1.9

For optional [AI guidance](AI.md), apply [assistant.sql](server/assistant.sql) to D1 after agency19.sql before deploying. Without credentials, guidance stays disabled.


## Installation

Apply [upgrade-16.sql](server/upgrade-16.sql) after the existing schema, upgrades through 13 and passkey migration. Apply [metrics17.sql](server/metrics17.sql) and [agency17.sql](server/agency17.sql) next, before enabling the 1.7 routes. Apply [agency19.sql](server/agency19.sql) last, before deploying 1.9. Node applies these additive migrations at startup. Apply them explicitly on D1. Keep the existing daily Worker cron. No external service is required for manual sharing.

## Connect and review

1. Open the dashboard at `/#agency`. Under **Client portal and invitations**, choose **Invite client workspace**. Prefer Viewer for reporting. Editor allows changing drafts and publishing where approval controls permit it.
2. Share the private invitation directly. The client signs into their own workspace, verifies the agency account ID independently and confirms the workspace-wide grant. The first accepting owner consumes the invitation. Email is a delivery address and does not verify identity. Remove accepted access under Organization and publishing controls. Revoking the grant also removes related portal links and deliveries.
3. Owners and linked editors can share one site per link. Set a brand name, client label, accent and lifetime of 1–30 days. Save the URL immediately. **Manage links and deliveries** lists status and allows cancellation. A private report shows current-revision totals for the last 30 UTC dates. Viewers retain the existing offline report export.
4. For approval, enable project approval controls, save a draft and submit a proposal. Choose **Proposal approval**. The recipient sees the full submitted configuration, including disclosures, without signing in. Anyone holding the link may sign once. The portal records a sign-off and workspace audit event bound to the submitted review ID. It cannot publish. A separate authenticated owner uses the existing approval flow to review and publish. Sign-off is advisory and does not change existing publishing policy. Editing the draft, disabling approvals or publishing invalidates the proposal links.
5. **Bulk drafts** applies theme and position to 1–25 selected sites in one transaction. A stale revision, missing permission or existing draft stops the entire batch. Review and publish each site separately.

Private URLs carry 256-bit random capabilities in the fragment. The page removes the fragment, sends the token only in a JSON POST body and uses no third-party assets. Only digests are stored. Reopen the original URL after a refresh. Keep request bodies, email contents and private links out of logs. Expired links are rejected on use and remain listed for manual removal.

## Client folders and brand kits

Create a folder in **Client folders**, select a workspace and choose **Move client**. Each workspace belongs to at most one folder per agency. Filter by folder or search within it. Removing a folder moves its clients to Unfiled. Folders never grant access.

**Brand kits and templates** saves a name, brand, accent, theme and position in the issuing account. Choose a template in the portal, report composer or bulk draft editor. Logos stay local to the report composer. Removing a template leaves existing reports and drafts unchanged.

Choose **Create report** for a workspace, select one site or all its sites, then choose **Print or save PDF**. Pick Save as PDF in the browser. Disable browser headers and footers for a white-label copy. **Download HTML report** also works offline. Both actions recheck access and site membership. Only the selected aggregate totals and monitoring status appear. Labels use plain text and logos are re-encoded locally.

## Feedback and rollback

The proposal preview shows the default notice copy (English for automatic locale), disclosures and full configuration. This static preview skips regional simulation and external assets. Choose a section and send feedback under the preview. Limit each link to 50 plain-text comments of up to 1,000 characters each. Anyone with that link can read its comments. Separate links have separate threads. Avoid sensitive information.

Feedback requires a current, unexpired, unused link to the exact proposal. **Proposal history** shows the latest 100 comments and sign-offs visible to the issuer or owner with review ID, base revision and current or past status. History survives superseded proposals and individual link removal. Disconnecting a grant removes its feedback, folder membership and rollback rights. Removing a site also removes its feedback.

**Roll back drafts** lists sites still eligible for removal. Confirm to discard untouched drafts. Any edit, submission, deletion, change of published revision or grant revocation permanently excludes the affected draft from rollback. Reconnecting cannot restore old rollback rights. Rollback never changes live settings.

## Optional portal hostname

1. Enter a dedicated lowercase hostname in **Portal domain**. Copy the generated TXT value to `_consentui.<hostname>`. Each account has one pending or verified host. Removing and re-adding it creates a new challenge.
2. The operator independently verifies the exact TXT value and domain control, provisions HTTPS and restricts ingress to that exact host. Serve only `/portal.html`, `/portal.js`, `/index.js`, `/portal.css`, `/agency-tools.css` and the three POST routes `/api/portal`, `/api/portal/feedback` and `/api/portal/approve`. Keep dashboard, authentication routes and workspace cookies off this origin. Do not cache API responses.
3. After verification and provisioning, set `AGENCY_VERIFIED_HOSTS` to a JSON object mapping the exact hostname to its full generated challenge. Refresh the dashboard. **Portal host** appears for report and review sharing. Invitations continue using the dashboard origin.
4. Revoke active links before decommissioning a domain. Remove the operator mapping, dashboard entry and ingress. Existing capabilities remain usable until revoked or expired. The application performs no DNS lookups, certificate provisioning or routing. A TXT record alone cannot enable a host.

## Optional email delivery

Configure the server with the canonical HTTPS origin in `PUBLIC_URL`, a trusted HTTPS gateway endpoint in `AGENCY_MAIL_URL` and a secret `AGENCY_MAIL_TOKEN`. Keep the token in the operator secret store. Without all three, links still work manually and delivery is disabled.

The gateway receives POST JSON with `to`, `subject` and plain `text`, Bearer authorization and an `Idempotency-Key`. The gateway chooses the sender, deduplicates requests and should enforce recipient and global quotas. Treat all labels as untrusted text. Disable click tracking and link rewriting. A 2xx means gateway acceptance only. The app allows 25 emailed links or new schedules per issuer per UTC day. Only send to recipients who agreed to receive these messages.

Invitation, private report and review emails contain the private URL. Scheduled emails contain aggregate counts only. Choose 7 days, 30 days or Monthly. Monthly delivery keeps the original UTC day and time, using the last day of shorter months. January 31 advances to February 28 in a non-leap year, then March 31. Counts cover 30 UTC dates ending at the original due time.

Node checks hourly. The Worker checks during daily maintenance. Each run claims up to eight due schedules, rechecks access and uses the original due time for the gateway key. Only scheduled reports retry. A failed attempt becomes eligible after one hour, then after 24 hours. The next maintenance run processes eligible attempts. A claim interrupted for 15 minutes can be reclaimed. After three attempts, the schedule advances to the next interval. Paused deliveries wait for their next interval. Cancel and recreate a schedule to change recipients. Operators with more than eight due schedules per day should increase processing frequency.

## Agency 1.9

Apply [agency19.sql](server/agency19.sql) after agency17.sql. It is additive and safe to repeat. It adds no new HTTP routes outside `/api/agency/v19/*` and reuses `POST /api/portal`, so the portal hostname allowlist above stays unchanged. Static files served on a portal host remain the same five; the dashboard section lives in `/agency-portfolio.js` on the dashboard origin only.

### Clients, brands and sites

A client is an existing client folder. Under **Clients, brands and sites**, add a brand to a client, then assign sites. A site joins a brand only while its workspace is filed under that brand's client and the account still has a grant. Each site belongs to one brand per agency. Removing a folder removes its brands and client access links. Removing a brand unassigns its sites. Disconnecting a grant removes the membership. Reconnecting does not restore it. The hierarchy never grants access.

### Portfolio health

**Portfolio health** groups every assigned site by client and brand. Each site reports 30-day decisions and opt-ins for the current revision, plus these checks: a scan at the current revision, a scan in the last 7 days, a proposal awaiting approval, an unpublished draft and any decisions in 30 days. A site with no scan at the current revision needs attention. Any other open check needs review. Otherwise the site is healthy. **Print or save health PDF** opens a print dialog for a plain-text document with the white-label name, accent and footer. Choose Save as PDF.

### Policy inheritance and rollback

Each brand stores a policy with theme and position. **Apply to brand sites** stages one draft per eligible site in one statement. A site is eligible when it is assigned to the brand, editable by the agency (owned or editor grant) and has no draft. Sites with existing drafts are skipped and listed, never overwritten. The staged drafts are standard 1.7 batch drafts. **Roll back draft** on one site removes only that site's untouched batch draft, under the same rules as batch rollback: any edit, submission, publication or grant change forfeits rollback. Changing a brand policy affects only the next inheritance. Review and publish each site with the existing approval flow.

### Approvals, comments and reminders

**Approvals** lists the latest 100 review links with status: pending, approved, expired or superseded. Pending links accept an agency reply up to 1,000 characters. Replies appear in the client's proposal thread as **Agency reply** and count toward the 50-comment limit. With email delivery configured and a recipient on the link, choose a reminder every 2, 3 or 7 days. Reminders stop after three messages, on sign-off, expiry, revocation or a superseded proposal. Reminder emails never contain the private link and ask the client to use the link they received. Reminders run with scheduled reports (Node hourly, Worker daily), up to eight per run. The idempotency key is `<link>-reminder-<count>`.

### White label and custom hosts

**White label** sets a display name, accent, an optional footer line and whether to hide the ConsentUI credit. Proposal, report and client access pages use it in place of link branding. Values are plain text. No logos or external assets reach the portal. A client access link may use the portal host only when it is verified as described in **Optional portal hostname**. Otherwise links use the dashboard origin.

### Expiring client access

**Expiring client access** creates a read-only link for one client, valid for 7, 30 or 90 days (API: 1–90). The page shows portfolio health for that client's assigned sites only: aggregate counts, check results, site names and origins. It never shows configuration, drafts, comments or other clients. Scope is rechecked on every request against current grants and folder membership. Only the token digest is stored. The token sits in the `#access=` fragment and is sent in the POST body. Revoke a link at any time. Rotating the agency account key revokes all of them. The list shows the last open time.

## Agency 2.0 command center

**Portfolio command center** sits above Portfolio health in the dashboard Clients section. It reads the same `/api/agency/v19` payload in the browser. It adds no routes, tables, packages or portal-host files.

- **Filters and search.** Search matches site name, origin, brand, client and issue text. Client, status and issue filters combine. Filters persist while you act on the 1.9 tools below. **Clear** resets them.
- **Headline counts.** Sites in view, attention, review, healthy and the 30-day opt-in rate for the filtered view.
- **Client comparison.** One row per client: health score (healthy ÷ sites), attention, review, decisions, opt-in rate and points against the portfolio opt-in average. Least healthy clients come first. **Focus** filters to that client.
- **Priorities.** Every open check becomes one ranked problem with a next action. Weights: not scanned at this revision 100, monitoring needs review 80, scan older than 7 days 60, no decisions in 30 days 50, proposal awaiting approval 30, unpublished draft 20, plus up to 20 for 30-day decision volume. Top 8 are shown; **Show all** lists the rest.
- **Summary PDF.** Per client, a white-label, CSP-locked, plain-text document: health score, sites, opt-in, open problems, the client against the portfolio average, priorities and a site table. It never contains other clients, ids, settings, drafts or links. Choose Save as PDF in the print dialog. An invalid accent falls back to `#225533`.
- **Export CSV / JSON.** Exports the filtered view only: client, brand, site, origin, status, decisions, opt-in percent and issues. No project ids, revisions, tokens or configuration. CSV cells are quoted and cells starting with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'` to block spreadsheet formula injection.

Styles are scoped to `.pf20` in `agency-tools.css` and follow the dashboard day/night tokens (`body.night`). Below 760px filters stack and the comparison table scrolls horizontally. The command center is hidden in print.

## Verification

Run `node_modules/.bin/playwright test tests/portfolio20.spec.js tests/agency19.spec.js tests/agency17.spec.js tests/portal16.spec.js tests/agency.spec.js tests/enterprise.spec.js --output=.wrangler/ag19`. Tests use temporary SQLite databases and an in-process mail stub. `portfolio20.spec.js` uses an in-page fixture and a stubbed API: no server or network.

## Agency alpha.3 command centre

Client-side only, in `public/agency-alpha3.js`, wired into the command center. It reads the same `/api/agency/v19` payload and adds no routes, tables or API writes.

- **Environment hierarchy.** Client › Brand › Environment › Site. A site's `environment` field wins when it is `production` or `staging`. Otherwise hosts like `staging.`, `dev.`, `qa.`, `preview.`, `*.local` and `localhost` count as staging, and everything else as production. The **Environment** filter combines with the other filters.
- **Weighted technical score.** Per site, 100 minus penalties: not scanned at this revision 40, monitoring needs review 30, scan older than 7 days 15, no decisions in 30 days 15, proposal awaiting approval 5, unpublished draft 5, any other issue 10, floor 0. The **Technical score** KPI is a weighted average: production counts double and weight grows with log of 30-day decisions. Priorities show environment and score per site.
- **Shared vendor library.** Up to 200 plain-text vendors (name ≤60, purpose ≤160, category analytics, marketing, replay or functional), deduplicated by name and stored only in this browser (`localStorage`). Nothing reaches the server or client pages.
- **Bulk QA plan.** Select sites in the current view (only sites the payload already authorizes), then **Download QA plan** saves a Markdown checklist: base consent checks, open issues and one blocking check per vendor. It contains names, origins, environments and scores only: no ids, revisions, tokens, links or configuration. It never stages drafts, publishes, scans or sends anything. Publish only through the approval flow.
- **Approvals.** Pending links first, then by expiry. Pending rows show days left and are flagged when 2 days or less remain. Empty state says so.
- **White label preview.** A live preview shows name, accent (invalid falls back to `#225533`) and footer while editing. Saving is unchanged.

Verify with `node_modules/.bin/playwright test tests/alpha3.spec.js tests/portfolio20.spec.js --output=.wrangler/a3`.

### Export selected sites for operator QA

In Bulk QA, **Export scan queue** creates a local JSON file for up to 100 distinct HTTPS origins. The default plan checks desktop and mobile at the root path. It contains no workspace keys and every plan starts with `approved: false`. Review each site, remove any outside your authorization and set approval individually. Use the [operator queue](operations/README.md) to run approved jobs.
