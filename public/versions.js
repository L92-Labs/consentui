// Design comparison (design tools v2): theme, position and every brand field,
// flattened so nested device, preference and part styles diff per value.
const labels = {
  theme: "Theme",
  position: "Position",
  layout: "Layout",
  accent: "Action color",
  surface: "Background",
  ink: "Text color",
  radius: "Corners",
  font: "Font",
  "typeface.family": "Custom font",
  spacing: "Spacing",
  shadow: "Shadow",
  width: "Width",
  margin: "Margin",
  fontSize: "Text size",
  border: "Border",
  logo: "Logo",
  illustration: "Illustration",
  order: "Composition",
  launcher: "Launcher",
  preset: "Preset",
};
function flatten(value, path, out) {
  if (value && typeof value === "object" && !Array.isArray(value))
    for (const [k, v] of Object.entries(value))
      flatten(v, path ? path + "." + k : k, out);
  else if (value !== undefined)
    out[path] = Array.isArray(value) ? value.join(" → ") : String(value);
  return out;
}
export function designOf(config = {}) {
  return flatten(
    { theme: config.theme, position: config.position, ...(config.brand ?? {}) },
    "",
    {},
  );
}
/** Changed design values between two configs: [{ key, label, a, b }]. */
export function designDiff(a, b) {
  const x = designOf(a),
    y = designOf(b);
  const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])];
  return keys
    .filter((k) => x[k] !== y[k])
    .map((key) => ({ key, label: labels[key] ?? key, a: x[key], b: y[key] }));
}
const other = ["name", "origin", "privacyUrl", "vendors", "purposes", "locale", "rules", "copy", "environment"];
const fonts = {
  system: "system-ui, sans-serif",
  serif: "Georgia, serif",
  mono: "ui-monospace, monospace",
};
function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}
// A small mock of the notice, styled through the CSSOM (CSP-safe).
function mock(config, label) {
  const b = config.brand ?? {};
  const dark =
    config.theme === "dark" ||
    (config.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  const frame = el("div", { className: "cu-cmp-frame" });
  frame.dataset.layout = b.layout ?? "panel";
  frame.dataset.position = config.position ?? "left";
  frame.setAttribute("role", "img");
  const note = el("div", { className: "cu-cmp-notice" });
  note.style.setProperty("background-color", b.surface ?? (dark ? "#1d1d22" : "#ffffff"));
  note.style.setProperty("color", b.ink ?? (dark ? "#f2f2f5" : "#1d1c19"));
  note.style.setProperty("border-radius", Math.round((b.radius ?? 8) / 2) + "px");
  note.style.setProperty(
    "font-family",
    (b.typeface ? JSON.stringify(b.typeface.family) + ", " : "") + (fonts[b.font] ?? fonts.system),
  );
  note.style.setProperty(
    "box-shadow",
    { none: "none", deep: "0 8px 22px rgba(0,0,0,.28)" }[b.shadow] ?? "0 3px 10px rgba(0,0,0,.16)",
  );
  if (b.border) note.style.setProperty("border", b.border + "px solid currentColor");
  const btn = () => {
    const x = el("i");
    x.style.setProperty("background-color", b.accent ?? "#173e32");
    x.style.setProperty("border-radius", Math.round((b.radius ?? 8) / 3) + "px");
    return x;
  };
  note.append(
    el("b", { textContent: "Privacy" }),
    el("span", { textContent: "We use optional cookies." }),
    el("span", { className: "cu-cmp-btns" }, btn(), btn()),
  );
  frame.append(note);
  frame.setAttribute(
    "aria-label",
    label + ": " + (b.layout ?? "panel") + ", " + (config.theme ?? "auto") + " theme, " + (config.position ?? "left") + ", action color " + (b.accent ?? "default"),
  );
  return frame;
}
const value = (v) => {
  const td = el("td");
  if (v === undefined) td.append(el("span", { className: "cu-cmp-none", textContent: "—" }));
  else {
    if (/^#[0-9a-f]{6}$/i.test(v)) {
      const sw = el("span", { className: "cu-cmp-sw" });
      sw.style.setProperty("background-color", v);
      sw.setAttribute("aria-hidden", "true");
      td.append(sw);
    }
    td.append(v);
  }
  return td;
};
export function versions({ api, run, status, read, load, current }) {
  const $ = (id) => document.getElementById(id);
  let updated = null;
  const base = () => "projects/" + current().id;
  function restore(project, c) {
    if (
      current() !== project ||
      !confirm("Replace the editor contents? This will not publish anything.")
    )
      return;
    load(c);
    status("Loaded in the editor. Review and preview before publishing.", "ok");
    return true;
  }
  $("loadDraft").onclick = run(async () => {
    const project = current(),
      draft = await api(base() + "/draft");
    if (project !== current()) return;
    if (!draft) throw Error("No saved draft.");
    if (
      draft.revision !== project.revision &&
      !confirm(
        "This draft is based on an older revision. Load it for comparison?",
      )
    )
      return;
    if (!restore(project, draft.config)) return;
    updated = draft.updated;
  });
  $("saveDraft").onclick = run(async () => {
    const project = current();
    const result = await api(base() + "/draft", "PUT", {
      revision: project.revision,
      updated,
      config: read(),
    });
    if (project !== current()) return;
    updated = result.updated;
    status("Draft saved. The published notice is unchanged.", "ok");
  });
  $("dropDraft").onclick = run(async () => {
    if (!updated) throw Error("Load a draft first.");
    if (!confirm("Permanently delete this saved draft?")) return;
    const project = current();
    await api(base() + "/draft", "DELETE", {
      revision: project.revision,
      updated,
    });
    if (current() === project) {
      updated = null;
      status("Draft discarded.", "ok");
    }
  });
  let compareBox = null;
  function closeCompare() {
    compareBox?.remove();
    compareBox = null;
  }
  function editorConfig() {
    try {
      return { config: read() };
    } catch (e) {
      return { error: e.message || "Invalid settings" };
    }
  }
  // Compare one revision with the editor or with another revision.
  function compare(project, entries, index, against = "editor", opener) {
    if (current() !== project) return;
    const left = entries[index];
    const box = el("section", { className: "cu-compare", id: "versionsCompare" });
    box.setAttribute("aria-labelledby", "cmpTitle");
    const pick = el("select", { id: "cmpWith" });
    pick.setAttribute("aria-label", "Compare v" + left.revision + " with");
    pick.add(new Option("Editor (unsaved changes)", "editor"));
    entries.forEach((e, i) => {
      if (i !== index) pick.add(new Option("v" + e.revision + " · " + e.config.name, String(i)));
    });
    pick.value = against;
    const ed = against === "editor" ? editorConfig() : null;
    const right =
      against === "editor"
        ? { label: "Editor", config: ed.config }
        : { label: "v" + entries[Number(against)].revision, config: entries[Number(against)].config };
    const close = el("button", { type: "button", className: "cu-cmp-close", textContent: "Close" });
    close.setAttribute("aria-label", "Close comparison");
    close.onclick = () => {
      closeCompare();
      opener?.isConnected && opener.focus();
    };
    box.append(
      el(
        "header",
        {},
        el("h3", { id: "cmpTitle", textContent: "Design: v" + left.revision + " vs" }),
        pick,
        close,
      ),
    );
    pick.onchange = () => {
      const next = compare(project, entries, index, pick.value, opener);
      next?.querySelector("#cmpWith")?.focus();
    };
    if (!right.config) {
      box.append(el("p", { className: "hint", textContent: "The editor has invalid settings: " + ed.error }));
    } else {
      const diff = designDiff(left.config, right.config);
      const sides = el(
        "div",
        { className: "cu-cmp-sides" },
        el("figure", {}, mock(left.config, "v" + left.revision), el("figcaption", { textContent: "v" + left.revision })),
        el("figure", {}, mock(right.config, right.label), el("figcaption", { textContent: right.label })),
      );
      const summary = el("p", { className: "cu-cmp-summary", id: "cmpSummary", role: "status" });
      summary.textContent = diff.length
        ? diff.length + (diff.length === 1 ? " design difference" : " design differences")
        : "Same design";
      box.append(sides, summary);
      if (diff.length) {
        const table = el("table", { className: "cu-cmp-table" });
        table.append(
          el("caption", { className: "cu-cmp-cap", textContent: "Changed design settings" }),
          el(
            "thead",
            {},
            el("tr", {}, el("th", { scope: "col", textContent: "Setting" }), el("th", { scope: "col", textContent: "v" + left.revision }), el("th", { scope: "col", textContent: right.label })),
          ),
          el(
            "tbody",
            {},
            ...diff.map((d) => {
              const tr = el("tr", {}, el("th", { scope: "row", textContent: d.label }), value(d.a), value(d.b));
              tr.dataset.key = d.key;
              return tr;
            }),
          ),
        );
        box.append(table);
      }
      const rest = other.filter(
        (k) => JSON.stringify(left.config[k]) !== JSON.stringify(right.config[k]),
      );
      if (rest.length)
        box.append(el("p", { className: "hint", textContent: "Also differs outside design: " + rest.join(", ") + "." }));
      const load = el("button", { type: "button", textContent: "Load v" + left.revision + " in the editor" });
      load.onclick = () => restore(project, left.config);
      box.append(el("div", { className: "btns" }, load));
    }
    if (compareBox) compareBox.replaceWith(box);
    else $("versionsList").after(box);
    compareBox = box;
    return box;
  }
  $("restore").onclick = run(async () => {
    const project = current(),
      rows = await api(base() + "/history");
    if (current() !== project) return;
    closeCompare();
    if (!rows.length) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = "No previous versions yet.";
      return $("versionsList").replaceChildren(empty);
    }
    const entries = rows.map((row) => ({
      revision: row.revision,
      config: typeof row.config === "string" ? JSON.parse(row.config) : row.config,
    }));
    $("versionsList").replaceChildren(
      ...rows.map((row, index) => {
        const config = entries[index].config;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "version";
        const rev = document.createElement("b");
        rev.className = "num";
        rev.textContent = "v" + row.revision;
        const text = document.createElement("span");
        text.textContent = config.name + " · " + config.origin;
        const action = document.createElement("span");
        action.className = "version-go";
        action.textContent = "Load";
        button.append(rev, text, action);
        button.setAttribute(
          "aria-label",
          "Load v" + row.revision + " · " + config.name + " · " + config.origin,
        );
        button.onclick = () => restore(project, config);
        const cmp = document.createElement("button");
        cmp.type = "button";
        cmp.className = "version-compare";
        cmp.textContent = "Compare";
        cmp.setAttribute(
          "aria-label",
          "Compare the design of v" + row.revision + " with the editor",
        );
        cmp.onclick = () => {
          compare(project, entries, index, "editor", cmp);
          compareBox?.querySelector("h3")?.setAttribute("tabindex", "-1");
          compareBox?.querySelector("h3")?.focus();
        };
        const wrap = document.createElement("div");
        wrap.className = "version-row";
        wrap.append(button, cmp);
        return wrap;
      }),
    );
  });
  return () => {
    updated = null;
    closeCompare();
    $("versionsList").replaceChildren();
  };
}
