import { window30 } from "./overview.js";
import { markets } from "./index.js";
import { renderEvidence } from "./evidence.js";
import { suggestTranslation } from "./studio.js";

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
  if (n >= 30 && base >= 30) {
    const change = sum(week, "granted") / n - sum(prior, "granted") / base;
    if (Math.abs(change) >= 0.15 - 1e-12)
      add(
        root,
        "p",
        "Choice mix anomaly · any grant " +
          points(change) +
          ". Check both grant and refusal controls, changes in traffic and notice revisions.",
      ).className = "ins-alert";
  }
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
const points = (n) => (n > 0 ? "+" : "") + (100 * n).toFixed(1) + " pp";

// Wilson score limits for each answer ratio, combined with Newcombe's
// unpooled difference interval. These are descriptive event-level estimates.
function limits({ answered, shown }) {
  const p = answered / shown,
    z = 1.96;
  const d = 1 + (z * z) / shown;
  const center = (p + (z * z) / (2 * shown)) / d;
  const margin =
    (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * shown)) / shown)) / d;
  return [p, center - margin, center + margin];
}
function experiment(root, variants) {
  if (!variants?.length) return;
  const rows = ["panel", "bar"].map((v) =>
    variants.find((r) => r.variant === v),
  );
  table(
    root,
    ["Layout", "Shown", "Answered", "Any grant", "Refused all"],
    rows
      .filter(Boolean)
      .map((r) => [
        r.variant,
        r.shown,
        r.answered + " · " + rate(r.answered, r.shown),
        r.granted + " · " + rate(r.granted, r.answered),
        r.refused + " · " + rate(r.refused, r.answered),
      ]),
  );
  add(
    root,
    "small",
    "Initial prompts since publication. Answer rate uses displays. Grant and refusal shares use answers.",
  );
  if (
    variants.some(
      (r) => r.answered > r.shown || r.granted + r.refused !== r.answered,
    )
  ) {
    add(
      root,
      "p",
      "Inconsistent event counts. Check delivery before comparing layouts.",
    ).className = "ins-alert";
    return;
  }
  if (
    rows.some(
      (r) =>
        !r || r.shown < 100 || r.answered < 10 || r.shown - r.answered < 10,
    )
  ) {
    add(
      root,
      "p",
      "Waiting for each layout to reach 100 displays, 10 answers and 10 unanswered displays.",
    );
    return;
  }
  const allocation = rows[0].shown / sum(rows, "shown");
  if (allocation < 0.4 || allocation > 0.6) {
    add(
      root,
      "p",
      "Uneven display split. Check layout assignment and delivery before comparing.",
    ).className = "ins-alert";
    return;
  }
  const [a, al, au] = limits(rows[0]),
    [b, bl, bu] = limits(rows[1]);
  const delta = b - a,
    low = delta - Math.hypot(b - bl, au - a),
    high = delta + Math.hypot(bu - b, a - al);
  add(
    root,
    "p",
    "Answer rate · bar minus panel " +
      points(delta) +
      ". Approximate 95% confidence interval " +
      points(low) +
      " to " +
      points(high) +
      ". " +
      (low <= 0 && high >= 0 ? "Includes zero. " : "") +
      "Assumes independent displays. Repeat visits, lost events and repeated checks can distort results.",
  );
}
function publication(root, history, index, counts) {
  const current = history[index],
    previous = history[index + 1],
    next = history[index - 1];
  if (!previous) return;
  add(root, "h3", "Before and after publication");
  const dates = window30(),
    at = dates.indexOf(current.published);
  const priorStart = previous.published
    ? dates.findIndex((d) => d > previous.published)
    : 0;
  const stop = next ? dates.indexOf(next.published) : dates.length - 1;
  const length = Math.min(7, at - priorStart, stop - at - 1);
  if (at < 1 || length < 1 || priorStart < 0) {
    add(
      root,
      "p",
      current.published
        ? "No matching complete days on both sides within the last 30 days."
        : "Publication date unavailable for this older revision.",
    );
    return;
  }
  const windows = [
    dates.slice(at - length, at),
    dates.slice(at + 1, at + 1 + length),
  ];
  add(
    root,
    "small",
    "Published " +
      current.published +
      " UTC. Matched windows exclude publication day. Retention and traffic changes affect totals." +
      (!previous.published
        ? " Previous start date unknown. Earlier days may have no coverage."
        : ""),
  );
  table(
    root,
    ["Revision", "UTC dates", "Decisions", "Any grant", "Refused all"],
    [previous, current].map((h, i) => {
      const days = windows[i],
        data = (counts.get(h.revision) || []).filter((row) =>
          days.includes(row.label),
        );
      const n = sum(data),
        grants = sum(data, "granted");
      return [
        (i ? "After" : "Before") + " · v" + h.revision,
        days[0] + (length > 1 ? " – " + days.at(-1) : ""),
        n,
        rate(grants, n),
        rate(n - grants, n),
      ];
    }),
  );
}
function analytics(root, groups, full, revision, config) {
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
    ["Refused all optional purposes", total - granted],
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
  experiment(root, revision?.variants);
  const designs = by("Design");
  if (designs.length) {
    table(
      root,
      [
        "Layout",
        "Decisions",
        "Any grant",
        "Refused all",
        "Accepted all",
        "Withdrawals",
      ],
      designs.map((r) => [
        r.label,
        r.total,
        rate(r.granted, r.total),
        rate(r.total - r.granted, r.total),
        rate(r.accepted, r.total),
        r.withdrawals,
      ]),
    );
    add(
      root,
      "p",
      "Retained decisions over 30 days include repeats. Compare both outcomes and accessibility. Differences cannot establish causality.",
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
    if (data.length) {
      add(
        box,
        "small",
        "Complete weeks, UTC. Weekly figures require 10 decisions in each week. Percentages show any grant.",
      );
      const week = (w, k) =>
        w ? w[k] + " · " + rate(w[k + "Grants"], w[k]) : "—";
      table(
        box,
        [key, "Decisions", "Any grant", "Prior week", "Last week"],
        data.map((r) => [
          r.label,
          r.total,
          rate(r.granted, r.total),
          week(r.weeks, "prior"),
          week(r.weeks, "recent"),
        ]),
      );
    } else add(box, "p", "No recorded values. Missing data is never inferred.");
  }
  renderEvidence(root, { groups, config: config || {}, markets }, suggestTranslation);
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
    revision.onchange = () => {
      analytics(
        body,
        groups.filter((g) => g.revision === Number(revision.value)),
        true,
        history[revision.selectedIndex],
        p.config,
      );
      publication(body, history, revision.selectedIndex, counts);
    };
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
