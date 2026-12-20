import { billing } from "./billing.mjs";
const day = 86400000;
const uuid = /^[a-f0-9-]{36}$/;
const tokenKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
const label = (v) =>
  typeof v === "string" &&
  v.trim() &&
  v.length <= 80 &&
  !/[\x00-\x1f\x7f]/.test(v);
const email = (v) =>
  typeof v === "string" &&
  v.length <= 254 &&
  /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(v);
function mailEnabled(env) {
  try {
    const url = new URL(env.AGENCY_MAIL_URL),
      site = new URL(env.PUBLIC_URL);
    return (
      !!env.AGENCY_MAIL_TOKEN &&
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      site.origin === env.PUBLIC_URL &&
      site.protocol === "https:"
    );
  } catch {
    return false;
  }
}
async function send(env, to, subject, text, id) {
  if (!mailEnabled(env)) return "disabled";
  try {
    const res = await (env.agencyMailFetch || fetch)(env.AGENCY_MAIL_URL, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: "Bearer " + env.AGENCY_MAIL_TOKEN,
        "Content-Type": "application/json",
        "Idempotency-Key": id,
      },
      body: JSON.stringify({ to, subject, text }),
    });
    return res.ok ? "accepted" : "failed";
  } catch {
    return "failed";
  }
}
async function entitled(env, issuer, origin) {
  return (
    !env.POLAR_AGENCY_PRODUCT_ID ||
    (await billing(env, issuer, false, env.PUBLIC_URL || origin)).portfolio
  );
}
// Bind the original grant, so reconnecting an account cannot revive old links.
const scope = `(p.owner=l.issuer OR EXISTS(SELECT 1 FROM enterprise_grants g WHERE g.id=l.grant_id AND g.owner=p.owner AND g.kind='account' AND g.principal=l.issuer AND g.role='editor'))`;
const review = `a.review_id=l.review_id AND a.revision=p.revision AND c.approvals=1`;
const joins = `JOIN projects p ON p.id=l.project LEFT JOIN proposals a ON a.project=p.id LEFT JOIN project_controls c ON c.project=p.id`;
async function aggregate(db, where, args, now) {
  const start = (Math.floor(now / day) - 29) * day;
  const row = await db(
    `SELECT l.brand,l.client,l.color,l.kind,l.expires,l.recipient,
 json_extract(p.config,'$.name') AS name,json_extract(p.config,'$.origin') AS origin,
 p.revision,count(r.seq) AS total,coalesce(sum(CASE WHEN json_extract(r.payload,'$.choice.analytics')
 OR json_extract(r.payload,'$.choice.preferences') OR json_extract(r.payload,'$.choice.marketing')
 OR json_extract(r.payload,'$.choice.replay') THEN 1 ELSE 0 END),0) AS granted
 FROM agency_links l JOIN projects p ON p.id=l.project
 LEFT JOIN receipts r ON r.project=p.id AND r.created BETWEEN ? AND ? AND json_extract(r.payload,'$.revision')=p.revision
 WHERE ${where} AND ${scope} GROUP BY l.id`,
    start,
    now,
    ...args,
  ).first();
  return row && { ...row, start, now };
}
export async function portal({ req, body, db, digest, check, reply, path }) {
  check(req.method === "POST", 405);
  const { token, review_id } = await body(req);
  check(typeof token === "string" && /^[a-f0-9]{64}$/.test(token), 404);
  const hash = await digest(token),
    now = Date.now();
  if (path === "/api/portal/approve") {
    check(typeof review_id === "string" && uuid.test(review_id));
    // This is a receipt of client consent. Only enterprise() can publish a proposal.
    check(
      await db(
        `UPDATE agency_links SET used=? WHERE token_hash=? AND kind='review' AND review_id=? AND used IS NULL AND expires>?
 AND id IN (SELECT l.id FROM agency_links l ${joins} WHERE l.token_hash=? AND ${scope} AND ${review}) RETURNING id`,
        now,
        hash,
        review_id,
        now,
        hash,
      ).first(),
      409,
    );
    return reply({ approved: true });
  }
  const info = await db(
    `SELECT l.kind,l.brand,l.client,l.color,l.expires,l.review_id,a.config,a.revision
 FROM agency_links l ${joins} WHERE l.kind='review' AND l.token_hash=? AND l.used IS NULL AND l.expires>? AND ${scope} AND ${review}`,
    hash,
    now,
  ).first();
  if (info) return reply({ ...info, config: JSON.parse(info.config) });
  const report = await aggregate(
    db,
    "l.kind='report' AND l.token_hash=? AND l.expires>?",
    [hash, now],
    now,
  );
  check(report, 404);
  delete report.recipient;
  return reply(report);
}

