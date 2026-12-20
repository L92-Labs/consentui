export type Brand = {
  accent: string;
  radius: number;
  width?: number;
  fontSize?: number;
  border?: number;
  launcher?: "left" | "right" | "center";
  centerStyle?: "branded" | "plain";
  margin?: number;
  surface?: string;
  ink?: string;
  font: "system" | "serif" | "mono";
  logo?: string;
  layout:
    "panel" | "bar" | "modal" | "drawer" | "concierge" | "ribbon" | "compact";
  order?: Block[];
  spacing?: "compact" | "regular" | "airy";
  shadow?: "none" | "soft" | "deep";
  typeface?: { family: string; src?: string; fallback?: "system" | "serif" | "mono" };
  illustration?: string;
  devices?: Partial<Record<Device, DeviceStyle>>;
  prefs?: Prefs;
  parts?: PartStyles;
  preset?: string;
};
export function contrastWithWhite(hex: string) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return 0;
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.05 + 0.2126 * r + 0.7152 * g + 0.0722 * b);
}
export function textContrast(surface: string, ink: string) {
  const a = contrastWithWhite(surface),
    b = contrastWithWhite(ink);
  return a && b ? Math.max(a, b) / Math.min(a, b) : 0;
}
export function validBrand(b: Brand) {
  return (
    !!b &&
    typeof b.accent === "string" &&
    contrastWithWhite(b.accent) >= 4.5 &&
    (b.fontSize === undefined ||
      (Number.isInteger(b.fontSize) && b.fontSize >= 14 && b.fontSize <= 20)) &&
    (b.border === undefined ||
      (Number.isInteger(b.border) && b.border >= 0 && b.border <= 3)) &&
    (b.launcher === undefined ||
      ["left", "right", "center"].includes(b.launcher)) &&
    (b.centerStyle === undefined ||
      ["branded", "plain"].includes(b.centerStyle)) &&
    (b.width === undefined ||
      (Number.isInteger(b.width) && b.width >= 300 && b.width <= 760)) &&
    (b.margin === undefined ||
      (Number.isInteger(b.margin) && b.margin >= 0 && b.margin <= 40)) &&
    ((b.surface === undefined && b.ink === undefined) ||
      (typeof b.surface === "string" &&
        typeof b.ink === "string" &&
        textContrast(b.surface, b.ink) >= 4.5)) &&
    Number.isInteger(b.radius) &&
    b.radius >= 0 &&
    b.radius <= 32 &&
    ["system", "serif", "mono"].includes(b.font) &&
    [
      "panel",
      "bar",
      "modal",
      "drawer",
      "concierge",
      "ribbon",
      "compact",
    ].includes(b.layout) &&
    (b.order === undefined ||
      (Array.isArray(b.order) &&
        b.order.length >= 3 &&
        b.order.length <= 5 &&
        new Set(b.order).size === b.order.length &&
        ["heading", "message", "policy"].every((k) =>
          b.order!.includes(k as Block),
        ) &&
        b.order.every((k) =>
          ["heading", "message", "policy", "logo", "illustration"].includes(k),
        ))) &&
    (b.spacing === undefined ||
      ["compact", "regular", "airy"].includes(b.spacing)) &&
    (b.shadow === undefined || ["none", "soft", "deep"].includes(b.shadow)) &&
    (b.logo === undefined ||
      (typeof b.logo === "string" &&
        /^\/[a-zA-Z0-9_.\/-]{1,250}$/.test(b.logo) &&
        !b.logo.startsWith("//"))) &&
    validV3(b)
  );
}

