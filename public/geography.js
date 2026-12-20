import { markets, marketFor, resolvePolicy, resolveLocale } from "./index.js";
import paths from "./world.js";

const names = new Intl.DisplayNames("en", { type: "region" });
const templates = markets.flatMap((m) => m.regions);
const label = (c) =>
  c.includes("-")
    ? c + " · " + (marketFor(c)?.name || "Subdivision")
    : c + " · " + names.of(c);
export function geography(root, project, open) {
  const c = project.config;
  const codes = [
    ...new Set([
      ...templates,
      ...Object.keys(paths),
      ...(c.rules || []).flatMap((r) => r.regions),
    ]),
  ].sort();
  const gaps = templates.filter((code) => !resolvePolicy(c, code).ruleId);
  root.innerHTML = `<h3>Policy explorer</h3>
 <div class="geo-grid"><div><svg viewBox="0 0 1080 540" aria-hidden="true"></svg>
 <small><i></i> Regional override · Gray uses base · Orange selected<br>Natural Earth 1:110m · Small territories may be omitted. Select subdivisions below.</small></div>
 <div><label>Simulate market<select></select></label>
 <label><input type="checkbox"> Global Privacy Control</label>
 <div aria-live="polite"></div><button type="button">Edit notice</button></div></div>
 <details><summary></summary><div class="geo-gaps"></div></details>
 <details class="regulatory-links"><summary>Regulatory updates and registered CMPs</summary>
 <p>Check publication dates and scope before changing a rule. These links do not update your configuration.</p>
 <a href="https://www.edpb.europa.eu/news_en" target="_blank" rel="noopener noreferrer">EDPB news</a> ·
 <a href="https://oag.ca.gov/privacy/ccpa" target="_blank" rel="noopener noreferrer">California Attorney General · CCPA and GPC</a>
 <p>Already using a registered CMP? In Install, open “Already using a registered TCF provider?” Use its read-only connector instead of installing a second banner. Keep the provider as the sole source of TCF signals.</p>
 <a href="https://iabeurope.eu/join-the-tcf/" target="_blank" rel="noopener noreferrer">IAB Europe · Registration</a></details>
 <p>Routing preview only. A base notice may be intentional. Review local requirements before publishing.</p>`;
  const svg = root.querySelector("svg"),
    select = root.querySelector("select"),
    gpc = root.querySelector("input"),
    result = root.querySelector("[aria-live]");
  for (const code of codes) select.add(new Option(label(code), code));
  const shapes = new Map();
  for (const [code, d] of Object.entries(paths)) {
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", d);
    path.setAttribute("fill-rule", "evenodd");
    const title = document.createElementNS(svg.namespaceURI, "title");
    title.textContent = label(code);
    path.append(title);
    path.classList.toggle("override", !!resolvePolicy(c, code).ruleId);
    path.onclick = () => show(code);
    shapes.set(code, path);
    svg.append(path);
  }
  function show(code) {
    select.value = code;
    for (const [key, path] of shapes)
      path.classList.toggle("picked", code.split("-")[0] === key);
    const policy = resolvePolicy(c, code),
      market = marketFor(code);
    const rule = c.rules?.[policy.ruleId - 1];
    const locale = policy.locale || c.locale || "en";
    const purposes = policy.purposes.filter(
      (p) => !gpc.checked || p !== "marketing",
    );
    result.replaceChildren();
    for (const line of [
      rule
        ? "Rule " +
          policy.ruleId +
          " · " +
          (rule.regions.includes(code)
            ? code
            : code.split("-")[0] + " fallback")
        : "Base notice",
      resolveLocale(locale) +
        (locale === "auto" ? " (this browser)" : "") +
        " · " +
        policy.expiresInDays +
        " days",
      "Optional purposes · " + (purposes.join(", ") || "None"),
      gpc.checked && policy.purposes.includes("marketing")
        ? "GPC blocks marketing."
        : "",
      policy.saleOptOut && policy.purposes.includes("marketing")
        ? "Sale and sharing opt-out shown."
        : "",
      "Privacy link · " +
        (policy.privacyUrl || c.privacyUrl || "Missing — add a link"),
      gpc.checked
        ? policy.purposes.includes("marketing")
          ? "Check that marketing tags stop. Verify server forwarding and other vendor flows separately."
          : "No marketing purpose configured. GPC leaves these choices unchanged."
        : "",
      market && !rule?.regions.includes(code)
        ? "Consider a " + code + " override under Regional overrides if the inherited notice needs local changes."
        : "",
      market && market.locale !== "auto" && market.locale !== locale
        ? "Preview " + market.locale + " for " + market.name + " and check the vendor text and policy link."
        : "",
      !c.copy?.[resolveLocale(locale)]
        ? "Default wording in use. Review the heading and introduction under Notice translations."
        : "",
      market?.review ||
        "No template. Review disclosures and refusal controls for this market.",
    ]) {
      if (!line) continue;
      const p = document.createElement("p");
      p.textContent = line;
      result.append(p);
    }
  }
  select.onchange = gpc.onchange = () => show(select.value);
  root.querySelector("button").onclick = () => open(project, "settings");
  root.querySelector("summary").textContent =
    gaps.length +
    " of " +
    templates.length +
    " template regions use the base notice";
  for (const code of gaps) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = code;
    b.title = label(code);
    b.onclick = () => {
      show(code);
      select.focus();
    };
    root.querySelector(".geo-gaps").append(b);
  }
  show(c.rules?.[0]?.regions[0] || "FR");
}
