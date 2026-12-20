const get = (id) => document.getElementById(id);
function node(tag, text, cls) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (cls) element.className = cls;
  return element;
}
function downloadButton(revision, audits, label) {
  const button = node("button", label);
  button.type = "button";
  button.onclick = () => {
    const reports = audits.map(
      ({
        created,
        runner,
        state,
        checks,
        coverage,
        dialogQA,
        verification,
        newVendors,
        visual,
        rateAnomaly,
        newVendorCount,
      }) => ({
        created,
        runner,
        state,
        checks,
        coverage,
        dialogQA,
        verification,
        newVendors,
        visual,
        rateAnomaly,
        newVendorCount,
      }),
    );
    const file = new Blob([JSON.stringify({ revision, reports }, null, 2)], {
      type: "application/json",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download =
      "consent-monitor-" +
      (audits.length === 1 ? audits[0].created : "history") +
      ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };
  return button;
}

export function renderChecks(data, project) {
  const date = (t) => new Date(t).toLocaleString();
  const latest = data.audits[0];
  const changes = data.audits.map((report, index) => {
    const previous = data.audits
      .slice(index + 1)
      .find(
        (run) =>
          run.runner === report.runner &&
          (run.coverage?.pages ?? 1) === (report.coverage?.pages ?? 1) &&
          Boolean(run.coverage?.inventory) ===
            Boolean(report.coverage?.inventory) &&
          (!run.coverage ||
            run.coverage.inventory ||
            run.coverage.banners === run.coverage.pages) &&
          run.checks.length &&
          run.checks.every((check) => check.complete),
      );
    if (!previous) return { added: [], removed: [] };
    const vendors = new Set(previous.checks.flatMap((check) => check.matches));
    const current = new Set(report.checks.flatMap((check) => check.matches));
    const complete =
      report.checks.length &&
      report.checks.every((check) => check.complete) &&
      (!report.coverage ||
        report.coverage.inventory ||
        report.coverage.banners === report.coverage.pages);
    return {
      added: [...current].filter((name) => !vendors.has(name)),
      removed: complete
        ? [...vendors].filter((name) => !current.has(name))
        : [],
    };
  });
  const stale = latest && Date.now() - latest.created > 12 * 3600000;
  const flagged = (report) =>
    report.state !== "pass" ||
    changes[data.audits.indexOf(report)].added.length > 0;
  const recent = data.audits.filter(
    (a) => a.created >= Date.now() - 7 * 86400000,
  );
  const byRunner = new Map();
  for (const run of recent)
    if (!byRunner.has(run.runner)) byRunner.set(run.runner, run);
  const openProfiles = [...byRunner.values()].filter(flagged);
  const unresolved = byRunner.size > 1 && openProfiles.length > 0;
  get("monitorState").textContent = data.invalid
    ? "Integrity warning. Review unverified records before relying on these results."
    : "Revision " +
      project.revision +
      " · Latest 100 submissions checked for a signed choice.";
  const cards = [
    ["Last choice", data.latest ? date(data.latest) : "Waiting"],
    ["Signature errors", String(data.invalid)],
    [
      byRunner.size > 1 ? "Runner checks" : "Latest scan",
      latest
        ? stale
          ? "Overdue"
          : unresolved
            ? openProfiles.length + " flagged"
            : latest.state === "pass"
              ? changes[0].added.length
                ? "New vendor detected"
                : "Passed"
              : latest.state === "review"
                ? "Needs review"
                : "Unavailable"
        : "Not set up",
    ],
  ];
  const scanTone = !latest
    ? "pending"
    : unresolved || stale || latest.state !== "pass" || changes[0].added.length
      ? "bad"
      : "ok";
  const tones = [
    data.latest ? "ok" : "pending",
    data.invalid ? "bad" : "ok",
    scanTone,
  ];
  get("health").replaceChildren(
    ...cards.map(([label, value], i) => {
      const card = node("div", label, "metric " + tones[i]);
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
  if (latest) {
    const problems = recent.filter(flagged);
    const week = node("details", "", "run");
    week.append(
      node(
        "summary",
        "Last 7 days · " +
          recent.length +
          " retained checks · " +
          problems.length +
          " flagged",
      ),
    );
    week.append(
      node(
        "p",
        "Current revision, up to 30 checks. A later pass marks recovery for this check, without proving a permanent fix.",
      ),
    );
    if (problems.length) week.append(node("h4", "Incident timeline"));
    for (const issue of problems) {
      const recovery = recent.findLast(
        (a) =>
          a.runner === issue.runner && a.created > issue.created && !flagged(a),
      );
      week.append(
        node(
          "p",
          date(issue.created) +
            " · " +
            (issue.runner ? issue.runner + " · " : "") +
            [
              issue.rateAnomaly && "Consent rate change",
              (issue.newVendorCount ||
                issue.newVendors?.length ||
                changes[data.audits.indexOf(issue)].added.length) &&
                "New tracker",
              issue.visual?.changed && "Visual change",
              issue.visual?.missing && "Missing baseline or capture",
              issue.state,
            ]
              .filter(Boolean)
              .join(" · ") +
            " · " +
            (recovery
              ? "Passed again " + date(recovery.created)
              : "Awaiting a passing check"),
        ),
      );
    }
    runs.append(
      week,
      downloadButton(project.revision, data.audits, "Download history (JSON)"),
    );
  }
  for (const [index, report] of data.audits.entries()) {
    const { added, removed } = changes[index];
    const row = node("details", "", "run"),
      head = node("summary", "");
    head.append(node("time", date(report.created), "num"));
    if (report.runner) head.append(node("span", report.runner, "badge"));
    head.append(
      node(
        "span",
        report.state === "pass"
          ? added.length
            ? "New vendor"
            : "Passed"
          : report.state === "review"
            ? "Review"
            : "Unavailable",
        "badge" + (report.state === "pass" && !added.length ? "" : " warn"),
      ),
    );
    row.append(
      head,
      downloadButton(project.revision, [report], "Download report (JSON)"),
    );
    if (report.rateAnomaly)
      row.append(
        node(
          "p",
          "Consent rate shifted outside the expected range. Check the trend in Insights.",
        ),
      );
    if (report.newVendorCount)
      row.append(
        node("p", "New since a comparable scan · " + report.newVendorCount),
      );
    if (report.visual) {
      const { compared, changed, missing } = report.visual;
      row.append(
        node(
          "p",
          "Visual evidence · " +
            compared +
            " compared · " +
            changed +
            " changed · " +
            missing +
            " missing. Images stay on the runner.",
        ),
      );
    }
    if (report.verification) {
      const v = report.verification;
      const verdict = (checked, failures) =>
        [
          checked + " of " + v.scenarios + " checked",
          failures + " need review",
          v.scenarios - checked - failures + " unverified",
        ].join(" · ");
      row.append(
        node(
          "p",
          "Google consent · " +
            verdict(v.googleChecked + v.googleWithheld, v.googleFailures) +
            " (" +
            v.googleWithheld +
            " withheld)",
        ),
        node(
          "p",
          "Server delivery (operator reports) · " +
            verdict(v.serverAttested, v.serverFailures),
        ),
        node(
          "p",
          "Replay concerns · " +
            v.replayFailures +
            " · Booking links · " +
            v.bookingLinks +
            " · Frames · " +
            v.frames +
            " · Image requests · " +
            v.pixels,
        ),
        node(
          "p",
          "IndexedDB databases · " +
            v.databases +
            " · Cache stores · " +
            v.caches +
            " · Storage checks unavailable · " +
            v.storageUnavailable +
            " · Totals across scenarios",
        ),
      );
    }
    if (report.dialogQA) {
      const { checked, accessibilityFailures, prominenceFailures } =
        report.dialogQA;
      row.append(
        node(
          "p",
          `Dialogs checked · ${checked} · Accessibility concerns · ${accessibilityFailures} · Equal prominence concerns · ${prominenceFailures}`,
        ),
      );
    }
    if (report.newVendors?.length)
      row.append(
        node("p", "Outside vendor baseline · " + report.newVendors.join(", ")),
      );
    if (added.length)
      row.append(
        node("p", "New since previous complete scan · " + added.join(", ")),
      );
    if (removed.length)
      row.append(
        node(
          "p",
          "Absent since previous complete scan · " + removed.join(", "),
        ),
      );
    if (report.coverage) {
      const { pages, scanned, banners, proxyPages, inventory } =
        report.coverage;
      row.append(
        node(
          "p",
          (inventory ? "Inventory" : "Consent audit") +
            " · " +
            scanned +
            "/" +
            pages +
            " pages scanned · " +
            banners +
            " with banner",
        ),
      );
      if (proxyPages)
        row.append(
          node(
            "p",
            "Possible first-party tracker proxy on " +
              proxyPages +
              (proxyPages === 1 ? " page" : " pages"),
          ),
        );
    }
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
  return !!data.invalid || scanTone === "bad";
}
