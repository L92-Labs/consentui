import { profileHeaders } from "../docs/check-profiles.js";
import { launch } from "@cloudflare/playwright";
import { checker } from "./check-api.mjs";
export function checkWorker(req, env) {
  if (
    !env.CHECK_LIMIT ||
    !env.BROWSER ||
    new URL(req.url).origin !== env.PUBLIC_URL
  )
    return new Response(null, { status: 404 });
  return checker(req, env, {
    dashboard: env.PUBLIC_URL,
    async reserve() {
      if (
        !(
          await env.CHECK_LIMIT.limit({
            key: req.headers.get("CF-Connecting-IP") || "unknown",
          })
        ).success
      )
        return false;
      const cap = Number(env.CHECK_DAILY_LIMIT || 40);
      if (!Number.isSafeInteger(cap) || cap < 1) return false;
      return !!(await env.DB.prepare(
        "INSERT INTO checker_budget(id,day,used) VALUES(1,?,1) ON CONFLICT(id) DO UPDATE SET day=excluded.day,used=CASE WHEN day=excluded.day THEN used+1 ELSE 1 END WHERE day<>excluded.day OR used<? RETURNING used",
      )
        .bind(new Date().toISOString().slice(0, 10), cap)
        .first());
    },
    launch: () =>
      launch(env.BROWSER, {
        guardrails: { allowedDomains: ["unused.invalid"] },
      }),
    read: (url, signal, profile) =>
      fetch(url, {
        redirect: "manual",
        signal,
        headers: { ...profileHeaders(profile), accept: "*/*", "user-agent": "ConsentUI/2.0 browser check" },
      }),
  });
}
