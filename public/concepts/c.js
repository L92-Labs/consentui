(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const VIEWS = ["home", "onboarding", "builder", "checker", "agency", "reporting"];
  const KEY = "consentui-concept-c-theme";

  // theme
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (_) {}
  root.dataset.theme = saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  $("#theme").addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem(KEY, root.dataset.theme); } catch (_) {}
  });

  // mobile drawer
  const drawer = $("#drawer"), menu = $("#menu");
  const setDrawer = (open) => { drawer.hidden = !open; menu.setAttribute("aria-expanded", String(open)); };
  menu.addEventListener("click", () => setDrawer(drawer.hidden));

  // routing
  const inits = {};
  function show(name) {
    if (!VIEWS.includes(name)) name = "home";
    $$(".view").forEach((v) => { v.hidden = v.dataset.view !== name; });
    $$("[data-go]").forEach((a) => {
      if (a.dataset.go === name && !a.classList.contains("brand") && !a.classList.contains("btn") && !a.classList.contains("arrow")) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    setDrawer(false);
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    if (inits[name]) inits[name]();
    const h = $(`[data-view="${name}"] h1`);
    if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
  }
  addEventListener("hashchange", () => show(location.hash.slice(1)));

  // home counters
  inits.home = () => {
    $$("[data-count]").forEach((el) => {
      const end = +el.dataset.count, t0 = performance.now(), dur = 900;
      const step = (t) => {
        const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
        el.textContent = String(Math.round(end * e));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  };

  // onboarding
  let step = 0;
  const steps = $$(".step"), items = $$("#steplist li");
  const renderStep = () => {
    steps.forEach((s, i) => { s.hidden = i !== step; });
    items.forEach((li, i) => { li.classList.toggle("is-on", i === step); li.classList.toggle("is-done", i < step); });
    $("#prev").disabled = step === 0;
    $("#next").textContent = step === 3 ? "Open builder" : "Continue";
    $("#stepcount").textContent = `${step + 1} / 4`;
  };
  $("#next").addEventListener("click", () => { if (step === 3) { location.hash = "builder"; return; } step++; renderStep(); });
  $("#prev").addEventListener("click", () => { step = Math.max(0, step - 1); renderStep(); });
  $("#onb-site").addEventListener("input", (e) => {
    const v = e.target.value.trim() || "your-site.example";
    $("#snippet code").textContent = `<script src="/consentui.js"\n  data-site="${v}"\n  data-key="pk_sample_000"></script>`;
  });
  $$("[data-step] .chip").forEach((c) => c.addEventListener("click", () => {
    const on = !c.classList.contains("is-on");
    c.classList.toggle("is-on", on); c.setAttribute("aria-pressed", String(on));
  }));
  $("#copy").addEventListener("click", async (e) => {
    try { await navigator.clipboard.writeText($("#snippet").textContent); e.target.textContent = "Copied"; }
    catch (_) { e.target.textContent = "Select and copy"; }
    setTimeout(() => { e.target.textContent = "Copy snippet"; }, 1600);
  });

  // builder
  const cb = $("#cb");
  const swap = (prefix, val) => {
    [...cb.classList].filter((c) => c.startsWith(prefix)).forEach((c) => cb.classList.remove(c));
    cb.classList.add(prefix + val);
  };
  $("#bform").addEventListener("input", (e) => {
    const t = e.target;
    if (t.name === "layout") swap("layout-", t.value);
    if (t.name === "accent") swap("acc-", t.value);
    if (t.id === "bhead") $("#cbhead").textContent = t.value || "We'd like to measure visits.";
    if (t.id === "brad") { swap("r-", t.value); $("#rout").textContent = t.value; }
    if (t.id === "bequal") cb.classList.toggle("unequal", !t.checked);
    cb.classList.remove("pulse"); void cb.offsetWidth; cb.classList.add("pulse");
  });
  $("#bform").addEventListener("submit", (e) => e.preventDefault());

  // checker
  const SCAN = [
    ["0.12s", "northwind-bikes.example/", "Document", "ok", "First-party page"],
    ["0.31s", "metrics.sample-analytics.example/collect", "Analytics beacon", "bad", "Fired before consent"],
    ["0.34s", "cdn.sample-replay.example/rec.js", "Session replay", "bad", "Loaded before consent"],
    ["0.40s", "fonts.northwind-bikes.example/a.woff2", "Font", "ok", "First-party, no identifier"],
    ["0.52s", "px.sample-ads.example/p?id=…", "Ad pixel", "bad", "Third-party cookie set"],
    ["0.78s", "consentui.js", "Consent banner", "ok", "Rendered, equal buttons"],
    ["1.02s", "_ga-style cookie", "Cookie", "warn", "Expiry 400 days, above guideline"]
  ];
  $("#scanform").addEventListener("submit", (e) => {
    e.preventDefault();
    const btn = $("#scanbtn"), list = $("#findings");
    list.replaceChildren(); $("#verdict").hidden = true;
    btn.disabled = true; btn.textContent = "Checking…"; $("#scanform").classList.add("scanning");
    SCAN.forEach((row, i) => setTimeout(() => {
      const li = document.createElement("li");
      const t = document.createElement("span"); t.className = "t"; t.textContent = row[0];
      const h = document.createElement("span"); h.className = "h"; h.textContent = row[1];
      const d = document.createElement("span"); d.className = "d"; d.textContent = `${row[2]} — ${row[4]}`; h.append(d);
      const tag = document.createElement("span"); tag.className = `tag tag-${row[3]}`; tag.textContent = row[3] === "bad" ? "Leak" : row[3] === "warn" ? "Review" : "Clean";
      li.append(t, h, tag); list.append(li);
      if (i === SCAN.length - 1) {
        btn.disabled = false; btn.textContent = "Check again"; $("#scanform").classList.remove("scanning");
        const host = ($("#scanurl").value.replace(/^https?:\/\//, "").split("/")[0] || "site");
        $("#vtitle").textContent = `3 requests left ${host} before “yes”`;
        $("#verdict").hidden = false;
      }
    }, 260 * (i + 1)));
  });

  // agency
  const CLIENTS = [
    ["Harbour & Pine", 4, 64, "2 h ago", "ok"], ["Northwind Bikes", 2, 41, "12 min ago", "fail"],
    ["Atelier Mora", 7, 72, "1 h ago", "ok"], ["Kestrel Insurance", 12, 58, "3 h ago", "drift"],
    ["Little Fern Bakery", 1, 83, "5 h ago", "ok"], ["Oddway Travel", 5, 47, "40 min ago", "drift"],
    ["Plinth Studio", 3, 69, "1 d ago", "ok"], ["Quarry Labs", 4, 35, "8 min ago", "fail"]
  ];
  const LABEL = { ok: ["Clean", "ok"], drift: ["Drift", "warn"], fail: ["Failing", "bad"] };
  let filter = "all";
  const renderClients = () => {
    const body = $("#clients"); body.replaceChildren();
    CLIENTS.filter((c) => filter === "all" || c[4] === filter).forEach((c, i) => {
      const tr = document.createElement("tr"); tr.className = "dl-" + Math.min(9, i);
      const cells = [c[0], String(c[1])];
      cells.forEach((v) => { const td = document.createElement("td"); td.textContent = v; tr.append(td); });
      const rate = document.createElement("td"); rate.className = "bar";
      const i1 = document.createElement("i"), b = document.createElement("b"); b.className = "w" + Math.round(c[2] / 10) * 10; i1.append(b);
      rate.append(i1, document.createTextNode(c[2] + "%"));
      const last = document.createElement("td"); last.textContent = c[3];
      const st = document.createElement("td"); const tag = document.createElement("span"); tag.className = "tag tag-" + LABEL[c[4]][1]; tag.textContent = LABEL[c[4]][0]; st.append(tag);
      tr.append(rate, last, st); body.append(tr);
    });
  };
  ["all", "ok", "drift", "fail"].forEach((k) => { $("#n-" + k).textContent = String(CLIENTS.filter((c) => k === "all" || c[4] === k).length); });
  $$(".filters .chip").forEach((c) => c.addEventListener("click", () => {
    filter = c.dataset.f;
    $$(".filters .chip").forEach((x) => { x.classList.toggle("is-on", x === c); x.setAttribute("aria-pressed", String(x === c)); });
    renderClients();
  }));
  inits.agency = renderClients;

  // reporting
  const NS = "http://www.w3.org/2000/svg";
  const days = Array.from({ length: 30 }, (_, i) => {
    const base = 1100 + Math.round(380 * Math.sin(i / 4.2) + (i % 7 === 5 || i % 7 === 6 ? -260 : 0) + ((i * 37) % 90));
    const yes = Math.round(base * (0.58 + ((i * 13) % 9) / 100)), mix = Math.round(base * 0.14), no = base - yes - mix;
    return { d: i + 1, yes, mix, no, total: base };
  });
  inits.reporting = () => {
    const svg = $("#chart"); svg.replaceChildren();
    const max = Math.max(...days.map((d) => d.total)), H = 190, W = 600, bw = W / days.length;
    days.forEach((d, i) => {
      const g = document.createElementNS(NS, "g"); g.setAttribute("tabindex", "0");
      g.setAttribute("aria-label", `Nov ${d.d}: ${d.yes} accepted, ${d.mix} partial, ${d.no} rejected (sample)`);
      let y = H;
      [["yes", d.yes], ["mix", d.mix], ["no", d.no]].forEach(([k, v]) => {
        const h = (v / max) * (H - 10); y -= h;
        const r = document.createElementNS(NS, "rect");
        r.setAttribute("x", String(i * bw + 2)); r.setAttribute("y", String(y)); r.setAttribute("width", String(bw - 4)); r.setAttribute("height", String(Math.max(0, h - 1)));
        r.setAttribute("rx", "2"); r.setAttribute("class", k + " grow dl-" + Math.min(9, Math.floor(i / 3)));
        g.append(r);
      });
      const pick = () => { $$("#chart g").forEach((x) => x.classList.remove("on")); g.classList.add("on"); $("#tip").textContent = `Nov ${d.d} — ${d.yes.toLocaleString()} accepted · ${d.mix.toLocaleString()} partial · ${d.no.toLocaleString()} rejected (sample)`; };
      g.addEventListener("pointerenter", pick); g.addEventListener("focus", pick); g.addEventListener("click", pick);
      svg.append(g);
      if (i % 5 === 0) { const t = document.createElementNS(NS, "text"); t.setAttribute("x", String(i * bw + 2)); t.setAttribute("y", "212"); t.setAttribute("class", "ax"); t.textContent = "Nov " + d.d; svg.append(t); }
    });
  };
  $("#export").addEventListener("click", (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = "Preparing…";
    setTimeout(() => { b.disabled = false; b.textContent = "Prepare evidence pack"; $("#exportnote").textContent = "Sample pack ready: 6 pages, 412,118 decisions, signed hash ab12…f9 (fictional). Not downloaded in this concept."; }, 900);
  });

  renderStep();
  show(location.hash.slice(1) || "home");
})();
