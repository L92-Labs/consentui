// Shared by the public gallery and the editor. Applying a look never changes
// purposes, vendors, translations, the policy URL or consent history.
export const looks = [
  [
    "Maison",
    "concierge",
    "left",
    "light",
    "#505055",
    6,
    "system",
    "compact",
    "none",
  ],
  [
    "Signal",
    "ribbon",
    "center",
    "light",
    "#2849bd",
    0,
    "system",
    "regular",
    "soft",
  ],
  [
    "Index",
    "compact",
    "right",
    "light",
    "#242532",
    12,
    "mono",
    "compact",
    "soft",
  ],
  [
    "Riviera",
    "modal",
    "center",
    "light",
    "#8b412d",
    4,
    "serif",
    "airy",
    "deep",
  ],
  [
    "Nocturne",
    "drawer",
    "right",
    "dark",
    "#5540ac",
    0,
    "system",
    "airy",
    "deep",
  ],
  ["Folio", "panel", "left", "auto", "#254b49", 20, "serif", "regular", "soft"],
  [
    "Journal",
    "bar",
    "center",
    "light",
    "#8e293d",
    14,
    "system",
    "compact",
    "none",
  ],
  [
    "Studio",
    "concierge",
    "right",
    "dark",
    "#3e506f",
    12,
    "system",
    "regular",
    "soft",
  ],
  [
    "Graphite",
    "compact",
    "left",
    "dark",
    "#394354",
    6,
    "system",
    "compact",
    "none",
  ],
  [
    "Atelier",
    "drawer",
    "left",
    "light",
    "#284e89",
    0,
    "serif",
    "regular",
    "soft",
  ],
  [
    "Orchid",
    "panel",
    "right",
    "light",
    "#672a79",
    26,
    "system",
    "airy",
    "deep",
  ],
  [
    "Dusk",
    "modal",
    "center",
    "dark",
    "#843345",
    18,
    "system",
    "regular",
    "soft",
  ],
].map(
  ([name, layout, position, theme, accent, radius, font, spacing, shadow]) => ({
    name,
    position,
    theme,
    brand: { layout, accent, radius, font, spacing, shadow },
  }),
);
export const orselle = {
  name: "Orselle",
  theme: "light",
  position: "left",
  brand: {
    layout: "concierge",
    accent: "#293b44",
    width: 460,
    margin: 22,
    radius: 0,
    font: "system",
    spacing: "regular",
    shadow: "none",
    surface: "#ffffff",
    ink: "#24242a",
  },
};
looks.unshift(orselle);
// 1.9 builder 3.0 looks: custom fonts, logos, illustrations, device styles,
// preference styles and safe part styles. Each one passes validBrand().
const F = { family: "Schibsted Grotesk", src: "/schibsted.woff2" };
export const looks3 = [
  ["Aster", "light", "right", { layout: "panel", accent: "#5540ac", radius: 18, font: "system", spacing: "regular", shadow: "soft", typeface: F, logo: "/b3/logo-aster.svg", prefs: { control: "switch", cards: true }, devices: { mobile: { layout: "drawer", radius: 0, margin: 0 } } }],
  ["Northwind", "light", "left", { layout: "concierge", accent: "#254b49", radius: 2, font: "serif", spacing: "airy", shadow: "none", surface: "#fbfaf6", ink: "#1f2b2a", logo: "/b3/logo-north.svg", order: ["logo", "heading", "message", "policy"], parts: { heading: { "font-weight": "500", "letter-spacing": "-0.02em" } } }],
  ["Pixel", "light", "center", { layout: "bar", accent: "#8e293d", radius: 0, font: "mono", spacing: "compact", shadow: "none", logo: "/b3/logo-pixel.svg", prefs: { control: "checkbox" }, parts: { heading: { "text-transform": "uppercase", "letter-spacing": "0.06em", "font-size": "1em" }, button: { "border-radius": "0" }, primary: { "border-radius": "0" } } }],
  ["Harbor", "light", "center", { layout: "modal", accent: "#2849bd", radius: 20, font: "system", spacing: "airy", shadow: "deep", typeface: F, illustration: "/b3/wave.svg", order: ["illustration", "heading", "message", "policy"], devices: { mobile: { layout: "drawer", hideIllustration: true }, tablet: { width: 520 } }, parts: { dialog: { "text-align": "center" } } }],
  ["Grove", "light", "left", { layout: "panel", accent: "#2f6a46", radius: 14, font: "system", spacing: "regular", shadow: "soft", surface: "#f6faf6", ink: "#1b2a20", illustration: "/b3/leaf.svg", prefs: { control: "pill" } }],
  ["Bakehouse", "light", "right", { layout: "compact", accent: "#7a4518", radius: 22, font: "serif", spacing: "regular", shadow: "soft", surface: "#fffaf3", ink: "#3b2412", illustration: "/b3/cookie.svg", order: ["illustration", "heading", "message", "policy"], devices: { mobile: { hideIllustration: true } } }],
  ["Vault", "dark", "right", { layout: "drawer", accent: "#2b4d6b", radius: 0, font: "system", spacing: "airy", shadow: "deep", illustration: "/b3/shield.svg", prefs: { cards: true, columns: 1 } }],
  ["Midnight", "dark", "center", { layout: "modal", accent: "#5540ac", radius: 16, font: "system", spacing: "regular", shadow: "deep", surface: "#1e1a33", ink: "#f2efff", illustration: "/b3/stars.svg", order: ["illustration", "heading", "message", "policy"], devices: { mobile: { layout: "bar", radius: 0 } } }],
  ["Ledger", "light", "left", { layout: "compact", accent: "#242532", radius: 4, font: "mono", spacing: "compact", shadow: "none", illustration: "/b3/lock.svg", prefs: { control: "checkbox", columns: 2 }, parts: { policy: { "text-underline-offset": "4px" } } }],
  ["Gazette", "light", "center", { layout: "ribbon", accent: "#7d2531", radius: 0, font: "serif", spacing: "regular", shadow: "none", surface: "#fdfbf7", ink: "#231c1a", parts: { heading: { "font-style": "italic", "font-weight": "400" } }, devices: { mobile: { layout: "bar" } } }],
  ["Boutique", "light", "right", { layout: "concierge", accent: "#672a79", radius: 28, font: "system", spacing: "airy", shadow: "soft", typeface: F, prefs: { control: "pill" }, parts: { primary: { "border-radius": "999px" }, button: { "border-radius": "999px" } } }],
  ["Terminal", "dark", "left", { layout: "compact", accent: "#1f5130", radius: 0, font: "mono", spacing: "compact", shadow: "none", surface: "#0e1110", ink: "#d7f5df", prefs: { control: "checkbox" }, parts: { heading: { "text-transform": "lowercase" } } }],
  ["Clinic", "light", "center", { layout: "modal", accent: "#1d5a7a", radius: 12, font: "system", spacing: "airy", shadow: "soft", fontSize: 17, illustration: "/b3/shield.svg", order: ["heading", "illustration", "message", "policy"], prefs: { cards: true }, devices: { mobile: { layout: "drawer", fontSize: 18, align: "center" } } }],
  ["Metro", "light", "center", { layout: "bar", accent: "#b0002e", radius: 6, font: "system", spacing: "compact", shadow: "deep", typeface: F, parts: { heading: { "font-weight": "800" } }, devices: { desktop: { width: 760 }, mobile: { radius: 0 } } }],
  ["Paper", "light", "left", { layout: "panel", accent: "#3b3b40", radius: 0, font: "serif", spacing: "airy", shadow: "none", border: 2, surface: "#ffffff", ink: "#111114", parts: { dialog: { "border-style": "double", "border-width": "4px" } } }],
  ["Lagoon", "auto", "right", { layout: "drawer", accent: "#0f5f63", radius: 24, font: "system", spacing: "regular", shadow: "soft", illustration: "/b3/wave.svg", prefs: { control: "switch", cards: true }, devices: { mobile: { layout: "bar", hideIllustration: true } } }],
  ["Monogram", "light", "center", { layout: "concierge", accent: "#3e3a2c", radius: 8, font: "serif", spacing: "regular", shadow: "soft", logo: "/b3/logo-north.svg", order: ["heading", "message", "logo", "policy"], devices: { mobile: { align: "center" } } }],
  ["Arcade", "dark", "center", { layout: "ribbon", accent: "#6a2bb8", radius: 12, font: "mono", spacing: "regular", shadow: "deep", logo: "/b3/logo-pixel.svg", prefs: { control: "pill", columns: 2 }, parts: { heading: { "letter-spacing": "0.04em" } } }],
].map(([name, theme, position, brand]) => ({ name, theme, position, brand }));
// Keep the 1.8 list order: Orselle first and Dusk last (shared templates and
// tests rely on both ends).
looks.splice(looks.length - 1, 0, ...looks3);
export function cards(root, choose) {
  for (const look of looks) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "look-card";
    const { layout, accent, radius } = look.brand;
    card.dataset.look = look.name;
    const tile = document.createElement("span");
    tile.className = "look-tile";
    tile.dataset.layout = layout;
    tile.dataset.theme = look.theme;
    tile.dataset.position = look.position;
    tile.setAttribute("aria-hidden", "true");
    tile.style.setProperty("--tone", accent);
    tile.style.setProperty("--corner", radius / 4 + "px");
    tile.innerHTML = "<i><b></b><b></b><b></b></i>";
    const title = document.createElement("strong");
    title.textContent = look.name;
    const detail = document.createElement("span");
    const b = look.brand;
    const extras = [
      b.typeface && "font",
      b.logo && "logo",
      b.illustration && "art",
      b.devices && "devices",
      b.prefs && "prefs",
    ].filter(Boolean);
    if (b.illustration) tile.style.setProperty("--art", "url(" + JSON.stringify(b.illustration) + ")");
    if (b.prefs?.control) tile.dataset.control = b.prefs.control;
    if (b.devices) tile.dataset.devices = Object.keys(b.devices).join(" ");
    detail.textContent =
      layout + " · " + look.theme + (extras.length ? " · " + extras.join(" · ") : "");
    card.append(tile, title, detail);
    card.onclick = () => choose(look);
    root.append(card);
  }
}
