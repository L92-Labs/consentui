# Agency workflows · 1.6

## Installation

Apply [upgrade-16.sql](server/upgrade-16.sql) after the existing schema, upgrades through 13 and passkey migration, before enabling the new routes. The local server does this on startup. For D1 apply the same file to the application database. The migration is additive and safe to rerun. It creates agency link, schedule and mail quota storage, indexes, cleanup triggers and audit hooks. Keep the existing daily Worker cron. No external service is required for manual sharing.

## Connect and review

1. Open the dashboard at `/#agency`. Under **Client portal and invitations**, choose **Invite client workspace**. Prefer Viewer for reporting. Editor allows changing drafts and publishing where approval controls permit it.
2. Share the private invitation directly. The client signs into their own workspace, verifies the agency account ID independently and confirms the workspace-wide grant. The first accepting owner consumes the invitation. Email is a delivery address and does not verify identity. Remove accepted access under Organization and publishing controls. Revoking the grant also removes related portal links and deliveries.
3. Owners and linked editors can share one site per link. Set a brand name, client label, accent and lifetime of 1–30 days. Save the URL immediately. **Manage links and deliveries** lists status and allows cancellation. A private report shows current-revision totals for the last 30 UTC dates. Viewers retain the existing offline report export.
4. For approval, enable project approval controls, save a draft and submit a proposal. Choose **Proposal approval**. The recipient sees the full submitted configuration, including disclosures, without signing in. Anyone holding the link may sign once. The portal records a sign-off and workspace audit event bound to the submitted review ID. It cannot publish. A separate authenticated owner uses the existing approval flow to review and publish. Sign-off is advisory and does not change existing publishing policy. Editing the draft, disabling approvals or publishing invalidates the proposal links.
5. **Bulk drafts** applies theme and position to 1–25 selected sites in one transaction. A stale revision, missing permission or existing draft stops the entire batch. Review and publish each site separately.

Private URLs carry 256-bit random capabilities in the fragment. The page removes the fragment, sends the token only in a JSON POST body and uses no third-party assets. Only digests are stored. Reopen the original URL after a refresh. Keep request bodies, email contents and private links out of logs. Expired links are rejected on use and remain listed for manual removal.

## Optional email delivery

Configure the server with the canonical HTTPS origin in `PUBLIC_URL`, a trusted HTTPS gateway endpoint in `AGENCY_MAIL_URL` and a secret `AGENCY_MAIL_TOKEN`. Keep the token in the operator secret store. Without all three, links still work manually and delivery is disabled.

The gateway receives POST JSON with `to`, `subject` and plain `text`, Bearer authorization and an `Idempotency-Key`. The gateway chooses the sender, deduplicates requests and should enforce recipient and global quotas. Treat all labels as untrusted text. Disable click tracking and link rewriting. A 2xx means gateway acceptance only. The app allows 25 emailed links or new schedules per issuer per UTC day. Only send to recipients who agreed to receive these messages.

Invitation, private report and review emails contain the private URL. Scheduled emails contain aggregate counts only. First delivery is due after 7 or 30 days. Local checks run hourly while the server is running. The Worker uses the daily maintenance trigger. Each run claims up to eight due schedules, checks access again and advances each due date before sending. Interrupted sends can remain pending. Failed or paused deliveries wait until the next interval. Cancel and recreate a schedule to change recipients. Operators with more than eight due schedules per day should increase processing frequency.

## Verification

Run `node_modules/.bin/playwright test tests/portal16.spec.js tests/agency.spec.js tests/enterprise.spec.js --output=.wrangler/portal16`. Tests use temporary SQLite databases and an in-process mail stub.
