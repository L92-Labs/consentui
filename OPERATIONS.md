# Workspace operations

Open **Overview → Workspace usage and handoff** as the personal owner. The plan comes from the signed-in dashboard. Reopen the panel to refresh counts. Receipts and audits include retained rows across revisions, including repeat decisions. Access grants count account, gateway and API grants, excluding temporary invitations. The limits below are independent of the plan.

## First installation

1. Follow [the operator guide](PLATFORM.md) to initialize the database and distinct workspace and signing keys. Store recovery material offline. Test owner access in a separate browser session. Register a passkey on the final HTTPS host.
2. Publish a staging notice for the exact origin. Review purposes, vendors, links and regional rules. Install its snippet with optional tags disabled until consent.
3. Test denial, partial acceptance, full acceptance and withdrawal. Confirm signed decisions in Records and run a browser audit. Review team grants before going live.

## Optional project limits

No migration is required for usage reporting. To enable limits, apply [operations.sql](server/operations.sql) to the serving SQLite or D1 database after the normal schema upgrades. It is safe to reapply. No default cap is installed. For SQLite use `sqlite3 workspace.sqlite < server/operations.sql` with the actual database path. Bind the personal workspace ID from Account workspaces to `:owner`, never a recovery key. Use a trusted database console.

```sql
INSERT INTO workspace_limits (owner, project_limit)
SELECT id, 10 FROM workspaces WHERE id = :owner
ON CONFLICT(owner) DO UPDATE SET project_limit = excluded.project_limit;

SELECT owner, project_limit FROM workspace_limits WHERE owner = :owner;
```

Zero blocks all new projects. Lowering a cap preserves existing projects and edits. To remove the cap, execute `DELETE FROM workspace_limits WHERE owner = :owner`. The trigger checks every insert inside the write transaction, including duplication and multi-project restore. Exceeding capacity aborts the entire insert. Confirm in staging that the last available slot accepts one project and a larger restore leaves the count unchanged. Generic write errors may indicate a capacity conflict. Refresh usage before retrying.

## Client handoff and recovery drill

- For continuing collaboration, review **Team and account settings** and use the least privileged existing grant appropriate for the work. Account access can cover the entire workspace. Review existing grants separately after handoff.
- For independent ownership, have the client create their own workspace. Select one project under **Export a client notice**. Inspect the downloaded JSON for other client references, links and branding. Send it privately and confirm the displayed SHA-256 over a separate authenticated channel. Anyone with the file can read the settings. A checksum alone cannot prove authorship.
- For a workspace configuration backup, download **Configuration backup** in team settings. Record the original file digest separately with `sha256sum consentui-workspace.json`. Keep dated, encrypted copies. The importer accepts 1–100 projects and up to 2 MiB per file. Use single-project exports for larger workspaces.
- In an isolated test workspace or the client's own workspace, choose **Verify and import a backup**. Select the file and enter the original digest. Verification checks bytes and basic format locally. Review every listed name and origin. Only **Import as new projects** submits settings for server validation. This creates new IDs at revision 1. Repeating it creates duplicates.
- The dashboard reads back every returned ID and compares its configuration with the file. If validation, normalization or connection issues prevent confirmation, inspect the destination before retrying. Refresh, check the new project IDs and review notices. Recreate approvals and grants as needed. Replace snippets and monitoring configuration, then repeat the consent tests. Keep the original service available until verification passes.
- This process copies published configurations only. It leaves source ownership and access unchanged. It excludes history, drafts, receipts, audits, credentials, controls and grants. For full disaster recovery, retain consistent database snapshots and separately protected signing and recovery keys. Restore to a private instance with outbound integrations disabled. Check readiness, owner access, project counts, history and signature validity on known receipts before cutover.

## Custom domain

Route the chosen DNS hostname to the service and provision TLS. Preserve the database and signing key. Set `PUBLIC_URL` to the exact HTTPS origin without a trailing slash. Confirm `GET /api/health` returns HTTP 200 and `status` equals `ready`. Verify recovery sign-in and enroll a new passkey on the new hostname. Update snippet hosts, site security policies and monitoring endpoints. The notice origin remains the visitor site. Keep old public endpoints serving during migration. Verify new signed receipts and browser audits before retiring them. If checks fail, restore the previous routing, public URL and snippet hosts.
