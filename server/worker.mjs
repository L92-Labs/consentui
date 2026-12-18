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
    return api(req, env);
  },
  async scheduled(event, env) {
    await env.DB.prepare("DELETE FROM receipts WHERE created<?")
      .bind(event.scheduledTime - 180 * 86400000)
      .run();
  },
};
