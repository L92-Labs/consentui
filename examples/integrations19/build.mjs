import { readFileSync, writeFileSync } from "node:fs";
import { guides } from "./guides.mjs";
const home = "https://consentui-beta.loiu92.workers.dev/docs/integrations/";
const github = "https://github.com/L92-Labs/consentui/blob/main/";
const escape = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const logo =
  '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M1 2h14v14A14 14 0 0 1 1 2M17 2h14a14 14 0 0 1-14 14M1 18h14v14A14 14 0 0 1 1 18M17 18h14a14 14 0 0 1-14 14"/></svg>';
// Same root-absolute site chrome as tools/guides.mjs (kept local: this build must not need dist/).
const primary = [
  ["/home/", "Home"],
  ["/checker/", "Inspector"],
  ["/home/agencies/", "Agencies"],
  ["/docs/guide.html", "Docs"],
  ["/home/self-host/", "Self-host"],
]
  .map(([href, label]) => `<a href="${href}"${label === "Docs" ? ' aria-current="page"' : ""}>${label}</a>`)
  .join("");
const fileLink = (path, label) =>
  `<a href="${github}${path}">${escape(label)} ↗</a>`;
const index = {
  slug: "index",
  name: "Installation guides",
  overview:
    "Choose your platform to get the right files, place the loader and test consent before launch.",
};
const menu = guides
  .map((g) => `<a href="${g.slug}.html">${g.name}</a>`)
  .join("");
function directory() {
  return [...new Set(guides.map((g) => g.group))]
    .map(
      (group) =>
        `<section><h2>${escape(group)}</h2><div class="cards">${guides
          .filter((g) => g.group === group)
          .map(
            (g) =>
              `<a href="${g.slug}.html"><strong>${g.name} <span aria-hidden="true">→</span></strong>${escape(g.overview)}</a>`,
          )
          .join("")}</div></section>`,
    )
    .join("\n");
}
function installation(g) {
  const files = g.files
    .map((path) => {
      const name = path.slice(path.indexOf("/") + 1);
      const code = readFileSync(
        new URL(path, import.meta.url),
        "utf8",
      ).trimEnd();
      return `<figure><figcaption>${fileLink("examples/integrations19/" + path, name)}<button type="button" hidden>Copy code</button></figcaption><pre tabindex="0" aria-label="${escape(name)}"><code>${escape(code)}</code></pre></figure>`;
    })
    .join("\n");
  const links = (g.adapters || []).map((path) =>
    fileLink("integrations/" + path, path.split("/").pop()),
  );
  return `<div class="layout">
 <aside><nav aria-label="All platforms">${menu.replace('href="' + g.slug + '.html"', 'aria-current="page" href="' + g.slug + '.html"')}</nav></aside>
 <article>
 <h2>Before you install</h2>
 <p>Publish a notice for the exact site origin in ConsentUI. Use the public project UUID only. Keep workspace keys private. Disable optional tags until visitors grant their purposes, including when the loader fails.</p>
 ${g.slug === "woocommerce" ? '<p><a href="wordpress.html">Install the WordPress plugin first →</a></p>' : ""}
 ${links.length ? `<div class="resources">${links.join(" ")}</div>` : ""}
 <h2>Install on ${g.name}</h2>
 <ol>${g.steps.map((step) => `<li>${escape(step)}</li>`).join("")}</ol>
 ${files.includes("YOUR_PROJECT_UUID") ? '<p>Replace YOUR_PROJECT_UUID with your public ID. For self-hosting use your own HTTPS loader origin.</p><label hidden>Public project UUID <input autocomplete="off" spellcheck="false" maxlength="36" placeholder="Paste UUID to fill this example"><small aria-live="polite"></small></label>' : ""}
 ${files}
 <h2>Verify on staging</h2>
 <p>${escape(g.check)}</p>
 <p>Start with a clean browser profile. Check requests before choosing, after rejection and after acceptance. Reopen preferences, withdraw and reload. Confirm optional requests stop and your project receives the expected test receipts.</p>
 <div class="resources"><a href="${g.reference}">Platform documentation ↗</a>${g.extra ? ` <a href="${g.extra}">CSP guide ↗</a>` : ""} <a href="../detectors.html">Check tracker names →</a></div>
 </article></div>`;
}
for (const g of [index, ...guides]) {
  const listing = g === index;
  const title = listing
    ? "ConsentUI installation guides"
    : `Install ConsentUI on ${g.name}`;
  const canonical = home + (listing ? "" : g.slug + ".html");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Consent banner integrations</title>
<meta name="description" content="${escape(title + ". " + g.overview)}">
<link rel="canonical" href="${canonical}">
<link rel="icon" href="../mark.svg">
<link rel="stylesheet" href="../demo.css">
<link rel="stylesheet" href="guides.css">
<link rel="stylesheet" href="../library.css">
<script src="../theme.js"></script>
<script src="guides.js" defer></script>
</head>
<body class="library">
<a class="skip" href="#main">Skip to content</a>
<header class="site"><a class="brand" href="/home/">${logo}ConsentUI</a><nav aria-label="Primary">${primary}</nav><button type="button" id="theme" aria-label="Dark mode"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path fill="currentColor" d="M12 3a9 9 0 0 1 0 18Z"/></svg></button><a class="cta" href="/">Workspace</a></header>
<main id="main">
<div class="intro"><small>${listing ? guides.length + " integrations" : escape(g.group)}</small>
<h1>${title}</h1><p>${escape(g.overview)}</p></div>
${listing ? directory() : installation(g)}
</main>
<footer class="sitefoot"><span>ConsentUI · Docs</span><nav aria-label="Library"><a href="./">All guides</a><a href="../">Playground</a><a href="../detectors.html">Detection directory</a><a href="https://consentui-beta.loiu92.workers.dev/">Dashboard ↗</a></nav></footer>
</body>
</html>
`.replace(/^ +$/gm, "").replaceAll("{%", "&#123;%");
  const output = new URL(
    "../../docs/integrations/" + g.slug + ".html",
    import.meta.url,
  );
  if (process.argv.includes("--check")) {
    if (readFileSync(output, "utf8") !== html)
      throw Error("Stale integration guide " + g.slug);
  } else writeFileSync(output, html);
}
