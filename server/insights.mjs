// Owner-only. Keep dimensions independent so sparse combinations never leave SQL.
export async function insightsData(db, owner) {
  const day = 86400000;
  const end = Math.floor(Date.now() / day) * day;
  // Read historical databases during rolling upgrades without inventing dates.
  const { results: tables } = await db(
    "SELECT name FROM sqlite_master WHERE type=? AND name IN ('variant_counts','revision_dates')",
    "table",
  ).all();
  const metrics = tables.length === 2;
  const { results: history } = await db(
    `SELECT h.project, h.revision,
    json_extract(h.config,'$.brand.layout') AS layout,
    json_extract(h.config,'$.experiment') AS experiment, n.shown, n.answered
    ${
      metrics
        ? `, (SELECT published FROM revision_dates d
                      WHERE d.project=h.project AND d.revision=h.revision) AS published,
       (SELECT json_group_array(json_object('variant',v.variant,'shown',v.shown,
        'answered',v.answered,'granted',v.granted,'refused',v.refused))
        FROM variant_counts v WHERE v.project=h.project AND v.revision=h.revision) AS variants`
        : ""
    }
    FROM history h JOIN projects p ON h.project=p.id
    LEFT JOIN notice_counts n ON n.project=h.project AND n.revision=h.revision
    WHERE p.owner=? ORDER BY h.project,h.revision DESC`,
    owner,
  ).all();
  if (metrics)
    for (const row of history) row.variants = JSON.parse(row.variants);
  const { results: groups } = await db(
    `WITH records AS (
    SELECT CASE WHEN r.created>=? AND r.created<? THEN 1
      WHEN r.created>=? AND r.created<? THEN 2 END AS period,
      r.project, json_extract(payload,'$.revision') AS revision,
      json_object('day',strftime('%Y-%m-%d',r.created/1000,'unixepoch'),
        'Language',json_extract(payload,'$.locale'),
        'Device',json_extract(payload,'$.device'),
        'Country',json_extract(payload,'$.market'),
        'Design',json_extract(payload,'$.variant')) AS buckets,
      (json_extract(payload,'$.choice.analytics') OR json_extract(payload,'$.choice.replay')
        OR json_extract(payload,'$.choice.preferences') OR json_extract(payload,'$.choice.marketing')) AS granted,
      json_extract(payload,'$.outcome')='Accepted' AS accepted,
      json_extract(payload,'$.withdrew') AS withdrew
    FROM receipts r JOIN projects p ON r.project=p.id
    WHERE p.owner=? AND r.created>=? AND r.created<?)
    SELECT a.project,a.revision,b.key AS dimension,b.value AS label,
      COUNT(*) AS total, COALESCE(SUM(granted),0) AS granted,
      COALESCE(SUM(accepted),0) AS accepted,COALESCE(SUM(withdrew),0) AS withdrawals,
      CASE WHEN b.key IN ('Language','Device','Country') AND
          count(*) FILTER (WHERE period=1)>=10 AND count(*) FILTER (WHERE period=2)>=10
        THEN json_object(
          'recent',count(*) FILTER (WHERE period=1),'prior',count(*) FILTER (WHERE period=2),
          'recentGrants',count(*) FILTER (WHERE period=1 AND granted),
          'priorGrants',count(*) FILTER (WHERE period=2 AND granted)
        ) END AS weeks
    FROM records a JOIN json_each(a.buckets) b
    WHERE b.value IS NOT NULL
    GROUP BY a.project,a.revision,b.key,b.value
    ORDER BY total DESC`,
    end - 7 * day,
    end,
    end - 14 * day,
    end - 7 * day,
    owner,
    end - 29 * day,
    end + day,
  ).all();
  for (const row of groups) {
    if (row.weeks) row.weeks = JSON.parse(row.weeks);
    else delete row.weeks;
  }
  return { history, groups };
}
