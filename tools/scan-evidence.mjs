export function unique(...lists) {
  return [...new Set(lists.flat())];
}

export function monitorEvidence(report) {
  if (!Array.isArray(report.pages)) return report;
  return {
    inventory: report.mode === "inventory",
    pageReports: report.pages.map((page) =>
      page.state === "unavailable"
        ? { unavailable: true }
        : {
            banner: page.banner,
            proxy: page.results.some((row) => row.proxyIndicators.length > 0),
            results: page.results.map(
              ({ scenario, complete, matches, granted, delayedMatches }) => ({
                scenario,
                complete,
                matches,
                granted,
                delayedMatches,
              }),
            ),
          },
    ),
    newVendors: report.newVendors,
  };
}

export function remediation(pages) {
  const actions = new Map();
  function add(code, action, page, vendor) {
    const key = JSON.stringify([code, vendor]);
    if (!actions.has(key))
      actions.set(key, { code, action, vendor, pages: [] });
    const item = actions.get(key);
    if (!item.pages.includes(page)) item.pages.push(page);
  }
  for (const page of pages) {
    if (page.state === "unavailable") {
      add(
        "check_page",
        "Check that the page loads on the configured origin.",
        page.path,
      );
      continue;
    }
    if (!page.banner)
      add(
        "install_banner",
        "Install ConsentUI and run the consent choices again.",
        page.path,
      );
    for (const row of page.results) {
      if (!row.complete && page.banner)
        add(
          "verify_controls",
          "Verify that the banner can save and reopen this choice.",
          page.path,
        );
      for (const vendor of row.violations)
        add(
          row.scenario === "withdraw" ? "stop_after_withdrawal" : "gate_vendor",
          row.scenario === "withdraw"
            ? "Stop event producers and clear vendor storage when the user withdraws consent."
            : "Gate the vendor loader and event producers on its configured consent purposes.",
          page.path,
          vendor,
        );
      if (row.proxyIndicators.length)
        add(
          "review_proxy",
          "Trace the possible first-party proxy in your application and gate its calls if it sends optional tracking.",
          page.path,
        );
    }
  }
  return [...actions.values()];
}

export function diffScans(previous, current) {
  if (
    !previous?.origin ||
    previous.origin !== current?.origin ||
    !Array.isArray(previous.results) ||
    !Array.isArray(current.results)
  )
    throw Error("Compare two scan reports for the same origin");
  const rows = (report) =>
    report.pages
      ? report.pages.flatMap((page) => page.results)
      : report.results;
  const comparable = (report) =>
    (report.mode ?? "audit") === (current.mode ?? "audit") &&
    JSON.stringify(report.pages?.map((page) => page.path).sort() ?? ["/"]) ===
      JSON.stringify(current.pages?.map((page) => page.path).sort() ?? ["/"]) &&
    rows(report).length > 0 &&
    report.pages?.some((page) => page.state === "unavailable") !== true &&
    rows(report).every((row) => row.complete);
  const coverageComparable = comparable(previous) && comparable(current);
  const changes = (key) => {
    const before = unique(...rows(previous).map((row) => row[key] ?? []));
    const after = unique(...rows(current).map((row) => row[key] ?? []));
    return {
      added: after.filter((name) => !before.includes(name)),
      removed: coverageComparable
        ? before.filter((name) => !after.includes(name))
        : [],
    };
  };
  return {
    coverageComparable,
    vendors: changes("matches"),
    violations: changes("violations"),
    cookies: changes("cookies"),
    storage: changes("storage"),
    hosts: changes("hosts"),
    proxyIndicators: changes("proxyIndicators"),
  };
}
