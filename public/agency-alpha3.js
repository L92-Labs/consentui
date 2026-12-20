// Agency alpha.3: environment hierarchy, weighted technical score, a shared
// vendor library (browser-local) and a bulk QA plan download. Client-side only:
// reads the /agency/v19 payload, adds no routes and never writes to the API.
// QA plans are files for the operator to run by hand; nothing is published.

export const ENVIRONMENTS = ["production", "staging"];
const STAGING_HOST = /^(staging|stage|stg|dev|test|qa|preview|uat)[.-]|\.(staging|stage|dev|test|local|localhost)$|^localhost$|^127\./i;

export function environmentOf(site) {
  if (ENVIRONMENTS.includes(site?.environment)) return site.environment;
  let host = "";
  try {
    host = new URL(site?.origin || "").hostname;
  } catch {}
  return host && STAGING_HOST.test(host) ? "staging" : "production";
}

// Client › Brand › Environment › Site.
export function hierarchy(sites) {
  const clients = new Map();
  for (const s of sites) {
    const c = clients.get(String(s.client_id)) || { id: s.client_id, name: s.client, brands: new Map() };
    const b = c.brands.get(String(s.brand_id)) || { id: s.brand_id, name: s.brand, environments: {} };
    (b.environments[environmentOf(s)] ||= []).push(s);
    c.brands.set(String(s.brand_id), b);
    clients.set(String(s.client_id), c);
  }
  return [...clients.values()].map((c) => ({ ...c, brands: [...c.brands.values()] }));
}

// Penalty points per issue, out of 100. Evidence gaps cost most.
export const TECH_WEIGHTS = {
  "Not scanned at this revision": 40,
  "Monitoring needs review": 30,
  "Scan older than 7 days": 15,
  "No decisions in 30 days": 15,
  "Proposal awaiting approval": 5,
  "Unpublished draft": 5,
};
export function technicalScore(site) {
  const penalty = (site?.issues || []).reduce((n, i) => n + (TECH_WEIGHTS[i] ?? 10), 0);
  return Math.max(0, 100 - penalty);
}
// Production counts double; busier sites count more (log of 30-day decisions).
export function portfolioTechnicalScore(sites) {
  let sum = 0;
  let weight = 0;
  for (const s of sites) {
    const w = (environmentOf(s) === "production" ? 2 : 1) * (1 + Math.log10((s.total || 0) + 1));
    sum += technicalScore(s) * w;
    weight += w;
  }
  return weight ? Math.round(sum / weight) : null;
}

// Shared vendor library: plain text, bounded, deduplicated by name.
export const VENDOR_CATEGORIES = ["analytics", "marketing", "replay", "functional"];
const VENDOR_KEY = "consentui.agency.vendors.v1";
const clip = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
export function normalizeVendors(list) {
  const seen = new Set();
  const out = [];
  for (const v of Array.isArray(list) ? list : []) {
    const name = clip(v?.name, 60);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    const category = VENDOR_CATEGORIES.includes(v?.category) ? v.category : "functional";
    seen.add(key);
    out.push({ name, category, purpose: clip(v?.purpose, 160) });
    if (out.length >= 200) break;
  }
  return out.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}
export function loadVendors(store = globalThis.localStorage) {
  try {
    return normalizeVendors(JSON.parse(store?.getItem(VENDOR_KEY) || "[]"));
  } catch {
    return [];
  }
}
export function saveVendors(list, store = globalThis.localStorage) {
  const clean = normalizeVendors(list);
  try {
    store?.setItem(VENDOR_KEY, JSON.stringify(clean));
  } catch {}
  return clean;
}

// Authorized = present in the agency payload (server already applied grants).
export function authorizedSites(sites, ids) {
  const want = new Set([...ids].map(String));
  return sites.filter((s) => want.has(String(s.id)));
}

// Export origins only. Approval is a separate operator action.
export function queuePlan(sites) {
  const origins = [...new Set(sites.map(s => s.origin))];
  if (!origins.length || origins.length > 100) throw Error("Select 1–100 distinct sites.");
  return origins.map(origin => {
    const u = new URL(origin);
    if (u.origin !== origin || u.protocol !== "https:" || u.port)
      throw Error("Select only HTTPS sites on the default port.");
    return {origin, approved:false, runner:"agency", paths:["/"], profiles:["default"], devices:["desktop","mobile"]};
  });
}

