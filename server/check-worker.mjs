import { browserAdapter } from "./check-regional.mjs";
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
    ...browserAdapter(env),
    runners: Object.fromEntries(["eu", "asia", "us"].flatMap(id => {
      const service = env["RUN_" + id.toUpperCase()];
      if (!service) return [];
      return [[id, async (payload, signal) => {
        const res = await service.fetch("https://internal/run", {
          method: "POST", body: JSON.stringify(payload), redirect: "manual", signal,
        });
        if (!res.ok) throw Error("runner");
        const report = await res.json();
        if (report.network?.runner !== id) throw Error("runner");
        return report;
      }]];
    })),
  });
}
