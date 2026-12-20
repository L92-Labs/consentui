// ConsentUI checker report. Renders a hosted scan result (or the synthetic
// sample) inside an empty #scan-results root. Synchronous, no network, no
// inline styles or handlers, so it runs under a strict CSP. The parent owns the
// #scan-handoff click, showing the root and moving focus.
(() => {
  const SVG = "http://www.w3.org/2000/svg";
  const ORDER = ["initial", "reject", "accept", "withdraw", "mobile"];
  const NAMES = {
    initial: ["Before any choice", "Desktop, first load"],
    reject: ["After reject", "Desktop, reject clicked"],
    accept: ["After accept", "Desktop, accept clicked"],
    withdraw: ["After withdrawal", "Desktop, reopened and rejected after accepting"],
    mobile: ["Phone, first load", "390 × 844, before any choice"],
  };
  const PURPOSE = { analytics: "Analytics", marketing: "Marketing", replay: "Session replay", review: "Manual review", necessary: "Necessary" };
  const LEVEL = { pass: "OK", incomplete: "Incomplete", review: "Review", info: "Note" };
  let uid = 0;

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) if (c != null && c !== false) node.append(c);
    return node;
  }
  function svg(tag, attrs, text) {
    const node = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text != null) node.textContent = text;
    return node;
  }
  const strings = (a) => (Array.isArray(a) ? a.filter((v) => typeof v === "string").slice(0, 100) : []);
  const list = (a) => (a.length ? a.join(", ") : "none");

  function fixFor(rec, by) {
    const scn = rec.scenario;
    const DEFAULT = [
      "<script>",
      "  window.dataLayer = window.dataLayer || [];",
      "  function gtag(){dataLayer.push(arguments);}",
      "  gtag('consent', 'default', {",
      "    ad_storage: 'denied',",
      "    analytics_storage: 'denied',",
      "    ad_user_data: 'denied',",
      "    ad_personalization: 'denied',",
      "    wait_for_update: 500",
      "  });",
      "</script>",
      "<!-- then load gtag.js or Tag Manager -->",
    ].join("\n");
    if (rec.kind === "default")
      return {
        title: "Deny every signal by default, before any Google tag",
        steps: ["Place this snippet above gtag.js or the Tag Manager container.", "Keep all four signals denied until the visitor chooses."],
        snippet: DEFAULT,
        pass: "Pass: “Before any choice” shows denied for all four signals in the Default column.",
      };
    if (rec.kind === "storage") {
      const vendors = list(strings(by[scn]?.storage));
      const early = scn === "initial" || scn === "mobile";
      return {
        title: early ? "Review when " + vendors + " starts" : "Check what " + vendors + " keeps",
        steps: early
          ? ["Identify the script that writes this storage and confirm its purpose.", "For optional storage, wait for consent to that purpose before starting the script."]
          : ["Stop optional collection and use the service’s opt-out API.", "Check the exact cookies and local storage keys the service owns. Remove optional data using the original scope."],
        pass: "Recheck “" + NAMES[scn][0] + "” in a fresh browser and verify the optional storage is absent.",
      };
    }
    if (rec.kind === "update")
      return {
        title: "Check the consent update order",
        steps: ["Compare the visitor’s choice with the update and request signals.", "Send the corresponding update before another tag can run. For a full refusal, deny all four signals."],
        snippet: "gtag('consent', 'update', {\n  ad_storage: 'denied',\n  analytics_storage: 'denied',\n  ad_user_data: 'denied',\n  ad_personalization: 'denied'\n});",
        pass: "Confirm that the next request reflects the visitor’s choice.",
      };
    if (rec.kind === "accept")
      return {
        title: "Verify the accepted purposes",
        steps: ["Check which Google services the notice actually offers.", "Update only the signals for purposes the visitor accepted."],
        pass: "Compare the Update column with the purposes selected in the notice.",
      };
    if (rec.kind === "action")
      return {
        title: "Test the action manually",
        steps: ["Try the action in a fresh browser. The scanner recognizes a limited set of banner controls.", "Check that visitors can accept, reject and reopen the notice."],
        pass: "Confirm the choice takes effect and can be changed.",
      };
    return null;
  }

  function analytics(r) {
    if (!r.observed) return "—";
    const g = r.google || {};
    return g.update?.analytics_storage || g.default?.analytics_storage || "not set";
  }

  function comparison(row, by) {
    const baseline = row.scenario === "withdraw" ? by.accept : by.initial;
    if (!row.observed || !baseline?.observed || !["accept", "reject", "withdraw"].includes(row.scenario)) return null;
    const changes = [];
    for (const [field, label] of [["storage", "Storage matches"], ["requests", "Request attempts"]]) {
      const from = new Set(baseline[field]);
      const to = new Set(row[field]);
      const added = [...to].filter((name) => !from.has(name));
      const gone = [...from].filter((name) => !to.has(name));
      if (added.length) changes.push(label + " only after: " + list(added));
      if (gone.length) changes.push(label + " only before: " + list(gone));
      if (field === "storage") {
        const both = [...to].filter((name) => from.has(name));
        if (both.length) changes.push("Storage matched at both checks: " + list(both));
      }
    }
    const signal = (r, k) => r.google?.update?.[k] || r.google?.default?.[k] || "not set";
    for (const key of ["analytics_storage", "ad_storage", "ad_user_data", "ad_personalization"]) {
      const from = signal(baseline, key), to = signal(row, key);
      if (from !== to) changes.push(key + ": " + from + " → " + to);
    }
    return el("div", { class: "cr-changes" },
      el("strong", null, row.scenario === "withdraw" ? "Accepted → withdrawn" :
        row.scenario === "reject" ? "First visit → rejected" : "First visit → accepted"),
      changes.length ? el("ul", null, changes.map((line) => el("li", null, line))) :
        el("p", null, "No change in matched services or consent signals was visible in these snapshots."));
  }

  function illustration() {
    // Synthetic sample only: the times below are part of the made-up example.
    const s = svg("svg", { viewBox: "0 0 520 78", class: "cr-tl", "aria-hidden": "true", focusable: "false" });
    s.append(
      svg("rect", { x: 0, y: 34, width: 520, height: 8, rx: 4, class: "cr-tl-track" }),
      svg("rect", { x: 0, y: 34, width: 218, height: 8, rx: 4, class: "cr-tl-load" }),
      svg("rect", { x: 218, y: 34, width: 148, height: 8, class: "cr-tl-gap" }),
      svg("circle", { cx: 4, cy: 38, r: 5, class: "cr-tl-dot" }),
      svg("text", { x: 0, y: 68, class: "cr-tl-muted" }, "0 s"),
      svg("line", { x1: 218, y1: 18, x2: 218, y2: 52, class: "cr-tl-bad" }),
      svg("circle", { cx: 218, cy: 38, r: 7, class: "cr-tl-ring cr-tl-bad" }),
      svg("text", { x: 218, y: 12, "text-anchor": "middle", class: "cr-tl-badtext" }, "_ga · 0.84 s"),
      svg("line", { x1: 366, y1: 18, x2: 366, y2: 52, class: "cr-tl-ok" }),
      svg("circle", { cx: 366, cy: 38, r: 7, class: "cr-tl-ring cr-tl-ok" }),
      svg("text", { x: 366, y: 12, "text-anchor": "middle", class: "cr-tl-oktext" }, "Banner · 1.41 s"),
      svg("text", { x: 292, y: 68, "text-anchor": "middle", class: "cr-tl-badtext" }, "0.57 s before banner"),
      svg("text", { x: 520, y: 68, "text-anchor": "end", class: "cr-tl-muted" }, "2.0 s"),
    );
    return el(
      "figure",
      { class: "cr-illus" },
      s,
      el("figcaption", null, "In this example, _ga was written 0.57 seconds before the banner appeared. Live scans do not measure timing."),
    );
  }

  function zoomDialog(id) {
    const img = el("img", { alt: "" });
    const title = el("h3", { id: id + "-dlg-title" });
    const close = el("button", { type: "button", class: "cr-close", "aria-label": "Close enlarged screenshot" }, "×");
    const dlg = el("dialog", { class: "cr-dialog", "aria-labelledby": id + "-dlg-title" }, el("div", { class: "cr-dhead" }, title, close), el("div", { class: "cr-dimg" }, img));
    close.addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close();
    });
    let opener = null;
    dlg.addEventListener("close", () => opener?.focus());
    return {
      node: dlg,
      open(src, alt, label, from) {
        img.src = src;
        img.alt = alt;
        title.textContent = label;
        opener = from;
        if (typeof dlg.showModal === "function") dlg.showModal();
        else dlg.setAttribute("open", "");
        close.focus();
      },
    };
  }

  function render({ root, data, recs, dashboard, sample, scenario }) {
    if (!root || !data) return;
    const id = "cr" + ++uid;
    recs = Array.isArray(recs) ? recs.filter((r) => r && typeof r.text === "string") : [];
    const results = Array.isArray(data.results) ? data.results : [];
    const by = Object.fromEntries(results.map((r) => [r.scenario, r]));
    const ordered = [...ORDER.filter((k) => by[k]).map((k) => by[k]), ...results.filter((r) => !ORDER.includes(r.scenario))];
    const vendors = (Array.isArray(data.suggestions?.vendors) ? data.suggestions.vendors : []).filter((v) => v && typeof v.name === "string");
    const cookies = (Array.isArray(data.suggestions?.cookies) ? data.suggestions.cookies : []).filter((c) => c && typeof c.name === "string");
    const rowState = (row) => {
      if (!row.observed) return ["incomplete", "Incomplete"];
      return recs.some((r) => r.scenario === row.scenario && r.level === "review")
        ? ["review", "Review"] : ["clear", "Observed"];
    };
    const reviewN = recs.filter((r) => r.level === "review").length;
    const incompleteN = results.filter((r) => !r.observed).length;
    const skipped = Number(data.skipped) || 0;
    const zoom = zoomDialog(id);
    let select = () => {};

    // ---------- header ----------
    const host = (() => {
      try {
        return new URL(data.origin).host;
      } catch {
        return String(data.origin);
      }
    })();
    const head = el(
      "header",
      { class: "cr-head" },
      el("span", { class: "cr-fav", "aria-hidden": "true" }, (host.replace(/^www\./, "")[0] || "?").toUpperCase()),
      el(
        "div",
        { class: "cr-headtext" },
        el("h3", { id: "scan-results-title", tabindex: "-1", class: "cr-title" }, sample ? "Fold Press" : "Scan of ", !sample && el("span", { id: "scan-origin" }, data.origin)),
        el(
          "p",
          { class: "cr-meta" },
          sample ? [el("span", { class: "cr-tag cr-tag-sample" }, "Synthetic sample"), el("span", null, host)] : el("span", { class: "cr-tag" }, "Hosted scan"),
          el("span", null, results.length + " scenarios"),
          el("span", null, vendors.length + (vendors.length === 1 ? " service recognized" : " services recognized")),
        ),
      ),
    );
    // ---------- verdict ----------
    const lead = reviewN
      ? [reviewN + (reviewN === 1 ? " finding needs review" : " findings need review"), "Check the evidence before making changes."]
      : !vendors.length
        ? ["No recognized services", "Check the setup manually. A replay may miss services."]
      : incompleteN
        ? ["Coverage is incomplete", incompleteN + (incompleteN === 1 ? " scenario was incomplete." : " scenarios were incomplete.")]
        : ["No issues flagged in this capture", "Only recognized services and signals are checked."];
    const verdict = el(
      "div",
      { class: "cr-verdict" + (reviewN ? " is-review" : incompleteN ? " is-incomplete" : " is-clear") },
      el("div", { class: "cr-lead" }, el("span", { class: "cr-ic", "aria-hidden": "true" }, reviewN ? "!" : incompleteN ? "?" : "i"), el("div", null, el("b", null, lead[0]), el("span", null, lead[1]))),
      el(
        "dl",
        { class: "summary cr-summary", id: "scan-summary" },
        ...[["Services", vendors.length], ["Review items", reviewN], ["Incomplete", incompleteN], ["Skipped requests", skipped]].map(([k, v]) =>
          el("div", { class: k === "Review items" && v ? "is-review" : k === "Incomplete" && v ? "is-incomplete" : null }, el("dt", null, k), el("dd", null, String(v))),
        ),
      ),
    );

    // ---------- findings ----------
    const fixes = [];
    let n = 0;
    const findingItems = recs.map((r) => {
      const scn = r.scenario;
      const fix = r.level === "review" || r.level === "incomplete" ? fixFor(r, by) : null;
      const label = r.level === "review" ? "F" + ++n : null;
      if (fix) fixes.push({ ...fix, label, level: r.level, scn, fid: id + "-fix-" + fixes.length });
      const actions = [];
      if (fix) actions.push(el("a", { class: "cr-btn cr-btn-pri", href: "#" + fixes[fixes.length - 1].fid }, "See fix"));
      if (scn && by[scn]) {
        const b = el("button", { type: "button", class: "cr-btn" }, "Open scenario");
        b.addEventListener("click", () => select(scn, true));
        actions.push(b);
      }
      return el(
        "li",
        { class: r.level + " cr-finding" },
        el("span", { class: "pill" }, LEVEL[r.level] || "Note"),
        label ? el("span", { class: "cr-n", "aria-hidden": "true" }, label) : null,
        el("span", { class: "cr-ftext" }, r.text),
        actions.length ? el("span", { class: "cr-row" }, actions) : null,
      );
    });
    const findings = el(
      "section",
      { class: "cr-sec", "aria-labelledby": id + "-h-find" },
      el("h4", { id: id + "-h-find" }, "Findings"),
      sample ? illustration() : null,
      el("ul", { class: "findings cr-findings", id: "scan-recs" }, findingItems.length ? findingItems : el("li", { class: "info cr-finding" }, el("span", { class: "pill" }, "Note"), el("span", { class: "cr-ftext" }, "No recommendations."))),
    );

    // ---------- scenario matrix ----------
    const rows = el("div", { class: "cr-rows", role: "tablist", "aria-label": "Scenarios", "aria-orientation": "vertical" });
    const panels = el("div", { class: "scenarios cr-panels", id: "scan-scenarios" });
    const tabs = [];
    ordered.forEach((r, i) => {
      const [title] = NAMES[r.scenario] || [r.scenario];
      const [state, stateLabel] = rowState(r);
      const tid = id + "-tab-" + i;
      const pid = id + "-panel-" + i;
      const a = analytics(r);
      const tab = el(
        "button",
        { type: "button", role: "tab", id: tid, class: "cr-mrow", "aria-controls": pid, "aria-selected": "false", tabindex: "-1", "data-key": r.scenario },
        el("span", { class: "cr-mname" }, title),
        el("span", { class: "cr-mcell" }, el("span", { class: "cr-mlabel" }, "analytics_storage "), el("span", { class: a === "granted" ? "v-granted" : a === "denied" ? "v-denied" : "v-none" }, a)),
        el("span", { class: "cr-mcell" }, el("span", { class: "cr-mlabel" }, "Storage "), r.observed ? list(strings(r.storage)) : "—"),
        el("span", { class: "cr-state is-" + state }, stateLabel),
      );
      tab.addEventListener("click", () => select(r.scenario));
      tabs.push(tab);
      rows.append(tab);
      const card = typeof scenario === "function" ? scenario(r) : el("article", { class: "scenario", "data-scenario": r.scenario }, title);
      const diff = comparison(r, by);
      if (diff) card.querySelector(".hint").after(diff);
      const shotKey = r.scenario === "initial" ? "desktop" : r.scenario === "mobile" ? "mobile" : null;
      const panel = el("div", { role: "tabpanel", id: pid, class: "cr-panel", "aria-labelledby": tid, tabindex: "0", hidden: true }, card);
      if (shotKey && shotSrc(shotKey)) panel.append(shotFigure(shotKey, "cr-pshot"));
      panels.append(panel);
    });
    rows.addEventListener("keydown", (e) => {
      const i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      const next = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (next == null) return;
      e.preventDefault();
      const t = tabs[(next + tabs.length) % tabs.length];
      select(t.dataset.key, false, true);
    });
    select = (key, scroll, focusTab) => {
      tabs.forEach((t, i) => {
        const on = t.dataset.key === key;
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
        panels.children[i].hidden = !on;
        if (on && focusTab) t.focus();
        if (on && scroll) {
          matrix.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
          t.focus({ preventScroll: true });
        }
      });
    };
    const matrix = el(
      "section",
      { class: "cr-sec", "aria-labelledby": id + "-h-scn" },
      el("h4", { id: id + "-h-scn" }, "Before and after consent"),
      el("p", { class: "cr-sub" }, "Compare rejection and acceptance with the first visit. Withdrawal is compared with acceptance. Acceptance runs in a separate visit, so content can vary. The phone check covers the first visit only."),
      el("div", { class: "cr-matrix" }, el("div", { class: "cr-mtable" }, el("div", { class: "cr-mhead", "aria-hidden": "true" }, el("span", null, "Visitor action"), el("span", null, "analytics_storage"), el("span", null, "Storage"), el("span", null, "Result")), rows), panels),
    );

    // ---------- fixes ----------
    const fixSec = fixes.length
      ? el(
          "section",
          { class: "cr-sec", "aria-labelledby": id + "-h-fix" },
          el("h4", { id: id + "-h-fix" }, "Recommended fixes"),
          el("p", { class: "cr-sub" }, "Templates to adapt to your site. Scan again after you deploy them."),
          el(
            "div",
            { class: "cr-fixes" },
            fixes.map((f) => {
              const pre = f.snippet ? el("pre", { class: "cr-code", tabindex: "0", "aria-label": "Code for: " + f.title }, el("code", null, f.snippet)) : null;
              const actions = [];
              if (pre && navigator.clipboard?.writeText) {
                const b = el("button", { type: "button", class: "cr-btn" }, "Copy snippet");
                const msg = el("span", { class: "cr-copied", role: "status" });
                b.addEventListener("click", () =>
                  navigator.clipboard.writeText(f.snippet).then(
                    () => (msg.textContent = "Copied."),
                    () => (msg.textContent = "Copy failed. Select the code instead."),
                  ),
                );
                actions.push(b, msg);
              }
              if (f.scn && by[f.scn]) {
                const b = el("button", { type: "button", class: "cr-btn cr-btn-ghost" }, "View scenario");
                b.addEventListener("click", () => select(f.scn, true));
                actions.push(b);
              }
              return el(
                "article",
                { class: "cr-fix", id: f.fid, tabindex: "-1" },
                el("div", { class: "cr-fixhead" }, el("span", { class: "cr-tag " + (f.level === "review" ? "cr-tag-red" : "cr-tag-amber") }, f.label || "Incomplete"), el("h5", null, f.title)),
                el("ol", null, f.steps.map((s) => el("li", null, s))),
                pre,
                el("p", { class: "cr-pass" }, f.pass),
                actions.length ? el("div", { class: "cr-row" }, actions) : null,
              );
            }),
          ),
        )
      : null;

    // ---------- screenshots ----------
    function shotSrc(key) {
      const b64 = data.screenshots?.[key];
      return typeof b64 === "string" && b64.length < 4e6 && /^[A-Za-z0-9+/]+=*$/.test(b64) ? "data:image/jpeg;base64," + b64 : null;
    }
    function shotFigure(key, extra) {
      const label = key === "desktop" ? "Desktop, before any choice" : "Phone, before any choice";
      const src = shotSrc(key);
      const alt = (sample ? "Synthetic sample image" : "Screenshot") + " of " + data.origin + ": " + label.toLowerCase();
      const btn = el("button", { type: "button", class: "cr-zoom", "aria-label": "Enlarge screenshot: " + label }, el("img", { src, alt, loading: "lazy" }), el("span", { class: "cr-zoomhint", "aria-hidden": "true" }, "Enlarge"));
      btn.addEventListener("click", () => zoom.open(src, alt, label, btn));
      return el("figure", { class: key + " " + (extra || "cr-shot") }, btn, el("figcaption", null, label + (sample ? " · synthetic" : "")));
    }
    const shots = ["desktop", "mobile"].filter(shotSrc).map((k) => shotFigure(k));
    const shotSec = el(
      "section",
      { class: "cr-sec", "aria-labelledby": id + "-h-shots" },
      el("h4", { id: id + "-h-shots" }, "Screenshots"),
      el("div", { class: "shots cr-shots", id: "scan-shots" }, shots.length ? shots : el("p", { class: "hint" }, "No screenshots were captured.")),
    );

    // ---------- suggestions + handoff ----------
    const handoff = el("button", { type: "button", class: "primary cr-btn cr-btn-pri", id: "scan-handoff" }, dashboard ? "Create project in dashboard" : "Download suggestions (JSON)");
    const sugSec = el(
      "section",
      { class: "cr-sec", "aria-labelledby": id + "-h-sug" },
      el("h4", { id: id + "-h-sug" }, "Suggested notice entries"),
      el(
        "div",
        { class: "table cr-table", tabindex: "0", role: "region", "aria-label": "Suggested services" },
        el(
          "table",
          null,
          el("thead", null, el("tr", null, el("th", { scope: "col" }, "Service"), el("th", { scope: "col" }, "Purpose"), el("th", { scope: "col" }, "Matched storage prefixes"))),
          el(
            "tbody",
            { id: "scan-suggestions" },
            vendors.length
              ? vendors.map((v) => el("tr", null, el("td", null, v.name), el("td", null, PURPOSE[v.purpose] || "Manual review"), el("td", null, list(cookies.filter((c) => c.vendor === v.name).map((c) => c.name)))))
              : el("tr", null, el("td", { colspan: "3" }, "No recognized services to suggest.")),
          ),
        ),
      ),
      !sample && el("div", { class: "buttons handoff cr-handoff" }, handoff),
      !sample && el(
        "p",
        { class: "hint", id: "scan-handoff-note" },
        dashboard
          ? "Opens the dashboard with this origin and " + vendors.length + " service name(s) as an unsaved project. Nothing is saved until you choose to."
          : "Downloads this origin and the suggested services as a file you can import in the dashboard.",
      ),
    );

    const manual = el("section", { class: "cr-sec cr-manual" },
      el("h4", null, "What to verify by hand"),
      el("p", null, "This scan supports a CMP compliance review. It cannot certify legal compliance."),
      el("ul", null,
        el("li", null, "Compare the purposes and vendors shown in your notice with the services you actually use."),
        el("li", null, "Test partial choices, a return visit and withdrawal on mobile and desktop in each market you serve."),
        el("li", null, "Verify saved consent records and downstream behavior, including server-side tags and requests skipped by this scan.")));
    const wrap = el("div", { class: "cr" + (sample ? " cr-is-sample" : "") }, head, verdict, matrix, findings, fixSec, !sample && shotSec, manual, sugSec, zoom.node);
    root.replaceChildren(wrap);
    if (ordered.length) {
      const first = ordered.find((r) => rowState(r)[0] === "review") || ordered[0];
      select(first.scenario);
    }
  }

  window.renderCheckerReport = render;
})();
