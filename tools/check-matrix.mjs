// Run inside an operator-controlled region. Locale never selects network egress.
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { profiles } from "../docs/check-profiles.js";
import { target, inspectSite } from "../server/check-browser.mjs";
import { launchIsolated, read } from "../server/check-node.mjs";

function list(values, max, valid) {
  if (
    !Array.isArray(values) ||
    !values.length ||
    values.length > max ||
    new Set(values).size !== values.length ||
    !values.every((v) => typeof v === "string" && valid(v))
  ) {
    throw Error("Invalid or duplicate entry in matrix");
  }
  return values;
}

export function plan(spec) {
  if (spec?.approved !== true) throw Error("Confirm permission for every page");
  const site = target(spec.origin);
  if (
    site.origin !== spec.origin ||
    typeof spec.runner !== "string" ||
    !/^[a-z0-9-]{1,32}$/.test(spec.runner) ||
    [spec.gpc, spec.revisit].some(
      (v) => v !== undefined && typeof v !== "boolean",
    )
  )
    throw Error(
      "Use an HTTPS origin, a short runner label and boolean options",
    );
  const paths = list(spec.paths, 5, (path) => {
    if (!path.startsWith("/") || path.startsWith("//")) return false;
    const url = target(new URL(path, site).href);
    return site.origin === url.origin && path === url.pathname;
  });
  const regions = list(spec.profiles, 4, (id) => Object.hasOwn(profiles, id));
  const devices = list(spec.devices, 3, (d) =>
    ["desktop", "tablet", "mobile"].includes(d),
  );
  if (regions.length * devices.length * paths.length > 12)
    throw Error("Maximum 12 runs");
  return paths.flatMap((path, page) =>
    regions.flatMap((id) =>
      devices.map((device) => ({
        url: new URL(path, site),
        page: page + 1,
        device,
        profile: { ...profiles[id], gpc: spec.gpc === true },
      })),
    ),
  );
}

export async function matrix(spec, adapter = { launch: launchIsolated, read }) {
  const runs = [];
  for (const { url, device, page, profile } of plan(spec)) {
    const run = { page, device, profile };
    try {
      const report = await inspectSite(url, {
        launch: adapter.launch,
        read: (u, signal) => adapter.read(u, signal, profile),
        signal: AbortSignal.timeout(90000),
        journey: true,
        device,
        profile,
        revisit: spec.revisit === true,
      });
      // Export only names, aggregate counts and fixed command types.
      const results = report.results.map(({ hits, ...row }) => ({
        ...row,
        googlePings: hits.length,
      }));
      runs.push({
        ...run,
        origin: report.origin,
        skipped: report.skipped,
        results,
        status: results.every((r) => r.observed) ? "observed" : "incomplete",
      });
    } catch {
      runs.push({ ...run, status: "unavailable" });
    }
  }
  return { format: "consentui-matrix/1", runner: spec.runner, runs };
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [, , input, output] = process.argv;
  if (!input || !output)
    throw Error("Usage: npm run check:matrix -- plan.json report.json");
  const report = await matrix(JSON.parse(await readFile(input, "utf8")));
  await writeFile(output, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  if (report.runs.some((r) => r.status !== "observed")) process.exitCode = 2;
}
