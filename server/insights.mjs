// Owner-only. Keep dimensions independent so sparse combinations never leave SQL.
export async function insightsData(db, owner) {
  const day = 86400000;
  const end = Math.floor(Date.now() / day) * day;
  const { results: history } = await db(
    `SELECT h.project, h.revision,
    json_extract(h.config,'$.brand.layout') AS layout,
    json_extract(h.config,'$.experiment') AS experiment, n.shown, n.answered
    FROM history h JOIN projects p ON h.project=p.id
    LEFT JOIN notice_counts n ON n.project=h.project AND n.revision=h.revision
    WHERE p.owner=? ORDER BY h.project,h.revision DESC`,
    owner,
  ).all();
  const { results: groups } = await db(
    `WITH records AS (
    SELECT r.project, json_extract(payload,'$.revision') AS revision,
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
      COALESCE(SUM(accepted),0) AS accepted,COALESCE(SUM(withdrew),0) AS withdrawals
    FROM records a JOIN json_each(a.buckets) b
    WHERE b.value IS NOT NULL
    GROUP BY a.project,a.revision,b.key,b.value
    ORDER BY total DESC`,
    owner,
    end - 29 * day,
    end + day,
  ).all();
  return { history, groups };
}