// ---- Visual builder 3.0 (ConsentUI 1.9) ----------------------------------
// Every field below is optional, so configs saved before 1.9 keep rendering
// exactly as they did. Nothing here can inject a stylesheet: part styles are
// written with element.style.setProperty() from an allowlist, so they only
// ever reach ConsentUI's own elements.
export const layouts = [
  "panel",
  "bar",
  "modal",
  "drawer",
  "concierge",
  "ribbon",
  "compact",
] as const;
export type Layout = (typeof layouts)[number];
export type Block = "heading" | "message" | "policy" | "logo" | "illustration";
export const parts = [
  "dialog",
  "heading",
  "message",
  "policy",
  "button",
  "primary",
  "preferences",
  "launcher",
] as const;
export type Part = (typeof parts)[number];
export type DeviceStyle = {
  layout?: Layout;
  radius?: number;
  fontSize?: number;
  width?: number;
  margin?: number;
  spacing?: "compact" | "regular" | "airy";
  align?: "start" | "center";
  hideIllustration?: boolean;
};
export const devices = ["mobile", "tablet", "desktop"] as const;
export type Device = (typeof devices)[number];
/** Matches the canvas viewports: phone ≤ 640, tablet < 1024. */
export const deviceQueries: Record<Device, string> = {
  mobile: "(max-width: 640px)",
  tablet: "(min-width: 641px) and (max-width: 1023px)",
  desktop: "(min-width: 1024px)",
};
export type Prefs = {
  control?: "checkbox" | "switch" | "pill";
  cards?: boolean;
  columns?: 1 | 2;
};
const color = String.raw`#[0-9a-fA-F]{6}`;
const len = String.raw`-?(?:\d{1,3}(?:\.\d{1,3})?)(?:px|em|rem|%)|0`;
const lens = (n: number) => new RegExp(`^(?:${len})(?: (?:${len})){0,${n - 1}}$`);
const one = (...v: string[]) => new RegExp(`^(?:${v.join("|")})$`);
/** The safe CSS subset. Property → accepted value pattern. */
export const safeCss: Record<string, RegExp> = {
  color: one(color),
  "background-color": one(color),
  "border-color": one(color),
  "border-style": one("none", "solid", "dashed", "dotted", "double"),
  "border-width": lens(4),
  "border-radius": lens(4),
  padding: lens(4),
  gap: lens(2),
  "font-weight": one("[1-9]00", "normal", "bold"),
  "font-style": one("normal", "italic"),
  "font-size": one(String.raw`(?:1(?:\.\d{1,3})?|2(?:\.0)?)em`, "1[4-9]px|2[0-8]px"),
  "line-height": one(String.raw`(?:1\.[2-9]\d?|2(?:\.0)?)`),
  "letter-spacing": one(String.raw`-?0?\.0[0-9]em`, "0", "normal"),
  "text-transform": one("none", "uppercase", "lowercase", "capitalize"),
  "text-align": one("start", "center", "end"),
  "text-decoration-line": one("none", "underline"),
  "text-underline-offset": lens(1),
  "box-shadow": one("none"),

};
export type PartStyles = Partial<Record<Part, Record<string, string>>>;
/** Returns the declarations unchanged when all are safe, otherwise null. */
export function safeDeclarations(d: unknown) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  const entries = Object.entries(d as Record<string, unknown>);
  if (entries.length > 12) return null;
  for (const [k, v] of entries)
    if (
      !Object.hasOwn(safeCss, k) ||
      typeof v !== "string" ||
      v.length > 40 ||
      !safeCss[k].test(v)
    )
      return null;
  return Object.fromEntries(entries) as Record<string, string>;
}
const path = /^\/[a-zA-Z0-9_.\/-]{1,250}$/;
export const sameOriginPath = (v: unknown, ext?: RegExp) =>
  typeof v === "string" &&
  path.test(v) &&
  !v.startsWith("//") &&
  !v.includes("..") &&
  (!ext || ext.test(v));
const int = (v: unknown, lo: number, hi: number) =>
  v === undefined || (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi);
const oneOf = (v: unknown, list: readonly unknown[]) =>
  v === undefined || list.includes(v);
