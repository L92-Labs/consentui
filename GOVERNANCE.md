# Workspace access

Owners manage the team in **Workspace access**. Give each teammate a separate label and choose Viewer or Editor. Share the generated key privately. The teammate signs in with the workspace key field. The key grants access for seven days from creation. Issue a new invitation to extend access. **Revoke access** immediately rejects future requests using that key.

| Capability                                                                                 | Viewer | Editor | Owner                         |
| ------------------------------------------------------------------------------------------ | ------ | ------ | ----------------------------- |
| Read workspace overview, project settings, history, drafts, receipts and monitoring status | Yes    | Yes    | Yes                           |
| Create projects, edit drafts and publish revisions                                         |        | Yes    | Yes                           |
| Generate monitoring keys, manage invitations, billing and passkeys                         |        |        | Yes                           |
| Rotate owner recovery key or delete workspace                                              |        |        | Current recovery key required |

Use **Recovery and deletion** to rotate a recovery key. Prepare the replacement and save it privately. Re-enter the current recovery key and activate the replacement within five minutes. Activation atomically invalidates the previous recovery key, all passkeys, sessions, team invitations and pending account challenges. Sign in with the saved replacement. Monitor upload credentials remain valid until you publish a new revision. Republish and replace those credentials if compromised.

Workspace deletion permanently removes projects, drafts, revision history, receipts, monitoring audits, invitations and account credentials. End any active ConsentUI subscription first. A configured billing provider must successfully confirm the workspace is free. The local bootstrap workspace uses the server-configured key and blocks dashboard rotation and deletion.

Apply `server/upgrade-11.sql` after the existing account and monitoring migrations. The SQLite migration is repeatable. Only credential digests are stored. List responses contain member labels, roles, expiration times and public revocation IDs. Save new keys from their creation responses.
