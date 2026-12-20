const uuid = /^[a-f0-9-]{36}$/;
const keyPattern = /^[a-f0-9]{64}$/;
const scopes = ["config:read", "draft:write", "receipts:read", "proposal"];
const randomKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

function scopedAccess(grant, path, method) {
  const match =
    /^\/api\/projects\/([a-f0-9-]{36})\/(history|draft|receipts|status|proposal)$/.exec(
      path,
    );
  if (!match || grant.project !== match[1]) return false;
  const allowed = JSON.parse(grant.scopes);
  if (match[2] === "proposal") return method==="POST" && allowed.includes("proposal") && allowed.includes("draft:write") && allowed.includes("config:read");
  if (match[2] === "receipts")
    return method === "GET" && allowed.includes("receipts:read");
  if (method === "GET") return allowed.includes("config:read");
  return (
    match[2] === "draft" &&
    ["PUT", "DELETE"].includes(method) &&
    allowed.includes("draft:write")
  );
}

export async function enterpriseAccess(
  { db, req, path, method, token, digest, check },
  personal,
) {
  const selected = req.headers.get("X-ConsentUI-Workspace");
  if (
    personal &&
    (!selected ||
      selected === personal.id ||
      path === "/api/account/workspaces")
  )
    return { id: personal.id, role: "owner", actor: "account:" + personal.id };
  let grant;
  if (personal && selected) {
    grant = await db(
      "SELECT * FROM enterprise_grants WHERE kind='account' AND owner=? AND principal=?",
      selected,
      personal.id,
    ).first();
    check(grant, 403);
  } else if (keyPattern.test(token)) {
    const hash = await digest(token);
    grant = await db(
      "SELECT * FROM enterprise_grants WHERE kind='api' AND principal=?",
      hash,
    ).first();
    if (grant) check(scopedAccess(grant, path, method), 403);
    if (!grant)
      grant = await db(
        "SELECT g.* FROM gateway_sessions s JOIN enterprise_grants g ON s.grant_id=g.id WHERE s.token_hash=? AND s.expires>?",
        hash,
        Date.now(),
      ).first();
    if (!grant)
      grant = await db(
        "SELECT id,owner,role FROM workspace_members WHERE key_hash=? AND expires>?",
        hash,
        Date.now(),
      ).first();
  }
  if (!grant) return null;
  return {
    id: grant.owner,
    role: grant.role,
    actor: (grant.kind || "invite") + ":" + grant.id,
  };
}

// The gateway validates its IdP assertion before this server-to-server exchange.
export async function gatewayExchange({
  db,
  env,
  req,
  body,
  digest,
  check,
  reply,
}) {
  check(req.method === "POST", 405);
  check(keyPattern.test(env.SSO_GATEWAY_SECRET || ""), 503);
  check(
    req.headers.get("authorization") === "Bearer " + env.SSO_GATEWAY_SECRET,
    401,
  );
  const { workspace, subject } = await body(req);
  check(
    typeof subject === "string" &&
      subject.length <= 200 &&
      uuid.test(workspace),
  );
  const key = randomKey(),
    expires = Date.now() + 15 * 60000;
  check(
    await db(
      "INSERT INTO gateway_sessions SELECT ?,id,? FROM enterprise_grants WHERE owner=? AND kind='sso' AND principal=? RETURNING grant_id",
      await digest(key),
      expires,
      workspace,
      subject,
    ).first(),
    403,
  );
  return reply({ key, expires });
}

