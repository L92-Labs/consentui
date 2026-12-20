// One statement keeps grant selection and client totals in the same snapshot.
// Never include raw receipts, draft content, billing state or account keys.
export async function portfolio(db, account, now = Date.now()) {
  const day = 86400000,
    start = (Math.floor(now / day) - 29) * day;
  const { results } = await db(
    `WITH accessible(id,label,role) AS (
   SELECT id,'Personal workspace','owner' FROM workspaces WHERE id=?
   UNION ALL
   SELECT owner,label,role FROM enterprise_grants WHERE kind='account' AND principal=?
 )
 SELECT w.id AS workspace,w.label,w.role,p.id,p.revision,
   json_extract(p.config,'$.name') AS name,json_extract(p.config,'$.origin') AS origin,
   json_extract(p.config,'$.environment') AS environment,
   COUNT(r.seq) AS total,
   SUM(CASE WHEN json_extract(r.payload,'$.choice.analytics') OR json_extract(r.payload,'$.choice.preferences')
     OR json_extract(r.payload,'$.choice.marketing') OR json_extract(r.payload,'$.choice.replay') THEN 1 ELSE 0 END) AS granted,
   (SELECT json_object('created',a.created,'state',json_extract(a.report,'$.state'),
      'flagged',EXISTS(SELECT 1 FROM json_each(a.report,'$.checks') c WHERE json_array_length(c.value,'$.violations')>0))
     FROM audits a WHERE a.project=p.id AND a.revision=p.revision ORDER BY a.seq DESC LIMIT 1) AS audit
 FROM accessible w LEFT JOIN projects p ON p.owner=w.id
 LEFT JOIN receipts r ON r.project=p.id AND r.created>=? AND r.created<=? AND json_extract(r.payload,'$.revision')=p.revision
 GROUP BY w.id,p.id ORDER BY w.role='owner' DESC,w.label,w.id,name`,
    account,
    account,
    start,
    now,
  ).all();
  const groups = new Map();
  for (const { workspace, label, role, audit, ...site } of results) {
    if (!groups.has(workspace))
      groups.set(workspace, { id: workspace, label, role, sites: [] });
    if (site.id) {
      const check = audit ? JSON.parse(audit) : null;
      if (check?.flagged) check.state = "review";
      groups.get(workspace).sites.push({ ...site, audit: check });
    }
  }
  return { start, now, workspaces: [...groups.values()] };
}
