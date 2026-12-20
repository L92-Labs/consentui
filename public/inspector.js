import { looks } from "./looks.js";
import { textContrast } from "./index.js";
const $ = (id) => document.getElementById(id);
export function inspector(editor, screen, notice, showBanner) {
  const width = $("bannerWidth"),
    margin = $("bannerMargin"),
    surface = $("surface"),
    ink = $("ink"),
    viewport = $("viewport");
  const links = [...$("inspectorHead").querySelectorAll("button")];
  function select(id) {
    for (const b of links)
      b.setAttribute("aria-pressed", String(b.dataset.sectionLink === id));
  }
  for (const b of links)
    b.onclick = () => {
      const id = b.dataset.sectionLink;
      if (id === "banner") {
        showBanner();
        editor.scrollTop = 0;
        $("chooseDesign").focus({ preventScroll: true });
        editor.scrollTop =
          $("quickDesign").getBoundingClientRect().top -
          $("inspectorHead").getBoundingClientRect().bottom;
      } else screen.querySelector('[data-edit="' + id + '"]').click();
      select(id);
    };
  editor.addEventListener("focusin", ({ target }) => {
    if (target.closest("#inspectorHead")) return;
    select(
      ["copyIntro", "copyTitle", "accent"].includes(target.id)
        ? target.id
        : target.name === "vendors"
          ? "copyIntro"
          : "banner",
    );
  });
  for (const id of ["undoStyle", "redoStyle"]) {
    const action = $(id).cloneNode(true);
    action.id = id + "Compact";
    action.onclick = () => $(id).click();
    $("inspectorHead").append(action);
    new MutationObserver(() => (action.disabled = $(id).disabled)).observe(
      $(id),
      { attributes: true, attributeFilter: ["disabled"] },
    );
  }
  $("chooseDesign").onclick = () => $("browseLooks").click();
  const buttons = [...$("deviceButtons").children];
  function devices() {
    for (const b of buttons)
      b.setAttribute(
        "aria-pressed",
        String(b.dataset.device === (viewport.value || "1024")),
      );
  }
  for (const b of buttons)
    b.onclick = () => {
      viewport.value = b.dataset.device;
      if (
        matchMedia("(max-width:599px)").matches &&
        !$("canvasStage").getClientRects().length
      )
        $("canvasToggle").click();
      viewport.dispatchEvent(new Event("change", { bubbles: true }));
    };
  viewport.addEventListener("change", devices);
  for (const el of [width, margin, surface, ink])
    el.oninput = () => {
      (el === ink ? surface : el).dataset.custom = "yes";
    };
  $("autoInk").onclick = () => {
    surface.dataset.custom = "";
    $("layout").dispatchEvent(new Event("input", { bubbles: true }));
  };
  function render() {
    const { layout, theme } = screen.dataset;
    const fixed = ["ribbon", "drawer"].includes(layout);
    const chosen = looks.find(
      (l) =>
        l.brand.layout === layout &&
        l.brand.accent === $("accent").value &&
        l.theme === theme,
    );
    $("designName").textContent =
      chosen?.name || $("layout").selectedOptions[0]?.textContent || "Custom";
    $("chooseDesign").style.setProperty("--tone", $("accent").value);
    width.disabled = margin.disabled = fixed;
    margin.disabled ||= layout === "modal";
    if (!width.dataset.custom)
      width.value = { compact: 368, concierge: 640, bar: 760 }[layout] || 448;
    $("widthValue").textContent = fixed
      ? "Fixed"
      : width.dataset.custom
        ? width.value + " px"
        : "Auto";
    $("marginValue").textContent = margin.disabled
      ? "Fixed"
      : margin.dataset.custom
        ? margin.value + " px"
        : "Auto";
    notice.style.width =
      width.dataset.custom && !fixed ? "min(100%, " + width.value + "px)" : "";
    notice.parentElement.style.padding =
      margin.dataset.custom && !margin.disabled
        ? "min(8cqw, " + margin.value + "px)"
        : "";
    if (!surface.dataset.custom) {
      const dark =
        theme === "dark" ||
        (theme === "auto" && matchMedia("(prefers-color-scheme:dark)").matches);
      surface.value = dark ? "#192521" : "#ffffff";
      ink.value = dark ? "#f3faf6" : "#192823";
    }
    notice.style.backgroundColor = surface.dataset.custom ? surface.value : "";
    notice.style.color = surface.dataset.custom ? ink.value : "";
    $("autoInk").disabled = !surface.dataset.custom;
    const ratio = textContrast(surface.value, ink.value);
    $("inkCheck").textContent =
      ratio.toFixed(1) + ":1" + (ratio < 4.5 ? " · Need 4.5:1" : "");
    $("inkCheck").classList.toggle("low", ratio < 4.5);
    for (const el of [surface, ink])
      el.parentNode.style.setProperty(
        "--hex",
        '"' + el.value.toUpperCase() + '"',
      );
    devices();
  }
  return {
    render,
    reset() {
      select("banner");
      render();
    },
  };
}
