import { cards } from "./looks.js";
import { plus } from "./builder-plus.js";
import { builder3 } from "./builder3.js";
const $ = (id) => document.getElementById(id);
// Controls that change the preview or a helper, never the saved notice.
const transient = new Set([
  "region",
  "market",
  "marketScope",
  "viewport",
  "backdrop",
  "pagePath",
  "framework",
  "copyLang",
  "translateTo",
  "loadStyle",
  "localText",
  "localUrl",
]);
// Without hooks the 1.6 design-only history is kept. With hooks (1.7) every
// undo step is a full validated config and the builder-plus tools are enabled.
export function builder(design, field, changed, hooks) {
  const order = $("blockOrder");
  const full = !!hooks;
  const form = field("name")?.form;
  let dragged,
    history = [],
    at = -1,
    restoring = false,
    typing;
  const studio3 = builder3({ design, changed, form });
  const tools = full
    ? plus({
        hooks,
        field,
        changed,
        remember: (label) => remember(label),
        load: (config, label) => load(config, label),
        undo: () => step(-1),
        redo: () => step(1),
      })
    : null;
  function label(source) {
    if (typeof source === "string") return source;
    const t = source?.target;
    if (!t) return "change";
    const text =
      t.getAttribute?.("aria-label") ||
      t.labels?.[0]?.textContent ||
      t.name ||
      t.id ||
      "change";
    const name = text
      .trim()
      .split(/\s*\n\s*/)[0]
      .slice(0, 48);
    return t.type === "radio" ? t.name + " " + name : name;
  }
  function controls() {
    $("undoStyle").disabled = at <= 0;
    $("redoStyle").disabled = at >= history.length - 1;
    if (!full) return;
    const undo = at > 0 ? "Undo " + history[at].label : "Undo change",
      redo =
        at < history.length - 1
          ? "Redo " + history[at + 1].label
          : "Redo change";
    for (const [id, text] of [
      ["undoStyle", undo],
      ["redoStyle", redo],
    ]) {
      $(id).title =
        text + (id === "undoStyle" ? " (Ctrl+Z)" : " (Ctrl+Shift+Z)");
      $(id).setAttribute("aria-label", text);
    }
  }
  function snapshot() {
    if (!full)
      return JSON.stringify({
        brand: design.brand(),
        position: field("position").value,
        theme: field("theme").value,
      });
    try {
      return JSON.stringify(hooks.read());
    } catch {
      return null; // Incomplete settings: wait for the next valid state.
    }
  }
  function remember(source) {
    clearTimeout(typing);
    if (restoring || tools?.editing()) return;
    const state = snapshot();
    if (!state || state === history[at]?.state) return;
    history.splice(at + 1);
    history.push({ state, label: label(source) });
    if (history.length > (full ? 100 : 50)) history.shift();
    at = history.length - 1;
    controls();
    tools?.touch();
  }
  function notify() {
    $("layout").dispatchEvent(new Event("input", { bubbles: true }));
    changed();
  }
  // Full restore through the dashboard loader, keeping preview-only choices.
  function load(config, why) {
    if (hooks.busy?.()) return false;
    const region = $("region").value,
      lang = $("copyLang").value;
    restoring = true;
    try {
      hooks.apply(structuredClone(config));
      if ($("region").value !== region) {
        $("region").value = region;
        $("region").dispatchEvent(new Event("input"));
      }
      if (
        $("copyLang").value !== lang &&
        $("copyLang").querySelector(`[value="${lang}"]`)
      ) {
        $("copyLang").value = lang;
        $("copyLang").dispatchEvent(new Event("change"));
      }
      notify();
    } finally {
      restoring = false;
    }
    if (why) remember(why);
    return true;
  }
  function apply(look) {
    restoring = true;
    design.apply(look.brand);
    field("position").value = look.position;
    field("theme").value = look.theme;
    notify();
    restoring = false;
  }
  function step(n) {
    const target = history[at + n];
    if (!target || restoring) return;
    const announce =
      n < 0 ? "Undid " + history[at].label : "Redid " + target.label;
    if (full) {
      if (!load(JSON.parse(target.state))) return;
      at += n;
      // Keep the entry identical to what the editor now reads back.
      const now = snapshot();
      if (now) history[at].state = now;
      tools.announce(announce);
    } else {
      at += n;
      apply(JSON.parse(target.state));
    }
    controls();
    if (full) tools.touch();
  }
  $("undoStyle").onclick = () => step(-1);
  $("redoStyle").onclick = () => step(1);
  if (full && form) {
    const own = (t) => transient.has(t.id) || t.closest?.("[data-b17]");
    form.addEventListener("change", (e) => {
      if (!own(e.target)) remember(e);
    });
    form.addEventListener("input", (e) => {
      if (own(e.target) || restoring) return;
      clearTimeout(typing);
      typing = setTimeout(() => remember(e), 700);
    });
  } else {
    for (const id of ["quickDesign", "appearance"])
      $(id).addEventListener("change", remember);
    $("appearance").addEventListener("input", (e) => {
      if (e.target.id === "layout") remember();
    });
  }
  for (const [id, label] of Object.entries({
    heading: "Heading",
    message: "Disclosure",
    policy: "Privacy link",
  })) {
    const row = document.createElement("div");
    row.dataset.part = id;
    row.draggable = true;
    row.textContent = label;
    row.ondragstart = (e) => {
      dragged = row;
      e.dataTransfer.setData("text/plain", id);
    };
    row.ondragend = () => (dragged = null);
    row.ondragover = (e) => {
      if (dragged) e.preventDefault();
    };
    row.ondrop = (e) => {
      if (!dragged || dragged === row) return;
      e.preventDefault();
      if (
        dragged.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING
      )
        row.after(dragged);
      else row.before(dragged);
      dragged = null;
      remember("block order");
      notify();
    };
    for (const direction of ["up", "down"]) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = direction === "up" ? "↑" : "↓";
      b.setAttribute("aria-label", "Move " + label + " " + direction);
      b.onclick = () => {
        if (direction === "up") row.previousElementSibling?.before(row);
        else row.nextElementSibling?.after(row);
        remember("move " + label + " " + direction);
        notify();
        b.focus();
      };
      row.append(b);
    }
    order.append(row);
  }
  const modal = document.createElement("dialog");
  modal.className = "look-picker";
  modal.setAttribute("aria-label", "Banner templates");
  modal.innerHTML =
    '<header><h2>Choose a banner</h2><button type="button">Close</button></header><p>Changes appearance only. Your text, policies and logo stay in place.</p><div class="look-list"></div><a href="/banners.html" target="_blank" rel="noopener">Try the interactive gallery ↗</a>';
  modal.querySelector("button").onclick = () => modal.close();
  document.body.append(modal);
  cards(modal.querySelector(".look-list"), (look) => {
    const old = design.brand();
    remember();
    apply({
      ...look,
      brand: { ...look.brand, logo: old.logo, order: old.order },
    });
    remember("template " + look.name);
    modal.close();
  });
  $("browseLooks").onclick = () => modal.showModal();
  return {
    reset() {
      if (restoring) return;
      clearTimeout(typing);
      history = [];
      at = -1;
      controls();
      // populate() resets the studio after this call: read the baseline after it.
      if (full)
        queueMicrotask(() => {
          if (restoring) return;
          tools.reset();
          remember("initial");
        });
      else remember();
    },
    remember,
    forget: () => tools?.forget(),
  };
}
