// Comparable, deterministic core checks. Extra journeys can strengthen evidence,
// but cannot increase the denominator or contribute points of their own.
(() => {
  const list = (a) => (Array.isArray(a) ? a : []);
  const actions = ["reject", "accept", "withdraw", "partial"];
  const allowed = {
    reject: ["necessary-only"],
    withdraw: ["necessary-only"],
    accept: ["all", "analytics-and-ads"],
    partial: ["analytics-only", "audience-only"],
  };
  const choices = new Set(Object.values(allowed).flat());
  const rating = (rows) => {
    const checked = rows.filter((r) =>
      ["verified", "issue"].includes(r.status),
    );
    const coverage = Math.round((100 * checked.length) / rows.length);
    return {
      coverage,
      score:
        coverage >= 70
          ? Math.round(
              (100 * checked.filter((r) => r.status === "verified").length) /
                checked.length,
            )
          : null,
      checked: checked.length,
      total: rows.length,
    };
  };
  const result = (status, reason) => ({ status, reason });
  function saved(r, step) {
    if (!r?.observed) return result("insufficient", "No confirmed action.");
    if (!choices.has(r.recordedChoice))
      return result(
        "insufficient",
        "The banner did not expose a readable saved choice.",
      );
    if (r.followUp?.observed && r.followUp.persisted === false)
      return result("issue", "The saved choice changed on return.");
    if (
      r.recordedChoice === "audience-only" &&
      ["reject", "withdraw"].includes(step)
    )
      return result(
        "conditional",
        "Audience measurement stayed on. Its exemption depends on the configuration.",
      );
    if (!allowed[step].includes(r.recordedChoice))
      return result(
        "issue",
        "Saved purposes differ from the requested choice.",
      );
    if (r.followUp && (!r.followUp.observed || r.followUp.persisted !== true))
      return result(
        "insufficient",
        "The saved choice was readable only on the first visit.",
      );
    return result(
      "verified",
      r.followUp
        ? "Choice matched and was restored."
        : "Choice matched on this visit.",
    );
  }
  const stores = ["cookie", "localStorage", "sessionStorage", "indexedDB"];
  function completeCheckpoint(row, step) {
    const obs = row.observations;
    const snapshot = list(row.replay?.events).find((event) =>
      event?.kind === "storage" && event.checkpoint === row.scenario);
    return stores.every((key) => Array.isArray(snapshot?.stores?.[key])) &&
      Number.isFinite(obs?.timing?.elapsedMs) && obs.timing.elapsedMs > 0 &&
      (step !== "withdraw" || obs.timing.finalBoundary === true) &&
      (Array.isArray(obs.lifecycle) || stores.every((key) => !snapshot.stores[key].length));
  }
  function storage(r, step, repeats, purposes, strict) {
    const obs = r?.observations;
    if (
      !r?.observed ||
      !Array.isArray(obs?.storage) ||
      list(obs.incompleteStores).length ||
      r.evidence?.truncated ||
      r.replay?.truncated ||
      (strict && !completeCheckpoint(r, step))
    )
      return result(
        "insufficient",
        "No complete storage comparison for this step.",
      );
    const lifecycle = Array.isArray(obs.lifecycle);
    const changes = (lifecycle ? obs.lifecycle : obs.storage).filter((e) =>
      ["created", "expiry-extended", "renewed"].includes(e.action),
    );
    const candidates = new Set();
    const ambiguous = new Set();
    for (const e of changes) {
      const purpose = purposes.get(e.vendor);
      if (
        purpose === "necessary" ||
        (step === "partial" && purpose === "analytics")
      )
        continue;
      if (
        !["analytics", "marketing", "replay"].includes(purpose) ||
        e.action === "renewed" ||
        (purpose === "analytics" &&
          (strict || r.recordedChoice === "audience-only"))
      ) {
        ambiguous.add(e.vendor);
      } else candidates.add(e.vendor);
    }
    const observed = repeats.filter(
      (x) => x.observed && !x.truncated && !list(x.incompleteStores).length,
    );
    const boundary =
      step !== "withdraw" ||
      (obs.timing?.finalBoundary === true &&
        observed.every((x) => x.finalBoundary === true));
    // A repeat must match the same service and the same recorded decision.
    const matches = [...candidates].filter(
      (name) =>
        observed.length >= 2 &&
        observed.every(
          (x) =>
            list(x.writes).includes(name) &&
            (step === "initial" || x.recordedChoice === r.recordedChoice),
        ),
    );
    const consistent =
      step === "initial" ||
      allowed[step].includes(r.recordedChoice) ||
      (r.recordedChoice === "audience-only" && step !== "partial");
    if (matches.length && consistent && boundary)
      return result(
        "issue",
        matches.join(", ") +
          " storage changed outside the tested purposes on all " +
          (observed.length + 1) +
          " visits.",
      );
    if (candidates.size)
      return result(
        "conditional",
        [...candidates].join(", ") +
          (boundary
            ? " storage changed. Matching evidence is required on three comparable visits."
            : " storage changed during withdrawal. The capture cannot isolate the final save."),
      );
    if (ambiguous.size)
      return result(
        "conditional",
        [...ambiguous].join(", ") +
          " storage needs attribution or exemption evidence.",
      );
    if (
      observed.some((x) =>
        list(x.writes).some((name) => {
          const purpose = purposes.get(name);
          return (
            purpose !== "necessary" &&
            !(step === "partial" && purpose === "analytics")
          );
        }),
      )
    )
      return result("conditional", "Storage changed only on a later run.");
    if (step !== "initial" && !choices.has(r.recordedChoice))
      return result(
        "insufficient",
        "The saved purposes were unavailable for comparison.",
      );
    return result(
      "verified",
      "No new or extended recognized optional storage outside this choice was observed.",
    );
  }
  window.auditMetrics10 = (data, { strictStorage = false } = {}) => {
    const rows = list(data?.results);
    const strict = strictStorage || rows.some((row) => row.observations?.forensics);
    const by = new Map(rows.map((r) => [r.scenario, r]));
    const purposes = new Map(
      list(data?.suggestions?.vendors).map((v) => [v.name, v.purpose]),
    );
    const decisions = [],
      tracking = [];
    for (const prefix of ["", "mobile-"]) {
      for (const step of actions) {
        const scenario = prefix + step;
        decisions.push({
          scenario,
          category: "consent",
          ...saved(by.get(scenario), step),
        });
      }
      for (const step of ["initial", "reject", "withdraw", "partial"]) {
        const scenario =
          prefix && step === "initial" ? "mobile" : prefix + step;
        const repeats = list(data?.deep?.runs).filter(
          (r) => r.scenario === prefix + step,
        );
        tracking.push({
          scenario,
          category: "tracking",
          ...storage(by.get(scenario), step, repeats, purposes, strict),
        });
      }
    }
    const findings = [...decisions, ...tracking];
    const storageRating = rating(tracking);
    // A standard visit cannot clear a pending storage match through arithmetic.
    if (
      storageRating.score === 100 &&
      tracking.some((r) => r.status === "conditional" || (strict && r.status === "insufficient"))
    )
      storageRating.score = null;
    return {
      consent: rating(decisions),
      tracking: storageRating,
      coverage: rating(findings).coverage,
      findings,
    };
  };
})();
