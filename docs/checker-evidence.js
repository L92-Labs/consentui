// ConsentUI checker evidence. Adds a "Consent evidence" section to a rendered
// checker report: per-scenario ordering of consent commands vs replay requests,
// cookie lifecycle, possible identifier field categories, and a guided manual
// comparison with Google Tag Assistant. Synchronous, no network, no storage, no
// inline styles or handlers (strict CSP). Every string goes through textContent.
// Call once after renderCheckerReport: window.renderCheckerEvidence({ root, data }).
(() => {
  const ORDER = ["initial", "reject", "accept", "withdraw", "partial", "mobile", "mobile-reject", "mobile-accept", "mobile-withdraw", "mobile-partial"];
  const NAMES = {
    initial: "Before any choice", reject: "After reject", accept: "After accept", withdraw: "After withdrawal", partial: "After analytics only",
    mobile: "Phone, first load", "mobile-reject": "Phone, after reject", "mobile-accept": "Phone, after accept",
    "mobile-withdraw": "Phone, after withdrawal", "mobile-partial": "Phone, analytics only",
  };
  // What the visitor did before the snapshot, phrased as a Tag Assistant step.
  const DO = {
    initial: "Load the page and make no choice.", reject: "Click Reject in the banner.", accept: "Click Accept in the banner.",
    withdraw: "Accept, reopen the preferences, then reject.", partial: "Accept analytics only and refuse other purposes.",
  };
  const RACTIONS = { load: "Navigation started", accept: "Accept clicked", reject: "Reject clicked", partial: "Analytics-only choice", reopen: "Preferences reopened", withdraw: "Consent withdrawn", reload: "Page reloaded" };
  const BASIS = { observed: "Observed", inferred: "Inferred", simulated: "Simulated" };
  // Fixed vocabularies from tools/check-contract.mjs (Observation.observations).
  const COMMANDS = { default: "Consent default", update: "Consent update", "google-default": "Consent default", "google-update": "Consent update", gpc: "Global Privacy Control" };
  const STORES = { cookie: "Cookie", localStorage: "localStorage", sessionStorage: "sessionStorage", indexedDB: "IndexedDB" };
  // jar-read: the page read document.cookie as a whole; tying it to one vendor is inferred.
  const STORAGE_ACTIONS = { created: "Created", renewed: "Renewed", deleted: "Deleted", retained: "Retained", read: "Read", "jar-read": "Read cookie jar" };
  const FIELDS = { user_id: "User ID (user_id)", uid: "User ID (uid)", email: "Email address", custom_dimension: "Custom dimension" };
  const SIGNALS = ["analytics_storage", "ad_storage", "ad_user_data", "ad_personalization"];
  const DOCS = [
    ["Google Tag Assistant", "https://tagassistant.google.com/"],
    ["Set up consent mode", "https://developers.google.com/tag-platform/security/guides/consent"],
    ["Troubleshoot consent mode", "https://developers.google.com/tag-platform/security/guides/consent-debugging"],
    ["Tag Assistant help", "https://support.google.com/tagassistant/"],
  ];
  // Replay clock rounds to 100 ms. The observation clock is exact but compares
  // resource-timing starts with command push times, so near values stay unsure.
  const CLOCKS = { replay: 100, timing: 50 };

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
  const str = (v, n = 80) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : "");
  const num = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
  const arr = (v) => (Array.isArray(v) ? v.slice(0, 200) : []);
  const ms = (t) => (t == null ? "time unknown" : t < 1000 ? "+" + Math.round(t) + " ms" : "+" + (t / 1000).toFixed(1) + " s");
  const phone = (k) => k === "mobile" || String(k).startsWith("mobile-");
  const stepOf = (k) => (phone(k) ? String(k).slice(7) || "initial" : k);
  const basisOf = (v, fallback) => (BASIS[v] ? v : fallback);
  const pill = (basis) => el("span", { class: "ce-basis ce-" + basis }, BASIS[basis]);

  // ---------- model ----------
  function modelOf(row) {
    const obs = row?.observations && typeof row.observations === "object" ? row.observations : null;
    const replay = row?.replay?.version === 1 && Array.isArray(row.replay.events) ? row.replay : null;
    const events = replay ? replay.events.slice(0, 500) : [];
    const timeline = [];
    // One clock per scenario: observation timings when present, else the replay.
    // The two never mix, and requests from both are never shown twice.
    const ownCommands = arr(obs?.commands).filter((c) => c && typeof c === "object" && ["default", "update", "request"].includes(c.kind));
    const clock = ownCommands.length ? "timing" : replay ? "replay" : null;
    if (clock === "timing")
      for (const c of ownCommands)
        timeline.push(c.kind === "request"
          ? { type: "request", t: num(c.ms), label: str(c.vendor) || "Recognized vendor", basis: "observed" }
          : { type: "command", t: num(c.ms), label: COMMANDS[c.kind], basis: "observed" });
    else
      for (const e of events) {
        if (!e || typeof e !== "object") continue;
        if (e.kind === "request") timeline.push({ type: "request", t: num(e.t), label: str(e.vendor) || "Recognized vendor", detail: e.outcome === "delivered" ? "delivered" : "attempted", basis: basisOf(e.basis, "observed") });
        else if (e.kind === "signal" && e.signal === "google-gcs") timeline.push({ type: "request", t: num(e.t), label: "Google request with gcs parameter", basis: basisOf(e.basis, "observed") });
        else if (e.kind === "signal" && COMMANDS[e.signal]) timeline.push({ type: "command", t: num(e.t), label: COMMANDS[e.signal], states: e.states, basis: basisOf(e.basis, "observed") });
        else if (e.kind === "action") timeline.push({ type: "action", t: num(e.t), label: RACTIONS[e.action] || "Simulated action", basis: "simulated" });
      }
    timeline.sort((a, b) => (a.t ?? Infinity) - (b.t ?? Infinity));
    const win = CLOCKS[clock] || 100;
    // Uncertainty: a command and a request inside one clock window, or an unknown time.
    for (const it of timeline) {
      if (it.type === "action") continue;
      it.unsure = it.t == null || timeline.some((o) => o !== it && o.type !== it.type && o.type !== "action" && o.t != null && it.t != null && Math.abs(o.t - it.t) < win);
    }
    const firstCmd = timeline.find((i) => i.type === "command" && i.t != null);
    const earlyGoogle = clock === "timing" && firstCmd?.label === COMMANDS.default
      ? timeline.filter(i => i.type === "request" && /google/i.test(i.label) && i.t != null && i.t + win <= firstCmd.t) : [];

    const life = new Map();
    const touch = (vendor, store, action, t, basis) => {
      const key = vendor + "\u0000" + store;
      const l = life.get(key) || { vendor, store, steps: [], basis, timed: t != null };
      if (t == null || !l.steps.some((s) => s.action === action && s.t === t)) l.steps.push({ action, t });
      if (basis === "observed") l.basis = "observed";
      life.set(key, l);
    };
    // Observation storage carries no times or store: keep the recorded order.
    for (const s of arr(obs?.storage)) {
      const vendor = str(s?.vendor);
      if (!vendor || !STORAGE_ACTIONS[s.action]) continue;
      touch(vendor, null, STORAGE_ACTIONS[s.action], null, "inferred");
    }
    if (!arr(obs?.storage).length)
      for (const e of events) {
        if (e?.kind !== "storage") continue;
        const basis = basisOf(e.basis, "inferred");
        for (const store of Object.keys(STORES)) {
          for (const v of arr(e.added?.[store])) if (str(v)) touch(str(v), store, "Set", num(e.t), basis);
          for (const v of arr(e.removed?.[store])) if (str(v)) touch(str(v), store, "Deleted", num(e.t), basis);
        }
      }
    for (const l of life.values()) if (l.timed) l.steps.sort((a, b) => (a.t ?? Infinity) - (b.t ?? Infinity));

    const fields = new Map();
    for (const f of arr(obs?.fields)) {
      const vendor = str(f?.vendor);
      if (!vendor) continue;
      const cat = FIELDS[f.kind];
      if (!cat) continue;
      const key = vendor + "\u0000" + cat;
      if (!fields.has(key)) fields.set(key, { vendor, cat, basis: "inferred" });
    }
    const has = timeline.some((i) => i.type !== "action") || life.size || fields.size;
    return { has, clock, win, timeline, earlyGoogle, firstCmd, life: [...life.values()], fields: [...fields.values()], truncated: Boolean(replay?.truncated), replay: Boolean(replay), obs: Boolean(obs) };
  }

  // ---------- views ----------
  function statesText(states) {
    if (!states || typeof states !== "object") return "";
    return SIGNALS.filter((k) => states[k] === "granted" || states[k] === "denied").map((k) => k + "=" + states[k]).join(", ");
  }
  function orderView(id, m) {
    const rows = m.timeline.map((it) =>
      el("li", { class: "ce-ev ce-" + it.type + (it.unsure ? " is-unsure" : "") },
        el("span", { class: "ce-t" }, ms(it.t)),
        el("span", { class: "ce-kind" }, it.type === "command" ? "Command" : it.type === "request" ? "Request" : "Action"),
        el("span", { class: "ce-what" }, it.label, it.detail && el("span", { class: "ce-dim" }, " · " + it.detail), statesText(it.states) && el("code", { class: "ce-states" }, statesText(it.states))),
        el("span", { class: "ce-tags" }, pill(it.basis), it.unsure && el("span", { class: "ce-unsure" }, "Order uncertain"))));
    const notes = [];
    if (!m.timeline.some((i) => i.type === "command"))
      notes.push("No consent command was captured. That does not prove none ran: it may have run before capture, inside a frame, or through a wrapper.");
    else if (m.earlyGoogle.length)
      notes.push("Possible early request: " + m.earlyGoogle.length + " Google request" + (m.earlyGoogle.length === 1 ? "" : "s") + " appear before the first consent command. Confirm in Tag Assistant before acting.");
    if (m.clock === "replay") notes.push("Clock: replay. Times are rounded to " + m.win + " ms. Consent settings are sampled later. Their timestamps cannot establish when the commands ran.");
    if (m.clock === "timing") notes.push("Clock: page timing. Request times are resource-timing starts and command times are when the command ran, so events under " + m.win + " ms apart may not be in true order.");
    if (m.truncated) notes.push("The replay was truncated. Later events are missing.");
    return el("section", { class: "ce-block", "aria-labelledby": id + "-order" },
      el("h5", { id: id + "-order" }, "Consent commands vs requests"),
      rows.length ? el("ol", { class: "ce-timeline" }, rows) : el("p", { class: "ce-empty" }, "No commands or requests recorded for this scenario."),
      notes.map((n) => el("p", { class: "ce-note" }, n)));
  }
  function lifeView(id, m) {
    const body = m.life.map((l) =>
      el("tr", null,
        el("th", { scope: "row" }, l.vendor),
        el("td", null, el("span", { class: "ce-steps" }, l.steps.flatMap((s, i) => [i ? el("span", { class: "ce-arrow", "aria-hidden": "true" }, l.timed ? "→" : "·") : null, el("span", null, s.t == null ? s.action : s.action + " " + ms(s.t))])),
          l.store && el("span", { class: "ce-dim" }, " · " + STORES[l.store]),
          l.timed && !l.steps.some((s) => s.action === "Deleted") && el("span", { class: "ce-dim" }, " · still present at last check")),
        el("td", null, pill(l.basis))));
    return el("section", { class: "ce-block", "aria-labelledby": id + "-life" },
      el("h5", { id: id + "-life" }, "Cookie and storage lifecycle"),
      body.length
        ? el("div", { class: "ce-scroll" }, el("table", { class: "ce-table" },
            el("caption", { class: "ce-sr" }, "Storage entries by vendor and lifecycle"),
            el("thead", null, el("tr", null, ["Vendor", "Lifecycle", "Basis"].map((h) => el("th", { scope: "col" }, h)))),
            el("tbody", null, body)))
        : el("p", { class: "ce-empty" }, "No storage changes recorded for this scenario."),
      el("p", { class: "ce-note" }, "Names are vendor matches, never values. Inferred rows come from storage checkpoints or from a read of the whole cookie jar, which does not show which cookie was used."),
      m.life.some((l) => !l.timed) && el("p", { class: "ce-note" }, "These are grouped observations. They do not establish the order of reads and writes. Current scans distinguish an expiry extension from a write attempt. Older reports may group the two."));
  }
  function fieldView(id, m) {
    if (!m.obs) return null;
    return el("section", { class: "ce-block", "aria-labelledby": id + "-fields" },
      el("h5", { id: id + "-fields" }, "Possible identifier fields"),
      m.fields.length
        ? el("ul", { class: "ce-fields" }, m.fields.map((f) => el("li", null, el("span", { class: "ce-cat" }, f.cat), el("span", { class: "ce-dim" }, f.vendor), pill(f.basis))))
        : el("p", { class: "ce-empty" }, "No identifier-like fields recorded."),
      el("p", { class: "ce-note" }, "Categories only, all possible. A field named like an identifier may not hold one, and a custom dimension may or may not carry personal data. Values were not stored."));
  }
  function guideView(id, key, row, m) {
    const step = stepOf(key);
    const expected = statesText({...row?.google?.default, ...row?.google?.update}) || statesText(m.timeline.filter((i) => i.type === "command" && statesText(i.states)).pop()?.states);
    const steps = [
      "Open Google Tag Assistant in a separate tab and connect it to this site" + (phone(key) ? " with a phone-sized window." : "."),
      DO[step] || "Repeat the same visitor action as this scenario.",
      expected ? "Open the Consent tab and compare the latest consent state with this report: " + expected + "." : "Open the Consent tab. This report captured no consent state, so note what Tag Assistant shows.",
      m.earlyGoogle.length ? "Check whether any Google tag fired before the consent default. This report marks it as possible, not confirmed." : "Check that Google tags fire after the consent default, not before.",
      "Compare the cookies Tag Assistant or your browser shows with the lifecycle above.",
    ];
    const status = el("p", { class: "ce-progress", role: "status", "aria-live": "polite" });
    const boxes = [];
    const update = () => { status.textContent = boxes.filter((b) => b.checked).length + " of " + boxes.length + " steps compared"; };
    const items = steps.map((s, i) => {
      const box = el("input", { type: "checkbox", id: id + "-g" + i });
      box.addEventListener("change", update);
      boxes.push(box);
      return el("li", null, box, el("label", { for: id + "-g" + i }, s));
    });
    update();
    return el("section", { class: "ce-block ce-guide", "aria-labelledby": id + "-guide" },
      el("h5", { id: id + "-guide" }, "Compare with Tag Assistant yourself"),
      el("p", { class: "ce-note" }, "An independent manual check. Nothing is uploaded, nothing is sent to Google from this page, and ticking a step does not verify the site."),
      el("ol", { class: "ce-check" }, items),
      status,
      el("p", { class: "ce-links" }, DOCS.map(([t, href]) => el("a", { href, target: "_blank", rel: "noopener noreferrer" }, t, el("span", { class: "ce-sr" }, " (opens in a new tab)")))));
  }

  function render({ root, data } = {}) {
    if (!root || !data || !Array.isArray(data.results)) return null;
    root.querySelector(".ce")?.remove();
    const rows = data.results.filter((r) => r && typeof r.scenario === "string" && r.observed);
    const keyed = [...ORDER.map((k) => rows.find((r) => r.scenario === k)).filter(Boolean), ...rows.filter((r) => !ORDER.includes(r.scenario))];
    const models = keyed.map((r) => [r, modelOf(r)]).filter(([, m]) => m.has);
    if (!models.length) return null;
    const id = "ce";
    const select = el("select", { id: id + "-scn", class: "ce-select" },
      models.map(([r], i) => el("option", { value: String(i) }, NAMES[r.scenario] || str(r.scenario, 40) || "Scenario " + (i + 1))));
    const panel = el("div", { class: "ce-panel", id: id + "-panel" });
    const show = () => {
      const i = Number(select.value) || 0;
      const [row, m] = models[i] || models[0];
      const pid = id + "-s" + i;
      panel.replaceChildren(...[orderView(pid, m), lifeView(pid, m), fieldView(pid, m), guideView(pid, row.scenario, row, m)].filter(Boolean));
    };
    select.addEventListener("change", show);
    const legend = el("dl", { class: "ce-legend" },
      el("div", null, el("dt", null, pill("observed")), el("dd", null, "Seen directly in the browser during the scan.")),
      el("div", null, el("dt", null, pill("inferred")), el("dd", null, "Derived from checkpoints or patterns. Treat as likely, not proven.")),
      el("div", null, el("dt", null, pill("simulated")), el("dd", null, "An action the scanner performed as the visitor.")));
    const toggle = el("button", {type:"button",class:"ce-toggle","aria-controls":"ce-details","aria-expanded":"false"}, "Consent evidence");
    const body = el("div", {id:"ce-details"}, el("div", {class:"ce-bar"}, el("label", {for:id+"-scn",id:id+"-scn-label",class:"ce-label"}, "Scenario"),select), legend, panel);
    const expand = (open) => {
      toggle.setAttribute("aria-expanded",String(open));
      body.hidden = !open;
    };
    expand(false);
    toggle.onclick = () => expand(body.hidden);
    const sec = el("section", { class: "cr-sec ce", id: "scan-observations", "aria-labelledby": id + "-h" },
      el("h4", {id:id+"-h"},toggle),
      el("p",{class:"cr-sub"},"Inspect request timing, cookie changes and possible identifier fields. Compare a choice with Tag Assistant."),
      body);
    sec.tabIndex = -1;
    const nav = root.querySelector(".cr-jump");
    const jump = nav?.querySelector("select");
    if (jump) {
      nav.querySelector('a[href="#scan-observations"]')?.remove();
      jump.querySelector('option[value="scan-observations"]')?.remove();
      const a = el("a",{href:"#scan-observations"},"Evidence");
      a.onclick = () => expand(true);
      (nav.querySelector('a[href="#report-findings"]') || jump).before(a);
      jump.add(new Option("Evidence",sec.id),jump.querySelector('option[value="report-findings"]'));
      sec.onfocus = () => expand(true);
    }
    show();
    const findings = root.querySelector("#scan-recs")?.closest(".cr-sec");
    if (findings) findings.before(sec);
    else (root.querySelector(".cr") || root).append(sec);
    return sec;
  }

  window.renderCheckerEvidence = render;
})();
