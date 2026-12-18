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
  requireValid(req.method === "POST", 405);
  requireValid(enabled && req.headers.get("origin") === origin, 403);
  const rpID = new URL(origin).hostname;
  const input = await body(req);
  if (path === "/api/auth/logout") {
    requireValid(token?.startsWith("cu_"));
    await db(
      "DELETE FROM sessions WHERE token_hash=?",
      await digest(token),
    ).run();
    return { ok: true };
  }
  const ownerByKey = async () => {
    requireValid(token && !token.startsWith("cu_"));
    const workspace = await db(
      "SELECT id FROM workspaces WHERE key_hash=?",
      await digest(token),
    ).first();
    requireValid(workspace);
    return workspace.id;
  };
  if (path === "/api/auth/revoke") {
    const owner = await ownerByKey();
    await db("DELETE FROM passkeys WHERE owner=?", owner).run();
    return { ok: true };
  }
  const { action } = input;
  requireValid(["signup", "login", "attach"].includes(action), 400);
  requireValid(action !== "signup" || signup, 403);
  const linked = action === "attach" ? await ownerByKey() : null;
  if (path === "/api/auth/start") {
    const owner = linked ?? (action === "signup" ? crypto.randomUUID() : null);
    const recovery = action === "signup" ? random() : undefined;
    const options = owner
      ? await generateRegistrationOptions({
          rpName: "ConsentUI",
          rpID,
          userName: "Workspace " + owner.slice(0, 8),
          userID: bytes(owner),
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
          "INSERT INTO passkeys SELECT ?,id,?,?,?,NULL FROM workspaces WHERE id=? AND key_hash=? RETURNING id",
          credential.id,
          rpID,
          encode(credential.publicKey),
          credential.counter,
          linked,
          await digest(token),
        ).first(),
      );
      return { ok: true };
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
      Date.now() + 8 * 3600000,
      origin,
      response.id,
      row.owner,
    ).first(),
  );
  return { session };
}
