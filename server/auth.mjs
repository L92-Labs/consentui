import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";

const encode = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const decode = (value) =>
  Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );
const random = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const bytes = (s) => new TextEncoder().encode(s);
function requireValid(value, status = 401) {
  if (!value) throw new Response(null, { status });
}

export async function account({ req, env, path, db, body, digest, token }) {
  const origin = env.PUBLIC_URL;
  const enabled =
    !!origin &&
    new URL(origin).origin === origin &&
    (origin.startsWith("https://") || new URL(origin).hostname === "localhost");
  const signup = enabled && env.PUBLIC_SIGNUP === "true";
  if (path === "/api/auth/options" && req.method === "GET")
    return { enabled, signup };
  const hours = Number(env.SESSION_HOURS ?? 8);
  const seconds =
    (Number.isInteger(hours) && hours >= 1 && hours <= 24 ? hours : 8) * 3600;
  const sessions = path === "/api/auth/sessions";
  const collection = path === "/api/auth/passkeys";
  const item = /^\/api\/auth\/passkeys\/([a-zA-Z0-9_-]{1,1400})$/.exec(path);
  const listing = (sessions || collection) && req.method === "GET";
  requireValid(
    listing ||
      (item
        ? ["PATCH", "DELETE"].includes(req.method)
        : !collection && req.method === "POST"),
    405,
  );
  const source = req.headers.get("origin");
  requireValid(enabled && (source === origin || (listing && !source)), 403);
  const rpID = new URL(origin).hostname;
  const input = listing ? {} : await body(req);
  const isSession = token?.startsWith("cu_");
  // Credential management always addresses the owner's own account.
  // Recheck the bearer and recovery proof in the same statement as each write.
  async function authority(requireRecovery = false) {
    requireValid(token);
    requireValid(!req.headers.get("X-ConsentUI-Workspace"), 403);
    const hash = await digest(token);
    const sql = isSession
      ? "SELECT s.owner,s.current,w.key_hash FROM dashboard_sessions s JOIN workspaces w ON w.id=s.owner WHERE s.token_hash=? AND s.origin=? AND s.expires>? AND (s.rp IS NULL OR s.rp=?)"
      : "SELECT id AS owner,NULL AS current,key_hash FROM workspaces WHERE key_hash=?";
    const params = () =>
      isSession ? [hash, origin, Date.now(), rpID] : [hash];
    const actor = await db(sql, ...params()).first();
    requireValid(actor);
    let proof = hash;
    if (isSession && requireRecovery) {
      requireValid(
        typeof input.recovery === "string" &&
          /^[a-f0-9]{64}$/.test(input.recovery),
      );
      proof = await digest(input.recovery);
      requireValid(proof === actor.key_hash);
    }
    return {
      owner: actor.owner,
      current: actor.current,
      sql: requireRecovery
        ? "SELECT * FROM (" + sql + ") WHERE key_hash=?"
        : sql,
      params: () => (requireRecovery ? [...params(), proof] : params()),
    };
  }
  if (sessions) {
    const actor = await authority();
    const self = await digest(token);
    if (listing) {
      const { results } = await db(
        `SELECT s.token_hash,s.expires,s.current,d.label
        FROM dashboard_sessions s LEFT JOIN passkey_details d ON s.current=d.credential
        WHERE s.owner=? AND s.origin=? AND s.expires>? ORDER BY s.expires DESC LIMIT 100`,
        actor.owner,
        origin,
        Date.now(),
      ).all();
      return results.map((s) => ({
        label: s.current ? s.label || "Passkey" : "Recovery key",
        current: s.token_hash === self,
        expires: s.expires,
      }));
    }
    requireValid(
      req.method === "POST" && isSession && input.action === "revokeOthers",
      400,
    );
    await db(
      `DELETE FROM sessions WHERE token_hash IN
      (SELECT token_hash FROM dashboard_sessions WHERE owner=? AND origin=? AND token_hash<>?)
      AND EXISTS (SELECT 1 FROM (${actor.sql}) WHERE owner=?)`,
      actor.owner,
      origin,
      self,
      ...actor.params(),
      actor.owner,
    ).run();
    return { revoked: true };
  }
  if (path === "/api/auth/session") {
    const actor = await authority();
    const now = Date.now();
    if (isSession) {
      const existing = await db(
        "SELECT expires FROM sessions WHERE token_hash=? AND expires>?",
        await digest(token),
        now,
      ).first();
      requireValid(existing);
      return {
        session: token,
        seconds: Math.floor((existing.expires - now) / 1000),
      };
    }
    const session = "cu_" + random();

    requireValid(
      await db(
        "INSERT INTO sessions SELECT ?,'recovery:'||id,?,? FROM workspaces WHERE id=? AND key_hash=? RETURNING credential",
        await digest(session),
        now + seconds * 1000,
        origin,
        actor.owner,
        await digest(token),
      ).first(),
    );
    return { session, seconds };
  }
  if (listing || item) {
    const actor = await authority(req.method === "DELETE");
    if (listing) {
      const { results } = await db(
        `SELECT p.id,d.label,d.created,d.last_used AS lastUsed FROM passkeys p
         JOIN passkey_details d ON p.id=d.credential
         WHERE p.owner=? AND p.rp=? ORDER BY d.created DESC,p.id`,
        actor.owner,
        rpID,
      ).all();
      return results.map((row) => ({
        ...row,
        current: row.id === actor.current,
      }));
    }
    const id = item[1];
    if (req.method === "PATCH") {
      const label = typeof input.label === "string" ? input.label.trim() : "";
      requireValid(
        label && label.length <= 64 && !/[\u0000-\u001f\u007f]/.test(label),
        400,
      );
      requireValid(
        await db(
          `UPDATE passkey_details SET label=? WHERE credential=? AND EXISTS
        (SELECT 1 FROM passkeys p JOIN (${actor.sql}) a ON p.owner=a.owner WHERE p.id=credential AND p.rp=?) RETURNING credential`,
          label,
          id,
          ...actor.params(),
          rpID,
        ).first(),
        404,
      );
      return { ok: true };
    }
    requireValid(
      await db(
        `DELETE FROM passkeys WHERE id=? AND rp=? AND owner IN (SELECT owner FROM (${actor.sql})) RETURNING id`,
        id,
        rpID,
        ...actor.params(),
      ).first(),
      404,
    );
    return { ok: true, signedOut: id === actor.current };
  }
  if (path === "/api/auth/logout") {
    requireValid(token?.startsWith("cu_"));
    await db(
      "DELETE FROM sessions WHERE token_hash=?",
      await digest(token),
    ).run();
    return { ok: true };
  }
  if (path === "/api/auth/revoke") {
    requireValid(!isSession);
    const actor = await authority();
    await db(
      `DELETE FROM passkeys WHERE owner IN (SELECT owner FROM (${actor.sql}))`,
      ...actor.params(),
    ).run();
    return { ok: true };
  }
  const { action } = input;
  requireValid(["signup", "login", "attach"].includes(action), 400);
  requireValid(action !== "signup" || signup, 403);
  const attaching = action === "attach" ? await authority(true) : null;
  const linked = attaching?.owner;
  if (path === "/api/auth/start") {
    const owner = linked ?? (action === "signup" ? crypto.randomUUID() : null);
    const recovery = action === "signup" ? random() : undefined;
    const options = owner
      ? await generateRegistrationOptions({
          rpName: "ConsentUI",
          rpID,
          userName: "Workspace " + owner.slice(0, 8),
          userID: bytes(owner),
          excludeCredentials: linked
            ? (
                await db(
                  "SELECT id FROM passkeys WHERE owner=? AND rp=?",
                  linked,
                  rpID,
                ).all()
              ).results
            : [],
          authenticatorSelection: {
            residentKey: "required",
            userVerification: "required",
          },
        })
      : await generateAuthenticationOptions({
          rpID,
          userVerification: "required",
        });
    await db(
      "INSERT INTO challenges VALUES(?,?,?,?,?,?)",
      options.challenge,
      action,
      origin,
      owner,
      recovery ? await digest(recovery) : null,
      Date.now() + 300000,
    ).run();
    return { options, recovery };
  }
  requireValid(path === "/api/auth/finish", 404);
  const { challenge, response } = input;
  requireValid(
    typeof challenge === "string" && typeof response?.id === "string",
    400,
  );
  const row = await db(
    "DELETE FROM challenges WHERE challenge=? AND action=? AND origin=? AND expires>? RETURNING *",
    challenge,
    action,
    origin,
    Date.now(),
  ).first();
  requireValid(row && (!linked || linked === row.owner));
  const params = {
    response,
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  };
  if (action === "login") {
    const key = await db(
      "SELECT p.* FROM passkeys p JOIN workspaces w ON w.id=p.owner WHERE p.id=? AND p.rp=?",
      response.id,
      rpID,
    ).first();
    requireValid(
      key && response.response?.userHandle === encode(bytes(key.owner)),
    );
    const result = await verifyAuthenticationResponse({
      ...params,
      credential: {
        id: key.id,
        publicKey: decode(key.public_key),
        counter: key.counter,
      },
    }).catch(() => null);
    requireValid(result?.verified);
    requireValid(
      await db(
        "UPDATE passkeys SET counter=? WHERE id=? AND counter=? AND owner=? RETURNING id",
        result.authenticationInfo.newCounter,
        key.id,
        key.counter,
        key.owner,
      ).first(),
    );
    row.owner = key.owner;
  } else {
    const result = await verifyRegistrationResponse(params).catch(() => null);
    requireValid(result?.verified);
    const credential = result.registrationInfo.credential;
    requireValid(credential.id === response.id);
    if (linked) {
      requireValid(
        await db(
          `INSERT INTO passkeys SELECT ?,owner,?,?,?,NULL FROM (${attaching.sql}) WHERE owner=? RETURNING id`,
          credential.id,
          rpID,
          encode(credential.publicKey),
          credential.counter,
          ...attaching.params(),
          linked,
        ).first(),
      );
      return { ok: true, id: credential.id };
    }
    await db(
      "INSERT INTO passkeys VALUES(?,?,?,?,?,?)",
      credential.id,
      row.owner,
      rpID,
      encode(credential.publicKey),
      credential.counter,
      row.recovery_hash,
    ).run();
  }
  const session = "cu_" + random();
  requireValid(
    await db(
      "INSERT INTO sessions SELECT ?,id,?,? FROM passkeys WHERE id=? AND owner=? RETURNING credential",
      await digest(session),
      Date.now() + seconds * 1000,
      origin,
      response.id,
      row.owner,
    ).first(),
  );
  return { session };
}