export async function agency(ctx, personal) {
  const { req, env, path, method, db, body, check, reply, digest } = ctx;
  check(personal && !req.headers.get("X-ConsentUI-Workspace"), 403);
  const issuer = personal.id;
  if (path === "/api/agency/invitation") {
    check(method === "POST", 405);
    const { token, accept } = await body(req);
    check(typeof token === "string" && /^[a-f0-9]{64}$/.test(token), 404);
    const hash = await digest(token);
    const match =
      "kind='invite' AND token_hash=? AND issuer<>? AND used IS NULL AND expires>?";
    if (accept === true) {
      const now = Date.now();
      check(
        await db(
          `UPDATE agency_links SET used=?,accepted_by=? WHERE ${match}
 AND NOT EXISTS(SELECT 1 FROM enterprise_grants WHERE owner=? AND principal=agency_links.issuer AND kind='account') RETURNING id`,
          now,
          issuer,
          hash,
          issuer,
          now,
          issuer,
        ).first(),
        409,
      );
      return reply({ accepted: true }, 201);
    }
    const invite = await db(
      `SELECT brand,client,issuer,role,expires FROM agency_links WHERE ${match}`,
      hash,
      issuer,
      Date.now(),
    ).first();
    check(invite, 404);
    return reply(invite);
  }
  const remove = /^\/api\/agency\/([a-f0-9-]{36})$/.exec(path);
  if (remove) {
    check(method === "DELETE", 405);
    check(
      await db(
        "DELETE FROM agency_links WHERE issuer=? AND id=? AND accepted_by IS NULL RETURNING id",
        issuer,
        remove[1],
      ).first(),
      404,
    );
    return reply({ ok: true });
  }
  check(path === "/api/agency" || path === "/api/agency/drafts", 404);
  if (path === "/api/agency" && method === "GET") {
    const { results } = await db(
      "SELECT id,project,kind,client,brand,role,expires,used,review_id,recipient,due,delivery,interval_days FROM agency_links WHERE issuer=? ORDER BY created DESC",
      issuer,
    ).all();
    return reply({ links: results, mail: mailEnabled(env) });
  }
  check(method === "POST", 405);
  check(await entitled(env, issuer, new URL(req.url).origin), 403);
  const data = await body(req);
  if (path.endsWith("/drafts")) return bulk(ctx, issuer, data);
  const { kind, project, brand, client, color, recipient, intervalDays, role } =
    data;
  check(
    ["report", "review", "invite", "schedule"].includes(kind) &&
      label(brand) &&
      label(client) &&
      typeof color === "string" &&
      /^#[0-9a-f]{6}$/i.test(color),
  );
  const schedule = kind === "schedule",
    invite = kind === "invite";
  check(recipient === undefined || typeof recipient === "string");
  if (schedule) check([7, 30].includes(intervalDays) && email(recipient));
  else check(Number.isInteger(data.days) && data.days >= 1 && data.days <= 30);
  if (recipient) {
    check(email(recipient));
    check(mailEnabled(env), 503);
    const quota = await db(
      "SELECT sent FROM agency_mail_counts WHERE issuer=? AND bucket=?",
      issuer,
      Math.floor(Date.now() / day),
    ).first();
    check(!quota || quota.sent < 25, 429);
  }
  if (invite) check(["viewer", "editor"].includes(role));
  else check(typeof project === "string" && uuid.test(project));
  const id = crypto.randomUUID(),
    token = schedule ? null : tokenKey(),
    now = Date.now(),
    expires = schedule ? null : now + data.days * day;
  const result = await db(
    `INSERT INTO agency_links(id,issuer,kind,token_hash,brand,client,color,role,expires,recipient,interval_days,due,created,project,grant_id,review_id)
 SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,p.id,g.id,CASE WHEN ?='review' THEN a.review_id END
 FROM workspaces w LEFT JOIN projects p ON p.id=? LEFT JOIN enterprise_grants g ON g.owner=p.owner AND g.kind='account' AND g.principal=w.id AND g.role='editor'
 LEFT JOIN proposals a ON a.project=p.id LEFT JOIN project_controls c ON c.project=p.id
 WHERE w.id=? AND (?='invite' OR p.owner=w.id OR g.id IS NOT NULL)
 AND (?<>'review' OR (c.approvals=1 AND a.revision=p.revision)) RETURNING id,review_id`,
    id,
    issuer,
    kind,
    token ? await digest(token) : null,
    brand.trim(),
    client.trim(),
    color,
    invite ? role : null,
    expires,
    recipient || null,
    schedule ? intervalDays : null,
    schedule ? now + intervalDays * day : null,
    now,
    kind,
    invite ? null : project,
    issuer,
    kind,
    kind,
  ).first();
  check(result, 409);
  const link = schedule
    ? null
    : (invite ? "/#invite=" : "/portal.html#") + token;
  let delivery = null;
  if (recipient && !schedule) {
    delivery = await send(
      env,
      recipient,
      {
        invite: "ConsentUI workspace invitation",
        report: "ConsentUI private report",
        review: "ConsentUI proposal review",
      }[kind],
      `${brand} · ${client}\n\n${env.PUBLIC_URL}${link}\n\nPrivate link expires ${new Date(expires).toISOString()}. Verify the sender before proceeding.`,
      id,
    );
    await db(
      "UPDATE agency_links SET delivery=? WHERE id=?",
      delivery,
      id,
    ).run();
  }
  return reply({ ...result, link, expires, delivery }, 201);
}
async function bulk({ db, reply, check }, issuer, { sites, theme, position }) {
  check(
    Array.isArray(sites) &&
      sites.length > 0 &&
      sites.length <= 25 &&
      new Set(sites.map((s) => s?.id)).size === sites.length &&
      sites.every(
        (s) =>
          typeof s?.id === "string" &&
          uuid.test(s.id) &&
          Number.isSafeInteger(s.revision),
      ),
  );
  check(
    ["light", "dark", "auto"].includes(theme) &&
      ["left", "right", "center"].includes(position),
  );
  // One set-based write. A single stale, inaccessible or occupied draft cancels the set.
  const rows = await db(
    `WITH candidates AS MATERIALIZED (
 SELECT p.id,p.revision,p.config FROM projects p JOIN json_each(?) s ON p.id=json_extract(s.value,'$.id')
 WHERE p.revision=json_extract(s.value,'$.revision') AND (p.owner=? OR EXISTS(SELECT 1 FROM enterprise_grants g
 WHERE g.owner=p.owner AND g.kind='account' AND g.principal=? AND g.role='editor'))
 AND NOT EXISTS(SELECT 1 FROM drafts WHERE project=p.id))
 INSERT INTO drafts(project,revision,config,updated) SELECT id,revision,json_set(config,'$.theme',?,'$.position',?),?
 FROM candidates WHERE (SELECT count(*) FROM candidates)=? RETURNING project`,
    JSON.stringify(sites),
    issuer,
    issuer,
    theme,
    position,
    Date.now(),
    sites.length,
  ).all();
  check(rows.results.length === sites.length, 409);
  return reply({ created: sites.length }, 201);
}

