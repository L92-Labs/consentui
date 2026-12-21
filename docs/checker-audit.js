// Independent of model output. Only compare observed, explicit settings.
// Two devices share a category. A missing device cannot turn a partial into a pass.
(() => {
  const rules = [
    ["initial", "Before a choice", 20],
    ["reject", "Reject", 25],
    ["accept", "Accept", 10],
    ["partial", "Analytics only", 15],
    ["withdraw", "Withdrawal", 20],
    ["persistence", "Return visits", 10],
  ];
  const signals = [
    "analytics_storage",
    "ad_storage",
    "ad_user_data",
    "ad_personalization",
  ];
  const list = (v) => (Array.isArray(v) ? v : []);
  const flags = {
    "duplicate-config":
      "Repeated configuration for one Google destination. Check for duplicate initialization before removing a tag.",
    gtm: "Tag Manager was requested. Confirm the default in Consent Initialization before measurement tags.",
    "first-party-relay":
      "Possible measurement relay on this site. Check its destinations in your server container.",
    "enhanced-conversion-fields":
      "Possible enhanced conversion fields. Check the field mapping and ad user data permission.",
    "advertising-fields":
      "Advertising field names appeared. Check whether click IDs are forwarded.",
  };
  const label = (key) =>
    (key.startsWith("mobile") ? "Phone" : "Desktop") +
    " · " +
    (rules.find(
      ([id]) =>
        id === (key === "mobile" ? "initial" : key.replace(/^mobile-/, "")),
    )?.[1] || "Visit");
  const state = (status, reason) => ({ status, reason });
  const unknown = (reason) => state("unknown", reason);
  const pass = (reason) => state("pass", reason);
  const fail = (reason) => state("fail", reason);
  function inspect(row, step, googleOnly) {
    if (!row?.observed) return unknown("Action not confirmed.");
    const before = step === "initial",
      accept = step === "accept",
      partial = step === "partial";
    const saved = row.recordedChoice;
    const conditional =
      saved === "audience-only" && (step === "reject" || step === "withdraw");
    const values = before ? row.google?.default : row.google?.update;
    // A journey can contain an earlier update (notably the prior acceptance
    // in the withdrawal visit). Never attribute it to the next action.
    if (
      step === "withdraw" &&
      values &&
      Array.isArray(row.observations?.commands) &&
      !row.observations.commands.some((c) => c.kind === "update")
    ) {
      if (!googleOnly && saved === "necessary-only")
        return pass("Saved purposes matched the choice.");
      if (!saved || conditional || googleOnly)
        return unknown("No update confirmed after withdrawal.");
    }
    const allowed = accept
      ? ["all", "analytics-and-ads"]
      : partial
        ? ["analytics-only", "audience-only"]
        : ["necessary-only"];
    if (
      !googleOnly &&
      !before &&
      !conditional &&
      [
        "all",
        "analytics-and-ads",
        "analytics-only",
        "necessary-only",
        "audience-only",
      ].includes(saved) &&
      !allowed.includes(saved)
    )
      return fail("The saved purposes differ from the requested choice.");
    if (row.evidence?.truncated || (before && row.evidence?.regionalDefaults))
      return unknown("Incomplete or regional signal sequence.");
    const seq = list(row.evidence?.commands);
    const first = seq.findIndex((v) => ["event", "config"].includes(v));
    if (before && first >= 0 && seq.indexOf("default") > first)
      return fail("Google configuration or event came before the default.");
    const excess = signals.filter(
      (k) =>
        !accept &&
        (values?.[k] === "granted" ||
          (before && row.google?.update?.[k] === "granted")) &&
        !(k === signals[0] && (conditional || partial)),
    );
    if (excess.length)
      return fail(
        "Granted outside this test choice: " + excess.join(", ") + ".",
      );
    if (conditional)
      return unknown("Audience measurement needs a separate exemption check.");
    if (accept && signals.every((k) => values?.[k] === "denied"))
      return unknown(
        "All signals denied. Confirm which purposes were offered.",
      );
    if (partial && values?.analytics_storage === "denied")
      return unknown("Analytics stayed denied. Check other restrictions.");
    const complete = signals.every((k) =>
      ["granted", "denied"].includes(values?.[k]),
    );
    if (
      complete &&
      !list(row.hits).some(
        (h) =>
          /^G1[01]{2}$/.test(h?.gcs) &&
          ["ad_storage", "analytics_storage"].some(
            (k, i) => (values[k] === "granted") !== (h.gcs[2 + i] === "1"),
          ),
      )
    )
      return pass(
        before
          ? "All four defaults were denied."
          : "The four update signals fit the tested choice.",
      );
    if (complete)
      return unknown("Request and command states differ. Check the timing.");
    if (!googleOnly && !before && allowed.includes(saved))
      return pass("Saved purposes matched the choice.");
    return unknown(
      before
        ? "No conclusive four-signal default."
        : "No complete update captured.",
    );
  }
  function outcome(pair) {
    const bad = pair.findIndex((x) => x.status === "fail");
    if (bad >= 0)
      return fail((bad ? "Phone" : "Desktop") + " · " + pair[bad].reason);
    return (
      pair.find((x) => x.status === "unknown") ||
      pass(
        pair[0].reason === pair[1].reason
          ? pair[0].reason
          : "Both devices matched.",
      )
    );
  }
  const savedStep = /^(?:mobile-)?(?:reject|accept|withdraw|partial)$/;
  function persistence(rows) {
    const checked = rows.filter(
      (r) =>
        r.observed &&
        savedStep.test(r.scenario) &&
        r.followUp?.observed &&
        typeof r.followUp.persisted === "boolean",
    );
    if (checked.some((r) => !r.followUp.persisted))
      return fail("A saved choice changed on a later visit.");
    const total = new Set(checked.map((r) => r.scenario)).size;
    return total === 4
      ? pass("All four choices were restored on return.")
      : unknown(total + " of 4 choices could be read on return.");
  }
  function rating(checks) {
    const coverage = checks
      .filter((c) => c.status !== "unknown")
      .reduce((sum, c) => sum + c.weight, 0);
    const earned = checks
      .filter((c) => c.status === "pass")
      .reduce((sum, c) => sum + c.weight, 0);
    return {
      coverage,
      score: coverage >= 70 ? Math.round((100 * earned) / coverage) : null,
    };
  }
  function audit(data) {
    const rows = list(data?.results).filter(
      (r) => r && typeof r.scenario === "string",
    );
    const by = new Map(rows.map((r) => [r.scenario, r]));
    const pair = (step, google) =>
      [false, true].map((phone) =>
        step === "persistence"
          ? persistence(
              rows.filter((r) => r.scenario.startsWith("mobile") === phone),
            )
          : inspect(
              by.get(
                phone
                  ? step === "initial"
                    ? "mobile"
                    : "mobile-" + step
                  : step,
              ),
              step,
              google,
            ),
      );
    const checks = rules.map(([id, name, weight]) => ({
      id,
      name,
      weight,
      ...outcome(pair(id, false)),
    }));
    const googleChecks = rules.slice(0, 5).map(([id, name]) => ({
      id,
      name,
      weight: 20,
      ...outcome(pair(id, true)),
    }));
    const findings = [],
      writes = [],
      follow = [];
    let denied = false,
      late = false,
      tagged = false;
    for (const row of rows.filter((r) => r.observed)) {
      const scenario = row.scenario,
        o = row.observations;
      const first = scenario === "initial" || scenario === "mobile";
      if (first && list(row.hits).some((h) => h?.gcs === "G100")) denied = true;
      if (
        first &&
        list(row.requests).some((n) =>
          ["Google Tag Manager", "Google Ads", "Google Analytics"].includes(n),
        )
      )
        tagged = true;
      if (
        scenario.endsWith("accept") &&
        list(row.requests).some((n) =>
          ["Google Ads", "Google Analytics"].includes(n),
        )
      )
        late = true;
      for (const flag of list(o?.indicators))
        if (Object.hasOwn(flags, flag))
          findings.push({
            scenario,
            title: label(scenario),
            detail: flags[flag],
          });
      for (const entry of list(o?.storage)) {
        if (
          !["created", "renewed", "deleted"].includes(entry?.action) ||
          typeof entry.vendor !== "string"
        )
          continue;
        const direct =
          typeof entry.writer === "string" && Number.isInteger(entry.ms);
        const cmd =
          direct &&
          list(o.commands)
            .filter(
              (c) =>
                ["default", "update"].includes(c?.kind) && c.ms < entry.ms - 49,
            )
            .at(-1);
        writes.push({
          scenario,
          service: entry.vendor,
          action: entry.action,
          writer: direct ? entry.writer : "Unknown",
          time: direct ? (entry.ms / 1000).toFixed(2) + " s" : "At checkpoint",
          command: cmd ? "After " + cmd.kind : "Order unknown",
        });
      }
      if (row.followUp) follow.push({ scenario, ...row.followUp });
    }
    const google = rating(googleChecks);
    return {
      ...rating(checks),
      checks,
      google: google.score,
      googleCoverage: google.coverage,
      googleChecks,
      findings,
      writes,
      follow,
      mode: denied
        ? "A denied-state ping is consistent with advanced mode. It cannot establish anonymity."
        : !tagged &&
            late &&
            by.get("initial")?.observed &&
            by.get("mobile")?.observed
          ? "Google activity appeared after acceptance. Basic mode is possible, but replay may have missed earlier requests."
          : "The capture does not distinguish basic from advanced mode.",
    };
  }
  const frNames = [
    "Avant le choix",
    "Refus",
    "Acceptation",
    "Statistiques seules",
    "Retrait",
    "Visites suivantes",
  ];
  const frReasons = {
    "No update confirmed after withdrawal.":
      "Aucune mise à jour confirmée après retrait.",
    "Action not confirmed.": "Action non confirmée.",
    "The saved purposes differ from the requested choice.":
      "Les fins enregistrées diffèrent du choix.",
    "Incomplete or regional signal sequence.":
      "Signaux incomplets ou règles régionales.",
    "Google configuration or event came before the default.":
      "Configuration ou événement Google avant les valeurs par défaut.",
    "Audience measurement needs a separate exemption check.":
      "Vérifier les conditions d’exemption de la mesure d’audience.",
    "All signals denied. Confirm which purposes were offered.":
      "Tous les signaux indiquent un refus. Vérifier les choix proposés.",
    "Analytics stayed denied. Check other restrictions.":
      "Statistiques refusées. Vérifier les autres restrictions.",
    "All four defaults were denied.":
      "Les quatre signaux indiquaient un refus par défaut.",
    "The four update signals fit the tested choice.":
      "Les quatre signaux correspondent au choix.",
    "Request and command states differ. Check the timing.":
      "Requête et commande divergent. Vérifier leur ordre.",
    "Saved purposes matched the choice.":
      "Les finalités enregistrées correspondent au choix.",
    "No conclusive four-signal default.":
      "Les quatre signaux par défaut ne sont pas confirmés.",
    "No complete update captured.": "Aucune mise à jour complète observée.",
    "Both devices matched.": "Choix respecté sur les deux appareils.",
    "A saved choice changed on a later visit.":
      "Le choix a changé à la visite suivante.",
    "All four choices were restored on return.":
      "Les quatre choix ont été conservés à la visite suivante.",
  };
  const frFlags = {
    "duplicate-config":
      "Configuration répétée. Vérifier les déclencheurs avant de retirer une balise.",
    gtm: "Requête Tag Manager. Vérifier les valeurs par défaut avant les balises de mesure.",
    "first-party-relay":
      "Relais possible. Vérifier les destinations dans le conteneur serveur.",
    "enhanced-conversion-fields":
      "Champs possibles de conversion avancée. Vérifier les autorisations publicitaires.",
    "advertising-fields":
      "Champs publicitaires observés. Vérifier la transmission des identifiants de clic.",
  };
  window.consentAudit9 = (data, lang) => {
    const a = audit(data);
    if (lang !== "fr") return a;
    a.checks.forEach((c, i) => {
      c.name = frNames[i];
      const reason = c.reason.replace(/^(Phone|Desktop) · /, "");
      const prefix = c.reason.startsWith("Phone · ")
        ? "Mobile · "
        : c.reason.startsWith("Desktop · ")
          ? "Ordinateur · "
          : "";
      c.reason =
        prefix +
        (frReasons[reason] ||
          reason
            .replace(
              /^(\d) of 4 choices could be read on return\.$/,
              "Choix lisibles à la visite suivante : $1 sur 4.",
            )
            .replace(
              "Granted outside this test choice:",
              "Accord hors du choix testé :",
            ));
    });
    a.findings = a.findings.map((f) => ({
      ...f,
      title: "Indice technique",
      detail: frFlags[Object.keys(flags).find((k) => flags[k] === f.detail)],
    }));
    return a;
  };
  window.auditBaseline9 = (data) => {
    const a = audit(data);
    return [a.checks, a.googleChecks].map((checks) =>
      checks
        .map((c) => ({ pass: "P", fail: "F", unknown: "?" })[c.status])
        .join(""),
    );
  };
  window.auditDelta9 = (data, previous) => {
    if (
      !Array.isArray(previous) ||
      previous.length !== 2 ||
      previous.some(
        (v, i) =>
          typeof v !== "string" || v.length !== 6 - i || /[^FP?]/.test(v),
      )
    )
      return "";
    return window
      .auditBaseline9(data)
      .map((now, i) => {
        const title = i ? "Google Consent Mode" : "Consent settings";
        const points = (s) =>
          rating(
            [...s].map((v, j) => ({
              weight: i ? 20 : rules[j][2],
              status: { P: "pass", F: "fail", "?": "unknown" }[v],
            })),
          ).score;
        const old = previous[i];
        if (
          old.replace(/P/g, "F") !== now.replace(/P/g, "F") ||
          points(now) === null
        )
          return title + " · insufficient comparable evidence.";
        return title + " · " + points(old) + " → " + points(now) + "/100.";
      })
      .join(" ");
  };
  window.renderConsentAudit9 = function (data, ai) {
    const report = audit(data);
    const el = (tag, ...items) => {
      const e = document.createElement(tag);
      e.append(...items);
      return e;
    };
    const section = el("section");
    section.id = "scan-audit9";
    section.className = "cr-sec";
    section.tabIndex = -1;
    const table = (labels, rows) => {
      const t = el(
        "table",
        el("thead", el("tr", ...labels.map((l) => el("th", l)))),
        el("tbody", ...rows.map((r) => el("tr", ...r.map((v) => el("td", v))))),
      );
      const wrap = el("div", t);
      wrap.className = "table cr-table";
      wrap.tabIndex = 0;
      return wrap;
    };
    const block = (title, ...items) =>
      el("details", el("summary", title), ...items);
    const score = (n, c) =>
      (n === null ? "Limited evidence" : n + "/100") + " · " + c + "% coverage";
    const grade = (c) =>
      table(
        ["Check", "Weight", "Result", "Evidence"],
        c.map((x) => [
          x.name,
          String(x.weight),
          { unknown: "Open", pass: "Matched", fail: "Mismatch" }[x.status],
          x.reason,
        ]),
      );
    section.append(
      el("h4", "Consent settings & tag behavior"),
      el(
        "p",
        "Scores cover saved preferences and explicit commands. Check cookie changes separately. A passing score cannot establish compliance.",
      ),
      block(
        "Consent settings · " + score(report.score, report.coverage),
        grade(report.checks),
        el(
          "p",
          "Both devices must match to pass. One explicit mismatch loses the category. Open checks carry no points or penalty. At 70% coverage or above we divide earned points by assessed points.",
        ),
      ),
      block(
        "Google Consent Mode · " + score(report.google, report.googleCoverage),
        el("p", report.mode),
        grade(report.googleChecks),
        el(
          "p",
          "Each Google check weighs 20 points. Requests alone cannot establish a default. For conflicting states compare the first default and subsequent updates in Tag Assistant.",
        ),
        ...[...new Set(report.findings.map((f) => f.detail))].map((detail) =>
          el(
            "p",
            el(
              "b",
              report.findings
                .filter((f) => f.detail === detail)
                .map((f) => f.title)
                .join(", ") + " · ",
            ),
            detail,
          ),
        ),
      ),
    );
    const events = [];
    const signalsSeen = new Set();
    const labels = {
      "custom-queue": "Custom Google queue",
      "ads-data-redaction": "Ads data redaction requested",
      "url-passthrough": "URL passthrough requested",
      "wait-for-update": "Wait for update configured",
    };
    for (const row of data.results) {
      if (!row.observed) continue;
      const obs = row.observations,
        t = obs?.timing;
      if (!t) continue;
      for (const code of list(obs.indicators))
        if (Object.hasOwn(labels, code)) signalsSeen.add(labels[code]);
      const sequence = [];
      const add = (ms, event, detail) => {
        if (Number.isSafeInteger(ms) && ms >= 0)
          sequence.push({ ms, event, detail });
      };
      add(t.actionStartMs, "Action started", label(row.scenario));
      add(t.actionEndMs, "Action completed", "Browser check finished");
      for (const request of list(t.requests))
        add(request.ms, "Request attempt", request.vendor);
      for (const c of list(obs.commands)) {
        if (c.kind === "default" || c.kind === "update")
          add(c.ms, "Google queue", c.kind);
      }
      for (const e of list(obs.lifecycle)) {
        const detail = [e.vendor, e.writer, e.writerKind]
          .filter(Boolean)
          .join(" · ");
        add(e.ms, e.store + " · " + e.action, detail);
      }
      for (const item of sequence.sort((a, b) => a.ms - b.ms))
        events.push([
          label(row.scenario),
          item.ms + " ms",
          item.event,
          item.detail,
        ]);
      for (const e of list(obs.lifecycle)) {
        if (!Number.isInteger(e.ms) && e.action !== "retained")
          events.push([
            label(row.scenario),
            "At snapshot",
            e.store + " · " + e.action,
            e.vendor,
          ]);
      }
    }
    if (events.length)
      section.append(
        block(
          "Action timing & storage evidence",
          el(
            "p",
            "Each page starts its own clock. A click starts a check. Completion marks the end of verification, not when a tag applied the choice. A setter attempt can fail. Only snapshots establish creation or a longer expiry.",
          ),
          ...(signalsSeen.size ? [el("p", [...signalsSeen].join(" · "))] : []),
          table(
            ["Journey", "Time", "Event", "Source or match"],
            events.slice(0, 400),
          ),
          ...(events.length > 400
            ? [
                el(
                  "p",
                  "Showing the first 400 of " + events.length + " events.",
                ),
              ]
            : []),
        ),
      );
    if (data.deep?.requestSkips) {
      const names = {
        method: "Non-GET method",
        resource: "Unsupported resource",
        external: "External data call",
        measurement: "Measurement endpoint",
        failed: "Asset unavailable",
      };
      const rows = Object.entries(data.deep.requestSkips).filter(
        ([, n]) => Number.isInteger(n) && n > 0,
      );
      if (rows.length)
        section.append(
          block(
            "Requests omitted from replay",
            el(
              "p",
              "An attempt can be counted even when the browser did not receive a response.",
            ),
            table(
              ["Reason", "Count"],
              rows.map(([k, n]) => [
                Object.hasOwn(names, k) ? names[k] : k,
                String(n),
              ]),
            ),
          ),
        );
    }
    if (report.writes.length)
      section.append(
        block(
          "Cookie history · " + report.writes.length + " changes",
          el(
            "p",
            "Names suggest a service. A script label identifies the script executing at the cookie write. Timing is relative to page load. A previous command does not establish the effective consent state or downstream delivery.",
          ),
          table(
            [
              "Journey",
              "Cookie match",
              "Change",
              "Script",
              "When",
              "Consent command",
            ],
            report.writes.map((w) => [
              label(w.scenario),
              w.service,
              w.action,
              w.writer,
              w.time,
              w.command,
            ]),
          ),
        ),
      );
    if (report.follow.length) {
      const returns = report.follow.filter((f) => savedStep.test(f.scenario));
      const count = (value) =>
        returns.filter((f) => f.observed && f.persisted === value).length;
      const restored = count(true),
        changed = count(false);
      section.append(
        block(
          "Return visits & page interactions · " +
            restored +
            "/" +
            returns.length +
            " restored · " +
            changed +
            " changed · " +
            (returns.length - restored - changed) +
            " unread",
          el(
            "p",
            "Requests were attempted in replay. Widget detection does not imply that a widget received data.",
          ),
          table(
            ["Journey", "Action", "Setting", "Requests", "Storage", "Widgets"],
            report.follow.map((f) => [
              label(f.scenario),
              f.kind,
              !f.observed
                ? "Not reached"
                : f.kind === "scroll"
                  ? "No choice yet"
                  : f.persisted === true
                    ? "Preserved"
                    : f.persisted === false
                      ? "Changed"
                      : "Unknown",
              ...[f.requests, f.storage, f.widgets].map((a) =>
                f.observed ? list(a).join(", ") || "None seen" : "—",
              ),
            ]),
          ),
        ),
      );
    }
    if (ai?.review)
      section.append(
        el(
          "p",
          el("b", "AI second opinion · "),
          {
            agreed: "Both analyses prioritized the same checks.",
            disputed:
              "The analyses differed. Only shared priorities were retained for disputed steps.",
            unavailable:
              "Second review unavailable. Original guidance retained.",
          }[ai.review],
          list(ai.reviewedScenarios).length
            ? " " + ai.reviewedScenarios.map(label).join(", ")
            : "",
        ),
      );
    return section;
  };
})();
