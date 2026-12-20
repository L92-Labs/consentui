// Overview and Decisions views. Renders only rows from GET /api/overview
// (id, day, total, granted, revision, latestAudit) or, for the sample,
// explicitly labelled illustrative rows.
const SVG = "http://www.w3.org/2000/svg";
const DAY = 86400000;
const STALE = 12 * 3600000;
const fmt = new Intl.NumberFormat("en");
const dayLabel = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
// A new workspace loads a fresh projects array. Keep navigation local to that list.
const decisionViews = new WeakMap();
let filter = "all";

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function svg(tag, attrs = {}, parent) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent?.append(el);
  return el;
}
function icon(name) {
  const s = svg("svg", { class: "i", "aria-hidden": "true" });
  svg("use", { href: "#i-" + name }, s);
  return s;
}
const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
const iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const label = (day) => dayLabel.format(new Date(day + "T00:00:00Z"));

/** Last 30 UTC calendar days, oldest first, ending today. */
export function window30(now = Date.now()) {
  const today = Math.floor(now / DAY);
  return Array.from({ length: 30 }, (_, i) => iso(today - 29 + i));
}

/** Groups overview rows per project for the last 30 UTC days. */
export function model(rows, projects, now = Date.now()) {
  const days = window30(now);
  const inWindow = new Set(days);
  return {
    days,
    sites: projects.map((project) => {
      const own = rows.filter((r) => r.id === project.id);
      const byDay = new Map();
      for (const r of own)
        if (r.day && inWindow.has(r.day))
          byDay.set(r.day, {
            total: Number(r.total) || 0,
            granted: Number(r.granted) || 0,
          });
      const total = [...byDay.values()].reduce((n, d) => n + d.total, 0);
      const granted = [...byDay.values()].reduce((n, d) => n + d.granted, 0);
      return {
        project,
        byDay,
        total,
        granted,
        audit: own.find((r) => r.latestAudit)?.latestAudit || null,
      };
    }),
  };
}

/** Scan status for one site from its latest audit. */
export function scanState(audit, now = Date.now()) {
  if (!audit) return { key: "none", text: "Not set up" };
  if (audit.state === "review" || audit.violations?.length)
    return { key: "bad", text: "Needs review" };
  if (audit.state !== "pass") return { key: "bad", text: "Unavailable" };
  if (now - audit.created > STALE) return { key: "warn", text: "Overdue" };
  return { key: "ok", text: "Passed" };
}

/** Open issues, most urgent first, from each site's latest audit. */
export function issues(sites, now = Date.now()) {
  const out = [];
  for (const site of sites) {
    const a = site.audit;
    if (!a) continue;
    const name = site.project.config.name;
    const when = new Date(a.created).toLocaleString();
    if (a.state === "review" || a.violations?.length)
      out.push({
        site,
        rank: 0,
        title: name + ": latest browser scan needs review",
        body: a.violations?.length
          ? "Flagged: " + a.violations.join(", ") + ". Scanned " + when + "."
          : "Review the scan from " + when + ".",
      });
    else if (a.state !== "pass")
      out.push({
        site,
        rank: 1,
        title: name + ": latest browser scan could not complete",
        body: "Scanned " + when + ". Check the runner and the site origin.",
      });
    else if (now - a.created > STALE)
      out.push({
        site,
        rank: 2,
        title: name + ": no browser scan in the last 12 hours",
        body: "Last report " + when + ". Check the schedule and upload key.",
      });
  }
  return out.sort((a, b) => a.rank - b.rank);
}

/** Clearly illustrative rows for the sample workspace. Never shown for real data. */
export function sampleRows(projects, now = Date.now()) {
  const days = window30(now);
  return projects.flatMap((project, p) =>
    days.map((day, i) => {
      const wave = Math.sin((i + p * 3) / 3.2) * 9 + Math.cos(i / 1.7) * 4;
      const total = Math.max(4, Math.round(38 + i * 0.6 + wave));
      return {
        id: project.id,
        day,
        revision: project.revision,
        total,
        granted: Math.round(total * (0.56 + Math.sin(i / 4) * 0.06)),
        latestAudit: null,
      };
    }),
  );
}

