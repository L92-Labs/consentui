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
 <details class="fold"><summary>Translate custom wording</summary>
 <p>Use this browser’s on-device translator. The first use may download a language pack. Review the draft before applying it.</p>
 <label>Translate into<select id="translateTo"></select></label>
 <button id="translate" type="button">Generate translation</button>
 <button id="manualTranslation" type="button">Draft manually</button>
 <p id="translationReview" role="status"></p>
 <div id="translationDraft" hidden>
 <label>Suggested heading<input id="draftTitle" maxlength="120"></label>
 <label>Suggested introduction<textarea id="draftIntro" maxlength="500"></textarea></label>
 <p>Check meaning, names and links with a fluent reviewer. Apply only after review. Use Compare to check languages and layout.</p></div>
 <button id="applyTranslation" type="button" hidden>Apply to editor</button></details>
 <h3 class="sub-h">Decision reports</h3>
 <label class="check"><input id="reportCountry" type="checkbox"><span>Include country code in receipts when available</span></label>
 <label class="check"><input id="reportDevice" type="checkbox"><span>Include viewport size group with each decision</span></label>
 <label class="check"><input id="reportFunnel" type="checkbox"><span>Count prompt displays and first answers, including refusals. A/B tests also count by layout. Sends anonymous counts before consent. Review before enabling.</span></label>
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
  for (const lang of Object.keys(translations))
    $("translateTo").add(new Option(lang, lang));
  let generation = 0;
  function clearTranslation() {
    generation++;
    $("translationDraft").hidden = $("applyTranslation").hidden = true;
    $("applyTranslation").onclick = null;
    $("translationReview").textContent = "";
    $("translate").disabled = false;
  }
  function direction(field, lang) {
    field.lang = lang;
    field.dir = ["ar", "he"].includes(lang) ? "rtl" : "ltr";
  }
  function review(result, target, seq) {
    $("draftTitle").value = result.title;
    $("draftIntro").value = result.intro;
    for (const id of ["draftTitle", "draftIntro"]) direction($(id), target);
    $("translationDraft").hidden = $("applyTranslation").hidden = false;
    $("applyTranslation").onclick = () => {
      if (generation !== seq) return;
      const title = $("draftTitle").value.trim();
      const intro = $("draftIntro").value.trim();
      if (!title || !intro || title.length > 120 || intro.length > 500) {
        $("translationReview").textContent = "Fill both fields within the character limits.";
        return;
      }
      if (copy[target] && !confirm("Replace the existing custom translation?")) return;
      copy[target] = { title, intro };
      $("copyLang").value = target;
      show();
      changed();
    };
  }
  $("manualTranslation").onclick = () => {
    clearTranslation();
    const target = $("translateTo").value;
    if (target === $("copyLang").value) {
      $("translationReview").textContent = "Choose a different target language.";
      return;
    }
    $("translationReview").textContent = copy[target]
      ? "Editing a copy of your target wording."
      : "Starting from the default wording. Translate your custom text manually.";
    review(copy[target] || translations[target], target, generation);
  };
  $("translateTo").onchange = clearTranslation;
  $("translate").onclick = async () => {
    clearTranslation();
    const seq = generation;
    const sourceLanguage = $("copyLang").value,
      targetLanguage = $("translateTo").value;
    const note = $("translationReview");
    if (sourceLanguage === targetLanguage) {
      note.textContent = "Choose a different target language.";
      return;
    }
    if (!globalThis.Translator?.create) {
      note.textContent =
        "On-device translation is unavailable in this browser. Choose Draft manually.";
      return;
    }
    const title = $("copyTitle").value.trim(),
      intro = $("copyIntro").value.trim();
    if (!title || !intro) {
      note.textContent = "Both source fields are required.";
      return;
    }
    let translator;
    $("translate").disabled = true;
    note.textContent = "Preparing local translation…";
    try {
      translator = await globalThis.Translator.create({
        sourceLanguage,
        targetLanguage,
      });
      if (seq !== generation) return;
      const result = {
        title: (await translator.translate(title)).trim(),
        intro: (await translator.translate(intro)).trim(),
      };
      if (seq !== generation) return;
      if (
        !result.title ||
        !result.intro ||
        result.title.length > 120 ||
        result.intro.length > 500
      ) {
        note.textContent =
          "Translation is empty or too long. Shorten the source wording and retry.";
        return;
      }
      note.textContent =
        targetLanguage +
        " · Suggested wording\n" +
        result.title +
        "\n" +
        result.intro;
      review(result, targetLanguage, seq);
    } catch {
      if (seq === generation)
        note.textContent =
          "Could not translate this language pair. Try another pair or edit manually.";
    } finally {
      if (seq === generation) $("translate").disabled = false;
      translator?.destroy?.();
    }
  };
  function show() {
    clearTranslation();
    $("translateTo").value = $("copyLang").value === "en" ? "fr" : "en";
    const lang = $("copyLang").value;
    for (const id of ["copyTitle", "copyIntro"]) direction($(id), lang);
    const v = copy[lang] || translations[lang];
    $("copyTitle").value = v.title;
    $("copyIntro").value = v.intro;
  }
  $("copyLang").onchange = show;
  $("copyTitle").oninput = $("copyIntro").oninput = () => {
    clearTranslation();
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
      for (const k of [
        "experiment",
        "reportCountry",
        "reportDevice",
        "reportFunnel",
      ])
        $(k).checked = !!c[k];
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
      for (const k of [
        "experiment",
        "reportCountry",
        "reportDevice",
        "reportFunnel",
      ])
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
// Locale codes read as names in the dashboard; the CSV keeps the codes.
function language(code) {
  try {
    const name = new Intl.DisplayNames(["en"], { type: "language" }).of(code);
    return name !== code ? name : "";
  } catch {
    return "";
  }
}
export function report(data) {
  const el = $("insights");
  el.replaceChildren();
  if (data?.funnel) {
    const { shown, answered } = data.funnel;
    const p = document.createElement("p");
    p.textContent =
      "Initial prompts this revision · " +
      shown +
      " shown · " +
      answered +
      " answered · " +
      (shown && answered <= shown
        ? Math.round(((shown - answered) * 100) / shown) + "% unanswered"
        : "rate unavailable") +
      ". Approximate counts. Open tabs and delivery failures affect the result.";
    el.append(p);
  }
  if (!data?.total) return;
  const head = document.createElement("div");
  head.className = "insight-head";
  const h = document.createElement("h3");
  h.textContent = "Signed choices · " + data.total;
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent =
    "Current revision within the last 100 records. Repeat decisions count. Counts describe submitted choices.";
  head.append(h, note);
  el.append(head);
  const grid = document.createElement("div");
  grid.className = "insight-grid";
  const names = {
    outcomes: "Purpose and vendor choices",
    languages: "Languages",
    devices: "Viewport groups",
    withdrawals: "Withdrawals by day",
    decisions: "Decisions",
    purposes: "Purposes",
    markets: "Markets",
    layouts: "Layouts",
  };
  const csv = ["Group,Value,Count"];
  for (const group of Object.keys(names)) {
    const entries = Object.entries(data[group] || {});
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
      csv.push([names[group], k, n].join(","));
      name.textContent =
        (group === "languages" && language(k)) ||
        k
          .replace(/\breplay\b/g, "session replay")
          .replace(/\bgranted\b/g, "opted in")
          .replace(/\bdenied\b/g, "refused")
          .replace(/^./, (c) => c.toUpperCase());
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
  const bars = ["bar", "panel"]
    .map((layout) => {
      const yes = data.layouts?.[layout + " granted"] || 0,
        no = data.layouts?.[layout + " denied"] || 0;
      if (yes + no === 0) return null;
      const n = yes + no,
        p = yes / n,
        z = 1.96;
      const center = (p + (z * z) / (2 * n)) / (1 + (z * z) / n),
        margin =
          (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) /
          (1 + (z * z) / n);
      return (
        layout +
        " · " +
        Math.round(100 * p) +
        "% (" +
        Math.floor(100 * (center - margin)) +
        "–" +
        Math.ceil(100 * (center + margin)) +
        "%, n=" +
        n +
        ")"
      );
    })
    .filter(Boolean);
  if (bars.length) {
    const note = document.createElement("p");
    note.textContent =
      "Any opt-in among submitted decisions · " +
      bars.join(" · ") +
      ". Approximate 95% Wilson intervals assume independent responses. Repeat choices can distort estimates.";
    el.append(note);
  }
  const download = document.createElement("button"),
    print = document.createElement("button");
  download.type = print.type = "button";
  download.textContent = "Download CSV";
  print.textContent = "Print / Save PDF";
  download.onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([csv.join("\r\n")], { type: "text/csv" }),
    );
    a.download = "consentui-choices.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  print.onclick = () => {
    document.body.classList.add("printing-insights");
    try {
      window.print();
    } finally {
      document.body.classList.remove("printing-insights");
    }
  };
  head.insertBefore(download, note);
  head.insertBefore(print, note);
}
// Alpha.3: open Notice translations with a recorded language preselected.
// Only selects the target; drafting and applying stay manual.
export function suggestTranslation(locale) {
  const center = $("center"),
    target = $("translateTo");
  if (!center || !target) return false;
  center.open = true;
  const code = String(locale || "").toLowerCase();
  const option = [...target.options].find(
    (o) => o.value.toLowerCase() === code || o.value.toLowerCase() === code.split("-")[0],
  );
  if (option) target.value = option.value;
  target.closest("details")?.setAttribute("open", "");
  target.focus();
  return Boolean(option);
}
