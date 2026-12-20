# Enterprise workspaces

Apply `server/upgrade-12.sql`, `server/upgrade-passkeys.sql`, `server/upgrade-13.sql`, `server/upgrade-16.sql`, `server/metrics17.sql`, `server/agency17.sql` and `server/agency19.sql` after upgrades 09–11 to each D1 database before deploying the Worker. The local server applies these scripts on startup. Open **Workspace access → Organization and publishing controls** to manage a workspace.

## Accounts and organizations

A permanent account uses its existing personal workspace recovery credential or passkey. The account holder can copy their personal workspace ID from **Account workspaces**. The receiving workspace owner grants that ID viewer or editor access. The account keeps its own login and can switch among authorized workspaces. Revocation takes effect on subsequent requests. Seven-day bearer invitations remain available.

Account clients call `GET /api/account/workspaces` with their personal bearer credential, then send `X-ConsentUI-Workspace` with the selected workspace ID. The first entry always identifies the personal workspace. Owner privileges apply only to the personal workspace. Viewers can read projects, project status, history, drafts and receipts. Editors can also create projects, edit drafts, submit proposals and publish to projects with direct publication enabled.

An organization groups independent workspaces. From the lead workspace, supply a label and the other workspace’s recovery key to link it. Either side can unlink. Group membership grants visibility of linked workspace labels and IDs. Project data requires its own workspace grant. Each workspace can belong to one group. Deletion or rotation of its recovery key removes its links.

## Scoped automation

Owners issue or revoke credentials in **Project API keys**. The plaintext key appears once. Each key binds to one project. Authenticate with `Authorization: Bearer <key>`.

| Scope | Allowed project endpoints |
| --- | --- |
| `config:read` | GET history, status and draft |
| `draft:write` | PUT or DELETE draft with its revision and updated timestamp |
| `receipts:read` | GET receipts with optional before cursor |

Use `GET /api/workspace/grants` to list credentials and `DELETE /api/workspace/grants/{id}` to revoke. Recovery-key rotation revokes incoming team, gateway and API grants and invitations.

## Publication review

Enable **Require approval** on a published project. Editors save a draft, then select **Submit saved draft for approval**. An owner reviews the exact submitted configuration before approving. The same account cannot approve its own submission. The owner retains control of the review requirement. Draft modification, deletion or publication invalidates pending reviews. Stale review IDs and direct updates to controlled projects return HTTP 409. A project starts at revision 1 when created.

Project duplication creates a new project with a new ID and copies its notice and approval setting. **Inherit parent settings as draft** refreshes the copy from its parent’s current published notice while preserving the copy’s name, origin and environment. An existing draft must be cleared first. Inherited drafts follow the normal publication process.

## Backups and audit

**Download workspace configuration** exports the current published notices as JSON. Restore validates the entire file and inserts all projects atomically, each with a new ID and revision 1. Existing projects stay intact. Restore accepts up to 100 projects and 2 MiB per request. Split larger exports into documents with the same format identifier and a subset of projects. The export contains notice configuration only. Credentials, receipts, governance settings, history, and drafts require an operator-managed database backup for disaster recovery.

The admin audit endpoint records authenticated workspace and project mutation attempts, including actor credential or account identifier, method, route, timestamp and HTTP result. Query `GET /api/workspace/audit?before=<seq>` for pages of 100 newest first. It excludes request bodies and bearer keys. Identity-provider logins and passkey ceremonies have separate authentication paths. Workspace deletion erases its records. The server records an attempt before mutation. A pending result indicates an interrupted request or an unavailable outcome write.

## Trusted SSO gateway

ConsentUI accepts delegated sessions from an operator-controlled gateway that authenticates users with an OIDC or SAML identity provider. The gateway performs protocol validation, including the configured issuer and audience, and maps a verified immutable subject to a unique issuer-qualified principal. Configure the same 64-lowercase-hex random `SSO_GATEWAY_SECRET` in the gateway and the ConsentUI server. Use HTTPS. Generate this secret independently of signing and workspace keys. Keep it exclusively on the two servers.

1. The workspace owner grants access to the exact gateway subject and chooses a role.
2. After authenticating the user, the gateway calls `POST /api/auth/gateway` with the shared secret as a bearer token and JSON containing `workspace` and `subject`.
3. ConsentUI issues a 15-minute workspace bearer credential only for an existing matching grant. The gateway can use it server-side to call the workspace API on the user's behalf.
4. Delete the subject's grant to invalidate its outstanding sessions. Expiry is checked on every request. The gateway must enforce upstream logout and stop renewing sessions after access ends.

Only a trusted gateway may assert a subject. A single gateway secret can impersonate any provisioned gateway identity on this installation. Direct browser headers, raw OIDC tokens and SAML assertions are outside this back-channel contract.
