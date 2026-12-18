import {
  markets,
  marketFor,
  regionalDefaults,
  contrastWithWhite,
  validBrand,
  purposes,
} from "./index.js";
const $ = (id) => document.getElementById(id);
const standard = {
  accent: "#173e32",
  font: "system",
  layout: "panel",
  radius: 16,
};
export function editor({ field, run, status, changed }) {
  const rules = field("rules");
  for (const market of markets)
    $("market").add(new Option(market.name, market.regions[0]));
  function describe() {
    const market = marketFor($("region").value);
    $("review").textContent = market
      ? market.name + " · " + market.review
      : "Default notice. All optional services require opt-in.";
  }
  $("market").onchange = () => {
    $("region").value = $("market").value;
    describe();
    const selected = marketFor($("region").value);
    const rule = JSON.parse(rules.value).find((r) =>
      r.regions.includes(selected?.regions[0]),
    );
    $("localText").value = rule?.vendors || "";
    $("localUrl").value = rule?.privacyUrl || "";
  };
  $("region").oninput = describe;
  function defaults() {
    const enabled = purposes.filter((p) => field(p).checked);
    if (!enabled.length) throw Error("Select purposes first.");
    return regionalDefaults(enabled, Number(field("expiresInDays").value));
  }
  function write(rows) {
    rules.value = JSON.stringify(rows, null, 2);
    changed();
    describe();
  }
  $("allMarkets").onclick = run(() => {
    const rows = defaults();
    if (
      JSON.parse(rules.value).length &&
      !confirm("Replace current rules and regional disclosures with templates?")
    )
      return;
    write(rows);
    $("market").onchange();
    status(
      "Regional rules added. Check the language, local disclosures and enabled purposes for each market before publishing.",
    );
  });
  $("applyMarket").onclick = run(() => {
    const selected = marketFor($("market").value);
    if (!selected) throw Error("Choose a market.");
    const rows = JSON.parse(rules.value);
    const template = defaults()[markets.indexOf(selected)];
    const remaining = rows
      .map((r) => ({
        ...r,
        regions: r.regions.filter((c) => !selected.regions.includes(c)),
      }))
      .filter((r) => r.regions.length);
    const disclosure = $("localText").value.trim(),
      link = $("localUrl").value.trim();
    if (link && new URL(link).protocol !== "https:")
      throw Error("Use an HTTPS privacy URL.");
    write([
      ...remaining,
      {
        ...template,
        ...(disclosure ? { vendors: disclosure } : {}),
        ...(link ? { privacyUrl: link } : {}),
      },
    ]);
    status(
      "Market rule updated from the current purposes and duration. Preview before publishing.",
    );
  });
  function brand() {
    const logo = $("logo").value.trim();
    return {
      accent: $("accent").value,
      radius: Number($("radius").value),
      font: $("font").value,
      layout: $("layout").value,
      ...(logo ? { logo } : {}),
    };
  }
  function swatch() {
    const b = brand();
    const ratio = contrastWithWhite(b.accent);
    $("contrast").textContent =
      ratio.toFixed(2) +
      ":1 · " +
      (ratio >= 4.5 ? "Pass" : "Choose a darker color for white text");
    $("swatch").style.backgroundColor = b.accent;
    $("swatch").style.borderRadius = b.radius + "px";
    $("swatch").style.fontFamily = {
      system: "system-ui",
      mono: "monospace",
      serif: "serif",
    }[b.font];
  }
  $("appearance").oninput = swatch;
  return {
    read() {
      const b = brand();
      if (!validBrand(b))
        throw Error(
          "Use 4.5:1 contrast or higher and a relative logo path such as /logo.svg.",
        );
      return b;
    },
    reset(c) {
      const b = c.brand || standard;
      for (const k of [...Object.keys(standard), "logo"])
        $(k).value = b[k] ?? "";
      $("market").value = $("localText").value = $("localUrl").value = "";
      swatch();
      describe();
    },
  };
}
export function overview(rows, projects, select) {
  const view = $("overviewRows");
  view.replaceChildren();
  for (const project of projects) {
    const days = rows.filter((r) => r.id === project.id && r.day);
    const sum = (key) => days.reduce((n, r) => n + r[key], 0);
    const button = document.createElement("button");
    button.textContent =
      project.config.name +
      " · " +
      (project.config.environment || "production") +
      " · " +
      sum("granted") +
      " opt-in / " +
      (sum("total") - sum("granted")) +
      " refused";
    button.onclick = () => select(project);
    const detail = document.createElement("details"),
      title = document.createElement("summary");
    title.textContent = "Daily choices · " + days.length + " active days";
    detail.append(title);
    for (const d of days) {
      const row = document.createElement("p"),
        bar = document.createElement("meter");
      bar.max = d.total;
      bar.value = d.granted;
      bar.setAttribute("aria-label", "Opt-in share");
      row.append(
        d.day + " ",
        bar,
        " " + d.granted + " of " + d.total + " opted in",
      );
      detail.append(row);
    }
    view.append(button, detail);
  }
  if (!projects.length)
    view.textContent = "Create a project to see its totals.";
}
