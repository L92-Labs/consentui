import { launch } from "@cloudflare/playwright";
import { profileHeaders } from "../docs/check-profiles.js";
import { inspectSite, target } from "./check-browser.mjs";

export function browserAdapter(env) {
  return {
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
  };
}

// Private service binding. The public Worker checks approval, origin and quota.
// Probe the network independently of the site and never retain IP addresses.
async function trace() {
  try {
    const r = await fetch("https://www.cloudflare.com/cdn-cgi/trace", {
      redirect: "manual", signal: AbortSignal.timeout(3500),
    });
    if (r.ok) return (await r.text()).match(/^colo=([A-Z]{3})$/m)?.[1] || null;
  } catch {}
  return null;
}

export default {
  async fetch(req, env) {
    if (req.url !== "https://internal/run" || req.method !== "POST" ||
        !["eu","asia","us"].includes(env.RUNNER)) return new Response(null,{status:404});
    try {
      const { url, profile, journey, extended, deep, pages } = await req.json();
      const site = target(url);
      site.search = "";
      const [report, colo] = await Promise.all([
        inspectSite(site, { ...browserAdapter(env), profile, journey: journey === true, extended: (extended === true || deep === true) && journey === true,
          pages: pages === true && journey === true, deep: deep === true && journey === true, deepBudgetMs: 165000,
          signal: AbortSignal.timeout(deep === true ? 178000 : pages === true ? 137000 : extended === true ? 115000 : journey === true ? 87000 : 57000) }),
        trace(),
      ]);
      return Response.json({ ...report, network: { runner: env.RUNNER, colo } });
    } catch {
      return new Response(null, { status:422 });
    }
  },
};
