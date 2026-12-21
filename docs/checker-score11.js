// Equal shares within each dimension. Only decisive checks earn or lose points.
(() => {
  const list = (value) => Array.isArray(value) ? value : [];
  const signals = ["analytics_storage", "ad_storage", "ad_user_data", "ad_personalization"];
  const verified = (reason) => ({ status: "verified", reason });
  const issue = (reason) => ({ status: "issue", reason });
  const review = (reason) => ({ status: "conditional", reason });
  const missing = (reason) => ({ status: "insufficient", reason });

  function google(row, step) {
    const before = step === "initial";
    const phase = before ? "default" : "update";
    const commands = list(row?.evidence?.commands);
    if (!row?.observed || row.evidence?.truncated || row.evidence?.regionalDefaults ||
        !commands.includes(phase))
      return missing("No unambiguous Google " + phase + " sequence.");
    if (before) {
      const first = commands.findIndex((c) => c === "config" || c === "event");
      if (first >= 0 && first < commands.indexOf("default"))
        return issue("A Google configuration or event preceded the default.");
    } else {
      // Older reports expose only a whole-queue snapshot. It can include
      // an earlier acceptance, even if an unrelated update followed the click.
      if (!row.observations?.actionUpdate ||
          (step === "withdraw" && row.observations.timing?.finalBoundary !== true))
        return missing("No Google update isolated after this action.");
    }
    const states = before ? row.google?.default : row.observations.actionUpdate;
    const values = before ? [states, row.google?.update] : [states];
    const restricted = step !== "accept";
    if (restricted && values.some((v) => signals.slice(1).some((k) => v?.[k] === "granted")))
      return issue("An advertising signal was granted outside this choice.");
    if (restricted && step !== "partial" && values.some((v) => v?.analytics_storage === "granted")) {
      if (before || row.recordedChoice !== "necessary-only")
        return review("Analytics was granted. Check the scope of audience measurement.");
      return issue("Analytics was granted despite a necessary-only saved choice.");
    }
    if (!signals.every((k) => ["denied", "granted"].includes(states?.[k])))
      return missing("The four Google consent states were not all readable.");
    if ((step === "accept" && signals.some((k) => states[k] !== "granted")) ||
        (step === "partial" && states.analytics_storage !== "granted"))
      return review("Check which Google purposes the banner offered.");
    return verified(before
      ? "The four Google defaults were denied."
      : "The four Google update signals matched this choice.");
  }

  function storage(finding) {
    // Vendor names are unnecessary here. Never echo untrusted capture strings.
    if (finding.status === "issue")
      return issue("The same marketing or replay storage changed on at least three comparable visits.");
    if (finding.status === "conditional")
      return review("Check storage attribution, exemptions and consistency across visits.");
    return finding;
  }

  function persistence(row, choice) {
    if (!row?.observed || choice.status === "insufficient" ||
        !row.followUp?.observed || typeof row.followUp.persisted !== "boolean")
      return missing("No comparable saved choice on return.");
    return row.followUp.persisted
      ? verified("The saved choice was restored on return.")
      : issue("The saved choice changed on return.");
  }

  function usability(banner) {
    if (!["accept", "reject", "rejectSmaller", "clipped", "preselected"].every(
      (key) => typeof banner?.[key] === "boolean"))
      return missing("Banner controls were not fully observed.");
    if (banner.clipped) return review("Check that all banner controls can be reached by scrolling.");
    if (banner.preselected) return issue("An optional control appeared selected before a choice.");
    if (!banner.accept) return missing("No visible acceptance control for comparison.");
    if (!banner.reject) return review("Check the rejection path from the first layer.");
    if (banner.rejectSmaller) return review("Check the visibility of the smaller rejection control.");
    return verified("Visible accept and reject controls passed the size and layout checks.");
  }

  function disclosure(banner, deviceRows, purposes) {
    const labels = list(banner?.purposes);
    if (!labels.length) return missing("No readable purpose labels in the visible banner.");
    const seen = new Set();
    for (const row of deviceRows) {
      const capture = row?.observations?.forensics;
      if (!row?.observed || !capture) continue;
      if (capture.truncated) return missing("The request sample was truncated.");
      for (const request of list(capture.requests)) {
        if (request?.kind !== "measurement") continue;
        const purpose = purposes.get(request.vendor);
        if (["marketing", "analytics", "replay"].includes(purpose)) seen.add(purpose);
      }
    }
    if (!seen.size) return missing("No recognized measurement purpose for comparison.");
    if ([...seen].some((purpose) => !labels.includes(purpose)))
      return review("Check additional layers for purposes unmatched by visible labels.");
    return verified("Visible labels covered the recognized measurement purposes in this sample.");
  }

  function rate(verified, checked, total) {
    // Never present a perfect score with open questions.
    return checked >= 0.7 * total && (verified < checked || checked === total)
      ? Math.round(100 * verified / checked)
      : null;
  }

  function dimension(id, label, weight, checks) {
    const verified = checks.filter((c) => c.status === "verified").length;
    const checked = verified + checks.filter((c) => c.status === "issue").length;
    const total = checks.length;
    return {
      id, label, weight, checks, verified, checked, total,
      coverage: Math.floor(100 * checked / total),
      score: rate(verified, checked, total),
    };
  }

  window.auditScore11 = (data) => {
    const rows = list(data?.results).filter((row) => typeof row?.scenario === "string");
    const by = new Map(rows.map((row) => [row.scenario, row]));
    const vendors = list(data?.suggestions?.vendors).filter(Boolean);
    const purposes = new Map(vendors.map((v) => [v.name, v.purpose]));
    // Evaluate immediate saves separately to avoid counting persistence twice.
    const { findings } = window.auditMetrics10({
      results: rows.map((row) => ({ ...row, followUp: undefined })),
      suggestions: { vendors },
      deep: { runs: list(data?.deep?.runs).filter(Boolean) },
    }, { strictStorage: true });
    const choices = findings.filter((f) => f.category === "consent")
      .map(({ scenario, status, reason }) => ({ scenario, status, reason }));
    const tracking = findings.filter((f) => f.category === "tracking")
      .map(({ scenario, status, reason }) => ({
        scenario, ...storage({ status, reason }),
      }));
    const returns = choices.map((choice) => ({
      scenario: choice.scenario, ...persistence(by.get(choice.scenario), choice),
    }));
    const commands = [], controls = [], labels = [];
    for (const prefix of ["", "mobile-"]) {
      const initial = prefix ? "mobile" : "initial";
      const deviceRows = [];
      for (const step of ["initial", "reject", "accept", "withdraw", "partial"]) {
        const scenario = step === "initial" ? initial : prefix + step;
        const row = by.get(scenario);
        deviceRows.push(row);
        commands.push({ scenario, ...google(row, step) });
      }
      const first = by.get(initial);
      const banner = first?.observed ? first.observations?.forensics?.banner : undefined;
      controls.push({ scenario: initial, ...usability(banner) });
      labels.push({ scenario: initial, ...disclosure(banner, deviceRows, purposes) });
    }
    const dimensions = [
      dimension("consent", "Saved choices", 25, choices),
      dimension("storage", "Storage changes", 25, tracking),
      dimension("google", "Google consent signals", 20, commands),
      dimension("persistence", "Return visits", 15, returns),
      dimension("usability", "Banner controls", 10, controls),
      dimension("disclosure", "Visible purpose labels", 5, labels),
    ];
    const weighted = (key) => dimensions.reduce((sum, d) => sum + d.weight * d[key] / d.total, 0);
    const checked = weighted("checked");
    const core = dimensions.slice(0, 2).every((d) => d.coverage >= 70);
    return {
      dimensions,
      confirmed: Math.floor(weighted("verified")),
      coverage: Math.floor(checked),
      score: core ? rate(weighted("verified"), checked, 100) : null,
    };
  };
})();
