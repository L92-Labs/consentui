// ConsentUI Inspector print brief: one A4 page for marketers, appended to
// #scan-results after the live report renders. Print-only (hidden on screen).
// Reads the rendered score from the live report so both always agree; the full
// evidence stays in the on-screen report. No network, no inline styles, every
// string goes through textContent.
// Options beside "Save as PDF": report language (English default, French) and an
// optional action plan with evidence, responsible team and return-visit results,
// with an optional technical appendix. Defaults keep the one-page English brief.
(() => {
  const SVG = "http://www.w3.org/2000/svg";
  const STEPS = ["initial", "reject", "accept", "withdraw", "partial"];
  const ORDER = ["initial", "reject", "accept", "withdraw", "partial", "mobile", "mobile-reject", "mobile-accept", "mobile-withdraw", "mobile-partial"];
  const DEVICES = ["desktop", "phone"];
  const SIGNALS = ["analytics_storage", "ad_storage", "ad_user_data", "ad_personalization"];
  const OPTIONAL = ["analytics", "marketing", "replay"];
  const ASSET = /\b(fonts?|maps?|tag manager|recaptcha|cdn|jsdelivr|cdnjs|unpkg)\b/i;
  const CELL_TONE = { pass: "ok", review: "bad", verify: "warn", unsupported: "none", unobserved: "warn", missing: "none" };
  const RECORDED_KEYS = ["audience-only", "all", "analytics-and-ads", "analytics-only", "necessary-only"];
  const MAX_ACTIONS = 3, MAX_SERVICES = 4, MAX_IMPL = 3;
  const CNIL = "https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience";
  const CNIL_FAQ = "https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/FAQ";
  const GOOGLE = { en: "https://support.google.com/google-ads/answer/13802165?hl=en", fr: "https://support.google.com/google-ads/answer/13802165?hl=fr" };
  const TAG_ASSISTANT = { en: "https://developers.google.com/tag-platform/security/guides/consent-debugging", fr: "https://developers.google.com/tag-platform/security/guides/consent-debugging?hl=fr" };
  const COMMUNITY = "https://www.simoahava.com/analytics/consent-mode-v2-google-tags/";

  // ---------- copy ----------
  // English strings are the original brief, unchanged. French is written for a
  // French marketing or privacy reader, not machine-translated word for word.
  const TEXT = {
    en: {
      locale: "en-GB", and: " and ",
      device: { desktop: "Desktop", phone: "Phone" }, deviceLow: { desktop: "desktop", phone: "phone" }, bothDevices: "desktop and phone",
      journey: { initial: "First visit, no choice yet", reject: "Clicks “Reject”", accept: "Clicks “Accept”", withdraw: "Accepts, then withdraws", partial: "Accepts analytics only" },
      when: { initial: "first visit", reject: "after reject", accept: "after accept", withdraw: "after withdrawal", partial: "analytics-only choice" },
      purpose: { analytics: "Analytics", marketing: "Advertising", replay: "Session replay", necessary: "Necessary", review: "Purpose unclear" },
      cell: { pass: "Passed", review: "Mismatch", verify: "Unclear", unsupported: "Nothing seen", unobserved: "Incomplete", missing: "Not tested", created: "New cookie", renewed: "Refreshed", retained: "Kept", conditional: "Kept on" },
      recorded: { "audience-only": "Audience only", all: "All purposes", "analytics-and-ads": "Analytics + ads", "analytics-only": "Analytics only", "necessary-only": "Necessary only" },
      signalName: { analytics_storage: "analytics storage", ad_storage: "ad storage", ad_user_data: "ad user data", ad_personalization: "ad personalization" },
      band: {},
      allJourneys: (d) => "all " + d + " journeys",
      sig: { mixed: "Mixed signals", notSeen: "Not seen", unclear: "Unclear", ping: { G100: "Ad + analytics storage denied", G101: "Analytics storage only", G110: "Ad storage only", G111: "Both storage grants" }, pingTag: " (ping)", partialState: "Partial state", on: "On: ", analytics: "analytics", ads: "ads", allOff: "All off", off: "Off" },
      svc: { created: "New", renewed: "Refreshed", retained: "Kept", present: "Data present: ", requestOnly: "Request only: ", requests: "Requests: ", allowed: "Seen in allowed steps" },
      fact: (action, names) => action === "created" ? "Cookies matching " + names + " first appeared" : "The browser refreshed cookies matching " + names,
      factWhen: { initial: "before a choice", reject: "after Reject", withdraw: "after consent was withdrawn", partial: "with only analytics allowed" },
      repeated: "after both rejection and withdrawal", onBoth: " on both devices.", onPhone: " on mobile.", onDesktop: " on desktop.",
      cookieEarly: (ads, proof) => [ads ? "Ad cookies appeared before visitors chose" : "Analytics or replay cookies appeared before a choice", "Delay optional cookies until visitors agree", proof],
      cookiePartial: (proof) => ["Other cookies changed with analytics only", "Separate analytics from ads and replay", proof],
      cookieRefused: (when, proof) => ["Cookies changed " + when, "Stop optional cookie updates when visitors say no", proof],
      kind: { marketing: "Marketing storage match", replay: "Session replay storage", other: "Storage" },
      refusal: { withdraw: "withdrawal", reject: "refusal" },
      google: (o) => [o.updated ? "Google consent allows " + o.names + " " + o.when : "A Google request indicated " + o.names + " permission " + o.when,
        o.first ? "Check that Google tags wait for the visitor’s choice" : "Check the order of Google consent updates",
        o.updated
          ? o.lead + ", Google consent granted " + o.names + ". Keep optional storage denied until opt-in."
          : o.lead + ", a Google request indicated " + o.names + " permission. The ping alone cannot establish the order of events."],
      googleLead: { withdraw: "During withdrawal", reject: "After refusal", first: "Before any choice" },
      googleWhen: { withdraw: "after withdrawal", reject: "after refusal", first: "before any choice" },
      storageWord: "storage",
      issue: {
        audience: (w) => ["The banner keeps audience measurement enabled after " + w, "Find out which tools still count visits", "Ask the analytics lead for each tool’s settings. In France, document any exemption. Otherwise keep optional tools off after refusal and withdrawal."],
        early: (k, ex) => [k + " found before visitors choose", "Check which tags start on arrival", (ex ? "Storage matching " + ex + " was" : "Optional data was") + " present on the first visit. Ask your web team to delay optional tags until visitors agree."],
        refused: (k, w, ex) => [k + " still present after " + w, "Make " + w + " stop optional activity", (ex ? "Storage matching " + ex + " was" : "Optional data was") + " still present. Ask your web team whether it was left over or written again after the visitor said no."],
        "google-default": () => ["Check Google’s starting consent settings", "Check when Google receives permission", "Check that the consent default runs before Google tags and that each permission matches the visitor’s choice."],
        "partial-retained": () => ["Earlier cookies remained after analytics-only consent", "Find out whether older cookies are still used", "The browser kept an existing cookie. That alone does not show new tracking. Ask the web team whether ads or replay still read it."],
        partial: (ex) => ["Check the analytics-only choice", "Keep “analytics only” limited to analytics", ex ? "Test in a fresh browser. Check why data matching " + ex + " appeared when only analytics was allowed." : "Advertising signals were on or other storage was present after the visitor allowed only analytics."],
        attempt: (ex) => ["Check requests outside the visitor’s choice", "Check what tags send before consent", (ex ? "For example, " + ex + " requests were attempted. " : "") + "A plain script load can carry no personal data, so confirm what was sent."],
        "google-accept": () => ["Accepting does not switch Google signals on", "Check that “Accept” turns on the matching Google signals", "After acceptance, no Google consent update allowing tracking was seen."],
        "google-verify": () => ["Google’s starting consent setting was not captured", "Confirm Google tags start with tracking switched off", "Google tags ran, but this check could not read their starting consent setting."],
        fields: () => ["Check possible identifier fields", "Ask your tag owner what these fields contain", "A field name suggests an ID, email or custom dimension. Check the value locally. The name alone cannot identify anyone."],
        other: () => ["Some journeys need a closer look", "Review the flagged journeys in the online report", "This check flagged activity that needs a closer look."],
        manual: () => ["Some choices could not be tested", "Test these choices by hand", "Our test browser could not find the banner button for these steps, so they were not checked."],
      },
      trace: "Keep optional analytics off when visitors refuse",
      exec: {
        works: "What works", fix: "Needs correction", impact: "Business impact",
        w: {
          refusal: "Reject and withdrawal saved essentials only, on both devices",
          accept: "Accept saved every purpose, on both devices",
          google: "Google tags started with every signal denied",
          noWrites: "No optional cookie written after a refusal",
          journeys: (n, t) => n + " of " + t + " completed journeys matched the choice",
          none: "Nothing confirmed yet. Fix the first priority, then retest.",
        },
        noFix: "No correction flagged in the journeys tested.",
        im: {
          none: "No result yet. Do not base a decision on this run.",
          choice: "Check which tags feed campaign reports. Exclude optional events when visitors decline that purpose.",
          accept: "Visitors who accept may be missing from ad and analytics reports until Google signals follow their choice.",
          check: "Nothing here confirms a problem yet. Clear these checks before you share the result as clean.",
          ok: "Tracking matched each choice tested. Share this result with partners and retest after every tag or banner change.",
        },
        owner: "Owner: ", done: "Done when: ", writer: "Writer seen: ", site: "site script",
      },
      owner: { audience: "Privacy + analytics", google: "Google tags", manual: "QA", web: "Web team" },
      doneWhen: {
        audience: "every always-on tool has a documented exemption",
        early: "a fresh visit writes no optional cookie before a choice",
        refused: "Reject and withdrawal write no new or refreshed optional cookie",
        partial: "“Analytics only” changes analytics storage only",
        "google-refused": "Tag Assistant shows denied signals after refusal, before the next Google event",
        "google-first": "Tag Assistant shows denied defaults before the first Google event",
        "google-default": "the denied default runs before any Google tag",
        "google-accept": "Accept sends a Google update granting the matching signals",
        "google-verify": "Tag Assistant shows the starting consent state on arrival",
        attempt: "each request before a choice is identified, with what it carried",
        fields: "the tag owner confirms what each flagged field holds",
        other: "each flagged journey is reviewed in the online report",
        manual: "each untested choice is checked by hand on both devices",
      },
      metrics: { consent: "Consent choices", tracking: "Tracking control", coverage: (n) => "Coverage " + n + "%", none: "—" },
      ev: {
        title: "Evidence appendix · ", h1: "How we know", lede: "The browser attempted these requests. Delivery and downstream use are unknown.",
        deep: (n) => n + " " + (n === 1 ? "run" : "runs") + " planned across all journeys, including repeats.",
        single: "One run per journey. Repeat runs were not part of this report.",
        cols: ["Journey", "Runs seen", "Same result", "Storage changes", "Requests seen", "Google ping", "Recorded", "Time (median / max)"],
        same: (n, t) => n + "/" + t + " identical", varied: (n, t) => "varied · " + n + "/" + t + " alike",
        skipped: "Not run: ", missed: "Not observed: ", sources: "Sources", srcRun: (host, date) => "Fresh headless browser visits to " + host + ", " + date + ".",
        srcNames: "Vendor names come from cookie and host patterns. They suggest a service; they cannot prove who received data.",
        srcGcs: "Google ping codes (G1xx) are read from requests to Google. They show the stated consent, not the data sent.",
      },
      evidenceCtl: "Evidence appendix",
      tested: (n, t) => n + " of " + t + " visitor journeys", done: (n, t) => n + " of " + t + " visitor journeys completed",
      sum: {
        none: ["The check could not complete any visitor journey", (host) => "No page visit finished, so this run says nothing about how " + host + " handles consent. Run the check again."],
        goodRefusal: "The banner saved only essential purposes after refusal and withdrawal on both devices.",
        goodAccept: "The banner saved acceptance and analytics-only choices correctly on both devices.",
        start: "Start with the first change below. Repeat the same test on desktop and phone to see whether it worked.",
        conditional: "The banner recorded ads, personalization, CRM linking and screen recording as off. Whether the remaining measurement is exempt depends on how each tool is configured.",
        changes: (c, t) => " Cookies linked to unselected services appeared or refreshed in " + c + " of " + t + " checks.",
        noChanges: " No new or refreshed cookies matched unselected services in those checks.",
        verify: ["Check the consent settings behind these requests", (d) => d + ". Google can measure events without analytics cookies. Verify the four consent signals in Tag Assistant."],
        noTools: ["No tracking tools were recognized", (d) => d + " with no recognized analytics, advertising or replay tools. Tools loaded from your own server or after page interaction are not visible to this check."],
        gaps: ["No issues seen, but some journeys were not checked", (d) => d + " with no activity outside the visitor’s choice. Test the rest by hand before relying on this result."],
        incomplete: ["The evidence is incomplete", (d) => d + ". Confirm the missing activity on each device before drawing conclusions."],
        ok: ["Visitor choices held in every journey tested", (d) => "All " + d + ". No recognized tool’s data or tracking signal appeared outside the visitor’s choice."],
      },
      sample: "Synthetic sample", brief: "Consent brief · ", implTitle: "Action plan · ",
      score: { saved: "Choices saved correctly", technical: "Technical score", journeys: "Journeys completed", conditional: (n) => n + " audience-only " + (n === 1 ? "case" : "cases") + " excluded pending evidence.", savedNote: "Counts only choices we could read back. Aim for all.", coverageOnly: "Test coverage only. No reliable score for the saved settings.", cookies: "Cookie changes: ", observed: "Observed · no penalty" },
      start: "Start with these", next: "Next step",
      more: (n, impl) => "+" + n + " more " + (n === 1 ? "item" : "items") + " with evidence and fixes " + (impl ? "in the action plan." : "in the online report."),
      table: { title: "What each choice did", visitor: "Visitor", google: "Google signals", recorded: "Site recorded", differ: "Devices differ", note: "Cookie checks cover arrival, rejection, withdrawal and analytics only. Kept means a cookie remained unchanged. A mismatch means the evidence conflicts with the choice." },
      services: { title: "Services seen", none: "No analytics, advertising or replay tools recognized.", more: (n) => "+" + n + " more in the online report.", assets: "Content, tag managers", unclear: "Purpose unclear", unknown: "Unrecognized", unknownText: (n) => n + " " + (n === 1 ? "cookie or outside server" : "cookies or outside servers") + ", counted, not named" },
      limits: {
        title: "Limits. ", gaps: (g) => "Not checked: " + g + ".", skipped: (n) => n + " " + (n === 1 ? "request" : "requests") + " not replayed (form posts, beacons).",
        visits: (p) => "Fresh visits" + p + " from one location.", gpc: ", privacy signal on",
        ping: "Google can count events without analytics cookies. A denied ping does not establish anonymity.",
        names: "Cookie names suggest a service. They cannot prove who received data. Technical review only.",
      },
      refs: "References · ", sampleRef: "Synthetic sample · ", linkGoogle: "Google consent behavior", linkTag: "Verify in Tag Assistant", linkCommunity: "Community code mapping",
      france: ["France · When can measurement stay on? ", "Limited measurement can be exempt for the publisher alone, producing anonymous statistics without cross-site tracking, combining data or sharing non-anonymous data with third parties. For personal data processed under legitimate interests, provide an easy way to object. ", "CNIL guidance and self-assessment", "CNIL FAQ §10"],
      impl: {
        engine: "Audit engine", score: "Score", notScored: "Not scored", coverage: "Coverage", google: "Google consent", checks: (p, f, u) => p + " passed · " + f + " failed · " + u + " unknown",
        none: "No change was flagged in the journeys tested. Retest after any change to tags or the banner.",
        more: (n) => "+" + n + " more in the online report.",
        appendix: "Technical appendix", appendixLede: "Raw values from this run, for the web team.",
        journeyCol: "Journey", observedCol: "Observed", recordedCol: "Recorded", googleCol: "Google default → update", writesCol: "Cookie writes", keptCol: "Kept", requestsCol: "Requests",
        yes: "yes", no: "no", checksTitle: "Audit engine checks", findingsTitle: "Audit engine findings", engineNote: "",
        status: { pass: "Pass", fail: "Fail", unknown: "Unknown" }, weight: "Weight", reason: "Reason", check: "Check",
      },
    },
    fr: {
      locale: "fr-FR", and: " et ",
      device: { desktop: "Ordinateur", phone: "Mobile" }, deviceLow: { desktop: "ordinateur", phone: "mobile" }, bothDevices: "ordinateur et mobile",
      journey: { initial: "Première visite, aucun choix", reject: "Clique sur « Refuser »", accept: "Clique sur « Accepter »", withdraw: "Accepte, puis retire son accord", partial: "N’accepte que les statistiques" },
      when: { initial: "première visite", reject: "après refus", accept: "après acceptation", withdraw: "après retrait", partial: "choix « statistiques seules »" },
      purpose: { analytics: "Statistiques", marketing: "Publicité", replay: "Enregistrement de session", necessary: "Nécessaire", review: "Finalité incertaine" },
      cell: { pass: "Respecté", review: "Écart", verify: "Incertain", unsupported: "Rien vu", unobserved: "Incomplet", missing: "Non testé", created: "Nouveau cookie", renewed: "Rafraîchi", retained: "Conservé", conditional: "Resté actif" },
      recorded: { "audience-only": "Mesure d’audience seule", all: "Toutes les finalités", "analytics-and-ads": "Statistiques + publicité", "analytics-only": "Statistiques seules", "necessary-only": "Strict nécessaire" },
      signalName: { analytics_storage: "le stockage statistique", ad_storage: "le stockage publicitaire", ad_user_data: "les données utilisateur publicitaires", ad_personalization: "la personnalisation publicitaire" },
      band: { "Not scored": "Non noté", "Partial evidence": "Éléments partiels", "Verification needed": "Vérification nécessaire", Strong: "Solide", Fair: "Moyen", Weak: "Faible" },
      allJourneys: (d) => "tous les parcours sur " + d,
      sig: { mixed: "Signaux contradictoires", notSeen: "Non vu", unclear: "Incertain", ping: { G100: "Stockage pub + stats refusé", G101: "Stockage stats seul", G110: "Stockage pub seul", G111: "Deux stockages accordés" }, pingTag: " (ping)", partialState: "État partiel", on: "Actif : ", analytics: "stats", ads: "pub", allOff: "Tout désactivé", off: "Désactivé" },
      svc: { created: "Nouveau", renewed: "Rafraîchi", retained: "Conservé", present: "Données présentes : ", requestOnly: "Requête seule : ", requests: "Requêtes : ", allowed: "Vu dans des étapes autorisées" },
      fact: (action, names) => action === "created" ? "Des cookies correspondant à " + names + " sont apparus" : "Le navigateur a rafraîchi des cookies correspondant à " + names,
      factWhen: { initial: "avant tout choix", reject: "après « Refuser »", withdraw: "après le retrait du consentement", partial: "alors que seules les statistiques étaient autorisées" },
      repeated: "après le refus comme après le retrait", onBoth: ", sur les deux appareils.", onPhone: ", sur mobile.", onDesktop: ", sur ordinateur.",
      cookieEarly: (ads, proof) => [ads ? "Des cookies publicitaires sont apparus avant le choix des visiteurs" : "Des cookies de statistiques ou d’enregistrement sont apparus avant tout choix", "Retarder les cookies optionnels jusqu’à l’accord des visiteurs", proof],
      cookiePartial: (proof) => ["D’autres cookies ont changé avec les statistiques seules", "Séparer les statistiques de la publicité et de l’enregistrement", proof],
      cookieRefused: (when, proof) => ["Des cookies ont changé " + when, "Stopper les mises à jour de cookies optionnels quand les visiteurs refusent", proof],
      kind: { marketing: "Stockage publicitaire probable", replay: "Stockage d’enregistrement de session", other: "Stockage" },
      refusal: { withdraw: "le retrait", reject: "le refus" },
      google: (o) => [o.updated ? "Le consentement Google autorise " + o.names + " " + o.when : "Une requête Google indiquait une autorisation pour " + o.names + " " + o.when,
        o.first ? "Vérifier que les balises Google attendent le choix du visiteur" : "Vérifier l’ordre des mises à jour du consentement Google",
        o.updated
          ? o.lead + ", Google a reçu un accord pour " + o.names + ". Maintenir le refus tant que le visiteur n’a pas donné son accord."
          : o.lead + ", une requête indiquait un accord pour " + o.names + ". Ce signal seul ne permet pas de dater la mise à jour."],
      googleLead: { withdraw: "Pendant le retrait", reject: "Après le refus", first: "Avant tout choix" },
      googleWhen: { withdraw: "après le retrait", reject: "après le refus", first: "avant tout choix" },
      storageWord: "le stockage",
      issue: {
        audience: (w) => ["Le bandeau garde la mesure d’audience activée après " + w, "Identifier les outils qui comptent encore les visites", "Demandez au responsable analytics les réglages de chaque outil. En France, documentez toute exemption. Sinon, laissez les outils optionnels désactivés après refus et retrait."],
        early: (k, ex) => [k + " détecté avant le choix des visiteurs", "Vérifier quelles balises démarrent à l’arrivée", (ex ? "Un stockage correspondant à " + ex + " était présent" : "Des données optionnelles étaient présentes") + " dès la première visite. Demandez à votre équipe web de retarder les balises optionnelles jusqu’à l’accord des visiteurs."],
        refused: (k, w, ex) => [k + " encore présent après " + w, "Faire en sorte que " + w + " arrête toute activité optionnelle", (ex ? "Un stockage correspondant à " + ex + " était encore présent." : "Des données optionnelles étaient encore présentes.") + " Demandez à votre équipe web s’il s’agit d’un reste ou d’une nouvelle écriture après le refus du visiteur."],
        "google-default": () => ["Vérifier les réglages de consentement Google au démarrage", "Vérifier à quel moment Google reçoit l’autorisation", "Vérifiez que le consentement par défaut s’exécute avant les balises Google et que chaque autorisation correspond au choix du visiteur."],
        "partial-retained": () => ["Des cookies antérieurs sont restés après un accord « statistiques seules »", "Vérifier si les anciens cookies sont encore utilisés", "Le navigateur a conservé un cookie existant. Cela seul ne montre pas de nouveau suivi. Demandez à l’équipe web si la publicité ou l’enregistrement le lisent encore."],
        partial: (ex) => ["Vérifier le choix « statistiques seules »", "Limiter « statistiques seules » aux statistiques", ex ? "Testez dans un navigateur neuf. Cherchez pourquoi des données correspondant à " + ex + " sont apparues alors que seules les statistiques étaient autorisées." : "Des signaux publicitaires étaient actifs ou d’autres stockages présents alors que le visiteur n’avait autorisé que les statistiques."],
        attempt: (ex) => ["Vérifier les requêtes hors du choix du visiteur", "Vérifier ce que les balises envoient avant le consentement", (ex ? "Par exemple, des requêtes vers " + ex + " ont été tentées. " : "") + "Un simple chargement de script peut ne transmettre aucune donnée personnelle : confirmez ce qui a été envoyé."],
        "google-accept": () => ["Accepter n’active pas les signaux Google", "Vérifier que « Accepter » active les signaux Google correspondants", "Après acceptation, aucune mise à jour du consentement Google autorisant le suivi n’a été observée."],
        "google-verify": () => ["Le réglage de consentement Google initial n’a pas été capturé", "Confirmer que les balises Google démarrent avec le suivi désactivé", "Les balises Google se sont exécutées, mais ce contrôle n’a pas pu lire leur réglage de consentement initial."],
        fields: () => ["Vérifier les champs pouvant contenir un identifiant", "Demander au responsable des balises ce que contiennent ces champs", "Un nom de champ évoque un identifiant, un e-mail ou une dimension personnalisée. Vérifiez la valeur localement. Le nom seul ne permet d’identifier personne."],
        other: () => ["Certains parcours méritent un examen", "Examiner les parcours signalés dans le rapport en ligne", "Ce contrôle a signalé une activité qui mérite un examen plus attentif."],
        manual: () => ["Certains choix n’ont pas pu être testés", "Tester ces choix à la main", "Notre navigateur de test n’a pas trouvé le bouton de la bannière pour ces étapes : elles n’ont pas été vérifiées."],
      },
      trace: "Couper les statistiques optionnelles dès le refus",
      exec: {
        works: "Ce qui fonctionne", fix: "À corriger", impact: "Enjeu business",
        w: {
          refusal: "Refus et retrait n’enregistrent que l’essentiel, sur les deux appareils",
          accept: "L’acceptation enregistre toutes les finalités, sur les deux appareils",
          google: "Les balises Google démarrent avec tous les signaux refusés",
          noWrites: "Aucun cookie optionnel écrit après un refus",
          journeys: (n, t) => n + " parcours terminés sur " + t + " respectent le choix",
          none: "Rien de confirmé pour l’instant. Corrigez la première priorité, puis retestez.",
        },
        noFix: "Aucune correction signalée dans les parcours testés.",
        im: {
          none: "Aucun résultat pour l’instant. Ne fondez aucune décision sur ce passage.",
          choice: "Identifiez les balises qui alimentent les rapports de campagne. Excluez les événements facultatifs lorsque le visiteur refuse cette finalité.",
          accept: "Les visiteurs qui acceptent peuvent manquer dans les rapports publicitaires et statistiques tant que les signaux Google ne suivent pas leur choix.",
          check: "Rien ici ne confirme un problème. Levez ces vérifications avant de présenter le résultat comme propre.",
          ok: "Le suivi correspond à chaque choix testé. Partagez ce résultat avec vos partenaires et retestez après chaque changement de balise ou de bandeau.",
        },
        owner: "Responsable : ", done: "Terminé quand : ", writer: "Auteur observé : ", site: "script du site",
      },
      owner: { audience: "Données & mesure", google: "Balises Google", manual: "QA", web: "Équipe web" },
      doneWhen: {
        audience: "chaque outil toujours actif a une exemption documentée",
        early: "une visite neuve n’écrit aucun cookie optionnel avant le choix",
        refused: "refus et retrait n’écrivent ni ne rafraîchissent aucun cookie optionnel",
        partial: "« Statistiques seules » ne modifie que le stockage statistique",
        "google-refused": "Tag Assistant montre des signaux refusés après le refus, avant le prochain événement Google",
        "google-first": "Tag Assistant montre des valeurs refusées avant le premier événement Google",
        "google-default": "le refus par défaut s’exécute avant toute balise Google",
        "google-accept": "l’acceptation envoie à Google une mise à jour accordant les signaux correspondants",
        "google-verify": "Tag Assistant montre l’état de consentement initial dès l’arrivée",
        attempt: "chaque requête avant le choix est identifiée, avec son contenu",
        fields: "le responsable des balises confirme le contenu de chaque champ signalé",
        other: "chaque parcours signalé est examiné dans le rapport en ligne",
        manual: "chaque choix non testé est vérifié à la main sur les deux appareils",
      },
      metrics: { consent: "Choix de consentement", tracking: "Maîtrise du suivi", coverage: (n) => "Couverture " + n + " %", none: "—" },
      ev: {
        title: "Annexe des preuves · ", h1: "D’où viennent ces résultats", lede: "Le navigateur a tenté ces requêtes. Leur réception et leur utilisation restent inconnues.",
        deep: (n) => n + " passage" + (n === 1 ? "" : "s") + " prévus, répétitions comprises.",
        single: "Un passage par parcours. Aucune répétition dans ce rapport.",
        cols: ["Parcours", "Passages vus", "Même résultat", "Stockage modifié", "Requêtes vues", "Ping Google", "Enregistré", "Durée (médiane / max)"],
        same: (n, t) => n + "/" + t + " identiques", varied: (n, t) => "variable · " + n + "/" + t + " concordants",
        skipped: "Non joués : ", missed: "Non observés : ", sources: "Sources", srcRun: (host, date) => "Visites neuves en navigateur sans interface sur " + host + ", le " + date + ".",
        srcNames: "Les noms de fournisseurs viennent de motifs de cookies et d’hôtes. Ils suggèrent un service ; ils ne prouvent pas qui a reçu les données.",
        srcGcs: "Les codes de ping Google (G1xx) sont lus dans les requêtes vers Google. Ils indiquent le consentement déclaré, pas les données envoyées.",
      },
      evidenceCtl: "Annexe des preuves",
      tested: (n, t) => n + " parcours visiteur sur " + t, done: (n, t) => n + " parcours visiteur sur " + t + (n > 1 ? " terminés" : " terminé"),
      sum: {
        none: ["Le contrôle n’a pu terminer aucun parcours visiteur", (host) => "Aucune visite n’a abouti : ce passage ne dit rien de la façon dont " + host + " gère le consentement. Relancez le contrôle."],
        goodRefusal: "La bannière n’a enregistré que les finalités essentielles après refus et retrait, sur les deux appareils.",
        goodAccept: "La bannière a correctement enregistré l’acceptation et le choix « statistiques seules » sur les deux appareils.",
        start: "Commencez par la première modification ci-dessous. Refaites ensuite le même test sur ordinateur et sur mobile pour vérifier son effet.",
        conditional: "La bannière a enregistré la publicité, la personnalisation, le rapprochement CRM et l’enregistrement d’écran comme désactivés. L’exemption éventuelle de la mesure restante dépend de la configuration de chaque outil.",
        changes: (c, t) => " Des cookies liés à des services non choisis sont apparus ou ont été rafraîchis dans " + c + " contrôles sur " + t + ".",
        noChanges: " Aucun cookie nouveau ou rafraîchi ne correspondait à un service non choisi lors de ces contrôles.",
        verify: ["Vérifier les réglages de consentement derrière ces requêtes", (d) => d + ". Google peut mesurer des événements sans cookie de statistiques. Vérifiez les quatre signaux de consentement dans Tag Assistant."],
        noTools: ["Aucun outil de suivi n’a été reconnu", (d) => d + ", sans outil de statistiques, de publicité ou d’enregistrement reconnu. Les outils chargés depuis votre propre serveur ou après une interaction ne sont pas visibles pour ce contrôle."],
        gaps: ["Aucun problème vu, mais certains parcours n’ont pas été vérifiés", (d) => d + ", sans activité hors du choix du visiteur. Testez le reste à la main avant de vous fier à ce résultat."],
        incomplete: ["Les éléments sont incomplets", (d) => d + ". Confirmez l’activité manquante sur chaque appareil avant de conclure."],
        ok: ["Les choix des visiteurs ont été respectés dans chaque parcours testé", (d) => "Tous les parcours testés ont abouti (" + d + "). Aucune donnée ni aucun signal de suivi d’un outil reconnu n’est apparu hors du choix du visiteur."],
      },
      sample: "Exemple synthétique", brief: "Synthèse consentement · ", implTitle: "Plan d’action · ",
      score: { saved: "Choix bien enregistrés", technical: "Score technique", journeys: "Parcours terminés", conditional: (n) => n + (n === 1 ? " cas « mesure d’audience seule » exclu" : " cas « mesure d’audience seule » exclus") + " en attente d’éléments.", savedNote: "Ne compte que les choix relus. Visez la totalité.", coverageOnly: "Couverture des tests seulement. Pas de score fiable pour les réglages enregistrés.", cookies: "Changements de cookies : ", observed: "Observé · sans pénalité" },
      start: "Commencer par ceci", next: "Prochaine étape",
      more: (n, impl) => "+" + n + (n === 1 ? " autre point" : " autres points") + " avec éléments et corrections " + (impl ? "dans le plan d’action." : "dans le rapport en ligne."),
      table: { title: "Effet de chaque choix", visitor: "Visiteur", google: "Signaux Google", recorded: "Enregistré par le site", differ: "Appareils divergents", note: "Les contrôles de cookies couvrent l’arrivée, le refus, le retrait et les statistiques seules. « Conservé » : un cookie est resté inchangé. « Écart » : les éléments contredisent le choix." },
      services: { title: "Services observés", none: "Aucun outil de statistiques, de publicité ou d’enregistrement reconnu.", more: (n) => "+" + n + (n === 1 ? " autre point" : " autres points") + " dans le rapport en ligne.", assets: "Contenus, gestionnaires de balises", unclear: "Finalité incertaine", unknown: "Non reconnus", unknownText: (n) => n + (n === 1 ? " cookie ou serveur externe, compté" : " cookies ou serveurs externes, comptés") + ", non nommé" + (n === 1 ? "" : "s") },
      limits: {
        title: "Limites. ", gaps: (g) => "Non vérifié : " + g + ".", skipped: (n) => n + (n === 1 ? " requête non rejouée" : " requêtes non rejouées") + " (envois de formulaires, beacons).",
        visits: (p) => "Visites neuves" + p + " depuis un seul lieu.", gpc: ", signal de confidentialité activé",
        ping: "Google peut compter des événements sans cookie de statistiques. Un ping refusé ne démontre pas l’anonymat.",
        names: "Les noms de cookies suggèrent un service. Ils ne prouvent pas qui a reçu les données. Examen technique uniquement.",
      },
      refs: "Références · ", sampleRef: "Exemple synthétique · ", linkGoogle: "Fonctionnement du consentement Google", linkTag: "Vérifier dans Tag Assistant", linkCommunity: "Correspondance des codes (communauté)",
      france: ["France · Quand la mesure peut-elle rester active ? ", "Une mesure limitée peut être exemptée si elle sert à l’éditeur seul, produit des statistiques anonymes et n’implique ni suivi entre sites, ni croisement de données, ni partage de données non anonymisées avec des tiers. Pour des données personnelles traitées sur la base de l’intérêt légitime, offrez un moyen simple de s’y opposer. ", "Recommandations et auto-évaluation de la CNIL", "FAQ de la CNIL, §10"],
      impl: {
        engine: "Moteur d’audit", score: "Score", notScored: "Non noté", coverage: "Couverture", google: "Consentement Google", checks: (p, f, u) => p + (p > 1 ? " réussis" : " réussi") + " · " + f + " en échec · " + u + (u > 1 ? " inconnus" : " inconnu"),
        none: "Aucune modification n’a été signalée dans les parcours testés. Retestez après tout changement de balises ou de bannière.",
        more: (n) => "+" + n + (n === 1 ? " autre point" : " autres points") + " dans le rapport en ligne.",
        appendix: "Annexe technique", appendixLede: "Valeurs brutes de ce passage, pour l’équipe web.",
        journeyCol: "Parcours", observedCol: "Observé", recordedCol: "Enregistré", googleCol: "Google défaut → mise à jour", writesCol: "Écritures de cookies", keptCol: "Conservés", requestsCol: "Requêtes",
        yes: "oui", no: "non", checksTitle: "Contrôles du moteur d’audit", findingsTitle: "Constats du moteur d’audit", engineNote: "Les contrôles sans preuve suffisante sont exclus du calcul. Le score exige au moins 70 % de couverture.",
        status: { pass: "Réussi", fail: "Échec", unknown: "Inconnu" }, weight: "Poids", reason: "Motif", check: "Contrôle",
      },
    },
  };

  const keyFor = (device, s) => (device === "phone" ? (s === "initial" ? "mobile" : "mobile-" + s) : s);
  const stepOf = (key) => (key === "mobile" ? "initial" : String(key).replace(/^mobile-/, ""));
  const deviceOf = (key) => (key === "mobile" || String(key).startsWith("mobile-") ? "phone" : "desktop");
  const refusal = (key) => ["reject", "withdraw"].includes(stepOf(key));
  const strings = (a) => (Array.isArray(a) ? a.filter((v) => typeof v === "string").map((v) => v.slice(0, 80)).slice(0, 100) : []);
  const vname = (v) => (v === "Matomo Cloud" ? "Matomo or Piwik PRO" : v);
  const count = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
  const cap = (t) => t.replace(/^./, (c) => c.toUpperCase());
  const str = (v, n = 160) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat(Infinity)) if (c != null && c !== false && c !== "") node.append(c);
    return node;
  }
  function mark() {
    const s = document.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 32 32");
    s.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("fill", "currentColor");
    p.setAttribute("d", "M1 2h14v14A14 14 0 0 1 1 2M17 2h14a14 14 0 0 1-14 14M1 18h14v14A14 14 0 0 1 1 18M17 18h14a14 14 0 0 1-14 14");
    s.append(p);
    return s;
  }

  // window.consentAudit9(data), when another script exposes it. Values are
  // shown as given: never rounded up, never filled in when missing.
  function audit9(data,lang) {
    if (typeof window.consentAudit9 !== "function") return null;
    let a;
    try { a = window.consentAudit9(data,lang); } catch { return null; }
    if (!a || typeof a !== "object") return null;
    const pct = (v) => (Number.isFinite(v) && v >= 0 && v <= 100 ? Math.floor(v) : null);
    const checks = (Array.isArray(a.checks) ? a.checks : []).filter((c) => c && str(c.name) && ["pass", "fail", "unknown"].includes(c.status)).slice(0, 24)
      .map((c) => ({ name: str(c.name, 80), weight: Number.isFinite(c.weight) ? c.weight : null, status: c.status, reason: str(c.reason, 200) }));
    const findings = (Array.isArray(a.findings) ? a.findings : []).filter((f) => f && str(f.title)).slice(0, 12)
      .map((f) => ({ title: str(f.title, 120), detail: str(f.detail, 240), scenario: str(f.scenario, 40) }));
    const coverage = pct(a.coverage);
    if (coverage == null && !checks.length && !findings.length) return null;
    return { score: a.score === null ? null : pct(a.score), coverage, google: a.google === null ? null : pct(a.google), checks, findings };
  }

  // window.auditMetrics10(data): the shared consent and tracking scores, as
  // given (floored, never filled in). Absent or invalid → the live score is read.
  function metrics10(data) {
    if (typeof window.auditMetrics10 !== "function") return null;
    let m;
    try { m = window.auditMetrics10(data); } catch { return null; }
    if (!m || typeof m !== "object") return null;
    const pct = (v) => (Number.isFinite(v) && v >= 0 && v <= 100 ? Math.floor(v) : null);
    const part = (o) => ({ score: pct(o?.score), coverage: pct(o?.coverage) });
    const r = { consent: part(m.consent), tracking: part(m.tracking), coverage: pct(m.coverage) };
    // No comparable score yet (coverage under the engine's bar): keep the live score.
    return !data.deep && r.consent.score == null && r.tracking.score == null ? null : r;
  }

  // window.auditScore11(data): six-dimension summary, when another script exposes
  // it. Same rules: floored, never filled in; unknown ids and bad values dropped.
  const frenchChecks = new Map([
    ["No confirmed action.", "Action non observée."],
    ["The banner did not expose a readable saved choice.", "Le choix enregistré reste illisible."],
    ["Audience measurement stayed on. Its exemption depends on the configuration.", "Mesure d’audience active. L’exemption dépend du paramétrage."],
    ["Saved purposes differ from the requested choice.", "Les finalités enregistrées diffèrent du choix."],
    ["No complete storage comparison for this step.", "Comparaison du stockage incomplète."],
    ["The saved purposes were unavailable for comparison.", "Finalités enregistrées indisponibles."],
    ["The same marketing or replay storage changed on at least three comparable visits.", "Même stockage publicitaire ou de relecture modifié sur trois visites au moins."],
    ["Check storage attribution, exemptions and consistency across visits.", "Origine du stockage ou exemption à établir."],
    ["No unambiguous Google default sequence.", "État initial de Google non établi."],
    ["No unambiguous Google update sequence.", "Mise à jour Google non établie."],
    ["No Google update isolated after this action.", "Mise à jour Google non isolée après ce choix."],
    ["A Google configuration or event preceded the default.", "Configuration ou événement Google avant le réglage initial."],
    ["An advertising signal was granted outside this choice.", "Signal publicitaire activé hors du choix."],
    ["Analytics was granted. Check the scope of audience measurement.", "Mesure activée. Vérifier le périmètre de la mesure d’audience."],
    ["Analytics was granted despite a necessary-only saved choice.", "Mesure activée malgré un choix limité au nécessaire."],
    ["The four Google consent states were not all readable.", "Certains signaux Google sont illisibles."],
    ["Check which Google purposes the banner offered.", "Comparer les finalités Google aux options du bandeau."],
    ["No comparable saved choice on return.", "Choix non comparable au retour."],
    ["The saved choice changed on return.", "Le choix a changé au retour."],
    ["Banner controls were not fully observed.", "Commandes du bandeau partiellement observées."],
    ["Check that all banner controls can be reached by scrolling.", "Le bandeau dépasse l’écran. Contrôler le défilement."],
    ["An optional control appeared selected before a choice.", "Option facultative présélectionnée."],
    ["No visible acceptance control for comparison.", "Bouton d’acceptation non repéré."],
    ["Check the rejection path from the first layer.", "Refus non repéré au premier écran."],
    ["Check the visibility of the smaller rejection control.", "La commande de refus est plus petite."],
    ["No readable purpose labels in the visible banner.", "Aucune finalité reconnue sur le bandeau visible."],
    ["The request sample was truncated.", "Échantillon de requêtes incomplet."],
    ["No recognized measurement purpose for comparison.", "Aucune finalité de mesure reconnue."],
    ["Check additional layers for purposes unmatched by visible labels.", "Certaines finalités ne figurent pas au premier écran."],
  ]);
  const DIMS = ["consent", "storage", "google", "persistence", "usability", "disclosure"];
  const DIM_LABEL = {
    en: { consent: "Consent", storage: "Storage", google: "Google signals", persistence: "Choice memory", usability: "Usability", disclosure: "Disclosure" },
    fr: { consent: "Consentement", storage: "Stockage", google: "Signaux Google", persistence: "Mémorisation", usability: "Ergonomie", disclosure: "Information" },
  };
  function audit11(data) {
    if (typeof window.auditScore11 !== "function") return null;
    let a;
    try { a = window.auditScore11(data); } catch { return null; }
    if (!a || typeof a !== "object" || !Array.isArray(a.dimensions)) return null;
    const pct = (v) => (Number.isFinite(v) && v >= 0 && v <= 100 ? Math.floor(v) : null);
    const norm = (s) => (s === "verified" || s === "pass" || s === "ok" ? "pass" : s === "issue" || s === "fail" ? "fail" : "unknown");
    const seen = new Map();
    for (const d of a.dimensions.slice(0, 12)) {
      if (!d || !DIMS.includes(d.id) || seen.has(d.id)) continue;
      seen.set(d.id, {
        id: d.id, label: str(d.label, 40), weight: Number.isFinite(d.weight) && d.weight >= 0 ? d.weight : null,
        score: pct(d.score), coverage: pct(d.coverage),
        checks: (Array.isArray(d.checks) ? d.checks : []).filter((c) => c && typeof c === "object").slice(0, 24)
          .map((c) => ({ scenario: str(c.scenario, 40), status: norm(c.status), reason: str(c.reason, 160) })),
      });
    }
    if (!seen.size) return null;
    return { confirmed: pct(a.confirmed), score: pct(a.score), coverage: pct(a.coverage), dimensions: DIMS.filter((id) => seen.has(id)).map((id) => seen.get(id)) };
  }

  const prefs = { lang: "en", implementation: false, appendix: false, evidence: false };
  let last = null;

  function controls(root) {
    const pdf = root.querySelector("#scan-pdf");
    if (!pdf) return;
    let box = root.querySelector(".crp-controls");
    if (!box) {
      const lang = el("select", { id: "scan-print-lang", class: "crp-ctl-select" },
        el("option", { value: "en", lang: "en" }, "English"), el("option", { value: "fr", lang: "fr" }, "Français"));
      const impl = el("input", { type: "checkbox", id: "scan-print-impl" });
      const appx = el("input", { type: "checkbox", id: "scan-print-appendix" });
      const evid = el("input", { type: "checkbox", id: "scan-print-evidence" });
      box = el("span", { class: "crp-controls", role: "group", "aria-label": "PDF options" },
        el("label", { class: "crp-ctl", for: "scan-print-lang" }, "Report language", lang),
        el("label", { class: "crp-ctl", for: "scan-print-impl" }, impl, "Action plan"),
        el("label", { class: "crp-ctl", for: "scan-print-appendix" }, appx, "Technical appendix"),
        el("label", { class: "crp-ctl", for: "scan-print-evidence" }, evid, "Evidence appendix"));
      const update = () => {
        prefs.lang = lang.value === "fr" ? "fr" : "en";
        prefs.implementation = impl.checked;
        prefs.appendix = impl.checked && appx.checked;
        prefs.evidence = evid.checked;
        if (last) render({ ...last, lang: undefined, implementation: undefined, appendix: undefined, evidence: undefined });
      };
      for (const c of [lang, impl, appx, evid]) c.addEventListener("change", update);
      pdf.after(box);
    }
    box.querySelector("#scan-print-lang").value = prefs.lang;
    box.querySelector("#scan-print-impl").checked = prefs.implementation;
    const appx = box.querySelector("#scan-print-appendix");
    appx.checked = prefs.appendix;
    appx.disabled = !prefs.implementation;
    box.querySelector("#scan-print-evidence").checked = prefs.evidence;
  }

  function render(args) {
    const { root, data, sample, ai } = args || {};
    let { recs } = args || {};
    if (!root || !data || typeof data !== "object") return;
    if (args.lang === "en" || args.lang === "fr") prefs.lang = args.lang;
    if (typeof args.implementation === "boolean") prefs.implementation = args.implementation;
    if (typeof args.appendix === "boolean") prefs.appendix = args.appendix;
    if (typeof args.evidence === "boolean") prefs.evidence = args.evidence;
    if (!prefs.implementation) prefs.appendix = false;
    last = { root, data, recs, sample, ai };
    const lang = prefs.lang, L = TEXT[lang];
    const list = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + L.and + a.at(-1));
    const plural = (n, one, many) => n + " " + (n === 1 ? one : many);

    for (const old of root.querySelectorAll(":scope > .crp")) old.remove();
    controls(root);
    recs = Array.isArray(recs) ? recs.filter((r) => r && typeof r.text === "string") : [];
    const results = (Array.isArray(data.results) ? data.results : []).filter((r) => r && typeof r.scenario === "string");
    const by = Object.fromEntries(results.map((r) => [r.scenario, r]));
    const vendors = (Array.isArray(data.suggestions?.vendors) ? data.suggestions.vendors : []).filter((v) => v && typeof v.name === "string");
    const purposeOf = Object.fromEntries(vendors.map((v) => [vname(v.name), v.purpose]));
    purposeOf["Matomo or Piwik PRO"] = "analytics";
    const classOf = (n) => {
      const p = purposeOf[n];
      if (n === "Matomo or Piwik PRO" || n === "Recognized vendor") return "ambiguous";
      if (ASSET.test(n) || p === "necessary") return "asset";
      return OPTIONAL.includes(p) ? "tracking" : "ambiguous";
    };
    const host = (() => { try { return new URL(data.origin).host; } catch { return String(data.origin || "Unknown site").slice(0, 120); } })();
    const date = new Date(Number.isFinite(data.created) || Number.isFinite(Date.parse(data.created)) ? data.created : Date.now()).toLocaleDateString(L.locale, { day: "numeric", month: "long", year: "numeric" });
    const recordedLabel = (c) => (RECORDED_KEYS.includes(c) ? L.recorded[c] : null);

    // "After reject and after withdrawal · desktop and phone"
    function where(keys) {
      const steps = STEPS.filter((s) => keys.some((k) => stepOf(k) === s));
      const devs = DEVICES.filter((d) => keys.some((k) => deviceOf(k) === d));
      return steps.length ? cap(list(steps.map((s) => L.when[s]))) + " · " + (devs.length === 2 ? L.bothDevices : L.deviceLow[devs[0]]) : "";
    }
    // "all phone journeys; desktop after accept and after withdrawal"
    function gapText(keys) {
      return DEVICES.map((d) => {
        const steps = STEPS.filter((s) => keys.includes(keyFor(d, s)));
        if (!steps.length) return null;
        return steps.length === STEPS.length ? L.allJourneys(L.deviceLow[d]) : L.deviceLow[d] + " " + list(steps.map((s) => L.when[s]));
      }).filter(Boolean).join("; ");
    }
    function signalText(row) {
      if (!row?.observed) return ["none", "—"];
      const g = row.google || {};
      const st = (k) => g.update?.[k] || g.default?.[k];
      const seen = SIGNALS.filter((k) => st(k));
      const s = stepOf(row.scenario);
      const hits = Array.isArray(row.hits) ? row.hits : [];
      const codes = hits.map(h => h?.gcs);
      const valid = codes.filter(code => /^G1[01]{2}$/.test(code));
      if (new Set(valid).size > 1 || valid.some(code =>
        ["ad_storage", "analytics_storage"].some((key, i) =>
          st(key) && st(key) !== (code[i+2] === "1" ? "granted" : "denied"))))
        return ["warn", L.sig.mixed];
      if (!seen.length) {
        if (!hits.length) return ["none", L.sig.notSeen];
        if (valid.length !== hits.length) return ["warn", L.sig.unclear];
        return ["none", L.sig.ping[valid[0]] + L.sig.pingTag];
      }
      if (seen.length < SIGNALS.length) return ["warn", L.sig.partialState];
      const on = [st("analytics_storage") === "granted" && "analytics", SIGNALS.slice(1).some((k) => st(k) === "granted") && "ads"].filter(Boolean);
      if (on.length) return [s === "accept" || (s === "partial" && on.join() === "analytics") ? "ok" : "bad", L.sig.on + on.map((o) => L.sig[o]).join(" + ")];
      return ["ok", seen.length === SIGNALS.length ? L.sig.allOff : L.sig.off];
    }
    function recordedText(row) {
      const label = row?.observed && recordedLabel(row.recordedChoice);
      if (!label) return ["none", "—"];
      const s = stepOf(row.scenario);
      if (row.recordedChoice === "audience-only" && refusal(row.scenario)) return ["warn", label];
      const optional = row.recordedChoice !== "necessary-only" && row.recordedChoice !== "audience-only";
      return [optional && (s === "initial" || refusal(row.scenario)) ? "warn" : "none", label];
    }

    // ---------- score + coverage, read from the live report ----------
    const scoreEl = root.querySelector("#scan-score");
    const rawScore = scoreEl?.dataset.score;
    const total = rawScore && /^\d+$/.test(rawScore) ? Number(rawScore) : null;
    const band = (scoreEl?.querySelector(".cr-band")?.textContent || "").trim();
    const bandShown = lang === "en" ? band : L.band[band] || "";
    const status = (key) => {
      const row = by[key];
      if (!row) return "missing";
      if (!row.observed) return "unobserved";

      const li = root.querySelector('.cr-dev[data-device="' + deviceOf(key) + '"] .cr-check[data-check="' + stepOf(key) + '"]');
      const cls = li && ["pass", "review", "verify", "unsupported"].find((c) => li.classList.contains("is-" + c));
      if (cls) return cls;
      return recs.some((r) => r.scenario === key && r.level === "review") ? "review" : "pass";
    };
    const devPoints = (device) => {
      const t = (root.querySelector('.cr-dev[data-device="' + device + '"] .cr-devpts')?.textContent || "").match(/^(\d+)\/100$/);
      return t ? Number(t[1]) : null;
    };
    const known = ORDER.filter((k) => by[k]);
    const observed = known.filter((k) => by[k].observed);
    const unobserved = known.filter((k) => !by[k].observed);
    const notRun = ORDER.filter((k) => !by[k]);

    const conditional = results.filter(r => r.observed && refusal(r.scenario) && r.recordedChoice === "audience-only");
    const matched = Number(scoreEl?.dataset.matched), checked = Number(scoreEl?.dataset.checked);
    const changes = Number(scoreEl?.dataset.cookieChanges), checks = Number(scoreEl?.dataset.cookieChecks);
    const saved = checked > 0 && Number.isInteger(matched);
    // Only name a cookie change if the runner captured its lifecycle.
    const cookieEvents = key => {
      const events = by[key]?.observations?.storage;
      return Array.isArray(events) ? events.filter(e => e && classOf(e.vendor) === "tracking" &&
        !(stepOf(key) === "partial" && purposeOf[e.vendor] === "analytics")) : [];
    };
    const writes = key => cookieEvents(key).filter(e => ["created", "renewed"].includes(e.action));
    const kept = key => cookieEvents(key).filter(e => e.action === "retained");
    function cell(key) {
      const state = status(key);
      const plain = [CELL_TONE[state], L.cell[state]];
      if (!by[key]?.observed || state === "review" || stepOf(key) === "accept") return plain;
      if (writes(key).some(e => e.action === "created")) return ["warn", L.cell.created];
      if (writes(key).length) return ["warn", L.cell.renewed];
      if (kept(key).length) return ["warn", L.cell.retained];
      if (conditional.includes(by[key])) return ["warn", L.cell.conditional];
      return plain;
    }
    // ---------- services ----------
    const stored = new Map(), contacted = new Map(); // name -> Set(scenario)
    const add = (m, n, k) => (m.has(n) ? m : m.set(n, new Set())).get(n).add(k);
    let unknown = 0;
    for (const r of results) {
      if (!r.observed) continue;
      strings(r.storage).map(vname).forEach((n) => add(stored, n, r.scenario));
      strings(r.requests).map(vname).forEach((n) => add(contacted, n, r.scenario));
      unknown = Math.max(unknown, count(r.unknownCookies) + count(r.evidence?.unknownHosts));
    }
    const names = [...new Set([...stored.keys(), ...contacted.keys()])].sort((a, b) => a.localeCompare(b));
    const outside = (n, key) => {
      const s = stepOf(key);
      return ["initial", "reject", "withdraw"].includes(s) || (s === "partial" && purposeOf[n] !== "analytics");
    };
    const whenList = (keys) => list([...new Set(STEPS.filter((s) => keys.some((k) => stepOf(k) === s)).map((s) => L.when[s]))]);
    const tracking = names.filter((n) => classOf(n) === "tracking").map((n) => {
      const st = [...(stored.get(n) || [])].filter((k) => outside(n, k));
      const google = ["Google Analytics", "Google Ads"].includes(n);
      const ct = [...(contacted.get(n) || [])].filter((k) => outside(n, k) && !st.includes(k));
      const phases = ["created", "renewed", "retained"].map((a) => {
        const at = st.filter(k => cookieEvents(k).some(e => e.vendor === n && e.action === a));
        return at.length ? L.svc[a] + ": " + whenList(at) : "";
      }).filter(Boolean);
      const notes = [st.length && (phases.length ? phases.join(" · ") : L.svc.present + whenList(st)), ct.length && (google ? L.svc.requestOnly : L.svc.requests) + whenList(ct)].filter(Boolean);
      return { n, bad: st.length * 2 + (google ? 0 : ct.length), notes };
    }).sort((a, b) => b.bad - a.bad || a.n.localeCompare(b.n));
    const assets = names.filter((n) => classOf(n) === "asset");
    const unclear = names.filter((n) => classOf(n) === "ambiguous");

    // ---------- issues, grouped from review findings ----------
    const groups = new Map();
    const bump = (id, key, vendorsHere = []) => {
      if (!groups.has(id)) groups.set(id, { id, keys: new Set(), vendors: new Set() });
      const g = groups.get(id);
      if (key) g.keys.add(key);
      vendorsHere.forEach((v) => g.vendors.add(v));
    };
    for (const r of results)
      if (r.observed && r.recordedChoice === "audience-only" && refusal(r.scenario)) bump("audience", r.scenario);
    for (const r of recs) {
      const key = typeof r.scenario === "string" && by[r.scenario] ? r.scenario : null;
      const row = key && by[key];
      if (r.level === "incomplete") { bump("manual", key); continue; }
      if (r.level !== "review") continue;
      const store = strings(row?.storage).map(vname);
      if (r.kind === "storage") bump(stepOf(key) === "initial" ? "early" : "refused", key, store);
      else if (r.kind === "partial") bump("partial", key, store.filter((n) => !["analytics", "necessary"].includes(purposeOf[n])));
      else if (r.kind === "audience") bump("audience", key);
      else if (r.kind === "update") bump(stepOf(key) === "initial" ? "google-first" : "google-refused", key);
      else if (r.kind === "default") bump("google-default", key);
      else if (r.kind === "verify-default") bump("google-verify", key);
      else if (r.kind === "accept") bump("google-accept", key);
      else if (r.kind === "fields") bump("fields", key);
      else if (r.kind === "attempt") bump("attempt", key, strings(row?.requests).map(vname).filter((n) => classOf(n) === "tracking" && outside(n, key)));
      else bump("other", key);
    }
    for (const k of observed) {
      if (stepOf(k) === "accept") continue;
      const id = refusal(k) ? "refused" : stepOf(k) === "initial" ? "early" : "partial";
      const changed = writes(k);
      if (changed.length) bump(id, k, changed.map(e => e.vendor));
    }
    // AI may prioritize a measured example, never infer an event or a cause.
    const priority = ai?.status === "assisted" && Array.isArray(ai.actions) ? ai.actions : [];
    function cookieFinding(id, g) {
      const keys = [...new Set([...priority.filter(k => g.keys.has(k)), ...g.keys])];
      const key = keys.find(k => writes(k).length);
      if (!key) return null;
      const events = writes(key);
      const action = events[0].action;
      const vendors = events.filter(e => e.action === action).map(e => e.vendor);
      const names = list([...new Set(vendors)].slice(0,2));
      const fact = L.fact(action, names);
      const when = L.factWhen[stepOf(key)];
      const devices = [...g.keys].filter(k => stepOf(k) === stepOf(key) && vendors.slice(0,2).every(v => writes(k).some(e => e.action === action && e.vendor === v)));
      const repeated = refusal(key) && devices.length === 2 && ["reject","withdraw"].every(step =>
        DEVICES.every((d) => vendors.slice(0,2).every(v => writes(keyFor(d,step)).some(e => e.vendor === v && e.action === action))));
      const proof = fact + " " + (repeated ? L.repeated : when) + (devices.length === 2 ? L.onBoth : deviceOf(key) === "phone" ? L.onPhone : L.onDesktop);
      if (id === "early") return L.cookieEarly(events.some(e => purposeOf[e.vendor] === "marketing"), proof);
      if (id === "partial") return L.cookiePartial(proof);
      return L.cookieRefused(when, proof);
    }
    // One named example keeps the detail concrete without vendor lists.
    const example = (g) => [...g.vendors][0] || null;
    const kind = (g) => ([...g.vendors].some((n) => purposeOf[n] === "marketing") ? L.kind.marketing : [...g.vendors].some((n) => purposeOf[n] === "replay") ? L.kind.replay : L.kind.other);
    const refusalKey = (g) => ([...g.keys].every((k) => stepOf(k) === "withdraw") ? "withdraw" : "reject");
    // Google consent granted where the visitor had not agreed: names the exact signals.
    function googleIssue(g, phase) {
      const keys = [...g.keys];
      const updated = [...new Set(keys.flatMap((k) => SIGNALS.filter((x) => by[k]?.google?.update?.[x] === "granted" || (by[k]?.google?.update?.[x] == null && by[k]?.google?.default?.[x] === "granted"))))];
      const gcs = keys.flatMap((k) => (Array.isArray(by[k]?.hits) ? by[k].hits : []).map((h) => h?.gcs)).filter((x) => typeof x === "string" && /^G1[01-]{2}$/.test(x));
      const viaRequest = [gcs.some((x) => x[2] === "1") && "ad_storage", gcs.some((x) => x[3] === "1") && "analytics_storage"].filter(Boolean);
      const names = list((updated.length ? updated : viaRequest).map((x) => L.signalName[x])) || L.storageWord;
      return L.google({ updated: updated.length > 0, names, first: phase === "first", lead: L.googleLead[phase], when: L.googleWhen[phase] });
    }
    // [headline, action, detail]
    const ISSUE = {
      audience: (g) => L.issue.audience(L.refusal[refusalKey(g)]),
      early: (g) => L.issue.early(kind(g), example(g)),
      refused: (g) => L.issue.refused(kind(g), L.refusal[refusalKey(g)], example(g)),
      "google-refused": (g) => googleIssue(g, refusalKey(g)),
      "google-first": (g) => googleIssue(g, "first"),
      "google-default": () => L.issue["google-default"](),
      partial: (g) => [...g.keys].some(k => kept(k).length) ? L.issue["partial-retained"]() : L.issue.partial(example(g)),
      attempt: (g) => L.issue.attempt(example(g)),
      "google-accept": () => L.issue["google-accept"](),
      "google-verify": () => L.issue["google-verify"](),
      fields: () => L.issue.fields(),
      other: () => L.issue.other(),
      manual: () => L.issue.manual(),
    };
    const RANK = ["audience", "fields", "early", "refused", "google-refused", "google-first", "google-default", "partial", "attempt", "google-accept", "google-verify", "other"];
    const describe = id => {
      const g = groups.get(id);
      const issue = (["refused", "early", "partial"].includes(id) && cookieFinding(id,g)) || ISSUE[id](g);
      if (conditional.length && id === "refused" && [...g.keys].some(k => writes(k).length))
        issue[1] = L.trace;
      return issue;
    };
    const issues = RANK.filter((id) => groups.has(id));
    // Stable priorities first, AI breaks ties only between corroborated changes.
    const changeIds = issues.filter(id => ["early","refused","partial"].includes(id) && [...groups.get(id).keys].some(k => writes(k).length));
    const rank = id => priority.findIndex(k => groups.get(id).keys.has(k) && writes(k).length);
    if (priority.length && changeIds.length > 1) {
      const ordered = [...changeIds].sort((a,b) => (rank(a) < 0 ? Infinity : rank(a)) - (rank(b) < 0 ? Infinity : rank(b)));
      for (let i = 0; i < issues.length; i++) if (changeIds.includes(issues[i])) issues[i] = ordered.shift();
    }
    const actions = [...issues, ...(groups.has("manual") ? ["manual"] : [])];
    const shown = actions.filter(id=>changeIds.includes(id)).concat(actions.filter(id=>!changeIds.includes(id))).slice(0, MAX_ACTIONS);
    const cookieLed = (id) => ["early", "refused", "partial"].includes(id) && [...groups.get(id).keys].some(k => writes(k).length);
    const ownerOf = (id) => L.owner[id === "audience" ? "audience" : id.startsWith("google") ? "google" : id === "manual" ? "manual" : "web"];
    // Writer as observed by the runner for a changed cookie: attribution, not cause.
    const writersOf = (id) => {
      const keys = groups.get(id).keys;
      const key = [...priority.filter(k => keys.has(k)), ...keys].find(k => writes(k).length);
      if (!key) return [];
      const events = writes(key);
      const shown = events.filter(e => e.action === events[0].action).slice(0, 2);
      const writer = str(shown[0]?.writer, 60);
      if (!writer || !shown.every(e => e.writer === writer)) return [];
      return [writer === "First party" ? L.exec.site : writer];
    };
    // Brief: owner (+ observed writer). Success criteria live on the action plan.
    const metaLine = (id) => [L.exec.owner + ownerOf(id),
      cookieLed(id) && writersOf(id).length && L.exec.writer + list(writersOf(id))].filter(Boolean).join(" · ");

    // ---------- executive summary: what works, what to correct, why it matters ----------
    const savedBoth = (step, choices) => DEVICES.every((d) => by[keyFor(d, step)]?.observed && choices.includes(by[keyFor(d, step)].recordedChoice));
    const clean = observed.filter((k) => cell(k)[0] === "ok");
    const works = [
      ["reject", "withdraw"].every((s) => savedBoth(s, ["necessary-only"])) && L.exec.w.refusal,
      savedBoth("accept", ["all", "analytics-and-ads"]) && L.exec.w.accept,
      observed.some((k) => by[k].google?.default) && observed.every((k) => SIGNALS.every((x) => by[k].google?.default?.[x] === "denied")) && L.exec.w.google,
      checks > 0 && observed.some(refusal) && observed.filter(refusal).every((k) => !writes(k).length) && L.exec.w.noWrites,
      clean.length > 0 && L.exec.w.journeys(clean.length, observed.length),
    ].filter(Boolean).slice(0, 2);
    const fixes = actions.slice(0, 3).map((id) => describe(id)[0]);
    const CHOICE = ["audience", "early", "refused", "partial", "google-refused", "google-first"];
    const impact = !observed.length ? L.exec.im.none : actions.some((id) => CHOICE.includes(id)) ? L.exec.im.choice
      : actions.includes("google-accept") ? L.exec.im.accept : actions.length ? L.exec.im.check : L.exec.im.ok;

    // ---------- summary ----------
    const doneText = L.done(observed.length, ORDER.length);
    let headline, lede, tone;
    if (!observed.length) {
      tone = "warn"; headline = L.sum.none[0];
      lede = L.sum.none[1](host);
    } else if (issues.length) {
      tone = "bad"; headline = describe(RANK.find(id => groups.has(id)))[0];
      const both = step => DEVICES.every((d) => by[keyFor(d,step)]?.observed);
      const every = (step, choices) => both(step) && DEVICES.every((d) => choices.includes(by[keyFor(d,step)].recordedChoice));
      const good = ["reject","withdraw"].every(step => every(step, ["necessary-only"])) ? L.sum.goodRefusal :
        every("accept", ["all","analytics-and-ads"]) && every("partial", ["audience-only","analytics-only"]) ? L.sum.goodAccept : "";
      lede = good || L.sum.start;
      if (conditional.length) {
        tone = results.some(r => r.observed && status(r.scenario) === "review") ? "bad" : "warn";
        lede = L.sum.conditional;
      } else if (checks > 0 && changes) lede += L.sum.changes(changes, checks);
      else if (checks > 0) lede += L.sum.noChanges;
    } else {
      const pick = band === "Verification needed" ? "verify" : !names.length ? "noTools" : (unobserved.length || notRun.length) ? "gaps" : total == null ? "incomplete" : "ok";
      tone = pick === "ok" ? "ok" : "warn";
      headline = L.sum[pick][0];
      lede = L.sum[pick][1](doneText);
    }

    // ---------- build ----------
    const header = (title) => el("div", { class: "crp-head" },
      el("div", { class: "crp-brand" }, mark(), el("b", null, "ConsentUI"), el("span", null, "Inspector")),
      el("div", { class: "crp-meta" }, sample && el("span", { class: "crp-sample" }, L.sample), el("span", null, title + date)));
    const head = header(L.brief);

    const dots = el("div", { class: "crp-dots", "aria-hidden": "true" }, DEVICES.map((d) =>
      el("div", { class: "crp-dotrow" }, el("span", null, L.device[d]), STEPS.map((s) => el("i", { class: "is-" + cell(keyFor(d, s))[0] })))));
    const shared = metrics10(data);
    const duo = shared && el("div", { class: "crp-score crp-duo" + (shared.consent.score == null && shared.tracking.score == null ? " is-none" : "") },
      ["consent", "tracking"].map((k) => el("div", { class: "crp-metric", "data-metric": k },
        el("span", { class: "crp-kicker" }, L.metrics[k]),
        el("p", { class: "crp-num" }, el("b", {class:shared[k].score == null ? "crp-pending" : ""}, shared[k].score == null ? (shared[k].coverage != null ? (lang === "fr" ? "Partiel" : "Partial") : L.metrics.none) : String(shared[k].score)), shared[k].score != null && el("span", null, "/100")),
        shared[k].coverage != null && el("p", { class: "crp-band" }, L.metrics.coverage(shared[k].coverage)))),
      shared.coverage != null && el("p", { class: "crp-cov" }, L.metrics.coverage(shared.coverage)),
      el("p", { class: "crp-cov" }, doneText));
    const score = duo || el("div", { class: "crp-score" + (!saved && total == null ? " is-none" : "") },
      el("span", { class: "crp-kicker" }, saved ? L.score.saved : total != null ? L.score.technical : L.score.journeys),
      el("p", { class: "crp-num" }, el("b", null, saved ? String(matched) : total != null ? String(total) : String(observed.length)), el("span", null, saved ? "/" + checked : total != null ? "/100" : "/10")),
      el("p", { class: "crp-band" }, conditional.length ? L.score.conditional(conditional.length) : saved ? L.score.savedNote : total != null
        ? [bandShown, DEVICES.map((d) => L.device[d] + " " + (devPoints(d) ?? "—")).join(" · ")].filter(Boolean).join(" · ")
        : L.score.coverageOnly),
      checks > 0 ? el("p", {class:"crp-cov"}, L.score.cookies + changes + "/" + checks, el("span", {class:"crp-kicker"}, L.score.observed)) : dots,
      el("p", { class: "crp-cov" }, doneText));

    const hero = el("div", { class: "crp-hero is-" + tone },
      el("div", { class: "crp-herotext" },
        el("p", { class: "crp-site" }, host),
        el("h1", null, headline),
        el("p", { class: "crp-lede" }, lede)),
      score);

    const exec = el("div", { class: "crp-exec" },
      el("div", { class: "crp-col is-ok" }, el("h2", null, L.exec.works), el("ul", null, (works.length ? works : [L.exec.w.none]).map((t) => el("li", null, t)))),
      el("div", { class: "crp-col is-bad" }, el("h2", null, L.exec.fix), el("ul", null, (fixes.length ? (fixes.length > 1 ? fixes.filter((t) => t !== headline) : fixes).slice(0, 2) : [L.exec.noFix]).map((t) => el("li", null, t)))),
      el("div", { class: "crp-col is-impact" }, el("h2", null, L.exec.impact), el("p", null, impact)));

    // Six-dimension strip: one row, score and coverage per dimension, as given.
    const six = audit11(data);
    const toneOf = (v) => (v == null ? "none" : v >= 80 ? "ok" : v >= 50 ? "warn" : "bad");
    const pctText = (v) => v + (lang === "fr" ? " %" : "%");
    const dimLabel = (d) => DIM_LABEL[lang][d.id] || d.label || d.id;
    const dims = six && el("div", { class: "crp-dims", "data-score11": six.score == null ? "" : String(six.score) },
      el("p", { class: "crp-dimhead" },
        el("span", { class: "crp-kicker" }, lang === "fr" ? "Synthèse en six points" : "Six-point summary"),
        el("b", null, six.score == null ? (six.confirmed != null && six.coverage > 0 ? six.confirmed + (lang === "fr" ? " pts acquis" : " pts verified") : (lang === "fr" ? "Données partielles" : "Partial data")) : (lang === "fr" ? "Global " : "Overall ") + six.score + "/100"),
        six.coverage != null && el("span", null, (lang === "fr" ? "Couverture " : "Coverage ") + pctText(six.coverage))),
      el("ol", { class: "crp-dimrow" }, six.dimensions.map((d) => el("li", { class: "crp-dim is-" + toneOf(d.score), "data-dim": d.id },
        el("span", { class: "crp-dimname" }, dimLabel(d)),
        el("b", null, d.score == null ? "—" : String(d.score)),
        el("span", { class: "crp-dimcov" }, d.coverage == null ? "—" : pctText(d.coverage))))));

    const impl = prefs.implementation;
    const todo =shown.length ? el("div", { class: "crp-sec" },
      el("h2", null, issues.length ? L.start : L.next),
      el("ol", { class: "crp-actions" }, shown.map((id, i) => {
        const g = groups.get(id);
        const [, action, seen] = describe(id);
        return el("li", { class: "crp-action" + (id === "manual" ? " is-manual" : "") },
          el("span", { class: "crp-n" }, String(i + 1)),
          el("div", null,
            el("h3", null, action),
            el("p", null, seen),
            el("p", { class: "crp-where" }, [!cookieLed(id) && where([...g.keys]), metaLine(id)].filter(Boolean).join(" · "))));
      })),
      actions.length > shown.length && el("p", { class: "crp-more" }, L.more(actions.length - shown.length, false) + (impl ? lang === "fr" ? " Retrouvez les trois priorités dans le plan d’action." : " See the top three priorities in the action plan." : "")))
      : null;

    const hasRecorded = results.some((r) => r.observed && recordedLabel(r.recordedChoice));
    const acrossDevices = (s, format) => {
      const rows = DEVICES.map((d) => by[keyFor(d, s)]).filter(r => r?.observed).map(format);
      return rows.length === 2 && rows[0][1] !== rows[1][1] ? ["warn", L.table.differ] : rows[0] || ["none", "—"];
    };
    const journeys = el("div", { class: "crp-sec crp-journeys" },
      el("h2", null, L.table.title),
      el("table", null,
        el("thead", null, el("tr", null, el("th", { scope: "col" }, L.table.visitor), DEVICES.map((d) => el("th", { scope: "col" }, L.device[d])),
          el("th", { scope: "col" }, L.table.google), hasRecorded && el("th", { scope: "col" }, L.table.recorded))),
        el("tbody", null, STEPS.map((s) => {
          const [sc, st] = acrossDevices(s, signalText);
          return el("tr", null, el("th", { scope: "row" }, L.journey[s]),
            DEVICES.map((d) => { const [c, t] = cell(keyFor(d, s)); return el("td", null, el("span", { class: "crp-pill is-" + c }, t)); }),
            el("td", { class: "crp-sig is-" + sc }, st),
            hasRecorded && (() => { const [c, t] = acrossDevices(s, recordedText); return el("td", { class: "crp-sig is-" + c }, t); })());
        }))));

    if (checks > 0) journeys.append(el("p", {class:"crp-more"}, L.table.note));
    // The summary strip takes room: with corrections to show, name three services.
    const maxSvc = issues.length || conditional.length ? MAX_SERVICES - 1 : MAX_SERVICES;
    const services = el("div", { class: "crp-sec crp-services" },
      el("h2", null, L.services.title),
      tracking.length ? el("ul", { class: "crp-svc" }, tracking.slice(0, maxSvc).map(({ n, notes, bad }) =>
        el("li", { class: bad ? "is-bad" : notes.length ? "is-neutral" : "is-ok" },
          el("b", null, n), el("span", { class: "crp-purpose" }, L.purpose[purposeOf[n]] || L.purpose.review),
          el("span", { class: "crp-when" }, notes.length ? notes.join(" · ") : L.svc.allowed))))
        : el("p", { class: "crp-empty" }, L.services.none),
      tracking.length > maxSvc && el("p", { class: "crp-more" }, L.services.more(tracking.length - maxSvc)),
      (assets.length || unclear.length || unknown) ? el("dl", { class: "crp-other" },
        assets.length > 0 && el("div", null, el("dt", null, L.services.assets), el("dd", null, list(assets.slice(0, 4)) + (assets.length > 4 ? " +" + (assets.length - 4) : ""))),
        unclear.length > 0 && el("div", null, el("dt", null, L.services.unclear), el("dd", null, list(unclear.slice(0, 4)) + (unclear.length > 4 ? " +" + (unclear.length - 4) : ""))),
        unknown > 0 && el("div", null, el("dt", null, L.services.unknown), el("dd", null, L.services.unknownText(unknown)))) : null);

    const p = data.profile && typeof data.profile === "object" ? data.profile : null;
    const pstr = (x) => (typeof x === "string" && x.trim() ? x.trim().slice(0, 40) : null);
    const gaps = [...unobserved, ...notRun];
    const limits = [
      gaps.length && L.limits.gaps(gapText(gaps)),
      Number(data.skipped) > 0 && L.limits.skipped(Number(data.skipped)),
      L.limits.visits(pstr(p?.locale) ? " (" + [pstr(p.locale), pstr(p.timezoneId)].filter(Boolean).join(", ") + (p.gpc === true ? L.limits.gpc : "") + ")" : ""),
      results.some(r => r.observed && r.hits?.some(h => h?.gcs === "G100")) && L.limits.ping,
      L.limits.names,
    ].filter(Boolean);

    const foot = el("div", { class: "crp-foot" },
      el("p", null, el("b", null, L.limits.title), limits.join(" ")),
      el("p", { class: "crp-fine" }, sample ? L.sampleRef : L.refs,
        el("a", { href: GOOGLE[lang] }, L.linkGoogle),
        " · ", el("a", { href: TAG_ASSISTANT[lang] }, L.linkTag),
        " · ", el("a", { href: COMMUNITY }, L.linkCommunity)));

    const france = conditional.length > 0 && el("div", {class:"crp-france"},
      el("b", null, L.france[0]), L.france[1],
      el("a", {href: CNIL}, L.france[2]), " · ",
      el("a", {href: CNIL_FAQ}, L.france[3]));

    const article = el("article", { class: "crp", id: "scan-print", "aria-hidden": "true", "data-tone": tone, lang, "data-pages": String(1 + (impl ? 1 : 0) + (impl && prefs.appendix ? 1 : 0) + (prefs.evidence ? 1 : 0)) },
      el("section", { class: "crp-page crp-brief" }, head, hero, exec, dims, france, todo, el("div", { class: "crp-grid" }, journeys, services), foot));
    if (impl) article.append(implementation());
    if (prefs.evidence) article.append(evidencePage());
    root.append(article);

    // ---------- page 2: implementation ----------
    function implementation() {
      const I = L.impl;
      const audit = audit9(data,lang);
      const label = (k) => L.journey[stepOf(k)] + " · " + L.deviceLow[deviceOf(k)];
      const fr = lang === "fr";
      const t = (en, french) => fr ? french : en;
      const returns = observed.filter(k => stepOf(k) !== "initial" && by[k].followUp);
      const verified = returns.filter(k => by[k].followUp.observed && typeof by[k].followUp.persisted === "boolean");
      const restored = verified.filter(k => by[k].followUp.persisted);
      const changed = verified.filter(k => !by[k].followUp.persisted);
      const stage = {initial:t("Before choice","Avant le choix"),reject:t("Reject","Refus"),accept:t("Accept","Accord"),withdraw:t("Withdrawal","Retrait"),partial:t("Analytics only","Statistiques seules")};
      const stageCell = k => {
        const f = by[k]?.followUp;
        if (!by[k]?.observed || !f?.observed) return "—";
        if (f.persisted === true) return t("Restored","Conservé");
        if (f.persisted === false) return t("Changed","Modifié");
        return t("No reading","Non lu");
      };
      const unique = values => [...new Set(values)];
      const servicesAt = keys => unique(keys.flatMap(k=>writes(k).map(e=>e.vendor)));
      const rows = STEPS.filter(s=>s!=="accept" && DEVICES.some(d=>writes(keyFor(d,s)).length));
      const sites = keys => unique(keys.map(deviceOf)).length===2 ? L.bothDevices : L.deviceLow[deviceOf(keys[0])];
      const perGroup = (id) => observed.filter(k=>groups.get(id)?.keys.has(k));
      const important = [...shown,...actions.filter(id=>!shown.includes(id))];
      const items = important.slice(0, MAX_IMPL);
      const short = v => v.slice(0,4).join(", ") + (v.length>4 ? " +"+(v.length-4) : "");
      const tags = {
        early:t("Start optional tags only after opt-in","Déclencher les balises optionnelles après accord"),
        refused:t("Stop optional cookie writes on refusal","Bloquer les écritures optionnelles après refus"),
        partial:t("Separate analytics from ads and replay","Séparer les statistiques de la publicité et du rejeu"),
        audience:t("Separate exempt measurement from optional analytics","Isoler la mesure exemptée des autres statistiques"),
      };
      function instruction(id,keys) {
        const names=servicesAt(keys);
        if (id==="audience") return t(
          "Keep only documented exempt tools in the always-on group. Move the others to the analytics switch.",
          "Dans le groupe toujours actif, ne garder que les outils dont l’exemption est documentée. Rattacher les autres au bouton Statistiques.");
        if (id==="early" && names.includes("PostHog")) return t(
          "Move PostHog persistence behind the analytics switch. Keep session recording off until visitors allow it separately.",
          "Conditionner le stockage PostHog à l’accord pour les statistiques. Garder le rejeu de session désactivé sans accord distinct.");
        if (id==="early" && names.includes("Google Ads") && names.includes("Microsoft Ads")) return t(
          "Require advertising permission for Google Ads and Microsoft Ads cookies. Give analytics and replay their own triggers.",
          "Conditionner les cookies Google Ads et Microsoft Ads à l’accord publicitaire. Séparer les déclencheurs statistiques et de rejeu.");
        if (id==="early" && names.length) return t(
          "Replace the page-load trigger with the matching permission for each optional service.",
          "Remplacer le déclenchement au chargement par l’accord correspondant à chaque service optionnel.");
        if (id==="refused" && names.length) {
          if(names.includes("Google Analytics") && conditional.length) return t(
            "Keep optional analytics writes out of the always-on audience group.",
            "Ne pas associer les cookies statistiques optionnels à la mesure toujours active. Réserver leur création au choix Statistiques.");
          // No consent command observed: do not assume Google consent mode or a GA version.
          if(names.includes("Google Analytics") && !keys.some(k=>by[k]?.google?.default||by[k]?.google?.update)) return t(
            "No Google consent command was seen in these journeys. Hold the tag that writes this cookie until opt-in; if Google consent mode is in use, add a denied default.",
            "Aucune commande de consentement Google n’a été vue sur ces parcours. Retenir la balise qui écrit ce cookie jusqu’à l’accord ; si le mode consentement Google est utilisé, ajouter un refus par défaut.");
          if(names.includes("Google Analytics")) return t(
            "Keep analytics_storage denied on refusal and withdrawal. Apply the change before the next event and stop any separate cookie writer.",
            "Bloquer le stockage statistique dès le refus ou le retrait. Dans Google, envoyer analytics_storage = denied avant l’événement suivant.");
          return t("Remove the refusal event from tag triggers. Disable optional writes on withdrawal too.",
            "Retirer le refus des déclencheurs de balises. Couper les écritures optionnelles dès le retrait.");
        }
        if (id==="partial" && names.length) return t("Require separate permission for each advertising and replay tag.",
          "Conditionner les balises de publicité et de rejeu à leur propre autorisation.");
        if(id==="google-refused" || id==="google-first") return t(
          "Apply the denied state before the next Google event. The observed ping alone cannot establish the order.",
          "Transmettre le refus à Google avant le prochain événement. La requête a pu partir avant la prise en compte du choix.");
        return describe(id)[1];
      }
      function evidence(id,keys) {
        if(id==="audience") return t("Audience only","Mesure d’audience seule")+" · "+keys.length+" "+t(keys.length===1?"decision":"decisions","choix");
        if(cookieLed(id)){
          const affected=keys.filter(k=>writes(k).length);
          const writers=unique(affected.flatMap(k=>writes(k).map(e=>e.writer).filter(Boolean)));
          if(writers.length) return short(servicesAt(affected))+" · "+t("Observed writes: ","Écritures attribuées : ")+short(unique(affected.flatMap(k=>writes(k).filter(e=>e.writer).map(e=>e.writer===e.vendor?e.vendor:e.vendor+" ("+(e.writer==="First party"?t("site script","script du site"):e.writer)+")"))));
          return short(servicesAt(affected))+" · "+unique(affected.map(k=>stage[stepOf(k)])).join(" / ")+" · "+sites(affected);
        }
        const pings=unique(keys.flatMap(k=>(by[k]?.hits||[]).map(h=>h.gcs).filter(v=>/^G1[01]{2}$/.test(v))));
        const services=unique([...groups.get(id).vendors]);
        return [short(services),id.startsWith("google") && pings.map(code=>L.sig.ping[code]?L.sig.ping[code]+" ("+code+")":code).join(", "),where(keys)].filter(Boolean).join(" · ")||describe(id)[0];
      }
      // ---- per action: effort, exact evidence references, confidence, retest ----
      const where2 = k => stage[stepOf(k)] + " · " + L.deviceLow[deviceOf(k)];
      const secs = ms => (ms / 1000).toFixed(1).replace(".", fr ? "," : ".") + " s";
      const writerName = w => w === "First party" ? t("site script","script du site") : w;
      // Every observed run of a journey: the core run plus any deep repeats.
      const runsOf = keys => results.filter(r => keys.includes(r.scenario) && !r.evidence?.truncated && !r.replay?.truncated && !r.observations?.forensics?.truncated).map(r => ({
          observed: r.observed === true, requests: strings(r.requests).map(vname), storage: strings(r.storage).map(vname),
          writes: (r.observations?.lifecycle ?? writes(r.scenario)).filter(e => e && ["created","expiry-extended","renewed"].includes(e.action)).map(e => vname(e.vendor)),
        })).concat((Array.isArray(data.deep?.runs) ? data.deep.runs : []).filter(r => r && !r.truncated && keys.includes(r.scenario === "mobile-initial" ? "mobile" : r.scenario)).slice(0, 200)
          .map(r => ({ observed: r.observed === true, requests: strings(r.requests).map(vname), storage: strings(r.storage).map(vname), writes: strings(r.writes).map(vname) })))
        .filter(r => r.observed);
      function support(id, keys) {
        if (id === "manual" || !keys.length) return null;
        const g = groups.get(id), vs = new Set(cookieLed(id) ? servicesAt(keys) : [...g.vendors]);
        const test = cookieLed(id) ? r => r.writes.some(v => vs.has(v))
          : id === "attempt" && vs.size ? r => r.requests.some(v => vs.has(v))
          : id === "partial" && vs.size ? r => r.storage.some(v => vs.has(v)) : null;
        if (test) {
          const runs = runsOf(keys), hit = runs.filter(test).length;
          const level = hit >= 2 && hit === runs.length ? "high" : hit >= 1 && hit * 2 >= runs.length ? "medium" : "low";
          return { level, text: hit === runs.length && hit === 1 ? t("seen in 1 run, not repeated","vu sur 1 passage, non répété") : t("reproduced in ","reproduit sur ") + hit + "/" + runs.length + t(" runs"," passages") };
        }
        if (id === "audience") return { level: keys.length >= 2 ? "high" : "medium", text: t("read back from the banner in ","relu dans le bandeau sur ") + keys.length + t(keys.length === 1 ? " journey" : " journeys"," parcours") };
        if (id.startsWith("google")) {
          const cmd = keys.filter(k => by[k]?.google?.update || by[k]?.google?.default).length;
          return cmd ? { level: "medium", text: t("Google consent command read in ","commande de consentement Google lue sur ") + cmd + t(cmd === 1 ? " journey" : " journeys"," parcours") }
            : { level: "low", text: t("Google ping code only","code de ping Google seul") };
        }
        return { level: "low", text: t("one signal, needs confirmation","signal isolé, à confirmer") };
      }
      const LEVEL = { high: t("High","Élevée"), medium: t("Medium","Moyenne"), low: t("Low","Faible") };
      // Effort is an estimate of the kind of change, not a time quote.
      const EFFORT = {
        audience: t("Medium · tool settings","Moyen · réglages des outils"),
        early: t("Medium · tag triggers","Moyen · déclencheurs de balises"),
        refused: t("Medium · tag triggers","Moyen · déclencheurs de balises"),
        partial: t("Medium · per-purpose triggers","Moyen · déclencheurs par finalité"),
        "google-refused": t("Low · consent update order","Faible · ordre de mise à jour du consentement"),
        "google-first": t("Low · consent default order","Faible · ordre du consentement par défaut"),
        "google-default": t("Low · consent default order","Faible · ordre du consentement par défaut"),
        "google-accept": t("Low · banner-to-Google mapping","Faible · lien bandeau → Google"),
        "google-verify": t("Low · Tag Assistant check","Faible · contrôle Tag Assistant"),
        attempt: t("Low · request review","Faible · revue des requêtes"),
        fields: t("Low · field review with tag owner","Faible · revue des champs avec le responsable des balises"),
        manual: t("Low · manual test","Faible · test manuel"),
        other: t("Low · review in the online report","Faible · examen dans le rapport en ligne"),
      };
      function references(id, keys) {
        const hit = cookieLed(id) ? keys.filter(k => writes(k).length) : keys;
        const first = hit[0];
        const e = first && cookieLed(id) ? writes(first)[0] : null;
        const fact = e ? " (" + [e.vendor + " · " + L.svc[e.action].toLowerCase(), Number.isFinite(e.ms) && e.ms >= 0 && t("at ","à ") + secs(e.ms), e.writer && writerName(str(e.writer, 40))].filter(Boolean).join(", ") + ")" : "";
        const rest = hit.slice(1, 4).map(where2);
        return hit.length ? where2(first) + fact + (rest.length ? "; " + rest.join("; ") : "") + (hit.length > 4 ? " +" + (hit.length - 4) : "") : "—";
      }
      function retest(id, keys) {
        const names = short(cookieLed(id) ? servicesAt(keys) : [...groups.get(id).vendors]) || t("optional","optionnels");
        const both = t(" Repeat on phone."," Refaire sur mobile.");
        const R = {
          early: t("Private window, no click: DevTools › Application › Cookies shows no ","Fenêtre privée, sans clic : DevTools › Application › Cookies sans cookie ") + names + t(" cookie.",".") + both,
          refused: t("Private window, click Reject, reload: no new or refreshed ","Fenêtre privée, cliquer sur Refuser, recharger : aucun cookie ") + names + t(" cookie. Same after withdrawal."," nouveau ou rafraîchi. Idem après retrait.") + both,
          partial: t("Private window, analytics only: only analytics cookies change.","Fenêtre privée, statistiques seules : seuls les cookies statistiques changent.") + both,
          audience: t("Reject, reload: banner reads back necessary only, or each tool left on has a written exemption.","Refuser, recharger : le bandeau relit « strict nécessaire », ou chaque outil actif a une exemption écrite.") + both,
          attempt: t("DevTools › Network before any click: list each request to ","DevTools › Network avant tout clic : lister chaque requête vers ") + names + t(" and its content."," et son contenu.") + both,
          fields: t("Tag owner opens the flagged request locally and confirms each field value.","Le responsable des balises ouvre la requête signalée en local et confirme chaque valeur.") ,
          manual: t("Test each listed choice by hand on desktop and phone.","Tester chaque choix listé à la main sur ordinateur et mobile."),
        };
        if (id.startsWith("google")) return t("Tag Assistant › Consent: denied default before the first Google tag, still denied after Reject.","Tag Assistant › Consentement : refus par défaut avant la première balise Google, maintenu après Refuser.") + both;
        return R[id] || t("Rerun this check with the same profile on desktop and phone.","Relancer ce contrôle avec le même profil sur ordinateur et mobile.");
      }
      const table = (labels, recordRows) => el("table",{class:"crp-ledger"},
        el("thead",null,el("tr",null,labels.map(l=>el("th",{scope:"col"},l)))),
        el("tbody",null,recordRows.map(row=>el("tr",null,row.map((v,i)=>i?el("td",null,v):el("th",{scope:"row"},v))))));
      const engine = audit && el("div",{class:"crp-engine"},
        el("span",{class:"crp-kicker"},t("Settings only","Réglages seuls")),
        el("p",null,el("b",null,audit.score==null?I.checks(...["pass","fail","unknown"].map(s=>audit.checks.filter(c=>c.status===s).length)):I.score+" "+audit.score+"/100")),
        audit.score!=null && el("p",null,I.checks(...["pass","fail","unknown"].map(s=>audit.checks.filter(c=>c.status===s).length))),
        el("p",null,I.coverage+" "+audit.coverage+(fr?" %":"%")));
      const page = el("section",{class:"crp-page crp-impl"},header(L.implTitle),
        el("div",{class:"crp-implhead"},
          el("div",null,el("p",{class:"crp-site"},host),el("h1",null,t("What to change","Corrections prioritaires"))),engine),
        changed.length>0 && el("p",{class:"crp-alert"},t("Restore the saved choice on the next page","Rétablir le choix enregistré à la page suivante")+" · "+where(changed)),
        items.length ? el("ol",{class:"crp-items"},items.map((id,i)=>{
          const keys=perGroup(id);
          const title=(cookieLed(id)||id==="audience")?tags[id]:id.startsWith("google")?describe(id)[1]:describe(id)[0];
          return el("li",{class:"crp-item"},
            el("span",{class:"crp-n"},String(i+1)),
            el("div",null,el("span",{class:"crp-owner"},ownerOf(id)),el("h3",null,title),
              el("p",{class:"crp-proof"},evidence(id,keys)),
              el("p",{class:"crp-fix"},instruction(id,keys)),
              (() => { const sup = support(id,keys); return el("dl",{class:"crp-facts"},
                el("div",{class:"crp-fact-effort"},el("dt",null,t("Effort","Effort")),el("dd",null,EFFORT[id]||EFFORT.other)),
                el("div",{class:"crp-fact-conf"+(sup?" is-"+sup.level:"")},el("dt",null,t("Confidence","Confiance")),el("dd",null,sup?LEVEL[sup.level]+" · "+sup.text:t("Not tested","Non testé"))),
                el("div",{class:"crp-fact-ref"},el("dt",null,t("Evidence","Preuves")),el("dd",null,references(id,keys)+(prefs.evidence&&keys.length?t(" · see evidence appendix"," · voir l’annexe des preuves"):""))),
                el("div",{class:"crp-fact-retest"},el("dt",null,t("Retest","Retester")),el("dd",null,retest(id,keys)))); })(),
              L.doneWhen[id] && el("p",{class:"crp-done"},L.exec.done+L.doneWhen[id])));
        })) : el("p",{class:"crp-empty"},I.none),
        rows.length>0 && el("div",{class:"crp-measures"},
          el("h2",null,t("Cookie changes by device","Cookies modifiés par appareil")),
          table([t("When","Étape"),...DEVICES.map(d=>L.device[d])],rows.map(s=>[stage[s],...DEVICES.map(d=>{
            const k=keyFor(d,s);
            if(!by[k]?.observed) return "—";
            return short(writes(k).map(e=>e.vendor+" · "+L.svc[e.action].toLowerCase()))||t("No change seen","Aucun changement observé");
          })])),
          el("p",{class:"crp-more"},t("Target: zero new or refreshed optional cookies in these steps. Unchanged cookies are excluded.",
            "Objectif : aucune création ni mise à jour de cookie optionnel à ces étapes. Les cookies inchangés sont exclus."))),
        returns.length>0 && el("div",{class:"crp-measures"},
          el("h2",null,t("Choices restored","Choix conservés")+" · "+(verified.length ? restored.length+"/"+verified.length : t("No reading","Non lus"))+(verified.length && verified.length<returns.length ? " · "+(returns.length-verified.length)+t(" unread"," non lus"):"")),
          table([t("After","Après"),...DEVICES.map(d=>L.device[d])],STEPS.filter(s=>s!=="initial").map(s=>[stage[s],...DEVICES.map(d=>stageCell(keyFor(d,s)))])),
          el("p",{class:"crp-more"},t("Same browser, next page or reload. This measures what the banner remembered, independently of tag activity.",
            "Même navigateur, page suivante ou rechargement. La mémorisation du choix est indépendante de l’activité des balises."))),
        conditional.length>0 && el("p",{class:"crp-more"},el("a",{href:CNIL},L.france[2])," · ",el("a",{href:CNIL_FAQ},L.france[3])),
        items.some(id=>id.startsWith("google")||id==="refused") && el("p",{class:"crp-more"},el("a",{href:TAG_ASSISTANT[lang]},L.linkTag)),
        actions.length>items.length && el("p",{class:"crp-more"},I.more(actions.length-items.length)));
      if (!prefs.appendix) return page;
      // ---------- optional technical appendix ----------
      const sig = (o) => (o && typeof o === "object" ? SIGNALS.map((x) => (o[x] === "granted" ? "G" : o[x] === "denied" ? "D" : "·")).join("") : "—");
      const appendix = el("div", { class: "crp-appx" },
        el("h2", null, I.appendix), el("p", { class: "crp-more" }, I.appendixLede + " " + t("G = granted, D = denied, — = command not seen. ", "G = accord, D = refus, — = commande non observée. ") + L.table.google + " : ".slice(lang === "fr" ? 0 : 1) + "analytics_storage, ad_storage, ad_user_data, ad_personalization (G/D)."),
        el("table", null,
          el("thead", null, el("tr", null, [I.journeyCol, I.observedCol, I.recordedCol, I.googleCol, I.writesCol, I.keptCol, I.requestsCol].map((t) => el("th", { scope: "col" }, t)))),
          el("tbody", null, known.map((k) => {
            const r = by[k];
            const w = writes(k).map(e=>e.vendor+" · "+L.svc[e.action].toLowerCase()+(e.writer ? " ("+(e.writer==="First party"?t("site script","script du site"):e.writer)+")":""));
            const pings = unique((r.hits||[]).map(h=>h.gcs).filter(v=>/^G1[01]{2}$/.test(v)));
            return el("tr", null, el("th", { scope: "row" }, label(k)),
              el("td", null, r.observed ? I.yes : I.no),
              el("td", null, recordedLabel(r.recordedChoice) || "—"),
              el("td", { class: "crp-mono" }, sig(r.google?.default) + " → " + sig(r.google?.update)+(pings.length?" · "+pings.join(", "):"")),
              el("td", null, short(unique(w)) || "—"),
              el("td", null, list([...new Set(kept(k).map((e) => e.vendor))].slice(0, 3)) || "—"),
              el("td", null, list(strings(r.requests).map(vname).slice(0, 3)) || "—"));
          }))),
        audit && audit.checks.length > 0 && [el("h2", null, I.checksTitle), el("table", { class: "crp-checks9" },
          el("thead", null, el("tr", null, [I.check, I.weight, "", I.reason].map((t) => el("th", { scope: "col" }, t)))),
          el("tbody", null, audit.checks.map((c) => el("tr", { class: "is-" + c.status }, el("th", { scope: "row" }, c.name), el("td", null, c.weight == null ? "—" : String(c.weight)), el("td", null, I.status[c.status]), el("td", null, c.reason || "—")))))],
        audit && audit.findings.length > 0 && [el("h2", null, I.findingsTitle), el("ul", { class: "crp-findings9" }, audit.findings.map((f) =>
          el("li", null, el("b", null, f.title), f.detail && " · " + f.detail, f.scenario && " · " + (ORDER.includes(f.scenario) ? label(f.scenario) : f.scenario))))],
        audit && I.engineNote && el("p", { class: "crp-more" }, I.engineNote),
        // Six-point checks: the first failed or unknown check per dimension, one line each.
        six && (() => {
          const open = six.dimensions.map((d) => [d, d.checks.find((c) => c.status === "fail") || d.checks.find((c) => c.status === "unknown")]).filter(([, c]) => c);
          return open.length > 0 && [el("h2", null, t("Six-point checks to clear", "Contrôles des six points à lever")), el("ul", { class: "crp-checks11" }, open.map(([d, c]) =>
            el("li", { class: "is-" + c.status }, el("b", null, dimLabel(d)), " · ", el("span", { class: "crp-st" }, I.status[c.status]),
              c.scenario && " · " + (ORDER.includes(c.scenario) ? label(c.scenario) : c.scenario), c.reason && " · " + (lang === "fr" ? frenchChecks.get(c.reason) || "Voir le détail du parcours." : c.reason).slice(0, 110))))];
        })());
      page.append(appendix);
      return page;
    }

    // ---------- optional page 4: evidence appendix ----------
    // Deep runs when the report carries them, else the single run per journey.
    // Facts only: what was seen, how often, how long. No cause is inferred.
    function evidencePage() {
      const E = L.ev;
      const t = (en, french) => lang === "fr" ? french : en;
      const deep = data.deep && typeof data.deep === "object" ? data.deep : null;
      const gcsOf = (a) => strings(a).filter((v) => /^G1[01-]{2}$/.test(v));
      const deepRuns = (Array.isArray(deep?.runs) ? deep.runs : []).filter((r) => r && str(r.scenario, 40)).slice(0, 200).map((r) => ({
        scenario: str(r.scenario, 40) === "mobile-initial" ? "mobile" : str(r.scenario, 40), observed: r.observed === true, reason: str(r.reason, 80),
        requests: strings(r.requests).map(vname), storage: strings(r.storage).map(vname), writes: strings(r.writes).map(vname),
        gcs: gcsOf(r.gcs), recorded: recordedLabel(r.recordedChoice), elapsed: Number.isFinite(r.elapsedMs) && r.elapsedMs >= 0 ? r.elapsedMs : null,
      }));
      const coreRuns = results.map((r) => ({
        scenario: r.scenario, observed: r.observed === true, reason: null,
        requests: strings(r.requests).map(vname), storage: strings(r.storage).map(vname), writes: (r.observations?.lifecycle ?? writes(r.scenario)).filter(e => ["created", "expiry-extended", "renewed"].includes(e.action)).map(e => vname(e.vendor)),
        gcs: gcsOf((Array.isArray(r.hits) ? r.hits : []).map((h) => h?.gcs)), recorded: recordedLabel(r.recordedChoice),
        elapsed: r.observations?.timing?.elapsedMs ?? null,
      }));
      const runs = coreRuns.concat(deepRuns);
      const uniq = (v) => [...new Set(v)];
      const short = (v) => v.slice(0, 2).join(", ") + (v.length > 2 ? " +" + (v.length - 2) : "");
      const secs = (ms) => (ms / 1000).toFixed(1).replace(".", lang === "fr" ? "," : ".") + " s";
      const label = (k) => {
        const key = k.replace(/^mobile-/, "");
        const labels = {idle:t("Wait 15 s","Attente 15 s"),secondary:t("Second page","Deuxième page"),marketing:t("Marketing only","Publicité seule"),preferences:t("Preferences only","Préférences seules"),"accept-restrict":t("Accept then restrict","Accepter puis limiter"),"reject-accept":t("Reject then accept","Refuser puis accepter")};
        return (ORDER.includes(k) ? L.journey[stepOf(k)] : Object.hasOwn(labels,key) ? labels[key] : key) + " · " + L.deviceLow[deviceOf(k)];
      };
      const scenarios = uniq(runs.map((r) => r.scenario)).sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));
      const rowsOut = scenarios.map((k) => {
        const all = runs.filter((r) => r.scenario === k), seen = all.filter((r) => r.observed);
        const sig = (r) => [uniq(r.requests).sort(), uniq(r.writes).sort(), uniq(r.storage).sort(), uniq(r.gcs).sort(), r.recorded || ""].map(String).join("|");
        const tally = new Map();
        seen.forEach((r) => tally.set(sig(r), (tally.get(sig(r)) || 0) + 1));
        const top = Math.max(0, ...tally.values());
        const times = seen.map((r) => r.elapsed).filter((v) => v != null).sort((a, b) => a - b);
        const mid = times.length ? (times.length % 2 ? times[(times.length - 1) / 2] : (times[times.length / 2 - 1] + times[times.length / 2]) / 2) : null;
        return [label(k), seen.length + "/" + all.length,
          seen.length < 2 ? "—" : top === seen.length ? E.same(top, seen.length) : E.varied(top, seen.length),
          short(uniq(seen.flatMap((r) => r.writes))) || "—", short(uniq(seen.flatMap((r) => r.requests))) || "—",
          short(uniq(seen.flatMap((r) => r.gcs))) || "—", short(uniq(seen.map((r) => r.recorded).filter(Boolean))) || "—",
          mid == null ? "—" : secs(mid) + " / " + secs(times.at(-1))];
      });
      const why = (key) => ({ unsupported:t("purpose cannot be isolated","finalité non isolable"),budget:t("time limit","délai atteint"),failed:t("interrupted","interrompu"),unconfirmed:t("choice unreadable","choix illisible"),navigation:t("page unavailable","page indisponible") })[key] || key;
      const missed = uniq(runs.filter((r) => !r.observed && !Object.hasOwn(deep?.skipped ?? {}, r.reason)).map((r) => label(r.scenario) + (r.reason ? " (" + r.reason + ")" : "")));
      const skipped = deep?.skipped && typeof deep.skipped === "object"
        ? Object.entries(deep.skipped).filter(([k, v]) => str(k, 60) && count(v)).slice(0, 8).map(([k, v]) => why(str(k, 60)) + " × " + v) : [];
      return el("section", { class: "crp-page crp-evidence" }, header(E.title),
        el("div", { class: "crp-implhead" }, el("div", null, el("p", { class: "crp-site" }, host), el("h1", null, E.h1))),
        el("p", { class: "crp-lede" }, E.lede + " " + (deepRuns.length ? E.deep(runs.length) : E.single)),
        el("div", { class: "crp-appx crp-evid" },
          el("table", null,
            el("thead", null, el("tr", null, E.cols.map((c) => el("th", { scope: "col" }, c)))),
            el("tbody", null, rowsOut.map((row) => el("tr", null, row.map((v, i) => (i ? el("td", { class: i === 5 ? "crp-mono" : null }, v) : el("th", { scope: "row" }, v))))))),
          missed.length > 0 && el("p", { class: "crp-more" }, E.missed + missed.slice(0, 10).join(" · ")),
          skipped.length > 0 && el("p", { class: "crp-more" }, E.skipped + skipped.join(" · ")),
          el("h2", null, E.sources),
          el("ul", { class: "crp-sources" },
            el("li", null, E.srcRun(host, date)),
            el("li", null, E.srcNames),
            el("li", null, E.srcGcs),
            el("li", null, el("a", { href: GOOGLE[lang] }, L.linkGoogle), " · ", el("a", { href: TAG_ASSISTANT[lang] }, L.linkTag), " · ",
              el("a", { href: CNIL }, L.france[2]), " · ", el("a", { href: COMMUNITY }, L.linkCommunity)))));
    }
  }

  window.renderCheckerPrint = render;
})();
