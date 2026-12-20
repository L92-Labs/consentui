// Agency 1.9: client → brand → site hierarchy, portfolio health, policy inheritance,
// approval replies and reminders, white-label branding and expiring client access.
import {
  entitled,
  label,
  mailEnabled,
  portalDomain,
  send,
  tokenKey,
} from "./agency.mjs";

const day = 86400000;
const uuid = /^[a-f0-9-]{36}$/;
const hex = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const layout = ({ theme, position }) =>
  ["light", "dark", "auto"].includes(theme) &&
  ["left", "right", "center"].includes(position);
// Live access: own site or an account grant to the issuer. Editors only where writes happen.
const access = (role) =>
  `(p.owner=$issuer OR EXISTS(SELECT 1 FROM enterprise_grants g WHERE g.owner=p.owner AND g.kind='account' AND g.principal=$issuer${role ? " AND g.role='editor'" : ""}))`;
const bind = (sql, issuer) => sql.replaceAll("$issuer", "?" + 1);

// One query serves the dashboard and the client view. The folder mapping is rechecked live.
async function health(db, issuer, folder, now) {
  const start = now - 30 * day;
  const { results } = await db(
    `SELECT p.id,json_extract(p.config,'$.name') AS name,json_extract(p.config,'$.origin') AS origin,p.revision,
 b.id AS brand_id,b.name AS brand,f.id AS client_id,f.name AS client,
 (SELECT count(*) FROM receipts r WHERE r.project=p.id AND r.created>=?2 AND json_extract(r.payload,'$.revision')=p.revision) AS total,
 (SELECT count(*) FROM receipts r WHERE r.project=p.id AND r.created>=?2 AND json_extract(r.payload,'$.revision')=p.revision
 AND (json_extract(r.payload,'$.choice.analytics') OR json_extract(r.payload,'$.choice.preferences')
 OR json_extract(r.payload,'$.choice.marketing') OR json_extract(r.payload,'$.choice.replay'))) AS granted,
 EXISTS(SELECT 1 FROM drafts d WHERE d.project=p.id) AS draft,
 EXISTS(SELECT 1 FROM proposals a WHERE a.project=p.id AND a.revision=p.revision) AS pending,
 coalesce((SELECT approvals FROM project_controls c WHERE c.project=p.id),0) AS approvals,
 EXISTS(SELECT 1 FROM audits au WHERE au.project=p.id AND au.revision=p.revision
 AND coalesce(json_extract(au.report,'$.state'),'unavailable')!='pass'
 AND NOT EXISTS(SELECT 1 FROM audits newer WHERE newer.project=au.project AND newer.revision=au.revision
 AND newer.seq>au.seq AND coalesce(json_extract(newer.report,'$.runner'),'')=coalesce(json_extract(au.report,'$.runner'),''))) AS scanIssue,
 (SELECT max(created) FROM audits au WHERE au.project=p.id AND au.revision=p.revision) AS scanned
 FROM agency_brand_sites s JOIN agency_brands b ON b.id=s.brand AND b.issuer=s.issuer
 JOIN agency_folders f ON f.id=b.folder AND f.issuer=s.issuer
 JOIN projects p ON p.id=s.project
 JOIN agency_clients m ON m.issuer=s.issuer AND m.workspace=p.owner AND m.folder=f.id
 WHERE s.issuer=?1 AND (?3 IS NULL OR f.id=?3) AND ${access(false).replaceAll("$issuer", "?1")}
 ORDER BY f.name,b.name,name`,
    issuer,
    start,
    folder ?? null,
  ).all();
  return results.map((s) => {
    const issues = [];
    if (!s.scanned) issues.push("Not scanned at this revision");
    else if (s.scanned < now - 7 * day) issues.push("Scan older than 7 days");
    if (s.scanIssue) issues.push("Monitoring needs review");
    if (s.pending) issues.push("Proposal awaiting approval");
    if (s.draft) issues.push("Unpublished draft");
    if (!s.total) issues.push("No decisions in 30 days");
    const status = !s.scanned
      ? "attention"
      : issues.length
        ? "review"
        : "healthy";
    return {
      ...s,
      draft: !!s.draft,
      pending: !!s.pending,
      approvals: !!s.approvals,
      issues,
      status,
    };
  });
}
function rollup(sites) {
  const groups = {};
  for (const s of sites) {
    const c = (groups[s.client_id] ||= {
      id: s.client_id,
      name: s.client,
      brands: {},
    });
    const b = (c.brands[s.brand_id] ||= {
      id: s.brand_id,
      name: s.brand,
      sites: [],
    });
    b.sites.push(s);
  }
  const count = (list, k) => list.filter((s) => s.status === k).length;
  return Object.values(groups).map((c) => {
    const brands = Object.values(c.brands);
    const all = brands.flatMap((b) => b.sites);
    return {
      id: c.id,
      name: c.name,
      healthy: count(all, "healthy"),
      review: count(all, "review"),
      attention: count(all, "attention"),
      brands: brands.map((b) => ({
        ...b,
        healthy: count(b.sites, "healthy"),
        review: count(b.sites, "review"),
        attention: count(b.sites, "attention"),
      })),
    };
  });
}
async function whitelabel(db, issuer) {
  const row = await db(
    "SELECT name,color,footer,hide_vendor FROM agency_whitelabel WHERE issuer=?",
    issuer,
  ).first();
  return row && { ...row, hide_vendor: !!row.hide_vendor };
}
export async function whitelabelFor(db, issuer) {
  try {
    return await whitelabel(db, issuer);
  } catch {
    return null;
  }
}

