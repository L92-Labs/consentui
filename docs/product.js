import { mountConsent } from "./index.js";
const get = (id) => document.getElementById(id);
const repo = "https://github.com/L92-Labs/consentui/blob/main/";
const resources = [
  ["Free consent checker and Google Consent Mode debugger","checker.html"],
  ["Tracker and cookie directory","detectors.html"],
  ["Regional implementation guides","markets/"],
  ["Integration examples","integrations/"],
  ["Open-source comparisons","compare/"],
  ["Install your first notice", "guide.html"],
  ["Agent setup · MCP accounts and drafts", repo + "AGENT-SETUP.md"],
  ["Self-hosting · Node and Workers", repo + "PLATFORM.md"],
  ["Monitoring · screenshots and alerts", repo + "SCANNING.md"],
  ["Regional rules and translation review", repo + "MARKETS.md"],
  ["API and webhook playground", "developers.html"],
  ["Workspaces, passkeys and approval", repo + "ENTERPRISE.md"],
  ...["PostHog", "GA4", "GTM", "Meta Pixel", "Clarity", "Plausible"].map(
    (name) => [name + " · tracker setup", repo + "V1.2.md"],
  ),
  ...[
    "WordPress",
    "Vue",
    "Nuxt",
    "Angular",
    "Svelte",
    "Shopify",
    "Webflow",
    "Framer",
  ].map((name) => [name + " · integration", repo + "INTEGRATIONS.md"]),
];
function search() {
  const query = get("search").value.toLowerCase().trim();
  const found = resources.filter(([name]) =>
    name.toLowerCase().includes(query),
  );
  get("matches").textContent = found.length + " matches";
  get("resources").replaceChildren(
    ...found.map(([name, href, summary]) => {
      if (summary) {
        const details = document.createElement("details"),
          title = document.createElement("summary"),
          p = document.createElement("p");
        title.textContent = name;
        p.textContent = summary;
        details.append(title, p);
        return details;
      }
      const a = document.createElement("a");
      a.textContent = name;
      a.href = href;
      return a;
    }),
  );
}
get("search").oninput = search;
search();
fetch("openapi.json")
  .then((r) => r.json())
  .then(({ paths }) => {
    for (const [path, methods] of Object.entries(paths))
      for (const [method, op] of Object.entries(methods))
        if (op.summary)
          resources.push([
            method.toUpperCase() + " " + path,
            null,
            op.description || op.summary,
          ]);
    search();
  })
  .catch(() => {
    get("matches").textContent += " · API index unavailable";
  });
let preview;
for (const [label, layout, font, radius, accent] of [
  ["Evergreen", "panel", "system", 18, "#14533c"],
  ["Ledger", "bar", "mono", 4, "#24365b"],
  ["Journal", "modal", "serif", 12, "#873924"],
  ["Studio", "drawer", "system", 0, "#513886"],
]) {
  const brand = { layout, font, radius, accent };
  const card = document.createElement("article"),
    name = document.createElement("h3"),
    tryIt = document.createElement("button"),
    download = document.createElement("a");
  name.textContent = label + " · " + layout;
  tryIt.textContent = "Preview " + label;
  tryIt.style.backgroundColor = accent;
  tryIt.style.color = "white";
  tryIt.onclick = () => {
    preview?.destroy();
    preview = mountConsent(
      {
        brand,
        volatile: true,
        policyVersion: "gallery",
        vendors: "Example analytics service. No tracking in this preview.",
        privacyUrl: "#plans",
        purposes: ["analytics"],
        onChange() {},
      },
      get("sandbox"),
    );
  };
  download.download = "consentui-" + layout + ".json";
  download.href = URL.createObjectURL(
    new Blob([JSON.stringify(brand)], { type: "application/json" }),
  );
  download.textContent = "Download JSON";
  card.append(name, tryIt, download);
  get("styles").append(card);
}