// Markdown QA plan. Names, origins, checks and vendor list only: no ids,
// revisions, tokens, links or configuration.
export function qaPlan(sites, vendors, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  const lines = [
    `# Consent QA plan · ${day}`,
    "",
    "Manual checklist for the operator. Generated in the browser. This file changes nothing:",
    "no drafts, publications, scans or messages were created. Publish only through the approval flow.",
    "",
    `Sites: ${sites.length} · Portfolio technical score: ${portfolioTechnicalScore(sites) ?? "—"}/100`,
    "",
  ];
  const sorted = [...sites].sort(
    (a, b) => technicalScore(a) - technicalScore(b) || String(a.name).localeCompare(String(b.name)),
  );
  for (const s of sorted) {
    lines.push(
      `## ${clip(s.name, 120)} (${environmentOf(s)})`,
      `${clip(s.client, 80)} › ${clip(s.brand, 80)} · ${clip(s.origin, 200) || "no origin"} · technical score ${technicalScore(s)}/100`,
      "",
      "- [ ] Banner loads before any non-essential tag (private window, cleared storage)",
      "- [ ] Reject all: no analytics, marketing or replay requests fire",
      "- [ ] Accept all, then withdraw from the preferences link: tags stop",
    );
    for (const i of s.issues || []) lines.push(`- [ ] Resolve: ${i}`);
    for (const v of vendors)
      lines.push(`- [ ] ${v.name} (${v.category}) blocked until ${v.category === "functional" ? "needed" : "opt-in"}${v.purpose ? ": " + v.purpose : ""}`);
    lines.push("");
  }
  if (!vendors.length) lines.push("_No vendors in the shared library. Add them in Bulk QA to get per-vendor checks._", "");
  return lines.join("\n");
}

function el(parent, tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  parent.append(n);
  return n;
}
function field(parent, label, node) {
  const l = el(parent, "label", label, "a3-field");
  l.append(node);
  return node;
}

// Bulk QA panel: pick sites in the current view, edit the vendor library,
// download a plan. Never calls the API.
export function bulkPanel(parent, shown, now, download) {
  const box = el(parent, "details", null, "a3-bulk");
  el(box, "summary", `Bulk QA plan (${shown.length} sites in view)`);
  el(box, "p", "Pick sites, keep the vendor library current, then download a checklist. Nothing is published or sent.", "a3-note");
  const picked = new Set(shown.map((s) => String(s.id)));
  const list = el(box, "fieldset", null, "a3-sites");
  el(list, "legend", "Sites");
  const count = el(box, "p", null, "a3-count");
  count.setAttribute("aria-live", "polite");
  const update = () => (count.textContent = `${picked.size} of ${shown.length} selected`);
  for (const s of shown) {
    const l = el(list, "label");
    const c = document.createElement("input");
    c.type = "checkbox";
    c.checked = true;
    c.onchange = () => (c.checked ? picked.add(String(s.id)) : picked.delete(String(s.id)), update());
    l.append(c, ` ${s.name} · ${environmentOf(s)} · ${technicalScore(s)}/100`);
  }
  update();
  let vendors = loadVendors();
  const lib = el(box, "div", null, "a3-vendors");
  el(lib, "h5", "Shared vendor library");
  const rows = el(lib, "ul");
  const paintVendors = () => {
    rows.replaceChildren();
    if (!vendors.length) el(rows, "li", "No vendors yet.", "a3-note");
    vendors.forEach((v, i) => {
      const li = el(rows, "li");
      el(li, "span", `${v.name} · ${v.category}${v.purpose ? " · " + v.purpose : ""}`);
      const rm = el(li, "button", "Remove");
      rm.type = "button";
      rm.setAttribute("aria-label", "Remove vendor " + v.name);
      rm.onclick = () => ((vendors = saveVendors(vendors.filter((_, j) => j !== i))), paintVendors());
    });
  };
  paintVendors();
  const form = el(lib, "div", null, "a3-row");
  const name = field(form, "Vendor", document.createElement("input"));
  name.maxLength = 60;
  const cat = field(form, "Category", document.createElement("select"));
  for (const c of VENDOR_CATEGORIES) el(cat, "option", c).value = c;
  const purpose = field(form, "Purpose", document.createElement("input"));
  purpose.maxLength = 160;
  const add = el(form, "button", "Add vendor");
  add.type = "button";
  add.onclick = () => {
    if (!name.value.trim()) return name.focus();
    vendors = saveVendors([...vendors, { name: name.value, category: cat.value, purpose: purpose.value }]);
    name.value = purpose.value = "";
    paintVendors();
  };
  const go = el(box, "button", "Download QA plan", "a3-primary");
  go.type = "button";
  go.onclick = () => {
    const chosen = authorizedSites(shown, picked);
    if (!chosen.length) return (count.textContent = "Select at least one site.");
    download(`qa-plan-${new Date(now).toISOString().slice(0, 10)}.md`, "text/markdown;charset=utf-8", qaPlan(chosen, vendors, now));
  };
  const batch = el(box, "button", "Export scan queue");
  batch.type = "button";
  batch.onclick = () => {
    try {
      const plans = queuePlan(authorizedSites(shown, picked));
      download("consentui-queue.json", "application/json", JSON.stringify(plans, null, 2));
      count.textContent = "Review each origin and approve it before running the operator queue.";
    } catch (error) { count.textContent = error.message; }
  };
  return box;
}
