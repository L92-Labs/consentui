import { catalogVersion, translations, purposes } from "./index.js";
const $ = (id) => document.getElementById(id);
export function studio(changed) {
  const host = document.createElement("details");
  $("preview").parentElement.before(host);
  host.innerHTML = `<summary>Privacy center, translations and reporting</summary>
 <p id="catalog"></p>
 <label>Publisher email for access and deletion drafts<input id="privacyEmail" type="email" maxlength="200"></label>
 <label>Minimum self-declared age for optional purposes (13–21, blank to disable)<input type="number" min="13" max="21" id="minimumAge"></label>
 <h3>Separate vendor choices</h3>
 <p>Enable each installed vendor that needs its own choice. Add a destination to require separate transfer permission. Every basis still requires opt-in. Extra prompts are in English.</p>
 <div id="services"></div>
 <h3>Notice translations</h3>
 <label>Language<select id="copyLang"></select></label>
 <label>Heading<input maxlength="120" id="copyTitle"></label>
 <label>Introduction<textarea maxlength="500" id="copyIntro"></textarea></label>
 <button id="restoreCopy" type="button">Use default wording</button>
 <h3>Decision reports</h3>
 <label><input id="reportCountry" type="checkbox">Include country code in receipts when available</label>
 <label><input id="experiment" type="checkbox">Randomize panel and bar layout with equal choices</label>`;
  const services = ["ga4", "posthog", "gtm", "meta", "clarity", "plausible"];
  for (const id of services) {
    const row = document.createElement("div");
    row.className = "serviceRow";
    row.innerHTML = `<label><input type="checkbox" id="allow-${id}"> ${id}</label><select aria-label="${id} basis" id="basis-${id}"><option>consent</option><option>contract</option><option>legitimate interest</option></select><input id="dest-${id}" aria-label="${id} destination" maxlength="100" placeholder="Transfer destination">`;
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
    b.textContent = "↑";
    b.setAttribute("aria-label", "Move " + label.firstChild.name + " up");
    const group = document.createElement("div");
    label.replaceWith(group);
    group.append(label, b);
    group.draggable = true;
  }
  // Move the whole row with its keyboard control.
  for (const row of [...list.children]) {
    const b = row.lastChild;
    row.ondragstart = () => (dragged = row);
    row.ondragover = (e) => e.preventDefault();
    row.ondragend = () => (dragged = null);
    row.ondrop = (e) => {
      e.preventDefault();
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
        b.focus();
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
  const h = document.createElement("h3");
  h.textContent = "Signed choices · " + data.total;
  el.append(h);
  for (const group of ["decisions", "purposes", "markets", "layouts"]) {
    const entries = Object.entries(data[group]);
    if (!entries.length) continue;
    const section = document.createElement("fieldset"),
      legend = document.createElement("legend");
    legend.textContent = group;
    section.append(legend);
    for (const [k, n] of entries) {
      const row = document.createElement("label"),
        bar = document.createElement("meter");
      bar.max = data.total;
      bar.value = n;
      row.append(bar, " " + k + " · " + n);
      section.append(row);
    }
    el.append(section);
  }
  el.append(
    "Current revision within the last 100 records. Repeat decisions count. No page impressions recorded.",
  );
}
