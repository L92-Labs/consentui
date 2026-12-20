import { window30 } from "./overview.js";

const sum = (rows, key = "total") =>
  rows.reduce((n, r) => n + (r[key] || 0), 0);
const rate = (n, total) => (total ? ((100 * n) / total).toFixed(1) + "%" : "—");
function add(parent, tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
}
function table(parent, columns, rows) {
  const wrap = add(parent, "div", "");
  wrap.className = "ins-scroll";
  const t = add(wrap, "table", ""),
    head = t.createTHead().insertRow();
  for (const name of columns) add(head, "th", name).scope = "col";
  const body = t.createTBody();
  for (const values of rows) {
    const tr = body.insertRow();
    for (const v of values) tr.insertCell().textContent = v;
  }
}
function trend(root, rows) {
  const days = window30().map(
    (day) =>
      rows.find((r) => r.label === day) || { label: day, total: 0, granted: 0 },
  );
  const peak = Math.max(1, ...days.map((d) => d.total));
  add(root, "h3", "Daily decisions · 30 days UTC");
  add(
    root,
    "small",
    "Dark bars show grants within total decisions. Select a day for counts.",
  );
  const chart = add(root, "div", "");
  chart.className = "ins-chart";
  const readout = add(root, "output", "");
  readout.setAttribute("aria-live", "polite");
  for (const d of days) {
    const label =
      d.label + " · " + d.total + " decisions · " + d.granted + " granted";
    const b = add(chart, "button", "");
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    const bar = add(b, "span", "");
    bar.style.height = (100 * d.total) / peak + "%";
    add(bar, "span", "").style.height =
      (d.total ? (100 * d.granted) / d.total : 0) + "%";
    b.onclick =
      b.onfocus =
      b.onmouseenter =
        () => (readout.textContent = label);
    readout.textContent = label;
  }
  const week = days.slice(-8, -1),
    prior = days.slice(-15, -8);
  const n = sum(week),
    base = sum(prior);
  add(
    root,
    "p",
    "Last 7 complete days · " +
      n +
      " decisions (" +
      rate(sum(week, "granted"), n) +
      " granted) vs " +
      base +
      " (" +
      rate(sum(prior, "granted"), base) +
      ") the week before.",
  );
  const delta = base ? (n - base) / base : 0;
  const flag = base >= 20 && Math.abs(delta) >= 0.5;
  add(
    root,
    "p",
    base < 20
      ? "Anomaly check needs 20 prior-week decisions."
      : flag
        ? "Volume anomaly · " +
          Math.round(delta * 100) +
          "% change. Check installation and publication dates."
        : "No volume anomaly (threshold ±50%).",
  ).className = flag ? "ins-alert" : "";
  add(
    root,
    "p",
    "Coverage · " +
      days.filter((d) => d.total).length +
      "/30 days with records. Zero may reflect retention or an inactive revision.",
  );
}
function analytics(root, groups, full, revision) {
  root.replaceChildren();
  const by = (k) => groups.filter((r) => r.dimension === k);
  const days = by("day"),
    total = sum(days),
    granted = sum(days, "granted");
  trend(root, days);
  add(root, "h3", "Decision funnel");
  for (const [label, count] of [
    ["Recorded", total],
    ["Any optional grant", granted],
    ...(full
      ? [["Accepted all (explicit outcome)", sum(days, "accepted")]]
      : []),
  ]) {
    const row = add(root, "div", "");
    row.className = "ins-stage";
    add(row, "span", label);
    const bar = add(row, "progress", "");
    bar.max = total || 1;
    bar.value = count;
    bar.setAttribute("aria-label", label);
    add(row, "span", count + " · " + rate(count, total));
  }
  add(
    root,
    "p",
    (full ? sum(days, "withdrawals") + " withdrawals recorded. " : "") +
      "Counts decisions, including repeats. No unique visitor counts.",
  );
  if (!full) return;
  add(root, "h3", "Notice funnel · since publication");
  if (revision?.shown != null) {
    const { shown, answered } = revision;
    add(
      root,
      "p",
      shown +
        " shown → " +
        answered +
        " answered · " +
        rate(answered, shown) +
        " response ratio",
    );
    add(
      root,
      "p",
      "Independent event counts. Missing or repeated signals can skew this ratio. Counters reset on publication.",
    );
  } else add(root, "p", "No display counters available for this revision.");
  add(root, "h3", "Design A/B · panel vs bar");
  const designs = by("Design");
  if (designs.length) {
    table(
      root,
      ["Layout", "Decisions", "Any grant", "Accepted all", "Withdrawals"],
      designs.map((r) => [
        r.label,
        r.total,
        rate(r.granted, r.total),
        rate(r.accepted, r.total),
        r.withdrawals,
      ]),
    );
    add(
      root,
      "p",
      "Recorded variants only. Compare within this revision. No exposure counts or causal conclusions.",
    );
  } else add(root, "p", "No layout variants recorded for this revision.");
  for (const key of ["Language", "Device", "Country"]) {
    const data = by(key),
      box = add(root, "details", "");
    add(
      box,
      "summary",
      key +
        " · " +
        (data.length
          ? sum(data) + " of " + total + " recorded"
          : "Unavailable"),
    );
    if (data.length)
      table(
        box,
        [key, "Decisions", "Any grant"],
        data.map((r) => [r.label, r.total, rate(r.granted, r.total)]),
      );
    else add(box, "p", "No recorded values. Missing data is never inferred.");
  }
}
export async function insights(
  root,
  { projects, rows, api, sample, open, role = "owner" },
) {
  root.replaceChildren();
  if (!projects.length) {
    add(root, "p", "Publish a project to explore its policies.");
    return;
  }
  const host = add(root, "div", "");
  const site = add(add(host, "label", "Project"), "select", "");
  for (const p of projects) site.add(new Option(p.config.name, p.id));
  const geo = add(host, "section", ""),
    status = add(
      host,
      "p",
      sample
        ? "Illustrative sample · Current revision only"
        : "Loading revision history…",
    ),
    report = add(host, "section", "");
  let details, geography;
  function render() {
    const p = projects[site.selectedIndex];

    report.replaceChildren();
    const history = details?.history.filter((h) => h.project === p.id) || [];
    const groups = details?.groups.filter((g) => g.project === p.id) || [];
    const current = rows
      .filter((r) => r.id === p.id && r.day)
      .map((r) => ({ ...r, label: r.day, dimension: "day" }));
    if (!history.length) {
      analytics(report, current, false);
      return;
    }
    add(report, "h3", "Revision history · retained decisions over 30 days");
    const revision = add(
      add(report, "label", "Analytics revision"),
      "select",
      "",
    );
    for (const h of history)
      revision.add(
        new Option(
          "Revision " +
            h.revision +
            (h.revision === p.revision ? " · current" : ""),
          h.revision,
        ),
      );
    const counts = new Map();
    for (const g of groups)
      if (g.dimension === "day") {
        const list = counts.get(g.revision) || [];
        list.push(g);
        counts.set(g.revision, list);
      }
    const past = add(report, "details", "");
    add(past, "summary", "Compare revisions (" + history.length + ")");
    table(
      past,
      ["Revision", "Layout", "Decisions", "Any grant"],
      history.map((h) => {
        const list = counts.get(h.revision) || [];
        return [
          h.revision,
          h.experiment ? "A/B" : h.layout || "Default",
          sum(list),
          rate(sum(list, "granted"), sum(list)),
        ];
      }),
    );
    const body = add(report, "div", "");
    revision.onchange = () =>
      analytics(
        body,
        groups.filter((g) => g.revision === Number(revision.value)),
        true,
        history[revision.selectedIndex],
      );
    revision.onchange();
  }
  site.onchange = () => {
    geography?.(geo, projects[site.selectedIndex], open);
    render();
  };
  render();
  const map = import("./geography.js")
    .then((m) => {
      geography = m.geography;
      geography(geo, projects[site.selectedIndex], open);
    })
    .catch(() => {
      geo.textContent = "Policy explorer unavailable. Reload to retry.";
    });
  if (!sample) {
    if (role !== "owner")
      status.textContent =
        "Owner access required for revision analytics. Showing current totals.";
    else
      try {
        details = await api("insights");
        status.remove();
        render();
      } catch (e) {
        status.textContent =
          e.status === 403
            ? "Owner access required for revision analytics. Showing current totals."
            : "Revision analytics unavailable. Showing current totals.";
      }
    const news = document.getElementById("bulletins");
    if (news) {
      const link = add(host, "button", "Regulator bulletins");
      link.type = "button";
      link.onclick = () => {
        if (news.hidden) {
          link.textContent = "No bulletins available yet";
          return;
        }
        news.open = true;
        news.scrollIntoView({ block: "nearest" });
        news.querySelector("summary")?.focus();
      };
    }
  }
  await map;
}
