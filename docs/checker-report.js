// ConsentUI checker report. Renders a hosted scan result (or the synthetic
// sample) inside an empty #scan-results root. Synchronous, no network, no
// inline styles or handlers, so it runs under a strict CSP. The parent owns the
// #scan-handoff click, showing the root and moving focus.
(() => {
  const SVG = "http://www.w3.org/2000/svg";
  const ORDER = ["initial", "reject", "accept", "withdraw", "partial", "mobile", "mobile-reject", "mobile-accept", "mobile-withdraw", "mobile-partial"];
  const NAMES = {
    initial: ["Before any choice", "Desktop, first load"],
    reject: ["After reject", "Desktop, reject clicked"],
    accept: ["After accept", "Desktop, accept clicked"],
    withdraw: ["After withdrawal", "Desktop, reopened and rejected after accepting"],
    partial: ["After analytics only", "Desktop, analytics accepted, other purposes refused"],
    mobile: ["Phone, first load", "390 × 844, before any choice"],
    "mobile-reject": ["Phone, after reject", "390 × 844, reject tapped"],
    "mobile-accept": ["Phone, after accept", "390 × 844, accept tapped"],
    "mobile-withdraw": ["Phone, after withdrawal", "390 × 844, reopened and rejected after accepting"],
    "mobile-partial": ["Phone, analytics only", "390 × 844, analytics accepted, other purposes refused"],
  };
  const SIGNALS = ["analytics_storage", "ad_storage", "ad_user_data", "ad_personalization"];
  // Phone journeys compare with the phone first load; withdrawal with acceptance on the same device.
  const isPhone = (scn) => scn === "mobile" || String(scn).startsWith("mobile-");
  const step = (scn) => (isPhone(scn) ? String(scn).slice(7) || "initial" : scn);
  const baseKey = (scn) => {
    const s = step(scn);
    if (!["reject", "accept", "withdraw", "partial"].includes(s)) return null;
    return isPhone(scn) ? (s === "withdraw" ? "mobile-accept" : "mobile") : s === "withdraw" ? "accept" : "initial";
  };
  const isEarly = (scn) => scn === "initial" || scn === "mobile";
  const signal = (r, k) => r?.google?.update?.[k] || r?.google?.default?.[k] || "not observed";
  // Partial choice = analytics only. Anything else granted or stored is outside the visitor's choice.
  function outsidePartial(row, vendorPurpose) {
    const signals = SIGNALS.filter((k) => k !== "analytics_storage" && signal(row, k) === "granted");
    const storage = strings(row?.storage).filter((name) => !["analytics", "necessary"].includes(vendorPurpose[name]));
    // A ping can precede the saved update. Report it separately as a timing hint.
    return { signals, storage };
  }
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

  // ---------- Consent Replay ----------
  // Renders row.replay (schema v1, REPLAY.md). Fixed vocabulary only: any
  // unknown kind/label is dropped, every string goes through textContent.
  const RKINDS = { request: "Vendor request", action: "Simulated action", signal: "Consent signal", storage: "Storage checkpoint" };
  const RSTORES = { cookie: "Cookies", localStorage: "localStorage", sessionStorage: "sessionStorage", indexedDB: "IndexedDB" };
  const RACTIONS = { load: "Navigation started", accept: "Accept clicked", reject: "Reject clicked", partial: "Analytics-only choice", reopen: "Preferences reopened", withdraw: "Consent withdrawn", reload: "Page reloaded" };
  const RSIGNALS = { "google-default": "Google consent default", "google-update": "Google consent update", "google-gcs": "Google gcs parameter", gpc: "Global Privacy Control" };
  const RBASIS = { observed: "Observed", inferred: "Inferred", simulated: "Simulated" };
  function replayEvents(r) {
    const rp = r?.replay;
    if (!rp || rp.version !== 1 || !Array.isArray(rp.events)) return null;
    const events = rp.events.slice(0, 200).filter((e) => e && RKINDS[e.kind] && Number.isFinite(e.t) && e.t >= 0 && RBASIS[e.basis]);
    return { events, truncated: rp.truncated === true, simulation: rp.mode === "simulation" };
  }
  function replayLine(e) {
    if (e.kind === "request") {
      const vendor = typeof e.vendor === "string" ? e.vendor.slice(0, 80) : "Recognized vendor";
      const delivered = e.outcome === "delivered";
      return [vendor, delivered ? "delivered into sandbox" : "attempted, delivery unconfirmed", delivered ? "delivered" : "attempted"];
    }
    if (e.kind === "action") return [RACTIONS[e.action] || "Action", e.applied ? "applied" : "control not found", e.applied ? "applied" : "missing"];
    if (e.kind === "signal") {
      const states = e.states && typeof e.states === "object" ? SIGNALS.filter((k) => ["granted", "denied"].includes(e.states[k])).map((k) => k + " " + e.states[k]).join(", ") : "";
      const gcs = typeof e.gcs === "string" && /^G1[01-]{2}$/.test(e.gcs) ? e.gcs : "";
      return [RSIGNALS[e.signal] || "Signal", states || gcs || (e.signal === "gpc" ? "sent by the simulated visitor" : ""), "signal"];
    }
    const parts = [];
    for (const [k, label] of Object.entries(RSTORES)) {
      const labelVendor = v => v === "Matomo Cloud" ? "Matomo or Piwik PRO" : v;
      const add = strings(e.added?.[k]).map(labelVendor), rem = strings(e.removed?.[k]).map(labelVendor);
      const n = Number.isInteger(e.unrecognized?.[k]) ? e.unrecognized[k] : 0;
      if (add.length) parts.push(label + " +" + add.join(", +"));
      if (rem.length) parts.push(label + " −" + rem.join(", −"));
      if (n) parts.push(label + ": " + n + " unrecognized");
    }
    return ["Storage checkpoint", parts.join("; ") || "no change", "storage"];
  }
  function replayTimeline(r, sample) {
    const data = replayEvents(r);
    if (!data) return null;
    const hid = "cr-replay-" + ++uid;
    const list = el("ol", { class: "cr-replay-list", "aria-labelledby": hid });
    // Preserve chronological boundaries and outcomes. Only collapse
    // adjacent identical requests, retaining every timestamp on expansion.
    const groups = [];
    data.events.forEach((e, index) => {
      const last = groups.at(-1);
      if (e.kind === "request" && last?.e.kind === e.kind &&
          last.e.vendor === e.vendor && last.e.outcome === e.outcome && last.e.basis === e.basis)
        last.times.push(e.t);
      else groups.push({ e, index, times: [e.t] });
    });
    const items = groups.map(({ e, index, times }) => {
      const [what, detail, tone] = replayLine(e);
      const li = el("li", { class: "cr-replay-item is-" + e.kind + " tone-" + tone, "data-kind": e.kind },
        el("span", { class: "cr-replay-t" }, "+" + (e.t / 1000).toFixed(1) + " s"),
        el("span", { class: "cr-replay-kind" }, RKINDS[e.kind]),
        el("span", { class: "cr-replay-what" }, what, times.length > 1 ? " ×" + times.length : null, detail ? el("span", { class: "cr-replay-detail" }, " — " + detail) : null),
        el("span", { class: "cr-replay-basis is-" + e.basis }, RBASIS[e.basis]));
      const row = el("summary", { class: "cr-event-row" }, ...li.childNodes);
      const details = el("details", {}, row);
      details.addEventListener("toggle", () => {
        if (!details.open || details.children.length > 1) return;
        // Use adjacent action boundaries, never infer causation from timing.
        let start = index, end = index + 1;
        while (start && data.events[start].kind !== "action") start--;
        while (end < data.events.length && data.events[end].kind !== "action") end++;
        const phase = data.events.slice(start, end);
        const context = el("div", { class: "cr-event-context" },
          el("strong", {}, "Same step · " + (RACTIONS[phase[0].action] || "Visit start")),
          el("p", {}, "Events grouped by time. The action may not have caused them."));
        if (times.length > 1) context.append(el("p", {}, "Request times (ms) · " + times.join(", ")));
        for (const kind of ["request", "signal", "storage"]) {
          const values = new Set(phase.filter(x => x.kind === kind).map(x => {
            const [name, info] = replayLine(x);
            return info ? name + " — " + info : name;
          }));
          context.append(el("strong", {}, RKINDS[kind]), el("p", {}, [...values].join(" · ") || "None recorded"));
        }
        details.append(context);
      });
      li.append(details);
      list.append(li);
      return li;
    });
    const status = el("p", { class: "cr-sr", role: "status", "aria-live": "polite" });
    const filters = el("div", { class: "cr-replay-filters", role: "group", "aria-label": "Show event types" });
    for (const kind of Object.keys(RKINDS)) {
      const count = data.events.filter((e) => e.kind === kind).length;
      const b = el("button", { type: "button", class: "cr-replay-filter", "aria-pressed": "true", "data-kind": kind }, RKINDS[kind] + " (" + count + ")");
      b.addEventListener("click", () => {
        const on = b.getAttribute("aria-pressed") !== "true";
        b.setAttribute("aria-pressed", String(on));
        items.forEach((li) => { if (li.dataset.kind === kind) li.hidden = !on; });
        status.textContent = items.filter((li) => !li.hidden).length + " of " + items.length + " rows shown";
      });
      filters.append(b);
    }
    return el("section", { class: "cr-replay", "aria-labelledby": hid },
      el("h4", { id: hid, class: "cr-replay-title" }, "Consent Replay"),
      el("p", { class: "cr-replay-note" }, (sample ? "Synthetic example from the bundled sample data, using the live report layout. " : data.simulation ? "Simulated visit in an isolated browser. " : "") + "Times are relative to the visit start. Consent defaults and updates show when they were sampled, which can be later than the original command. An attempt can be blocked or fail during retrieval. Delivered means the browser received a copy. The checker can fetch assets from third parties. Neither outcome proves a vendor recorded an event. Storage vendors are inferred from key prefixes; raw names and values are not kept."),
      filters,
      data.events.length ? list : el("p", { class: "cr-replay-empty" }, "No replay events recorded."),
      data.truncated ? el("p", { class: "cr-replay-note" }, "Timeline truncated at 200 events.") : null,
      status);
  }
  const list = (a) => (a.length ? a.join(", ") : "none");

  function fixFor(rec, by, vendorPurpose) {
    const scn = rec.scenario;
    const name = (NAMES[scn] || [scn])[0];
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
    if (rec.kind === "audience")
      return {
        title: "Which tools still count visits after refusal?",
        steps: ["Ask the analytics lead to identify each cookie writer and document its purpose. For France, check the deployed settings against CNIL guidance.", "If measurement is optional, switch it off by default and let visitors turn it off later."],
        pass: "Repeat refusal and withdrawal. Compare the saved choice with the cookies each tool creates.",
      };
    if (rec.kind === "verify-default")
      return {
        title: "Verify the initial consent state",
        steps: ["Check the earliest consent event in Tag Assistant.", "Confirm the four defaults before changing your setup. A command may be invisible to this replay."],
        pass: "Confirm the defaults apply before tags run.",
      };
    if (rec.kind === "default")
      return {
        title: "Deny every signal by default, before any Google tag",
        steps: ["Place this snippet above gtag.js or the Tag Manager container.", "Keep all four signals denied until the visitor chooses."],
        snippet: DEFAULT,
        pass: "Pass: “Before any choice” shows denied for all four signals in the Default column.",
      };
    if (rec.kind === "fields")
      return {
        title: "Check what the request contains",
        steps: ["Open the evidence for this step and find the service and field category.", "Review the value locally with the tag owner. A custom dimension can be a page category. Check for account IDs or contact details separately."],
        pass: "Repeat the action and confirm each field is appropriate for the saved choice.",
      };
    if (rec.kind === "storage") {
      const vendors = list(strings(by[scn]?.storage));
      const early = isEarly(scn);
      return {
        title: early ? "Review when " + vendors + " starts" : "Check what " + vendors + " keeps",
        steps: early
          ? ["Identify the script that writes this storage and confirm its purpose.", "For optional storage, wait for consent to that purpose before starting the script."]
          : ["First check whether the key persisted or was written again. A stored name cannot establish active tracking.", "Check the exact cookies and local storage keys the service owns. Remove optional data using the original scope."],
        pass: "Recheck “" + name + "” in a fresh browser and verify the optional storage is absent.",
      };
    }
    if (rec.kind === "partial") {
      const out = outsidePartial(by[scn], vendorPurpose);
      const extra = [
        out.signals.length && "granted " + list(out.signals),
        out.storage.length && "storage from " + list(out.storage),
      ].filter(Boolean);
      return {
        title: "Limit an analytics-only choice to analytics",
        steps: [
          extra.length ? "Outside the analytics choice: " + extra.join("; ") + "." : "Compare the granted signals and storage with the analytics-only choice.",
          "Start marketing, advertising and session replay tags only after the visitor accepts that purpose.",
          "Send an update that grants analytics_storage and keeps the three ad signals denied.",
        ],
        snippet: "gtag('consent', 'update', {\n  analytics_storage: 'granted',\n  ad_storage: 'denied',\n  ad_user_data: 'denied',\n  ad_personalization: 'denied'\n});",
        pass: "Recheck “" + name + "” in a fresh browser: only analytics_storage is granted and only analytics or necessary storage appears.",
      };
    }
    if (rec.kind === "update")
      return {
        title: "Check the consent update order",
        steps: ["Compare the visitor’s choice with the update and request signals.", "Send the corresponding update before another tag can run. For a full refusal, deny all four signals."],
        snippet: "gtag('consent', 'update', {\n  ad_storage: 'denied',\n  analytics_storage: 'denied',\n  ad_user_data: 'denied',\n  ad_personalization: 'denied'\n});",
        pass: "Confirm that the next request reflects the visitor’s choice.",
      };
    if (rec.kind === "attempt")
      return {
        title: "Review what the request carries",
        steps: ["Inspect the request in your browser before and after the choice.", "Check whether the script sets identifiers or sends optional data. Gate optional activity on its purpose."],
        pass: "Confirm that requests respect the selected purposes on a fresh visit.",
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
    return g.update?.analytics_storage || g.default?.analytics_storage || "not observed";
  }

  function comparison(row, by, vendorPurpose) {
    const key = baseKey(row.scenario);
    const baseline = key && by[key];
    if (!row.observed || !baseline?.observed) return null;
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
    for (const k of SIGNALS) {
      const from = signal(baseline, k), to = signal(row, k);
      if (from !== to) changes.push(k + ": " + from + " → " + to);
    }
    const s = step(row.scenario);
    const device = isPhone(row.scenario) ? "Phone: " : "";
    const heading = device + (s === "withdraw" ? "Accepted → withdrawn" : s === "reject" ? "First visit → rejected" :
      s === "partial" ? "First visit → analytics only" : "First visit → accepted");
    let outside = null;
    if (s === "partial") {
      const out = outsidePartial(row, vendorPurpose);
      const lines = [
        ...out.signals.map((k) => k + " granted without that purpose"),
        ...out.storage.map((name) => name + " storage (" + (PURPOSE[vendorPurpose[name]] || "purpose unknown").toLowerCase() + ")"),
      ];
      outside = el("div", { class: "cr-outside" + (lines.length ? " is-review" : "") },
        el("strong", null, lines.length ? "Outside the analytics-only choice" : "No extra grants or storage matched"),
        lines.length ? el("ul", null, lines.map((line) => el("li", null, line))) :
          el("p", null, "Confirm that the intended analytics service received the choice."));
    }
    return el("div", { class: "cr-changes" },
      el("strong", null, heading),
      changes.length ? el("ul", null, changes.map((line) => el("li", null, line))) :
        el("p", null, "No change in matched services or consent signals was visible in these snapshots."),
      outside);
  }

  // Browser settings the scanner applied. Never a claim about IP location.
  function profileOf(data) {
    const p = data.profile;
    if (!p || typeof p !== "object") return null;
    const str = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : null);
    const out = { label: str(p.label), locale: str(p.locale), timezoneId: str(p.timezoneId), gpc: typeof p.gpc === "boolean" ? p.gpc : null };
    return out.label || out.locale || out.timezoneId || out.gpc != null ? out : null;
  }

  // ---------- technical score ----------
  // Transparent rubric, 100 points per device. Points come only from observed
  // scenarios: a check that was not run, or whose choice the scanner could not
  // make, earns 0 and lowers coverage. Coverage and outcome are reported apart.
  const RUBRIC = [
    ["initial", 30, "First load holds optional storage and denies by default"],
    ["reject", 25, "Reject keeps optional storage and signals off"],
    ["withdraw", 20, "Withdrawal turns accepted purposes back off"],
    ["partial", 15, "Analytics-only choice stays analytics-only"],
    ["accept", 10, "Accept updates only the accepted purposes"],
  ];
  const DEVICES = [["desktop", "Desktop", ""], ["phone", "Phone", "mobile"]];
  const STATUS = { verify: "Verify", pass: "Passed", review: "Needs review", unsupported: "Not observed", missing: "Not tested" };
  const keyFor = (device, s) => (device === "phone" ? (s === "initial" ? "mobile" : "mobile-" + s) : s);
  const profileKey = (p) => (p ? [p.label, p.locale, p.timezoneId, p.gpc == null ? "" : p.gpc ? "gpc" : "nogpc"].map((v) => v || "").join("|") : "default");
  const originOf = (v) => {
    try {
      const u = new URL(String(v));
      return /^https?:$/.test(u.protocol) ? u.origin : null;
    } catch {
      return null;
    }
  };
  function recognized(results) {
    return results.some((r) => r?.observed && (strings(r.requests).some(v => v !== "Google Fonts" && v !== "Google Maps") || strings(r.storage).length || r.hits?.length ||
      SIGNALS.some((k) => r.google?.default?.[k] || r.google?.update?.[k])));
  }
  const SAVED_ACTION = {
    all: "accept", "analytics-and-ads": "accept", "audience-only": "partial",
    "analytics-only": "partial", "necessary-only": "refusal",
  };
  function observationsFor(row, action, vendorPurpose) {
    if (!row?.observed) return {};
    const out = {};
    const saved = row.recordedChoice;
    if (action !== "initial" && typeof saved === "string" && Object.hasOwn(SAVED_ACTION, saved)) {
      const expected = action === "reject" || action === "withdraw" ? "refusal" : action;
      if (!(expected === "refusal" && saved === "audience-only"))
        out.choiceMatched = SAVED_ACTION[saved] === expected;
    }
    const storage = row.observations?.storage;
    if (action !== "accept" && Array.isArray(storage)) {
      out.cookieChanged = storage.some((event) => {
        if (!["created", "renewed"].includes(event?.action) || typeof event.vendor !== "string") return false;
        if (vname(event.vendor) === "Matomo or Piwik PRO") return false;
        const purpose = vendorPurpose[event.vendor];
        return OPTIONAL.includes(purpose) && !(action === "partial" && purpose === "analytics");
      });
    }
    return out;
  }
  // Always traverse in rubric order, including when reading a reordered baseline.
  function metric(devices, field) {
    const actions = [];
    let count = 0;
    for (const { device, checks } of devices) {
      for (const check of checks) {
        if (check[field] === undefined) continue;
        actions.push(keyFor(device, check.key));
        if (check[field]) count++;
      }
    }
    return actions.length ? { count, checked: actions.length, actions: actions.join(",") } : null;
  }
  function scoreOf(by, recs, results, vendorPurpose) {
    const devices = DEVICES.map(([device, name]) => {
      const evidence = recognized(results.filter(r => isPhone(r.scenario) === (device === "phone")));
      const checks = RUBRIC.map(([s, weight, label]) => {
        const key = keyFor(device, s);
        const row = by[key];
        const findings = recs.filter(r => r.scenario === key && r.level === "review");
        // One cause may appear in both a command and a request. Count the
        // command once. A request or a storage snapshot alone is inconclusive.
        const reviews = new Set(findings.filter(r => !r.advisory && r.kind !== "audience").map(r => r.kind)).size;
        const google = row?.evidence?.regionalDefaults || row?.hits?.length || strings(row?.requests).some(n => ["Google Analytics", "Google Ads", "Google Tag Manager"].includes(n)) ||
          SIGNALS.some(k => row?.google?.default?.[k] || row?.google?.update?.[k]);
        const noConfirmation = ["accept","partial","withdraw"].includes(s) && !row?.recordedChoice &&
          !SIGNALS.some(k => row?.google?.update?.[k]) && !row?.storage?.length && !row?.hits?.length;
        const incomplete = noConfirmation || google && (
          SIGNALS.some(k => !["granted","denied"].includes(s === "initial" ? row.google?.default?.[k] : signal(row, k))) ||
          row.evidence?.truncated ||
          row.hits?.some(h => !/^G1[01]{2}$/.test(h?.gcs) ||
            ["ad_storage","analytics_storage"].some((k,i) => (signal(row,k) === "granted") !== (h.gcs[i+2] === "1"))) ||
          (s === "accept" && !SIGNALS.some(k => row.google?.update?.[k] === "granted")) ||
          (s === "partial" && signal(row, "analytics_storage") !== "granted")
        );
        const status = !row ? "missing" : !row.observed || !evidence ? "unsupported" :
          reviews ? "review" : findings.length || incomplete ? "verify" : "pass";
        const points = status === "verify" ? null : status === "pass" ? weight : status === "review" && reviews === 1 ? Math.floor(weight / 2) : 0;
        return { key: s, label, weight, status, reviews, points, ...observationsFor(row, s, vendorPurpose) };
      });
      const observed = checks.filter(c => ["pass","review","verify"].includes(c.status));
      const uncertain = checks.some(c => c.status === "verify");
      return {
        device, name, checks,
        points: observed.length === checks.length && !uncertain ? checks.reduce((a, c) => a + c.points, 0) : null,
        coverage: observed.reduce((a, c) => a + c.weight, 0),
        observed: observed.length,
      };
    });
    return summarize(devices);
  }
  function summarize(devices) {
    const choices = metric(devices, "choiceMatched");
    const cookies = metric(devices, "cookieChanged");
    const scored = !!(choices || cookies || devices.some(d => d.coverage));
    const total = Math.round(devices.reduce((a, d) => a + d.points, 0) / devices.length);
    const coverage = Math.round(devices.reduce((a, d) => a + d.coverage, 0) / devices.length);
    return { scored, total: devices.every(d => d.points != null) ? total : null, coverage, devices, choices, cookies };
  }
  function band(score) {
    if (!score.scored) return ["none", "Not scored", "No recognized services, requests, storage or consent signals were observed, so no score is given."];
    if (score.coverage < 100) return ["partial", "Partial evidence", "The technical score requires evidence for all five checks on both devices. Coverage weights each check by its point value."];
    if (score.total == null) return ["partial", "Verification needed", "All journeys ran. Some signals or storage details need verification, so no overall score is shown."];
    if (score.total >= 90) return ["strong", "Strong", "Every check was observed and few findings were flagged."];
    if (score.total >= 70) return ["fair", "Fair", "Every check was observed. Some findings need review."];
    return ["weak", "Weak", "Every check was observed. Several findings need review."];
  }
  // Sanitized baseline: origin, profile key, rubric results. No page content,
  // screenshots, request URLs, storage names or finding text.
  function comparisonKey(data, profile) {
    const route = data.network;
    return profileKey(profile) + (data.deep ? "|deep" : "") + (data.results?.some(r => r.followUp) ? "|extended" : "") + (route ? "|" + route.runner + "|" + (route.colo || "unknown") : "");
  }
  function baselineOf(data, profile, score) {
    return {
      kind: "consentui-baseline",
      version: 2,
      origin: originOf(data.origin),
      profile: comparisonKey(data, profile),
      savedAt: new Date().toISOString(),
      audit: window.auditBaseline9?.(data),
      scored: score.scored,
      total: score.total,
      coverage: score.coverage,
      devices: score.devices.map((d) => ({
        device: d.device, points: d.points, coverage: d.coverage,
        checks: d.checks.map((c) => ({ key: c.key, status: c.status, points: c.points, reviews: c.reviews, choiceMatched: c.choiceMatched, cookieChanged: c.cookieChanged })),
      })),
    };
  }
  const int = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
  // Strict reader for an untrusted baseline file. Returns { ok, base } or { ok: false, error }.
  function readBaseline(text, origin, profile) {
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      return { ok: false, error: "This file is not valid JSON." };
    }
    if (!raw || typeof raw !== "object" || raw.kind !== "consentui-baseline" || raw.version !== 2 || !Array.isArray(raw.devices))
      return { ok: false, error: "Use a ConsentUI baseline from the current scoring version." };
    if (originOf(raw.origin) !== origin) return { ok: false, error: "The baseline is for a different origin. Compare scans of the same origin." };
    if (raw.profile !== profile) return { ok: false, error: "The baseline used a different browser profile. Compare scans with the same profile, follow-up setting and network runner." };
    const invalid = { ok: false, error: "Inconsistent baseline. Download a new baseline from the original report." };
    if (raw.origin !== origin || raw.devices.length !== DEVICES.length || raw.scored !== true) return invalid;
    const devices = [];
    for (const [device] of DEVICES) {
      const d = raw.devices.find((x) => x?.device === device);
      if (!Array.isArray(d?.checks) || d.checks.length !== RUBRIC.length) return invalid;
      const checks = [];
      let points = 0, coverage = 0;
      for (const [key, weight] of RUBRIC) {
        const c = d.checks.find(x => x?.key === key);
        if (!c || typeof c.status !== "string" || !Object.hasOwn(STATUS, c.status) ||
            int(c.reviews, 1000) === null || (c.status === "review") !== (c.reviews > 0)) return invalid;
        const earned = c.status === "verify" ? null : c.status === "pass" ? weight : c.reviews === 1 ? Math.floor(weight / 2) : 0;
        if (c.points !== earned) return invalid;
        if (["pass", "review", "verify"].includes(c.status)) coverage += weight;
        points += earned;
        if (c.choiceMatched !== undefined && (typeof c.choiceMatched !== "boolean" || key === "initial" || c.status === "missing")) return invalid;
        if (c.cookieChanged !== undefined && (typeof c.cookieChanged !== "boolean" || key === "accept" || c.status === "missing")) return invalid;
        checks.push({ key, status: c.status, points: earned, choiceMatched: c.choiceMatched, cookieChanged: c.cookieChanged });
      }
      if (d.points !== (coverage === 100 && checks.every(c => c.status !== "verify") ? points : null) || d.coverage !== coverage) return invalid;
      devices.push({device, points: d.points, coverage, checks});
    }
    const score = summarize(devices);
    if (!score.scored || raw.total !== score.total || raw.coverage !== score.coverage) return invalid;
    const savedAt = typeof raw.savedAt === "string" && !Number.isNaN(Date.parse(raw.savedAt)) ? new Date(raw.savedAt) : null;
    return { ok: true, base: { ...score, savedAt, audit: raw.audit } };
  }

  // ---------- service evidence ----------
  // Device × scenario comparison built from row.replay (schema v1) with a
  // fallback to row.requests/row.storage. Counts only; no URLs or raw names.
  const STEPS = ["initial", "reject", "accept", "withdraw", "partial"];
  const STEP_SHORT = { initial: "First load", reject: "Reject", accept: "Accept", withdraw: "Withdraw", partial: "Analytics only" };
  const ASSET = /\b(fonts?|maps?|tag manager|recaptcha|cdn|jsdelivr|cdnjs|unpkg)\b/i;
  const OPTIONAL = ["analytics", "marketing", "replay"];
  const EKIND = {
    tracking: ["Measurement and ads", "Services associated with analytics, advertising or session replay. Check what each request carries."],
    asset: ["Assets and tag managers", "Fonts, maps or containers. Loading alone does not show tracking, but a container can start other tags."],
    ambiguous: ["Ambiguous", "Shared storage prefix or unclear purpose. Identify the script before assigning a purpose."],
    unknown: ["Unknown", "Unrecognized storage names or external hosts. Counted only, never named or kept."],
  };
  const vname = (v) => (v === "Matomo Cloud" ? "Matomo or Piwik PRO" : v);
  const count = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
  function evidenceOf(row) {
    if (!row) return { state: "unrun" };
    if (!row.observed) return { state: "unobserved" };
    const data = replayEvents(row);
    const req = new Map();
    const bump = (name, key) => {
      const c = req.get(name) || { attempted: 0, delivered: 0, known: true };
      c[key]++;
      req.set(name, c);
    };
    const stores = {}, added = {}, removed = {}, unrec = {};
    let storageSeen = false;
    if (data) {
      for (const e of data.events) {
        if (e.kind === "request") bump(typeof e.vendor === "string" ? e.vendor.slice(0, 80) : "Recognized vendor", e.outcome === "delivered" ? "delivered" : "attempted");
        if (e.kind !== "storage") continue;
        storageSeen = true;
        for (const k of Object.keys(RSTORES)) {
          if (e.stores && Array.isArray(e.stores[k])) stores[k] = strings(e.stores[k]).map(vname);
          added[k] = [...new Set([...(added[k] || []), ...strings(e.added?.[k]).map(vname)])];
          removed[k] = [...new Set([...(removed[k] || []), ...strings(e.removed?.[k]).map(vname)])];
          unrec[k] = Math.max(unrec[k] || 0, count(e.unrecognized?.[k]));
        }
      }
    }
    for (const name of strings(row.requests))
      if (!req.has(name)) req.set(name, { attempted: 0, delivered: 0, known: false });
    const unknown = count(row.unknownCookies) + count(row.evidence?.unknownHosts) +
      Object.values(unrec).reduce((a, n) => a + n, 0);
    return { state: "ok", replay: Boolean(data), req, storage: new Set(strings(row.storage).map(vname)), storageSeen, stores, added, removed, unrec, unknown };
  }
  function evidenceSection(id, by, vendorPurpose, select) {
    const classOf = (name) => {
      const p = vendorPurpose[name];
      if (name === "Matomo or Piwik PRO" || name === "Recognized vendor") return "ambiguous";
      if (ASSET.test(name) || p === "necessary") return "asset";
      return OPTIONAL.includes(p) ? "tracking" : "ambiguous";
    };
    const gaps = { unrun: [], unobserved: [], unconfirmed: new Set(), noreplay: [], ambiguous: new Set(), unknown: [], storage: new Set(), early: new Set(), refused: new Set(), assetsEarly: new Set() };
    const devices = DEVICES.map(([device, name, sub]) => {
      const cols = STEPS.map((s) => ({ s, key: keyFor(device, s), ev: evidenceOf(by[keyFor(device, s)]) }));
      if (cols.every((c) => c.ev.state === "unrun")) return null;
      const names = new Set();
      for (const { ev } of cols) if (ev.state === "ok") [...ev.req.keys(), ...ev.storage].forEach((n) => names.add(n));
      const byKind = { tracking: [], asset: [], ambiguous: [] };
      [...names].sort().forEach((n) => byKind[classOf(n)].push(n));
      let attempted = 0, delivered = 0;
      for (const c of cols) {
        const label = name + " · " + STEP_SHORT[c.s];
        if (c.ev.state === "unrun") { gaps.unrun.push(label); continue; }
        if (c.ev.state === "unobserved") { gaps.unobserved.push({ label, key: c.key }); continue; }
        if (!c.ev.replay) gaps.noreplay.push(label);
        if (c.ev.unknown) gaps.unknown.push(label + " (" + c.ev.unknown + ")");
        for (const [n, r] of c.ev.req) {
          attempted += r.attempted + r.delivered;
          delivered += r.delivered;
          if (r.attempted && !r.delivered) gaps.unconfirmed.add(n);
          const kind = classOf(n);
          if (kind === "ambiguous") gaps.ambiguous.add(n);
          if (kind === "tracking" && !["Google Analytics", "Google Ads"].includes(n) && c.s === "initial") gaps.early.add(n + " (" + name.toLowerCase() + ")");
          if (kind === "tracking" && !["Google Analytics", "Google Ads"].includes(n) && ["reject", "withdraw"].includes(c.s)) gaps.refused.add(n + " after " + STEP_SHORT[c.s].toLowerCase());
          if (kind === "asset" && c.s === "initial") gaps.assetsEarly.add(n);
        }
        for (const n of c.ev.storage) {
          if (classOf(n) === "ambiguous") gaps.ambiguous.add(n);
          if (classOf(n) === "tracking" && (["initial","reject","withdraw"].includes(c.s) ||
              (c.s === "partial" && vendorPurpose[n] !== "analytics")))
            gaps.storage.add(n + " · " + label);
        }
      }
      const stateCell = (ev) => ev.state === "unrun"
        ? el("td", { class: "cr-ev is-unrun" }, "Not run")
        : el("td", { class: "cr-ev is-unobserved" }, "Not observed");
      const head = el("thead", null, el("tr", null, el("th", { scope: "col" }, "Service"), cols.map((c) => {
        const th = el("th", { scope: "col" });
        if (by[c.key]) {
          const b = el("button", { type: "button", class: "cr-evcol", "data-evkey": c.key }, STEP_SHORT[c.s]);
          b.addEventListener("click", () => select(c.key, true));
          th.append(b);
        } else th.append(STEP_SHORT[c.s]);
        return th;
      })));
      const svcCell = (ev, n) => {
        if (ev.state !== "ok") return stateCell(ev);
        const r = ev.req.get(n), stored = ev.storage.has(n);
        const parts = [];
        if (r?.delivered) parts.push(el("span", { class: "cr-evb is-delivered" }, "Delivered" + (r.delivered > 1 ? " ×" + r.delivered : "")));
        if (r?.attempted) parts.push(el("span", { class: "cr-evb is-attempted" }, "Unconfirmed" + (r.attempted > 1 ? " ×" + r.attempted : "")));
        if (r && !r.known && !r.attempted && !r.delivered) parts.push(el("span", { class: "cr-evb is-attempted" }, "Attempted · delivery unknown"));
        if (stored) parts.push(el("span", { class: "cr-evb is-stored" }, "Storage"));
        return el("td", { class: "cr-ev" + (parts.length ? "" : " is-none") }, parts.length ? parts : "—");
      };
      const body = el("tbody", null);
      for (const kind of ["tracking", "asset", "ambiguous"]) {
        if (!byKind[kind].length) continue;
        body.append(el("tr", { class: "cr-evgroup is-" + kind }, el("th", { scope: "rowgroup", colspan: String(STEPS.length + 1) }, EKIND[kind][0], el("span", null, " · " + EKIND[kind][1]))));
        for (const n of byKind[kind])
          body.append(el("tr", { "data-service": n, "data-class": kind }, el("th", { scope: "row" }, n), cols.map((c) => svcCell(c.ev, n))));
      }
      if (cols.some((c) => c.ev.state === "ok" && c.ev.unknown)) {
        body.append(el("tr", { class: "cr-evgroup is-unknown" }, el("th", { scope: "rowgroup", colspan: String(STEPS.length + 1) }, EKIND.unknown[0], el("span", null, " · " + EKIND.unknown[1]))));
        body.append(el("tr", { "data-class": "unknown" }, el("th", { scope: "row" }, "Unclassified"), cols.map((c) =>
          c.ev.state !== "ok" ? stateCell(c.ev) : el("td", { class: "cr-ev" + (c.ev.unknown ? "" : " is-none") }, c.ev.unknown ? el("span", { class: "cr-evb is-unknown" }, c.ev.unknown + " counted") : "—"))));
      }
      if (!body.children.length)
        body.append(el("tr", null, el("td", { colspan: String(STEPS.length + 1), class: "cr-ev is-none" }, "No recognized services in the observed scenarios.")));
      const storeBody = el("tbody", null, Object.entries(RSTORES).map(([k, label]) => el("tr", { "data-store": k }, el("th", { scope: "row" }, label), cols.map((c) => {
        if (c.ev.state !== "ok") return stateCell(c.ev);
        if (!c.ev.storageSeen) return el("td", { class: "cr-ev is-none" }, "Not recorded");
        const now = c.ev.stores[k] || [], add = c.ev.added[k] || [], rem = c.ev.removed[k] || [], u = c.ev.unrec[k] || 0;
        const parts = [
          el("span", { class: "cr-evn" }, now.length ? now.length + " recognized" : "None"),
          add.length > 0 && el("span", { class: "cr-evb is-added", title: add.join(", ") }, "+" + add.join(", +")),
          rem.length > 0 && el("span", { class: "cr-evb is-removed", title: rem.join(", ") }, "−" + rem.join(", −")),
          u > 0 && el("span", { class: "cr-evb is-unknown" }, u + " unrecognized"),
        ];
        return el("td", { class: "cr-ev" + (now.length || add.length || rem.length || u ? "" : " is-none") }, parts);
      }))));
      const observed = cols.filter((c) => c.ev.state === "ok").length;
      const table = (label, thead, tbody, cls) => el("div", { class: "cr-evscroll", tabindex: "0", role: "region", "aria-label": name + " " + label },
        el("table", { class: "cr-evtable " + cls }, el("caption", { class: "cr-sr" }, name + ": " + label), thead, tbody));
      return el("article", { class: "cr-evdev", "data-device": device, "aria-labelledby": id + "-ev-" + device },
        el("header", { class: "cr-evhead" },
          el("h5", { id: id + "-ev-" + device }, name, sub ? el("span", { class: "cr-devsub" }, " 390 × 844") : null),
          el("dl", { class: "cr-evstats" },
            [["Scenarios observed", observed + "/" + STEPS.length], ["Requests attempted", attempted], ["Delivered into sandbox", delivered], ["Services", names.size]]
              .map(([k, v]) => el("div", null, el("dt", null, k), el("dd", null, String(v)))))),
        table("service requests by scenario", head, body, "is-services"),
        el("h6", { class: "cr-evsub" }, "Storage types and transitions"),
        table("storage by scenario", head.cloneNode(true), storeBody, "is-storage"));
    }).filter(Boolean);
    for (const device of devices) {
      device.querySelector(".is-storage th").textContent = "Storage";
      const picker = el("select", { "aria-label": device.dataset.device + " evidence scenario" });
      const columns = [...device.querySelectorAll(".is-services thead th")].slice(1);
      columns.forEach((column, i) => picker.add(new Option(column.textContent, String(i))));
      const update = () => {
        for (const row of device.querySelectorAll("tr")) {
          [...row.cells].slice(1).forEach((cell,i) => cell.classList.toggle("cr-other-step", i !== picker.selectedIndex));
        }
      };
      picker.onchange = update;
      update();
      device.querySelector(".cr-evhead").append(el("label", {class:"cr-evpicker"}, "Compare by choice", picker));
    }
    // Cloned headers lose listeners; rebind scenario buttons.
    devices.forEach((d) => d.querySelectorAll(".is-storage .cr-evcol").forEach((b) => b.addEventListener("click", () => select(b.dataset.evkey, true))));
    if (!devices.length) return null;
    const groups = [
      gaps.storage.size && ["review", "Storage names to verify", [...gaps.storage], "Identify the writer and inspect expiry. Check whether rejection or withdrawal stops new writes and clears optional identifiers."],
      gaps.refused.size && ["review", "Requests after rejection or withdrawal", [...gaps.refused], "Check for identifiers and optional events. A denied ping or library load alone cannot establish tracking."],
      gaps.early.size && ["review", "Requests before a choice", [...gaps.early], "Check whether these were library loads, denied pings or optional events. Verify what left the browser."],
      gaps.unobserved.length && ["incomplete", "Not observed", gaps.unobserved.map((g) => g.label), "The scanner could not make this choice. Check that the banner controls are recognizable and test the step by hand."],
      gaps.unrun.length && ["incomplete", "Not run", gaps.unrun, "Run a full scan to cover every choice on both devices. Unrun steps lower coverage, they are not failures."],
      gaps.unconfirmed.size && ["info", "Attempted, delivery unconfirmed", [...gaps.unconfirmed], "In DevTools › Network, check whether these requests were blocked or failed. Neither outcome proves the vendor recorded an event."],
      gaps.ambiguous.size && ["info", "Ambiguous services", [...gaps.ambiguous], "Identify the script that owns this storage or request and give it a purpose in your notice."],
      gaps.unknown.length && ["info", "Unknown storage or hosts", gaps.unknown, "Inspect DevTools › Application and Network on that step, then classify or remove the unrecognized entries."],
      gaps.assetsEarly.size && ["info", "Assets and tag managers on first load", [...gaps.assetsEarly], "Confirm these load no optional tags before consent. A tag manager container must respect the consent state."],
      gaps.noreplay.length && ["info", "No replay recorded", gaps.noreplay, "These steps fall back to matched names only. Delivery and storage types are unknown for them."],
    ].filter(Boolean);
    const hid = id + "-h-ev";
    return el("section", { class: "cr-sec cr-evidence", id: "scan-evidence", "aria-labelledby": hid },
      el("h4", { id: hid }, "Service evidence by device"),
      el("p", { class: "cr-sub" }, "Attempted requests compared with copies delivered into the scanner’s sandbox, for each choice on each device. Delivered means the browser received a copy. This does not prove the vendor recorded an event."),
      el("ul", { class: "cr-evlegend", "aria-label": "Service classes" }, ["tracking", "asset", "ambiguous", "unknown"].map((k) =>
        el("li", { class: "is-" + k }, el("b", null, EKIND[k][0])))),
      el("div", { class: "cr-evdevs" }, devices),
      el("div", { class: "cr-gaps", id: "scan-gaps" },
        el("h5", null, "Gaps and next steps"),
        groups.length ? el("ul", null, groups.map(([level, title, items, next]) =>
          el("li", { class: "cr-gap is-" + level },
            el("div", { class: "cr-gaphead" }, el("span", { class: "pill" }, LEVEL[level] || "Note"), el("b", null, title), el("span", { class: "cr-gapn" }, String(items.length))),
            el("p", { class: "cr-gapitems" }, items.slice(0, 12).join(" · ") + (items.length > 12 ? " · +" + (items.length - 12) + " more" : "")),
            el("p", { class: "cr-gapnext" }, el("b", null, "Next: "), next))))
          : el("p", { class: "cr-sub" }, "Every step on both devices has replay evidence and no gap was detected.")));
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

  // Fixed local guidance for AI tip codes. Model output is never rendered as text.
  const AI_TIPS = {
    "verify-storage": ["Verify storage before consent", "Clear site data, reload without choosing and check DevTools › Application. Identify which script wrote each key. Verify that optional writes wait for the matching choice."],
    "check-google": ["Check Google Consent Mode", "Confirm the consent default runs before any Google tag, sets analytics_storage, ad_storage, ad_user_data and ad_personalization to denied, and that the update after a choice matches it."],
    "verify-controls": ["Verify the banner controls", "Make reject as easy as accept: on the same layer, with comparable size, contrast and wording, and no optional purpose ticked in advance."],
    "inspect-requests": ["Inspect network requests", "In DevTools › Network, filter for the services listed here. Distinguish library downloads and denied pings from optional events carrying identifiers."],
    "test-withdrawal": ["Test withdrawal", "Accept, reopen the notice from its persistent link, withdraw, and confirm that trackers stop and their storage is removed on both desktop and phone."],
  };
  const AI_PROVIDERS = ["L92 Labs AI Smart Router","Anthropic","OpenAI","OpenRouter"];

  function aiSection(id, ai, by, select, sample) {
    if (!ai || typeof ai !== "object") return null;
    const status = ["assisted", "unavailable", "unused"].includes(ai.status) ? ai.status : "unavailable";
    const provider = AI_PROVIDERS.includes(ai.provider) ? ai.provider : "";
    const tips = status === "assisted" && Array.isArray(ai.tips) ? [...new Set(ai.tips)].filter((t) => AI_TIPS[t]) : [];
    const actions = status === "assisted" && Array.isArray(ai.actions) ? [...new Set(ai.actions)].filter((k) => typeof k === "string" && by[k]) : [];
    const hid = id + "-h-ai";
    const head = el("div", { class: "cr-aihead" },
      el("h4", { id: hid }, "AI guidance"),
      el("span", { class: "cr-tag cr-tag-ai" }, "Optional · advisory"));
    const body = [];
    if (status === "assisted" && provider) {
      body.push(el("p", { class: "cr-sub", id: "scan-ai-attribution" },
        sample ? "Illustrative recommendations for this fixed example. No AI request was made." :
        "Suggested by " + provider + " using scenario counts, request and storage changes by purpose, and Google consent states. The automatic runner can also use control types and positions to suggest fallback actions. " +
        "The model did not see the address, screenshots or page text. This guidance does not change the score or the findings above."));
      const reviewed = {
        "request-after-action":"A request followed the action. It may be a cookieless ping. Compare its storage signals with the saved setting.",
        "repeat-difference":"Activity varied between visits. Compare loading order before changing any triggers.",
        "repeat-write":"A matching service wrote storage again. Check for a shared trigger across pages.",
        "repeat-grant":"A grant appeared again. Compare the update time with the first outgoing request.",
        "request-before-default":"The request preceded the captured default. Look for a late default or a separate queue.",
        "choice-write":"Storage changed during this choice. A documented measurement exemption could change the assessment.",
        "choice-grant":"A grant appeared during this choice. A delayed update could explain the order.",
        "device-difference":"The results differed by device. Check whether each layout offers the same choices.",
      };
      for (const check of Array.isArray(ai.checks) ? ai.checks : []) {
        if (actions.includes(check.scenario) && typeof check.evidence === "string" && Object.hasOwn(reviewed,check.evidence))
          body.push(el("p",{class:"cr-sub"},el("strong",null,NAMES[check.scenario][0]+" · "),reviewed[check.evidence]));
      }
      if (tips.length)
        body.push(el("ol", { class: "cr-aitips", id: "scan-ai-tips" }, tips.map((t) =>
          el("li", { "data-tip": t }, el("b", null, AI_TIPS[t][0]), el("span", null, AI_TIPS[t][1])))));
      if (actions.length) {
        body.push(el("div", { class: "cr-aiacts" },
          el("span", { class: "cr-aiactl", id: id + "-ai-acts" }, "Scenarios to re-check"),
          el("div", { class: "cr-row", role: "group", "aria-labelledby": id + "-ai-acts" }, actions.map((key) => {
            const b = el("button", { type: "button", class: "cr-btn", "data-scenario": key }, (NAMES[key] || [key])[0]);
            b.addEventListener("click", () => select(key, true));
            return b;
          }))));
      }
      if (!tips.length && !actions.length) body.push(el("p", { class: "cr-aiempty" }, "The provider returned no additional guidance for this scan."));
    } else {
      body.push(el("p", { class: "cr-aiempty", id: "scan-ai-unavailable" },
        status === "unused"
          ? "AI guidance was requested but not used for this scan. The standard checks above ran as usual."
          : "AI guidance was requested but is unavailable on this scanner. The standard checks above ran as usual."));
    }
    return el("section", { class: "cr-sec cr-ai", id: "scan-ai-guidance", "data-status": status, "aria-labelledby": hid }, head, body);
  }

  function render({ root, data, recs, dashboard, sample, scenario, ai }) {
    if (!root || !data) return;
    const id = "cr" + ++uid;
    recs = Array.isArray(recs) ? recs.filter((r) => r && typeof r.text === "string") : [];
    const results = Array.isArray(data.results) ? data.results : [];
    const by = Object.fromEntries(results.map((r) => [r.scenario, r]));
    const ordered = [...ORDER.filter((k) => by[k]).map((k) => by[k]), ...results.filter((r) => !ORDER.includes(r.scenario))];
    const vendors = (Array.isArray(data.suggestions?.vendors) ? data.suggestions.vendors : []).filter((v) => v && typeof v.name === "string");
    const cookies = (Array.isArray(data.suggestions?.cookies) ? data.suggestions.cookies : []).filter((c) => c && typeof c.name === "string");
    const vendorPurpose = Object.fromEntries(vendors.map((v) => [v.name, v.purpose]));
    vendorPurpose["Matomo or Piwik PRO"] = "analytics";
    const profile = profileOf(data);
    const has = (k) => Boolean(by[k]);
    const conditional = ordered.filter(r => r.observed && r.recordedChoice === "audience-only" &&
      ["reject","withdraw","mobile-reject","mobile-withdraw"].includes(r.scenario));
    const rowState = (row) => {
      if (!row.observed) return ["incomplete", "Incomplete"];
      if (conditional.includes(row) && !recs.some(r => r.scenario === row.scenario && r.level === "review" && r.kind !== "audience" && !r.advisory))
        return ["incomplete", "Audience on"];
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
        (profile || data.network) && el("details", {class:"cr-environment"},
        el("summary", null, "Browser profile · " + (profile?.label || profile?.locale || "Details")),
        profile && el(
          "dl",
          { class: "cr-profile", "aria-label": "Simulated browser profile" },
          [["Profile", profile.label], ["Language", profile.locale], ["Time zone", profile.timezoneId], ["Global Privacy Control", profile.gpc == null ? null : profile.gpc ? "Sent" : "Not sent"]]
            .filter(([, v]) => v)
            .map(([k, v]) => el("div", null, el("dt", null, k), el("dd", null, v))),
        ),
        profile && el("p", { class: "cr-profilenote" }, "Simulated in the browser: language, time zone and the GPC signal. Notices chosen by IP geolocation may differ."),
        data.network && el("p", {class:"cr-profilenote"}, "Network runner · " + data.network.runner.toUpperCase() + " · Cloudflare trace location " + (data.network.colo || "unknown") + ". This probe cannot confirm the location seen by the target site."),
        ),
      ),
    );
    // ---------- verdict ----------
    const score = scoreOf(by, recs, results, vendorPurpose);
    const lead = reviewN
      ? [reviewN + (reviewN === 1 ? " finding needs review" : " findings need review"), "Check the evidence before making changes."]
      : !vendors.length
        ? ["No recognized services", "Check the setup manually. A replay may miss services."]
      : incompleteN
        ? ["Coverage is incomplete", incompleteN + (incompleteN === 1 ? " scenario was incomplete." : " scenarios were incomplete.")]
        : score.total == null ? ["Evidence needs verification", "Check missing consent signals before drawing conclusions."]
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

    // ---------- technical score ----------

    const complete = score.coverage === 100 && score.total != null;
    const [bandKey, bandName, bandText] = band(score);
    const { choices, cookies: changes } = score;
    const fraction = (m) => m.count + "/" + m.checked;
    const primary = complete ? null : choices || changes;
    const heading = !primary ? "Technical score" : choices ? "Saved choices" : "Cookie changes";
    const value = primary ? primary.count : score.total;
    const maximum = primary ? primary.checked : 100;
    const gaugeLabel = value == null ? "Not scored" : heading + " " + value + " out of " + maximum;
    const origin = originOf(data.origin);
    const pkey = comparisonKey(data, profile);
    const pts = (v) => (v == null ? "—" : String(v));
    const deviceCards = score.devices.map((d) =>
      el("article", { class: "cr-dev", "data-device": d.device, "aria-labelledby": id + "-dev-" + d.device },
        el("header", { class: "cr-devhead" },
          el("h5", { id: id + "-dev-" + d.device }, d.name, d.device === "phone" ? el("span", { class: "cr-devsub" }, " 390 × 844") : null),
          el("span", { class: "cr-devpts" }, d.coverage === 100 && d.points != null ? pts(d.points) + "/100" : "—")),
        el("p", { class: "cr-devcov" }, "Journey coverage " + d.coverage + "% · " + d.observed + " of " + RUBRIC.length + " checks observed"),
        el("div", { class: "cr-bar", "aria-hidden": "true" }, el("span", { class: "cr-bar-fill cr-w" + Math.round(d.coverage / 5) * 5 })),
        el("ul", { class: "cr-checks" }, d.checks.map((c) =>
          el("li", { class: "cr-check is-" + c.status, "data-check": c.key },
            el("span", { class: "cr-checklabel" }, c.label),
            el("span", { class: "cr-checkstate" }, STATUS[c.status] + (c.reviews > 1 ? " (" + c.reviews + ")" : c.reviews === 1 ? " (1)" : "")),
            el("span", { class: "cr-checkpts" }, ["pass", "review"].includes(c.status) ? c.points + "/" + c.weight : "—")))),
      ));
    const compareOut = el("div", { class: "cr-compare", id: "scan-compare", hidden: true });
    const compareMsg = el("p", { class: "cr-comparemsg", id: "scan-compare-status", role: "status", "aria-live": "polite" });
    const tools = [];
    const pdf = el("button", { type: "button", class: "cr-btn", id: "scan-pdf" }, "Save as PDF");
    pdf.addEventListener("click", () => window.print());
    tools.push(pdf);
    if (!sample && origin && score.scored) {
      const dl = el("button", { type: "button", class: "cr-btn", id: "scan-baseline" }, "Download baseline");
      dl.addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(baselineOf(data, profile, score), null, 2)], { type: "application/json" });
        const a = el("a", { href: URL.createObjectURL(blob), download: "consentui-baseline-" + new URL(origin).host + ".json" });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        compareMsg.textContent = "Baseline saved. It holds the origin, profile and check results only.";
      });
      const fileId = id + "-baseline-file";
      const file = el("input", { type: "file", id: fileId, class: "cr-file", accept: "application/json,.json" });
      file.addEventListener("change", async () => {
        const f = file.files?.[0];
        file.value = "";
        if (!f) return;
        compareOut.hidden = true;
        if (f.size > 65536) return void (compareMsg.textContent = "This file is too large to be a ConsentUI baseline.");
        const res = readBaseline(await f.text(), origin, pkey);
        if (!res.ok) return void (compareMsg.textContent = res.error);
        compareOut.replaceChildren(...compareView(res.base, score));
        const delta = window.auditDelta9?.(data,res.base.audit);
        if (delta) compareOut.append(el("p",null,delta));
        compareOut.hidden = false;
        compareMsg.textContent = "Page paths are omitted. Confirm both checks used the same page. Compared with the baseline" + (res.base.savedAt ? " saved " + res.base.savedAt.toISOString().slice(0, 10) : "") + ".";
      });
      tools.push(dl, el("label", { class: "cr-btn cr-filebtn", for: fileId }, "Compare with baseline", file));
    }
    const scoreSec = el(
      "section",
      { class: "cr-sec cr-score is-" + bandKey, id: "scan-score", "aria-labelledby": id + "-h-score", "data-score": complete ? String(score.total) : "none", "data-coverage": String(score.coverage),
        "data-matched": choices?.count, "data-checked": choices?.checked, "data-cookie-changes": changes?.count, "data-cookie-checks": changes?.checked },
      el("h4", { id: id + "-h-score" }, heading),
      el("div", { class: "cr-scorehead" },
        el("div", { class: "cr-gauge", role: "img", "aria-label": gaugeLabel + ", technical evidence coverage " + score.coverage + "%" },
          el("b", { class: "cr-gnum" }, pts(value)), value != null ? el("span", { class: "cr-gmax" }, "/" + maximum) : null),
        el("div", { class: "cr-scoretext" },
          el("p", null, el("span", { class: "cr-tag cr-band" }, bandName), el("span", { class: "cr-tag cr-cov" }, "Journey coverage " + score.coverage + "%")),
          choices && el("p", { class: "cr-sub" },
            el("strong", null, "Saved choices " + fraction(choices)), " · Confirmed actions that matched the saved preference. This does not verify cookie behavior."),
          changes && el("p", { class: "cr-sub" },
            el("strong", null, "Cookie changes " + fraction(changes)), " · Checks with a new or refreshed cookie matching a service outside the selected purposes. This count includes possible exemptions and does not deduct points."),
          el("p", { class: "cr-sub" }, bandText),
          el("p", { class: "cr-sub" }, "Technical checks of recognized services and Consent Mode signals only. It is not a legal compliance rating."))),
      conditional.length > 0 && el("div", {class:"cr-sub", id:"scan-audience-guidance"},
        el("strong", null, "Audience measurement remained on in " + conditional.length + " " + (conditional.length === 1 ? "case" : "cases") + " after refusal or withdrawal."),
        el("p", null, "These cases are separate from the saved-choice score. The banner recorded ads, personalization, CRM linking and screen recording as off. A cookie name alone cannot establish an exemption."),
        el("p", null, "In France, measurement may continue without prior consent only under strict conditions. It must be limited to the publisher’s own audience statistics, produce anonymous results and avoid cross-site tracking, combining data with other processing or sharing non-anonymous data with third parties."),
        el("p", null, "Ask your provider for configuration evidence for each tool. If a tool needs consent, keep it off after refusal and withdrawal. ",
          el("a", {href:"https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience", target:"_blank", rel:"noopener noreferrer"}, "CNIL guidance and self-assessment ↗")),
        el("p", null, "If personal data is processed on the basis of legitimate interests, give visitors an easy way to object. ",
          el("a", {href:"https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/FAQ", target:"_blank", rel:"noopener noreferrer"}, "CNIL FAQ, question 10 ↗"))),
      el("details", { class: "cr-rubric" },
        el("summary", null, "Can Google Analytics measure visits after refusal?"),
        el("p", null, "Yes. In Advanced Consent Mode, GA4 can send cookieless events while analytics storage is denied. Basic mode holds Google tags until consent. A ping alone proves neither identification nor anonymity."),
        el("p", null, "Check the earliest consent event and each update in Tag Assistant. Inspect requests for user_id and custom dimensions. Compare fresh cookies with retained ones after withdrawal."),
        el("p", null, "gcs describes only ad and analytics storage. The exact codes are community interpretations. gcd can appear without Consent Mode. Neither proves a correctly timed default."),
        el("p", null, [["Google · Consent Mode", "https://developers.google.com/tag-platform/security/concepts/consent-mode"], ["Google · Data sent", "https://support.google.com/google-ads/answer/13802165?hl=en"], ["Google · Tag Assistant", "https://developers.google.com/tag-platform/security/guides/consent-debugging"], ["Community · Code mapping", "https://www.simoahava.com/analytics/consent-mode-v2-google-tags/"]].map(([label, href]) => el("a", { href, target:"_blank", rel:"noopener noreferrer" }, label + " ↗ ")))),
      el("div", { class: "cr-devs" }, deviceCards),
      el("details", { class: "cr-rubric" },
        el("summary", null, "How the score works"),
        el("ul", null,
          choices && el("li", null, "Saved choices count only recognized preferences after reject, accept, withdrawal or analytics-only actions. Audience only matches analytics only. After refusal or withdrawal it requires a separate assessment and is excluded from both sides of the fraction."),
          changes && el("li", null, "Cookie checks cover first load, rejection, withdrawal and analytics-only actions with cookie observations. Analytics is allowed in the last case. Reads, retained cookies and ambiguous Matomo or Piwik PRO matches are excluded."),
          RUBRIC.map(([, w, label]) => el("li", null, label + ": " + w + " points per device.")),
          el("li", null, "One distinct configuration finding earns half points. Two or more earn none. Request attempts and storage snapshots alone never deduct points. Verify means evidence is inconclusive and the total is withheld."),
          el("li", null, "Unobserved checks reduce coverage. They are not failed checks."),
          el("li", null, "The total averages two complete device scores. Partial baselines compare coverage without a total."))),
      el("div", { class: "cr-row cr-scoretools" }, tools),
      compareMsg,
      compareOut,
    );
    function compareView(base, now) {
      const delta = (a, b) => (a == null || b == null ? "" : b - a > 0 ? " (+" + (b - a) + ")" : b - a < 0 ? " (" + (b - a) + ")" : " (no change)");
      const compareMetric = (name, id, before, after) => {
        if (!before && !after) return null;
        const result = before && after && before.actions === after.actions
          ? fraction(before) + " → " + fraction(after) + delta(before.count, after.count)
          : "Different actions or devices";
        return el("div", null, el("dt", null, name), el("dd", { id }, result));
      };
      const changes = [];
      now.devices.forEach((d, i) => {
        d.checks.forEach((c, j) => {
          const b = base.devices[i].checks[j];
          if (b.status !== c.status || b.points !== c.points)
            changes.push(d.name + " · " + RUBRIC[j][2] + ": " + STATUS[b.status] + " → " + STATUS[c.status] + delta(b.points, c.points));
        });
      });
      return [
        el("h5", null, "Before and after"),
        el("dl", { class: "cr-cmp" },
          compareMetric("Saved choices", "scan-compare-choices", base.choices, now.choices),
          compareMetric("Cookie changes", "scan-compare-cookies", base.cookies, now.cookies),
          el("div", null, el("dt", null, "Score"), el("dd", { id: "scan-compare-score" }, base.total == null || now.total == null || base.coverage < 100 || now.coverage < 100 ? "Incomplete" : pts(base.total) + " → " + pts(now.total) + delta(base.total, now.total))),
          el("div", null, el("dt", null, "Coverage"), el("dd", null, base.coverage + "% → " + now.coverage + "%" + delta(base.coverage, now.coverage))),
          now.devices.map((d, i) => el("div", null, el("dt", null, d.name), el("dd", null, base.devices[i].points == null || d.points == null || base.devices[i].coverage < 100 || d.coverage < 100 ? "Incomplete" : pts(base.devices[i].points) + " → " + pts(d.points) + delta(base.devices[i].points, d.points))))),
        changes.length ? el("ul", { class: "cr-cmpchanges" }, changes.map((t) => el("li", null, t))) : el("p", { class: "cr-sub" }, "No rubric check changed."),
      ];
    }
    const printHead = el("div", { class: "cr-printhead", "aria-hidden": "true" },
      el("img", { src: "mark.svg", alt: "", width: "28", height: "28" }),
      el("div", null, el("b", null, "ConsentUI · Technical consent report"),
        el("span", null, (sample ? "Synthetic sample · " : "") + String(data.origin).slice(0, 200) + " · " + new Date(data.created || Date.now()).toISOString().slice(0, 10))));

    // ---------- findings ----------
    const fixes = [];
    let n = 0;
    const findingItems = recs.map((r) => {
      const scn = r.scenario;
      const fix = r.level === "review" || r.level === "incomplete" ? fixFor(r, by, vendorPurpose) : null;
      const label = r.level === "review" ? "F" + ++n : null;
      let target;
      if (fix) {
        const key = JSON.stringify(fix);
        target = fixes.find(item => item.key === key);
        if (!target) {
          target = { ...fix, key, label, level: r.level, scenarios: [], fid: id + "-fix-" + fixes.length };
          fixes.push(target);
        } else if (label) target.label += ", " + label;
        if (scn && by[scn] && !target.scenarios.includes(scn)) target.scenarios.push(scn);
      }
      const actions = [];
      if (fix) actions.push(el("a", { class: "cr-btn cr-btn-pri", href: "#" + target.fid }, "See fix"));
      if (scn && by[scn]) {
        const b = el("button", { type: "button", class: "cr-btn" }, "Open scenario");
        b.addEventListener("click", () => select(scn, true));
        actions.push(b);
      }
      return el(
        "li",
        { class: r.level + " cr-finding" },
        el("span", { class: "pill" }, r.advisory ? "Verify" : LEVEL[r.level] || "Note"),
        label ? el("span", { class: "cr-n", "aria-hidden": "true" }, label) : null,
        el("span", { class: "cr-ftext" }, r.text),
        actions.length ? el("span", { class: "cr-row" }, actions) : null,
      );
    });
    const findings = el(
      "section",
      { class: "cr-sec", "aria-labelledby": id + "-h-find" },
      el("h4", { id: id + "-h-find" }, "Findings"),
      el("ul", { class: "findings cr-findings", id: "scan-recs" }, findingItems.length ? findingItems : el("li", { class: "info cr-finding" }, el("span", { class: "pill" }, "Note"), el("span", { class: "cr-ftext" }, "No recommendations."))),
    );

    // ---------- scenario matrix ----------
    const rows = el("div", { class: "cr-rows", role: "tablist", "aria-label": "Scenarios", "aria-orientation": "vertical" });
    const panels = el("div", { class: "scenarios cr-panels", id: "scan-scenarios" });
    const tabs = [];
    const groups = [
      ["desktop", "Desktop", "", ordered.filter((r) => !isPhone(r.scenario))],
      ["phone", "Phone", "390 × 844", ordered.filter((r) => isPhone(r.scenario))],
    ].filter((g) => g[3].length);
    const tabOrder = groups.flatMap((g) => g[3]);
    tabOrder.forEach((r, i) => {
      const [title] = NAMES[r.scenario] || [r.scenario];
      const group = groups.find((g) => g[3].includes(r));
      if (groups.length > 1 && group[3][0] === r) {
        rows.append(el("div", { class: "cr-mgroup", "aria-hidden": "true" }, el("span", null, group[1]), el("span", { class: "cr-mgroupsub" }, (group[2] ? group[2] + " · " : "") + group[3].length + (group[3].length === 1 ? " check" : " checks"))));
      }
      const deviceName = groups.length > 1 && !/^Phone\b/.test(title) ? el("span", { class: "cr-sr" }, group[1] + ", ") : null;
      const [state, stateLabel] = rowState(r);
      const tid = id + "-tab-" + i;
      const pid = id + "-panel-" + i;
      const a = analytics(r);
      const tab = el(
        "button",
        { type: "button", role: "tab", id: tid, class: "cr-mrow", "aria-controls": pid, "aria-selected": "false", tabindex: "-1", "data-key": r.scenario },
        el("span", { class: "cr-mname" }, deviceName, title),
        el("span", { class: "cr-mcell" }, el("span", { class: "cr-mlabel" }, "analytics_storage "), el("span", { class: a === "granted" ? "v-granted" : a === "denied" ? "v-denied" : "v-none" }, a)),
        el("span", { class: "cr-mcell" }, el("span", { class: "cr-mlabel" }, "Storage "), r.observed ? list(strings(r.storage)) : "—"),
        el("span", { class: "cr-state is-" + state }, stateLabel),
      );
      tab.addEventListener("click", () => select(r.scenario));
      tabs.push(tab);
      rows.append(tab);
      const card = typeof scenario === "function" ? scenario(r) : el("article", { class: "scenario", "data-scenario": r.scenario }, title);
      const diff = comparison(r, by, vendorPurpose);
      const hint = diff && card.querySelector(".hint");
      if (diff) hint ? hint.after(diff) : card.append(diff);
      const shotKey = r.scenario === "initial" ? "desktop" : r.scenario === "mobile" ? "mobile" : null;
      const panel = el("div", { role: "tabpanel", id: pid, class: "cr-panel", "aria-labelledby": tid, tabindex: "0", hidden: true }, card);
      if (shotKey && shotSrc(shotKey)) panel.append(shotFigure(shotKey, "cr-pshot"));
      const replay = replayTimeline(r, sample);
      if (replay) panel.append(replay);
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
    const phoneJourney = ["mobile-reject", "mobile-accept", "mobile-withdraw", "mobile-partial"].some(has);
    const partialRun = has("partial") || has("mobile-partial");
    const sub = [
      "Each choice is compared with the first visit on the same device. Withdrawal is compared with acceptance.",
      partialRun && "Check that the analytics-only choice leaves ad signals denied.",
      "Each choice runs in a separate visit, so content can vary.",
      has("mobile") && !phoneJourney && "The phone check covers the first visit only.",
    ].filter(Boolean).join(" ");
    const matrix = el(
      "section",
      { class: "cr-sec", "aria-labelledby": id + "-h-scn" },
      el("h4", { id: id + "-h-scn" }, "Before and after consent"),
      el("p", { class: "cr-sub" }, sub),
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
              for (const key of f.scenarios) {
                const b = el("button", { type: "button", class: "cr-btn cr-btn-ghost" }, f.scenarios.length === 1 ? "View scenario" : NAMES[key][0]);
                b.addEventListener("click", () => select(key, true));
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
      el("p", {class:"cr-sub"}, "Use these suggestions with your current banner or start a ConsentUI draft. Confirm each service and its purpose first."),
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

    const untested = [
      !partialRun && "partial choices",
      !results.some(r=>r.followUp?.observed && typeof r.followUp.persisted==="boolean") && "a return visit",
      !(has("withdraw") && (has("mobile-withdraw") || !has("mobile"))) && "withdrawal",
    ].filter(Boolean);
    const manual = el("section", { class: "cr-sec cr-manual" },
      el("h4", null, "What to verify by hand"),
      el("p", null, "This scan supports a CMP compliance review. It cannot certify legal compliance."),
      el("ul", null,
        el("li", null, "Compare the purposes and vendors shown in your notice with the services you actually use."),
        untested.length > 0 && el("li", null, "Test " + (untested.length > 1 ? untested.slice(0, -1).join(", ") + " and " + untested.at(-1) : untested[0]) + " on mobile and desktop in each market you serve."),
        partialRun && !data.deep && el("li", null, "This scan tried analytics only. Test other combinations, such as marketing without analytics, in your notice."),
        el("li", null, profile
          ? "The browser profile sets language, time zone and GPC only. Check notices that depend on IP location from a network in each market."
          : "This scan used default browser settings. Check language, GPC and IP-based notices from each market."),
        el("li", null, "Verify saved consent records and downstream behavior, including server-side tags and requests skipped by this scan.")));
    const aiSec = aiSection(id, ai, by, (key, scroll) => select(key, scroll), sample);
    const evSec = evidenceSection(id, by, vendorPurpose, (key, scroll) => select(key, scroll));
    // Same renderer for sample and live; the sample only adds this label and
    // drops the dashboard handoff and baseline file actions.
    const sampleNote = sample && el("p", { class: "cr-samplenote", id: "scan-sample-note", role: "note" },
      el("b", null, "Static sample report. "),
      "Follow the analytics cookie before consent and the advertising cookie that remains after withdrawal.");
    const diagnostics = window.renderConsentAudit9?.(data,ai);
    const sections = [[scoreSec,"Score"],[diagnostics,"Diagnostics"],[evSec,"Services"],[matrix,"Journeys"],[findings,"Findings"],[fixSec,"Fixes"],[aiSec,"AI guidance"],[shotSec,"Screenshots"],[sugSec,"Notice"]];
    const shortcuts = el("nav", { class:"cr-jump", "aria-label":"Report sections" });
    for (const [section, label] of sections) {
      if (!section) continue;
      section.id ||= "report-" + label.toLowerCase().replaceAll(" ", "-");
      section.tabIndex = -1;
      shortcuts.append(el("a", {href:"#"+section.id}, label));
    }
    const jump = el("select", { "aria-label":"Go to report section" }, el("option", {value:""}, "Jump to section…"));
    for (const a of shortcuts.querySelectorAll("a")) jump.add(new Option(a.textContent,a.hash.slice(1)));
    jump.onchange = () => {
      const section = document.getElementById(jump.value);
      jump.selectedIndex = 0;
      section?.focus({ preventScroll:true });
      section?.scrollIntoView({block:"start"});
    };
    shortcuts.append(jump);
    const wrap = el("div", { class: "cr" + (sample ? " cr-is-sample" : "") }, printHead, sampleNote, head, verdict, shortcuts, scoreSec, diagnostics, evSec, matrix, findings, fixSec, aiSec, shotSec, manual, sugSec, zoom.node);
    root.replaceChildren(wrap);
    if (tabOrder.length) {
      const first = tabOrder.find((r) => rowState(r)[0] === "review") || tabOrder[0];
      select(first.scenario);
    }
  }

  window.renderCheckerReport = render;
})();
