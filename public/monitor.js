const get = (id) => document.getElementById(id);
function node(tag, text, cls) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (cls) element.className = cls;
  return element;
}
export function renderChecks(data, project) {
  const date = (t) => new Date(t).toLocaleString();
  const latest = data.audits[0];
  const added = data.audits.map((report, index) => {
    const previous = data.audits
      .slice(index + 1)
      .find(
        (run) =>
          run.checks.length && run.checks.every((check) => check.complete),
      );
    if (!previous) return [];
    const vendors = new Set(previous.checks.flatMap((check) => check.matches));
    return [...new Set(report.checks.flatMap((check) => check.matches))].filter(
      (name) => !vendors.has(name),
    );
  });
  const stale = latest && Date.now() - latest.created > 12 * 3600000;
  get("monitorState").textContent = data.invalid
    ? "Integrity warning. Review unverified records before relying on these results."
    : "Revision " +
      project.revision +
      " · Latest 100 submissions checked for a signed choice.";
  const cards = [
    ["Last choice", data.latest ? date(data.latest) : "Waiting"],
    ["Signature errors", String(data.invalid)],
    [
      "Latest scan",
      latest
        ? stale
          ? "Overdue"
          : latest.state === "pass"
            ? added[0].length
              ? "New vendor detected"
              : "Passed"
            : latest.state === "review"
              ? "Needs review"
              : "Unavailable"
        : "Not set up",
    ],
  ];
  get("health").replaceChildren(
    ...cards.map(([label, value]) => {
      const card = node("div", label, "metric");
      card.append(node("b", value));
      return card;
    }),
  );
  const runs = get("runs");
  runs.replaceChildren();
  if (!latest)
    runs.append(
      node(
        "p",
        "No browser checks for this revision yet. Configure a runner below.",
      ),
    );
  if (stale)
    runs.append(
      node(
        "p",
        "No report in 12 hours. Check the schedule and the current upload key.",
      ),
    );
  for (const [index, report] of data.audits.entries()) {
    const row = node("details", ""),
      head = node("summary", date(report.created));
    head.append(
      node(
        "span",
        report.state === "pass"
          ? added[index].length
            ? "New vendor"
            : "Passed"
          : report.state === "review"
            ? "Review"
            : "Unavailable",
        "badge" +
          (report.state === "pass" && !added[index].length ? "" : " warn"),
      ),
    );
    row.append(head);
    if (report.newVendors?.length)
      row.append(
        node("p", "Outside vendor baseline · " + report.newVendors.join(", ")),
      );
    if (added[index].length)
      row.append(
        node(
          "p",
          "New since previous complete scan · " + added[index].join(", "),
        ),
      );
    if (!report.checks.length)
      row.append(
        node("p", "The runner could not finish the scan. Review its logs."),
      );
    for (const check of report.checks) {
      const label = {
        initial: "Before consent",
        reject: "After rejection",
        accept: "After acceptance",
        withdraw: "After withdrawal",
        "analytics-only": "With analytics only",
      }[check.scenario];
      row.append(
        node(
          "p",
          label +
            " · " +
            (!check.complete
              ? "Could not verify consent choice"
              : check.matches.join(", ") || "No known tracker detected"),
        ),
      );
      if (check.violations?.length)
        row.append(
          node("p", "Review consent gating · " + check.violations.join(", ")),
        );
      if (check.delayedMatches?.length)
        row.append(
          node("p", "Detected later · " + check.delayedMatches.join(", ")),
        );
    }
    runs.append(row);
  }
  get("command").textContent =
    "CONSENTUI_BASE=" +
    location.origin +
    "\nCONSENTUI_PROJECT=" +
    project.id +
    "\nCONSENTUI_SITE=" +
    project.config.origin +
    "\n\n# Export these variables and the upload key, then run\nnpm run monitor";
}
