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
// Design tools v2: 34 more looks, appended after the 1.9 set and before Dusk.
// Every custom surface/ink pair reaches 7:1 and every accent 4.5:1 on white.
const pill = { "border-radius": "999px" };
export const looks20 = [
  ["Alpine", "light", "right", { layout: "panel", accent: "#1f5f8b", radius: 12, font: "system", spacing: "regular", shadow: "soft", surface: "#f7fafc", ink: "#14212b", prefs: { control: "switch", cards: true } }],
  ["Saffron", "light", "left", { layout: "compact", accent: "#8a4b00", radius: 16, font: "serif", spacing: "regular", shadow: "soft", surface: "#fffaf0", ink: "#2b1d0a", illustration: "/b3/cookie.svg", order: ["illustration", "heading", "message", "policy"], devices: { mobile: { hideIllustration: true } } }],
  ["Fjord", "dark", "right", { layout: "drawer", accent: "#2e5f8a", radius: 0, font: "system", spacing: "airy", shadow: "deep", surface: "#0f1a24", ink: "#e6f0f8", prefs: { control: "checkbox" } }],
  ["Linen", "light", "center", { layout: "concierge", accent: "#5a4632", radius: 6, font: "serif", spacing: "airy", shadow: "none", surface: "#faf6ef", ink: "#2a2118", border: 1, parts: { heading: { "letter-spacing": "0.02em" } } }],
  ["Cobalt", "light", "center", { layout: "bar", accent: "#1d3fae", radius: 10, font: "system", spacing: "regular", shadow: "soft", typeface: F, parts: { heading: { "font-weight": "700" } }, devices: { mobile: { radius: 0, margin: 0 } } }],
  ["Ember", "dark", "center", { layout: "modal", accent: "#a3361b", radius: 22, font: "system", spacing: "regular", shadow: "deep", surface: "#1c1210", ink: "#fbece6", illustration: "/b3/cookie.svg", order: ["illustration", "heading", "message", "policy"], parts: { dialog: { "text-align": "center" } }, devices: { mobile: { layout: "drawer", hideIllustration: true } } }],
  ["Sage", "auto", "left", { layout: "panel", accent: "#3f6b4e", radius: 20, font: "system", spacing: "airy", shadow: "soft", illustration: "/b3/leaf.svg", prefs: { control: "pill" } }],
  ["Quartz", "light", "right", { layout: "compact", accent: "#4b4b8f", radius: 28, font: "system", spacing: "compact", shadow: "soft", typeface: F, parts: { primary: pill, button: pill } }],
  ["Kiosk", "light", "center", { layout: "ribbon", accent: "#222226", radius: 0, font: "mono", spacing: "compact", shadow: "none", parts: { heading: { "text-transform": "uppercase", "letter-spacing": "0.05em" } } }],
  ["Marina", "light", "center", { layout: "modal", accent: "#0b5c74", radius: 16, font: "system", spacing: "airy", shadow: "soft", illustration: "/b3/wave.svg", order: ["illustration", "heading", "message", "policy"], devices: { mobile: { layout: "drawer", hideIllustration: true } } }],
  ["Velvet", "light", "left", { layout: "drawer", accent: "#6b1f45", radius: 0, font: "serif", spacing: "airy", shadow: "soft", surface: "#fbf5f8", ink: "#2b0f1d", parts: { heading: { "font-weight": "500" } } }],
  ["Onyx", "dark", "right", { layout: "concierge", accent: "#46464f", radius: 4, font: "system", spacing: "regular", shadow: "deep", surface: "#101012", ink: "#ececf0", border: 1 }],
  ["Meadow", "light", "center", { layout: "bar", accent: "#2d6a2f", radius: 14, font: "system", spacing: "regular", shadow: "soft", illustration: "/b3/leaf.svg", devices: { mobile: { radius: 0, hideIllustration: true } } }],
  ["Copper", "light", "right", { layout: "panel", accent: "#8c3f1c", radius: 4, font: "serif", spacing: "regular", shadow: "soft", logo: "/b3/logo-north.svg", surface: "#fdf8f4", ink: "#2c170c" }],
  ["Polar", "light", "left", { layout: "compact", accent: "#245a7e", radius: 10, font: "system", spacing: "airy", shadow: "none", border: 2, surface: "#ffffff", ink: "#0d1b26" }],
  ["Neon", "dark", "center", { layout: "modal", accent: "#6a2fc0", radius: 18, font: "mono", spacing: "regular", shadow: "deep", surface: "#120d1f", ink: "#f1eaff", prefs: { control: "pill" }, devices: { mobile: { layout: "bar", radius: 0 } } }],
  ["Brioche", "light", "right", { layout: "concierge", accent: "#7c3b12", radius: 24, font: "serif", spacing: "airy", shadow: "soft", illustration: "/b3/cookie.svg", order: ["heading", "illustration", "message", "policy"], surface: "#fff9f2", ink: "#2e1a0c" }],
  ["Slate", "auto", "right", { layout: "drawer", accent: "#3b4a5c", radius: 8, font: "system", spacing: "compact", shadow: "none", prefs: { control: "checkbox", columns: 2 } }],
  ["Tidal", "dark", "center", { layout: "ribbon", accent: "#135e74", radius: 0, font: "system", spacing: "regular", shadow: "deep", illustration: "/b3/wave.svg", devices: { mobile: { layout: "bar", hideIllustration: true } } }],
  ["Heritage", "light", "center", { layout: "modal", accent: "#5c2a1d", radius: 2, font: "serif", spacing: "airy", shadow: "deep", surface: "#fbf7f0", ink: "#2a1a12", logo: "/b3/logo-north.svg", order: ["logo", "heading", "message", "policy"], parts: { dialog: { "text-align": "center" }, heading: { "letter-spacing": "0.02em" } }, devices: { mobile: { layout: "drawer" } } }],
  ["Circuit", "dark", "right", { layout: "compact", accent: "#2f5d3a", radius: 6, font: "mono", spacing: "compact", shadow: "soft", surface: "#0f1512", ink: "#d9f2e1", illustration: "/b3/lock.svg", prefs: { control: "checkbox" } }],
  ["Blossom", "light", "left", { layout: "panel", accent: "#9b2c5a", radius: 24, font: "system", spacing: "airy", shadow: "soft", typeface: F, prefs: { control: "pill", cards: true }, parts: { primary: pill } }],
  ["Atlas", "light", "left", { layout: "concierge", accent: "#1c4966", radius: 10, font: "system", spacing: "regular", shadow: "soft", illustration: "/b3/shield.svg", prefs: { cards: true }, devices: { tablet: { width: 520 } } }],
  ["Mono", "light", "center", { layout: "bar", accent: "#2a2a2e", radius: 0, font: "mono", spacing: "compact", shadow: "none", border: 1, parts: { heading: { "text-transform": "uppercase", "letter-spacing": "0.08em", "font-size": "1em" } } }],
  ["Lumen", "auto", "center", { layout: "modal", accent: "#2b4fb0", radius: 26, font: "system", spacing: "airy", shadow: "soft", typeface: F, fontSize: 16, illustration: "/b3/stars.svg", order: ["illustration", "heading", "message", "policy"], devices: { mobile: { layout: "drawer", hideIllustration: true } } }],
  ["Bistro", "light", "right", { layout: "compact", accent: "#7a1f2b", radius: 0, font: "serif", spacing: "regular", shadow: "none", surface: "#fdf8f1", ink: "#231512", parts: { dialog: { "border-style": "dashed", "border-width": "2px" } } }],
  ["Glacier", "light", "right", { layout: "drawer", accent: "#0f5a8a", radius: 0, font: "system", spacing: "airy", shadow: "soft", surface: "#f3f8fc", ink: "#0b1d2b", illustration: "/b3/shield.svg", devices: { mobile: { layout: "bar", hideIllustration: true } } }],
  ["Carbon", "dark", "left", { layout: "panel", accent: "#384656", radius: 12, font: "system", spacing: "regular", shadow: "deep", typeface: F, prefs: { control: "switch", columns: 2 } }],
  ["Dune", "light", "center", { layout: "ribbon", accent: "#7d4e1e", radius: 0, font: "serif", spacing: "airy", shadow: "soft", surface: "#faf3e7", ink: "#2b1d0e" }],
  ["Pulse", "dark", "center", { layout: "concierge", accent: "#a1213d", radius: 18, font: "system", spacing: "compact", shadow: "deep", typeface: F, parts: { primary: pill, button: pill } }],
  ["Kindred", "light", "right", { layout: "panel", accent: "#4a3d8f", radius: 16, font: "serif", spacing: "regular", shadow: "soft", fontSize: 16, logo: "/b3/logo-aster.svg", order: ["logo", "heading", "message", "policy"] }],
  ["Civic", "light", "center", { layout: "bar", accent: "#0a4f8f", radius: 4, font: "system", spacing: "regular", shadow: "soft", fontSize: 17, border: 2, prefs: { cards: true }, devices: { mobile: { fontSize: 18 } } }],
  ["Orbit", "dark", "left", { layout: "compact", accent: "#3c3a8f", radius: 20, font: "system", spacing: "regular", shadow: "soft", illustration: "/b3/stars.svg", launcher: "left", order: ["illustration", "heading", "message", "policy"] }],
  ["Willow", "light", "left", { layout: "drawer", accent: "#2f5d50", radius: 0, font: "serif", spacing: "airy", shadow: "none", surface: "#f6f9f5", ink: "#182620", illustration: "/b3/leaf.svg" }],
].map(([name, theme, position, brand]) => ({ name, theme, position, brand }));
looks.splice(looks.length - 1, 0, ...looks20);
/** Gallery filter groups a look belongs to (derived, never stored). */
export const lookFilters = [
  ["all", "All"],
  ["light", "Light"],
  ["dark", "Dark"],
  ["bar", "Bars"],
  ["panel", "Panels"],
  ["modal", "Modals"],
  ["assets", "Brand assets"],
];
export function lookGroups(look) {
  const b = look.brand;
  const g = new Set(["all", look.theme === "dark" ? "dark" : "light"]);
  if (look.theme === "auto") g.add("dark");
  g.add(
    ["bar", "ribbon"].includes(b.layout)
      ? "bar"
      : b.layout === "modal"
        ? "modal"
        : "panel",
  );
  if (b.typeface || b.logo || b.illustration) g.add("assets");
  return g;
}
// With 60+ looks the gallery gets a filter bar placed before the card list.
// Filtering only hides cards; every card stays in the DOM and in list order.
function filterBar(root) {
  if (root.previousElementSibling?.classList.contains("look-filter")) return;
  if (!document.querySelector('link[href$="builder3.css"]'))
    document.head.append(
      Object.assign(document.createElement("link"), {
        rel: "stylesheet",
        href: "/builder3.css",
      }),
    );
  const bar = document.createElement("div");
  bar.className = "look-filter";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "Filter templates");
  const count = document.createElement("span");
  count.className = "look-count";
  count.setAttribute("role", "status");
  const show = (key) => {
    let n = 0;
    for (const card of root.querySelectorAll(".look-card")) {
      const look = looks.find((l) => l.name === card.dataset.look);
      const on = !look || lookGroups(look).has(key);
      card.hidden = !on;
      n += on;
    }
    for (const b of bar.querySelectorAll("button"))
      b.setAttribute("aria-pressed", String(b.dataset.filter === key));
    count.textContent = n + " of " + looks.length + " templates";
  };
  for (const [key, text] of lookFilters) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.filter = key;
    b.textContent = text;
    b.onclick = () => show(key);
    bar.append(b);
  }
  bar.append(count);
  root.before(bar);
  queueMicrotask(() => show("all"));
}
export function cards(root, choose) {
  filterBar(root);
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
// Builder 4 alpha.3: 36 more looks (101 total), appended after looks20 and
// before Dusk. Same bar as looks20: valid, no audit fails, accent ≥4.5:1 on
// white, custom surface/ink ≥7:1. Each set mixes layouts, themes and devices.
const sq = { "border-radius": "0" };
export const looks4 = [
  ["Agency", "light", "right", { layout: "panel", accent: "#2a3b8f", radius: 10, font: "system", spacing: "regular", shadow: "soft", typeface: F, prefs: { control: "switch", cards: true }, devices: { mobile: { layout: "drawer", radius: 0, margin: 0 }, tablet: { width: 480 } } }],
  ["Studio Noir", "dark", "left", { layout: "concierge", accent: "#4a4458", radius: 0, font: "serif", spacing: "airy", shadow: "deep", surface: "#121014", ink: "#f2eef6", border: 1 }],
  ["Prism", "light", "center", { layout: "modal", accent: "#5a2fa0", radius: 22, font: "system", spacing: "airy", shadow: "soft", illustration: "/b3/stars.svg", order: ["illustration", "heading", "message", "policy"], devices: { mobile: { layout: "drawer", hideIllustration: true }, tablet: { width: 540 } } }],
  ["Harvest", "light", "left", { layout: "compact", accent: "#7a3e0e", radius: 12, font: "serif", spacing: "regular", shadow: "soft", surface: "#fdf7ee", ink: "#2a1a08", illustration: "/b3/leaf.svg", devices: { mobile: { hideIllustration: true } } }],
  ["Fintech", "light", "right", { layout: "drawer", accent: "#0b4a6e", radius: 0, font: "system", spacing: "compact", shadow: "soft", typeface: F, illustration: "/b3/lock.svg", prefs: { control: "checkbox", columns: 2 }, devices: { mobile: { layout: "bar", hideIllustration: true } } }],
  ["Editorial", "light", "center", { layout: "ribbon", accent: "#6e1a24", radius: 0, font: "serif", spacing: "airy", shadow: "none", surface: "#fcfaf5", ink: "#1f1714", parts: { heading: { "font-style": "italic" } }, devices: { mobile: { layout: "bar" } } }],
  ["Basalt", "dark", "right", { layout: "compact", accent: "#3d4a57", radius: 14, font: "system", spacing: "regular", shadow: "deep", surface: "#111417", ink: "#e9eef2", prefs: { control: "switch" } }],
  ["Coral Reef", "light", "left", { layout: "panel", accent: "#a0302a", radius: 18, font: "system", spacing: "airy", shadow: "soft", illustration: "/b3/wave.svg", prefs: { control: "pill" }, devices: { mobile: { layout: "drawer", hideIllustration: true } } }],
  ["Ministry", "light", "center", { layout: "bar", accent: "#14406b", radius: 2, font: "system", spacing: "regular", shadow: "none", fontSize: 17, border: 2, devices: { mobile: { fontSize: 18, radius: 0 } } }],
  ["Loft", "auto", "right", { layout: "concierge", accent: "#3e4f3a", radius: 6, font: "system", spacing: "regular", shadow: "soft", logo: "/b3/logo-aster.svg", order: ["logo", "heading", "message", "policy"] }],
  ["Opal", "light", "center", { layout: "modal", accent: "#26588a", radius: 28, font: "system", spacing: "airy", shadow: "deep", typeface: F, parts: { dialog: { "text-align": "center" }, primary: pill, button: pill }, devices: { mobile: { layout: "drawer", align: "center" } } }],
  ["Ironwork", "dark", "left", { layout: "ribbon", accent: "#5a3b2a", radius: 0, font: "mono", spacing: "compact", shadow: "none", surface: "#141110", ink: "#efe6df", parts: { heading: { "text-transform": "uppercase", "letter-spacing": "0.06em" } } }],
  ["Patisserie", "light", "right", { layout: "compact", accent: "#8a2a4a", radius: 26, font: "serif", spacing: "airy", shadow: "soft", surface: "#fff7f8", ink: "#2e0f1a", illustration: "/b3/cookie.svg", order: ["illustration", "heading", "message", "policy"], parts: { primary: pill } }],
  ["Observatory", "dark", "center", { layout: "modal", accent: "#33408f", radius: 14, font: "system", spacing: "regular", shadow: "deep", surface: "#0d0f1c", ink: "#e8ebff", illustration: "/b3/stars.svg", order: ["illustration", "heading", "message", "policy"], devices: { mobile: { layout: "bar", radius: 0, hideIllustration: true } } }],
  ["Greenhouse", "light", "left", { layout: "drawer", accent: "#2b5d34", radius: 0, font: "system", spacing: "airy", shadow: "soft", surface: "#f4f9f2", ink: "#13241a", illustration: "/b3/leaf.svg", prefs: { cards: true } }],
  ["Courier", "light", "center", { layout: "bar", accent: "#333338", radius: 0, font: "mono", spacing: "regular", shadow: "soft", logo: "/b3/logo-pixel.svg", prefs: { control: "checkbox" }, parts: { button: sq, primary: sq } }],
  ["Sienna", "light", "right", { layout: "panel", accent: "#8b3a14", radius: 8, font: "serif", spacing: "regular", shadow: "soft", surface: "#fcf6f1", ink: "#2b160a", fontSize: 16 }],
  ["Harbour Night", "dark", "right", { layout: "drawer", accent: "#1d5470", radius: 0, font: "system", spacing: "airy", shadow: "deep", surface: "#0c161c", ink: "#e2f0f6", illustration: "/b3/wave.svg", devices: { mobile: { layout: "bar", hideIllustration: true } } }],
  ["Canvas", "light", "left", { layout: "concierge", accent: "#3b3a52", radius: 16, font: "system", spacing: "airy", shadow: "none", border: 1, typeface: F, prefs: { control: "pill", cards: true } }],
  ["Rosewood", "light", "center", { layout: "modal", accent: "#6d1f2f", radius: 4, font: "serif", spacing: "airy", shadow: "deep", surface: "#fbf5f3", ink: "#2a1014", logo: "/b3/logo-north.svg", order: ["logo", "heading", "message", "policy"], parts: { dialog: { "text-align": "center" } } }],
  ["Signalbox", "light", "left", { layout: "bar", accent: "#a11d2c", radius: 8, font: "system", spacing: "compact", shadow: "deep", typeface: F, parts: { heading: { "font-weight": "800" } }, devices: { desktop: { width: 720 }, mobile: { radius: 0, margin: 0 } } }],
  ["Moss", "auto", "left", { layout: "compact", accent: "#3a5a2c", radius: 20, font: "system", spacing: "regular", shadow: "soft", illustration: "/b3/leaf.svg", prefs: { control: "switch" }, devices: { mobile: { hideIllustration: true } } }],
  ["Archive", "light", "right", { layout: "ribbon", accent: "#4a3c2a", radius: 0, font: "serif", spacing: "regular", shadow: "none", surface: "#f8f4ea", ink: "#231c10", border: 1 }],
  ["Ultraviolet", "dark", "center", { layout: "concierge", accent: "#5b2a9e", radius: 20, font: "system", spacing: "regular", shadow: "deep", surface: "#150e22", ink: "#f0e8ff", prefs: { control: "pill", columns: 2 }, parts: { primary: pill, button: pill } }],
  ["Pharmacy", "light", "center", { layout: "modal", accent: "#0e5a52", radius: 12, font: "system", spacing: "airy", shadow: "soft", fontSize: 17, illustration: "/b3/shield.svg", order: ["heading", "illustration", "message", "policy"], prefs: { cards: true }, devices: { mobile: { layout: "drawer", fontSize: 18 } } }],
  ["Gridline", "light", "left", { layout: "panel", accent: "#2b2d42", radius: 0, font: "mono", spacing: "compact", shadow: "none", border: 2, surface: "#ffffff", ink: "#101118", prefs: { control: "checkbox", columns: 2 } }],
  ["Tangerine", "light", "right", { layout: "compact", accent: "#9a3b00", radius: 16, font: "system", spacing: "regular", shadow: "soft", typeface: F, parts: { primary: pill } }],
  ["Deep Sea", "dark", "left", { layout: "panel", accent: "#16506a", radius: 18, font: "system", spacing: "airy", shadow: "deep", surface: "#08141b", ink: "#dcedf5", illustration: "/b3/wave.svg", prefs: { control: "switch", cards: true } }],
  ["Hotel", "light", "center", { layout: "concierge", accent: "#3a2f22", radius: 2, font: "serif", spacing: "airy", shadow: "soft", surface: "#fbf8f2", ink: "#211a12", logo: "/b3/logo-north.svg", order: ["heading", "message", "logo", "policy"], devices: { mobile: { align: "center" } } }],
  ["Lattice", "auto", "center", { layout: "ribbon", accent: "#2d4f7a", radius: 10, font: "system", spacing: "regular", shadow: "soft", prefs: { control: "pill" }, devices: { mobile: { layout: "bar", radius: 0 } } }],
  ["Ink", "light", "right", { layout: "drawer", accent: "#1e1e24", radius: 0, font: "serif", spacing: "regular", shadow: "none", surface: "#fefefe", ink: "#0c0c10", parts: { heading: { "font-weight": "500", "letter-spacing": "-0.01em" } } }],
  ["Sundial", "light", "left", { layout: "modal", accent: "#7a5200", radius: 20, font: "system", spacing: "regular", shadow: "deep", surface: "#fffaf0", ink: "#2a1d00", illustration: "/b3/stars.svg", order: ["illustration", "heading", "message", "policy"], devices: { mobile: { layout: "drawer", hideIllustration: true } } }],
  ["Bastion", "dark", "right", { layout: "concierge", accent: "#2c4559", radius: 8, font: "system", spacing: "compact", shadow: "deep", illustration: "/b3/shield.svg", prefs: { control: "checkbox", cards: true } }],
  ["Plume", "light", "center", { layout: "bar", accent: "#57306e", radius: 24, font: "serif", spacing: "airy", shadow: "soft", typeface: F, devices: { mobile: { radius: 0, margin: 0 }, tablet: { width: 600 } } }],
  ["Thicket", "dark", "left", { layout: "drawer", accent: "#2e5130", radius: 0, font: "serif", spacing: "airy", shadow: "none", surface: "#0f160f", ink: "#e3f0e2", illustration: "/b3/leaf.svg" }],
  ["Kernel", "dark", "center", { layout: "compact", accent: "#364a3c", radius: 4, font: "mono", spacing: "compact", shadow: "soft", logo: "/b3/logo-pixel.svg", prefs: { control: "checkbox" }, parts: { heading: { "text-transform": "lowercase" } } }],
].map(([name, theme, position, brand]) => ({ name, theme, position, brand }));
looks.splice(looks.length - 1, 0, ...looks4);
