// Visual builder 3.0 (ConsentUI 1.9). Edits the brand fields that have no
// 1.8 control: composition with logo and illustration, custom typeface,
// device styles, preference styles, safe part styles and design presets.
// Everything is stored in the brand (design.v3()), so saved configs, undo,
// drafts and the visitor SDK all see the same design. See BUILDER.md.
import {
  auditBrand,
  contrastWithWhite,
  safeCss,
  safeDeclarations,
  textContrast,
  validBrand,
} from "./index.js";
const $ = (id) => document.getElementById(id);
const base = ["heading", "message", "policy"];
const names = {
  heading: "Heading",
  message: "Introduction",
  policy: "Policy link",
  logo: "Logo",
  illustration: "Illustration",
};
export const assets = {
  fonts: [{ family: "Schibsted Grotesk", src: "/schibsted.woff2" }],
  illustrations: ["shield", "cookie", "leaf", "wave", "stars", "lock"].map(
    (n) => "/b3/" + n + ".svg",
  ),
  logos: ["aster", "north", "pixel"].map((n) => "/b3/logo-" + n + ".svg"),
};
const partNames = {
  dialog: "Notice",
  heading: "Heading",
  message: "Introduction",
  policy: "Policy link",
  button: "Secondary buttons",
  primary: "Accept and reject buttons",
  preferences: "Preferences list",
  launcher: "Settings launcher",
};
const PRESETS = "cu-b3-presets";
// Shared with canvas.js so the mock canvas renders the same 3.0 fields.
let current = () => ({});
export const v3State = { get: () => current() };
function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}
function select(label, options, value = "") {
  const s = el("select");
  s.setAttribute("aria-label", label);
  for (const [v, t] of options) s.add(new Option(t, v));
  s.value = value;
  return s;
}
function row(text, control) {
  const l = el("label", { className: "b3-row" }, el("span", { textContent: text }));
  l.append(control);
  return l;
}
/** Parse "prop: value" lines. Returns { decls } or { error }. */
export function parseDecls(text) {
  const decls = {};
  for (const raw of text.split(/\n|;/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([a-z-]+)\s*:\s*(.+)$/.exec(line);
    if (!m) return { error: "Write each style as property: value" };
    const [, prop, value] = m;
    if (!Object.hasOwn(safeCss, prop))
      return { error: prop + " is not in the safe style list" };
    decls[prop] = value.trim();
    if (!safeDeclarations({ [prop]: decls[prop] }))
      return { error: prop + ": " + decls[prop] + " is not allowed" };
  }
  return { decls };
}
// ---------- Palette from a site screenshot (design tools v2) ----------
// Everything runs in this tab: the file is decoded with createImageBitmap,
// sampled on a small canvas and dropped. Nothing is uploaded or stored.
const hex = (r, g, b) =>
  "#" + [r, g, b].map((n) => Math.round(n).toString(16).padStart(2, "0")).join("");
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function hsl([r, g, b]) {
  (r /= 255), (g /= 255), (b /= 255);
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    l = (max + min) / 2,
    d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h =
    max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function fromHsl([h, s, l]) {
  const c = (1 - Math.abs(2 * l - 1)) * s,
    x = c * (1 - Math.abs(((h / 60) % 2) - 1)),
    m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return hex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}
/** Dominant colors of RGBA pixels: [{ hex, share, sat, light }], largest first. */
export function extractColors(data, max = 8) {
  const buckets = new Map();
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const b = buckets.get(key) ?? [0, 0, 0, 0];
    b[0] += data[i];
    b[1] += data[i + 1];
    b[2] += data[i + 2];
    b[3]++;
    buckets.set(key, b);
    total++;
  }
  const clusters = [];
  for (const [r, g, b, n] of [...buckets.values()].sort((a, b) => b[3] - a[3])) {
    const c = [r / n, g / n, b / n];
    const near = clusters.find((k) => Math.hypot(k.c[0] - c[0], k.c[1] - c[1], k.c[2] - c[2]) < 36);
    if (near) {
      for (let j = 0; j < 3; j++) near.c[j] = (near.c[j] * near.n + c[j] * n) / (near.n + n);
      near.n += n;
    } else clusters.push({ c, n });
  }
  return clusters
    .sort((a, b) => b.n - a.n)
    .filter((k) => k.n / total >= 0.002)
    .slice(0, max)
    .map(({ c, n }) => {
      const [, sat, light] = hsl(c);
      return { hex: hex(...c), share: n / total, sat, light };
    });
}
/** Darken a color, keeping its hue, until white text on it reaches 4.5:1. */
export function accessibleAccent(h) {
  const [hue, s, l0] = hsl(rgb(h));
  let l = l0,
    out = h;
  while (contrastWithWhite(out) < 4.6 && l > 0) {
    l = Math.max(0, l - 0.02);
    out = fromHsl([hue, s, l]);
  }
  return out;
}
// A dark surface has more contrast with white than with black.
const isDark = (h) => contrastWithWhite(h) > textContrast(h, "#000000");
function legibleInk(surface, ink) {
  const target = isDark(surface) ? [255, 255, 255] : [12, 12, 14];
  let c = rgb(ink),
    out = ink;
  for (let t = 0.1; textContrast(surface, out) < 7 && t <= 1.001; t += 0.1)
    out = hex(...c.map((v, i) => v + (target[i] - v) * t));
  return out;
}
/** Up to 4 accessible palettes ({ accent, source, surface, ink, ratios }). */
export function suggestPalettes(colors) {
  if (!colors.length) return [];
  const surfaceColor = colors.find((c) => c.sat < 0.2 && c.share >= 0.1) ?? colors[0];
  const surface = surfaceColor.hex;
  const inkPick = colors
    .filter((c) => c !== surfaceColor)
    .sort((a, b) => textContrast(surface, b.hex) - textContrast(surface, a.hex))[0];
  const fallbackInk = isDark(surface) ? "#f4f4f6" : "#16161a";
  const ink = legibleInk(
    surface,
    inkPick && textContrast(surface, inkPick.hex) >= 3 ? inkPick.hex : fallbackInk,
  );
  const picks = [];
  const hues = [];
  const candidates = colors
    .filter((c) => c !== surfaceColor && c.sat >= 0.25 && c.light > 0.08 && c.light < 0.92)
    .sort((a, b) => b.share * (0.5 + b.sat) - a.share * (0.5 + a.sat));
  for (const c of candidates) {
    const hue = hsl(rgb(c.hex))[0];
    if (hues.some((h) => Math.min(Math.abs(h - hue), 360 - Math.abs(h - hue)) < 24)) continue;
    hues.push(hue);
    picks.push(c.hex);
    if (picks.length === 4) break;
  }
  if (!picks.length)
    picks.push(
      [...colors].sort((a, b) => a.light - b.light).find((c) => c !== surfaceColor)?.hex ?? ink,
    );
  const seen = new Set();
  return picks
    .map((source) => {
      const accent = accessibleAccent(source);
      return {
        accent,
        source,
        adjusted: accent !== source,
        surface,
        ink,
        theme: isDark(surface) ? "dark" : "light",
        ratios: { accent: contrastWithWhite(accent), text: textContrast(surface, ink) },
      };
    })
    .filter((p) => !seen.has(p.accent) && seen.add(p.accent));
}
/** Decode and sample an image File or Blob in this tab. Returns colors + canvas. */
export async function readScreenshot(file, side = 160) {
  if (!file || !/^image\/(png|jpeg|webp|gif)$/.test(file.type))
    throw Error("Choose a PNG, JPEG, WebP or GIF screenshot");
  if (file.size > 20 * 1024 * 1024) throw Error("Choose a screenshot under 20 MB");
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw Error("This browser cannot read that image");
  }
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { colors: extractColors(data), canvas };
}
export function builder3({ design, changed, form }) {
  if (!design?.v3 || $("builder3")) return null;
  const anchor = $("appearance");
  if (!anchor) return null;
  if (!document.querySelector('link[href$="builder3.css"]'))
    document.head.append(el("link", { rel: "stylesheet", href: "builder3.css" }));
  let v = design.v3();
  current = () => v;
  const live = el("p", { className: "b3-live", role: "status" });
  live.setAttribute("aria-live", "polite");
  const say = (t) => (live.textContent = t);
  const panel = el("details", { id: "builder3", className: "fold" });
  panel.append(
    el(
      "summary",
      {},
      el(
        "span",
        { className: "fold-title", textContent: "Builder 3.0" },
        el("span", {
          className: "fold-sub",
          textContent: "Composition, fonts, devices, preferences, accessibility",
        }),
      ),
    ),
  );
  anchor.after(panel);
  // Each control commits v3 before the form's own input listeners run, so the
  // preview, undo history and drafts read the new design.
  function commit(label, quiet) {
    const next = structuredClone(v);
    for (const k of Object.keys(next))
      if (
        next[k] === undefined ||
        (typeof next[k] === "object" && !Array.isArray(next[k]) && !Object.keys(next[k]).length)
      )
        delete next[k];
    v = next;
    design.setV3(v);
    audit();
    if (!quiet) {
      changed?.();
      $("layout")?.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (label) say(label);
  }
  // Raw keystrokes stay inside the panel; commit() announces finished changes.
  panel.addEventListener("input", (e) => e.stopPropagation());

  // ---------- Composition (drag and drop + keyboard) ----------
  const comp = el("ol", { className: "b3-compose", id: "b3Compose" });
  comp.setAttribute("aria-label", "Notice composition. Alt+Arrow keys move the focused block.");
  function order() {
    if (v.order) return v.order;
    return [...$("blockOrder").children].map((e) => e.dataset.part);
  }
  function available() {
    const b = design.brand();
    return {
      logo: !!b.logo,
      illustration: !!b.illustration,
    };
  }
  function setOrder(next, label) {
    const has = (k) => next.includes(k);
    const plain = next.filter((k) => base.includes(k));
    for (const id of plain) {
      const r = $("blockOrder").querySelector('[data-part="' + id + '"]');
      if (r) $("blockOrder").append(r);
    }
    if (has("logo") || has("illustration")) v.order = next;
    else delete v.order;
    commit(label);
    paintComp();
  }
  function full() {
    const now = order();
    const out = [...now];
    const a = available();
    if (a.logo && !out.includes("logo")) out.unshift("logo");
    if (a.illustration && !out.includes("illustration"))
      out.splice(out.includes("logo") ? 1 : 0, 0, "illustration");
    return out.filter((k) => base.includes(k) || a[k]);
  }
  let dragged;
  function paintComp(focus) {
    // Re-rendering must not drop keyboard focus from the moved block.
    const active = document.activeElement;
    if (!focus && comp.contains(active))
      focus = active.closest(".b3-block")?.dataset.block;
    const list = full();
    comp.replaceChildren(
      ...list.map((key, i) => {
        const item = el("li", { className: "b3-block", tabIndex: 0, draggable: true });
        item.dataset.block = key;
        item.setAttribute("aria-label", names[key] + ", position " + (i + 1) + " of " + list.length);
        const up = el("button", { type: "button", textContent: "↑", disabled: i === 0 });
        up.setAttribute("aria-label", "Move " + names[key] + " up in composition");
        const down = el("button", { type: "button", textContent: "↓", disabled: i === list.length - 1 });
        down.setAttribute("aria-label", "Move " + names[key] + " down in composition");
        const move = (d) => {
          const next = [...list];
          const j = i + d;
          if (j < 0 || j >= next.length) return;
          [next[i], next[j]] = [next[j], next[i]];
          setOrder(next, names[key] + " moved to position " + (j + 1));
          paintComp(key);
        };
        up.onclick = () => move(-1);
        down.onclick = () => move(1);
        item.onkeydown = (e) => {
          if (e.target !== item) return;
          if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
            e.preventDefault();
            move(e.key === "ArrowUp" ? -1 : 1);
          }
        };
        item.ondragstart = (e) => {
          dragged = key;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", key);
          item.classList.add("dragging");
        };
        item.ondragend = () => item.classList.remove("dragging");
        item.ondragover = (e) => {
          e.preventDefault();
          item.classList.add("over");
        };
        item.ondragleave = () => item.classList.remove("over");
        item.ondrop = (e) => {
          e.preventDefault();
          const from = dragged || e.dataTransfer.getData("text/plain");
          if (!from || from === key) return;
          const next = list.filter((k) => k !== from);
          next.splice(next.indexOf(key) + (list.indexOf(from) < i ? 1 : 0), 0, from);
          setOrder(next, names[from] + " moved to position " + (next.indexOf(from) + 1));
        };
        item.append(el("span", { className: "b3-grip", textContent: "⋮⋮", ariaHidden: "true" }), el("span", { textContent: names[key] }), up, down);
        return item;
      }),
    );
    if (focus) comp.querySelector('[data-block="' + focus + '"]')?.focus();
  }
  new MutationObserver(() => {
    // The 1.6 three-block list was reordered: keep logo/illustration slots.
    if (!v.order) return paintComp();
    const plain = [...$("blockOrder").children].map((e) => e.dataset.part);
    let i = 0;
    const merged = v.order.map((k) => (base.includes(k) ? plain[i++] : k));
    if (merged.join() !== v.order.join()) {
      v.order = merged;
      commit("Composition updated", true);
    }
    paintComp();
  }).observe($("blockOrder"), { childList: true });

  // ---------- Assets: typeface, logo, illustration ----------
  const family = el("input", { type: "text", maxLength: 40, placeholder: "Inherit font" });
  family.setAttribute("aria-label", "Custom font family");
  family.setAttribute("list", "b3Fonts");
  const fontList = el("datalist", { id: "b3Fonts" });
  for (const f of assets.fonts) fontList.append(new Option(f.family, f.family));
  const fontSrc = el("input", { type: "text", maxLength: 250, placeholder: "/fonts/brand.woff2" });
  fontSrc.setAttribute("aria-label", "Font file path (same site, .woff2)");
  const fallback = select("Font fallback", [["", "Fallback: notice font"], ["system", "Sans"], ["serif", "Serif"], ["mono", "Mono"]]);
  const art = select("Illustration", [["", "No illustration"], ...assets.illustrations.map((p) => [p, p.split("/").pop().replace(".svg", "")]), ["custom", "Custom path…"]]);
  const artPath = el("input", { type: "text", maxLength: 250, placeholder: "/images/notice.svg", hidden: true });
  artPath.setAttribute("aria-label", "Illustration path (same site)");
  const logos = select("Sample logo", [["", "Logo gallery…"], ...assets.logos.map((p) => [p, p.split("/").pop().replace(/^logo-|\.svg$/g, "")])]);
  const fontMsg = el("p", { className: "hint b3-msg" });
  function typeface() {
    const name = family.value.trim();
    const known = assets.fonts.find((f) => f.family === name);
    if (known && !fontSrc.value) fontSrc.value = known.src;
    if (!name) {
      delete v.typeface;
      fontMsg.textContent = "";
      return commit("Custom font removed");
    }
    const t = { family: name };
    if (fontSrc.value.trim()) t.src = fontSrc.value.trim();
    if (fallback.value) t.fallback = fallback.value;
    const test = { ...design.brand(), typeface: t };
    if (!validBrand(test)) {
      fontMsg.textContent = "Use letters, digits and spaces, and a same-site .woff2 or .woff path.";
      return;
    }
    fontMsg.textContent = "";
    v.typeface = t;
    commit("Font " + name + " applied");
  }
  for (const c of [family, fontSrc, fallback]) c.addEventListener("change", typeface);
  function illustration() {
    artPath.hidden = art.value !== "custom";
    const p = art.value === "custom" ? artPath.value.trim() : art.value;
    if (!p) {
      delete v.illustration;
      if (v.order) v.order = v.order.filter((k) => k !== "illustration");
      if (v.order?.length === 3) delete v.order;
    } else if (validBrand({ ...design.brand(), illustration: p })) v.illustration = p;
    else return say("Use a same-site image path such as /images/notice.svg");
    commit(p ? "Illustration added" : "Illustration removed");
    paintComp();
  }
  art.addEventListener("change", illustration);
  artPath.addEventListener("change", illustration);
  logos.addEventListener("change", () => {
    if (!logos.value) return;
    const input = $("logo");
    input.value = logos.value;
    logos.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    paintComp();
    say("Logo added");
  });
  $("logo")?.addEventListener("input", () => setTimeout(paintComp));

  // ---------- Palette from a screenshot (local only) ----------
  const shot = el("input", {
    type: "file",
    id: "b3Shot",
    className: "b3-file",
    accept: "image/png,image/jpeg,image/webp,image/gif",
  });
  shot.setAttribute("aria-describedby", "b3ShotHelp");
  const zone = el(
    "label",
    { className: "b3-drop", id: "b3Drop" },
    el("strong", { textContent: "Choose a site screenshot" }),
    el("span", { textContent: "or drop or paste one here" }),
    shot,
  );
  const shotHelp = el("p", {
    className: "hint b3-msg",
    id: "b3ShotHelp",
    textContent:
      "Read in this browser only. The image is never uploaded, saved or sent.",
  });
  const shotView = el("figure", { className: "b3-shot", hidden: true });
  const found = el("ul", { className: "b3-found", id: "b3Found" });
  found.setAttribute("aria-label", "Main colors in the screenshot");
  const palList = el("ul", { className: "b3-palette", id: "b3Palette" });
  palList.setAttribute("aria-label", "Accessible palette suggestions");
  const clearShot = el("button", {
    type: "button",
    id: "b3ClearShot",
    textContent: "Clear screenshot",
    hidden: true,
  });
  const swatch = (color, label) => {
    const s = el("span", { className: "b3-sw", title: label + " " + color });
    s.style.setProperty("background-color", color);
    s.setAttribute("aria-hidden", "true");
    return s;
  };
  function setField(id, value) {
    const input = $(id);
    if (!input) return;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function usePalette(p, all) {
    let b;
    try {
      b = design.brand();
    } catch {
      b = {};
    }
    const next = all
      ? { ...b, accent: p.accent, surface: p.surface, ink: p.ink }
      : { ...b, accent: p.accent };
    if (!validBrand(next)) return say("That palette fails a contrast check");
    if (all) {
      setField("surface", p.surface);
      setField("ink", p.ink);
    }
    setField("accent", p.accent);
    say(
      all
        ? "Palette applied: accent " + p.accent + ", background " + p.surface + ", text " + p.ink
        : "Accent " + p.accent + " applied",
    );
  }
  function paintShot(colors, canvas) {
    canvas.setAttribute("aria-hidden", "true");
    shotView.replaceChildren(
      canvas,
      el("figcaption", {
        className: "hint b3-msg",
        textContent: "Sampled at " + canvas.width + " × " + canvas.height + " px in this tab",
      }),
    );
    shotView.hidden = clearShot.hidden = false;
    found.replaceChildren(
      ...colors.map((c) => {
        const li = el("li", {}, swatch(c.hex, "Color"));
        li.append(el("span", { textContent: c.hex + " · " + Math.max(1, Math.round(c.share * 100)) + "%" }));
        li.dataset.hex = c.hex;
        return li;
      }),
    );
    const palettes = suggestPalettes(colors);
    palList.replaceChildren(
      ...palettes.map((p, i) => {
        const li = el("li", { className: "b3-pal" });
        li.dataset.accent = p.accent;
        li.dataset.surface = p.surface;
        li.dataset.ink = p.ink;
        const text = el(
          "span",
          { className: "b3-pal-text" },
          el("b", { textContent: "Accent " + p.accent }),
          el("small", {
            textContent:
              "Buttons " + p.ratios.accent.toFixed(1) + ":1 · text " + p.ratios.text.toFixed(1) + ":1" +
              (p.adjusted ? " · darkened from " + p.source + " to reach 4.5:1" : ""),
          }),
        );
        const one = el("button", { type: "button", textContent: "Use accent" });
        one.setAttribute("aria-label", "Use accent " + p.accent + " (suggestion " + (i + 1) + ")");
        one.onclick = () => usePalette(p, false);
        const all = el("button", { type: "button", textContent: "Use all" });
        all.setAttribute(
          "aria-label",
          "Use accent " + p.accent + ", background " + p.surface + " and text " + p.ink + " (suggestion " + (i + 1) + ")",
        );
        all.onclick = () => usePalette(p, true);
        li.append(
          el("span", { className: "b3-sws" }, swatch(p.accent, "Accent"), swatch(p.surface, "Background"), swatch(p.ink, "Text")),
          text,
          el("span", { className: "b3-pal-act" }, one, all),
        );
        return li;
      }),
    );
    say(
      palettes.length
        ? palettes.length + " accessible palettes suggested from the screenshot"
        : "No usable colors found in that screenshot",
    );
  }
  let shotJob = 0;
  async function analyse(file) {
    if (!file) return;
    const job = ++shotJob;
    shotHelp.textContent = "Reading the screenshot in this browser…";
    try {
      const { colors, canvas } = await readScreenshot(file);
      if (job !== shotJob) return;
      paintShot(colors, canvas);
      shotHelp.textContent =
        "Read in this browser only. The image is never uploaded, saved or sent.";
    } catch (e) {
      if (job !== shotJob) return;
      shotHelp.textContent = e.message + ". Nothing was uploaded.";
      say(e.message);
    }
  }
  shot.addEventListener("change", () => {
    const file = shot.files[0];
    shot.value = "";
    analyse(file);
  });
  zone.addEventListener("dragover", (e) => {
    e.preventDefault();
    zone.classList.add("over");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("over"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    zone.classList.remove("over");
    analyse([...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith("image/")));
  });
  zone.addEventListener("paste", (e) => {
    const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
    if (!file) return;
    e.preventDefault();
    analyse(file);
  });
  clearShot.onclick = () => {
    shotJob++;
    shotView.replaceChildren();
    shotView.hidden = clearShot.hidden = true;
    found.replaceChildren();
    palList.replaceChildren();
    say("Screenshot cleared");
    shot.focus();
  };

  // ---------- Device styles ----------
  const deviceTabs = el("div", { className: "b3-seg", role: "radiogroup" });
  deviceTabs.setAttribute("aria-label", "Device");
  let device = "mobile";
  const dLayout = select("Layout on this device", [["", "Same layout"], ...["panel", "bar", "modal", "drawer", "concierge", "ribbon", "compact"].map((l) => [l, l])]);
  const num = (label, min, max) => {
    const i = el("input", { type: "number", min, max, step: 1, placeholder: "Same" });
    i.setAttribute("aria-label", label);
    return i;
  };
  const dRadius = num("Corner radius on this device", 0, 32);
  const dSize = num("Text size on this device", 14, 20);
  const dWidth = num("Width on this device", 280, 760);
  const dMargin = num("Margin on this device", 0, 40);
  const dSpacing = select("Spacing on this device", [["", "Same spacing"], ["compact", "Compact"], ["regular", "Regular"], ["airy", "Airy"]]);
  const dAlign = select("Alignment on this device", [["", "Start aligned"], ["center", "Centered"]]);
  const dHide = el("input", { type: "checkbox" });
  const dControls = { layout: dLayout, radius: dRadius, fontSize: dSize, width: dWidth, margin: dMargin, spacing: dSpacing, align: dAlign };
  for (const [d, text] of [["mobile", "Phone"], ["tablet", "Tablet"], ["desktop", "Desktop"]]) {
    const b = el("button", { type: "button", textContent: text });
    b.dataset.device = d;
    b.setAttribute("role", "radio");
    b.onclick = () => {
      device = d;
      paintDevice();
      const width = { mobile: "375", tablet: "768", desktop: "1024" }[d];
      const vp = $("viewport");
      if (vp && vp.value !== width) {
        vp.value = width;
        vp.dispatchEvent(new Event("change", { bubbles: true }));
        vp.dispatchEvent(new Event("input", { bubbles: true }));
      }
      say(text + " styles");
    };
    b.onkeydown = (e) => {
      const all = [...deviceTabs.children];
      const i = all.indexOf(b);
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const n = all[(i + (e.key === "ArrowRight" ? 1 : all.length - 1)) % all.length];
        n.focus();
        n.click();
      }
    };
    deviceTabs.append(b);
  }
  function paintDevice() {
    for (const b of deviceTabs.children) {
      const on = b.dataset.device === device;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
      b.dataset.set = v.devices?.[b.dataset.device] ? "yes" : "";
    }
    const d = v.devices?.[device] ?? {};
    for (const [k, c] of Object.entries(dControls)) c.value = d[k] ?? "";
    dHide.checked = !!d.hideIllustration;
  }
  function deviceChange() {
    const d = {};
    for (const [k, c] of Object.entries(dControls)) {
      if (c.value === "") continue;
      d[k] = c.type === "number" ? Number(c.value) : c.value;
    }
    if (dHide.checked) d.hideIllustration = true;
    const devices = { ...(v.devices ?? {}) };
    if (Object.keys(d).length) devices[device] = d;
    else delete devices[device];
    if (!validBrand({ ...design.brand(), devices })) return say("Check the device values: they are out of range");
    v.devices = devices;
    commit(device + " style updated");
    paintDevice();
  }
  for (const c of [...Object.values(dControls), dHide]) c.addEventListener("change", deviceChange);

  // ---------- Preference styles ----------
  const pControl = select("Preference control", [["", "Switch (default)"], ["checkbox", "Checkbox"], ["pill", "Pill chips"]]);
  const pCards = el("input", { type: "checkbox" });
  const pCols = select("Preference columns", [["", "One column"], ["2", "Two columns"]]);
  function prefs() {
    const p = {};
    if (pControl.value) p.control = pControl.value;
    if (pCards.checked) p.cards = true;
    if (pCols.value) p.columns = 2;
    if (Object.keys(p).length) v.prefs = p;
    else delete v.prefs;
    commit("Preference style updated");
  }
  for (const c of [pControl, pCards, pCols]) c.addEventListener("change", prefs);

  // ---------- Safe part styles ----------
  const part = select("Element to style", Object.entries(partNames), "dialog");
  const css = el("textarea", { rows: 4, spellcheck: false, placeholder: "letter-spacing: 0.02em\ntext-transform: uppercase" });
  css.setAttribute("aria-label", "Safe styles for this element");
  css.setAttribute("aria-describedby", "b3CssHelp");
  const cssMsg = el("p", { className: "hint b3-msg", id: "b3CssHelp" });
  const allowed = Object.keys(safeCss).join(", ");
  cssMsg.textContent = "Allowed: " + allowed + ". No url(), var(), selectors or !important.";
  function paintCss() {
    const d = v.parts?.[part.value] ?? {};
    css.value = Object.entries(d).map(([k, x]) => k + ": " + x).join("\n");
    css.removeAttribute("aria-invalid");
  }
  part.addEventListener("change", paintCss);
  css.addEventListener("change", () => {
    const { decls, error } = parseDecls(css.value);
    if (error) {
      css.setAttribute("aria-invalid", "true");
      cssMsg.textContent = error + ". Allowed: " + allowed + ".";
      return say(error);
    }
    const partsNext = { ...(v.parts ?? {}) };
    if (Object.keys(decls).length) partsNext[part.value] = decls;
    else delete partsNext[part.value];
    if (!validBrand({ ...design.brand(), parts: partsNext })) {
      css.setAttribute("aria-invalid", "true");
      cssMsg.textContent = "These colors fail 4.5:1 text contrast.";
      return say("These colors fail 4.5:1 text contrast");
    }
    css.removeAttribute("aria-invalid");
    cssMsg.textContent = "Allowed: " + allowed + ".";
    v.parts = partsNext;
    commit(partNames[part.value] + " styles applied");
  });

  // ---------- Live accessibility ----------
  const report = el("ul", { className: "b3-audit", id: "b3Audit" });
  const score = el("p", { className: "b3-score", id: "b3Score" });
  score.setAttribute("aria-live", "polite");
  function audit() {
    let b;
    try {
      b = design.brand();
    } catch {
      return;
    }
    const theme = document.querySelector('[name="theme"]:checked')?.value ?? document.querySelector('[name="theme"]')?.value;
    const list = auditBrand(b, theme);
    report.replaceChildren(
      ...list.map((f) => {
        const li = el("li", { textContent: f.message });
        li.dataset.level = f.level;
        li.dataset.code = f.code;
        li.prepend(el("b", { textContent: { pass: "Pass", warn: "Check", fail: "Fix" }[f.level] + " " }));
        return li;
      }),
    );
    const fails = list.filter((f) => f.level === "fail").length,
      warns = list.filter((f) => f.level === "warn").length;
    const text = fails ? fails + " to fix, " + warns + " to check" : warns ? "No blockers, " + warns + " to check" : "All accessibility checks pass";
    if (score.textContent !== text) score.textContent = text;
    score.dataset.level = fails ? "fail" : warns ? "warn" : "pass";
  }
  form?.addEventListener("input", () => queueMicrotask(audit));

  // ---------- Presets (this browser) ----------
  const presetName = el("input", { type: "text", maxLength: 40, placeholder: "Preset name" });
  presetName.setAttribute("aria-label", "Preset name");
  const presetList = el("ul", { className: "b3-presets", id: "b3Presets" });
  const read = () => {
    try {
      const all = JSON.parse(localStorage.getItem(PRESETS) || "[]");
      return Array.isArray(all) ? all.filter((p) => p && typeof p.name === "string" && validBrand(p.brand)) : [];
    } catch {
      return [];
    }
  };
  const store = (all) => localStorage.setItem(PRESETS, JSON.stringify(all.slice(0, 40)));
  function paintPresets() {
    const all = read();
    presetList.replaceChildren(
      ...all.map((p) => {
        const use = el("button", { type: "button", textContent: "Apply" });
        use.setAttribute("aria-label", "Apply preset " + p.name);
        use.onclick = () => {
          design.apply(p.brand);
          v = design.v3();
          paintAll();
          commit("Preset " + p.name + " applied");
        };
        const drop = el("button", { type: "button", textContent: "Delete" });
        drop.setAttribute("aria-label", "Delete preset " + p.name);
        drop.onclick = () => {
          store(read().filter((x) => x.name !== p.name));
          paintPresets();
          say("Preset " + p.name + " deleted");
        };
        const li = el("li", {}, el("span", { textContent: p.name }), use, drop);
        li.dataset.preset = p.name;
        return li;
      }),
    );
  }
  const save = el("button", { type: "button", textContent: "Save preset", id: "b3SavePreset" });
  save.onclick = () => {
    const name = presetName.value.trim();
    if (!/^[A-Za-z0-9 ._-]{1,40}$/.test(name)) return say("Name the preset with letters, digits or spaces");
    let b;
    try {
      b = design.read();
    } catch (e) {
      return say(e.message);
    }
    const brand = { ...b, preset: name };
    store([{ name, brand }, ...read().filter((p) => p.name !== name)]);
    v.preset = name;
    commit("Preset " + name + " saved");
    presetName.value = "";
    paintPresets();
  };
  const exp = el("button", { type: "button", textContent: "Export presets" });
  exp.onclick = () => {
    const a = el("a", { download: "consentui-presets.json" });
    a.href = URL.createObjectURL(new Blob([JSON.stringify(read(), null, 2)], { type: "application/json" }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const imp = el("input", { type: "file", accept: "application/json" });
  imp.setAttribute("aria-label", "Import presets");
  imp.onchange = async () => {
    const file = imp.files[0];
    imp.value = "";
    if (!file || file.size > 65536) return say("Choose a small presets file");
    try {
      const incoming = JSON.parse(await file.text());
      const ok = (Array.isArray(incoming) ? incoming : []).filter((p) => p && /^[A-Za-z0-9 ._-]{1,40}$/.test(p.name) && validBrand(p.brand));
      store([...ok, ...read().filter((p) => !ok.some((x) => x.name === p.name))]);
      paintPresets();
      say(ok.length + " presets imported");
    } catch {
      say("That file is not a presets export");
    }
  };

  // Builder 4: desktop/tablet/phone side by side. Schematic tiles read the
  // merged brand + per-device overrides, so device styles are visible at once.
  const trio = el("div", { className: "b4-trio", role: "group" });
  trio.setAttribute("aria-label", "Responsive previews");
  function paintTrio() {
    const b = { ...design.brand(), ...v };
    trio.replaceChildren(...[["desktop", "Desktop", 1024], ["tablet", "Tablet", 768], ["mobile", "Phone", 375]].map(([d, label, w]) => {
      const o = { ...b, ...(b.devices?.[d] ?? {}) };
      const f = el("figure", { className: "b4-device" });
      f.dataset.device = d;
      const screen = el("div", { className: "b4-screen" });
      screen.style.aspectRatio = d === "desktop" ? "16/10" : d === "tablet" ? "3/4" : "9/17";
      const n = el("div", { className: "b4-notice" });
      n.dataset.layout = o.layout ?? "panel";
      n.style.setProperty("--tone", o.accent ?? "#333");
      n.style.setProperty("--corner", Math.min(o.radius ?? 8, 24) / 2 + "px");
      if (o.surface) n.style.background = o.surface;
      n.append(el("b"), el("i"), el("i"), el("span"));
      screen.append(n);
      f.append(screen, el("figcaption", { textContent: label + " · " + w + "px · " + n.dataset.layout }));
      return f;
    }));
  }
  form?.addEventListener("input", () => queueMicrotask(paintTrio));
  // Reusable agency design system: one JSON file of tokens that
  // can be imported into any workspace. Import validates before applying.
  const DS = "consentui-design-system";
  const dsExport = el("button", { type: "button", textContent: "Export design system" });
  const dsImport = el("input", { type: "file", accept: "application/json,.json" });
  dsImport.setAttribute("aria-label", "Import design system");
  dsExport.onclick = () => {
    let brand;
    try { brand = design.read(); } catch (e) { return say(e.message); }
    const data = { kind: DS, version: 1, brand };
    const a = el("a", { download: "design-system.json", href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })) });
    a.click();
    URL.revokeObjectURL(a.href);
    say("Design system exported");
  };
  dsImport.onchange = async () => {
    try {
      const file = dsImport.files[0];
      if (!file || file.size > 65536) return say("Choose a design system file up to 64 KB.");
      const data = JSON.parse(await file.text());
      if (data?.kind !== DS || data.version !== 1 || !validBrand(data.brand))
        return say("That design system has invalid values. Nothing changed.");
      design.apply(data.brand);
      v = design.v3();
      commit("Design system imported");
      paintAll();
    } catch {
      say("That file is not a design system export");
    } finally {
      dsImport.value = "";
    }

  };
  const section = (title, ...kids) => {
    const f = el("fieldset", { className: "b3-section" }, el("legend", { textContent: title }));
    f.append(...kids);
    return f;
  };
  const check = (text, input) => {
    const l = el("label", { className: "b3-check" }, input, el("span", { textContent: text }));
    return l;
  };
  panel.append(
    el("div", { className: "b3-body" },
      section("Composition", el("p", { className: "hint", textContent: "Drag blocks, or focus one and press Alt+↑/↓." }), comp),
      section("Brand assets", row("Font family", family), fontList, row("Font file", fontSrc), row("Fallback", fallback), fontMsg, row("Illustration", art), artPath, row("Logo gallery", logos)),
      section("Palette from screenshot", zone, shotHelp, shotView, found, palList, clearShot),
      section("Device styles", deviceTabs, row("Layout", dLayout), row("Corners", dRadius), row("Text size", dSize), row("Width", dWidth), row("Margin", dMargin), row("Spacing", dSpacing), row("Alignment", dAlign), check("Hide illustration", dHide)),
      section("Preferences", row("Control", pControl), check("Card rows", pCards), row("Columns", pCols)),
      section("Element styles (safe CSS)", row("Element", part), css, cssMsg),
      section("Responsive previews", trio),
      section("Accessibility", score, report),
      section("Design presets", el("div", { className: "b3-inline" }, presetName, save), presetList, el("div", { className: "b3-inline" }, exp, row("Import", imp))),
      section("Agency design system", el("p", { className: "hint", textContent: "Share one validated design across client workspaces." }), el("div", { className: "b3-inline" }, dsExport, row("Import", dsImport))),
      live,
    ),
  );
  function paintAll() {
    const t = v.typeface;
    family.value = t?.family ?? "";
    fontSrc.value = t?.src ?? "";
    fallback.value = t?.fallback ?? "";
    const known = assets.illustrations.includes(v.illustration);
    art.value = v.illustration ? (known ? v.illustration : "custom") : "";
    artPath.hidden = art.value !== "custom";
    artPath.value = known ? "" : v.illustration ?? "";
    pControl.value = v.prefs?.control ?? "";
    pCards.checked = !!v.prefs?.cards;
    pCols.value = v.prefs?.columns === 2 ? "2" : "";
    paintDevice();
    paintCss();
    paintComp();
    paintTrio();
    audit();
  }
  design.onV3?.((next) => {
    v = structuredClone(next);
    paintAll();
  });
  paintAll();
  paintPresets();
  return { refresh: paintAll, state: () => structuredClone(v) };
}