function series(data, sites) {
  return data.days.map((day) => {
    let total = 0,
      granted = 0;
    for (const s of sites) {
      const d = s.byDay.get(day);
      if (d) ((total += d.total), (granted += d.granted));
    }
    return { day, total, granted };
  });
}

// Monotone cubic interpolation keeps the smooth line from dipping below 0.
function smooth(points) {
  const n = points.length;
  if (n < 2) return "";
  const dx = [],
    slope = [],
    m = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = points[i + 1][0] - points[i][0];
    slope[i] = (points[i + 1][1] - points[i][1]) / dx[i];
  }
  m[0] = slope[0];
  m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++)
    m[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (!slope[i]) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / slope[i],
      b = m[i + 1] / slope[i],
      h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * slope[i];
      m[i + 1] = t * b * slope[i];
    }
  }
  let d = "M" + points[0].join(" ");
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i],
      [x1, y1] = points[i + 1],
      h = dx[i] / 3;
    d += ` C${x0 + h} ${y0 + m[i] * h} ${x1 - h} ${y1 - m[i + 1] * h} ${x1} ${y1}`;
  }
  return d;
}

function trend(points) {
  const W = 600,
    H = 180,
    top = 10;
  const max = Math.max(1, ...points.map((p) => p.total));
  const ceil = Math.max(4, Math.ceil(max / 4) * 4);
  const x = (i) => (i / (points.length - 1)) * W;
  const y = (v) => top + (1 - v / ceil) * (H - top);
  const wrap = node("div", null, "chart");
  const plot = node("div", null, "plot");
  const chart = svg("svg", {
    viewBox: `0 0 ${W} ${H}`,
    preserveAspectRatio: "none",
    role: "img",
    tabindex: "0",
    id: "trend",
    "aria-label":
      "Daily decisions, last 30 UTC days. Use arrow keys to read each day.",
  });
  const defs = svg("defs", {}, chart);
  const grad = svg(
    "linearGradient",
    { id: "trendFade", x1: 0, x2: 0, y1: 0, y2: 1 },
    defs,
  );
  svg("stop", { offset: 0, class: "fade-top" }, grad);
  svg("stop", { offset: 1, class: "fade-bottom" }, grad);
  for (const f of [0, 0.5, 1])
    svg(
      "line",
      { x1: 0, x2: W, y1: y(ceil * f), y2: y(ceil * f), class: "grid" },
      chart,
    );
  const pts = points.map((p, i) => [x(i), y(p.total)]);
  const line = smooth(pts);
  svg("path", { d: `${line} L${W} ${H} L0 ${H} Z`, class: "area" }, chart);
  svg(
    "path",
    { d: smooth(points.map((p, i) => [x(i), y(p.granted)])), class: "optin" },
    chart,
  );
  svg("path", { d: line, class: "line" }, chart);
  const cursor = svg(
    "line",
    { x1: 0, x2: 0, y1: top, y2: H, class: "cursor" },
    chart,
  );
  const dot = node("span", null, "dot");
  const reset = node("button", "Show 30 days", "trend-reset");
  reset.type = "button";
  reset.hidden = true;
  reset.onclick = () => {
    select(null);
    chart.focus({ preventScroll: true });
  };
  const yLabels = node("div", null, "ylabels");
  yLabels.setAttribute("aria-hidden", "true");
  yLabels.append(node("span", fmt.format(ceil)), node("span", "0"));
  plot.append(chart, dot);
  const xLabels = node("div", null, "xlabels");
  xLabels.setAttribute("aria-hidden", "true");
  for (const i of [0, 14, 29])
    xLabels.append(node("span", label(points[i].day)));
  const readout = node("p", null, "readout");
  readout.setAttribute("aria-live", "polite");
  const period = points.reduce(
    (t, p) => ({ total: t.total + p.total, granted: t.granted + p.granted }),
    { total: 0, granted: 0 },
  );
  const describe = (p, prefix) => {
    readout.replaceChildren(
      node("b", prefix),
      node("span", fmt.format(p.total) + " decisions"),
      node("span", fmt.format(p.granted) + " opted in", "k-accept"),
      node(
        "span",
        fmt.format(p.total - p.granted) + " refused all",
        "k-reject",
      ),
    );
  };
  let sel = null;
  const select = (i) => {
    sel = i;
    if (i === null) {
      cursor.setAttribute("visibility", "hidden");
      dot.hidden = reset.hidden = true;
      return describe(period, "30 days");
    }
    const [px, py] = pts[i];
    cursor.setAttribute("x1", px);
    cursor.setAttribute("x2", px);
    cursor.setAttribute("visibility", "visible");
    dot.hidden = false;
    dot.style.left = (px / W) * 100 + "%";
    dot.style.top = (py / H) * 100 + "%";
    describe(points[i], label(points[i].day));
  };
  const indexAt = (e) => {
    const box = chart.getBoundingClientRect();
    const i = Math.round(
      ((e.clientX - box.left) / box.width) * (points.length - 1),
    );
    return Math.max(0, Math.min(points.length - 1, i));
  };
  chart.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse" && reset.hidden) {
      const index = indexAt(e);
      if (index !== sel) select(index);
    }
  });
  chart.addEventListener("pointerleave", () => {
    if (reset.hidden) select(null);
  });
  // A tap produces a click after pointerleave. Keep the value visible while
  // the reader scrolls down to the totals, without capturing swipe gestures.
  chart.addEventListener("click", (e) => {
    if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
    const i = indexAt(e);
    if (!reset.hidden && i === sel) return select(null);
    select(i);
    reset.hidden = false;
  });
  chart.addEventListener("blur", () => {
    if (reset.hidden) select(null);
  });
  chart.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -99, End: 99 }[e.key];
    if (step === undefined) {
      if (e.key === "Escape") select(null);
      return;
    }
    e.preventDefault();
    select(Math.max(0, Math.min(29, (sel ?? (step > 0 ? -1 : 30)) + step)));
  });
  select(null);
  const legend = node("div", null, "legend");
  legend.setAttribute("aria-hidden", "true");
  legend.append(
    node("span", "All decisions", "k-line"),
    node("span", "Opted in to at least one purpose", "k-optin"),
  );
  const frame = node("div", null, "frame");
  frame.append(yLabels, plot);
  wrap.append(frame, xLabels, legend, readout, reset);
  return wrap;
}

