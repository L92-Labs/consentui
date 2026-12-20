// Agency dashboard section: 2.0 command center, plus 1.9 hierarchy, portfolio
// health, policy inheritance, approvals, white-label branding and client access.
import { environmentOf, technicalScore, portfolioTechnicalScore, bulkPanel } from "./agency-alpha3.js";
const date = (t) => new Date(t).toISOString().slice(0, 10);
function el(parent, tag, text, cls) {
  const node = parent.ownerDocument.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  parent.append(node);
  return node;
}
function button(parent, text, fn) {
  const b = el(parent, "button", text);
  b.type = "button";
  b.onclick = async () => {
    b.disabled = true;
    try {
      await fn();
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
function select(parent, label, options, value) {
  const s = el(parent, "select");
  s.setAttribute("aria-label", label);
  for (const [v, t] of options) {
    const o = el(s, "option", t);
    o.value = v;
  }
  if (value != null) s.value = value;
  return s;
}
function input(parent, label, type = "text") {
  const i = el(parent, "input");
  i.type = type;
  i.placeholder = label;
  i.setAttribute("aria-label", label);
  return i;
}
const themes = [
  ["auto", "Auto theme"],
  ["light", "Light"],
  ["dark", "Dark"],
];
const positions = [
  ["left", "Left"],
  ["center", "Center"],
  ["right", "Right"],
];
const statusText = {
  healthy: "Healthy",
  review: "Review",
  attention: "Attention",
};

// Plain-text, CSP-locked document. Users choose Save as PDF in the print dialog.
export function healthDocument(doc, { clients, brand, now }) {
  const out = doc.implementation.createHTMLDocument(
    brand.name + " · Portfolio health",
  );
  const policy = el(out.head, "meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content =
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  el(
    out.head,
    "style",
    `body{font:14px/1.5 system-ui;color:#182d28;max-width:900px;margin:0 auto;padding:32px}header{border-top:6px solid var(--accent);padding-top:16px}h1{font:normal 32px/1.1 Georgia;margin:20px 0 4px}h2{margin:24px 0 4px;font-size:18px}h3{margin:12px 0 4px;font-size:15px}table{width:100%;border-collapse:collapse}td,th{text-align:left;border-bottom:1px solid #cad6d1;padding:4px 6px;vertical-align:top}.attention{color:#8a1c1c}.review{color:#7a5300}footer{margin-top:24px;color:#435c55}@media print{body{padding:0}header{print-color-adjust:exact;-webkit-print-color-adjust:exact}tr{break-inside:avoid}}`,
  );
  out.body.style.setProperty("--accent", brand.color);
  el(el(out.body, "header"), "b", brand.name);
  el(out.body, "h1", "Portfolio health");
  el(out.body, "p", "Generated " + date(now) + " · last 30 days, current revisions");
  for (const client of clients) {
    el(
      out.body,
      "h2",
      `${client.name} · ${client.healthy} healthy · ${client.review} to review · ${client.attention} need attention`,
    );
    for (const b of client.brands) {
      el(out.body, "h3", b.name);
      const table = el(out.body, "table");
      const head = el(el(table, "thead"), "tr");
      for (const h of ["Site", "Status", "Decisions", "Opted in", "Notes"])
        el(head, "th", h);
      const body = el(table, "tbody");
      for (const s of b.sites) {
        const row = el(body, "tr");
        el(row, "td", s.name + (s.origin ? " · " + s.origin : ""));
        el(row, "td", statusText[s.status], s.status);
        el(row, "td", String(s.total));
        el(
          row,
          "td",
          s.total ? Math.round((s.granted * 100) / s.total) + "%" : "—",
        );
        el(row, "td", s.issues.join(" · ") || "No issues");
      }
    }
  }
  if (brand.footer) el(out.body, "footer", brand.footer);
  else if (!brand.hide_vendor) el(out.body, "footer", "Prepared with ConsentUI");
  return out;
}
export function printDocument(out) {
  const frame = document.createElement("iframe");
  frame.title = "Print preview";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  frame.setAttribute("sandbox", "allow-modals allow-same-origin");
  frame.srcdoc = "<!doctype html>" + out.documentElement.outerHTML;
  frame.onload = () => {
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 60000);
  };
  document.body.append(frame);
}

// Agency 2.0 command center: cross-client comparison, prioritised problems,
// filters, a selected-client branded summary and a safe export. Client-side only:
// it reads the same /agency/v19 payload and adds no routes or dependencies.
const severity = {
  "Not scanned at this revision": [100, "Run a scan at the current revision"],
  "Monitoring needs review": [80, "Open the latest scan and resolve the failing check"],
  "Scan older than 7 days": [60, "Rescan to refresh evidence"],
  "No decisions in 30 days": [50, "Check the banner is installed and loading"],
  "Proposal awaiting approval": [30, "Follow up with the client reviewer"],
  "Unpublished draft": [20, "Publish or roll back the draft"],
};
const rank = { attention: 0, review: 1, healthy: 2 };
const pct = (a, b) => (b ? Math.round((a * 100) / b) : null);
const fmtPct = (v) => (v == null ? "—" : v + "%");
const fold = (v) => String(v ?? "").toLowerCase();

// Every issue becomes one ranked problem. Higher weight first, then traffic, then name.
export function rankProblems(sites) {
  const out = [];
  for (const s of sites)
    for (const issue of s.issues || []) {
      const [weight, action] = severity[issue] || [10, "Review this site"];
      const impact = Math.min(20, Math.round(Math.log10((s.total || 0) + 1) * 8));
      out.push({ site: s, issue, action, score: weight + impact });
    }
  return out.sort(
    (a, b) => b.score - a.score || String(a.site.name).localeCompare(b.site.name),
  );
}

function portfolioRates(clients) {
  const sum = (key) => clients.reduce((n, c) => n + c[key], 0);
  return {
    score: pct(sum("healthy"), sum("sites")),
    optIn: pct(sum("granted"), sum("total")),
  };
}

export function compareClients(sites) {
  const groups = new Map();
  for (const s of sites) {
    const c = groups.get(s.client_id) || {
      id: s.client_id,
      name: s.client,
      sites: 0,
      healthy: 0,
      review: 0,
      attention: 0,
      total: 0,
      granted: 0,
      problems: 0,
    };
    c.sites++;
    c[s.status]++;
    c.total += s.total || 0;
    c.granted += s.granted || 0;
    c.problems += (s.issues || []).length;
    groups.set(s.client_id, c);
  }
  const all = [...groups.values()];
  const avg = portfolioRates(all).optIn;
  return all
    .map((c) => {
      const score = pct(c.healthy, c.sites);
      const optIn = pct(c.granted, c.total);
      return { ...c, score, optIn, delta: optIn == null || avg == null ? null : optIn - avg };
    })
    .sort((a, b) => a.score - b.score || b.attention - a.attention || a.name.localeCompare(b.name));
}

export function filterSites(sites, { q = "", client = "", status = "", issue = "", env = "" } = {}) {
  const needle = fold(q).trim();
  return sites.filter(
    (s) =>
      (!client || String(s.client_id) === String(client)) &&
      (!status || s.status === status) &&
      (!env || environmentOf(s) === env) &&
      (!issue || (s.issues || []).includes(issue)) &&
      (!needle ||
        [s.name, s.origin, s.brand, s.client, ...(s.issues || [])].some((v) =>
          fold(v).includes(needle),
        )),
  );
}

// Spreadsheet-safe cell: neutralise formula triggers, quote everything.
export function csvCell(v) {
  let s = String(v ?? "").replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
// No ids, revisions, tokens or drafts content: names, origins, counts and checks only.
export function exportRows(sites) {
  return sites.map((s) => ({
    client: s.client,
    brand: s.brand,
    site: s.name,
    origin: s.origin || "",
    status: s.status,
    decisions: s.total || 0,
    opt_in_percent: pct(s.granted || 0, s.total || 0) ?? "",
    issues: (s.issues || []).join("; "),
  }));
}
export function toCsv(sites) {
  const rows = exportRows(sites);
  const head = ["client", "brand", "site", "origin", "status", "decisions", "opt_in_percent", "issues"];
  return [head.join(","), ...rows.map((r) => head.map((k) => csvCell(r[k])).join(","))].join("\r\n") + "\r\n";
}
function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : "#225533");

// One client, branded, CSP-locked, plain text. Save as PDF from the print dialog.
export function clientSummaryDocument(doc, { client, sites, portfolio, brand, now }) {
  const out = doc.implementation.createHTMLDocument(`${brand.name} · ${client.name} summary`);
  const policy = el(out.head, "meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  el(
    out.head,
    "style",
    `body{font:13px/1.5 system-ui;color:#182d28;max-width:900px;margin:0 auto;padding:32px}header{border-top:6px solid var(--accent);padding-top:14px;display:flex;justify-content:space-between;gap:12px}h1{font:normal 30px/1.15 Georgia;margin:18px 0 4px}h2{margin:22px 0 6px;font-size:16px}.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:16px 0}.kpis div{border:1px solid #cad6d1;border-radius:8px;padding:8px}.kpis b{display:block;font-size:20px}table{width:100%;border-collapse:collapse}td,th{text-align:left;border-bottom:1px solid #cad6d1;padding:4px 6px;vertical-align:top}.attention{color:#8a1c1c}.review{color:#7a5300}.healthy{color:#1d6b46}footer{margin-top:24px;color:#435c55}@media print{body{padding:0}header,.kpis{print-color-adjust:exact;-webkit-print-color-adjust:exact}tr,.kpis{break-inside:avoid}}`,
  );
  out.body.style.setProperty("--accent", safeColor(brand.color));
  const head = el(out.body, "header");
  el(head, "b", brand.name);
  el(head, "span", "Generated " + date(now));
  el(out.body, "h1", client.name + " · Consent summary");
  el(out.body, "p", "Last 30 days, current revisions. Aggregate counts only.");
  const k = el(out.body, "div", null, "kpis");
  for (const [label, value] of [
    ["Health score", fmtPct(client.score)],
    ["Sites", String(client.sites)],
    ["Opt-in rate", fmtPct(client.optIn)],
    ["Open problems", String(client.problems)],
  ]) {
    const d = el(k, "div");
    el(d, "b", value);
    el(d, "span", label);
  }
  if (portfolio.length > 1) {
    el(out.body, "h2", "Against the portfolio");
    const t = el(out.body, "table");
    const hr = el(el(t, "thead"), "tr");
    for (const h of ["Measure", client.name, "Portfolio average"]) el(hr, "th", h);
    const tb = el(t, "tbody");
    const avg = portfolioRates(portfolio);
    for (const [label, key] of [["Health score", "score"], ["Opt-in rate", "optIn"]]) {
      const r = el(tb, "tr");
      el(r, "td", label);
      el(r, "td", fmtPct(client[key]));
      el(r, "td", fmtPct(avg[key]));
    }
  }
  const problems = rankProblems(sites);
  el(out.body, "h2", "Priorities");
  if (!problems.length) el(out.body, "p", "No open problems.");
  else {
    const ol = el(out.body, "ol");
    for (const p of problems) el(ol, "li", `${p.site.name} — ${p.issue}. Next: ${p.action}.`);
  }
  el(out.body, "h2", "Sites");
  const t = el(out.body, "table");
  const hr = el(el(t, "thead"), "tr");
  for (const h of ["Brand", "Site", "Status", "Decisions", "Opted in"]) el(hr, "th", h);
  const tb = el(t, "tbody");
  for (const s of sites) {
    const r = el(tb, "tr");
    el(r, "td", s.brand);
    el(r, "td", s.name + (s.origin ? " · " + s.origin : ""));
    el(r, "td", statusText[s.status], s.status);
    el(r, "td", String(s.total || 0));
    el(r, "td", fmtPct(pct(s.granted || 0, s.total || 0)));
  }
  if (brand.footer) el(out.body, "footer", brand.footer);
  else if (!brand.hide_vendor) el(out.body, "footer", "Prepared with ConsentUI");
  return out;
}

function commandCenter(body, state, filters, rerender) {
  const sites = [...state.sites].sort(
    (a, b) => rank[a.status] - rank[b.status] || String(a.name).localeCompare(b.name),
  );
  const brand = state.whitelabel || { name: "Portfolio", color: "#225533" };
  const box = el(body, "section", null, "pf20");
  box.setAttribute("aria-labelledby", "pf20-title");
  const top = el(box, "div", null, "pf20-top");
  const h = el(top, "h3", "Portfolio command center");
  h.id = "pf20-title";
  el(top, "small", "Live · last 30 days · generated " + date(state.now));
  if (!sites.length) {
    el(box, "p", "Assign sites to brands to compare clients here.", "pf20-empty");
    return;
  }
  // Filters
  const bar = el(box, "div", null, "pf20-filters");
  bar.setAttribute("role", "search");
  const q = input(bar, "Search sites, origins, brands or issues", "search");
  q.value = filters.q;
  const clients = [...new Map(sites.map((s) => [String(s.client_id), s.client])).entries()];
  const client = select(bar, "Client filter", [["", "All clients"], ...clients], filters.client);
  const status = select(
    bar,
    "Status filter",
    [["", "Any status"], ["attention", "Attention"], ["review", "Review"], ["healthy", "Healthy"]],
    filters.status,
  );
  const issue = select(
    bar,
    "Issue filter",
    [["", "Any issue"], ...Object.keys(severity).map((k) => [k, k])],
    filters.issue,
  );
  const env = select(
    bar,
    "Environment filter",
    [["", "All environments"], ["production", "Production"], ["staging", "Staging"]],
    filters.env,
  );
  const clear = button(bar, "Clear", () => {
    Object.assign(filters, { q: "", client: "", status: "", issue: "", env: "" });
    rerender();
  });
  clear.className = "pf20-ghost";
  const view = el(box, "div", null, "pf20-view");
  const apply = () => {
    Object.assign(filters, {
      q: q.value,
      client: client.value,
      status: status.value,
      issue: issue.value,
      env: env.value,
    });
    paint();
  };
  q.oninput = apply;
  for (const s of [client, status, issue, env]) s.onchange = apply;

  function paint() {
    view.replaceChildren();
    const shown = filterSites(sites, filters);
    const totals = shown.reduce(
      (n, s) => ({
        ...n,
        [s.status]: n[s.status] + 1,
        total: n.total + (s.total || 0),
        granted: n.granted + (s.granted || 0),
      }),
      { healthy: 0, review: 0, attention: 0, total: 0, granted: 0 },
    );
    const kpis = el(view, "div", null, "pf20-kpis");
    for (const [label, value, cls] of [
      ["Sites in view", `${shown.length} of ${sites.length}`],
      ["Need attention", totals.attention, totals.attention ? "attention" : ""],
      ["To review", totals.review, totals.review ? "review" : ""],
      ["Healthy", totals.healthy, "healthy"],
      ["Opt-in rate", fmtPct(pct(totals.granted, totals.total))],
      ["Technical score", (() => { const t = portfolioTechnicalScore(shown); return t == null ? "—" : t + "/100"; })()],
    ]) {
      const k = el(kpis, "div", null, "pf20-kpi " + (cls || ""));
      el(k, "b", String(value));
      el(k, "span", label);
    }
    el(view, "p", `${shown.length} ${shown.length === 1 ? "site matches" : "sites match"}.`, "pf20-count").setAttribute("aria-live", "polite");

    // Cross-client comparison
    const cmp = compareClients(shown);
    const all = compareClients(sites);
    const wrap = el(view, "div", null, "pf20-compare");
    el(wrap, "h4", "Client comparison");
    const scroll = el(wrap, "div", null, "pf20-scroll");
    scroll.tabIndex = 0;
    scroll.setAttribute("aria-label", "Client comparison table");
    const table = el(scroll, "table");
    const hr = el(el(table, "thead"), "tr");
    for (const t of ["Client", "Health", "Sites", "Attention", "Review", "Decisions", "Opt-in", "vs avg", ""])
      el(hr, "th", t).scope = "col";
    const tb = el(table, "tbody");
    for (const c of cmp) {
      const r = el(tb, "tr");
      r.dataset.client = c.id;
      if (String(c.id) === filters.client) r.className = "selected";
      el(r, "th", c.name).scope = "row";
      const hc = el(r, "td");
      const meter = el(hc, "span", null, "pf20-meter");
      meter.setAttribute("role", "img");
      meter.setAttribute("aria-label", `Health ${fmtPct(c.score)}`);
      el(meter, "i").style.width = (c.score || 0) + "%";
      el(hc, "span", " " + fmtPct(c.score));
      el(r, "td", String(c.sites));
      el(r, "td", String(c.attention), c.attention ? "attention" : "");
      el(r, "td", String(c.review), c.review ? "review" : "");
      el(r, "td", String(c.total));
      el(r, "td", fmtPct(c.optIn));
      el(r, "td", c.delta == null ? "—" : (c.delta > 0 ? "+" : "") + c.delta + " pts", c.delta < 0 ? "review" : "");
      const act = el(r, "td", null, "pf20-actions");
      if (String(c.id) !== filters.client)
        button(act, "Focus", () => {
          filters.client = String(c.id);
          rerender();
        }).setAttribute("aria-label", "Focus " + c.name);
      button(act, "Summary PDF", () =>
        printDocument(
          clientSummaryDocument(document, {
            client: all.find((x) => x.id === c.id),
            sites: sites.filter((s) => s.client_id === c.id),
            portfolio: all,
            brand,
            now: state.now,
          }),
        ),
      ).setAttribute("aria-label", "Print or save summary PDF for " + c.name);
    }

    // Prioritised problems
    const probs = rankProblems(shown);
    const pr = el(view, "div", null, "pf20-problems");
    el(pr, "h4", `Priorities (${probs.length})`);
    if (!probs.length) el(pr, "p", "No open problems in this view.", "pf20-empty");
    const ol = el(pr, "ol");
    const limit = filters.all ? probs.length : 8;
    for (const p of probs.slice(0, limit)) {
      const li = el(ol, "li");
      el(li, "span", statusText[p.site.status], "chip " + p.site.status);
      const txt = el(li, "div");
      el(txt, "strong", p.issue);
      el(txt, "span", ` · ${environmentOf(p.site)} · tech ${technicalScore(p.site)}/100`, "a3-meta");
      el(txt, "span", ` · ${p.site.name} · ${p.site.client} › ${p.site.brand}`);
      el(txt, "small", "Next: " + p.action);
    }
    if (probs.length > 8)
      button(pr, filters.all ? "Show top 8" : `Show all ${probs.length}`, () => {
        filters.all = !filters.all;
        paint();
      }).className = "pf20-ghost";

    // Bulk QA plan (download only)
    bulkPanel(view, shown, state.now, download);

    // Export
    const ex = el(view, "div", null, "pf20-export");
    button(ex, "Export CSV", () =>
      download(`portfolio-${date(state.now)}.csv`, "text/csv;charset=utf-8", toCsv(shown)),
    );
    button(ex, "Export JSON", () =>
      download(
        `portfolio-${date(state.now)}.json`,
        "application/json",
        JSON.stringify({ generated: date(state.now), sites: exportRows(shown) }, null, 2),
      ),
    );
    el(ex, "small", "Exports the filtered view: names, origins, counts and checks. No ids, links or settings.");
  }
  paint();
}

export function setupAgency19(root, api) {
  let state, folders;
  const filters = { q: "", client: "", status: "", issue: "", env: "", all: false };
  const say = el(root, "p", null, "agency19-status");
  say.setAttribute("role", "status");
  const body = el(root, "div", null, "agency19");
  async function run(fn, done) {
    try {
      const result = await fn();
      say.textContent = done ? done(result) : "Saved.";
      await load();
      return result;
    } catch {
      say.textContent = "Not saved. Check access, current grants and inputs.";
    }
  }
  async function load() {
    try {
      [state, { folders }] = await Promise.all([
        api("agency/v19"),
        api("agency"),
      ]);
    } catch {
      body.replaceChildren();
      el(body, "p", "Agency 1.9 tools are unavailable on this server.");
      return;
    }
    body.replaceChildren();
    render();
  }
  function render() {
    commandCenter(body, state, filters, () => {
      body.replaceChildren();
      render();
    });
    const brandOptions = state.brands.map((b) => [
      b.id,
      (folders.find((f) => f.id === b.folder)?.name || "Client") + " › " + b.name,
    ]);
    // Portfolio health
    const health = el(body, "section", null, "agency19-health");
    el(health, "h3", "Portfolio health");
    const totals = state.sites.reduce(
      (n, s) => ({ ...n, [s.status]: (n[s.status] || 0) + 1 }),
      {},
    );
    el(
      health,
      "p",
      `${state.sites.length} sites · ${totals.healthy || 0} healthy · ${totals.review || 0} to review · ${totals.attention || 0} need attention`,
    );
    button(health, "Print or save health PDF", () =>
      printDocument(
        healthDocument(document, {
          clients: state.clients,
          now: state.now,
          brand: state.whitelabel || {
            name: "Portfolio",
            color: "#225533",
          },
        }),
      ),
    );
    for (const client of state.clients) {
      const c = el(health, "details", null, "agency19-client");
      c.open = client.attention > 0;
      el(
        c,
        "summary",
        `${client.name} · ${client.healthy}/${client.healthy + client.review + client.attention} healthy`,
      );
      for (const b of client.brands) {
        const brand = state.brands.find((x) => x.id === b.id);
        const box = el(c, "div", null, "agency19-brand");
        el(box, "h4", b.name);
        const policy = el(box, "div", null, "client-tools");
        const theme = select(policy, "Brand theme", themes, brand?.theme);
        const position = select(policy, "Brand position", positions, brand?.position);
        button(policy, "Save policy", () =>
          run(() =>
            api("agency/v19/policy", "POST", {
              brand: b.id,
              theme: theme.value,
              position: position.value,
            }),
          ),
        );
        button(policy, "Apply to brand sites", () =>
          run(
            () => api("agency/v19/inherit", "POST", { brand: b.id }),
            (r) =>
              `Drafts staged for ${r.applied} sites.` +
              (r.skipped.length
                ? " Skipped with existing drafts: " +
                  r.skipped.map((s) => s.name).join(", ")
                : ""),
          ),
        );
        const list = el(box, "ul", null, "agency19-sites");
        for (const s of b.sites) {
          const li = el(list, "li");
          el(li, "span", statusText[s.status], "chip " + s.status);
          el(li, "span", ` ${s.name} · ${s.total} decisions`);
          if (s.issues.length) el(li, "small", s.issues.join(" · "));
          if (s.draft)
            button(li, "Roll back draft", () =>
              run(
                () => api("agency/v19/rollback", "POST", { project: s.id }),
                () => "Draft removed. Live settings unchanged.",
              ),
            );
          button(li, "Remove from brand", () =>
            run(() =>
              api("agency/v19/sites", "POST", { project: s.id, brand: null }),
            ),
          );
        }
      }
    }
    // Hierarchy setup
    const setup = el(body, "details", null, "agency19-setup");
    el(setup, "summary", "Clients, brands and sites");
    const make = el(setup, "div", null, "client-tools");
    const folder = select(
      make,
      "Client",
      folders.map((f) => [f.id, f.name]),
    );
    const name = input(make, "Brand name");
    button(make, "Add brand", () =>
      run(() =>
        api("agency/v19/brands", "POST", {
          folder: folder.value,
          name: name.value,
          theme: "auto",
          position: "right",
        }),
      ),
    );
    if (!folders.length)
      el(setup, "p", "Create a client folder and move a workspace into it first.");
    for (const b of state.brands)
      button(setup, "Remove brand " + b.name, () =>
        run(() => api("agency/v19/brands/" + b.id, "DELETE")),
      );
    if (state.unassigned.length && brandOptions.length) {
      el(setup, "h4", "Unassigned sites");
      for (const s of state.unassigned) {
        const row = el(setup, "div", null, "client-tools");
        el(row, "span", s.name).translate = false;
        const pick = select(row, "Brand for " + s.name, brandOptions);
        button(row, "Assign", () =>
          run(() =>
            api("agency/v19/sites", "POST", { project: s.id, brand: pick.value }),
          ),
        );
      }
    }
    // Approvals
    const approvals = el(body, "details", null, "agency19-approvals");
    el(approvals, "summary", `Approvals (${state.approvals.filter((a) => a.status === "pending").length} pending)`);
    const order = { pending: 0 };
    const queue = [...state.approvals].sort(
      (a, b) => (order[a.status] ?? 1) - (order[b.status] ?? 1) || a.expires - b.expires,
    );
    if (!queue.length) el(approvals, "p", "No review links yet.", "pf20-empty");
    for (const a of queue) {
      const left = Math.ceil((a.expires - state.now) / 86400000);
      const soon = a.status === "pending" && left <= 2;
      const row = el(approvals, "div", null, "agency19-approval" + (soon ? " a3-soon" : ""));
      el(row, "strong", `${a.site} · ${a.client} · ${a.status}`);
      if (a.status === "pending")
        el(row, "span", left > 0 ? ` · ${left} day${left === 1 ? "" : "s"} left` : " · expires today", soon ? "chip attention" : "chip review");
      el(
        row,
        "small",
        `${a.comments} comments · expires ${date(a.expires)}` +
          (a.every_days ? ` · reminder every ${a.every_days} days (${a.reminders}/3 sent)` : ""),
      );
      if (a.status !== "pending") continue;
      const reply = el(row, "textarea");
      reply.maxLength = 1000;
      reply.setAttribute("aria-label", "Reply to client comments");
      button(row, "Send reply", () =>
        run(() => api("agency/v19/reply", "POST", { link: a.id, message: reply.value })),
      );
      if (a.recipient && state.mail) {
        const every = select(row, "Reminder interval", [
          ["2", "Remind every 2 days"],
          ["3", "Remind every 3 days"],
          ["7", "Remind weekly"],
        ]);
        button(row, "Set reminder", () =>
          run(() =>
            api("agency/v19/reminders", "POST", { link: a.id, everyDays: +every.value }),
          ),
        );
        if (a.every_days)
          button(row, "Stop reminders", () =>
            run(() => api("agency/v19/reminders/" + a.id, "DELETE")),
          );
      }
    }
    // White label
    const white = el(body, "details", null, "agency19-white");
    el(white, "summary", "White label");
    const wl = state.whitelabel || {};
    const form = el(white, "div", null, "client-tools");
    const wname = input(form, "Display name");
    wname.value = wl.name || "";
    const wcolor = input(form, "Accent", "color");
    wcolor.value = wl.color || "#225533";
    const wfoot = input(form, "Footer line");
    wfoot.value = wl.footer || "";
    const preview = el(white, "div", null, "a3-brand-preview");
    preview.setAttribute("aria-label", "White label preview");
    const ptitle = el(preview, "strong");
    const pfoot = el(preview, "small");
    const paintPreview = () => {
      preview.style.setProperty("--a3-accent", safeColor(wcolor.value));
      ptitle.textContent = wname.value.trim() || "Portfolio";
      pfoot.textContent = wfoot.value.trim() || (hideBox?.checked ? "" : "Prepared with ConsentUI");
    };
    let hideBox;
    const hide = el(form, "label", " Hide ConsentUI credit");
    hideBox = el(hide, "input");
    hideBox.type = "checkbox";
    hideBox.checked = !!wl.hide_vendor;
    hide.prepend(hideBox);
    for (const n of [wname, wcolor, wfoot, hideBox]) n.oninput = n.onchange = paintPreview;
    paintPreview();
    button(form, "Save white label", () =>
      run(() =>
        api("agency/v19/whitelabel", "POST", {
          name: wname.value,
          color: wcolor.value,
          footer: wfoot.value,
          hideVendor: hideBox.checked,
        }),
      ),
    );
    if (state.whitelabel)
      button(form, "Remove", () => run(() => api("agency/v19/whitelabel", "DELETE")));
    // Client access
    const acc = el(body, "details", null, "agency19-access");
    el(acc, "summary", "Expiring client access");
    el(
      acc,
      "p",
      "Read-only portfolio health for one client. Links expire after 1–90 days and can be revoked at any time.",
    );
    const grant = el(acc, "div", null, "client-tools");
    const gfolder = select(grant, "Client", folders.map((f) => [f.id, f.name]));
    const glabel = input(grant, "Label");
    const days = select(grant, "Lifetime", [
      ["7", "7 days"],
      ["30", "30 days"],
      ["90", "90 days"],
    ]);
    const domain = state.domain?.verified ? state.domain.host : null;
    const useHost = domain
      ? select(grant, "Host", [
          ["", location.host],
          [domain, domain],
        ])
      : null;
    button(grant, "Create access link", () =>
      run(
        () =>
          api("agency/v19/access", "POST", {
            folder: gfolder.value,
            label: glabel.value,
            days: +days.value,
            ...(useHost?.value ? { host: useHost.value } : {}),
          }),
        (r) =>
          "Copy this link now. It is shown once: " +
          (r.link.startsWith("/") ? location.origin : "") +
          r.link,
      ),
    );
    for (const a of state.access) {
      const row = el(acc, "div", null, "client-tools");
      el(
        row,
        "span",
        `${a.label} · ${a.expires > state.now ? "expires " + date(a.expires) : "expired"}` +
          (a.host ? " · " + a.host : "") +
          (a.last_used ? " · last opened " + date(a.last_used) : ""),
      );
      button(row, "Revoke", () => run(() => api("agency/v19/access/" + a.id, "DELETE")));
    }
  }
  load();
}
