import { guides, siteHeader, siteFooter } from "./guides.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { scanVendors as vendors } from "../public/signals.js";
import * as catalog from "../public/catalog19.js";
import { fromKey, requestVendor, detectorGroups as groups } from "../public/signals.js";
const read = (file) => readFileSync(file, "utf8");
const { version } = JSON.parse(read("package.json"));
const attribution = read("public/catalog20.js").split("*/")[0].slice(3).trim();
if (!attribution.includes("Patrick Hulce")) throw Error("Missing catalog attribution");
const paths = {
  "Datadog Browser SDK":
    "Browser library or session key. Check intake separately.",
  "Datadog RUM": "Datadog intake · /api/v2/rum",
  "Datadog Logs": "Datadog intake · /api/v2/logs",
  "Datadog Session Replay": "Datadog intake · /api/v2/replay",
  "PostHog Session Replay": "PostHog hosts · /s/",
  "Elastic APM": "Any host · /intake/v2/rum/events or /intake/v3/rum/events",
  "Google Analytics": "GA4 · also matches /gtag/js with a G- measurement ID.",
  "Google Ads":
    "Also matches AW- tag IDs and www.google.com/pagead/1p-conversion/.",
  "Google Maps": "Also matches www.google.com/maps/embed.",
  "Google Tag Manager":
    "GTM · tag loader. Inspect the tags it starts separately.",
  "Meta Pixel": "Facebook /tr, fbevents.js or signals requests.",
  "Pinterest Tag": "Only /ct/ on s.pinimg.com.",
  "Grafana Faro": "Includes regional faro-collector-prod hosts on grafana.net.",
  YouTube: "Video embeds under /embed/ only.",
  Spotify: "Audio embeds under /embed/ only.",
  Vimeo: "Player embeds under /video/ only.",
  "Reddit Pixel": "Only /ads/pixel.js on www.redditstatic.com.",
};
const examples = {
  "Datadog RUM": "browser-intake-datadoghq.com/api/v2/rum",
  "Datadog Logs": "browser-intake-datadoghq.com/api/v2/logs",
  "Datadog Session Replay": "browser-intake-datadoghq.com/api/v2/replay",
  "PostHog Session Replay": "us.i.posthog.com/s/",
  "Elastic APM": "example.org/intake/v2/rum/events",
  "Meta Pixel": "www.facebook.com/tr",
  YouTube: "www.youtube.com/embed/example",
  Spotify: "open.spotify.com/embed/track/example",
  Vimeo: "player.vimeo.com/video/1",
};
const titles = {
  analytics: "Analytics",
  replay: "Session replay",
  marketing: "Marketing",
  review: "Manual review",
  booking: "Booking engines",
  embed: "Embedded content",
};
const esc = (s) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const entries = [...vendors]
  .sort((a, b) => a.name.localeCompare(b.name, "en"))
  .map((v) => {
    const { name, domains, purpose, cookies } = v;
    const group =
      Object.keys(groups).find((k) => groups[k].includes(name)) || purpose;
    const example=examples[name]||domains[0];
    const url = example ? new URL("https://" + example) : null;
    if (
      !url ? !cookies.some(k=>fromKey(k)?.name===name) : requestVendor(url) !== name ||
      requestVendor(new URL("https://" + url.hostname + ".invalid/")) === name
    )
      throw Error("Missing or ambiguous fixture for " + name);
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return {
      name,
      slug,
      group,
      purpose,
      domains,
      cookies,
      detail: paths[name] || "",
      ...catalog.vendorInfo[name], ...catalog.legacyInfo?.[name],
    };
  });
if (new Set(entries.map((e) => e.slug)).size !== entries.length)
  throw Error("Duplicate detector");