function gauge(total, granted) {
  const box = node("div", null, "gauge");
  const rate = pct(granted, total);
  const g = svg("svg", { viewBox: "0 0 220 116", "aria-hidden": "true" }, box);
  for (let i = 0; i < 100; i++)
    svg(
      "path",
      {
        d: "M6 110H32",
        transform: `rotate(${(i * 180) / 99} 110 110)`,
        class: total && i < rate ? "tick on" : "tick",
      },
      g,
    );
  const center = node("div", null, "gauge-center");
  center.append(
    node("strong", total ? rate + "%" : "—", "num"),
    node("small", "opted in"),
  );
  box.append(center);
  box.setAttribute("role", "img");
  box.setAttribute(
    "aria-label",
    total
      ? rate + "% of decisions opted in to at least one purpose"
      : "No decisions yet",
  );
  return box;
}

function section(title, sub) {
  const sec = node("section", null, "sec");
  const id = "h-" + title.toLowerCase().replace(/\W+/g, "-");
  sec.setAttribute("aria-labelledby", id);
  const head = node("div", null, "sec-head");
  const titles = node("div");
  const h = node("h2", title);
  h.id = id;
  titles.append(h);
  if (sub) titles.append(node("p", sub, "sub"));
  head.append(titles);
  sec.append(head);
  return { sec, head };
}

