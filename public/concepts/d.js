(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const VIEWS = ["home", "onboarding", "builder", "checker", "agency", "reporting"];
  const TITLES = { home: "Home", onboarding: "Onboarding", builder: "Builder", checker: "Checker", agency: "Agency", reporting: "Reporting" };
  const KEY = "consentui-concept-d-theme";
  const NS = "http://www.w3.org/2000/svg";

  // toasts
  function toast(msg) {
    const box = $("#toasts"), li = document.createElement("li");
    li.textContent = msg; box.append(li);
    while (box.children.length > 3) box.firstElementChild.remove();
    setTimeout(() => { li.classList.add("out"); li.addEventListener("animationend", () => li.remove(), { once: true }); }, 2600);
  }

  // theme
  const setTheme = (t) => {
    root.dataset.theme = t;
    $$("[data-theme-set]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.themeSet === t)));
    try { localStorage.setItem(KEY, t); } catch (_) {}
  };
  let saved = null; try { saved = localStorage.getItem(KEY); } catch (_) {}
  setTheme(saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  $$("[data-theme-set]").forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.themeSet)));
  $("#themebtn").addEventListener("click", () => setTheme(root.dataset.theme === "dark" ? "light" : "dark"));

  // sidebar (mobile)
  const side = $("#side"), scrim = $("#scrim");
  const setSide = (open) => { side.classList.toggle("open", open); $("#sidebtn").setAttribute("aria-expanded", String(open)); if (!$("#cmdk").hidden) return; scrim.hidden = !open; };
  $("#sidebtn").addEventListener("click", () => setSide(!side.classList.contains("open")));
  scrim.addEventListener("click", () => { setSide(false); closeK(); });

  // segmented controls
  function seg(el, onPick) {
    const btns = $$("button", el);
    const pick = (b, silent) => {
      btns.forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      el.dataset.i = String(btns.indexOf(b));
      if (!silent) onPick(b);
    };
    btns.forEach((b) => b.addEventListener("click", () => pick(b)));
    el.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const i = btns.findIndex((x) => x.getAttribute("aria-checked") === "true");
      const n = btns[(i + (e.key === "ArrowRight" ? 1 : btns.length - 1)) % btns.length];
      n.focus(); pick(n); e.preventDefault();
    });
    pick(btns.find((x) => x.getAttribute("aria-checked") === "true") || btns[0], true);
  }

  // routing
  const inits = {};
  function show(name) {
    if (!VIEWS.includes(name)) name = "home";
    $$(".view").forEach((v) => { v.hidden = v.dataset.view !== name; });
    $$(".snav a").forEach((a) => { if (a.dataset.go === name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    $(".snav").dataset.i = String(VIEWS.indexOf(name));
    $("#crumb").textContent = TITLES[name];
    document.title = `${TITLES[name]} — ConsentUI Concept D`;
    setSide(false);
    window.scrollTo(0, 0);
    if (inits[name]) inits[name]();
  }
  addEventListener("hashchange", () => show(location.hash.slice(1)));
  const go = (n) => { if (location.hash.slice(1) === n) show(n); else location.hash = n; };

  // command menu
  const CMDS = [
    ...VIEWS.map((v) => ({ label: "Go to " + TITLES[v], hint: v === "checker" ? "C" : "", run: () => go(v) })),
    { label: "Toggle theme", hint: "T", run: () => setTheme(root.dataset.theme === "dark" ? "light" : "dark") },
    { label: "Run sample check", hint: "", run: () => { go("checker"); setTimeout(() => $("#dscan").requestSubmit(), 120); } }
  ];
  let kSel = 0, kItems = [], lastFocus = null;
  const kList = $("#klist"), kq = $("#kq");
  function renderK() {
    const q = kq.value.trim().toLowerCase();
    kItems = CMDS.filter((c) => c.label.toLowerCase().includes(q));
    kSel = Math.min(kSel, Math.max(0, kItems.length - 1));
    kList.replaceChildren(...kItems.map((c, i) => {
      const li = document.createElement("li"); li.setAttribute("role", "option"); li.id = "k" + i;
      li.setAttribute("aria-selected", String(i === kSel));
      li.textContent = c.label;
      if (c.hint) { const s = document.createElement("small"); s.textContent = c.hint; li.append(s); }
      li.addEventListener("pointermove", () => { if (kSel !== i) { kSel = i; renderK(); } });
      li.addEventListener("click", () => { closeK(); c.run(); });
      return li;
    }));
    kq.setAttribute("aria-activedescendant", kItems.length ? "k" + kSel : "");
  }
  function openK() { lastFocus = document.activeElement; $("#cmdk").hidden = false; scrim.hidden = false; kq.value = ""; kSel = 0; renderK(); kq.focus(); }
  function closeK() { if ($("#cmdk").hidden) return; $("#cmdk").hidden = true; scrim.hidden = !side.classList.contains("open"); if (lastFocus) lastFocus.focus(); }
  if (/Mac|iPhone|iPad/.test(navigator.platform)) $("#openk kbd").textContent = "Cmd K";
  $("#openk").addEventListener("click", openK);
  kq.addEventListener("input", () => { kSel = 0; renderK(); });
  kq.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { kSel = (kSel + 1) % Math.max(1, kItems.length); renderK(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { kSel = (kSel - 1 + kItems.length) % Math.max(1, kItems.length); renderK(); e.preventDefault(); }
    else if (e.key === "Enter" && kItems[kSel]) { const c = kItems[kSel]; closeK(); c.run(); }
  });
  addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#cmdk").hidden ? openK() : closeK(); return; }
    if (e.key === "Escape") { closeK(); setSide(false); return; }
    const typing = /INPUT|TEXTAREA/.test(document.activeElement.tagName);
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "c") go("checker");
    if (e.key === "t") setTheme(root.dataset.theme === "dark" ? "light" : "dark");
  });

  // home demo
  $$("#homecb [data-choice]").forEach((b) => b.addEventListener("click", () => {
    $("#homecb").classList.add("out"); $("#replay").hidden = false;
    toast(`${b.dataset.choice} · stored locally for this demo`);
  }));
  $("#replay").addEventListener("click", () => { $("#replay").hidden = true; const c = $("#homecb"); c.classList.remove("out"); });

  // onboarding
  let o = 0; const panes = $$(".opane");
  const renderO = (dir) => {
    panes.forEach((p, i) => { p.hidden = i !== o; p.classList.toggle("back", dir < 0); });
    $(".progress").className = "progress" + (o ? " p" + o : "");
    $("#okick").textContent = `Step ${o + 1} of 3`;
    $("#oback").disabled = o === 0;
    $("#onext").textContent = o === 2 ? "Open builder" : "Continue";
    $("#odone").textContent = $("#osite").value.trim() || "your-site.example";
  };
  $("#onext").addEventListener("click", () => { if (o === 2) { go("builder"); toast("Draft created for sample site"); return; } o++; renderO(1); });
  $("#oback").addEventListener("click", () => { o = Math.max(0, o - 1); renderO(-1); });
  $$(".opt").forEach((b) => b.addEventListener("click", () => b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"))));

  // builder
  const pcb = $("#pcb"), dev = $("#device");
  const COPY = {
    plain: ["Cookies, briefly.", "We measure visits only if you say yes."],
    warm: ["Hi there 👋", "Mind if we count your visit? It helps us improve. Totally your call."],
    formal: ["Your privacy choices", "With your consent we use analytics cookies to measure usage. You may withdraw at any time."]
  };
  const nudge = () => { pcb.classList.remove("swap"); void pcb.offsetWidth; pcb.classList.add("swap"); };
  seg($("#devseg"), (b) => { dev.className = "device dev-" + b.dataset.dev; });
  seg($("#posseg"), (b) => { pcb.classList.remove("pos-bottom", "pos-corner", "pos-center"); pcb.classList.add("pos-" + b.dataset.pos); });
  seg($("#toneseg"), (b) => {
    const [h, t] = COPY[b.dataset.tone]; const p = $("#pcopy"); const s = document.createElement("strong");
    s.textContent = h; p.replaceChildren(s, document.createTextNode(" " + t)); nudge();
  });
  $("#dshadow").addEventListener("change", (e) => pcb.classList.toggle("shadow", e.target.checked));
  $("#dblur").addEventListener("change", (e) => pcb.classList.toggle("blur", e.target.checked));
  $("#publish").addEventListener("click", (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = "Publishing…";
    setTimeout(() => { b.disabled = false; b.textContent = "Publish draft"; toast("Draft v12 published to sample site"); }, 700);
  });

  // checker
  const CHECKS = [
    ["ok", "Banner renders before scripts", "First paint 180 ms", "0.18s"],
    ["ok", "Reject is as easy as accept", "Same size, same level", "0.21s"],
    ["bad", "Analytics beacon before consent", "metrics.sample-analytics.example", "0.34s"],
    ["warn", "Cookie lifetime 400 days", "Guideline suggests ≤ 13 months", "0.52s"],
    ["ok", "Choice persists on reload", "Stored first-party", "0.88s"],
    ["ok", "Global Privacy Control honoured", "Sec-GPC: 1 respected", "1.02s"]
  ];
  $("#dscan").addEventListener("submit", (e) => {
    e.preventDefault();
    const btn = $("#dscanbtn"), list = $("#checks"), ring = $("#ringfg");
    $("#scanout").hidden = false; ring.classList.remove("s72"); $("#score").textContent = "0";
    btn.disabled = true; btn.textContent = "Checking…";
    list.replaceChildren(...CHECKS.map((c, i) => {
      const li = document.createElement("li"); li.className = "dl-" + Math.min(7, i);
      const st = document.createElement("span"); st.className = "st st-run";
      const t = document.createElement("div"); const b = document.createElement("b"); b.textContent = c[1]; const s = document.createElement("small"); s.textContent = "Waiting…"; t.append(b, s);
      const code = document.createElement("code"); code.textContent = "—";
      li.append(st, t, code); return li;
    }));
    CHECKS.forEach((c, i) => setTimeout(() => {
      const li = list.children[i]; li.querySelector(".st").className = "st st-" + c[0];
      li.querySelector("small").textContent = c[2]; li.querySelector("code").textContent = c[3];
      if (i === CHECKS.length - 1) {
        requestAnimationFrame(() => ring.classList.add("s72"));
        const t0 = performance.now();
        const tick = (t) => { const p = Math.min(1, (t - t0) / 1100); $("#score").textContent = String(Math.round(72 * (1 - Math.pow(1 - p, 4)))); if (p < 1) requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
        btn.disabled = false; btn.textContent = "Run again";
        toast(`Sample check finished for ${$("#durl").value || "site"}`);
      }
    }, 320 * (i + 1)));
  });

  // agency
  const CL = [
    ["Cedar & Sage", "3 sites · Retail", 66, "ok", "Clean", [5, 6, 6, 7, 6, 8, 7]],
    ["Oakline Studio", "1 site · Portfolio", 48, "bad", "1 leak", [6, 5, 5, 4, 5, 4, 3]],
    ["Brightwater Health", "9 sites · Clinics", 71, "ok", "Clean", [6, 7, 7, 7, 8, 8, 8]],
    ["Fernhill Records", "2 sites · Music", 57, "warn", "Drift", [7, 6, 7, 5, 6, 5, 6]],
    ["Marlow Freight", "4 sites · Logistics", 62, "ok", "Clean", [5, 5, 6, 6, 6, 7, 6]],
    ["Juniper Schools", "12 sites · Education", 52, "warn", "Drift", [6, 6, 5, 6, 5, 5, 4]],
    ["Tidepool Games", "2 sites · Gaming", 39, "bad", "2 leaks", [4, 5, 4, 3, 4, 3, 3]]
  ];
  function spark(vals) {
    const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", "0 0 120 24"); svg.setAttribute("class", "spark"); svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", vals.map((v, i) => `${i ? "L" : "M"}${(i * 20).toFixed(1)},${(22 - v * 2.4).toFixed(1)}`).join(" "));
    svg.append(p); return svg;
  }
  function renderCL() {
    const q = $("#dfilter").value.trim().toLowerCase();
    const rows = CL.filter((c) => (c[0] + " " + c[1]).toLowerCase().includes(q));
    $("#cempty").hidden = rows.length > 0;
    $("#clist").replaceChildren(...rows.map((c, i) => {
      const li = document.createElement("li"); li.className = "dl-" + Math.min(7, i);
      const b = document.createElement("button"); b.type = "button"; b.setAttribute("aria-expanded", "false");
      const av = document.createElement("span"); av.className = "av av" + (CL.indexOf(c) % 7); av.textContent = c[0].split(/\s+/).map((w) => w[0]).join("").slice(0, 2);
      const cn = document.createElement("span"); cn.className = "cn"; const n = document.createElement("b"); n.textContent = c[0]; const sm = document.createElement("small"); sm.textContent = `${c[1]} · ${c[2]}% opt-in`; cn.append(n, sm);
      const chip = document.createElement("span"); chip.className = "chip c-" + c[3]; chip.textContent = c[4];
      const chev = document.createElement("span"); chev.className = "chev"; chev.setAttribute("aria-hidden", "true");
      b.append(av, cn, spark(c[5]), chip, chev);
      const det = document.createElement("div"); det.className = "detail"; const inner = document.createElement("div"); const p = document.createElement("p");
      p.textContent = c[3] === "ok" ? "Last 30 sample checks clean. Next evidence pack due 1 Jan." : c[3] === "warn" ? "Banner copy changed on 2 pages since approval. Review suggested." : "Tracker fired before consent on checkout. Owner notified (fictional).";
      inner.append(p); det.append(inner);
      b.addEventListener("click", () => { const open = !li.classList.contains("open"); li.classList.toggle("open", open); b.setAttribute("aria-expanded", String(open)); });
      li.append(b, det); return li;
    }));
  }
  $("#dfilter").addEventListener("input", renderCL);
  inits.agency = renderCL;

  // reporting
  let range = 7;
  const series = (n) => Array.from({ length: n }, (_, i) => 58 + 6 * Math.sin(i / (n / 5)) + ((i * 7919) % 11) / 3 - (i % 7 > 4 ? 2 : 0));
  function drawChart() {
    const data = series(range), W = 640, H = 200, min = Math.min(...data) - 2, max = Math.max(...data) + 2;
    const pts = data.map((v, i) => [(i / (data.length - 1)) * W, H - ((v - min) / (max - min)) * (H - 20) - 10]);
    const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    const line = $("#dline"), area = $("#darea");
    line.setAttribute("d", d); area.setAttribute("d", `${d} L${W},${H} L0,${H} Z`);
    [line, area].forEach((el) => { el.classList.remove("line", "area"); void el.getBoundingClientRect(); });
    line.classList.add("line"); area.classList.add("area");
    const avg = data.reduce((a, b) => a + b, 0) / data.length;
    $("#st1").textContent = avg.toFixed(1) + "%";
    $("#st2").textContent = Math.round(range * 13840).toLocaleString();
    $("#st3").textContent = String(Math.round(range * 2.3));
    const svg = $("#dchart");
    svg.onpointermove = (e) => {
      const r = svg.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(data.length - 1, Math.round((x / W) * (data.length - 1))));
      const [px, py] = pts[i];
      $("#dcur").setAttribute("x1", String(px)); $("#dcur").setAttribute("x2", String(px));
      $("#ddot").setAttribute("cx", String(px)); $("#ddot").setAttribute("cy", String(py));
      svg.classList.add("hov"); $("#chv").textContent = `Day ${i + 1} · ${data[i].toFixed(1)}% (sample)`;
    };
    svg.onpointerleave = () => { svg.classList.remove("hov"); $("#chv").textContent = "Hover the line"; };
  }
  seg($("#rangeseg"), (b) => { range = +b.dataset.range; drawChart(); });
  inits.reporting = drawChart;
  $("#dexport").addEventListener("click", () => toast("Sample evidence pack prepared · not downloaded"));

  renderO(1);
  show(location.hash.slice(1) || "home");
})();
