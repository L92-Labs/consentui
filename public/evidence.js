// Alpha.3 country evidence: pure report built only from recorded aggregates
// and the project configuration. Suggestions never change rules.
const MIN = 10,
  GAP = 0.15;
const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) + "%" : "—");
const base = (tag) => String(tag || "").split("-")[0].toLowerCase();

export function countryEvidence({ groups = [], config = {}, markets = [] }) {
  const by = (k) => groups.filter((g) => g.dimension === k);
  const countries = by("Country").filter((r) => r.label),
    languages = by("Language").filter((r) => r.label);
  const total = countries.reduce((n, r) => n + (r.total || 0), 0),
    granted = countries.reduce((n, r) => n + (r.granted || 0), 0),
    overall = total ? granted / total : 0;
  const copy = Object.keys(config.copy || {}).map(base);
  const rules = config.rules || [];
  const purposes = config.purposes || ["analytics", "replay"];
  const expiry = config.expiresInDays ?? 180;
  const marketOf = (code) =>
    markets.find((m) => m.regions.includes(code)) ||
    markets.find((m) => m.regions.includes(code.split("-")[0]));
  const rows = countries.map((r) => {
    const market = marketOf(r.label),
      rule = rules.find((x) => x.regions?.includes(r.label)),
      notes = [];
    const share = r.total ? r.granted / r.total : 0;
    if (r.total >= MIN && total >= MIN && Math.abs(share - overall) >= GAP)
      notes.push(
        "Any-grant rate " + pct(r.granted, r.total) + " vs " +
          pct(granted, total) + " overall. Review wording and layout in Compare before changing rules.",
      );
    if (market && !rule)
      notes.push("Inherits the base notice. Consider a " + r.label + " override under Regional overrides if review requires local changes.");
    if (market?.locale && market.locale !== "auto" && !copy.includes(base(market.locale)))
      notes.push("Catalogue lists " + market.locale + ". No custom wording saved for it. Draft a translation and have it reviewed.");
    if (market?.review) notes.push("Catalogue review note: " + market.review);
    return {
      code: r.label,
      market: market?.name || "Not in catalogue",
      total: r.total || 0,
      granted: r.granted || 0,
      rate: pct(r.granted, r.total),
      sample: r.total >= MIN ? "Sufficient" : "Below " + MIN + " decisions",
      notes,
    };
  });
  const regional = new Map();
  for (const r of rows) {
    const g = regional.get(r.market) || { market: r.market, codes: [], total: 0, granted: 0 };
    g.codes.push(r.code);
    g.total += r.total;
    g.granted += r.granted;
    regional.set(r.market, g);
  }
  const untranslated = languages
    .filter((l) => base(l.label) !== "en" && !copy.includes(base(l.label)))
    .map((l) => ({ locale: l.label, total: l.total || 0 }));
  const guidance = [
    purposes.includes("marketing")
      ? "GPC: marketing is configured. Enable Simulate GPC in Compare and confirm marketing tags stop. Verify server forwarding separately."
      : "GPC: no marketing purpose configured. A GPC signal leaves these choices unchanged.",
    "Retention: stored choices expire after " + expiry + " days. Retained analytics cover 30 days. Check this against each market's review note.",
  ];
  return {
    total,
    rows: rows.sort((a, b) => b.total - a.total),
    regional: [...regional.values()].map((g) => ({ ...g, rate: pct(g.granted, g.total) })),
    untranslated,
    guidance,
  };
}

function add(parent, tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
}
function grid(parent, columns, rows) {
  const wrap = add(parent, "div", "");
  wrap.className = "ins-scroll";
  const t = add(wrap, "table", ""),
    head = t.createTHead().insertRow();
  for (const c of columns) add(head, "th", c).scope = "col";
  const body = t.createTBody();
  for (const values of rows) {
    const tr = body.insertRow();
    for (const v of values) tr.insertCell().textContent = v;
  }
}

export function renderEvidence(root, input, translate) {
  const report = countryEvidence(input),
    box = add(root, "details", "");
  box.className = "ins-evidence";
  add(box, "summary", "Country evidence report · " + (report.rows.length ? report.rows.length + " countries" : "Unavailable"));
  add(box, "small", "Suggestions come from recorded decisions and your configuration. They are not legal advice and change nothing until you edit and publish.");
  if (!report.rows.length) {
    add(box, "p", "No country values recorded. Missing data is never inferred.");
    return report;
  }
  grid(box, ["Country", "Market", "Decisions", "Any grant", "Sample"],
    report.rows.map((r) => [r.code, r.market, r.total, r.rate, r.sample]));
  add(box, "h4", "Review suggestions");
  const list = add(box, "ul", "");
  for (const r of report.rows) for (const n of r.notes) add(list, "li", r.code + " · " + n);
  if (!list.children.length) add(list, "li", "No data-backed suggestions for this revision.");
  add(box, "h4", "Regional comparison");
  grid(box, ["Market", "Countries", "Decisions", "Any grant"],
    report.regional.map((g) => [g.market, g.codes.join(" "), g.total, g.rate]));
  add(box, "h4", "Languages without custom wording");
  if (report.untranslated.length)
    for (const l of report.untranslated) {
      const row = add(box, "p", l.locale + " · " + l.total + " decisions use default wording. ");
      if (translate) {
        const b = add(row, "button", "Draft " + l.locale + " translation");
        b.type = "button";
        b.onclick = () => translate(l.locale);
      }
    }
  else add(box, "p", "Every recorded language has custom wording or uses English.");
  add(box, "h4", "GPC and retention");
  for (const g of report.guidance) add(box, "p", g);
  return report;
}
