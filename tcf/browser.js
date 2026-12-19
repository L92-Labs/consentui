import { GVL, TCModel, TCString, Segment } from "@iabtcf/core";
import { CmpApi } from "@iabtcf/cmpapi";

function node(tag, text, parent) {
  const e = document.createElement(tag);
  e.textContent = text;
  parent.append(e);
  return e;
}
function link(parent, label, url) {
  if (!url || !/^https:\/\//i.test(url)) return;
  const a = node("a", label, parent);
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
}
export async function mountTCF({
  list,
  vendorIds,
  country,
  preview = false,
  revision = "1",
  onChoice = () => {},
}) {
  const id = __ASSIGNED_CMP_ID__;
  if (!preview && !id)
    throw Error("Live TCF requires an assigned CMP ID build.");
  if (
    !preview &&
    (typeof window.__tcfapi !== "function" || !Array.isArray(window.__tcfapi()))
  )
    throw Error("Install the IAB stub before ConsentUI. Do not run two CMPs.");
  if (
    !/^[A-Z]{2}$/.test(country) ||
    list?.gvlSpecificationVersion !== 3 ||
    list.tcfPolicyVersion !== 5 ||
    !Number.isInteger(list.vendorListVersion) ||
    list.vendorListVersion <= 0
  )
    throw Error("Expected country code and GVL v3, policy 5.");
  if (
    !Array.isArray(vendorIds) ||
    !vendorIds.length ||
    new Set(vendorIds).size !== vendorIds.length
  )
    throw Error("Choose unique vendor IDs.");
  const vendors = vendorIds.map((i) => {
    const v = list.vendors[i];
    if (!Number.isInteger(i) || i < 1 || v?.id !== i || v.deletedDate)
      throw Error("Unknown or inactive vendor.");
    return v;
  });
  if (
    !preview &&
    (!Number.isFinite(Date.parse(list.lastUpdated)) ||
      Date.parse(list.lastUpdated) > Date.now() ||
      Date.now() - Date.parse(list.lastUpdated) > 14 * 86400000)
  )
    throw Error("Refresh the cached vendor list.");
  const gvl = new GVL({
    ...list,
    vendors: Object.fromEntries(vendors.map((v) => [v.id, v])),
  });
  await gvl.readyPromise;
  const groups = {
    purposeConsents: "purposes",
    purposeLegitimateInterests: "legIntPurposes",
    specialFeatureOptins: "specialFeatures",
  };
  const used = (k) =>
    [...new Set(vendors.flatMap((v) => v[k]))].sort((a, b) => a - b);
  const index = {};
  for (const [group, k] of Object.entries(groups)) index[group] = used(k);
  index.vendorConsents = vendors
    .filter((v) => v.purposes.length)
    .map((v) => v.id);
  index.vendorLegitimateInterests = vendors
    .filter((v) => v.legIntPurposes.length)
    .map((v) => v.id);
  const scope = JSON.stringify([
    id,
    country,
    revision,
    list.vendorListVersion,
    list.tcfPolicyVersion,
    [...vendorIds].sort(),
  ]);
  const storage = "consentui:tcf:" + location.hostname;
  let saved;
  if (!preview)
    try {
      const s = JSON.parse(localStorage.getItem(storage));
      if (
        s?.scope === scope &&
        s.until > Date.now() &&
        s.until <= Date.now() + 180 * 86400000 &&
        Object.keys(index).every(
          (k) =>
            Array.isArray(s.choice[k]) &&
            s.choice[k].every((i) => index[k].includes(i)),
        )
      ) {
        const decoded = TCString.decode(s.tc);
        if (
          decoded.cmpId === id &&
          decoded.publisherCountryCode === country &&
          decoded.vendorsDisclosed.size === vendorIds.length &&
          decoded.isServiceSpecific &&
          decoded.vendorListVersion === list.vendorListVersion &&
          decoded.policyVersion === list.tcfPolicyVersion &&
          vendorIds.every((i) => decoded.vendorsDisclosed.has(i)) &&
          Object.keys(index).every(
            (k) =>
              decoded[k].size === s.choice[k].length &&
              index[k].every(
                (i) => decoded[k].has(i) === s.choice[k].includes(i),
              ),
          )
        )
          saved = s;
      }
    } catch {}
  let api;
  const launcher = node("button", "Privacy settings", document.body);
  launcher.type = "button";
  launcher.className = "tcf-open";
  const dialog = node("dialog", "", document.body);
  dialog.className = "tcf-dialog";
  dialog.setAttribute("aria-label", "Privacy choices");
  const content = node("div", "", dialog);
  if (preview) node("small", "PREVIEW · No consent signals sent", content);
  node("h2", "Your privacy choices", content);
  node(
    "p",
    "We and " +
      vendors.length +
      " partner" +
      (vendors.length === 1 ? "" : "s") +
      " use data for the purposes below. You can refuse, change your mind or object to legitimate interests at any time in Privacy settings.",
    content,
  );
  for (const [k, heading] of [
    ["purposes", "Consent"],
    ["legIntPurposes", "Legitimate interests"],
    ["specialPurposes", "Special purposes"],
    ["features", "Features"],
    ["specialFeatures", "Optional special features"],
  ]) {
    if (!used(k).length) continue;
    const p = node("p", "", content);
    node("strong", heading + " · ", p);
    p.append(
      used(k)
        .map((i) => list[k === "legIntPurposes" ? "purposes" : k][i].name)
        .join(" · "),
    );
  }
  const panel = node("div", "", content);
  panel.hidden = true;
  const boxes = {};
  function option(group, i, label, description) {
    const row = node("label", "", panel),
      input = node("input", "", row);
    input.type = "checkbox";
    input.name = group;
    input.value = i;
    (boxes[group] ??= []).push(input);
    row.append(label);
    if (description) {
      const more = node("details", "", panel);
      node("summary", "Description and examples", more);
      node("small", description, more);
    }
  }
  for (const [group, k] of Object.entries(groups)) {
    if (!index[group].length) continue;
    node(
      "h3",
      group === "purposeConsents"
        ? "Allow purposes"
        : group === "specialFeatureOptins"
          ? "Allow special features"
          : "Legitimate interests · switch off to object",
      panel,
    );
    for (const i of index[group]) {
      const item = list[k === "legIntPurposes" ? "purposes" : k][i];
      option(
        group,
        i,
        item.name,
        [item.description, ...(item.illustrations || [])].join(" "),
      );
    }
  }
  node("h3", "Partners", panel);
  for (const v of vendors) {
    node("h4", v.name, panel);
    if (index.vendorConsents.includes(v.id))
      option("vendorConsents", v.id, "Allow consent-based processing");
    if (index.vendorLegitimateInterests.includes(v.id))
      option("vendorLegitimateInterests", v.id, "Allow legitimate interests");
    for (const [k, title] of Object.entries({
      purposes: "Consent",
      legIntPurposes: "Legitimate interests",
      specialPurposes: "Special purposes",
      features: "Features",
      specialFeatures: "Special features",
      dataDeclaration: "Data categories",
    })) {
      if (v[k]?.length)
        node(
          "small",
          title +
            " · " +
            v[k]
              .map(
                (i) =>
                  list[
                    k === "legIntPurposes"
                      ? "purposes"
                      : k === "dataDeclaration"
                        ? "dataCategories"
                        : k
                  ][i].name,
              )
              .join(", "),
          panel,
        );
    }
    const urls = v.urls?.find((u) => u.langId === "en") || v.urls?.[0];
    node(
      "small",
      [
        v.usesCookies
          ? "Cookie lifetime in seconds · " +
            (v.cookieMaxAgeSeconds ?? "session")
          : "No cookies",
        v.usesNonCookieAccess ? "Other device storage" : "",
        v.cookieRefresh ? "Cookies refreshed" : "",
        v.dataRetention?.stdRetention != null
          ? "Standard retention in days · " + v.dataRetention.stdRetention
          : "",
      ]
        .filter(Boolean)
        .join(" · "),
      panel,
    );
    for (const k of ["purposes", "specialPurposes"])
      for (const [i, days] of Object.entries(v.dataRetention?.[k] || {}))
        node("small", list[k][i].name + " · " + days + " days", panel);
    link(panel, "Privacy policy", urls?.privacy);
    link(panel, "Legitimate interests", urls?.legIntClaim);
    link(panel, "Device storage", v.deviceStorageDisclosureUrl);
  }
  const actions = node("div", "", dialog);
  actions.className = "tcf-actions";
  const reject = node("button", "Reject all", actions),
    edit = node("button", "Manage choices", actions),
    accept = node("button", "Accept all", actions);
  const read = () =>
    Object.fromEntries(
      Object.keys(index).map((k) => [
        k,
        (boxes[k] || []).filter((b) => b.checked).map((b) => Number(b.value)),
      ]),
    );
  function set(choice) {
    for (const [k, inputs] of Object.entries(boxes))
      for (const b of inputs)
        b.checked = choice
          ? choice[k].includes(+b.value)
          : k.endsWith("LegitimateInterests");
  }
  function encode(choice) {
    const m = new TCModel(gvl);
    m.cmpId = id;
    m.cmpVersion = 1;
    m.isServiceSpecific = true;
    m.publisherCountryCode = country;
    m.consentScreen = panel.hidden ? 0 : 1;
    for (const [key, ids] of Object.entries(choice))
      for (const i of ids) m[key].set(i);
    return TCString.encode(m, {
      segments: [Segment.CORE, Segment.VENDORS_DISCLOSED],
    });
  }
  function open() {
    panel.hidden = true;
    edit.textContent = "Manage choices";
    set(saved?.choice);
    launcher.hidden = true;
    dialog.showModal();
    content.scrollTop = 0;
    api?.update(saved?.tc || encode(read()), true);
  }
  function finish(choice) {
    const tc = preview ? null : encode(choice);
    saved = { scope, choice, tc, until: Date.now() + 180 * 86400000 };
    if (!preview)
      try {
        localStorage.setItem(storage, JSON.stringify(saved));
      } catch {
        try {
          localStorage.removeItem(storage);
        } catch {}
      }
    dialog.close();
    launcher.hidden = false;
    api?.update(tc, false);
    onChoice(structuredClone(choice));
  }
  launcher.onclick = open;
  dialog.oncancel = (e) => {
    e.preventDefault();
    if (saved) {
      dialog.close();
      launcher.hidden = false;
      api?.update(saved.tc, false);
    }
  };
  reject.onclick = () =>
    finish(Object.fromEntries(Object.keys(index).map((k) => [k, []])));
  accept.onclick = () => finish(index);
  edit.onclick = () => {
    if (!panel.hidden) return finish(read());
    panel.hidden = false;
    edit.textContent = "Save choices";
    panel.querySelector("input")?.focus();
  };
  if (!preview) api = new CmpApi(id, 1, true);
  if (saved) api.update(saved.tc, false);
  else open();
  return { open };
}
