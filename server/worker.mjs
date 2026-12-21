import { reportPath } from "./check-api.mjs";
import {checkWorker} from "./check-worker.mjs";
import { deliverAgency } from "./agency.mjs";
import puppeteer from "@cloudflare/puppeteer";
import { expireReceipts } from "./retention.mjs";
import { refreshReports } from "./reports.mjs";
import { api } from "./api.mjs";
export default {
  async fetch(req, env, ctx) {
    if (new URL(req.url).pathname === "/checker/demo" || reportPath.test(new URL(req.url).pathname)) {
      const shell = await env.ASSETS.fetch(new Request(new URL("/checker/", req.url)));
      const response = new Response(req.method === "HEAD" ? null : shell.body, shell);
      response.headers.set("Referrer-Policy", "no-referrer");
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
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
      ["/api/auth/start", "/api/agent/enroll"].includes(
        new URL(req.url).pathname,
      ) &&
      !(
        await env.AUTH_LIMIT.limit({
          key: req.headers.get("CF-Connecting-IP") || "unknown",
        })
      ).success
    )
      return new Response(null, { status: 429 });
    const path = new URL(req.url).pathname;
    if (["consentui-alpha","consentui-beta"].some(name=>env.PUBLIC_URL==="https://"+name+".loiu92.workers.dev"))
      env={...env,AI_PROVIDER:"l92",AI_PROVIDERS:"l92"};
    if (path === "/api/check" || path.startsWith("/api/check/reports/") || path === "/api/check/challenge") return checkWorker(req,env);
    if (
      req.method === "GET" &&
      ["/api/regions", "/api/bulletins"].includes(path)
    )
      ctx.waitUntil(refreshReports(env, path.slice(5)));
    if (path.endsWith("/snapshot") && env.BROWSER) {
      return api(req, {
        ...env,
        launchBrowser: (hostname) =>
          puppeteer.launch(env.BROWSER, {
            guardrails: { allowedDomains: [hostname] },
          }),
      });
    }
    return api(req, env);
  },
  async scheduled(event, env) {
    await env.DB.prepare("DELETE FROM checker_reports WHERE expires<=?").bind(event.scheduledTime).run()
      .catch(() => console.error("Report cleanup unavailable"));
    if (event.cron === "27 */6 * * *") {
      await Promise.all(
        ["regions", "bulletins"].map((group) => refreshReports(env, group)),
      );
      return;
    }
    await deliverAgency(env, event.scheduledTime).catch(() =>
      console.error("Agency delivery unavailable"),
    );
    await env.DB.prepare(expireReceipts).bind(event.scheduledTime).run();
    for (const table of [
      "sessions",
      "challenges",
      "workspace_members",
      "gateway_sessions",
      "agent_enrollments",
    ])
      await env.DB.prepare("DELETE FROM " + table + " WHERE expires<=?")
        .bind(event.scheduledTime)
        .run();
  },
};
