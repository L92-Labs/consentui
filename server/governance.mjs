import { billing } from "./billing.mjs";

const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
const projectPath =
  /^\/api\/projects\/[a-f0-9-]{36}(?:\/(history|status|receipts|draft))?$/;

function memberAllowed(role, path, method) {
  if (path === "/api/overview") return method === "GET";
  if (path === "/api/projects")
    return method === "GET" || (role === "editor" && method === "POST");
  const project = projectPath.exec(path);
  if (!project) return false;
  if (method === "GET") return true;
  if (role !== "editor") return false;
  if (project[1] === "draft") return method === "PUT" || method === "DELETE";
  return !project[1] && method === "PUT";
}

export async function govern({
  db,
  env,
  req,
  path,
  method,
  body,
  token,
  digest,
  check,
  reply,
  workspace,
}) {
  let actor = workspace && { id: workspace.id, role: "owner" };
  if (!actor && /^[a-f0-9]{64}$/.test(token)) {
    actor = await db(
      "SELECT w.id, m.role FROM workspace_members m JOIN workspaces w ON w.id=m.owner WHERE m.key_hash=? AND m.expires>?",
      await digest(token),
      Date.now(),
    ).first();
  }
  if (!actor) return null;
  const { id, role } = actor;
  if (path === "/api/workspace" && method === "GET") return reply({ role });
  if (role !== "owner") {
    check(memberAllowed(role, path, method), 403);
    return actor;
  }
  if (path === "/api/workspace/members") {
    if (method === "GET") {
      const { results } = await db(
        "SELECT id,label,role,expires FROM workspace_members WHERE owner=? AND expires>? ORDER BY expires DESC",
        id,
        Date.now(),
      ).all();
      return reply(results);
    }
    check(method === "POST", 405);
    const input = await body(req);
    check(typeof input.label === "string");
    const label = input.label.trim();
    check(
      label && label.length <= 80 && ["editor", "viewer"].includes(input.role),
    );
    const key = newKey(),
      member = crypto.randomUUID();
    const expires = Date.now() + 7 * 86400000;
    const credentialHash = await digest(token);
    const inserted = await db(
      "INSERT INTO workspace_members(id,owner,key_hash,label,role,expires) SELECT ?,id,?,?,?,? FROM workspaces w WHERE w.id=? AND (w.key_hash=? OR EXISTS (SELECT 1 FROM sessions s JOIN passkeys p ON p.id=s.credential WHERE p.owner=w.id AND s.token_hash=? AND s.origin=? AND s.expires>?)) RETURNING id",
      member,
      await digest(key),
      label,
      input.role,
      expires,
      id,
      credentialHash,
      credentialHash,
      env.PUBLIC_URL || "",
      Date.now(),
    ).first();
    check(inserted, 404);
    return reply({ id: member, label, role: input.role, expires, key }, 201);
  }
  const member = /^\/api\/workspace\/members\/([a-f0-9-]{36})$/.exec(path);
  if (member) {
    check(method === "DELETE", 405);
    check(
      await db(
        "DELETE FROM workspace_members WHERE id=? AND owner=? RETURNING id",
        member[1],
        id,
      ).first(),
      404,
    );
    return reply({ ok: true });
  }
  const prepare =
    path === "/api/workspace/recovery/prepare" && method === "POST";
  const rotate = path === "/api/workspace/recovery" && method === "POST";
  if (
    !prepare &&
    !rotate &&
    !(path === "/api/workspace" && method === "DELETE")
  )
    return null;
  const { recovery, replacement } = await body(req);
  check(typeof recovery === "string" && /^[a-f0-9]{64}$/.test(recovery), 401);
  const hash = await digest(recovery);
  check(
    await db(
      "SELECT id FROM workspaces WHERE id=? AND key_hash=?",
      id,
      hash,
    ).first(),
    401,
  );
  if (env.WORKSPACE_KEY === recovery)
    return reply(
      { error: "This workspace uses the server-configured key." },
      409,
    );
  if (prepare) {
    const key = newKey();
    const expires = Date.now() + 300000;
    await db(
      "INSERT INTO challenges(challenge,action,origin,owner,recovery_hash,expires) VALUES(?,?,?, ?,?,?)",
      crypto.randomUUID(),
      "rotate",
      "",
      id,
      await digest(key),
      expires,
    ).run();
    return reply({ key, expires });
  }
  if (rotate) {
    check(
      typeof replacement === "string" && /^[a-f0-9]{64}$/.test(replacement),
    );
    const next = await digest(replacement);
    check(
      await db(
        "UPDATE workspaces SET key_hash=? WHERE id=? AND key_hash=? AND EXISTS (SELECT 1 FROM challenges WHERE owner=? AND action='rotate' AND recovery_hash=? AND expires>?) RETURNING id",
        next,
        id,
        hash,
        id,
        next,
        Date.now(),
      ).first(),
      409,
    );
    return reply({ ok: true });
  }
  if (
    env.POLAR_TOKEN ||
    env.POLAR_PRODUCT_ID ||
    env.POLAR_MODE === "production"
  ) {
    check(env.POLAR_TOKEN && env.POLAR_PRODUCT_ID, 503);
    const state = await billing(
      env,
      id,
      false,
      env.PUBLIC_URL || new URL(req.url).origin,
    );
    if (state.plan !== "Free")
      return reply(
        {
          error: "End the active subscription before deleting this workspace.",
        },
        409,
      );
  }
  check(
    await db(
      "DELETE FROM workspaces WHERE id=? AND key_hash=? RETURNING id",
      id,
      hash,
    ).first(),
    409,
  );
  return reply({ ok: true });
}