function siteFilter(sites, onChange) {
  if (sites.length < 2) return null;
  const options = [
    ["all", "All sites"],
    ...sites.map((s) => [s.project.id, s.project.config.name]),
  ];
  if (
    sites.length > 3 ||
    sites.some((s) => s.project.config.name.length > 16)
  ) {
    const wrap = node("label", null, "site-select");
    wrap.append(node("span", "Site", "sr"));
    const select = document.createElement("select");
    for (const [v, l] of options) select.add(new Option(l, v));
    select.value = filter;
    select.onchange = () => onChange(select.value);
    wrap.append(select);
    return wrap;
  }
  const seg = node("div", null, "seg");
  seg.setAttribute("role", "group");
  seg.setAttribute("aria-label", "Filter by site");
  for (const [v, l] of options) {
    const b = node("button", l);
    b.type = "button";
    b.setAttribute("aria-pressed", String(v === filter));
    b.onclick = () => onChange(v);
    seg.append(b);
  }
  return seg;
}

function status(state) {
  const s = node("span", null, "status " + state.key);
  s.append(node("i", null, "dot"), state.text);
  return s;
}

function mix(total, granted) {
  const bar = node("span", null, "mix");
  bar.setAttribute("role", "img");
  bar.setAttribute(
    "aria-label",
    total ? pct(granted, total) + "% opted in" : "No decisions",
  );
  const fill = node("span");
  fill.style.width = pct(granted, total) + "%";
  bar.append(fill);
  const wrap = node("span", null, "mixcell");
  wrap.append(
    bar,
    node("span", total ? pct(granted, total) + "%" : "—", "num"),
  );
  return wrap;
}

function notice(project) {
  return (
    "v" +
    project.revision +
    " · " +
    (project.config.environment === "staging" ? "Staging" : "Production")
  );
}

/**
 * Renders the Overview: issues first, then trend, breakdown, sites, history.
 * open(project, tab) opens a project in the editor (project null = new).
 */
