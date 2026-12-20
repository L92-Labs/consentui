# Agency workflows · 1.7

## Installation

Apply [upgrade-16.sql](server/upgrade-16.sql) after the existing schema, upgrades through 13 and passkey migration. Apply [metrics17.sql](server/metrics17.sql) and [agency17.sql](server/agency17.sql) next, before enabling the 1.7 routes. Both migrations are additive and safe to repeat. Node applies them at startup. Apply both to D1 alongside the other platform migrations. Keep the existing daily Worker cron. No external service is required for manual sharing.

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

## Verification

Run `node_modules/.bin/playwright test tests/agency17.spec.js tests/portal16.spec.js tests/agency.spec.js tests/enterprise.spec.js --output=.wrangler/ag17`. Tests use temporary SQLite databases and an in-process mail stub.
