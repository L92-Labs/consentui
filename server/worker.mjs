import { expireReceipts } from "./retention.mjs";
import { api } from "./api.mjs";
export default {
  async fetch(req, env) {
    if (!new URL(req.url).pathname.startsWith("/api/"))
      return env.ASSETS.fetch(req);
    if (
      !(
        await env.LIMIT.limit({
          key: req.headers.get("CF-Connecting-IP") || "unknown",
        })
      ).success
    )
      return new Response(null, { status: 429 });
    if (
      new URL(req.url).pathname === "/api/auth/start" &&
      !(
        await env.AUTH_LIMIT.limit({
          key: req.headers.get("CF-Connecting-IP") || "unknown",
        })
      ).success
    )
      return new Response(null, { status: 429 });
    return api(req, env);
  },
  async scheduled(event, env) {
    for (const table of [
      "sessions",
      "challenges",
      "workspace_members",
      "gateway_sessions",
    ])
      await env.DB.prepare("DELETE FROM " + table + " WHERE expires<=?")
        .bind(event.scheduledTime)
        .run();
    await env.DB.prepare(expireReceipts).bind(event.scheduledTime).run();
  },
};