const base = "https://consentui-beta.loiu92.workers.dev/docs/detectors.html";
const head = `<!doctype html>
<html lang="en">
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Tracker detection directory · ConsentUI</title>
  <link rel="icon" href="mark.svg" />
  <link rel="stylesheet" href="demo.css" />
  <script src="theme.js"></script>
  <meta name="description" content="Browse ${entries.length} ConsentUI detection rules for analytics, ads, replay, browser monitoring, booking engines and embeds. Search by vendor, cookie or domain." />
  <link rel="canonical" href="${base}" />
  <link rel="stylesheet" href="detectors.css" />
  <link rel="stylesheet" href="library.css" />
  <script src="detectors.js" defer></script>
  <script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "ItemList", name: "ConsentUI detection directory", numberOfItems: entries.length, itemListElement: entries.map(({ name, slug }, i) => ({ "@type": "ListItem", position: i + 1, name, url: new URL("trackers/"+slug+".html",base).href })) }).replaceAll("<", "\\u003c")}</script>
  <body class="library">
    <a class="skip" href="#main">Skip to content</a>
    ${siteHeader}
`;
const markup =
  head +
  `    <main id="main" class="catalog">
      <div class="intro">
        <small>Detection directory · v${version}</small>
        <h1>What can ConsentUI detect?</h1>
        <p>Explore ${entries.length} detection rules. One service can have several signals. A match tells you what to investigate, not whether a visitor was tracked.</p>
        <a href="checker.html">Check a site →</a> · <a href="cookies/">Cookie index →</a> · <a href="guide.html">Installation guide →</a> · <a href="https://github.com/L92-Labs/consentui/blob/main/SCANNING.md">Run a scan ↗</a>
      </div>
      <form hidden role="search">
        <label>Search the directory<input type="search" placeholder="Try GA4, _dd_s or posthog.com" autocomplete="off"></label>
        <label>Category<select><option value="">All categories</option>${Object.entries(
          titles,
        )
          .map(([id, t]) => `<option value="${id}">${t}</option>`)
          .join("")}</select></label>
        <button type="reset">Clear</button>
      </form>
      <p role="status">${entries.length} detection entries</p>
      <div class="entries">
${entries
  .map(
    ({
      name,
      slug,
      group,
      domains,
      cookies,
      detail,
    }) => `        <article id="${slug}" data-group="${group}">
          <header><h2><a href="trackers/${slug}.html">${esc(name)}</a></h2><span>${titles[group]}</span></header>
          ${detail ? `<p>${esc(detail)}</p>` : ""}
          ${domains.length ? `<div><b>Hosts</b> ${domains.map(esc).join(" · ")}</div>` : ""}
          ${cookies.length ? `<div><b>Storage names or prefixes</b> ${cookies.map(esc).join(" · ")}</div>` : ""}
        </article>`,
  )
  .join("\n")}
      </div>
      <section><h2>Additional clues in browser scans</h2>
      <p>Same-site requests can suggest a proxy. The scanner checks Google collection and tag paths, PostHog capture and replay, Vercel Analytics, Plausible, Sentry envelopes, Dynatrace agents and Datadog intake. Treat these as leads for manual review.</p>
      <p>Browser globals checked include DD_RUM, DD_LOGS, Sentry, posthog, clarity, dtrum, ADRUM and BOOMR. Code can be present without sending events. The CLI also checks consent commands, frames, image requests, IndexedDB and Cache Storage names.</p></section>
      <section><h2>How to interpret a match</h2><p>Host rules include subdomains. Storage rules match names, never values. Some use additional format checks. Booking links and embeds need manual review. A link alone does not mean a request was sent.</p>
      <p>Test the notice before a decision, after refusal, after acceptance, with analytics only and after withdrawal. The browser cannot see hidden downstream activity. <a href="https://github.com/L92-Labs/consentui/blob/main/COVERAGE.md">Review coverage limits ↗</a></p>
      <a href="detectors.json">Download the directory as JSON</a></section>
    </main>
    ${siteFooter('<a href="cookies/">Cookies</a><a href="markets/">Markets</a><a href="compare/">Compare</a><a href="integrations/">Integrations</a><a href="detectors.json">JSON</a>')}
  </body>
</html>
`;
for (const [file, value] of [
  ["docs/detectors.html", markup.replace("</html>", "<!-- " + attribution + " -->\n</html>").replace(/^ +$\n/gm, "")],
  ["docs/detectors.json", JSON.stringify({ version, attribution, entries }, null, 2) + "\n"],
]) {
  if (process.argv.includes("--check")) {
    if (read(file) !== value)
      throw Error("Stale " + file + ". Run npm run registry.");
  } else writeFileSync(file, value);
}
console.log(entries.length, "detector fixtures and directory entries checked");
guides(entries,process.argv.includes("--check"));
