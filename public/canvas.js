import { inspector } from "./inspector.js";
import { v3State } from "./builder3.js";
import { resolveLocale, resolvePolicy, translations } from "./index.js";
const $ = (id) => document.getElementById(id);
export function projectCanvas(field, extra, api) {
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
  const background = websitePreview(api);
  const photo = $("siteImage");
  // Zoom the editor replica with the capture. The separate review dialog
  // renders the real notice at native resolution, including media queries.
  new ResizeObserver(() => {
    notice.style.zoom =
      photo.hidden || !photo.width || !photo.clientWidth
        ? ""
        : String(Math.min(1, photo.clientWidth / photo.width));
  }).observe(photo);
  $("quickFind").querySelector("kbd").textContent = /Mac|iPhone|iPad/.test(
    navigator.platform,
  )
    ? "⌘ K"
    : "Ctrl K";
  for (const [id, icon] of Object.entries({
    appearance: "eye",
    regional: "globe",
    center: "key",
    versions: "clock",
    setupGuide: "check",
  })) {
    const svg = $("g-site-h").querySelector("svg").cloneNode(true);
    svg.querySelector("use").setAttribute("href", "#i-" + icon);
    $(id).querySelector("summary").prepend(svg);
  }
  for (const option of $("appearance").querySelectorAll("option")) {
    option.value = option.value;
    option.textContent =
      option.textContent[0].toUpperCase() + option.textContent.slice(1);
  }
  let lang, policy;
  const split = matchMedia("(max-width:599px) and (min-height:755px)");
  function toggle(show) {
    if (show) pane.classList.remove("fieldFocus");
    const stacked = split.matches && !pane.classList.contains("fieldFocus");
    background.show(show || stacked);
    pane.classList.toggle("expanded", show);
    $("canvasToggle").textContent = show
      ? "Edit fields"
      : stacked
        ? "Expand"
        : "Show canvas";
    $("canvasToggle").setAttribute("aria-expanded", String(show || stacked));
  }
  split.onchange = () => toggle(pane.classList.contains("expanded"));
  $("canvasToggle").onclick = () =>
    toggle(!pane.classList.contains("expanded"));
  function reveal(target) {
    pane.classList.add("fieldFocus");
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
  const panel = inspector(editor, screen, notice, () => {
    pane.classList.remove("fieldFocus");
    toggle(false);
  });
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
  let styled = [];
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
    for (const [el, prop] of styled) el.style.removeProperty(prop);
    styled = [];
    screen.dataset.position = value("position");
    screen.dataset.layout = $("layout").value;
    screen.dataset.theme = value("theme");
    screen.style.maxWidth = $("viewport").value
      ? $("viewport").value + "px"
      : "";
    $("hexValue").textContent = $("accent").value.toUpperCase();
    $("pxValue").textContent = $("radius").value + " px";
    notice.lang = lang;
    notice.style.fontSize = $("fontSize").value ? $("fontSize").value + "px" : "";
    notice.style.borderWidth = $("border").value ? $("border").value + "px" : "";
    const blocks = {
      heading: parts.copyTitle,
      message: parts.copyIntro.parentElement,
      policy: parts.privacyUrl,
    };
    const actions = notice.querySelector(".canvasActions");
    for (const row of $("blockOrder").children)
      notice.insertBefore(blocks[row.dataset.part], actions);
    notice.dir = "auto";
    notice.style.setProperty("--action", $("accent").value);
    notice.style.borderRadius = $("radius").value + "px";
    notice.style.fontFamily =
      { serif: "Georgia,serif", mono: "monospace" }[$("font").value] ||
      "system-ui";
    notice.style.padding =
      { compact: "12px", airy: "28px" }[$("spacing").value] || "20px";
    notice.style.setProperty("--inset", notice.style.padding);
    notice.style.boxShadow =
      { none: "none", deep: "0 14px 42px #0006" }[$("shadow").value] ||
      "0 5px 20px #0002";
    paint3();
    panel.render();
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
  // Builder 3.0 fields on the mock canvas: device style for the chosen
  // viewport, custom typeface, logo/illustration slots and safe part styles.
  function paint3() {
    const v = v3State.get() || {};
    const width = Number($("viewport").value);
    const device = !width || width >= 1024 ? "desktop" : width <= 640 ? "mobile" : "tablet";
    screen.dataset.device = device;
    const d = v.devices?.[device] ?? {};
    if (d.layout) screen.dataset.layout = d.layout;
    if (d.radius !== undefined) notice.style.borderRadius = d.radius + "px";
    if (d.fontSize) notice.style.fontSize = d.fontSize + "px";
    notice.style.textAlign = d.align === "center" ? "center" : "";
    if (v.typeface)
      notice.style.fontFamily =
        '"' + v.typeface.family + '",' + (notice.style.fontFamily || "system-ui");
    for (const old of notice.querySelectorAll(".b3-art")) old.remove();
    const media = { logo: $("logo").value.trim(), illustration: v.illustration };
    const order = v.order ?? [];
    for (const key of ["illustration", "logo"]) {
      const src = media[key];
      if (!src || (key === "illustration" && d.hideIllustration)) continue;
      if (!/^\/[a-zA-Z0-9_.\/-]{1,250}$/.test(src) || src.startsWith("//")) continue;
      const img = document.createElement("img");
      img.className = "b3-art";
      img.alt = "";
      img.src = src;
      img.dataset.block = key;
      const at = order.indexOf(key);
      const next = at >= 0 ? order.slice(at + 1).find((k) => k !== "logo" && k !== "illustration") : null;
      const before =
        { heading: parts.copyTitle, message: parts.copyIntro.parentElement, policy: parts.privacyUrl }[next] ??
        notice.firstElementChild;
      notice.insertBefore(img, at >= 0 ? before : notice.firstElementChild);
    }
    const targets = {
      dialog: [notice],
      heading: [parts.copyTitle],
      message: [parts.copyIntro.parentElement],
      policy: [parts.privacyUrl],
      button: [parts.purposes],
      primary: [parts.layout, parts.accent],
    };
    for (const [part, decls] of Object.entries(v.parts ?? {}))
      for (const el of targets[part] ?? [])
        for (const [prop, value] of Object.entries(decls)) {
          el.style.setProperty(prop, value);
          styled.push([el, prop]);
        }
  }
  function reset(project, sample) {
    background.reset(sample ? null : project);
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
    if (!project) $("inspectorHead").after($("g-site"));
    else $("regional").after($("g-site"));
    pane.classList.toggle("fieldFocus", !project);
    toggle(false);
    panel.reset();
  }
  return {
    render,
    reset,
    focusField,
    visible: background.visible,
    clear: () => background.reset(null),
  };
}

// One ephemeral image for the active project. No screenshot URL or pixels enter storage.
function websitePreview(api) {
  const frame = $("siteFrame"),
    controls = $("siteControls"),
    mode = $("backdrop"),
    path = $("pagePath"),
    image = $("siteImage"),
    state = $("captureState"),
    live = $("livePage"),
    small = matchMedia("(max-width:599px)");
  let project,
    active = false,
    opened = false,
    sequence = 0,
    loaded = "";
  function clear() {
    sequence++;
    frame.hidden = true;
    frame.removeAttribute("src");
    image.hidden = true;
    image.width = 0;
    image.parentElement.style.removeProperty("background-color");
    loaded = "";
    state.textContent = "";
    controls.removeAttribute("aria-busy");
  }
  function link() {
    const valid = /^\/(?!\/)[^?#\\\s]{0,300}$/.test(path.value);
    live.hidden = !valid;
    if (valid && project)
      live.href =
        project.config.origin + path.value + "#consentui-preview=" + project.id;
    return valid;
  }
  async function capture(force = false) {
    if (
      !active ||
      $("projectsView").hidden ||
      $("settings").hidden ||
      !project ||
      mode.value === "sample" ||
      (small.matches && !opened)
    )
      return;
    if (!link()) {
      state.textContent =
        "Enter a public path like /pricing without a query or fragment.";
      return;
    }
    if (mode.value === "live") {
      const url = project.config.origin + path.value;
      if (force || frame.src !== url) {
        clear();
        frame.src = url;
        frame.hidden = false;
        state.textContent =
          "Scripts off. If framing is blocked, choose Website.";
      }
      return;
    }
    const width =
      Number($("viewport").value) ||
      (small.matches ? 375 : innerWidth <= 900 ? 768 : 1440);
    const page = path.value,
      key = width + ":" + page;
    if (!force && loaded === key) return;
    clear();
    const ticket = sequence;
    loaded = key;
    controls.setAttribute("aria-busy", "true");
    state.textContent = "Capturing public page…";
    try {
      const blob = await api("projects/" + project.id + "/snapshot", "POST", {
        width,
        path: page,
      });
      if (ticket !== sequence) return;
      const bitmap = await createImageBitmap(blob);
      try {
        if (ticket !== sequence) return;
        image.width = bitmap.width;
        image.height = bitmap.height;
        const context = image.getContext("2d");
        context.drawImage(bitmap, 0, 0);
        // Continue the page below a short capture in its own bottom-edge color.
        const [r, g, b] = context.getImageData(1, bitmap.height - 1, 1, 1).data;
        image.parentElement.style.backgroundColor = `rgb(${r} ${g} ${b})`;
        image.hidden = false;
        state.textContent = "Website snapshot · " + width + " px";
      } finally {
        bitmap.close();
      }
    } catch (e) {
      if (ticket !== sequence) return;
      state.textContent =
        e.status === 429
          ? "Capture limit reached. Retry in a minute."
          : "Website unavailable · Showing sample. Refresh to retry.";
    } finally {
      if (ticket === sequence) controls.removeAttribute("aria-busy");
    }
  }
  mode.onchange = () => {
    if (
      mode.value === "live" &&
      !confirm(
        "Load this page directly from " +
          project.config.origin +
          "? Your browser will contact the site. Scripts and forms are disabled.",
      )
    )
      mode.value = "website";
    clear();
    capture();
  };
  $("updatePage").onclick = () => {
    if (mode.value === "sample") mode.value = "website";
    capture(true);
  };
  path.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("updatePage").click();
    }
  };
  path.oninput = () => {
    clear();
    link();
    state.textContent = "Refresh to preview this path.";
  };
  $("viewport").addEventListener("change", () => capture());
  $("projectsView").addEventListener("keydown", (e) => {
    if (e.key === "Escape" && opened && small.matches) {
      $("canvasToggle").click();
      $("canvasToggle").focus();
    }
  });
  small.addEventListener("change", () => capture());
  return {
    reset(next) {
      clear();
      project = next?.config.origin.startsWith("https://") ? next : null;
      controls.hidden = !project;
      $("canvasHost").hidden = !!project;
      $("siteOrigin").textContent = project
        ? new URL(project.config.origin).host
        : "";
      path.value = "/";
      mode.value = "website";
      link();
      if (project) queueMicrotask(() => capture());
    },
    show(value) {
      opened = value;
      if (value) capture();
      else if (small.matches && mode.value === "live") clear();
    },
    visible(value) {
      active = value;
      if (value) queueMicrotask(() => capture());
      else if (mode.value === "live") clear();
    },
  };
}
