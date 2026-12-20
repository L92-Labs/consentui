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
  spacing: "regular",
  shadow: "soft",
};
// Builder 3.0 fields have no form control of their own: builder3.js edits
// them through design.v3()/design.setV3() and they ride along in brand().
const v3Keys = ["typeface", "illustration", "devices", "prefs", "parts", "preset"];
export function editor({ field, run, status, changed }) {
  let v3 = {};
  const listeners = new Set();
  const rules = field("rules");
  for (const market of markets)
    $("market").add(new Option(market.name, market.regions[0]));
  function describe() {
    const market = marketFor($("region").value);
    $("review").textContent = market
      ? market.name + " · " + market.review
      : "Default notice. All optional services require opt-in.";
  }
  const scope = $("marketScope");
  $("market").onchange = () => {
    const market = marketFor($("market").value);
    scope.replaceChildren(
      new Option("Whole market", ""),
      ...(market?.regions ?? []).map(
        (code) => new Option(code + " only", code),
      ),
    );
    scope.disabled = !(market?.regions.length > 1);
    scope.onchange();
  };
  scope.onchange = () => {
    $("region").value = scope.value || $("market").value;
    $("region").dispatchEvent(new Event("input"));
    const selected = marketFor($("region").value);
    $("suggestCopy").hidden = !selected || selected.locale === "auto";
    if (!$("suggestCopy").hidden) {
      $("suggestCopy").textContent =
        "Review suggested wording · " + selected.locale;
      $("suggestCopy").onclick = () => {
        $("center").open = true;
        $("copyLang").value = selected.locale;
        $("copyLang").onchange();
        $("copyTitle").focus();
      };
    }
    let rule;
    try {
      rule = JSON.parse(rules.value).find((r) =>
        r.regions.includes($("region").value),
      );
    } catch {
      status("Check the regional rules JSON.", "warn");
      return;
    }
    $("localText").value = rule?.vendors || "";
    $("localUrl").value = rule?.privacyUrl || "";
  };
  $("region").oninput = describe;
  const map = document.createElement("div"),
    heading = document.createElement("button"),
    tiles = document.createElement("div");
  heading.textContent = "Coverage by region";
  tiles.className = "coverageTiles";
  map.append(heading, tiles);
  $("market").closest("label").after(map);
  function coverage() {
    const codes = markets.flatMap((m) => m.regions).sort();
    let rows;
    try {
      rows = JSON.parse(rules.value || "[]");
      if (!Array.isArray(rows)) throw Error();
    } catch {
      tiles.textContent = "Fix regional rules to view coverage.";
      return;
    }
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    tiles.replaceChildren();
    for (const code of codes) {
      const country = code.split("-")[0],
        market = marketFor(code);
      const matched =
        rows.find(
          (r) => Array.isArray(r?.regions) && r.regions.includes(code),
        ) ||
        rows.find(
          (r) => Array.isArray(r?.regions) && r.regions.includes(country),
        );
      const tile = document.createElement("button");
      tile.type = "button";
      tile.textContent = code;
      tile.title =
        names.of(country) +
        " · " +
        (matched ? "Regional override" : "Default notice");
      tile.setAttribute("aria-label", code + " · " + tile.title);
      tile.dataset.active = String(!!matched);
      tile.onclick = () => {
        $("market").value = market.regions[0];
        $("market").onchange();
        scope.value = code;
        scope.onchange();
      };
      tiles.append(tile);
    }
  }
  heading.type = "button";
  tiles.id = "coverageList";
  tiles.hidden = true;
  heading.setAttribute("aria-controls", tiles.id);
  heading.setAttribute("aria-expanded", "false");
  heading.onclick = () => {
    tiles.hidden = !tiles.hidden;
    heading.setAttribute("aria-expanded", String(!tiles.hidden));
    if (!tiles.hidden) coverage();
  };
  rules.addEventListener("input", coverage);
  function defaults() {
    const enabled = purposes.filter((p) => field(p).checked);
    if (!enabled.length) throw Error("Select purposes first.");
    return regionalDefaults(enabled, Number(field("expiresInDays").value));
  }
  function write(rows) {
    rules.value = JSON.stringify(rows, null, 2);
    coverage();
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
    if (scope.value) template.regions = [scope.value];
    const remaining = rows
      .map((r) => ({
        ...r,
        regions: r.regions.filter((c) => !template.regions.includes(c)),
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
    const order = [...$("blockOrder").children].map((e) => e.dataset.part);
    return {
      accent: $("accent").value,
      radius: Number($("radius").value),
      ...($("bannerWidth").dataset.custom
        ? { width: Number($("bannerWidth").value) }
        : {}),
      ...($("bannerMargin").dataset.custom
        ? { margin: Number($("bannerMargin").value) }
        : {}),
      ...($("surface").dataset.custom
        ? { surface: $("surface").value, ink: $("ink").value }
        : {}),
      font: $("font").value,
      ...($("fontSize").value && { fontSize: Number($("fontSize").value) }),
      ...($("border").value && { border: Number($("border").value) }),
      ...($("launcher").value && { launcher: $("launcher").value }),
      ...($("centerStyle").value && { centerStyle: $("centerStyle").value }),
      layout: $("layout").value,
      spacing: $("spacing").value,
      shadow: $("shadow").value,
      ...(logo ? { logo } : {}),
      ...(order.length === 3 && order.join() !== "heading,message,policy"
        ? { order }
        : {}),
      ...structuredClone(v3),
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
  function apply(b) {
    v3 = {};
    for (const k of v3Keys) if (b[k] !== undefined) v3[k] = structuredClone(b[k]);
    if (b.order?.some((k) => k === "logo" || k === "illustration"))
      v3.order = [...b.order];
    for (const fn of listeners) fn(v3);
    for (const [id, key, fallback] of [
      ["bannerWidth", "width", 448],
      ["bannerMargin", "margin", 16],
      ["surface", "surface", "#ffffff"],
      ["ink", "ink", "#24242a"],
    ]) {
      $(id).dataset.custom = b[key] === undefined ? "" : "yes";
      $(id).value = b[key] ?? fallback;
    }
    for (const k of [
      ...Object.keys(standard),
      "logo",
      "fontSize",
      "border",
      "launcher",
      "centerStyle",
    ])
      $(k).value = b[k] ?? standard[k] ?? "";
    for (const id of b.order || ["heading", "message", "policy"]) {
      const row = $("blockOrder").querySelector('[data-part="' + id + '"]');
      if (row) $("blockOrder").append(row);
    }
    swatch();
  }
  $("saveStyle").onclick = run(() => {
    const style = brand();
    if (!validBrand(style)) throw Error("Fix the design warnings first.");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(style, null, 2)], { type: "application/json" }),
    );
    link.download = "consentui-design.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  $("loadStyle").onchange = run(async () => {
    const file = $("loadStyle").files[0];
    if (!file) return;
    $("loadStyle").value = "";
    if (file.size > 16384)
      throw Error("Choose a small ConsentUI design template.");
    const template = JSON.parse(await file.text());
    const b = template?.brand ?? template;
    if (
      !validBrand(b) ||
      (template.brand &&
        (!["auto", "light", "dark"].includes(template.theme) ||
          !["left", "center", "right"].includes(template.position)))
    )
      throw Error("Invalid template or insufficient contrast.");
    if (template.brand) {
      field("theme").value = template.theme;
      field("position").value = template.position;
    }
    apply(b);
    $("layout").dispatchEvent(new Event("input", { bubbles: true }));
    changed();
  });
  return {
    apply,
    brand,
    v3: () => structuredClone(v3),
    setV3(next) {
      v3 = structuredClone(next);
      swatch();
    },
    onV3(fn) {
      listeners.add(fn);
    },
    read() {
      const b = brand();
      if (!validBrand(b))
        throw Error(
          "Use 4.5:1 contrast for text on the background and white labels on the action color. Use a relative logo path such as /logo.svg.",
        );
      return b;
    },
    reset(c) {
      const b = c.brand || standard;
      apply(b);
      if (!tiles.hidden) coverage();
      $("market").value = $("localText").value = $("localUrl").value = "";
      scope.replaceChildren(new Option("Whole market", ""));
      scope.disabled = true;
      $("suggestCopy").hidden = true;
      swatch();
      describe();
    },
  };
}
