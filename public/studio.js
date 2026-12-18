import { catalogVersion, translations, purposes } from "./index.js";
const $ = (id) => document.getElementById(id);
export function studio(changed) {
  const host = document.createElement("details");
  host.id = "center";
  host.className = "fold";
  $("appearance").after(host);
  host.innerHTML = `<summary><span class="fold-title">Privacy center, translations and reporting<span class="fold-sub">Vendor choices, wording, age gate and decision reports</span></span></summary>
 <p id="catalog" class="tag-line"></p>
 <label>Publisher email for access and deletion drafts<input id="privacyEmail" type="email" maxlength="200"></label>
 <label>Minimum self-declared age for optional purposes (13–21, blank to disable)<input type="number" min="13" max="21" id="minimumAge"></label>
 <h3 class="sub-h">Separate vendor choices</h3>
 <p>Enable each installed vendor that needs its own choice. Add a destination to require separate transfer permission. Every basis still requires opt-in. Extra prompts are in English.</p>
 <div id="services" role="group" aria-label="Separate vendor choices"><div class="serviceHead" aria-hidden="true"><span>Vendor</span><span>Basis</span><span>Transfer destination</span></div></div>
 <h3 class="sub-h">Notice translations</h3>
 <label>Language<select id="copyLang"></select></label>
 <label>Heading<input maxlength="120" id="copyTitle"></label>
 <label>Introduction<textarea maxlength="500" id="copyIntro"></textarea></label>
 <button id="restoreCopy" type="button">Use default wording</button>
 <h3 class="sub-h">Decision reports</h3>
 <label class="check"><input id="reportCountry" type="checkbox"><span>Include country code in receipts when available</span></label>
 <label class="check"><input id="experiment" type="checkbox"><span>Randomize panel and bar layout with equal choices</span></label>`;
  const services = ["ga4", "posthog", "gtm", "meta", "clarity", "plausible"];
  for (const id of services) {
    const row = document.createElement("div");
    row.className = "serviceRow";
    row.innerHTML = `<label class="check"><input type="checkbox" id="allow-${id}"><span class="mono">${id}</span></label><select aria-label="${id} basis" id="basis-${id}"><option>consent</option><option>contract</option><option>legitimate interest</option></select><input id="dest-${id}" aria-label="${id} destination" maxlength="100" placeholder="Transfer destination">`;
    $("services").append(row);
  }
  let copy = {};
  for (const lang of Object.keys(translations))
    $("copyLang").add(new Option(lang, lang));
  function show() {
    const lang = $("copyLang").value;
    const v = copy[lang] || translations[lang];
    $("copyTitle").value = v.title;
    $("copyIntro").value = v.intro;
  }
  $("copyLang").onchange = show;
  $("copyTitle").oninput = $("copyIntro").oninput = () => {
    copy[$("copyLang").value] = {
      title: $("copyTitle").value.trim(),
      intro: $("copyIntro").value.trim(),
    };
  };
  $("restoreCopy").onclick = () => {
    delete copy[$("copyLang").value];
    show();
    changed();
  };
  const list = $("purposes");
  let dragged;
  for (const label of [...list.children]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "move";
    b.innerHTML =
      '<svg class="i" aria-hidden="true"><use href="#i-up"></use></svg>';
    b.setAttribute("aria-label", "Move " + label.firstChild.name + " up");
    b.title = "Move up";
    const grip = document.createElement("span");
    grip.className = "grip";
    grip.setAttribute("aria-hidden", "true");
    grip.innerHTML = '<svg class="i"><use href="#i-grip"></use></svg>';
    const group = document.createElement("div");
    group.className = "purpose-row";
    label.replaceWith(group);
    group.append(grip, label, b);
    group.draggable = true;
  }
  // Move the whole row with its keyboard control.
  for (const row of [...list.children]) {
    const b = row.lastChild;
    row.ondragstart = () => {
      dragged = row;
      row.classList.add("dragging");
    };
    row.ondragover = (e) => {
      e.preventDefault();
      if (dragged && dragged !== row) row.classList.add("over");
    };
    row.ondragleave = () => row.classList.remove("over");
    row.ondragend = () => {
      dragged = null;
      for (const r of list.children) r.classList.remove("dragging", "over");
    };
    row.ondrop = (e) => {
      e.preventDefault();
      row.classList.remove("over");
      if (dragged && dragged !== row) {
        if (dragged.compareDocumentPosition(row) & 4) row.after(dragged);
        else row.before(dragged);
        changed();
      }
    };
    b.onclick = () => {
      if (row.previousElementSibling) {
        row.previousElementSibling.before(row);
        changed();
        (row.previousElementSibling ? b : row.querySelector("input")).focus();
      }
    };
  }
  return {
    reset(c) {
      for (const p of new Set([...c.purposes, ...purposes]))
        list.append(
          list.querySelector('[name="' + p + '"]').closest("#purposes > div"),
        );
      $("catalog").textContent =
        "Regional catalogue " +
        catalogVersion +
        (c.name && c.catalog !== catalogVersion
          ? " · Updated templates available. Review your overrides."
          : "");
      for (const k of ["minimumAge", "privacyEmail"]) $(k).value = c[k] || "";
      for (const k of ["experiment", "reportCountry"]) $(k).checked = !!c[k];
      for (const id of services) {
        const s = c.services?.find((s) => s.id === id);
        $("allow-" + id).checked = !!s;
        $("basis-" + id).value = s?.basis || "consent";
        $("dest-" + id).value = s?.destination || "";
      }
      copy = structuredClone(c.copy || {});
      $("copyLang").value = c.locale === "auto" ? "en" : c.locale;
      show();
    },
    read() {
      const out = {
        catalog: catalogVersion,
        purposes: [...list.querySelectorAll("input:checked")].map(
          (i) => i.name,
        ),
      };
      if ($("privacyEmail").value)
        out.privacyEmail = $("privacyEmail").value.trim();
      if ($("minimumAge").value) out.minimumAge = Number($("minimumAge").value);
      for (const k of ["experiment", "reportCountry"])
        if ($(k).checked) out[k] = true;
      if (Object.keys(copy).length) {
        if (Object.values(copy).some((v) => !v.title || !v.intro))
          throw Error("Fill in both translation fields.");
        out.copy = copy;
      }
      const selected = services
        .filter((id) => $("allow-" + id).checked)
        .map((id) => ({
          id,
          purpose: id === "meta" ? "marketing" : "analytics",
          basis: $("basis-" + id).value,
          ...($("dest-" + id).value.trim()
            ? { destination: $("dest-" + id).value.trim() }
            : {}),
        }));
      if (selected.length) out.services = selected;
      return out;
    },
  };
}
export function report(data) {
  const el = $("insights");
  el.replaceChildren();
  if (!data?.total) return;
  const head = document.createElement("div");
  head.className = "insight-head";
  const h = document.createElement("h3");
  h.textContent = "Signed choices · " + data.total;
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent =
    "Current revision within the last 100 records. Repeat decisions count. No page impressions recorded.";
  head.append(h, note);
  el.append(head);
  const grid = document.createElement("div");
  grid.className = "insight-grid";
  const names = {
    decisions: "Decisions",
    purposes: "Purposes",
    markets: "Markets",
    layouts: "Layouts",
  };
  for (const group of ["decisions", "purposes", "markets", "layouts"]) {
    const entries = Object.entries(data[group]);
    if (!entries.length) continue;
    const section = document.createElement("fieldset"),
      legend = document.createElement("legend");
    section.className = "insight";
    legend.textContent = names[group];
    section.append(legend);
    for (const [k, n] of entries.sort((a, b) => b[1] - a[1])) {
      const row = document.createElement("div"),
        name = document.createElement("span"),
        bar = document.createElement("span"),
        fill = document.createElement("span"),
        count = document.createElement("b");
      row.className = "bar-row";
      name.textContent = k;
      bar.className = "bar";
      bar.setAttribute("aria-hidden", "true");
      fill.style.width = Math.round((n / data.total) * 100) + "%";
      bar.append(fill);
      count.className = "num";
      count.textContent = String(n);
      row.append(name, bar, count);
      section.append(row);
    }
    grid.append(section);
  }
  el.append(grid);
}
