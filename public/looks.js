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
    detail.textContent = layout + " · " + look.theme;
    card.append(tile, title, detail);
    card.onclick = () => choose(look);
    root.append(card);
  }
}
