// Stage the dashboard and documentation as a single Workers Static Assets tree.
// Docker reads docs/ directly, so keep its relative URLs intact in the source.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const alpha = process.argv.includes("--alpha");
const site = root + (alpha ? ".wrangler/alpha-site" : ".wrangler/worker-site");
rmSync(site, { recursive: true, force: true });
cpSync(root + "public", site, { recursive: true });
cpSync(root + "docs", site + "/docs", { recursive: true });
mkdirSync(site + "/checker", { recursive: true });
const html = readFileSync(root + "docs/checker.html", "utf8")
  .replace('href="detectors.html"', 'href="/docs/detectors.html"')
  .replace('class="dashboard" href="https://consentui-beta.loiu92.workers.dev/"', 'class="dashboard" href="/"');
writeFileSync(site + "/checker/index.html", html);
for (const asset of ["style.css", "demo.css", "detectors.css", "mark.svg", "theme.js",
  "checker-print.css", "checker-print.js", "checker-demo.json", "checker.js", "checker.css", "checker-report.js", "checker-report.css",
  "checker-score11.js", "checker-visual.css", "checker-visual.js", "checker-migrate.js", "checker-inspect.js", "checker-inspect.css",
  "checker-metrics.js", "checker-deep.js", "checker-deep.css", "checker-audit.js", "checker-markets.js", "checker-vendors.js", "checker-evidence.js", "checker-evidence.css",
  "checker-shell.js", "checker-shell.css", "check-profiles.js", "checker.openapi.json", "detectors.json",
  "schibsted.woff2", "schibsted-license.txt"]) {
  cpSync(site + "/docs/" + asset, site + "/checker/" + asset);
}
writeFileSync(site + "/_redirects", [
  "/checker.html /checker/ 301",
  "/docs/checker.html /checker/ 301",
  "/docs/checker /checker/ 301",
  "/sitemap.xml /docs/sitemap.xml 302",
  "",
].join("\n"));

// A prerelease must never send its visitors, installers or form links to stable.
if (alpha) {
  const { version } = JSON.parse(readFileSync(root + "package.json", "utf8"));
  if (!/^\d+\.\d+\.\d+-alpha\.\d+$/.test(version)) throw Error("Expected an alpha package");
  const archive = "consentui-" + version + ".tgz";
  cpSync(root + ".wrangler/v2-package/" + archive, site + "/downloads/" + archive);
  for (const name of readdirSync(site, { recursive: true })) {
    if (!/\.(html|js|json|xml|txt)$/.test(name)) continue;
    const file = site + "/" + name;
    let text = readFileSync(file, "utf8").replaceAll("consentui-beta.loiu92.workers.dev", "consentui-alpha.loiu92.workers.dev")
      .replaceAll("consentui-1.9.0.tgz", archive)
      .replaceAll("Download the 1.9.0 SDK", "Download the " + version + " SDK")
      .replace('id="network-picker" hidden', 'id="network-picker"')
      .replace('id="network-help" hidden', 'id="network-help"');
    writeFileSync(file, text);
  }
  const headers = site + "/_headers";
  writeFileSync(headers, readFileSync(headers, "utf8").replaceAll("  ! X-Robots-Tag", ""));
}