export async function enterprise(ctx, actor, personal) {
  const { db, path, method, req, body, check, reply, digest, config } = ctx;
  if (!actor) return null;
  const owner = actor.id;
  const admin = () => check(actor.role === "owner", 403);
  const label = (value) => {
    check(typeof value === "string" && value.trim() && value.length <= 80);
    return value.trim();
  };
  if (path === "/api/account/workspaces") {
    check(personal && method === "GET", 403);
    const { results } = await db(
      "SELECT owner AS id,role,label FROM enterprise_grants WHERE kind='account' AND principal=? ORDER BY label",
      personal.id,
    ).all();
    return reply([
      { id: personal.id, role: "owner", label: "Personal workspace" },
      ...results,
    ]);
  }
  if (path === "/api/workspace/grants") {
    admin();
    if (method === "GET")
      return reply(
        (
          await db(
            "SELECT id,kind,label,role,project,scopes FROM enterprise_grants WHERE owner=? ORDER BY rowid DESC",
            owner,
          ).all()
        ).results.map((g) => ({ ...g, scopes: JSON.parse(g.scopes) })),
      );
    check(method === "POST", 405);
    const data = await body(req),
      id = crypto.randomUUID(),
      name = label(data.label);
    const kind = data.kind,
      role = kind === "api" ? "editor" : data.role;
    check(
      ["api", "account", "sso"].includes(kind) &&
        ["editor", "viewer"].includes(role),
    );
    let principal = data.principal,
      project = null,
      permissions = [],
      key;
    if (kind === "api") {
      project = data.project;
      check(
        uuid.test(project) &&
          (await db(
            "SELECT id FROM projects WHERE id=? AND owner=?",
            project,
            owner,
          ).first()),
        404,
      );
      permissions = data.scopes;
      check(
        Array.isArray(permissions) &&
          permissions.length > 0 &&
          permissions.length <= scopes.length &&
          permissions.every((s) => scopes.includes(s)) && (!permissions.includes("proposal") || (permissions.includes("config:read") && permissions.includes("draft:write"))),
      );
      key = randomKey();
      principal = await digest(key);
    } else {
      check(
        typeof principal === "string" &&
          principal.trim() === principal &&
          principal.length > 0 &&
          principal.length <= 200,
      );
      if (kind === "account")
        check(
          principal !== owner &&
            uuid.test(principal) &&
            (await db(
              "SELECT id FROM workspaces WHERE id=?",
              principal,
            ).first()),
          404,
        );
    }
    check(
      await db(
        "INSERT OR IGNORE INTO enterprise_grants VALUES(?,?,?,?,?,?,?,?) RETURNING id",
        id,
        owner,
        kind,
        name,
        principal,
        role,
        project,
        JSON.stringify(permissions),
      ).first(),
      409,
    );
    return reply({ id, key }, 201);
  }
  const grantId = /^\/api\/workspace\/grants\/([a-f0-9-]{36})$/.exec(path);
  if (grantId) {
    admin();
    check(method === "DELETE", 405);
    check(
      await db(
        "DELETE FROM enterprise_grants WHERE owner=? AND id=? RETURNING id",
        owner,
        grantId[1],
      ).first(),
      404,
    );
    return reply({ ok: true });
  }
  if (path === "/api/workspace/audit") {
    admin();
    check(method === "GET", 405);
    const before = Number(
      new URL(req.url).searchParams.get("before") || Number.MAX_SAFE_INTEGER,
    );
    check(Number.isSafeInteger(before));
    return reply(
      (
        await db(
          "SELECT seq,actor,action,created,status FROM admin_events WHERE owner=? AND seq<? ORDER BY seq DESC LIMIT 100",
          owner,
          before,
        ).all()
      ).results,
    );
  }
  if (path === "/api/workspace/organization") {
    admin();
    if (method === "GET") {
      const membership = await db(
        "SELECT organization FROM organization_links WHERE workspace=?",
        owner,
      ).first();
      return reply({
        organization: membership?.organization || owner,
        workspaces: (
          await db(
            "SELECT workspace,label FROM organization_links WHERE organization=?",
            membership?.organization || owner,
          ).all()
        ).results,
      });
    }
    const data = await body(req);
    if (method === "DELETE") {
      check(
        await db(
          "DELETE FROM organization_links WHERE workspace=? AND (organization=? OR workspace=?) RETURNING workspace",
          data.workspace,
          owner,
          owner,
        ).first(),
        404,
      );
    } else {
      check(method === "POST", 405);
      check(keyPattern.test(data.recovery));
      const name = label(data.label);
      check(
        await db(
          `INSERT OR IGNORE INTO organization_links SELECT id,?,? FROM workspaces WHERE key_hash=? AND id<>?
        AND NOT EXISTS(SELECT 1 FROM organization_links WHERE workspace=? OR organization=workspaces.id) RETURNING workspace`,
          owner,
          name,
          await digest(data.recovery),
          owner,
          owner,
        ).first(),
        409,
      );
    }
    return reply({ ok: true });
  }
  if (path === "/api/workspace/backup") {
    admin();
    check(method === "GET", 405);
    const rows = (
      await db(
        "SELECT config FROM projects WHERE owner=? ORDER BY rowid",
        owner,
      ).all()
    ).results;
    return reply({
      format: "consentui-config-1",
      projects: rows.map((r) => JSON.parse(r.config)),
    });
  }
  if (path === "/api/workspace/restore") {
    admin();
    check(method === "POST", 405);
    const data = await body(req);
    check(
      data.format === "consentui-config-1" &&
        Array.isArray(data.projects) &&
        data.projects.length > 0 &&
        data.projects.length <= 100,
    );
    const copies = data.projects.map((raw) => ({
      id: crypto.randomUUID(),
      config: config(raw),
    }));
    await db(
      "INSERT INTO projects SELECT json_extract(value,'$.id'),?,1,json_extract(value,'$.config') FROM json_each(?)",
      owner,
      JSON.stringify(copies),
    ).run();
    return reply({ ids: copies.map((p) => p.id) }, 201);
  }
  const match =
    /^\/api\/projects\/([a-f0-9-]{36})\/(controls|proposal|approve|duplicate|inherit)$/.exec(
      path,
    );
  if (!match) return null;
  const [, id, action] = match;
  check(!actor.actor.startsWith("api:") || (action==="proposal" && method==="POST"), 403);
  const project = await db(
    "SELECT p.revision,p.config,c.approvals,c.parent FROM projects p LEFT JOIN project_controls c ON c.project=p.id WHERE p.id=? AND p.owner=?",
    id,
    owner,
  ).first();
  check(project, 404);
  if (action === "controls") {
    if (method === "GET")
      return reply({ approvals: !!project.approvals, parent: project.parent });
    admin();
    check(method === "PUT", 405);
    const { approvals } = await body(req);
    check(typeof approvals === "boolean");
    await db(
      "INSERT INTO project_controls(project,approvals) VALUES(?,?) ON CONFLICT(project) DO UPDATE SET approvals=excluded.approvals",
      id,
      Number(approvals),
    ).run();
    return reply({ approvals });
  }
  if (action === "proposal" && method === "GET")
    return reply(
      await db(
        "SELECT revision,author,submitted,review_id,config FROM proposals WHERE project=?",
        id,
      ).first(),
    );
  check(actor.role !== "viewer", 403);
  check(method === "POST", 405);
  if (action === "duplicate") {
    admin();
    const { name } = await body(req),
      next = crypto.randomUUID();
    const copy = config({ ...JSON.parse(project.config), name: label(name) });
    // Both writes commit together on SQLite and D1.
    await ctx.env.DB.batch([
      db(
        "INSERT INTO projects VALUES(?,?,1,?)",
        next,
        owner,
        JSON.stringify(copy),
      ),
      db(
        "INSERT INTO project_controls(project,approvals,parent) SELECT ?,COALESCE(c.approvals,0),p.id FROM projects p LEFT JOIN project_controls c ON p.id=c.project WHERE p.id=? AND p.owner=?",
        next,
        id,
        owner,
      ),
    ]);
    return reply({ id: next }, 201);
  }
  if (action === "inherit") {
    check(project.parent, 409);
    const data = await body(req);
    const row = await db(
      "SELECT config FROM projects WHERE id=? AND owner=?",
      project.parent,
      owner,
    ).first();
    check(row, 404);
    const current = JSON.parse(project.config);
    const inherited = config({
      ...JSON.parse(row.config),
      name: current.name,
      origin: current.origin,
      environment: current.environment,
    });
    check(
      await db(
        `INSERT OR IGNORE INTO drafts SELECT id,revision,?,? FROM projects WHERE owner=? AND id=? AND revision=? RETURNING project`,
        JSON.stringify(inherited),
        Date.now(),
        owner,
        id,
        data.revision,
      ).first(),
      409,
    );
    return reply({ ok: true });
  }
  if (action === "proposal") {
    const data = await body(req);
    check(
      await db(
        `INSERT OR IGNORE INTO proposals SELECT d.project,d.revision,d.config,?,?,? FROM drafts d JOIN projects p ON p.id=d.project JOIN project_controls c ON c.project=p.id
      WHERE p.owner=? AND d.project=? AND d.revision=p.revision AND d.updated=? AND c.approvals=1 RETURNING project`,
        actor.actor,
        Date.now(),
        crypto.randomUUID(),
        owner,
        id,
        data.updated,
      ).first(),
      409,
    );
    return reply({ ok: true }, 201);
  }
  admin();
  const { review_id } = await body(req);
  check(uuid.test(review_id));
  const published = await db(
    `UPDATE projects SET revision=revision+1,config=(SELECT config FROM proposals WHERE project=projects.id)
    WHERE id=? AND owner=? AND EXISTS(SELECT 1 FROM proposals a JOIN project_controls c ON c.project=a.project
      WHERE a.project=projects.id AND a.revision=projects.revision AND c.approvals=1 AND a.author<>? AND a.review_id=?) RETURNING revision`,
    id,
    owner,
    actor.actor,
    review_id,
  ).first();
  check(published, 409);
  return reply(published);
}
