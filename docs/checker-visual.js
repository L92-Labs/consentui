/* Screenshot + timeline inspector: window.renderVisual11(root, data).
   Reads only what the scan stored: data.results[].replay / observations /
   storage / requests / evidence and data.screenshots. Nothing is inferred
   beyond what each event's own `basis` says. The screenshot is one static
   capture per device; it is never presented as a frame of later events. */
(() => {
  const BASIS = {
    observed: "Seen in the browser during the scan.",
    inferred: "Derived from storage names matched to known vendors.",
    simulated: "Action performed by the checker, not by a visitor.",
  };
  const LABEL = { initial: "First load", reject: "Reject", accept: "Accept", withdraw: "Withdraw", partial: "Partial choice" };
  const STORES = ["cookie", "localStorage", "sessionStorage", "indexedDB"];
  let uid = 0;

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "style") Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  }
  const arr = (v) => (Array.isArray(v) ? v : []);
  const str = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const secs = (ms) => (ms == null ? "—" : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);
  const isPhone = (s) => /^mobile(-|$)/.test(s);
  const base = (s) => (s === "mobile" ? "initial" : s.replace(/^mobile-/, ""));
  const label = (s) => LABEL[base(s)] || base(s);
  const gcsText = (g) => {
    const m = /^G1([01])([01])$/.exec(str(g));
    return m ? `ad_storage ${m[1] === "1" ? "granted" : "denied"}, analytics_storage ${m[2] === "1" ? "granted" : "denied"}` : "";
  };
  const shotSrc = (v) => {
    const s = str(v).trim();
    if (!s) return "";
    if (s.startsWith("data:image/")) return s;
    if (!/^[A-Za-z0-9+/=\s]+$/.test(s)) return "";
    return `data:image/${s.startsWith("iVBOR") ? "png" : "jpeg"};base64,${s}`;
  };
  const eventVendors = (e) => {
    if (e.vendor) return [str(e.vendor)];
    if (e.kind === "storage") return [...new Set(STORES.flatMap((k) => [...arr(e.stores?.[k]), ...arr(e.added?.[k]), ...arr(e.removed?.[k])]).map(str))];
    return [];
  };
  const eventTitle = (e) => {
    if (e.kind === "action") return `Action: ${str(e.action)}${e.applied === false ? " (not applied)" : ""}`;
    if (e.kind === "request") return `Request: ${str(e.vendor) || "unknown vendor"}${e.outcome ? ` · ${str(e.outcome)}` : ""}`;
    if (e.kind === "signal") return `Signal: ${str(e.signal)}${e.gcs ? ` ${str(e.gcs)}` : ""}`;
    if (e.kind === "storage") return `Storage checkpoint${e.checkpoint ? `: ${str(e.checkpoint)}` : ""}`;
    return str(e.kind) || "Event";
  };

  function renderVisual11(root, data) {
    if (!root) return null;
    root.replaceChildren();
    root.classList.add("v11");
    const id = `v11-${++uid}`;
    const rows = arr(data?.results).filter((r) => r && typeof r.scenario === "string");
    const shots = { desktop: shotSrc(data?.screenshots?.desktop), phone: shotSrc(data?.screenshots?.mobile) };
    const purposeOf = new Map(arr(data?.suggestions?.vendors).map((v) => [str(v?.name), str(v?.purpose)]));
    const purpose = (v) => purposeOf.get(v) || "unclassified";

    root.append(h("h3", { class: "v11-h", id: `${id}-h`, text: "Screenshot and timeline" }));
    root.setAttribute("aria-labelledby", `${id}-h`);
    if (!rows.length && !shots.desktop && !shots.phone) {
      root.append(h("p", { class: "v11-empty", text: "This scan stored no scenarios or screenshots, so there is nothing to replay." }));
      return { update() {} };
    }

    const devices = [["desktop", "Desktop"], ["phone", "Phone"], ["compare", "Compare"]].filter(([d]) => d === "compare" ? rows.some((r) => isPhone(r.scenario)) && rows.some((r) => !isPhone(r.scenario)) : d === "desktop" ? rows.some((r) => !isPhone(r.scenario)) || shots.desktop : rows.some((r) => isPhone(r.scenario)) || shots.phone);
    const state = { device: devices[0]?.[0] || "desktop", scenario: "", vendor: "", purpose: "", i: 0 };
    const rowsFor = (d) => rows.filter((r) => (d === "phone" ? isPhone(r.scenario) : !isPhone(r.scenario)));
    const current = () => rows.find((r) => r.scenario === state.scenario);
    const pickScenario = () => {
      const list = rowsFor(state.device === "phone" ? "phone" : "desktop");
      const want = state.scenario && list.find((r) => base(r.scenario) === base(state.scenario));
      state.scenario = (want || list[0])?.scenario || "";
    };

    // Controls (persistent so focus survives re-render)
    const devGroup = h("div", { class: "v11-seg", role: "group", "aria-label": "Device" },
      devices.map(([d, text]) => h("button", { type: "button", class: "v11-segbtn", "data-device": d, "aria-pressed": "false", text, onclick: () => { state.device = d; pickScenario(); state.i = 0; render(); } })));
    const scenSel = h("select", { id: `${id}-scen`, onchange: (e) => { state.scenario = e.target.value; state.i = 0; render(); } });
    const vendSel = h("select", { id: `${id}-vend`, onchange: (e) => { state.vendor = e.target.value; render(); } });
    const purpSel = h("select", { id: `${id}-purp`, onchange: (e) => { state.purpose = e.target.value; render(); } });
    const field = (lab, sel) => { sel.setAttribute("aria-labelledby", `${sel.id}-l`); return h("label", { class: "v11-field", for: sel.id }, h("span", { id: `${sel.id}-l`, text: lab }), sel); };
    root.append(h("div", { class: "v11-bar" }, devGroup, field("Scenario", scenSel), field("Vendor", vendSel), field("Purpose", purpSel)));
    const live = h("p", { class: "v11-sr", "aria-live": "polite" });
    const out = h("div", { class: "v11-out" });
    root.append(live, out);

    const fill = (sel, opts, value) => {
      sel.replaceChildren(...opts.map(([v, t]) => h("option", { value: v, text: t })));
      sel.value = opts.some(([v]) => v === value) ? value : opts[0]?.[0] ?? "";
      return sel.value;
    };
    const vendorOk = (v) => (!state.vendor || v === state.vendor) && (!state.purpose || purpose(v) === state.purpose);
    const vendorsOf = (row) => [...new Set([
      ...arr(row?.requests).map(str), ...arr(row?.observations?.timing?.requests).map((q) => str(q?.vendor)),
      ...arr(row?.observations?.lifecycle).map((l) => str(l?.vendor)), ...arr(row?.replay?.events).flatMap(eventVendors),
    ].filter(Boolean))].sort();

    function render() {
      pickScenario();
      for (const b of devGroup.children) b.setAttribute("aria-pressed", String(b.dataset.device === state.device));
      const scenList = rowsFor(state.device === "phone" ? "phone" : "desktop");
      fill(scenSel, scenList.map((r) => [r.scenario, label(r.scenario) + (r.observed === false ? " (not observed)" : "")]), state.scenario);
      scenSel.disabled = !scenList.length;
      const row = current();
      const pair = state.device === "compare" ? rows.find((r) => isPhone(r.scenario) && base(r.scenario) === base(state.scenario)) : null;
      const vendors = [...new Set([...vendorsOf(row), ...vendorsOf(pair)])].sort();
      state.vendor = fill(vendSel, [["", `All vendors (${vendors.length})`], ...vendors.map((v) => [v, v])], state.vendor);
      const purposes = [...new Set(vendors.map(purpose))].sort();
      state.purpose = fill(purpSel, [["", "All purposes"], ...purposes.map((p) => [p, p])], state.purpose);

      out.replaceChildren();
      if (state.device === "compare") out.append(compare(row, pair));
      else out.append(stage(row, shots[state.device], state.device === "phone" ? "Phone" : "Desktop"));
      out.append(waterfall(row, pair), transitions());
      live.textContent = `${state.device === "compare" ? "Comparing desktop and phone" : state.device === "phone" ? "Phone" : "Desktop"}, ${row ? label(row.scenario) : "no scenario"}${state.vendor ? `, vendor ${state.vendor}` : ""}${state.purpose ? `, purpose ${state.purpose}` : ""}.`;
    }

    function shot(src, device, row) {
      const fig = h("figure", { class: `v11-shot v11-shot-${device.toLowerCase()}` });
      if (src) fig.append(h("img", { src, alt: `${device} screenshot captured during the scan`, loading: "lazy", decoding: "async" }));
      else fig.append(h("div", { class: "v11-noshot", text: `No ${device.toLowerCase()} screenshot was stored for this scan.` }));
      const later = row && base(row.scenario) !== "initial";
      fig.append(h("figcaption", {},
        h("span", { class: "v11-tag", text: "Static capture" }),
        later ? ` One image per device from the scan. It does not show the page after “${label(row.scenario)}”; the events on the right happened in a separate run.`
          : " One image per device from the scan. It does not change as you move through the timeline."));
      return fig;
    }

    function stage(row, src, device) {
      const wrap = h("section", { class: "v11-stage", "aria-label": `${device} screenshot and timeline` }, shot(src, device, row));
      if (!row) return wrap.append(h("p", { class: "v11-empty", text: `No ${device.toLowerCase()} scenarios were recorded.` })), wrap;
      wrap.append(timeline(row));
      return wrap;
    }

    function stateAt(events, i) {
      const s = { action: null, gcs: null, stores: null, requests: 0 };
      events.slice(0, i + 1).forEach((e) => {
        if (e.kind === "action") s.action = e;
        if (e.kind === "signal" && e.gcs) s.gcs = e;
        if (e.kind === "storage") s.stores = e;
        if (e.kind === "request") s.requests++;
      });
      return s;
    }

    function timeline(row) {
      const replay = row.replay && typeof row.replay === "object" ? row.replay : null;
      const all = arr(replay?.events).filter((e) => e && typeof e === "object").map((e, n) => ({ e, n })).sort((a, b) => (num(a.e.t) ?? 0) - (num(b.e.t) ?? 0) || a.n - b.n).map((x) => x.e);
      const box = h("div", { class: "v11-tl" });
      const simulated = replay?.mode === "simulation";
      box.append(h("p", { class: "v11-note" },
        replay ? `${all.length} replay event${all.length === 1 ? "" : "s"}${simulated ? " · playback positions are spaced for reading, not measured latency (see the waterfall for measured times)" : replay.clock ? ` · clock ${str(replay.clock)}` : ""}${replay.truncated ? " · truncated by the scanner" : ""}.`
          : "No replay was recorded for this scenario."));
      if (row.observed === false) box.append(h("p", { class: "v11-warn", text: `Scenario not observed${row.reason ? `: ${str(row.reason)}` : ""}.` }));
      if (!all.length) return box;
      state.i = Math.min(state.i, all.length - 1);
      const sel = all[state.i];
      const st = stateAt(all, state.i);
      const range = h("input", { type: "range", min: 0, max: all.length - 1, value: state.i, class: "v11-range", "aria-label": "Timeline position", "aria-valuetext": `Event ${state.i + 1} of ${all.length}: ${eventTitle(sel)}`,
        oninput: (ev) => { state.i = Number(ev.target.value); render(); out.querySelector(".v11-range")?.focus(); } });
      box.append(range);
      const shown = (e) => !state.vendor && !state.purpose ? true : eventVendors(e).some(vendorOk);
      const list = h("ol", { class: "v11-events" });
      all.forEach((e, i) => {
        const dim = !shown(e);
        list.append(h("li", { class: `v11-ev v11-k-${str(e.kind).replace(/[^a-z]/gi, "")}${dim ? " v11-dim" : ""}` },
          h("button", { type: "button", "aria-current": i === state.i ? "step" : null, "data-i": i, onclick: () => { state.i = i; render(); out.querySelector(`.v11-events [data-i="${i}"]`)?.focus(); } },
            h("span", { class: "v11-t", text: secs(num(e.t)) }), h("span", { class: "v11-et", text: eventTitle(e) }), e.basis ? h("span", { class: `v11-basis v11-b-${str(e.basis).replace(/[^a-z]/gi, "")}`, text: str(e.basis) }) : null)));
      });
      box.append(list);
      // State at the selected position + drill-down
      const stores = st.stores;
      box.append(h("div", { class: "v11-now", role: "region", "aria-label": "Consent state at selected event" },
        h("h4", { text: `At ${secs(num(sel.t))}` }),
        h("dl", {},
          h("dt", { text: "Last action" }), h("dd", { text: st.action ? `${str(st.action.action)}${st.action.applied === false ? " (not applied)" : ""}` : "None yet" }),
          h("dt", { text: "Google consent signal" }), h("dd", { text: st.gcs ? `${str(st.gcs.gcs)}${gcsText(st.gcs.gcs) ? ` (${gcsText(st.gcs.gcs)})` : ""}` : "None seen yet" }),
          h("dt", { text: "Requests so far" }), h("dd", { text: String(st.requests) }),
          h("dt", { text: "Stored vendors" }), h("dd", {}, stores ? STORES.filter((k) => arr(stores.stores?.[k]).length || num(stores.unrecognized?.[k])).map((k) => h("span", { class: "v11-store" }, `${k}: ${arr(stores.stores?.[k]).map(str).join(", ") || "none recognized"}${num(stores.unrecognized?.[k]) ? ` (+${stores.unrecognized[k]} unrecognized)` : ""}`)) : "No checkpoint yet")),
        drill(sel)));
      return box;
    }

    function drill(e) {
      const d = h("details", { class: "v11-drill" }, h("summary", { text: "Evidence for this event" }));
      const dl = h("dl", {});
      for (const [k, v] of Object.entries(e)) {
        if (v == null || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length)) continue;
        const text = typeof v !== "object" ? str(v) : Array.isArray(v) ? v.map(str).join(", ") || "none"
          : Object.entries(v).map(([a, b]) => `${a}: ${Array.isArray(b) ? b.map(str).join(", ") || "none" : str(b)}`).join(" · ");
        dl.append(h("dt", { text: k }), h("dd", { text }));
      }
      d.append(dl);
      if (BASIS[e.basis]) d.append(h("p", { class: "v11-note", text: BASIS[e.basis] }));
      return d;
    }

    function waterfall(row, pair) {
      const sec = h("section", { class: "v11-wf", "aria-labelledby": `${id}-wf` }, h("h4", { id: `${id}-wf`, text: "Request waterfall" }));
      const sets = [row, pair].filter(Boolean);
      if (!sets.length) return sec.append(h("p", { class: "v11-empty", text: "No scenario selected." })), sec;
      for (const r of sets) {
        const t = r.observations?.timing || {};
        const reqs = arr(t.requests).filter((q) => q && num(q.ms) != null).map((q) => ({ vendor: str(q.vendor) || "Unknown", ms: q.ms }));
        const end = Math.max(num(t.elapsedMs) || 0, num(t.actionEndMs) || 0, ...reqs.map((q) => q.ms), 1);
        const groups = new Map();
        reqs.filter((q) => vendorOk(q.vendor)).forEach((q) => groups.set(q.vendor, [...(groups.get(q.vendor) || []), q.ms]));
        const block = h("div", { class: "v11-wfset" }, sets.length > 1 ? h("h5", { text: isPhone(r.scenario) ? "Phone" : "Desktop" }) : null);
        const hidden = reqs.length - [...groups.values()].flat().length;
        block.append(h("p", { class: "v11-note", text: reqs.length ? `${reqs.length} timed request${reqs.length === 1 ? "" : "s"} over ${secs(num(t.elapsedMs))} measured in “${label(r.scenario)}”${hidden ? ` · ${hidden} hidden by filters` : ""}.` : `No timed requests were measured in “${label(r.scenario)}”.${arr(r.requests).length ? ` Vendors listed without timing: ${arr(r.requests).map(str).join(", ")}.` : ""}` }));
        if (groups.size) {
          const pct = (ms) => `${Math.min(100, Math.max(0, (ms / end) * 100)).toFixed(2)}%`;
          const as = num(t.actionStartMs), ae = num(t.actionEndMs);
          const list = h("ul", { class: "v11-lanes" });
          for (const [v, ms] of [...groups].sort((a, b) => Math.min(...a[1]) - Math.min(...b[1]))) {
            const lo = Math.min(...ms), hi = Math.max(...ms);
            const track = h("span", { class: "v11-track", "aria-hidden": "true" });
            if (as != null && ae != null) track.append(h("span", { class: "v11-band", style: {left:pct(as),width:`calc(${pct(ae)} - ${pct(as)})`} }));
            ms.forEach((m) => track.append(h("span", { class: "v11-tick", style: {left:pct(m)} })));
            list.append(h("li", {}, h("span", { class: "v11-lv" }, h("strong", { text: v }), h("small", { text: purpose(v) })), track,
              h("span", { class: "v11-lt", text: `${ms.length}× · ${lo === hi ? secs(lo) : `${secs(lo)}–${secs(hi)}`}` })));
          }
          block.append(list, h("p", { class: "v11-axis", "aria-hidden": "true" }, h("span", { text: "0" }), h("span", { text: secs(end) })));
          if (as != null && ae != null) block.append(h("p", { class: "v11-note" }, h("span", { class: "v11-key", "aria-hidden": "true" }), ` Shaded: checker action ${secs(as)}–${secs(ae)}.`));
        }
        block.append(lifecycle(r));
        sec.append(block);
      }
      return sec;
    }

    function lifecycle(r) {
      const items = arr(r.observations?.lifecycle).filter((l) => l && vendorOk(str(l.vendor) || "Unknown"));
      const d = h("details", { class: "v11-drill" }, h("summary", { text: `Storage lifecycle (${items.length})` }));
      if (!items.length) return d.append(h("p", { class: "v11-note", text: "No storage lifecycle entries match." })), d;
      const tbody = h("tbody", {}, items.map((l) => h("tr", {}, h("td", { text: str(l.vendor) || "Unknown" }), h("td", { text: str(l.store) || "—" }), h("td", { text: str(l.action) }), h("td", { text: num(l.ms) != null ? secs(l.ms) : "—" }), h("td", { text: str(l.writer) || "—" }))));
      d.append(h("div", { class: "v11-scroll", tabindex: "0", role: "region", "aria-label": "Storage lifecycle table" },
        h("table", {}, h("thead", {}, h("tr", {}, ["Vendor", "Store", "Action", "Time", "Writer"].map((c) => h("th", { scope: "col", text: c })))), tbody)));
      const ev = r.evidence;
      if (ev && typeof ev === "object") d.append(h("p", { class: "v11-note", text: `Scanner evidence: ${num(ev.unknownHosts) ?? 0} unknown host${ev.unknownHosts === 1 ? "" : "s"}, ${arr(ev.firstParty).length} first-party writer${arr(ev.firstParty).length === 1 ? "" : "s"}, ${arr(ev.commands).length} consent command${arr(ev.commands).length === 1 ? "" : "s"}${ev.truncated ? ", truncated" : ""}.` }));
      return d;
    }

    function compare(row, pair) {
      const g = h("section", { class: "v11-cmp", "aria-label": "Desktop and phone comparison" });
      g.append(shot(shots.desktop, "Desktop", row), shot(shots.phone, "Phone", pair));
      const sum = (r) => {
        if (!r) return null;
        const ev = arr(r.replay?.events);
        const gcs = ev.filter((e) => e?.kind === "signal" && e.gcs).map((e) => str(e.gcs));
        const cp = ev.filter((e) => e?.kind === "storage").pop();
        return [arr(r.requests).length, arr(r.observations?.timing?.requests).length, secs(num(r.observations?.timing?.elapsedMs)), gcs.join(", ") || "none", cp ? STORES.reduce((n, k) => n + arr(cp.stores?.[k]).length, 0) : "—", r.observed === false ? "no" : "yes"];
      };
      const a = sum(row), b = sum(pair);
      const heads = ["Vendors requested", "Timed requests", "Measured duration", "Google consent signal", "Recognized vendor stores", "Observed"];
      g.append(h("div", { class: "v11-scroll", tabindex: "0", role: "region", "aria-label": "Comparison table" }, h("table", { class: "v11-cmpt" },
        h("caption", { text: `“${row ? label(row.scenario) : "—"}” on each device` }),
        h("thead", {}, h("tr", {}, h("th", { scope: "col", text: "Measure" }), h("th", { scope: "col", text: "Desktop" }), h("th", { scope: "col", text: "Phone" }))),
        h("tbody", {}, heads.map((t, i) => { const x = a?.[i] ?? "—", y = b?.[i] ?? "—"; return h("tr", { class: String(x) !== String(y) ? "v11-diff" : null }, h("th", { scope: "row", text: t }), h("td", { text: String(x) }), h("td", { text: String(y) })); })))));
      g.append(h("p", { class: "v11-note", text: "Highlighted rows differ between devices. Choose Desktop or Phone to step through each timeline." }));
      return g;
    }

    function transitions() {
      const list = rowsFor(state.device === "phone" ? "phone" : "desktop");
      const sec = h("section", { class: "v11-tr", "aria-labelledby": `${id}-tr` }, h("h4", { id: `${id}-tr`, text: "Consent state by scenario" }));
      if (!list.length) return sec;
      const tbody = h("tbody", {});
      for (const r of list) {
        const ev = arr(r.replay?.events);
        const act = ev.find((e) => e?.kind === "action");
        const gcs = ev.filter((e) => e?.kind === "signal" && e.gcs).map((e) => str(e.gcs));
        const cps = ev.filter((e) => e?.kind === "storage");
        const added = [...new Set(cps.flatMap((c) => STORES.flatMap((k) => arr(c.added?.[k]).map(str))))].filter(vendorOk);
        const removed = [...new Set(cps.flatMap((c) => STORES.flatMap((k) => arr(c.removed?.[k]).map(str))))].filter(vendorOk);
        const req = arr(r.requests).map(str).filter(vendorOk);
        tbody.append(h("tr", { class: r.scenario === state.scenario ? "v11-sel" : null },
          h("th", { scope: "row" }, h("button", { type: "button", class: "v11-link", text: label(r.scenario), onclick: () => { state.scenario = r.scenario; state.i = 0; render(); scenSel.focus(); } })),
          h("td", { text: act ? str(act.action) : "—" }), h("td", { text: gcs.filter((g, i) => g !== gcs[i - 1]).join(" → ") || "none" }),
          h("td", { text: added.join(", ") || "none" }), h("td", { text: removed.join(", ") || "none" }), h("td", { text: req.join(", ") || "none" }),
          h("td", { text: r.followUp && typeof r.followUp === "object" ? `${str(r.followUp.kind) || "follow-up"}${r.followUp.persisted === true ? " · persisted: yes" : r.followUp.persisted === false ? " · persisted: no" : ""}` : "—" })));
      }
      sec.append(h("div", { class: "v11-scroll", tabindex: "0", role: "region", "aria-label": "Consent state table" }, h("table", {},
        h("thead", {}, h("tr", {}, ["Scenario", "Action", "Consent signal", "Storage added", "Storage removed", "Vendors requested", "Follow-up"].map((c) => h("th", { scope: "col", text: c })))), tbody)));
      return sec;
    }

    render();
    return { update: render, state };
  }

  window.renderVisual11 = renderVisual11;
})();
