// Stage the dashboard and documentation as a single Workers Static Assets tree.
// Docker reads docs/ directly, so keep its relative URLs intact in the source.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const site = root + ".wrangler/worker-site";
rmSync(site, { recursive: true, force: true });
cpSync(root + "public", site, { recursive: true });
cpSync(root + "docs", site + "/docs", { recursive: true });
mkdirSync(site + "/checker", { recursive: true });
const html = readFileSync(root + "docs/checker.html", "utf8")
  .replace('class="brand" href="./"', 'class="brand" href="/docs/"')
  .replace('href="detectors.html"', 'href="/docs/detectors.html"')
  .replace('class="dashboard" href="https://consentui-beta.loiu92.workers.dev/"', 'class="dashboard" href="/"');
writeFileSync(site + "/checker/index.html", html);
for (const asset of ["style.css", "demo.css", "detectors.css", "mark.svg", "theme.js",
  "checker.js", "checker.css", "checker-report.js", "checker-report.css",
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