export function renderOverview(
  root,
  { rows, projects, sample, open, canCreate },
) {
  const data = model(rows, projects);
  if (filter !== "all" && !projects.some((p) => p.id === filter))
    filter = "all";
  const draw = () => {
    root.replaceChildren();
    if (sample) {
      const note = node("p", null, "illustrative");
      note.append(
        node("b", "Illustrative data. "),
        "These sample numbers are generated in this tab to show the layout. They are not visitor records.",
      );
      root.append(note);
    }
    if (!projects.length) {
      const empty = node("section", null, "sec empty");
      empty.append(
        node("h2", "No sites yet"),
        node(
          "p",
          canCreate
            ? "Create a project to publish a notice and see its decisions here."
            : "Sites will appear here when your team publishes a notice.",
          "hint",
        ),
      );
      const b = node("button", "Create a project", "primary");
      b.type = "button";
      b.onclick = () => open(null);
      if (canCreate) empty.append(b);
      root.append(empty);
      return;
    }
    const front = node("div", null, "front");
    // Issues
    const found = sample ? [] : issues(data.sites);
    const alerts = node("div", null, "issues");
    alerts.setAttribute("aria-label", "Issues");
    alerts.setAttribute("role", "region");
    if (found.length)
      for (const issue of found) {
        const card = node("article", null, "issue");
        const head = node("div", null, "issue-top");
        head.append(icon("alert"), node("h2", issue.title));
        const go = node("button", "Open monitoring", "issue-go");
        go.type = "button";
        go.append(icon("arrow"));
        go.onclick = () => open(issue.site.project, "monitor");
        card.append(head, node("p", issue.body), go);
        alerts.append(card);
      }
    else {
      const scanned = data.sites.filter((s) => s.audit).length;
      const card = node("article", null, "issue resolved");
      const head = node("div", null, "issue-top");
      head.append(
        icon("check"),
        node(
          "h2",
          sample
            ? "Browser scans are not part of the sample"
            : scanned
              ? "No open issues in the latest browser scans"
              : "No browser scans yet",
        ),
      );
      card.append(
        head,
        node(
          "p",
          sample
            ? "Sign in to a workspace to scan your own sites."
            : scanned === data.sites.length
              ? "Every site's current revision passed its latest scan."
              : scanned +
                " of " +
                data.sites.length +
                " sites report scans. Set up a runner from a project's Monitoring tab.",
        ),
      );
      alerts.append(card);
    }
    front.append(alerts);

    const chosen = data.sites.filter(
      (s) => filter === "all" || s.project.id === filter,
    );
    const points = series(data, chosen);
    const total = chosen.reduce((n, s) => n + s.total, 0);
    const granted = chosen.reduce((n, s) => n + s.granted, 0);
    const today = points.at(-1);
    const scope =
      filter === "all" ? "All sites" : chosen[0]?.project.config.name;

    // Trend
    const plot = section("Consent decisions", "Last 30 UTC days");
    plot.sec.classList.add("plot-sec");
    const control = siteFilter(data.sites, (v) => {
      filter = v;
      draw();
      root
        .querySelector(".seg [aria-pressed=true], .site-select select")
        ?.focus();
    });
    if (control) plot.head.append(control);
    const big = node("div", null, "bigstat");
    big.append(
      node("strong", fmt.format(total), "num"),
      node("span", fmt.format(today.total) + " today", "chip"),
    );
    plot.sec.append(big, trend(points));
    front.append(plot.sec);

    // Breakdown
    const split = section("Decision breakdown", scope + " · 30 days");
    split.sec.classList.add("split-sec");
    const legend = node("dl", null, "split-legend");
    for (const [l, v, k] of [
      ["Opted in to at least one purpose", granted, "accept"],
      ["Refused all optional purposes", total - granted, "reject"],
    ]) {
      const dt = node("dt");
      dt.append(node("i", null, "key " + k), l);
      const dd = node("dd");
      dd.append(
        node("b", fmt.format(v), "num"),
        node("span", pct(v, total) + "%", "num"),
      );
      legend.append(dt, dd);
    }
    split.sec.append(
      gauge(total, granted),
      legend,
      node(
        "p",
        "Counts saved decisions on current revisions, including repeat submissions. Not unique visitors.",
        "hint",
      ),
    );
    front.append(split.sec);

    // Sites
    const sitesSec = section(
      "Sites",
      "Current notice, 30-day volume and opt-in share",
    );
    sitesSec.sec.classList.add("sites-sec");
    const table = node("table", null, "tbl stack");
    const thead = node("thead");
    const hr = node("tr");
    for (const [t, c] of [
      ["Site"],
      ["Decisions", "r"],
      ["Opt-in share"],
      ["Notice"],
      ["Latest scan"],
    ]) {
      const th = node("th", t, c);
      th.scope = "col";
      hr.append(th);
    }
    thead.append(hr);
    const tbody = node("tbody");
    for (const s of data.sites) {
      const tr = node("tr");
      const name = node("td", null, "wide");
      const b = node("button", s.project.config.name, "link");
      b.type = "button";
      b.onclick = () => open(s.project);
      name.append(b, node("small", s.project.config.origin, "origin"));
      const cells = [
        name,
        node("td", fmt.format(s.total), "r num"),
        node("td"),
        node("td", notice(s.project)),
        node("td"),
      ];
      cells[2].append(mix(s.total, s.granted));
      cells[4].append(
        sample
          ? node("span", "Sample", "status none")
          : status(scanState(s.audit)),
      );
      for (const [i, l] of [
        "",
        "Decisions",
        "Opt-in",
        "Notice",
        "Scan",
      ].entries())
        if (l) cells[i].dataset.l = l;
      tr.append(...cells);
      tbody.append(tr);
    }
    table.append(thead, tbody);
    const scroll = node("div", null, "tbl-wrap");
    scroll.append(table);
    sitesSec.sec.append(scroll);
    front.append(sitesSec.sec);

    // History
    const hist = section("History", scope + " · most recent active days");
    hist.sec.classList.add("history-sec");
    const list = node("ol", null, "history");
    const active = points
      .filter((p) => p.total)
      .reverse()
      .slice(0, 7);
    if (!active.length)
      list.append(
        node("li", "No saved decisions in the last 30 days.", "hint"),
      );
    for (const p of active) {
      const li = node("li");
      li.append(
        node("time", label(p.day)),
        node("span", fmt.format(p.total) + " decisions", "num"),
        mix(p.total, p.granted),
      );
      li.querySelector("time").dateTime = p.day;
      list.append(li);
    }
    hist.sec.append(list);
    front.append(hist.sec);
    root.append(front);
  };
  draw();
}