// Public: POST /api/portal {token, view:"client"}. Read-only, aggregate only.
export async function clientPortal({ db, digest, check, reply }, token) {
  check(typeof token === "string" && /^[a-f0-9]{64}$/.test(token), 404);
  const now = Date.now();
  const grant = await db(
    "UPDATE agency_access SET last_used=? WHERE token_hash=? AND expires>? RETURNING issuer,folder,label,expires",
    now,
    await digest(token),
    now,
  ).first();
  check(grant, 404);
  const sites = (await health(db, grant.issuer, grant.folder, now)).map(
    ({ id, origin, ...s }) => ({ ...s, origin }),
  );
  return reply({
    view: "client",
    label: grant.label,
    expires: grant.expires,
    now,
    clients: rollup(sites),
    whitelabel: await whitelabel(db, grant.issuer),
  });
}

// Authenticated: /api/agency/v19/*
export async function agency19(ctx, issuer) {
  const { req, env, method, path, db, body, check, reply, digest } = ctx;
  const route = path.slice("/api/agency/v19".length);
  const now = Date.now();
  if (method === "GET") {
    check(route === "" || route === "/", 404);
    const sites = await health(db, issuer, null, now);
    const list = async (sql, ...args) =>
      (await db(sql, issuer, ...args).all()).results;
    const [brands, clientAccess, approvals, unassigned] = await Promise.all([
      list(
        "SELECT id,folder,name,theme,position FROM agency_brands WHERE issuer=? ORDER BY name",
      ),
      list(
        "SELECT id,folder,label,host,expires,created,last_used FROM agency_access WHERE issuer=? ORDER BY created DESC",
      ),
      list(
        `SELECT l.id,l.project,l.client,l.recipient,l.expires,l.used,l.review_id,json_extract(p.config,'$.name') AS site,
 (SELECT count(*) FROM agency_feedback f WHERE f.link=l.id AND f.section<>'Sign-off') AS comments,
 r.every_days,r.due AS remind_due,r.sent AS reminders,
 CASE WHEN l.used IS NOT NULL THEN 'approved' WHEN l.expires<=?2 THEN 'expired'
 WHEN NOT EXISTS(SELECT 1 FROM proposals a WHERE a.project=l.project AND a.review_id=l.review_id AND a.revision=p.revision) THEN 'superseded'
 ELSE 'pending' END AS status
 FROM agency_links l JOIN projects p ON p.id=l.project LEFT JOIN agency_reminders r ON r.link=l.id
 WHERE l.issuer=?1 AND l.kind='review' ORDER BY l.created DESC LIMIT 100`,
        now,
      ),
      list(
        bind(
          `SELECT p.id,json_extract(p.config,'$.name') AS name,m.folder FROM projects p
 JOIN agency_clients m ON m.issuer=$issuer AND m.workspace=p.owner
 WHERE ${access(false)} AND NOT EXISTS(SELECT 1 FROM agency_brand_sites s WHERE s.issuer=$issuer AND s.project=p.id)
 ORDER BY name LIMIT 500`,
        ),
      ),
    ]);
    return reply({
      clients: rollup(sites),
      sites,
      brands,
      access: clientAccess,
      approvals,
      unassigned,
      whitelabel: await whitelabel(db, issuer),
      domain: await portalDomain(db, env, issuer),
      mail: mailEnabled(env),
      now,
    });
  }
  const removal = /^\/(brands|access|reminders)\/([a-f0-9-]{36})$/.exec(route);
  if (method === "DELETE") {
    check(removal || route === "/whitelabel", 404);
    const table = removal
      ? {
          brands: ["agency_brands", "id"],
          access: ["agency_access", "id"],
          reminders: ["agency_reminders", "link"],
        }[removal[1]]
      : ["agency_whitelabel", "issuer"];
    const row = removal
      ? await db(
          `DELETE FROM ${table[0]} WHERE issuer=? AND ${table[1]}=? RETURNING issuer`,
          issuer,
          removal[2],
        ).first()
      : await db(
          "DELETE FROM agency_whitelabel WHERE issuer=? RETURNING issuer",
          issuer,
        ).first();
    check(row, 404);
    return reply({ ok: true });
  }
  check(method === "POST", 405);
  check(await entitled(env, issuer, new URL(req.url).origin), 403);
  const data = await body(req);
  if (route === "/brands") {
    const { folder, name } = data;
    check(typeof folder === "string" && uuid.test(folder) && label(name));
    const policy =
      data.theme === undefined && data.position === undefined
        ? null
        : (check(layout(data)), data);
    const row = await db(
      `INSERT OR IGNORE INTO agency_brands(id,issuer,folder,name,theme,position,created)
 SELECT ?,f.issuer,f.id,?,?,?,? FROM agency_folders f WHERE f.issuer=? AND f.id=? RETURNING id`,
      crypto.randomUUID(),
      name.trim(),
      policy?.theme ?? null,
      policy?.position ?? null,
      now,
      issuer,
      folder,
    ).first();
    check(row, 409);
    return reply(row, 201);
  }
  if (route === "/policy") {
    check(typeof data.brand === "string" && uuid.test(data.brand) && layout(data));
    check(
      await db(
        "UPDATE agency_brands SET theme=?,position=? WHERE issuer=? AND id=? RETURNING id",
        data.theme,
        data.position,
        issuer,
        data.brand,
      ).first(),
      404,
    );
    return reply({ ok: true });
  }
  if (route === "/sites") {
    const { project, brand } = data;
    check(typeof project === "string" && uuid.test(project));
    if (brand === null) {
      await db(
        "DELETE FROM agency_brand_sites WHERE issuer=? AND project=?",
        issuer,
        project,
      ).run();
      return reply({ ok: true });
    }
    check(typeof brand === "string" && uuid.test(brand));
    // A site joins a brand only when its workspace is filed under that brand's client.
    const row = await db(
      bind(
        `INSERT INTO agency_brand_sites(issuer,project,brand,grant_id)
 SELECT $issuer,p.id,b.id,(SELECT g.id FROM enterprise_grants g WHERE g.owner=p.owner AND g.kind='account' AND g.principal=$issuer)
 FROM projects p JOIN agency_brands b ON b.issuer=$issuer AND b.id=?3
 JOIN agency_clients m ON m.issuer=$issuer AND m.workspace=p.owner AND m.folder=b.folder
 WHERE p.id=?2 AND ${access(false)}
 ON CONFLICT(issuer,project) DO UPDATE SET brand=excluded.brand,grant_id=excluded.grant_id RETURNING brand`,
        issuer,
      ),
      issuer,
      project,
      brand,
    ).first();
    check(row, 409);
    return reply(row, 201);
  }
  if (route === "/inherit") {
    check(typeof data.brand === "string" && uuid.test(data.brand));
    const brand = await db(
      "SELECT id,theme,position FROM agency_brands WHERE issuer=? AND id=?",
      issuer,
      data.brand,
    ).first();
    check(brand, 404);
    check(layout(brand), 409);
    // Reuse 1.7 batches: the agency_stage trigger stages drafts and tracks rollback membership.
    const eligible = bind(
      `FROM agency_brand_sites s JOIN projects p ON p.id=s.project
 JOIN agency_brands b ON b.id=s.brand JOIN agency_clients m ON m.issuer=$issuer AND m.workspace=p.owner AND m.folder=b.folder
 WHERE s.issuer=$issuer AND s.brand=?2 AND ${access(true)}`,
    );
    const batch = crypto.randomUUID();
    const row = await db(
      `INSERT INTO agency_batches(id,issuer,created,sites,theme,position)
 SELECT ?3,?1,?4,(SELECT json_group_array(json_object('id',p.id,'revision',p.revision)) ${eligible}
 AND NOT EXISTS(SELECT 1 FROM drafts d WHERE d.project=p.id)),?5,?6
 WHERE EXISTS(SELECT 1 ${eligible} AND NOT EXISTS(SELECT 1 FROM drafts d WHERE d.project=p.id))
 RETURNING json_array_length(sites) AS applied`,
      issuer,
      brand.id,
      batch,
      now,
      brand.theme,
      brand.position,
    ).first();
    const skipped = (
      await db(
        `SELECT p.id,json_extract(p.config,'$.name') AS name ${eligible} AND EXISTS(SELECT 1 FROM drafts d WHERE d.project=p.id AND d.updated<>?3)`,
        issuer,
        brand.id,
        now,
      ).all()
    ).results;
    check(row, 409);
    return reply({ batch, applied: row.applied, skipped }, 201);
  }
  if (route === "/rollback") {
    check(typeof data.project === "string" && uuid.test(data.project));
    // Same eligibility as the 1.7 batch rollback, scoped to one site.
    const row = await db(
      `DELETE FROM drafts WHERE project IN (
 SELECT i.project FROM agency_batch_items i JOIN agency_batches b ON b.id=i.batch
 JOIN projects p ON p.id=i.project JOIN drafts d ON d.project=p.id
 WHERE b.issuer=?1 AND i.project=?2 AND p.revision=d.revision AND d.updated=b.created
 AND NOT EXISTS(SELECT 1 FROM proposals WHERE project=i.project)
 AND (p.owner=b.issuer OR EXISTS(SELECT 1 FROM enterprise_grants g WHERE g.id=i.grant_id
 AND g.kind='account' AND g.owner=p.owner AND g.principal=b.issuer AND g.role='editor')))
 RETURNING project`,
      issuer,
      data.project,
    ).first();
    check(row, 409);
    return reply({ removed: 1 });
  }
  if (route === "/reply") {
    const { link, message } = data;
    check(
      typeof link === "string" &&
        uuid.test(link) &&
        typeof message === "string" &&
        message.trim() &&
        message.length <= 1000 &&
        !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message),
    );
    const row = await db(
      `INSERT INTO agency_feedback(issuer,grant_id,project,link,client,review_id,revision,section,message,created)
 SELECT l.issuer,l.grant_id,l.project,l.id,l.brand,l.review_id,a.revision,'Agency reply',?,?
 FROM agency_links l JOIN projects p ON p.id=l.project
 JOIN proposals a ON a.project=p.id AND a.review_id=l.review_id AND a.revision=p.revision
 WHERE l.issuer=? AND l.id=? AND l.kind='review' AND l.used IS NULL AND l.expires>?
 AND (SELECT count(*) FROM agency_feedback f WHERE f.link=l.id)<50
 RETURNING section,message,created`,
      message.trim(),
      now,
      issuer,
      link,
      now,
    ).first();
    check(row, 409);
    return reply(row, 201);
  }
  if (route === "/reminders") {
    const { link, everyDays } = data;
    check(typeof link === "string" && uuid.test(link) && [2, 3, 7].includes(everyDays));
    check(mailEnabled(env), 503);
    const row = await db(
      `INSERT INTO agency_reminders(link,issuer,every_days,due,sent)
 SELECT l.id,l.issuer,?,?,0 FROM agency_links l
 WHERE l.issuer=? AND l.id=? AND l.kind='review' AND l.recipient IS NOT NULL AND l.used IS NULL AND l.expires>?
 ON CONFLICT(link) DO UPDATE SET every_days=excluded.every_days,due=excluded.due RETURNING link,due`,
      everyDays,
      now + everyDays * day,
      issuer,
      link,
      now,
    ).first();
    check(row, 409);
    return reply(row, 201);
  }
  if (route === "/whitelabel") {
    const { name, color, footer, hideVendor } = data;
    check(
      label(name) &&
        hex(color) &&
        (footer == null || footer === "" || label(footer)) &&
        (hideVendor === undefined || typeof hideVendor === "boolean"),
    );
    await db(
      `INSERT INTO agency_whitelabel(issuer,name,color,footer,hide_vendor) VALUES(?,?,?,?,?)
 ON CONFLICT(issuer) DO UPDATE SET name=excluded.name,color=excluded.color,footer=excluded.footer,hide_vendor=excluded.hide_vendor`,
      issuer,
      name.trim(),
      color,
      footer ? footer.trim() : null,
      hideVendor ? 1 : 0,
    ).run();
    return reply({ ok: true }, 201);
  }
  if (route === "/access") {
    const { folder, days } = data;
    check(
      typeof folder === "string" &&
        uuid.test(folder) &&
        label(data.label) &&
        Number.isInteger(days) &&
        days >= 1 &&
        days <= 90,
    );
    // Custom hosts follow the 1.7 rule: operator-verified mapping and the exact challenge.
    let host = null;
    if (data.host !== undefined) {
      const domain = await portalDomain(db, env, issuer);
      check(domain?.verified && domain.host === data.host, 409);
      host = domain.host;
    }
    const token = tokenKey(),
      expires = now + days * day,
      id = crypto.randomUUID();
    const row = await db(
      `INSERT INTO agency_access(id,issuer,folder,token_hash,label,host,expires,created)
 SELECT ?,f.issuer,f.id,?,?,?,?,? FROM agency_folders f WHERE f.issuer=? AND f.id=? RETURNING id`,
      id,
      await digest(token),
      data.label.trim(),
      host,
      expires,
      now,
      issuer,
      folder,
    ).first();
    check(row, 409);
    return reply(
      {
        id,
        expires,
        link: (host ? "https://" + host : "") + "/portal.html#access=" + token,
      },
      201,
    );
  }
  check(false, 404);
}

