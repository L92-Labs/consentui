// The live checker supplies its configured dashboard URL and observed report.
(() => {
  const purposeLabels = {
    analytics: "Analytics",
    replay: "Session replay",
    preferences: "Preferences",
    marketing: "Marketing",
  };
  const controls = [
    ["Accept control", "accept", "Available"],
    ["Reject control", "reject", "Available"],
    ["Settings control", "settings", "Available"],
    ["Reject smaller than accept", "rejectSmaller", "Check your chosen design"],
    ["Clipped banner or controls", "clipped", "Check on each viewport"],
    ["Optional choices preselected", "preselected", "Off until granted"],
  ];
  const list = (value) => Array.isArray(value) ? value : [];
  const names = (values) => [...new Set(values.filter(
    (value) => typeof value === "string" && value.length <= 120 && value.trim(),
  ))];
  const describe = (values, fallback) => values.length ? values.join(", ") : fallback;
  const purposeName = (value) => {
    if (value === "necessary") return "Necessary";
    return Object.hasOwn(purposeLabels, value) ? purposeLabels[value] : value;
  };

  function append(parent, tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    parent.append(node);
    return node;
  }

  function controlStatus(banners, key) {
    const yes = banners.some((banner) => banner[key] === true);
    const no = banners.some((banner) => banner[key] === false);
    if (yes && no) return "Varied across observations";
    if (!yes && !no) return "Unknown";
    const value = yes ? "Yes" : "No";
    return banners.some((banner) => typeof banner[key] !== "boolean")
      ? value + " where measured"
      : value;
  }

  function draftLink(dashboard, origin, vendors, purposes) {
    if (typeof dashboard !== "string" || typeof origin !== "string") return null;
    try {
      const site = new URL(origin);
      const target = new URL(dashboard);
      if (site.protocol !== "https:" || site.origin !== origin ||
          target.username || target.password ||
          !(target.protocol === "https:" || (target.protocol === "http:" &&
            ["localhost", "127.0.0.1"].includes(target.hostname)))) return null;
      target.pathname = target.pathname.replace(/\/+$/, "") + "/";
      target.search = "";
      target.hash = "scan=" + encodeURIComponent(JSON.stringify({
        origin,
        vendors: vendors.slice(0, 200),
        migration: true,
        purposes,
      }));
      return target.href;
    } catch {
      return null;
    }
  }

  window.renderMigrate11 = (root, data, dashboard) => {
    if (!root || !data) return;
    const rows = list(data.results).filter((row) => row?.observed === true);
    const banners = rows.map((row) => row.observations?.forensics?.banner)
      .filter((banner) => banner && typeof banner === "object" && !Array.isArray(banner));
    const cmp = names(banners.map((banner) => banner.cmp));
    const declared = names(banners.flatMap((banner) => list(banner.purposes)));
    const requests = names(rows.flatMap((row) => list(row.requests)));
    const storage = names(rows.flatMap((row) => list(row.storage)));
    const catalog = list(data.suggestions?.vendors);
    const requestedVendors = names(catalog
      .filter((vendor) => requests.includes(vendor?.name)).map((vendor) => vendor.name));
    const detectedPurposes = names(catalog
      .filter((vendor) => requests.includes(vendor?.name) || storage.includes(vendor?.name))
      .map((vendor) => vendor.purpose)).filter((purpose) => Object.hasOwn(purposeLabels, purpose));
    const draftPurposes = Object.keys(purposeLabels).filter((purpose) => declared.includes(purpose));
    const link = draftLink(dashboard, data.origin, requestedVendors, draftPurposes);

    root.replaceChildren();
    const details = append(root, "details", null, "cr-rubric");
    append(details, "summary", "Banner and ConsentUI migration");
    append(details, "p", banners.length
      ? "Banner controls and purpose declarations are limited to the captured views."
      : "Banner evidence is unavailable for this scan. Its controls and declarations are unknown.", "cr-sub");

    const table = append(append(details, "div", null, "cr-table"), "table");
    const headers = append(append(table, "thead"), "tr");
    for (const title of ["Banner feature", "Observed CMP", "ConsentUI draft"])
      append(headers, "th", title).scope = "col";
    const body = append(table, "tbody");
    const comparison = [
      ["Platform", describe(cmp, "Unknown"), "ConsentUI"],
      ["Declared purposes", describe(declared.map(purposeName), "Unknown"),
        describe(draftPurposes.map(purposeName), "Select purposes manually")],
      ...controls.map(([label, key, draft]) => {
        const captured = key === "rejectSmaller"
          ? banners.filter((banner) => banner.accept === true && banner.reject === true)
          : banners;
        return [label, controlStatus(captured, key), draft];
      }),
    ];
    for (const [label, observed, draft] of comparison) {
      const row = append(body, "tr");
      append(row, "th", label).scope = "row";
      append(row, "td", observed);
      append(row, "td", draft);
    }

    append(details, "h5", "Detected integrations");
    const evidence = append(details, "dl", null, "cr-summary");
    for (const [label, value] of [
      ["Declared services", "Unknown from captured banner evidence"],
      ["Request signals", describe(requests, "No recognized request signals captured")],
      ["Storage matches", describe(storage, "No recognized storage matches captured")],
      ["Purposes suggested by signals", describe(detectedPurposes.map(purposeName), "Unknown")],
    ]) {
      const item = append(evidence, "div");
      append(item, "dt", label);
      append(item, "dd", value);
    }
    const unknownHosts = Math.max(0, ...rows.map((row) => row.evidence?.unknownHosts)
      .filter((count) => Number.isSafeInteger(count) && count > 0));
    if (unknownHosts)
      append(details, "p", "Unclassified hosts in one observed step: up to " + unknownHosts + ".", "cr-sub");
    append(details, "p", "Confirm which services the site declares and what each service does. Signals may be incomplete, including for cookieless and server-side integrations.", "cr-sub");

    if (link) {
      append(details, "a", "Open migration draft", "cr-btn cr-btn-pri").href = link;
      append(details, "p", "Opens an unsaved project with supported banner purposes and request-matched service suggestions. Review both before saving.", "cr-sub");
    } else {
      append(details, "p", "Migration draft unavailable for this report.", "cr-sub");
    }
  };
})();
