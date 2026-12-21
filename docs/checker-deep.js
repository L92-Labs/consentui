/* Deep audit report: window.renderDeep10(root, data[, {sample}]).
   Evidence-first section with the shared scores (window.auditMetrics10),
   repeatability, missing evidence and a before/after snapshot comparison.
   DOM-only rendering (no innerHTML), CSP-safe. Nothing is stored
   until the user opts in to a snapshot or local history. */
(function () {
  "use strict";

  var STORE_KEY = "consentui.deep10.snapshots.v1";
  var HISTORY_KEY = "consentui.audit11.history.v1";
  var HISTORY_LIMIT = 10;
  var HISTORY_TOTAL = 100;
  var historyScans = new WeakMap();
  var historyCatalog;
  var historyScriptUrl = document.currentScript?.src || document.baseURI;
  var SNAP_SCHEMA = "consentui.deep-snapshot";
  var CMP_SCHEMA = "consentui.deep-comparison";
  var VERSION = 2;
  var METRICS = "audit10";
  var MAX_IMPORT = 128 * 1024;
  var GATE = 70;
  var STATUSES = { verified: "Verified", issue: "Issue", conditional: "Conditional", insufficient: "Insufficient evidence" };
  var ORDER = { issue: 0, conditional: 1, insufficient: 2, verified: 3 };
  var CATEGORIES = { consent: "Consent", tracking: "Tracking" };
  var REASONS = {
    unsupported: "This banner adapter cannot isolate that purpose. No choice was submitted.",
    unconfirmed: "The control or its saved state could not be confirmed.",
    timeout: "The page did not settle in time.",
    "no-banner": "No consent banner control was found.",
    "banner-not-found": "No consent banner control was found.",
    "no-control": "The requested button was not found.",
    blocked: "The site blocked the automated browser.",
    "bot-check": "A bot check stopped the run.",
    captcha: "A CAPTCHA stopped the run.",
    navigation: "The page navigated away during the run.",
    budget: "The deep audit time budget ran out.",
    "not-run": "Not run in this scan.",
    "store-read-failed": "Browser storage could not be read.",
    truncated: "The recording hit its size limit."
  };

  // ---------- sanitizing ----------
  function clean(value, max) {
    if (value === null || value === undefined) return "";
    return String(value).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 160);
  }
  function code(value) {
    return clean(value, 48).toLowerCase().replace(/[^a-z0-9._-]/g, "-");
  }
  function names(list) {
    if (!Array.isArray(list)) return [];
    var seen = {}, out = [];
    for (var i = 0; i < list.length && out.length < 50; i++) {
      var n = clean(list[i], 60);
      if (n && !seen[n]) { seen[n] = 1; out.push(n); }
    }
    return out.sort();
  }
  function score(v) {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
    var n = Number(v);
    return isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
  }
  function safeOrigin(v) {
    try {
      var u = new URL(String(v || ""));
      return /^https?:$/.test(u.protocol) ? u.origin : "unknown";
    } catch (e) { return "unknown"; }
  }
  function profileOf(p) {
    p = p && typeof p === "object" ? p : {};
    return {
      id: code(p.id || "default") || "default",
      label: clean(p.label || p.id || "Browser default", 60),
      locale: clean(p.locale, 20),
      timezoneId: clean(p.timezoneId, 40),
      gpc: p.gpc === true
    };
  }
  var MODES = { deep: "Deep audit", extended: "Extended", standard: "Standard" };
  var DEVICES = { all: "All devices", desktop: "Desktop", tablet: "Tablet", mobile: "Mobile" };
  // Everything that changes what a scan can observe: two snapshots are only
  // comparable when all of it matches.
  function scopeOf(data) {
    var net = data.network && typeof data.network === "object" ? data.network : null;
    var results = Array.isArray(data.results) ? data.results : [];
    return {
      origin: safeOrigin(data.origin),
      ...(/^[0-9a-f]{64}$/.test(data.pageScope) ? {pages: data.pageScope} : {}),
      profile: profileOf(data.profile),
      mode: data.deep && typeof data.deep === "object" ? "deep" : results.some(function (r) { return r && r.followUp; }) ? "extended" : "standard",
      device: DEVICES[data.device] && data.device !== "all" ? data.device : "all",
      runner: net ? code(net.runner) || "unknown" : "default",
      colo: net ? code(net.colo) || "unknown" : "default",
      metrics: METRICS
    };
  }
  function normScope(s) {
    s = s && typeof s === "object" ? s : {};
    return {
      origin: safeOrigin(s.origin),
      ...(/^[0-9a-f]{64}$/.test(s.pages) ? {pages: s.pages} : {}),
      profile: profileOf(s.profile),
      mode: MODES[s.mode] ? s.mode : "unknown",
      device: DEVICES[s.device] ? s.device : "unknown",
      runner: code(s.runner) || "unknown",
      colo: code(s.colo) || "unknown",
      metrics: s.metrics === METRICS ? METRICS : "unknown"
    };
  }
  function scopeKey(s) {
    var p = s.profile;
    return [s.origin, s.pages, p.id, p.locale, p.timezoneId, p.gpc ? "gpc" : "nogpc", s.mode, s.device, s.runner, s.colo, s.metrics].join("|");
  }
  function scopeLabel(s) {
    var p = s.profile, parts = [s.origin.replace(/^https?:\/\//, ""), p.label];
    if (p.locale) parts.push(p.locale);
    if (p.gpc) parts.push("GPC on");
    parts.push((MODES[s.mode] || "Unknown mode").toLowerCase(), (DEVICES[s.device] || "unknown devices").toLowerCase());
    if (s.runner !== "default") parts.push("runner " + s.runner.toUpperCase() + (s.colo !== "unknown" ? " " + s.colo.toUpperCase() : ""));
    return parts.join(" \u00b7 ");
  }
  function scopeDiff(a, b) {
    var out = [];
    if (a.origin !== b.origin) out.push("site");
    if (a.pages !== b.pages) out.push("page selection");
    var pa = a.profile, pb = b.profile;
    if (pa.id !== pb.id || pa.locale !== pb.locale || pa.timezoneId !== pb.timezoneId || pa.gpc !== pb.gpc) out.push("browser profile");
    if (a.mode !== b.mode) out.push("scan mode");
    if (a.device !== b.device) out.push("devices");
    if (a.runner !== b.runner || a.colo !== b.colo) out.push("network runner");
    if (a.metrics !== b.metrics) out.push("scoring version");
    return out;
  }

  // ---------- model ----------
  function normFinding(f) {
    if (!f || typeof f !== "object") return null;
    var scenario = code(f.scenario);
    if (!scenario) return null;
    return {
      category: CATEGORIES[f.category] ? f.category : "other",
      scenario: scenario,
      status: STATUSES[f.status] ? f.status : "insufficient",
      reason: clean(f.reason, 220)
    };
  }
  function readMetrics(data) {
    var m = null;
    try { m = typeof window.auditMetrics10 === "function" ? window.auditMetrics10(data) : null; } catch (e) { m = null; }
    var ok = !!(m && typeof m === "object");
    m = ok ? m : {};
    var part = function (x) { x = x || {}; return { score: score(x.score), coverage: score(x.coverage) }; };
    return {
      available: ok,
      consent: part(m.consent),
      tracking: part(m.tracking),
      coverage: score(m.coverage),
      findings: (Array.isArray(m.findings) ? m.findings : []).slice(0, 80).map(normFinding).filter(Boolean)
    };
  }
  function normRun(r) {
    if (!r || typeof r !== "object") return null;
    var scenario = code(r.scenario);
    if (!scenario) return null;
    var gcs = Array.isArray(r.gcs) ? r.gcs : Array.isArray(r.hits) ? r.hits.map(function (h) { return h && h.gcs; }) : [];
    var ms = Number(r.elapsedMs ?? r.observations?.timing?.elapsedMs);
    return {
      scenario: scenario,
      observed: r.observed === true && !r.truncated,
      reason: r.truncated ? "truncated" : code(r.reason),
      requests: names(r.requests),
      storage: names(r.storage),
      writes: names(r.writes || (r.observations?.lifecycle || []).filter(function (e) { return ["created", "expiry-extended"].includes(e.action); }).map(function (e) { return e.vendor; })),
      incomplete: names(r.incompleteStores || r.observations?.incompleteStores),
      gcs: names(gcs).filter(function (g) { return /^G1[0-9]{2}$/.test(g); }),
      choice: clean(r.recordedChoice, 40),
      elapsedMs: r.elapsedMs !== undefined && r.elapsedMs !== null && isFinite(ms) && ms >= 0 ? Math.round(ms) : null
    };
  }
  // Repeats are extra fresh runs of an original scenario: compare them with
  // the original result ("mobile-initial" repeats the "mobile" first visit).
  function readRuns(data) {
    var deep = data.deep && typeof data.deep === "object" ? data.deep : null;
    var originals = (Array.isArray(data.results) ? data.results : []).slice(0, 60).map(normRun).filter(Boolean);
    var repeats = deep && Array.isArray(deep.runs) ? deep.runs.slice(0, 200).map(normRun).filter(Boolean) : [];
    var byScenario = {}, order = [];
    var push = function (s, r, kind) {
      if (!byScenario[s]) { byScenario[s] = { original: null, repeats: [] }; order.push(s); }
      if (kind === "o") byScenario[s].original = r; else byScenario[s].repeats.push(r);
    };
    originals.forEach(function (r) { push(r.scenario === "mobile" ? "mobile-initial" : r.scenario, r, "o"); });
    repeats.forEach(function (r) { push(r.scenario === "mobile" ? "mobile-initial" : r.scenario, r, "r"); });
    var groups = order.map(function (s) {
      var g = byScenario[s];
      var all = (g.original ? [g.original] : []).concat(g.repeats);
      var seen = all.filter(function (r) { return r.observed; });
      var sigs = {};
      seen.forEach(function (r) { sigs[[r.requests.join(","), r.storage.join(","), r.gcs.join(","), r.choice, r.writes.join(","), r.incomplete.join(",")].join("/")] = 1; });
      var union = function (k) { var a = []; all.forEach(function (r) { a = a.concat(r[k]); }); return names(a); };
      var times = g.repeats.map(function (r) { return r.elapsedMs; }).filter(function (v) { return v !== null; });
      return {
        scenario: s === "mobile-initial" && !g.repeats.length ? "mobile" : s,
        repeats: g.repeats.length,
        hasOriginal: !!g.original,
        runs: all.length,
        observed: seen.length,
        patterns: Object.keys(sigs).length,
        requests: union("requests"),
        storage: union("storage"),
        writes: names([].concat.apply([], g.repeats.map(function (r) { return r.writes; }))),
        gcs: union("gcs"),
        reasons: names(all.filter(function (r) { return !r.observed; }).map(function (r) { return r.reason; })),
        elapsedMs: times.length ? Math.round(times.reduce(function (a, b) { return a + b; }, 0) / times.length) : null
      };
    });
    var skipped = [];
    var sk = deep ? deep.skipped : null;
    if (sk && typeof sk === "object" && !Array.isArray(sk)) {
      Object.keys(sk).slice(0, 30).forEach(function (k) {
        var n = Math.round(Number(sk[k]));
        if (n > 0) skipped.push({ reason: code(k), count: n });
      });
    }
    return { deep: !!deep, groups: groups, skipped: skipped };
  }
  function snapshotOf(data, metrics) {
    return {
      schema: SNAP_SCHEMA,
      version: VERSION,
      savedAt: new Date().toISOString(),
      scope: scopeOf(data),
      scores: {
        consent: metrics.consent.score, consentCoverage: metrics.consent.coverage,
        tracking: metrics.tracking.score, trackingCoverage: metrics.tracking.coverage,
        coverage: metrics.coverage
      },
      findings: metrics.findings
    };
  }
  function normSnapshot(raw) {
    if (!raw || typeof raw !== "object" || raw.schema !== SNAP_SCHEMA || raw.version !== VERSION) return null;
    var s = raw.scope;
    var sc = raw.scores && typeof raw.scores === "object" ? raw.scores : {};
    var saved = new Date(String(raw.savedAt));
    if (isNaN(saved.getTime())) return null;
    return {
      schema: SNAP_SCHEMA,
      version: VERSION,
      savedAt: saved.toISOString(),
      scope: normScope(s),
      scores: {
        consent: score(sc.consent), consentCoverage: score(sc.consentCoverage),
        tracking: score(sc.tracking), trackingCoverage: score(sc.trackingCoverage),
        coverage: score(sc.coverage)
      },
      findings: (Array.isArray(raw.findings) ? raw.findings : []).slice(0, 80).map(normFinding).filter(Boolean)
    };
  }
  // Diff by category + scenario. Only verified <-> issue is a claim (resolved
  // or regressed); any change involving conditional, insufficient or a missing
  // check is an evidence change and makes no claim. Score deltas are shown
  // only when the same checks were decisive (verified or issue) in both scans.
  function compare(base, cur) {
    var key = function (f) { return f.category + ":" + f.scenario; };
    var b = {}, c = {}, keys = [];
    base.findings.forEach(function (f) { b[key(f)] = f; keys.push(key(f)); });
    cur.findings.forEach(function (f) { c[key(f)] = f; if (!b[key(f)]) keys.push(key(f)); });
    var out = { resolved: [], regressed: [], remaining: [], evidence: [] };
    var decisive = function (f) { return !!f && (f.status === "verified" || f.status === "issue"); };
    var sameSet = true;
    keys.forEach(function (k) {
      var x = b[k], y = c[k], ref = x || y;
      if (decisive(x) !== decisive(y)) sameSet = false;
      var row = { category: ref.category, scenario: ref.scenario, before: x ? x.status : "absent", after: y ? y.status : "absent" };
      if (row.before === row.after) { if (row.after === "issue" || row.after === "conditional") out.remaining.push(row); return; }
      if (row.before === "issue" && row.after === "verified") out.resolved.push(row);
      else if (row.before === "verified" && row.after === "issue") out.regressed.push(row);
      else out.evidence.push(row);
    });
    out.comparable = sameSet;
    var d = function (k) { return !sameSet || base.scores[k] === null || cur.scores[k] === null ? null : cur.scores[k] - base.scores[k]; };
    out.deltas = { consent: d("consent"), tracking: d("tracking"), coverage: d("coverage") };
    return out;
  }

  // ---------- opt-in browser storage ----------
  function storeAll() {
    try {
      var v = JSON.parse(window.localStorage.getItem(STORE_KEY) || "{}");
      return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch (e) { return {}; }
  }
  function storeGet(k) { return normSnapshot(storeAll()[k]); }
  function storeSet(k, rec) {
    try {
      var all = storeAll();
      if (rec) all[k] = rec; else delete all[k];
      var ks = Object.keys(all);
      if (ks.length > 20) {
        ks.sort(function (p, q) { return String((all[p] || {}).savedAt).localeCompare(String((all[q] || {}).savedAt)); });
        ks.slice(0, ks.length - 20).forEach(function (x) { delete all[x]; });
      }
      if (Object.keys(all).length) window.localStorage.setItem(STORE_KEY, JSON.stringify(all));
      else window.localStorage.removeItem(STORE_KEY);
      return true;
    } catch (e) { return false; }
  }

  // ---------- DOM ----------
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  function button(text, cls) {
    var b = el("button", "dp-btn" + (cls ? " " + cls : ""), text);
    b.type = "button";
    return b;
  }
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
  function scenarioName(s) {
    if (s === "initial") return "First visit";
    if (s === "mobile" || s === "mobile-initial") return "Mobile first visit";
    var mobile = /^mobile-/.test(s), t = s.replace(/^mobile-/, "").replace(/-/g, " ");
    t = t.charAt(0).toUpperCase() + t.slice(1);
    return mobile ? "Mobile " + t.toLowerCase() : t;
  }
  function checkName(f) {
    return (CATEGORIES[f.category] || "Other") + " \u00b7 " + scenarioName(f.scenario);
  }
  function reasonText(c) { return c ? REASONS[c] || "Incomplete evidence (" + c.replace(/[-_]/g, " ") + ")." : ""; }
  function chip(status) { return el("span", "dp-chip dp-" + status, STATUSES[status] || status); }
  function fmtDelta(v) { return v === null ? "n/a" : v > 0 ? "+" + v : v === 0 ? "\u00b10" : String(v); }
  function details(title, count, body, open) {
    var d = el("details", "dp-details");
    if (open) d.open = true;
    var s = el("summary", "dp-summary", title);
    if (count !== null && count !== undefined) add(s, el("span", "dp-count", String(count)));
    return add(d, s, add(el("div", "dp-details-body"), body));
  }
  function table(caption, heads, rows, cls) {
    var wrap = el("div", "dp-scroll");
    wrap.tabIndex = 0;
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", caption);
    var t = el("table", "dp-table" + (cls ? " " + cls : ""));
    add(t, el("caption", "dp-vh", caption));
    var tr = el("tr");
    heads.forEach(function (h) { var th = el("th", null, h); th.scope = "col"; tr.appendChild(th); });
    add(t, add(el("thead"), tr));
    var tb = el("tbody");
    rows.forEach(function (cells) {
      var row = el("tr");
      cells.forEach(function (v, i) {
        var cell = el(i === 0 ? "th" : "td");
        if (i === 0) cell.scope = "row";
        if (v && v.nodeType) cell.appendChild(v); else cell.textContent = v === null || v === undefined ? "" : String(v);
        cell.setAttribute("data-label", heads[i]);
        row.appendChild(cell);
      });
      tb.appendChild(row);
    });
    return add(wrap, add(t, tb));
  }
  function download(name, obj) {
    var url = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2) + "\n"], { type: "application/json" }));
    var a = el("a");
    a.href = url;
    a.download = name;
    a.hidden = true;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function fileName(prefix, scope, iso) {
    var host = scope.origin.replace(/^https?:\/\//, "").replace(/[^a-z0-9.-]/gi, "-") || "site";
    return prefix + "-" + host + "-" + scope.profile.id + "-" + String(iso).slice(0, 19).replace(/[^0-9T]/g, "") + ".json";
  }

  function scoreCard(key, label, part, scope, unit) {
    var card = el("div", "dp-score");
    card.setAttribute("data-score", key);
    var v = part.score;
    add(card, el("p", "dp-score-label", label));
    var num = el("p", "dp-score-num" + (v === null ? " dp-none" : ""), v === null ? "Not scored" : String(v));
    if (v !== null) add(num, el("span", "dp-score-max", unit || "/100"));
    var meter = el("div", "dp-meter");
    meter.setAttribute("aria-hidden", "true");
    var fill = el("span", "dp-meter-fill" + (v === null ? "" : v >= 80 ? " dp-good" : v >= 50 ? " dp-mid" : " dp-low"));
    fill.style.width = (v === null ? 0 : v) + "%";
    var cov = part.coverage;
    var sub = v === null
      ? "Needs " + GATE + "% evidence coverage" + (cov === null ? "." : "; this scan has " + cov + "%.")
      : (cov === null ? "" : cov + "% evidence coverage. ") + scope;
    if (v === null && key === "tracking" && cov >= GATE) {
      num.textContent = "Pending";
      sub = "An unresolved storage change prevents a clean score. " + cov + "% of checks have a decisive result.";
    }
    return add(card, num, add(meter, fill), el("p", "dp-score-sub", sub));
  }
  function renderScores(m) {
    var grid = el("div", "dp-scores");
    add(grid,
      scoreCard("consent", "Consent", m.consent, "Saved choices on reject, accept, withdraw and partial."),
      scoreCard("tracking", "Tracking \u00b7 observed storage", m.tracking, "Scoped to browser storage observed in this scan; requests are not scored."),
      scoreCard("coverage", "Evidence coverage", { score: m.coverage, coverage: null }, "", "%"));
    var cov = grid.lastChild.querySelector(".dp-score-sub");
    cov.textContent = m.coverage === null ? "No checks produced usable evidence." : "Share of checks with a verified or issue result.";
    if (m.coverage === null) grid.lastChild.querySelector(".dp-score-num").textContent = "None";
    return grid;
  }
  function renderTally(m) {
    var p = el("p", "dp-tally");
    if (!m.findings.length) return add(p, el("span", null, m.available ? "No checks were scored." : "Scores are unavailable for this scan."));
    var n = {};
    m.findings.forEach(function (f) { n[f.status] = (n[f.status] || 0) + 1; });
    ["issue", "conditional", "insufficient", "verified"].forEach(function (s) {
      if (n[s]) add(p, add(el("span", "dp-tally-item"), chip(s), el("span", "dp-tally-n", String(n[s]))));
    });
    return p;
  }
  function renderChecks(m) {
    if (!m.findings.length) return null;
    var rows = m.findings.slice().sort(function (a, b) { return ORDER[a.status] - ORDER[b.status] || a.category.localeCompare(b.category); });
    return details("Checks", m.findings.length, table("Checks by category and scenario", ["Check", "Result", "Evidence"], rows.map(function (f) {
      return [checkName(f), chip(f.status), f.reason || "\u2014"];
    }), "dp-findings"), m.findings.some(function (f) { return f.status === "issue"; }));
  }
  function renderRuns(info) {
    var groups = info.deep ? info.groups.filter(function (g) { return g.repeats; }) : info.groups;
    if (!groups.length) return null;
    var rep = groups.filter(function (g) { return g.runs > 1; });
    var stable = rep.filter(function (g) { return g.observed === g.runs && g.patterns === 1; }).length;
    var note = el("p", "dp-note", rep.length
      ? stable + " of " + plural(rep.length, "repeated scenario") + " matched on request vendors, storage, saved choices and Google ping codes."
      : "Each scenario ran once. Run a deep audit to confirm results with fresh repeats.");
    var t = table("Runs by scenario", ["Scenario", "Repeatability", "Requests", "Storage", "New or renewed writes", "Consent mode", "Avg repeat time"], groups.map(function (g) {
      var text = g.runs === 1 ? (g.observed ? "Single run" : "Not observed")
        : g.observed < g.runs ? g.observed + " of " + g.runs + " runs observed"
        : g.patterns === 1 ? "Stable on " + g.runs + " runs" : g.patterns + " different results in " + g.runs + " runs";
      var cls = g.observed < g.runs ? " dp-rep-missing" : g.patterns > 1 ? " dp-rep-varied" : "";
      var j = function (a, e) { return a.length ? a.join(", ") : e || "None"; };
      return [scenarioName(g.scenario), el("span", "dp-rep" + cls, text), j(g.requests), j(g.storage), g.repeats ? j(g.writes) : "\u2014", j(g.gcs, "\u2014"),
        g.elapsedMs === null ? "\u2014" : (g.elapsedMs / 1000).toFixed(1) + " s"];
    }), "dp-runs");
    var body = el("div", "dp-stack");
    return { node: details("Runs and repeatability", groups.length, add(body, note, t), false), stable: stable, repeated: rep.length };
  }
  function renderMissing(m, info) {
    var items = [];
    m.findings.filter(function (f) { return f.status === "insufficient"; }).forEach(function (f) {
      items.push([checkName(f), f.reason || "Not enough evidence to decide."]);
    });
    info.groups.filter(function (g) { return g.observed < g.runs; }).forEach(function (g) {
      var why = g.reasons.map(reasonText).filter(Boolean);
      items.push([scenarioName(g.scenario) + " run" + (g.runs > 1 ? "s" : ""), (g.runs - g.observed) + " of " + plural(g.runs, "run") + " produced no usable evidence. " + why.join(" ")]);
    });
    info.skipped.forEach(function (s) {
      items.push([plural(s.count, "deep run") + " skipped", reasonText(s.reason) || "Outside this audit's scope."]);
    });
    if (!items.length) return null;
    var ul = el("ul", "dp-missing");
    items.slice(0, 40).forEach(function (it) { add(ul, add(el("li"), el("strong", null, it[0]), el("span", null, " " + clean(it[1], 300)))); });
    return details("Missing evidence", items.length, ul, false);
  }

  function renderCompare(box, base, cur, source) {
    box.textContent = "";
    var c = compare(base, cur);
    add(box, el("h4", "dp-h", "ConsentUI · " + scopeLabel(cur.scope)));
    add(box, el("p", "dp-note", "Before: " + (source === "file" ? "snapshot file" : "snapshot remembered in this browser") + ", " +
      base.savedAt.slice(0, 16).replace("T", " ") + " UTC. After: this scan. Same site, profile, mode, devices, runner and scoring version."));
    var deltas = el("div", "dp-deltas");
    [["consent", "Consent"], ["tracking", "Tracking \u00b7 observed storage"], ["coverage", "Evidence coverage"]].forEach(function (p) {
      var v = c.deltas[p[0]], bv = base.scores[p[0]], av = cur.scores[p[0]];
      var item = el("div", "dp-delta" + (v === null ? "" : v > 0 ? " dp-up" : v < 0 ? " dp-down" : ""));
      item.setAttribute("data-delta", p[0]);
      add(item, el("span", "dp-delta-label", p[1]),
        el("strong", "dp-delta-num", fmtDelta(v)),
        el("span", "dp-delta-vals", (bv === null ? "Not scored" : bv) + " \u2192 " + (av === null ? "Not scored" : av)));
      add(deltas, item);
    });
    add(box, deltas);
    if (!c.comparable) add(box, el("p", "dp-note dp-nodelta", "No score change is shown: different checks had verified or issue evidence in the two scans."));
    var cols = el("div", "dp-cmp-cols");
    var label = function (r) { return checkName(r) + ": " + (STATUSES[r.before] || "Not checked") + " \u2192 " + (STATUSES[r.after] || "Not checked"); };
    [["resolved", "Resolved", c.resolved], ["regressed", "Regressed", c.regressed], ["remaining", "Remaining", c.remaining]].forEach(function (p) {
      var col = el("div", "dp-cmp-col dp-cmp-" + p[0]);
      col.setAttribute("data-group", p[0]);
      add(col, el("h5", "dp-h6", p[1] + " \u00b7 " + p[2].length));
      if (!p[2].length) add(col, el("p", "dp-note", "None"));
      else {
        var ul = el("ul");
        p[2].slice(0, 40).forEach(function (r) { add(ul, el("li", null, label(r))); });
        add(col, ul);
      }
      add(cols, col);
    });
    add(box, cols);
    if (c.evidence.length) {
      var ul = el("ul", "dp-missing");
      c.evidence.slice(0, 40).forEach(function (r) { add(ul, el("li", null, label(r))); });
      var ev = details("Evidence changed, not compared", c.evidence.length, add(el("div", "dp-stack"),
        el("p", "dp-note", "Changes involving conditional results, missing evidence or checks run in only one scan make no claim either way."), ul), false);
      ev.setAttribute("data-group", "evidence");
      add(box, ev);
    }
    var actions = el("div", "dp-actions dp-noprint");
    var exp = button("Download comparison");
    var pr = button("Print comparison");
    exp.addEventListener("click", function () {
      download(fileName("consentui-deep-comparison", cur.scope, new Date().toISOString()), {
        schema: CMP_SCHEMA, version: VERSION, generatedAt: new Date().toISOString(), scope: cur.scope,
        before: { savedAt: base.savedAt, scores: base.scores }, after: { savedAt: cur.savedAt, scores: cur.scores },
        comparable: c.comparable, deltas: c.deltas, resolved: c.resolved, regressed: c.regressed, remaining: c.remaining, evidenceChanged: c.evidence
      });
    });
    pr.addEventListener("click", function () {
      var html = document.documentElement;
      var collapsed = Array.from(box.querySelectorAll("details:not([open])"));
      collapsed.forEach(function (d) { d.open = true; });
      var done = function () {
        collapsed.forEach(function (d) { d.open = false; });
        html.classList.remove("dp-print");
        window.removeEventListener("afterprint", done);
      };
      html.classList.add("dp-print");
      window.addEventListener("afterprint", done);
      try { window.print(); } finally { setTimeout(done, 1500); }
    });
    add(box, add(actions, exp, pr));
  }

  function renderSnapshots(cur, sample) {
    var sec = el("div", "dp-block dp-base");
    add(sec, el("h4", "dp-h", "Before and after"));
    if (sample) return add(sec, el("p", "dp-note", "Snapshots are off for the synthetic sample. Scan your site to download one and compare later scans."));
    if (cur.scope.origin === "unknown") return add(sec, el("p", "dp-note", "Snapshots need a scanned http or https origin."));
    var key = scopeKey(cur.scope);
    var status = el("p", "dp-note dp-base-status");
    status.setAttribute("role", "status");
    var actions = el("div", "dp-actions");
    var dl = button("Download snapshot", "dp-primary");
    var pick = el("label", "dp-btn dp-file");
    var file = el("input", "dp-vh");
    file.type = "file";
    file.accept = "application/json,.json";
    add(pick, document.createTextNode("Compare snapshot file"), file);
    var keep = button("Remember in this browser");
    var forget = button("Forget remembered snapshot");
    var box = el("div", "dp-cmp");
    var imported = null, armed = false;

    function refresh(msg) {
      var stored = storeGet(key);
      keep.textContent = stored ? (armed ? "Confirm replace" : "Replace remembered snapshot") : "Remember in this browser";
      forget.hidden = !stored;
      var base = imported || stored;
      if (base) renderCompare(box, base, cur, imported ? "file" : "stored"); else box.textContent = "";
      status.textContent = msg || (base
        ? (imported && stored ? "Comparing with the file. The remembered snapshot is unchanged." : "")
        : "Download a snapshot now, then compare a later scan of " + scopeLabel(cur.scope) + " with it. Nothing is stored unless you choose Remember.");
      status.hidden = !status.textContent;
    }
    dl.addEventListener("click", function () { download(fileName("consentui-deep-snapshot", cur.scope, cur.savedAt), cur); });
    keep.addEventListener("click", function () {
      if (storeGet(key) && !armed) { armed = true; refresh("A snapshot is already remembered for this scope. Choose Confirm replace to overwrite it."); return; }
      armed = false;
      refresh(storeSet(key, cur) ? "Remembered in this browser only. Later scans with the same site and profile compare against it." : "Browser storage is unavailable.");
    });
    keep.addEventListener("blur", function () { if (armed) { armed = false; refresh(); } });
    forget.addEventListener("click", function () { armed = false; refresh(storeSet(key, null) ? "Remembered snapshot removed." : "Browser storage is unavailable."); });
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      file.value = "";
      if (!f) return;
      if (f.size > MAX_IMPORT) { refresh("That file is too large to be a deep audit snapshot."); return; }
      f.text().then(function (txt) {
        var rec = null;
        try { rec = normSnapshot(JSON.parse(txt)); } catch (e) { rec = null; }
        if (!rec) { refresh("That file is not a ConsentUI deep audit snapshot (version " + VERSION + ")."); return; }
        var diff = scopeDiff(rec.scope, cur.scope);
        if (diff.length || scopeKey(rec.scope) !== key) { refresh("Not compared: the " + (diff.join(", ") || "scan scope") + " differ" + (diff.length === 1 ? "s" : "") + ". Snapshot: " + scopeLabel(rec.scope) + ". This scan: " + scopeLabel(cur.scope) + "."); return; }
        imported = rec;
        refresh();
      }, function () { refresh("That file could not be read."); });
    });
    add(actions, dl, pick, keep, forget);
    add(sec, status, actions, box);
    refresh();
    return sec;
  }

  // History stores fingerprints of scope and check identity, never report text.
  async function historyFingerprint(value) {
    var bytes = new TextEncoder().encode(JSON.stringify(value));
    var digest = await window.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), function (byte) {
      return byte.toString(16).padStart(2, "0");
    }).join("");
  }

  function historyStatus(status) {
    if (status === "verified" || status === "pass") return "verified";
    if (status === "issue" || status === "fail") return "issue";
    if (status === "conditional" || status === "insufficient") return status;
    return "unknown";
  }

  function historyServices(serviceNames) {
    // Only published service labels may be retained. Scan-supplied strings
    // can contain arbitrary hostnames or identifiers.
    if (!historyCatalog) {
      historyCatalog = window.fetch(new URL("detectors.json", historyScriptUrl), { credentials: "omit", cache: "force-cache", mode: "same-origin" })
        .then(function (response) { return response.ok ? response.json() : null; })
        .then(function (catalog) { return catalog?.entries?.map(function (entry) { return entry.name; }) || null; })
        .catch(function () { return null; });
    }
    return historyCatalog.then(function (catalog) {
      return catalog && Array.from(new Set(catalog.filter(function (name) { return serviceNames.has(name); }))).sort();
    });
  }

  async function historySample(data, scope, source, useScore11) {
    var profile = scope.profile;
    var pageChecks = Array.isArray(data.pageChecks) ? data.pageChecks : [];
    var pageKinds = Array.from(new Set(pageChecks.filter(Boolean).map(function (row) { return row.kind; }))).sort();
    var runs = Array.isArray(data.results) ? data.results : [];
    var repeats = Array.isArray(data.deep?.runs) ? data.deep.runs : [];
    var footprint = [], serviceNames = new Set();
    function observe(row, kind, id) {
      if (!row) return;
      var observed = row.observed === true;
      var incomplete = (row.incompleteStores || row.observations?.incompleteStores || []).length > 0;
      var truncated = row.truncated === true || row.evidence?.truncated === true || row.observations?.forensics?.truncated === true;
      footprint.push(JSON.stringify([kind, id, observed, incomplete, truncated]));
      if (!observed) return;
      [row.requests, row.storage].forEach(function (list) {
        if (Array.isArray(list)) list.forEach(function (name) {
          if (typeof name === "string" && name.trim()) serviceNames.add(name.trim());
        });
      });
    }
    runs.forEach(function (row) {
      observe(row, "run", row?.scenario);
      if (row?.followUp) observe(row.followUp, "follow-up", [row.scenario, row.followUp.kind]);
    });
    repeats.forEach(function (row) { observe(row, "repeat", row?.scenario); });
    pageChecks.filter(Boolean).forEach(function (row) {
      footprint.push(JSON.stringify(["page", row.kind, row.observed === true]));
    });

    var checks = {}, labels = new Map(), dimensions = [];
    var results = useScore11 ? source.dimensions : [
      { id: "consent", label: "Consent", coverage: source.consent.coverage, checks: source.findings.filter(function (f) { return f.category === "consent"; }) },
      { id: "tracking", label: "Tracking", coverage: source.tracking.coverage, checks: source.findings.filter(function (f) { return f.category === "tracking"; }) }
    ];
    await Promise.all(results.map(async function (dimension) {
      dimensions.push(JSON.stringify([dimension.id, dimension.weight, dimension.coverage]));
      await Promise.all(dimension.checks.map(async function (check) {
        var id = await historyFingerprint([dimension.id, check.scenario]);
        var state = historyStatus(check.status);
        checks[id] = Object.hasOwn(checks, id) && checks[id] !== state ? "unknown" : state;
        labels.set(id, dimension.label + " · " + scenarioName(check.scenario));
      }));
    }));
    var services = await historyServices(serviceNames);
    var checkStates = Object.entries(checks).sort();
    var availability = checkStates.map(function (pair) {
      return [pair[0], pair[1] === "verified" || pair[1] === "issue"];
    });
    var scopeId = await historyFingerprint(["scope", scope.origin, scope.pages, profile.id, profile.locale,
      profile.timezoneId, profile.gpc, scope.mode, scope.device, scope.runner, scope.colo,
      useScore11 ? "audit11" : METRICS, Array.isArray(data.pageChecks), pageKinds]);
    var observations = await historyFingerprint([footprint.sort(), Number.isFinite(data.skipped) ? data.skipped : 0,
      data.deep?.skipped ? Object.values(data.deep.skipped).filter(Number.isFinite).reduce(function (sum, count) { return sum + count; }, 0) : 0]);
    var compatible = await historyFingerprint([observations, source.coverage, dimensions.sort(), availability]);
    var totals = useScore11 ? [score(source.score)] : [score(source.consent.score), score(source.tracking.score)];
    var fingerprint = await historyFingerprint([scopeId, compatible, totals, services, checkStates]);
    var created = data.created ?? data.share?.created;
    var scanTime = Number.isSafeInteger(created) && created > 0 && created <= Date.now() ? created : null;
    var scanId = scanTime === null ? null : await historyFingerprint(["scan", scopeId, scanTime]);
    return { labels: labels, scanId: scanId, scanTime: scanTime,
      record: { scope: scopeId, observations: observations, compatible: compatible,
        fingerprint: fingerprint, scores: totals, evidence: { services: services, checks: checks } } };
  }

  function readHistory() {
    var raw = window.localStorage.getItem(HISTORY_KEY);
    if (raw === null) return null;
    try {
      var state = JSON.parse(raw);
      return state?.enabled === true && Array.isArray(state.records) ? state : null;
    } catch (e) { return null; }
  }

  function saveHistory(state) {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(state));
  }

  function updateHistory(update) {
    // Serialize read-modify-write across tabs where the browser supports it.
    return window.navigator.locks ? window.navigator.locks.request(HISTORY_KEY, update) : update();
  }

  function historyComparison(previous, current, labels) {
    var before = previous.evidence, after = current.evidence;
    if (!before || !after) return el("p", "dp-note", "Service and check changes require details from both scans.");
    var comparableObservations = previous.observations === current.observations;
    var added = [], removed = [], regressed = [], resolved = [];
    var servicesAvailable = !!before.services && !!after.services;
    if (comparableObservations && servicesAvailable) {
      var earlier = new Set(before.services), later = new Set(after.services);
      added = after.services.filter(function (name) { return !earlier.has(name); });
      removed = before.services.filter(function (name) { return !later.has(name); });
    }
    Object.entries(after.checks).forEach(function (pair) {
      var was = before.checks[pair[0]], is = pair[1];
      if (was === "verified" && is === "issue") regressed.push(labels.get(pair[0]));
      if (was === "issue" && is === "verified") resolved.push(labels.get(pair[0]));
    });
    var grid = el("div", "dp-cmp-cols");
    [["New services", added], ["Removed services", removed], ["Regressions", regressed.sort()],
      ["Resolved checks", resolved.sort()]].forEach(function (group, i) {
      var list = el("ul");
      group[1].forEach(function (item) { add(list, el("li", null, item)); });
      var empty = "None observed.";
      if (i < 2 && !servicesAvailable) empty = "Service catalog unavailable.";
      else if (i < 2 && !comparableObservations) empty = "Scan observations differ.";
      add(grid, add(el("div", "dp-cmp-col"), el("h5", "dp-h6", group[0]),
        group[1].length ? list : el("p", "dp-note", empty)));
    });
    return grid;
  }

  function renderHistory(data, cur, metrics) {
    var section = add(el("div", "dp-block dp-history"), el("h4", "dp-h", "Local monitoring"));
    var control = button("Enable local history", "dp-primary");
    var clear = button("Clear and disable history");
    var toggle = el("input");
    toggle.type = "checkbox";
    var retain = add(el("label", "dp-history-option"), toggle, document.createTextNode("Retain service and check details"));
    var status = el("p", "dp-note");
    status.setAttribute("role", "status");
    var output = el("div", "dp-history-output");
    add(section, add(el("div", "dp-actions"), control, clear), retain, status, output);
    var pending, generation = 0;

    function refresh(state) {
      control.hidden = !!state;
      clear.hidden = !state;
      toggle.checked = state ? state.details : true;
      status.textContent = state
        ? "History is on in this browser. Up to " + HISTORY_LIMIT + " scans per scope are kept."
        : "Enable to save this scan and subsequent scans in this browser.";
    }

    async function capture() {
      var request = ++generation;
      try {
        var state = readHistory();
        refresh(state);
        output.replaceChildren();
        if (!state) return;
        var started = state.started;
        if (!pending) {
          var score11 = typeof window.auditScore11 === "function" ? window.auditScore11(data) : null;
          pending = historySample(data, cur.scope, score11 || metrics, !!score11);
        }
        var sample = await pending;
        if (!section.isConnected || request !== generation) return;
        var entry = await updateHistory(function () {
          if (!section.isConnected || request !== generation) return null;
          var latest = readHistory();
          if (latest?.started !== started) return null;
          var id = sample.scanId || historyScans.get(data);
          if (!id) {
            id = window.crypto.randomUUID();
            historyScans.set(data, id);
          }
          var record = latest.records.find(function (item) { return item.id === id; });
          if (!record) {
            record = { ...sample.record, id: id, savedAt: sample.scanTime === null ? cur.savedAt : new Date(sample.scanTime).toISOString() };
            if (!latest.details) delete record.evidence;
            var ordered = latest.records.concat(record).sort(function (a, b) { return a.savedAt.localeCompare(b.savedAt); });
            var matching = ordered.filter(function (item) { return item.scope === record.scope; });
            var drop = new Set(matching.slice(0, Math.max(0, matching.length - HISTORY_LIMIT)));
            latest.records = ordered.filter(function (item) { return !drop.has(item); }).slice(-HISTORY_TOTAL);
            saveHistory(latest);
          }
          return { record: record, records: latest.records.filter(function (item) { return item.scope === record.scope; }) };
        });
        if (!entry || request !== generation) return;
        var record = entry.record, records = entry.records;
        var index = records.indexOf(record);
        var heads = record.scores.length === 1 ? ["Scan time", "Overall", "Change"] : ["Scan time", "Consent", "Change", "Tracking", "Change"];
        var rows = records.slice().reverse().map(function (item, offset) {
          var previous = records[records.length - offset - 2];
          var row = [new Date(item.savedAt).toLocaleString()];
          item.scores.forEach(function (value, i) {
            row.push(value === null ? "Not scored" : value + "/100");
            var prior = previous?.scores[i];
            row.push(!previous ? "First scan" : previous.compatible !== item.compatible ? "Unavailable · evidence differs"
              : prior == null || value === null ? "Unavailable · missing score" : fmtDelta(value - prior));
          });
          return row;
        });
        add(output, table("Saved scans for this scope", heads, rows, "dp-history-table"));
        if (index > 0) add(output, el("h5", "dp-h6", "Changes from the previous scan"),
          historyComparison(records[index - 1], record, sample.labels));
      } catch (e) {
        status.textContent = "Local history is unavailable in this browser.";
      }
    }

    control.addEventListener("click", async function () {
      try {
        var details = toggle.checked;
        await updateHistory(function () {
          if (!readHistory()) saveHistory({ enabled: true, started: window.crypto.randomUUID(), details: details, records: [] });
        });
        capture();
      } catch (e) { status.textContent = "Local history could not be enabled."; }
    });
    toggle.addEventListener("change", async function () {
      if (!control.hidden) return;
      try {
        var details = toggle.checked;
        await updateHistory(function () {
          var state = readHistory();
          if (!state) return;
          state.details = details;
          if (!details) state.records.forEach(function (record) { delete record.evidence; });
          saveHistory(state);
        });
        capture();
      } catch (e) {
        toggle.checked = !details;
        status.textContent = "Detail retention could not be updated.";
      }
    });
    clear.addEventListener("click", async function () {
      try {
        ++generation;
        await updateHistory(function () { window.localStorage.removeItem(HISTORY_KEY); });
        pending = null;
        capture();
        control.focus();
        status.textContent = "Local history cleared and disabled.";
      } catch (e) { status.textContent = "Local history could not be cleared."; }
    });
    // Defer the first capture until the report is attached.
    queueMicrotask(function () { if (section.isConnected) capture(); });
    return section;
  }

  function renderDeep10(root, data, opts) {
    if (!root || typeof root.appendChild !== "function") return null;
    data = data && typeof data === "object" ? data : {};
    var sample = !!(opts && opts.sample) || !!(root.closest && root.closest('[data-report="sample"]'));
    Array.prototype.slice.call(root.children).forEach(function (n) { if (n.classList.contains("dp")) n.remove(); });
    var metrics = readMetrics(data);
    var info = readRuns(data);
    var cur = snapshotOf(data, metrics);
    var sec = el("section", "dp");
    sec.setAttribute("data-deep", info.deep ? "deep" : "standard");
    var title = el("h3", "dp-title", info.deep ? "Deep audit" : "Evidence summary");
    title.id = "dp-title-" + Math.random().toString(36).slice(2, 8);
    sec.setAttribute("aria-labelledby", title.id);
    var runs = renderRuns(info);
    var sub = scopeLabel(cur.scope) + " \u00b7 " + (info.deep
      ? (runs && runs.repeated ? runs.stable + " of " + runs.repeated + " repeated scenarios stable" : "no repeats completed")
      : "standard scan, no repeats");
    add(sec, add(el("header", "dp-head"), title, el("p", "dp-sub", sub)),
      renderScores(metrics), renderTally(metrics),
      add(el("div", "dp-stack"), renderChecks(metrics), runs && runs.node, renderMissing(metrics, info)),
      renderSnapshots(cur, sample),
      !sample && cur.scope.origin !== "unknown" && renderHistory(data, cur, metrics));
    root.appendChild(sec);
    return sec;
  }

  window.renderDeep10 = renderDeep10;
})();