export async function deliverAgency(env, now = Date.now()) {
  if (!mailEnabled(env)) return;
  const db = (q, ...args) => env.DB.prepare(q).bind(...args);
  const { results } = await db(
    "SELECT id,issuer,due,interval_days FROM agency_links WHERE due<=? ORDER BY due LIMIT 8",
    now,
  ).all();
  for (const item of results) {
    const next = now + item.interval_days * day;
    if (
      !(await db(
        "UPDATE agency_links SET due=?,delivery='pending' WHERE id=? AND due=? RETURNING id",
        next,
        item.id,
        item.due,
      ).first())
    )
      continue;
    let status = "failed";
    try {
      if (await entitled(env, item.issuer, env.PUBLIC_URL)) {
        const r = await aggregate(
          db,
          "l.kind='schedule' AND l.id=?",
          [item.id],
          now,
        );
        if (r)
          status = await send(
            env,
            r.recipient,
            "ConsentUI scheduled report",
            `${r.brand} · ${r.client}\n${r.name} · ${r.origin} · revision ${r.revision}\n${new Date(r.start).toISOString()} to ${new Date(now).toISOString()}\n${r.total} decisions · ${r.granted} opted in · ${r.total - r.granted} refused all`,
            item.id + "-" + item.due,
          );
      } else status = "paused";
    } catch {}
    await db(
      "UPDATE agency_links SET delivery=? WHERE id=? AND due=?",
      status,
      item.id,
      next,
    ).run();
  }
}