/** Renders the Decisions view: a daily table per site with record links. */
export function renderDecisions(
  root,
  { rows, projects, sample, open, canCreate },
) {
  const data = model(rows, projects);
  const pageSize = 7;
  const state = decisionViews.get(projects) || { site: "all", page: 0 };
  decisionViews.set(projects, state);
  if (!projects.some((p) => p.id === state.site)) state.site = "all";
  const draw = () => {
    root.replaceChildren();
    if (sample) {
      const note = node("p", null, "illustrative");
      note.append(
        node("b", "Illustrative data. "),
        "Sample numbers are not visitor records.",
      );
      root.append(note);
    }
    if (!projects.length) {
      root.append(
        node(
          "p",
          canCreate
            ? "Create a project to see its decisions."
            : "No decisions yet.",
          "hint",
        ),
      );
      return;
    }
    const { site } = state;
    const chosen = data.sites.filter(
      (s) => site === "all" || s.project.id === site,
    );
    const bar = node("div", null, "toolbar");
    const pick = node("label", null, "site-select");
    pick.append(node("span", "Filter decisions by site", "sr"));
    const select = document.createElement("select");
    select.id = "decisionSite";
    select.add(new Option("All sites", "all"));
    for (const s of data.sites)
      select.add(new Option(s.project.config.name, s.project.id));
    select.value = site;
    select.onchange = () => {
      state.site = select.value;
      state.page = 0;
      draw();
      root.querySelector("#decisionSite").focus({ preventScroll: true });
    };
    pick.append(select);
    bar.append(pick);
    if (!sample) {
      const b = node("button", "Open signed records");
      b.type = "button";
      b.id = "decisionRecords";
      b.hidden = b.disabled = site === "all" && projects.length > 1;
      b.onclick = () => open(chosen[0].project, "audit");
      bar.append(b);
    }
    const entries = [];
    for (const day of [...data.days].reverse()) {
      for (const s of chosen) {
        const d = s.byDay.get(day);
        if (d?.total) entries.push({ day, s, d });
      }
    }
    const total = chosen.reduce((n, s) => n + s.total, 0);
    const granted = chosen.reduce((n, s) => n + s.granted, 0);
    const summary = node("div", null, "decision-summary");
    summary.setAttribute("role", "status");
    for (const [title, value] of [
      ["30-day decisions", fmt.format(total)],
      ["Opted in", fmt.format(granted)],
      ["Refused all", fmt.format(total - granted)],
      ["Opt-in share", total ? pct(granted, total) + "%" : "—"],
    ]) {
      const item = node("div");
      item.append(node("span", title), node("strong", value, "num"));
      summary.append(item);
    }
    const sum = (days) =>
      chosen.reduce(
        (n, s) =>
          n + days.reduce((t, day) => t + (s.byDay.get(day)?.total || 0), 0),
        0,
      );
    const week = sum(data.days.slice(-8, -1)),
      prior = sum(data.days.slice(-15, -8));
    const comparison = node("p", null, "decision-week");
    comparison.append(
      node("b", fmt.format(week) + " decisions"),
      " in the last 7 complete UTC days · ",
      week === prior
        ? "Same as the previous week"
        : fmt.format(Math.abs(week - prior)) +
            (week > prior ? " more" : " fewer") +
            " than the previous week (" +
            fmt.format(prior) +
            ")",
    );
    const wrap = node("section", null, "sec decision-log");
    wrap.setAttribute("aria-label", "Daily decisions");
    wrap.append(bar, summary);
    if (total) wrap.append(comparison);
    root.append(wrap);
    const pages = Math.ceil(entries.length / pageSize);
    state.page = Math.min(state.page, Math.max(pages - 1, 0));
    const start = state.page * pageSize;
    if (!entries.length) {
      wrap.append(node("p", "No saved decisions in the last 30 days.", "hint"));
      return;
    }
    const pager = (below = false) => {
      const nav = node("nav", null, "decision-pages");
      nav.setAttribute(
        "aria-label",
        below ? "Decision history below rows" : "Decision history",
      );
      const range = node(
        "span",
        start +
          1 +
          "–" +
          Math.min(start + pageSize, entries.length) +
          " of " +
          entries.length +
          " rows",
        "num",
      );
      if (!below) range.setAttribute("aria-live", "polite");
      nav.append(range);
      for (const [label, step] of [
        ["Newer", -1],
        ["Older", 1],
      ]) {
        const button = node("button", label);
        button.type = "button";
        button.dataset.step = step;
        button.disabled = state.page + step < 0 || state.page + step >= pages;
        button.onclick = () => {
          state.page += step;
          draw();
          const pager = root.querySelector(".decision-pages");
          (
            pager.querySelector('[data-step="' + step + '"]:enabled') ||
            pager.querySelector("button:enabled")
          ).focus({ preventScroll: true });
          pager.scrollIntoView({ block: "nearest" });
        };
        nav.append(button);
      }
      return nav;
    };
    if (pages > 1) wrap.append(pager());
    const table = node("table", null, "tbl stack");
    const hr = node("tr");
    for (const [t, c] of [
      ["Day"],
      ["Site"],
      ["Decisions", "r"],
      ["Opted in", "r"],
      ["Refused all", "r"],
      ["Opt-in share"],
    ]) {
      const th = node("th", t, c);
      th.scope = "col";
      hr.append(th);
    }
    const thead = node("thead");
    thead.append(hr);
    const tbody = node("tbody");
    for (const { day, s, d } of entries.slice(start, start + pageSize)) {
      const tr = node("tr");
      const when = node("td", null, "wide");
      const t = node("time", label(day));
      t.dateTime = day;
      when.append(t);
      const cells = [
        when,
        node("td", s.project.config.name),
        node("td", fmt.format(d.total), "r num"),
        node("td", fmt.format(d.granted), "r num"),
        node("td", fmt.format(d.total - d.granted), "r num"),
        node("td"),
      ];
      cells[5].append(mix(d.total, d.granted));
      for (const [i, l] of [
        "",
        "Site",
        "Decisions",
        "Opted in",
        "Refused all",
        "Share",
      ].entries())
        if (l) cells[i].dataset.l = l;
      tr.append(...cells);
      tbody.append(tr);
    }
    table.append(thead, tbody);
    const scroll = node("div", null, "tbl-wrap");
    scroll.append(table);
    wrap.append(scroll);
    if (pages > 1) wrap.append(pager(true));
  };
  draw();
}

// Loading and error-recovery states for the Overview/Decisions roots. The
// caller (dashboard.js loadOverview) renders loading before the fetch and the
// error panel in its catch, passing a retry that re-runs the load.
export function renderOverviewLoading(root) {
  root.setAttribute("aria-busy", "true");
  const sec = node("section", null, "sec overview-loading");
  sec.setAttribute("aria-label", "Loading overview");
  for (let i = 0; i < 3; i++) sec.append(node("div", null, "skeleton-row"));
  root.replaceChildren(sec);
}
export function renderOverviewError(root, { message, retry }) {
  root.removeAttribute("aria-busy");
  const sec = node("section", null, "sec empty overview-error");
  sec.setAttribute("role", "alert");
  sec.append(
    node("h2", "Overview didn’t load"),
    node(
      "p",
      (message ? message + " " : "") +
        "Your projects and records are unaffected. Check your connection, then try again.",
      "hint",
    ),
  );
  if (retry) {
    const b = node("button", "Try again", "primary");
    b.type = "button";
    b.onclick = () => {
      b.disabled = true;
      b.textContent = "Retrying…";
      Promise.resolve(retry()).catch(() => {});
    };
    sec.append(b);
  }
  root.replaceChildren(sec);
}
