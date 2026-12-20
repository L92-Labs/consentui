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
  order?: ("heading" | "message" | "policy")[];
  spacing?: "compact" | "regular" | "airy";
  shadow?: "none" | "soft" | "deep";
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
        b.order.length === 3 &&
        new Set(b.order).size === 3 &&
        b.order.every((k) => ["heading", "message", "policy"].includes(k)))) &&
    (b.spacing === undefined ||
      ["compact", "regular", "airy"].includes(b.spacing)) &&
    (b.shadow === undefined || ["none", "soft", "deep"].includes(b.shadow)) &&
    (b.logo === undefined ||
      (typeof b.logo === "string" &&
        /^\/[a-zA-Z0-9_.\/-]{1,250}$/.test(b.logo) &&
        !b.logo.startsWith("//")))
  );
}