function validDevice(d: unknown) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return false;
  const s = d as DeviceStyle;
  const known = ["layout", "radius", "fontSize", "width", "margin", "spacing", "align", "hideIllustration"];
  return (
    Object.keys(s).every((k) => known.includes(k)) &&
    oneOf(s.layout, layouts) &&
    int(s.radius, 0, 32) &&
    int(s.fontSize, 14, 20) &&
    int(s.width, 280, 760) &&
    int(s.margin, 0, 40) &&
    oneOf(s.spacing, ["compact", "regular", "airy"]) &&
    oneOf(s.align, ["start", "center"]) &&
    oneOf(s.hideIllustration, [true, false])
  );
}
export function validV3(b: Brand) {
  const t = b.typeface;
  if (
    t !== undefined &&
    !(
      t &&
      typeof t === "object" &&
      typeof t.family === "string" &&
      /^[A-Za-z][A-Za-z0-9 -]{0,39}$/.test(t.family) &&
      (t.src === undefined || sameOriginPath(t.src, /\.woff2?$/)) &&
      oneOf(t.fallback, ["system", "serif", "mono"])
    )
  )
    return false;
  if (
    b.illustration !== undefined &&
    !sameOriginPath(b.illustration, /\.(svg|png|webp|jpe?g)$/)
  )
    return false;
  if (b.devices !== undefined) {
    const d = b.devices;
    if (!d || typeof d !== "object" || Array.isArray(d)) return false;
    for (const [k, v] of Object.entries(d))
      if (!(devices as readonly string[]).includes(k) || !validDevice(v)) return false;
  }
  if (b.prefs !== undefined) {
    const p = b.prefs;
    if (
      !p ||
      typeof p !== "object" ||
      !oneOf(p.control, ["checkbox", "switch", "pill"]) ||
      !oneOf(p.cards, [true, false]) ||
      !oneOf(p.columns, [1, 2])
    )
      return false;
  }
  if (b.parts !== undefined) {
    const p = b.parts;
    if (!p || typeof p !== "object" || Array.isArray(p)) return false;
    for (const [k, v] of Object.entries(p))
      if (!(parts as readonly string[]).includes(k) || !safeDeclarations(v))
        return false;
    // A paint override must work in both themes. Never infer the other color.
    for (const [key,decls] of Object.entries(p)) {
      const fg=decls.color, bg=decls["background-color"];
      if ((fg || bg) && (!fg || !bg || ["dialog","preferences"].includes(key) || textContrast(bg,fg)<4.5)) return false;
    }
  }
  if (b.preset !== undefined && !(typeof b.preset === "string" && /^[A-Za-z0-9 ._-]{1,40}$/.test(b.preset)))
    return false;
  return true;
}
const v3Keys = ["typeface", "illustration", "devices", "prefs", "parts", "preset"] as const;
const v2Keys = [
  "accent", "radius", "width", "fontSize", "border", "launcher", "centerStyle",
  "margin", "surface", "ink", "font", "logo", "layout", "order", "spacing", "shadow",
] as const;
/** A validated brand reduced to known keys, for storage and publishing. */
export function cleanBrand(b: Brand): Brand {
  if (!validBrand(b)) throw Error("Invalid notice design");
  const out: Record<string, unknown> = {};
  for (const k of [...v2Keys, ...v3Keys])
    if (b[k] !== undefined) out[k] = structuredClone(b[k]);
  return out as Brand;
}
export type Finding = { level: "fail" | "warn" | "pass"; code: string; message: string };
/** Live accessibility review shared by the builder and the server. */
export function auditBrand(b: Brand, theme: "light" | "dark" | "auto" = "auto"): Finding[] {
  const f: Finding[] = [];
  const add = (level: Finding["level"], code: string, message: string) =>
    f.push({ level, code, message });
  const accent = contrastWithWhite(b?.accent);
  add(accent >= 4.5 ? "pass" : "fail", "accent", `Button label contrast ${accent.toFixed(2)}:1 (needs 4.5:1)`);
  if (b?.surface && b?.ink) {
    const t = textContrast(b.surface, b.ink);
    add(t >= 7 ? "pass" : t >= 4.5 ? "warn" : "fail", "text", `Text contrast ${t.toFixed(2)}:1${t < 7 ? " (AAA needs 7:1)" : ""}`);
  } else add("pass", "text", `Theme ${theme} colors meet 4.5:1`);
  const size = Math.min(b?.fontSize ?? 15, ...Object.values(b?.devices ?? {}).map((d) => d.fontSize ?? 99));
  add(size >= 15 ? "pass" : "warn", "size", `Smallest text ${size}px${size < 15 ? " — 15px or more reads better on phones" : ""}`);
  if (b?.layout === "modal") add("warn", "modal", "A modal blocks the page; keep Reject as easy as Accept");
  if (b?.devices?.mobile?.layout === "modal") add("warn", "mobile-modal", "Phone modal covers the page: prefer drawer or bar");
  if (b?.parts?.policy?.["text-decoration-line"] === "none")
    add("warn", "link", "The policy link has no underline: color alone identifies it");
  if (b?.parts?.button?.opacity && Number(b.parts.button.opacity) < 1)
    add("warn", "opacity", "Translucent buttons can fail contrast on some backgrounds");
  if (b?.prefs?.control === "pill" || b?.prefs?.control === "switch")
    add("pass", "control", "Toggles keep native checkbox semantics and a 24px target");
  if (b?.typeface?.src) add("pass", "font", `Custom font ${b.typeface.family} falls back to ${b.typeface.fallback ?? "system"} while loading`);
  if (b?.illustration) add("pass", "illustration", "Illustration is decorative (empty alt)");
  if (!validBrand(b)) add("fail", "valid", "This design cannot be published");
  return f;
}
