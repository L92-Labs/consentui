// ConsentUI Inspector print brief: one A4 page for marketers, appended to
// #scan-results after the live report renders. Print-only (hidden on screen).
// Reads the rendered score from the live report so both always agree; the full
// evidence stays in the on-screen report. No network, no inline styles, every
// string goes through textContent.
// Options beside "Save as PDF": report language (English default, French) and an
// optional second A4 page for implementers (evidence, fix, owner, retest, links),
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
  const MAX_ACTIONS = 3, MAX_SERVICES = 4, MAX_IMPL = 3, MAX_EVIDENCE = 2;
  const CNIL = "https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience";
  const CNIL_FAQ = "https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/FAQ";
  const GOOGLE = { en: "https://support.google.com/google-ads/answer/13802165?hl=en", fr: "https://support.google.com/google-ads/answer/13802165?hl=fr" };
  const TAG_ASSISTANT = { en: "https://developers.google.com/tag-platform/security/guides/consent-debugging", fr: "https://developers.google.com/tag-platform/security/guides/consent-debugging?hl=fr" };
  const COMMUNITY = "https://www.simoahava.com/analytics/consent-mode-v2-google-tags/";
  const DEVTOOLS = "https://developer.chrome.com/docs/devtools/application/cookies";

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
      cookieEarly: (ads, proof) => [ads ? "Ad cookies appeared before visitors chose" : "Analytics or replay cookies appeared before a choice", "Delay optional cookies until visitors agree", proof + " Have the web team retest a fresh visit before clicking anything."],
      cookiePartial: (proof) => ["Other cookies changed with analytics only", "Separate analytics from ads and replay", proof + " Retest with analytics on and all other optional purposes off."],
      cookieRefused: (when, proof) => ["Cookies changed " + when, "Stop optional cookie updates when visitors say no", proof + " Retest refusal and withdrawal. Optional cookies should stay off."],
      kind: { marketing: "Marketing storage match", replay: "Session replay storage", other: "Storage" },
      refusal: { withdraw: "withdrawal", reject: "refusal" },
      google: (o) => [o.updated ? "Google consent allows " + o.names + " " + o.when : "A Google request indicated " + o.names + " permission " + o.when,
        o.first ? "Check that Google tags wait for the visitor’s choice" : "Check the order of Google consent updates",
        o.updated
          ? o.lead + ", the Google consent setting granted " + o.names + ". Ask whoever manages your Google tags to keep it denied until the visitor agrees."
          : o.lead + ", a Google request indicated " + o.names + " permission. " + (o.first ? "Ask whoever manages your Google tags to check what sets it." : "It may have been sent before the choice was saved, so ask whoever manages your Google tags to check the timing.")],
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
      trace: "Trace the cookie change back to the tag that caused it",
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
      sample: "Synthetic sample", brief: "Consent brief · ", implTitle: "Implementation page · ",
      score: { saved: "Choices saved correctly", technical: "Technical score", journeys: "Journeys completed", conditional: (n) => n + " audience-only " + (n === 1 ? "case" : "cases") + " excluded pending evidence.", savedNote: "Counts only choices we could read back. Aim for all.", coverageOnly: "Test coverage only. No reliable score for the saved settings.", cookies: "Cookie changes: ", observed: "Observed · no penalty" },
      start: "Start with these", next: "Next step",
      more: (n, impl) => "+" + n + " more " + (n === 1 ? "item" : "items") + " with evidence and fixes " + (impl ? "on the implementation page." : "in the online report."),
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
        lede: "For the people who change the site. Each item lists what this run observed, what to change, who owns it and how to confirm the fix. It reports observations, not a legal assessment.",
        engine: "Audit engine", score: "Score", notScored: "Not scored", coverage: "Coverage", google: "Google consent", checks: (p, f, u) => p + " passed · " + f + " failed · " + u + " unknown",
        none: "No change was flagged in the journeys tested. Retest after any change to tags or the banner.",
        evidence: "Evidence", fix: "Fix", owner: "Owner", retest: "Retest passes when", links: "Links", more: (n) => "+" + n + " more in the online report.",
        notObserved: "journey not observed", written: { created: "cookie created", renewed: "cookie refreshed" }, retained: "cookie kept unchanged (not a new write)",
        storage: "storage present", requests: "requests", granted: "Google consent granted", recorded: "site recorded",
        writesNote: "Created or refreshed means the browser wrote a cookie during this step. Kept means it was already there and did not change; that alone does not show new tracking.",
        owners: { audience: "Analytics lead with the privacy contact", web: "Web team (tag setup)", google: "Whoever manages your Google tags", fields: "Tag owner", manual: "QA or web team, by hand" },
        retests: {
          audience: "After Reject and after withdrawal, on desktop and phone, only tools with a documented exemption still measure, and none of them shares data with third parties.",
          early: "On a fresh visit before any click, no optional cookie is created or refreshed and no optional storage is present.",
          refused: "After Reject and after withdrawal, no optional cookie is created or refreshed. Any kept cookie is either removed or confirmed as unused.",
          partial: "With analytics only, analytics may run. Advertising and replay cookies are neither created nor refreshed, and ad signals stay denied.",
          attempt: "Requests outside the visitor’s choice stop, or carry no identifier.",
          googleOff: "Before a choice and after refusal or withdrawal, Tag Assistant shows all four Google consent signals as denied.",
          "google-default": "Tag Assistant shows the consent default before the first Google tag fires.",
          "google-accept": "After Accept, Tag Assistant shows a consent update granting the accepted signals.",
          "google-verify": "Tag Assistant shows a starting consent state with optional signals denied.",
          fields: "The flagged fields hold no email, user ID or other identifier.",
          manual: "Each untested choice has been run by hand on desktop and phone, with the result written down.",
          other: "The flagged journeys show no activity outside the visitor’s choice.",
        },
        linkCnil: "CNIL audience measurement guidance", linkFaq: "CNIL cookie FAQ", linkDevtools: "Inspect cookies in Chrome DevTools",
        keptTitle: "Cookies kept, not written again", appendix: "Technical appendix", appendixLede: "Raw values from this run, for the web team.",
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
      cookieEarly: (ads, proof) => [ads ? "Des cookies publicitaires sont apparus avant le choix des visiteurs" : "Des cookies de statistiques ou d’enregistrement sont apparus avant tout choix", "Retarder les cookies optionnels jusqu’à l’accord des visiteurs", proof + " Demandez à l’équipe web de retester une visite neuve, sans rien cliquer."],
      cookiePartial: (proof) => ["D’autres cookies ont changé avec les statistiques seules", "Séparer les statistiques de la publicité et de l’enregistrement", proof + " Retestez avec les statistiques activées et toutes les autres finalités optionnelles désactivées."],
      cookieRefused: (when, proof) => ["Des cookies ont changé " + when, "Stopper les mises à jour de cookies optionnels quand les visiteurs refusent", proof + " Retestez le refus et le retrait : les cookies optionnels doivent rester désactivés."],
      kind: { marketing: "Stockage publicitaire probable", replay: "Stockage d’enregistrement de session", other: "Stockage" },
      refusal: { withdraw: "le retrait", reject: "le refus" },
      google: (o) => [o.updated ? "Le consentement Google autorise " + o.names + " " + o.when : "Une requête Google indiquait une autorisation pour " + o.names + " " + o.when,
        o.first ? "Vérifier que les balises Google attendent le choix du visiteur" : "Vérifier l’ordre des mises à jour du consentement Google",
        o.updated
          ? o.lead + ", le paramètre de consentement Google a accordé " + o.names + ". Demandez à la personne qui gère vos balises Google de le laisser refusé jusqu’à l’accord du visiteur."
          : o.lead + ", une requête Google indiquait une autorisation pour " + o.names + ". " + (o.first ? "Demandez à la personne qui gère vos balises Google de vérifier ce qui la définit." : "Elle a pu partir avant l’enregistrement du choix : demandez à la personne qui gère vos balises Google de vérifier la chronologie.")],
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
      trace: "Remonter de la modification du cookie à la balise qui l’a provoquée",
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
      sample: "Exemple synthétique", brief: "Synthèse consentement · ", implTitle: "Page de mise en œuvre · ",
      score: { saved: "Choix bien enregistrés", technical: "Score technique", journeys: "Parcours terminés", conditional: (n) => n + (n === 1 ? " cas « mesure d’audience seule » exclu" : " cas « mesure d’audience seule » exclus") + " en attente d’éléments.", savedNote: "Ne compte que les choix relus. Visez la totalité.", coverageOnly: "Couverture des tests seulement. Pas de score fiable pour les réglages enregistrés.", cookies: "Changements de cookies : ", observed: "Observé · sans pénalité" },
      start: "Commencer par ceci", next: "Prochaine étape",
      more: (n, impl) => "+" + n + (n === 1 ? " autre point" : " autres points") + " avec éléments et corrections " + (impl ? "sur la page de mise en œuvre." : "dans le rapport en ligne."),
      table: { title: "Effet de chaque choix", visitor: "Visiteur", google: "Signaux Google", recorded: "Enregistré par le site", differ: "Appareils divergents", note: "Les contrôles de cookies couvrent l’arrivée, le refus, le retrait et les statistiques seules. « Conservé » : un cookie est resté inchangé. « Écart » : les éléments contredisent le choix." },
      services: { title: "Services observés", none: "Aucun outil de statistiques, de publicité ou d’enregistrement reconnu.", more: (n) => "+" + n + " autres dans le rapport en ligne.", assets: "Contenus, gestionnaires de balises", unclear: "Finalité incertaine", unknown: "Non reconnus", unknownText: (n) => n + (n === 1 ? " cookie ou serveur externe, compté" : " cookies ou serveurs externes, comptés") + ", non nommé" + (n === 1 ? "" : "s") },
      limits: {
        title: "Limites. ", gaps: (g) => "Non vérifié : " + g + ".", skipped: (n) => n + (n === 1 ? " requête non rejouée" : " requêtes non rejouées") + " (envois de formulaires, beacons).",
        visits: (p) => "Visites neuves" + p + " depuis un seul lieu.", gpc: ", signal de confidentialité activé",
        ping: "Google peut compter des événements sans cookie de statistiques. Un ping refusé ne démontre pas l’anonymat.",
        names: "Les noms de cookies suggèrent un service. Ils ne prouvent pas qui a reçu les données. Examen technique uniquement.",
      },
      refs: "Références · ", sampleRef: "Exemple synthétique · ", linkGoogle: "Fonctionnement du consentement Google", linkTag: "Vérifier dans Tag Assistant", linkCommunity: "Correspondance des codes (communauté)",
      france: ["France · Quand la mesure peut-elle rester active ? ", "Une mesure limitée peut être exemptée si elle sert à l’éditeur seul, produit des statistiques anonymes et n’implique ni suivi entre sites, ni croisement de données, ni partage de données non anonymisées avec des tiers. Pour des données personnelles traitées sur la base de l’intérêt légitime, offrez un moyen simple de s’y opposer. ", "Recommandations et auto-évaluation de la CNIL", "FAQ de la CNIL, §10"],
      impl: {
        lede: "Pour les personnes qui modifient le site. Chaque point indique ce que ce passage a observé, ce qu’il faut changer, qui s’en charge et comment confirmer la correction. Il s’agit d’observations, pas d’une analyse juridique.",
        engine: "Moteur d’audit", score: "Score", notScored: "Non noté", coverage: "Couverture", google: "Consentement Google", checks: (p, f, u) => p + (p > 1 ? " réussis" : " réussi") + " · " + f + " en échec · " + u + (u > 1 ? " inconnus" : " inconnu"),
        none: "Aucune modification n’a été signalée dans les parcours testés. Retestez après tout changement de balises ou de bannière.",
        evidence: "Éléments", fix: "Correction", owner: "Responsable", retest: "Le retest est réussi si", links: "Liens", more: (n) => "+" + n + " autres dans le rapport en ligne.",
        notObserved: "parcours non observé", written: { created: "cookie créé", renewed: "cookie rafraîchi" }, retained: "cookie conservé inchangé (pas une nouvelle écriture)",
        storage: "stockage présent", requests: "requêtes", granted: "consentement Google accordé", recorded: "enregistré par le site",
        writesNote: "« Créé » ou « rafraîchi » : le navigateur a écrit un cookie pendant cette étape. « Conservé » : il existait déjà et n’a pas changé ; cela seul ne montre pas de nouveau suivi.",
        owners: { audience: "Responsable analytics, avec le référent données personnelles", web: "Équipe web (intégration des balises)", google: "Personne qui gère vos balises Google", fields: "Responsable des balises", manual: "Recette ou équipe web, à la main" },
        retests: {
          audience: "Après « Refuser » et après le retrait, sur ordinateur et sur mobile, seuls des outils dont l’exemption est documentée mesurent encore, et aucun ne partage de données avec des tiers.",
          early: "Lors d’une visite neuve, avant tout clic, aucun cookie optionnel n’est créé ni rafraîchi et aucun stockage optionnel n’est présent.",
          refused: "Après « Refuser » et après le retrait, aucun cookie optionnel n’est créé ni rafraîchi. Tout cookie conservé est supprimé ou confirmé comme inutilisé.",
          partial: "Avec les statistiques seules, les statistiques peuvent fonctionner. Les cookies de publicité et d’enregistrement ne sont ni créés ni rafraîchis, et les signaux publicitaires restent refusés.",
          attempt: "Les requêtes hors du choix du visiteur cessent ou ne transmettent aucun identifiant.",
          googleOff: "Avant tout choix et après refus ou retrait, Tag Assistant affiche les quatre signaux de consentement Google comme refusés.",
          "google-default": "Tag Assistant affiche le consentement par défaut avant le déclenchement de la première balise Google.",
          "google-accept": "Après « Accepter », Tag Assistant affiche une mise à jour du consentement accordant les signaux acceptés.",
          "google-verify": "Tag Assistant affiche un état de consentement initial avec les signaux optionnels refusés.",
          fields: "Les champs signalés ne contiennent ni e-mail, ni identifiant utilisateur, ni autre identifiant.",
          manual: "Chaque choix non testé a été rejoué à la main sur ordinateur et sur mobile, avec le résultat noté.",
          other: "Les parcours signalés ne montrent aucune activité hors du choix du visiteur.",
        },
        linkCnil: "Recommandations CNIL sur la mesure d’audience", linkFaq: "FAQ cookies de la CNIL", linkDevtools: "Inspecter les cookies dans Chrome DevTools",
        keptTitle: "Cookies conservés, non réécrits", appendix: "Annexe technique", appendixLede: "Valeurs brutes de ce passage, pour l’équipe web.",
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

  const prefs = { lang: "en", implementation: false, appendix: false };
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
      box = el("span", { class: "crp-controls", role: "group", "aria-label": "PDF options" },
        el("label", { class: "crp-ctl", for: "scan-print-lang" }, "Report language", lang),
        el("label", { class: "crp-ctl", for: "scan-print-impl" }, impl, "Implementation page"),
        el("label", { class: "crp-ctl", for: "scan-print-appendix" }, appx, "Technical appendix"));
      const update = () => {
        prefs.lang = lang.value === "fr" ? "fr" : "en";
        prefs.implementation = impl.checked;
        prefs.appendix = impl.checked && appx.checked;
        if (last) render({ ...last, lang: undefined, implementation: undefined, appendix: undefined });
      };
      for (const c of [lang, impl, appx]) c.addEventListener("change", update);
      pdf.after(box);
    }
    box.querySelector("#scan-print-lang").value = prefs.lang;
    box.querySelector("#scan-print-impl").checked = prefs.implementation;
    const appx = box.querySelector("#scan-print-appendix");
    appx.checked = prefs.appendix;
    appx.disabled = !prefs.implementation;
  }

  function render(args) {
    const { root, data, sample, ai } = args || {};
    let { recs } = args || {};
    if (!root || !data || typeof data !== "object") return;
    if (args.lang === "en" || args.lang === "fr") prefs.lang = args.lang;
    if (typeof args.implementation === "boolean") prefs.implementation = args.implementation;
    if (typeof args.appendix === "boolean") prefs.appendix = args.appendix;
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
    const shown = actions.slice(0, MAX_ACTIONS);
    const cookieLed = (id) => ["early", "refused", "partial"].includes(id) && [...groups.get(id).keys].some(k => writes(k).length);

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
    const score = el("div", { class: "crp-score" + (!saved && total == null ? " is-none" : "") },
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

    const impl = prefs.implementation;
    const todo = shown.length ? el("div", { class: "crp-sec" },
      el("h2", null, issues.length ? L.start : L.next),
      el("ol", { class: "crp-actions" }, shown.map((id, i) => {
        const g = groups.get(id);
        const [, action, seen] = describe(id);
        return el("li", { class: "crp-action" + (id === "manual" ? " is-manual" : "") },
          el("span", { class: "crp-n" }, String(i + 1)),
          el("div", null,
            el("h3", null, action),
            el("p", null, seen),
            !cookieLed(id) && where([...g.keys]) && el("p", { class: "crp-where" }, where([...g.keys]))));
      })),
      actions.length > shown.length && el("p", { class: "crp-more" }, L.more(actions.length - shown.length, false) + (impl ? lang === "fr" ? " Retrouvez les trois priorités sur la page de mise en œuvre." : "See the top three priorities on the implementation page." : "")))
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
    const services = el("div", { class: "crp-sec crp-services" },
      el("h2", null, L.services.title),
      tracking.length ? el("ul", { class: "crp-svc" }, tracking.slice(0, MAX_SERVICES).map(({ n, notes, bad }) =>
        el("li", { class: bad ? "is-bad" : notes.length ? "is-neutral" : "is-ok" },
          el("b", null, n), el("span", { class: "crp-purpose" }, L.purpose[purposeOf[n]] || L.purpose.review),
          el("span", { class: "crp-when" }, notes.length ? notes.join(" · ") : L.svc.allowed))))
        : el("p", { class: "crp-empty" }, L.services.none),
      tracking.length > MAX_SERVICES && el("p", { class: "crp-more" }, L.services.more(tracking.length - MAX_SERVICES)),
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

    const article = el("article", { class: "crp", id: "scan-print", "aria-hidden": "true", "data-tone": tone, lang, "data-pages": impl ? "2" : "1" },
      el("section", { class: "crp-page crp-brief" }, head, hero, france, todo, el("div", { class: "crp-grid" }, journeys, services), foot));
    if (impl) article.append(implementation());
    root.append(article);

    // ---------- page 2: implementation ----------
    function implementation() {
      const I = L.impl;
      const audit = audit9(data,lang);
      const label = (k) => L.journey[stepOf(k)] + " · " + L.deviceLow[deviceOf(k)];
      const granted = (k) => SIGNALS.filter((x) => by[k]?.google?.update?.[x] === "granted" || (by[k]?.google?.update?.[x] == null && by[k]?.google?.default?.[x] === "granted"));
      // Facts only: what the browser held, wrote, sent or recorded in this step.
      function evidence(id, k) {
        const row = by[k];
        if (!row || !row.observed) return label(k) + " · " + I.notObserved;
        const facts = [];
        for (const a of ["created", "renewed"]) {
          const v = [...new Set(writes(k).filter((e) => e.action === a).map((e) => e.vendor))];
          if (v.length) facts.push(I.written[a] + " : ".slice(lang === "fr" ? 0 : 1) + list(v.slice(0, 3)));
        }
        const keptV = [...new Set(kept(k).map((e) => e.vendor))];
        if (keptV.length) facts.push(I.retained + " : ".slice(lang === "fr" ? 0 : 1) + list(keptV.slice(0, 3)));
        const store = strings(row.storage).map(vname).filter((n) => classOf(n) === "tracking" && outside(n, k));
        if (!facts.length && store.length && id !== "attempt") facts.push(I.storage + " : ".slice(lang === "fr" ? 0 : 1) + list(store.slice(0, 3)));
        const req = strings(row.requests).map(vname).filter((n) => classOf(n) === "tracking" && outside(n, k));
        if (["attempt", "early", "refused", "partial"].includes(id) && req.length) facts.push(I.requests + " : ".slice(lang === "fr" ? 0 : 1) + list(req.slice(0, 3)));
        if (id.startsWith("google") && granted(k).length) facts.push(I.granted + " : ".slice(lang === "fr" ? 0 : 1) + list(granted(k).map((x) => L.signalName[x])));
        const rec = recordedLabel(row.recordedChoice);
        if (rec && (id === "audience" || !facts.length)) facts.push(I.recorded + " : ".slice(lang === "fr" ? 0 : 1) + rec);
        return label(k) + (facts.length ? " · " + facts.join(" · ") : "");
      }
      const ownerOf = (id) => id === "audience" ? I.owners.audience : id.startsWith("google") ? I.owners.google : id === "fields" ? I.owners.fields : id === "manual" ? I.owners.manual : I.owners.web;
      const retestOf = (id) => I.retests[["google-refused", "google-first"].includes(id) ? "googleOff" : id] || I.retests.other;
      const linksOf = (id) => id === "audience" ? [[CNIL, I.linkCnil], [CNIL_FAQ, I.linkFaq]]
        : id.startsWith("google") ? [[TAG_ASSISTANT[lang], L.linkTag], [GOOGLE[lang], L.linkGoogle]]
        : ["early", "refused", "partial", "attempt", "other"].includes(id) ? [[DEVTOOLS, I.linkDevtools], [CNIL_FAQ, I.linkFaq]] : [];
      const items = actions.slice(0, MAX_IMPL);
      const sep = lang === "fr" ? " : " : ": ";
      // Kept cookies are reported, never counted as a new write or an issue.
      const keptOnly = ORDER.filter((k) => kept(k).length && !items.some((id) => shownKeys(id).includes(k)));
      function shownKeys(id) {
        const g=groups.get(id);
        return [...new Set([...priority.filter(k=>g.keys.has(k)), ...ORDER.filter(k=>g.keys.has(k))])].slice(0,MAX_EVIDENCE);
      }
      const engine = audit && el("div", { class: "crp-engine" },
        el("span", { class: "crp-kicker" }, I.engine),
        el("p", null,
          el("b", null, I.score + " "), audit.score == null ? I.notScored : audit.score + "/100",
          audit.coverage != null && [" · ", el("b", null, I.coverage + " "), audit.coverage + " %".slice(lang === "fr" ? 0 : 1)],
          audit.google != null && [" · ", el("b", null, I.google + " "), audit.google + "/100"],
          audit.checks.length > 0 && " · " + I.checks(...["pass", "fail", "unknown"].map((s) => audit.checks.filter((c) => c.status === s).length))));
      const page = el("section", { class: "crp-page crp-impl" }, header(L.implTitle),
        el("div", { class: "crp-implhead" },
          el("div", null, el("p", { class: "crp-site" }, host), el("h1", null, headline), el("p", { class: "crp-lede" }, I.lede)),
          engine),
        items.length ? el("ol", { class: "crp-items" }, items.map((id, i) => {
          const g = groups.get(id);
          const [title, action, seen] = describe(id);
          const keys = [...new Set([...priority.filter((k) => g.keys.has(k)), ...ORDER.filter((k) => g.keys.has(k))])];
          const ev = shownKeys(id).map((k) => evidence(id, k));
          if (keys.length > MAX_EVIDENCE) ev.push("+" + (keys.length - MAX_EVIDENCE));
          const links = linksOf(id);
          return el("li", { class: "crp-item" + (id === "manual" ? " is-manual" : "") },
            el("span", { class: "crp-n" }, String(i + 1)),
            el("div", null,
              el("h3", null, title),
              el("dl", { class: "crp-facts" },
                el("div", null, el("dt", null, I.evidence), el("dd", null, ev.length ? el("ul", null, ev.map((t) => el("li", null, t))) : where([...g.keys]) || "—")),
                el("div", null, el("dt", null, I.fix), el("dd", null, el("b", null, action + ". "), seen)),
                el("div", null, el("dt", null, I.owner), el("dd", null, ownerOf(id))),
                el("div", null, el("dt", null, I.retest), el("dd", null, retestOf(id))),
                links.length > 0 && el("div", null, el("dt", null, I.links), el("dd", null, links.map(([href, t], j) => [j ? " · " : "", el("a", { href }, t)]))))));
        })) : el("p", { class: "crp-empty crp-none" }, I.none),
        actions.length > items.length && el("p", { class: "crp-more" }, I.more(actions.length - items.length)),
        keptOnly.length > 0 && el("div", { class: "crp-kept" }, el("h2", null, I.keptTitle),
          el("ul", null, keptOnly.slice(0, 4).map((k) => el("li", null, label(k) + " · " + I.retained + sep + list([...new Set(kept(k).map((e) => e.vendor))].slice(0, 3))))),
          keptOnly.length > 4 && el("p", { class: "crp-more" }, "+" + (keptOnly.length - 4))),
        Object.keys(by).some((k) => writes(k).length || kept(k).length) && el("p", { class: "crp-more crp-writes" }, I.writesNote),
        conditional.length > 0 && france.cloneNode(true));
      if (!prefs.appendix) return page;
      // ---------- optional technical appendix ----------
      const sig = (o) => (o && typeof o === "object" ? SIGNALS.map((x) => (o[x] === "granted" ? "G" : o[x] === "denied" ? "D" : "·")).join("") : "—");
      const appendix = el("div", { class: "crp-appx" },
        el("h2", null, I.appendix), el("p", { class: "crp-more" }, I.appendixLede + " " + L.table.google + " : ".slice(lang === "fr" ? 0 : 1) + "analytics_storage, ad_storage, ad_user_data, ad_personalization (G/D)."),
        el("table", null,
          el("thead", null, el("tr", null, [I.journeyCol, I.observedCol, I.recordedCol, I.googleCol, I.writesCol, I.keptCol, I.requestsCol].map((t) => el("th", { scope: "col" }, t)))),
          el("tbody", null, known.map((k) => {
            const r = by[k];
            const w = writes(k).map((e) => e.vendor + " (" + (e.action === "created" ? I.written.created : I.written.renewed).split(" ").at(-1) + ")");
            return el("tr", null, el("th", { scope: "row" }, label(k)),
              el("td", null, r.observed ? I.yes : I.no),
              el("td", null, recordedLabel(r.recordedChoice) || "—"),
              el("td", { class: "crp-mono" }, sig(r.google?.default) + " → " + sig(r.google?.update)),
              el("td", null, list([...new Set(w)].slice(0, 3)) || "—"),
              el("td", null, list([...new Set(kept(k).map((e) => e.vendor))].slice(0, 3)) || "—"),
              el("td", null, list(strings(r.requests).map(vname).slice(0, 3)) || "—"));
          }))),
        audit && audit.checks.length > 0 && [el("h2", null, I.checksTitle), el("table", { class: "crp-checks9" },
          el("thead", null, el("tr", null, [I.check, I.weight, "", I.reason].map((t) => el("th", { scope: "col" }, t)))),
          el("tbody", null, audit.checks.map((c) => el("tr", { class: "is-" + c.status }, el("th", { scope: "row" }, c.name), el("td", null, c.weight == null ? "—" : String(c.weight)), el("td", null, I.status[c.status]), el("td", null, c.reason || "—")))))],
        audit && audit.findings.length > 0 && [el("h2", null, I.findingsTitle), el("ul", { class: "crp-findings9" }, audit.findings.map((f) =>
          el("li", null, el("b", null, f.title), f.detail && " · " + f.detail, f.scenario && " · " + (ORDER.includes(f.scenario) ? label(f.scenario) : f.scenario))))],
        audit && I.engineNote && el("p", { class: "crp-more" }, I.engineNote));
      page.append(appendix);
      return page;
    }
  }

  window.renderCheckerPrint = render;
})();
