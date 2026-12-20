// Existing installations can use the dashboard without installing limits.
export async function operationsData(db, owner) {
  const installed = await db(
    "SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=? AND tbl_name='projects'",
    "enforce_project_limit",
  ).first();
  const limit = installed
    ? "(SELECT project_limit FROM workspace_limits WHERE owner=w.id)"
    : "NULL";
  return db(
    `SELECT ${limit} AS projectLimit,
       (SELECT count(*) FROM projects WHERE owner=w.id) AS projects,
       (SELECT count(*) FROM passkeys WHERE owner=w.id) AS passkeys,
       (SELECT count(*) FROM enterprise_grants WHERE owner=w.id) AS grants,
       (SELECT count(*) FROM receipts WHERE project IN
         (SELECT id FROM projects WHERE owner=w.id)) AS receipts,
       (SELECT count(*) FROM audits WHERE project IN
         (SELECT id FROM projects WHERE owner=w.id)) AS audits
     FROM workspaces w WHERE w.id=?`,
    owner,
  ).first();
}
