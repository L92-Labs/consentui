import { resolveLocale, resolvePolicy, translations } from "./index.js";
const $ = (id) => document.getElementById(id);
export function projectCanvas(field, extra) {
  const screen = $("gScreen"),
    notice = $("gNotice"),
    pane = $("canvasPane"),
    editor = document.querySelector(".editor-main");
  const groups = [...editor.children].filter((e) => e.matches("details"));
  const targets = {
    name: "Project name",
    copyTitle: "Heading",
    copyIntro: "Introduction",
    vendors: "Vendor disclosure",
    privacyUrl: "Privacy policy URL",
    purposes: "Optional purposes",
    layout: "Layout",
    accent: "Action color",
  };
  let lang, policy;
  function toggle(show) {
    pane.classList.toggle("expanded", show);
    $("canvasToggle").textContent = show ? "Edit fields" : "Show canvas";
    $("canvasToggle").setAttribute("aria-expanded", String(show));
  }
  $("canvasToggle").onclick = () =>
    toggle(!pane.classList.contains("expanded"));
  function reveal(target) {
    toggle(false);
    for (
      let parent = target.parentElement;
      parent && parent !== editor;
      parent = parent.parentElement
    )
      if (parent.matches("details")) parent.open = true;
  }
  function focusField(target) {
    reveal(target);
    target.focus({ preventScroll: true });
    const rect = target.getBoundingClientRect(),
      bounds = editor.getBoundingClientRect();
    editor.scrollTop +=
      rect.top - bounds.top - (bounds.height - rect.height) / 2;
  }
  let validating = false;
  $("settings").addEventListener(
    "invalid",
    (e) => {
      if (validating) return;
      validating = true;
      reveal(e.target);
      queueMicrotask(() => {
        validating = false;
      });
    },
    true,
  );
  $("historyLink").onclick = () =>
    focusField($("versions").querySelector("summary"));
  $("draftLink").onclick = () => $("saveDraft").click();
  $("sitePicker").addEventListener("click", (e) => {
    if (e.target.closest("button")) $("sitePicker").hidePopover();
  });
  $("region").addEventListener("input", render);
  const parts = {};
  for (const button of screen.querySelectorAll("[data-edit]")) {
    const key = button.dataset.edit;
    parts[key] = button;
    button.title = "Edit " + targets[key].toLowerCase();
    button.setAttribute("aria-label", button.title);
    button.onmouseenter = button.onfocus = () => {
      $("canvasHint").textContent = button.title;
    };
    button.onmouseleave = button.onblur = () => {
      $("canvasHint").textContent = "Click the notice to edit";
    };
    button.onclick = () => {
      if (key === "copyTitle" || key === "copyIntro") {
        $("copyLang").value = lang;
        $("copyLang").dispatchEvent(new Event("change"));
      }
      if (policy.ruleId && (key === "purposes" || policy[key])) {
        const rules = field("rules");
        focusField(rules);
        const row = [...rules.value.matchAll(/"regions"\s*:/g)][
          policy.ruleId - 1
        ];
        if (row) {
          const start = rules.value.indexOf(
            '"' + key + '"',
            rules.value.lastIndexOf("{", row.index),
          );
          if (start >= 0)
            rules.setSelectionRange(start, start + key.length + 2);
        }
        return;
      }
      focusField(
        key === "purposes"
          ? $("purposes").querySelector("input")
          : $(key) || field(key),
      );
    };
  }
  function render() {
    const value = (name) => field(name).value.trim();
    let warning = "",
      copy;
    policy = {};
    try {
      const data = extra.read();
      copy = data.copy;
      policy = resolvePolicy(
        {
          ...data,
          rules: JSON.parse(value("rules") || "[]"),
          expiresInDays: Number(value("expiresInDays")),
        },
        $("region").value,
      );
    } catch {
      warning = "Incomplete settings · showing defaults";
    }
    lang = resolveLocale(policy.locale || value("locale") || "auto");
    const words = { ...translations[lang], ...copy?.[lang] };
    parts.name.textContent = value("name") || "Your site";
    $("canvasHost").textContent =
      value("origin").replace(/^https?:\/\//, "") || "example.com";
    parts.copyTitle.textContent = words.title;
    parts.copyIntro.textContent = words.intro;
    parts.vendors.textContent =
      policy.vendors || value("vendors") || "Add vendor disclosure";
    parts.privacyUrl.textContent = words.policy;
    parts.purposes.textContent = words.edit;
    parts.layout.textContent = words.reject;
    parts.accent.textContent = words.accept;
    screen.dataset.position = value("position");
    screen.dataset.layout = $("layout").value;
    screen.dataset.theme = value("theme");
    screen.style.maxWidth = $("viewport").value
      ? $("viewport").value + "px"
      : "";
    notice.lang = lang;
    notice.dir = "auto";
    notice.style.setProperty("--action", $("accent").value);
    notice.style.borderRadius = $("radius").value + "px";
    notice.style.fontFamily =
      { serif: "Georgia,serif", mono: "monospace" }[$("font").value] ||
      "system-ui";
    notice.style.padding =
      { compact: "12px", airy: "28px" }[$("spacing").value] || "20px";
    notice.style.boxShadow =
      { none: "none", deep: "0 14px 42px #0006" }[$("shadow").value] ||
      "0 5px 20px #0002";
    const count = policy.purposes?.length;
    $("canvasFacts").textContent =
      warning ||
      [
        policy.ruleId ? $("region").value : "",
        count + (count === 1 ? " purpose" : " purposes"),
        lang,
        policy.expiresInDays + " days",
        screen.dataset.layout,
      ]
        .filter(Boolean)
        .join(" · ");
  }
  function reset(project, sample) {
    toggle(false);
    for (const group of groups) {
      group.removeAttribute("name");
      group.open = false;
    }
    if (project)
      for (const group of groups)
        if (group.id !== "setupGuide") group.name = "notice-editor";
    $("g-disclosure").open = true;
    $("g-site").open = !project;
    $("setupGuide").open = !project || sample;
    $("draftLink").hidden = $("historyLink").hidden = $("versions").hidden;
    $("draftLink").disabled = $("saveDraft").disabled;
    editor.scrollTop = 0;
    if (!project) editor.prepend($("g-site"));
    else $("regional").after($("g-site"));
  }
  return { render, reset, focusField };
}

const canvas = $("hills"),
  ctx = canvas.getContext("2d");
function landscape() {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  if (!ctx) return;
  canvas.width = w * 2;
  canvas.height = h * 2;
  ctx.scale(2, 2);
  let seed = 1416;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  ctx.fillStyle = "#dfdfcb";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#c27d52";
  ctx.beginPath();
  ctx.arc(w * 0.766, h * 0.285, Math.min(w * 0.081, h * 0.112), 0, Math.PI * 2);
  ctx.fill();
  ["#b1bca5", "#899e87", "#607f70", "#436554", "#254c42", "#193a33"].forEach(
    (color, k) => {
      const hills = [];
      let noise = 0;
      for (let x = 0; x <= w + 2; x++) {
        const t = x / w;
        noise = 0.95 * noise + (rand() - 0.5) * 1.7;
        hills.push(
          h *
            (0.405 +
              k * 0.096 +
              0.068 * Math.sin(t * 5.8 + k * 2.64) +
              0.035 * Math.sin(t * 11 + k * 5) +
              0.012 * Math.sin(t * 34 + 6 * k)) +
            noise,
        );
      }
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      hills.forEach((y, x) => ctx.lineTo(x, y));
      ctx.lineTo(w, h);
      ctx.fill();
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = "#e0e4ce44";
      for (let j = 1; j < 65; j++) {
        ctx.beginPath();
        for (let x = 0; x <= w; x += 2)
          ctx.lineTo(
            x,
            hills[x] + j * 3.1 + Math.sin(x * 0.035 + j * 0.18) * j * 0.27,
          );
        ctx.stroke();
      }
    },
  );
  const pixels = ctx.getImageData(0, 0, w * 2, h * 2);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const noise = (rand() - 0.5) * 24;
    for (let j = 0; j < 3; j++) pixels.data[i + j] += noise;
  }
  ctx.putImageData(pixels, 0, 0);
}
new ResizeObserver(landscape).observe(canvas);
