import {
  translations,
  mountConsent,
  resolveLocale,
  resolvePolicy,
} from "./index.js";

// Each notice gets its own viewport so media queries and modal positioning
// use the selected device width. No saved choices or installed tags run here.
export function compareNotices(current, draft, region, width, photo) {
  const modal = document.createElement("dialog");
  modal.className = "notice-compare";
  modal.setAttribute("aria-label", "Compare notices");
  const add = (parent, tag, text = "") => {
    const child = document.createElement(tag);
    child.textContent = text;
    parent.append(child);
    return child;
  };
  const head = add(modal, "header");
  add(head, "h2", "Review changes");
  const close = add(head, "button", "Back to editing");
  close.onclick = () => modal.close();
  const picker = add(modal, "div");
  picker.className = "compare-controls";
  const device = add(picker, "select");
  device.setAttribute("aria-label", "Comparison device");
  for (const [w, name] of [
    [375, "Mobile"],
    [768, "Tablet"],
    [1024, "Desktop"],
    [1440, "Wide desktop"],
  ])
    device.add(new Option(name + " · " + w + " px", w));
  device.add(new Option("All devices", "all"));
  device.value = String(
    width ||
      (!photo.hidden && [375, 768, 1024, 1440].includes(photo.width)
        ? photo.width
        : 1024),
  );
  const market = add(picker, "select");
  market.setAttribute("aria-label", "Comparison region");
  market.add(new Option("Default region", ""));
  for (const code of new Set(
    [
      region,
      ...[current, draft].flatMap(
        (c) => c?.rules?.flatMap((r) => r.regions) || [],
      ),
    ].filter(Boolean),
  ))
    market.add(new Option(code, code));
  market.value = region;
  const language = add(picker, "select");
  language.setAttribute("aria-label", "Comparison language");
  language.add(new Option("Configured language", ""));
  const names = new Intl.DisplayNames("en", { type: "language" });
  for (const code of Object.keys(translations).sort())
    language.add(new Option(names.of(code) + " · " + code, code));
  const switches = add(picker, "div");
  switches.className = "compare-switches";
  function toggle(label) {
    const row = add(switches, "label");
    const box = add(row, "input");
    box.type = "checkbox";
    row.append(" " + label);
    return box;
  }
  const draftOnly = toggle("Draft preview");
  const settings = toggle("Show choices");
  const gpc = toggle("Simulate GPC");
  if (navigator.globalPrivacyControl === true) {
    gpc.checked = gpc.disabled = true;
    gpc.parentElement.append(" (browser signal)");
  }
  const info = add(modal, "p");
  info.className = "hint";
  const grid = add(modal, "div");
  grid.className = "compare-pair";
  const diff = add(modal, "div");
  diff.className = "compare-list";
  const active = [];
  function clear() {
    for (const dispose of active.splice(0)) dispose();
    grid.replaceChildren();
    diff.replaceChildren();
  }
  function draw(event) {
    clear();
    const multi = device.value === "all";
    grid.classList.toggle("all-devices", multi);
    const withPhoto = !photo.hidden && photo.width === Number(device.value);
    info.textContent = multi
      ? "Draft at three viewport sizes. Select a single device to compare revisions."
      : withPhoto
        ? "Same website capture for both notices."
        : "Neutral background · Select the captured width to compare on your website.";
    if (gpc.checked) info.textContent += " GPC locks marketing where enabled.";
    diff.hidden = draftOnly.checked;
    const effective = (c) => ({ ...c, ...resolvePolicy(c, market.value) });
    const after = effective(draft),
      before = current && effective(current);
    const width = Number(device.value);
    for (const [label, c, w] of multi
      ? [
          ["Desktop", after, 1024],
          ["Tablet", after, 768],
          ["Mobile", after, 375],
        ]
      : [
          ["Published", draftOnly.checked ? null : before, width],
          ["Draft", after, width],
        ]) {
      const h = w === 375 ? 812 : w === 768 ? 1024 : 900;
      if (!c) continue;
      const col = add(grid, "section");
      add(col, "h3", label);
      const locale = language.value || resolveLocale(c.locale);
      const rtl = locale === "ar" || locale === "he";
      add(
        col,
        "small",
        locale +
          (rtl ? " · RTL" : " · LTR") +
          (c.copy?.[locale] ? " · Custom wording" : " · Default wording"),
      );
      const stage = add(col, "div");
      stage.className = "compare-stage";
      stage.style.maxWidth = w + "px";
      const frame = add(stage, "iframe");
      frame.title = label + " notice";
      frame.inert = true;
      frame.width = w;
      frame.height = h;
      const doc = frame.contentDocument;
      doc.documentElement.lang = locale;
      doc.documentElement.dir = rtl ? "rtl" : "ltr";
      doc.addEventListener("keydown", modal.onkeydown, true);
      doc.documentElement.style.overflow = "hidden";
      const sheet = add(doc.head, "link");
      sheet.rel = "stylesheet";
      sheet.href = new URL("/style.css", location.href).href;
      doc.body.style.margin = "0";
      doc.body.style.background = withPhoto
        ? photo.parentElement.style.backgroundColor
        : "#dde5df";
      if (withPhoto) {
        const canvas = add(doc.body, "canvas");
        canvas.width = w;
        canvas.height = photo.height;
        canvas.getContext("2d").drawImage(photo, 0, 0);
      }
      const demo = mountConsent(
        {
          ...c,
          volatile: true,
          storageKey: "compare",
          policyVersion: "preview",
          locale,
          gpcSignal: gpc.checked,
          messages: c.copy?.[locale],
          onChange() {},
        },
        doc.body,
      );
      if (settings.checked) demo.open();
      const resize = new ResizeObserver(() => {
        const scale = Math.min(1, stage.clientWidth / w);
        frame.style.transform = "scale(" + scale + ")";
        stage.style.height = h * scale + "px";
      });
      resize.observe(stage);
      active.push(() => {
        resize.disconnect();
        demo.destroy();
      });
    }
    // Opening a notice in an iframe can move focus into that document.
    (event?.currentTarget || close).focus({ preventScroll: true });
    if (!before) {
      add(diff, "p", "First publication. No live revision yet.");
      return;
    }
    for (const key of new Set([
      ...Object.keys(before),
      ...Object.keys(after),
    ])) {
      const a = before[key],
        b = after[key];
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      const row = add(diff, "details");
      add(
        row,
        "summary",
        key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()),
      );
      for (const [title, value] of [
        ["Published", a],
        ["Draft", b],
      ]) {
        add(row, "b", title);
        add(
          row,
          "pre",
          typeof value === "string"
            ? value
            : (JSON.stringify(value, null, 2) ?? "Unset"),
        );
      }
    }
    if (!diff.children.length) add(diff, "p", "No changes in this revision.");
  }
  for (const control of [device, market, language, draftOnly, settings, gpc])
    control.onchange = draw;
  modal.onkeydown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      modal.close();
    }
  };
  modal.onclose = () => {
    clear();
    modal.remove();
  };
  document.body.append(modal);
  modal.showModal();
  try {
    draw();
  } catch (error) {
    modal.close();
    throw error;
  }
}
