const icons = {
  Inspector: "M3 12h4l3-8 4 16 3-8h4",
  CMP: "M4 4h16v16H4z M4 10h16 M10 10v10",
  Agency: "M3 21V8l9-5 9 5v13H3 M8 11h1m6 0h1M8 15h1m6 0h1M12 21v-3",
  Desktop: "M2 4h20v13H2z M12 17v4m-5 0h10",
  Tablet: "M5 2h14v20H5z M11 19h2",
  Mobile: "M7 2h10v20H7z M11 19h2",
  Dark: "M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z",
  Light:
    "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0",
  next: "M5 12h14m-6-6 6 6-6 6",
  prev: "M19 12H5m6-6-6 6 6 6",
};
function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[name]}"/></svg>`;
}
const sites = ["morrow.example", "fieldwork.example", "cove.example"];
const devices = ["Desktop", "Tablet", "Mobile"];
let page = "Inspector",
  site = 0,
  device = 0,
  selected = 1,
  dark = true,
  choice = "No choice yet";
const root = document.querySelector("#app");
function control(action, label, content, active) {
  return `<button type="button" data-action="${action}" aria-label="${label}" title="${label}" ${active === undefined ? "" : 'aria-pressed="' + active + '"'}>${content}</button>`;
}
function events() {
  const offset = device * 110 + site * 60;
  return [
    [
      0,
      "Page opened",
      "Document",
      "The browser opened the home page in a fresh session.",
      "GET /",
    ],
    [
      840 + offset,
      site === 1 ? "Ad pixel sent" : "Analytics sent",
      "Network",
      "A request left the browser before the banner appeared. Check the trigger and require consent before loading this tag.",
      site === 1 ? "GET ads.example/pixel" : "POST metrics.example/collect",
    ],
    [
      1020 + offset,
      "Cookie written",
      "Storage",
      "The analytics library stored a visitor identifier before a choice was recorded.",
      "_visit_id · 30 days",
    ],
    [
      1460 + device * 190,
      "Banner shown",
      "CMP",
      "The visitor could now accept or reject optional cookies.",
      "banner.visible",
    ],
    [
      2180 + offset,
      "Visitor rejected",
      "Choice",
      "The visitor rejected all optional categories.",
      "analytics = denied",
    ],
    [
      2620 + offset,
      "Consent updated",
      "CMP",
      "The consent manager applied the new choice. Earlier requests had already left the browser.",
      "consent.update",
    ],
  ];
}
const time = (t) => (t / 1000).toFixed(2) + " s";
function toolbar() {
  return `<div class="tools"><select aria-label="Sample site">${sites.map((s, i) => `<option ${i === site ? "selected" : ""}>${s}</option>`).join("")}</select><div class="devices">${devices.map((s, i) => control("device" + i, s, icon(s), device === i)).join("")}</div></div>`;
}
function evidence(rows) {
  const [t, title, type, body, code] = rows[selected];
  return `<div class="evidence"><section><h2>Event log</h2>${rows.map(([t, title, type], i) => control("event" + i, title, `<time>${time(t)}</time><i class="tone${i}"></i><b>${title}</b><small>${type}</small>`, selected === i)).join("")}</section>
<article aria-live="polite"><div class="line"><strong>Event ${selected + 1} / 6</strong><div>${control("prev", "Previous event", icon("prev"))}${control("next", "Next event", icon("next"))}</div></div><h2>${title}</h2><time>${time(t)} · ${type}</time><p>${body}</p><code>${code}</code>${selected === 1 || selected === 2 ? control("cmp", "Open CMP", "Review banner " + icon("next")) : ""}</article></div>`;
}
function cmp() {
  return `<div class="line"><h1>Consent banner</h1>${toolbar()}</div><div class="stage"><article class="size${device}"><strong>${sites[site]}</strong><h2>Your privacy choices</h2><p>We use essential cookies to run this site. With permission, we also measure visits and personalize ads.</p>
<div class="actions">${["Reject all", "Accept all"].map((s, i) => control("choice" + i, s, s, choice === s)).join("")}</div></article></div><p role="status">Preview only · ${choice}</p>${control("reset", "Reset preview", "Reset preview")}`;
}
function agency() {
  return `<h1>Agency portfolio</h1><p>3 clients · Technical review</p><div class="clients">${sites.map((s, i) => `<article><h2>${["Morrow Press", "Fieldwork Studio", "Cove Travel"][i]}</h2><span>${s}</span><p>${i === 1 ? "Staging" : "Production"} · ${[78, 71, 82][i]}/100</p>${control("site" + i, "Inspect " + s, "Inspect " + icon("next"))}</article>`).join("")}</div>`;
}
function render(focus) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const theme = dark ? "Light" : "Dark";
  root.innerHTML = `<header><div class="brand"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M30 16A14 14 0 1 1 16 2v7a7 7 0 1 0 7 7Z M20 2q10 1 10 10H20Z"/></svg>ConsentUI <small>alpha.3</small></div>
<nav>${["Inspector", "CMP", "Agency"].map((s) => control(s, s, icon(s) + s, page === s)).join("")}</nav>
<span class="sample">Fictional data</span>${control("theme", theme + " mode", icon(theme))}</header><main>${page === "Inspector" ? inspector(events()) : page === "CMP" ? cmp() : agency()}</main>`;
  if (focus) root.querySelector(focus)?.focus({ preventScroll: true });
}
root.onchange = (e) => {
  site = e.target.selectedIndex;
  choice = "No choice yet";
  render("select");
};
root.onclick = (e) => {
  const a = e.target.closest("button")?.dataset.action;
  if (!a) return;
  const i = Number(a.slice(-1));
  let target = a;
  if (a === "theme") dark = !dark;
  else if (a.startsWith("device")) device = i;
  else if (a.startsWith("site")) {
    site = i;
    page = "Inspector";
    selected = 1;
    choice = "No choice yet";
    target = page;
  } else if (a.startsWith("event") || a.startsWith("point")) selected = i;
  else if (a === "prev" || a === "next")
    selected = (selected + (a === "prev" ? 5 : 1)) % 6;
  else if (a.startsWith("choice")) choice = ["Reject all", "Accept all"][i];
  else if (a === "reset") choice = "No choice yet";
  else {
    page = a === "cmp" ? "CMP" : a;
    target = page;
  }
  render('[data-action="' + target + '"]');
  if (target !== a) window.scrollTo(0, 0);
};
render();
function inspector(rows) {
  const x = (i) => rows[i][0] / 3;
  const bars = Array.from({ length: 200 }, (_, i) => {
    const h =
      3 +
      Math.abs(Math.sin(i * 9) * Math.cos(i * 0.7)) *
        (12 +
          rows.reduce(
            (v, r, j) => v + 104 * Math.exp(-Math.abs(x(j) - i * 5) / 32),
            0,
          ));
    return `<path d="M${i * 5} ${85 - h / 2}v${h}" class="tone${i * 5 < x(1) ? 0 : i * 5 < x(3) ? 1 : 4}"/>`;
  }).join("");
  return `<div class="line"><h1>Inspector</h1>${toolbar()}</div>
<div class="scope"><div class="line"><h2>Consent timeline</h2><strong>2 early events</strong></div>
<svg class="chart" viewBox="0 0 1000 170" preserveAspectRatio="none" aria-label="Request activity over three seconds">
${Array.from({ length: 31 }, (_, i) => `<path class="tick" d="M${(i * 100) / 3} 0v170"/>`).join("")}
${bars}<path class="cursor" d="M${x(selected)} 0v170"/>
${rows.map((r, i) => `<rect class="tone${i}" x="${x(i)}" y="5" width="8" height="8"/>`).join("")}</svg>
<div class="axis">${["0 s", "0.5", "1.0", "1.5", "2.0", "2.5", "3 s"].map((t) => "<time>" + t + "</time>").join("")}</div>
<div class="legend"><i class="tone0"></i>Page load<i class="tone1"></i>Before banner<i class="tone4"></i>Banner & choice</div></div>${evidence(rows)}`;
}