// Called from deliverAgency(). Up to eight due reminders per run. No private URL in the text.
export async function remindAgency(env, now = Date.now()) {
  if (!mailEnabled(env)) return;
  const db = (q, ...args) => env.DB.prepare(q).bind(...args);
  const { results } = await db(
    `SELECT r.link,r.issuer,r.due,r.sent,r.every_days,l.recipient,l.brand,l.client,json_extract(p.config,'$.name') AS site
 FROM agency_reminders r JOIN agency_links l ON l.id=r.link JOIN projects p ON p.id=l.project
 JOIN proposals a ON a.project=p.id AND a.review_id=l.review_id AND a.revision=p.revision
 WHERE r.attempts<6 AND r.due<=? AND l.used IS NULL AND l.expires>? AND l.recipient IS NOT NULL ORDER BY r.due LIMIT 8`,
    now,
    now,
  ).all();
  for (const item of results) {
    const next = now + item.every_days * day;
    if (
      !(await db(
        "UPDATE agency_reminders SET due=?,attempts=attempts+1 WHERE link=? AND due=? AND attempts<6 RETURNING attempts",
        next,
        item.link,
        item.due,
      ).first())
    )
      continue;
    if (!(await entitled(env, item.issuer, env.PUBLIC_URL))) continue;
    const delivery=await send(
      env,
      item.recipient,
      "Reminder: ConsentUI proposal awaiting review",
      `${item.brand} · ${item.client}\n${item.site}\n\nA consent configuration proposal is still awaiting your review. Open the private link you received earlier. Contact the sender directly if you no longer have it.`,
      item.link + "-reminder-" + item.sent,
    );
    if(delivery!=="accepted")continue;
    if(item.sent+1>=3)
      await db("DELETE FROM agency_reminders WHERE link=? AND due=?",item.link,next).run();
    else await db("UPDATE agency_reminders SET sent=sent+1 WHERE link=? AND due=?",item.link,next).run();
  }
  // Remove reminders whose link was signed, expired or superseded.
  await db(
    `DELETE FROM agency_reminders WHERE link IN (SELECT r.link FROM agency_reminders r JOIN agency_links l ON l.id=r.link
 WHERE l.used IS NOT NULL OR l.expires<=?)`,
    now,
  ).run();
}
