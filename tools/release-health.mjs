// Probe only public endpoints. Response bodies, paths from config and webhook URLs stay out of alerts.
function endpoint(value, originOnly = false) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    (originOnly && (url.pathname !== "/" || url.search))
  )
    throw Error("Invalid release endpoint");
  return url;
}
const assets = {
  "consent.js": "consentui:change",
  "index.js": "mountConsent",
  "client.js": "connect",
  "tags.js": "consentTags",
  "center.js": "export",
  "style.css": ".consentui",
};

export async function probe(env, request = fetch) {
  const base = endpoint(env.CONSENTUI_BASE, true);
  const hook = env.CONSENTUI_RELEASE_WEBHOOK
    ? endpoint(env.CONSENTUI_RELEASE_WEBHOOK)
    : null;
  const expected = env.CONSENTUI_EXPECT_VERSION;
  const limit = Number(env.CONSENTUI_HEALTH_TIMEOUT_MS || 8000);
  if (!Number.isInteger(limit) || limit < 100 || limit > 30000)
    throw Error("Invalid probe timeout");
  const started = performance.now();
  const checks = await Promise.all(
    ["api/health", ...Object.keys(assets)].map(async (path) => {
      try {
        const response = await request(new URL("/" + path, base), {
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.timeout(limit),
        });
        if (response.status !== 200) return [path, false];
        if (path === "api/health") {
          const { status, version } = await response.json();
          return [
            path,
            status === "ready" &&
              typeof version === "string" &&
              /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version) &&
              (!expected || expected === version),
          ];
        }
        const type = response.headers
          .get("content-type")
          ?.split(";")[0]
          .trim()
          .toLowerCase();
        const mime = path.endsWith(".css")
          ? type === "text/css"
          : ["text/javascript", "application/javascript"].includes(type);
        return [
          path,
          mime &&
            response.headers.get("access-control-allow-origin") === "*" &&
            (await response.text()).includes(assets[path]),
        ];
      } catch {
        return [path, false];
      }
    }),
  );
  const failed = checks.filter(([, ok]) => !ok).map(([path]) => path);
  const report = {
    status: failed.length ? "failed" : "passed",
    origin: base.origin,
    failed,
    elapsedMs: Math.round(performance.now() - started),
  };
  if (failed.length && hook) {
    try {
      const response = await request(hook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(report),
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      report.alert = response.ok ? "sent" : "failed";
    } catch {
      report.alert = "failed";
    }
  }
  return report;
}

if (import.meta.main) {
  try {
    const result = await probe(process.env);
    console.log(JSON.stringify(result));
    if (result.status !== "passed") process.exitCode = 1;
  } catch {
    console.error(
      "Invalid health monitor configuration. Set CONSENTUI_BASE to an HTTPS origin and check the optional webhook and timeout.",
    );
    process.exitCode = 1;
  }
}
