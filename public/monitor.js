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
            ? "Passed"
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
  for (const report of data.audits) {
    const row = node("details", ""),
      head = node("summary", date(report.created));
    head.append(
      node(
        "span",
        report.state === "pass"
          ? "Passed"
          : report.state === "review"
            ? "Review"
            : "Unavailable",
        "badge" + (report.state === "pass" ? "" : " warn"),
      ),
    );
    row.append(head);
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
      }[check.scenario];
      row.append(
        node(
          "p",
          label +
            " · " +
            (!check.complete
              ? "Controls unavailable"
              : check.matches.join(", ") || "No known tracker detected"),
        ),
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
