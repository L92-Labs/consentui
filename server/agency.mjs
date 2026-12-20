import { billing } from "./billing.mjs";
import { agency19, clientPortal, remindAgency, whitelabelFor } from "./agency19.mjs";
const day = 86400000;
const uuid = /^[a-f0-9-]{36}$/;
export const tokenKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
export const label = (v) =>
  typeof v === "string" &&
  v.trim() &&
  v.length <= 80 &&
  !/[\x00-\x1f\x7f]/.test(v);
const email = (v) =>
  typeof v === "string" &&
  v.length <= 254 &&
  /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(v);
export function mailEnabled(env) {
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
export async function send(env, to, subject, text, id) {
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
export async function entitled(env, issuer, origin) {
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
    `SELECT l.issuer,l.brand,l.client,l.color,l.kind,l.expires,l.recipient,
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
  const data = await body(req);
  const { token, review_id, section, message } = data;
  // 1.9 client access shares the allowlisted portal route on verified hosts.
  if (path === "/api/portal" && data.view === "client")
    return clientPortal({ db, digest, check, reply }, token);
  check(typeof token === "string" && /^[a-f0-9]{64}$/.test(token), 404);
  const hash = await digest(token),
    now = Date.now();
  if (path === "/api/portal/feedback") {
    check(typeof review_id === "string" && uuid.test(review_id));
    check(
      [
        "Notice",
        "Purposes",
        "Vendors",
        "Privacy policy",
        "Regional rules",
      ].includes(section),
    );
    check(
      typeof message === "string" &&
        message.trim() &&
        message.length <= 1000 &&
        !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message),
    );
    const entry = await db(
      `INSERT INTO agency_feedback(issuer,grant_id,project,link,client,review_id,revision,section,message,created)
 SELECT l.issuer,l.grant_id,l.project,l.id,l.client,l.review_id,a.revision,?,?,?
 FROM agency_links l ${joins} WHERE l.kind='review' AND l.token_hash=? AND l.used IS NULL
 AND l.expires>? AND l.review_id=? AND ${scope} AND ${review}
 AND (SELECT count(*) FROM agency_feedback f WHERE f.link=l.id)<50
 RETURNING section,message,created`,
      section,
      message.trim(),
      now,
      hash,
      now,
      review_id,
    ).first();
    check(entry, 409);
    return reply(entry, 201);
  }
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
    `SELECT l.issuer,l.kind,l.brand,l.client,l.color,l.expires,l.review_id,a.config,a.revision,
 (SELECT json_group_array(json_object('section',section,'message',message,'created',created))
 FROM (SELECT section,message,created FROM agency_feedback WHERE link=l.id ORDER BY seq)) AS feedback
 FROM agency_links l ${joins} WHERE l.kind='review' AND l.token_hash=? AND l.used IS NULL AND l.expires>? AND ${scope} AND ${review}`,
    hash,
    now,
  ).first();
  if (info) {
    const { issuer, ...rest } = info;
    return reply({
      ...rest,
      whitelabel: await whitelabelFor(db, issuer),
      feedback: JSON.parse(info.feedback),
      config: JSON.parse(info.config),
    });
  }
  const report = await aggregate(
    db,
    "l.kind='report' AND l.token_hash=? AND l.expires>?",
    [hash, now],
    now,
  );
  check(report, 404);
  delete report.recipient;
  const whitelabel = await whitelabelFor(db, report.issuer);
  delete report.issuer;
  return reply({ ...report, whitelabel });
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
  if (path === "/api/agency/v19" || path.startsWith("/api/agency/v19/"))
    return agency19(ctx, issuer);
  if (path !== "/api/agency" && path !== "/api/agency/drafts")
    return tools(ctx, issuer);
  if (path === "/api/agency" && method === "GET") {
    const { results } = await db(
      "SELECT id,project,kind,client,brand,role,expires,used,review_id,recipient,due,delivery,interval_days,attempt FROM agency_links LEFT JOIN agency_delivery ON link=id WHERE issuer=? ORDER BY created DESC",
      issuer,
    ).all();
    return reply({
      links: results,
      mail: mailEnabled(env),
      ...(await library(db, env, issuer)),
    });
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
  const domain =
    data.host === undefined ? null : await portalDomain(db, env, issuer);
  if (data.host !== undefined)
    check(
      !schedule && !invite && domain?.verified && domain.host === data.host,
      409,
    );
  if (schedule)
    check([7, 30, "monthly"].includes(intervalDays) && email(recipient));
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
 AND (? IS NULL OR EXISTS(SELECT 1 FROM agency_domains d WHERE d.issuer=w.id AND d.host=? AND d.challenge=?))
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
    schedule ? (intervalDays === "monthly" ? 0 : intervalDays) : null,
    schedule
      ? nextDue(now, intervalDays === "monthly" ? 0 : intervalDays, now)
      : null,
    now,
    kind,
    invite ? null : project,
    issuer,
    kind,
    domain?.host ?? null,
    domain?.host ?? null,
    domain?.challenge ?? null,
    kind,
  ).first();
  check(result, 409);
  const link = schedule
    ? null
    : (domain ? "https://" + domain.host : "") +
      (invite ? "/#invite=" : "/portal.html#") +
      token;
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
      `${brand} · ${client}\n\n${domain ? "" : env.PUBLIC_URL}${link}\n\nPrivate link expires ${new Date(expires).toISOString()}. Verify the sender before proceeding.`,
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
export async function portalDomain(db, env, issuer) {
  const row = await db(
    "SELECT host,challenge FROM agency_domains WHERE issuer=?",
    issuer,
  ).first();
  if (!row) return null;
  let verified = false;
  // Only the operator may attest a DNS challenge after provisioning TLS and the portal.
  try {
    const trusted = JSON.parse(env.AGENCY_VERIFIED_HOSTS || "{}");
    verified =
      Object.hasOwn(trusted, row.host) && trusted[row.host] === row.challenge;
  } catch {}
  return { ...row, verified };
}

async function library(db, env, issuer) {
  const list = async (sql, ...extra) =>
    (await db(sql, issuer, ...extra).all()).results;
  const [folders, clients, kits, batches, feedback, domain] = await Promise.all(
    [
      list("SELECT id,name FROM agency_folders WHERE issuer=? ORDER BY name"),
      list("SELECT workspace,folder FROM agency_clients WHERE issuer=?"),
      list(
        "SELECT id,name,brand,color,theme,position FROM agency_kits WHERE issuer=? ORDER BY name",
      ),
      list(`SELECT b.id,b.created,b.theme,b.position,json_array_length(b.sites) AS total,
      count(i.project) AS remaining,group_concat(json_extract(p.config,'$.name'),', ') AS names
      FROM agency_batches b JOIN agency_batch_items i ON i.batch=b.id JOIN projects p ON p.id=i.project
      WHERE b.issuer=? AND (p.owner=b.issuer OR EXISTS(SELECT 1 FROM enterprise_grants g
      WHERE g.id=i.grant_id AND g.kind='account' AND g.owner=p.owner AND g.principal=b.issuer AND g.role='editor'))
      GROUP BY b.id ORDER BY b.created DESC`),
      list(
        `SELECT f.project,f.client,f.review_id,f.revision,f.section,f.message,f.created,
      json_extract(p.config,'$.name') AS site, a.review_id IS NOT NULL AS current
      FROM agency_feedback f JOIN projects p ON p.id=f.project
      LEFT JOIN proposals a ON a.project=f.project AND a.review_id=f.review_id AND a.revision=p.revision
      WHERE p.owner=? OR (f.issuer=? AND EXISTS (SELECT 1 FROM enterprise_grants g
      WHERE g.id=f.grant_id AND g.owner=p.owner AND g.kind='account' AND g.principal=f.issuer AND g.role='editor'))
      ORDER BY f.seq DESC LIMIT 100`,
        issuer,
      ),
      portalDomain(db, env, issuer),
    ],
  );
  return { folders, clients, kits, batches, feedback, domain };
}

const layout = ({ theme, position }) =>
  ["light", "dark", "auto"].includes(theme) &&
  ["left", "right", "center"].includes(position);
function validHost(host) {
  return (
    typeof host === "string" &&
    host.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) &&
    !/\.(?:localhost|local|internal|invalid|test|onion)$/.test(host)
  );
}

async function tools(
  { req, env, method, path, db, body, check, reply },
  issuer,
) {
  const route = path.slice("/api/agency/".length);
  const remove = /^(folders|kits)\/([a-f0-9-]{36})$/.exec(route);
  if (method === "DELETE") {
    check(remove || route === "domain", 404);
    const deleted = remove
      ? await db(
          `DELETE FROM ${remove[1] === "folders" ? "agency_folders" : "agency_kits"} WHERE issuer=? AND id=? RETURNING id`,
          issuer,
          remove[2],
        ).first()
      : await db(
          "DELETE FROM agency_domains WHERE issuer=? RETURNING issuer",
          issuer,
        ).first();
    check(deleted, 404);
    return reply({ ok: true });
  }
  check(
    ["folders", "clients", "kits", "domain", "rollback"].includes(route),
    404,
  );
  check(method === "POST", 405);
  check(await entitled(env, issuer, new URL(req.url).origin), 403);
  const data = await body(req);
  const {
    name,
    workspace,
    folder,
    brand,
    color,
    theme,
    position,
    host,
    batch,
  } = data;
  let result;
  if (route === "rollback") {
    check(typeof batch === "string" && uuid.test(batch));
    // Membership disappears on any draft write. Recheck live access and revision at delete time.
    const rows = await db(
      `DELETE FROM drafts WHERE project IN (
      SELECT i.project FROM agency_batch_items i JOIN agency_batches b ON b.id=i.batch
      JOIN projects p ON p.id=i.project JOIN drafts d ON d.project=p.id
      WHERE b.issuer=? AND b.id=? AND p.revision=d.revision AND d.updated=b.created
      AND NOT EXISTS(SELECT 1 FROM proposals WHERE project=i.project)
      AND (p.owner=b.issuer OR EXISTS(SELECT 1 FROM enterprise_grants g WHERE g.id=i.grant_id
      AND g.kind='account' AND g.owner=p.owner AND g.principal=b.issuer AND g.role='editor')))
      RETURNING project`,
      issuer,
      batch,
    ).all();
    check(rows.results.length, 409);
    return reply({ removed: rows.results.length });
  }
  if (route === "domain") {
    check(validHost(host));
    result = await db(
      `INSERT OR IGNORE INTO agency_domains(issuer,host,challenge) VALUES(?,?,?) RETURNING host,challenge`,
      issuer,
      host,
      "consentui-" + tokenKey(),
    ).first();
  }
  if (route === "folders") {
    check(label(name));
    result = await db(
      "INSERT OR IGNORE INTO agency_folders(id,issuer,name) VALUES(?,?,?) RETURNING id",
      crypto.randomUUID(),
      issuer,
      name.trim(),
    ).first();
  }
  if (route === "clients") {
    check(typeof workspace === "string" && uuid.test(workspace));
    if (folder === null) {
      await db(
        "DELETE FROM agency_clients WHERE issuer=? AND workspace=?",
        issuer,
        workspace,
      ).run();
      return reply({ ok: true });
    }
    check(typeof folder === "string" && uuid.test(folder));
    result = await db(
      `INSERT INTO agency_clients(issuer,workspace,grant_id,folder)
      SELECT f.issuer,w.id,g.id,f.id FROM agency_folders f JOIN workspaces w ON w.id=?
      LEFT JOIN enterprise_grants g ON g.owner=w.id AND g.kind='account' AND g.principal=f.issuer
      WHERE f.issuer=? AND f.id=? AND (w.id=f.issuer OR g.id IS NOT NULL)
      ON CONFLICT(issuer,workspace) DO UPDATE SET folder=excluded.folder,grant_id=excluded.grant_id RETURNING folder`,
      workspace,
      issuer,
      folder,
    ).first();
  }
  if (route === "kits") {
    check(
      label(name) &&
        label(brand) &&
        typeof color === "string" &&
        /^#[0-9a-f]{6}$/i.test(color) &&
        layout(data),
    );
    result = await db(
      `INSERT OR IGNORE INTO agency_kits(id,issuer,name,brand,color,theme,position)
      VALUES(?,?,?,?,?,?,?) RETURNING id`,
      crypto.randomUUID(),
      issuer,
      name.trim(),
      brand.trim(),
      color,
      theme,
      position,
    ).first();
  }
  check(result, 409);
  return reply(result, 201);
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
      ) &&
      layout({ theme, position }),
  );
  const targets = JSON.stringify(
    sites.map(({ id, revision }) => ({ id, revision })),
  );
  const batch = crypto.randomUUID();
  const row = await db(
    `INSERT INTO agency_batches(id,issuer,created,sites,theme,position)
    SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM projects p JOIN json_each(?) s ON p.id=json_extract(s.value,'$.id')
    WHERE p.revision=json_extract(s.value,'$.revision') AND (p.owner=? OR EXISTS(SELECT 1 FROM enterprise_grants g
    WHERE g.owner=p.owner AND g.kind='account' AND g.principal=? AND g.role='editor'))
    AND NOT EXISTS(SELECT 1 FROM drafts WHERE project=p.id))=? RETURNING id`,
    batch,
    issuer,
    Date.now(),
    targets,
    theme,
    position,
    targets,
    issuer,
    issuer,
    sites.length,
  ).first();
  check(row, 409);
  return reply({ created: sites.length, batch }, 201);
}

// Zero denotes calendar months. Recover the original UTC day after short months.
function nextDue(anchor, interval, now) {
  if (interval) return now + interval * day;
  const date = new Date(anchor),
    current = new Date(now);
  for (const offset of [0, 1]) {
    const year = current.getUTCFullYear(),
      month = current.getUTCMonth() + offset;
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const next =
      Date.UTC(year, month, Math.min(last, date.getUTCDate())) + (anchor % day);
    if (next > now) return next;
  }
}

export async function deliverAgency(env, now = Date.now()) {
  if (!mailEnabled(env)) return;
  try {
    await deliverReports(env, now);
  } finally {
    // 1.9 reminders. Absent migration or gateway errors never block scheduled reports.
    await remindAgency(env, now).catch(() => {});
  }
}
async function deliverReports(env, now) {
  const db = (q, ...args) => env.DB.prepare(q).bind(...args);
  const { results } = await db(
    `SELECT l.id,l.issuer,l.due,l.interval_days,l.created,coalesce(d.cycle,l.due) AS cycle,coalesce(d.attempt,0) AS attempts
      FROM agency_links l LEFT JOIN agency_delivery d ON d.link=l.id
      WHERE l.kind='schedule' AND l.due<=? ORDER BY l.due LIMIT 8`,
    now,
  ).all();
  for (const item of results) {
    // Lease before I/O. An interrupted run can be reclaimed with the same gateway key.
    const lease = now + 15 * 60000;
    if (
      !(await db(
        "UPDATE agency_links SET due=?,delivery='pending' WHERE id=? AND due=? RETURNING id",
        lease,
        item.id,
        item.due,
      ).first())
    )
      continue;
    let status = "failed";
    try {
      if (item.attempts < 3) {
        if (await entitled(env, item.issuer, env.PUBLIC_URL)) {
          const r = await aggregate(
            db,
            "l.kind='schedule' AND l.id=? AND l.due=?",
            [item.id, lease],
            item.cycle,
          );
          if (r)
            status = await send(
              env,
              r.recipient,
              "ConsentUI scheduled report",
              `${r.brand} · ${r.client}\n${r.name} · ${r.origin} · revision ${r.revision}\n${new Date(r.start).toISOString()} to ${new Date(r.now).toISOString()}\n${r.total} decisions · ${r.granted} opted in · ${r.total - r.granted} refused all`,
              item.id + "-" + item.cycle,
            );
          else status = "paused";
        } else status = "paused";
      }
    } catch {}
    const retry = status === "failed" && item.attempts < 2;
    const next = retry
      ? now + (item.attempts ? day : 3600000)
      : nextDue(item.created, item.interval_days, now);
    await db(
      "UPDATE agency_links SET delivery=?,due=? WHERE id=? AND due=? AND delivery='pending'",
      retry ? "retry" : status,
      next,
      item.id,
      lease,
    ).run();
  }
}
