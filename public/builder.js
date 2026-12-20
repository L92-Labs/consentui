import { cards } from "./looks.js";
const $ = (id) => document.getElementById(id);
export function builder(design, field, changed) {
  const order = $("blockOrder");
  let dragged,
    history = [],
    at = -1,
    restoring = false;
  function controls() {
    $("undoStyle").disabled = at <= 0;
    $("redoStyle").disabled = at >= history.length - 1;
  }
  function remember() {
    if (restoring) return;
    const item = JSON.stringify({
      brand: design.brand(),
      position: field("position").value,
      theme: field("theme").value,
    });
    if (item === history[at]) return;
    history.splice(at + 1);
    history.push(item);
    if (history.length > 50) history.shift();
    at = history.length - 1;
    controls();
  }
  function notify() {
    $("layout").dispatchEvent(new Event("input", { bubbles: true }));
    changed();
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
    if (!history[at + n]) return;
    at += n;
    apply(JSON.parse(history[at]));
    controls();
  }
  $("undoStyle").onclick = () => step(-1);
  $("redoStyle").onclick = () => step(1);
  for (const id of ["quickDesign", "appearance"])
    $(id).addEventListener("change", remember);
  $("appearance").addEventListener("input", (e) => {
    if (e.target.id === "layout") remember();
  });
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
    remember();
    modal.close();
  });
  $("browseLooks").onclick = () => modal.showModal();
  return {
    reset() {
      history = [];
      at = -1;
      remember();
    },
    remember,
  };
}
