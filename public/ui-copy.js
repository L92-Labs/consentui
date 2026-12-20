// French copy for dashboard surfaces outside the shell dictionary in
// dashboard.js: editor, overview, decisions, onboarding and agency panels.
// English stays the source text in markup and modules; this layer swaps exact
// phrases (text nodes and aria-label/title/placeholder) when the UI language
// is French and restores the English original when switching back. Dynamic
// renders are covered by a MutationObserver. Only whole, known phrases are replaced. [translate="no"], code,
// pre and form values are skipped.
export const fr = {
  // Overview
  "Not set up": "Non configuré",
  "Needs review": "À vérifier",
  Unavailable: "Indisponible",
  "Daily decisions, last 30 UTC days. Use arrow keys to read each day.":
    "Décisions quotidiennes, 30 derniers jours UTC. Utilisez les flèches pour lire chaque jour.",
  "Show 30 days": "Afficher 30 jours",
  "All decisions": "Toutes les décisions",
  "Opted in to at least one purpose": "Accord pour au moins une finalité",
  "Refused all optional purposes": "Refus de toutes les finalités facultatives",
  "No decisions yet": "Aucune décision pour l’instant",
  "No decisions": "Aucune décision",
  "All sites": "Tous les sites",
  "Filter by site": "Filtrer par site",
  Staging: "Préproduction",
  Production: "Production",
  "Illustrative data.": "Données d’illustration.",
  "These sample numbers are generated in this tab to show the layout. They are not visitor records.":
    "Ces chiffres d’exemple sont générés dans cet onglet pour montrer la mise en page. Ce ne sont pas des preuves de visiteurs.",
  "No sites yet": "Aucun site pour l’instant",
  "Create a project to publish a notice and see its decisions here.":
    "Créez un projet pour publier un bandeau et voir ses décisions ici.",
  "Sites will appear here when your team publishes a notice.":
    "Les sites apparaîtront ici quand votre équipe publiera un bandeau.",
  "Create a project": "Créer un projet",
  "Open monitoring": "Ouvrir la surveillance",
  "Browser scans are not part of the sample": "Les analyses navigateur ne font pas partie de l’exemple",
  "No open issues in the latest browser scans": "Aucun problème ouvert dans les dernières analyses navigateur",
  "No browser scans yet": "Aucune analyse navigateur pour l’instant",
  "Sign in to a workspace to scan your own sites.":
    "Connectez-vous à un espace pour analyser vos propres sites.",
  "Every site's current revision passed its latest scan.":
    "La version actuelle de chaque site a réussi sa dernière analyse.",
  "Consent decisions": "Décisions de consentement",
  "Last 30 UTC days": "30 derniers jours UTC",
  "Decision breakdown": "Répartition des décisions",
  "Counts saved decisions on current revisions, including repeat submissions. Not unique visitors.":
    "Compte les décisions enregistrées sur les versions actuelles, soumissions répétées comprises. Pas des visiteurs uniques.",
  "Current notice, 30-day volume and opt-in share":
    "Bandeau actuel, volume sur 30 jours et part d’accord",
  Decisions: "Décisions",
  "Opt-in share": "Part d’accord",
  "Latest scan": "Dernière analyse",
  "No saved decisions in the last 30 days.": "Aucune décision enregistrée ces 30 derniers jours.",
  "Markets and analytics": "Marchés et statistiques",
  "Workspace usage and handoff": "Utilisation de l’espace et passation",
  "Client workspaces and branded reports": "Espaces clients et rapports à votre marque",
  "Team and account settings": "Équipe et paramètres du compte",
  "New project": "Nouveau projet",
  "Manage billing ↗": "Gérer la facturation ↗",
  // Decisions view
  "Saved decisions per UTC day on each site’s current notice revision, including repeat submissions. Counts are not unique visitors.":
    "Décisions enregistrées par jour UTC sur la version actuelle du bandeau de chaque site, soumissions répétées comprises. Ce ne sont pas des visiteurs uniques.",
  // Onboarding and access
  "Sign in with a passkey": "Se connecter avec une passkey",
  "Save your recovery key": "Enregistrez votre clé de récupération",
  "Keep this private in your password manager. It gives full access. You’ll need it if you change devices or this dashboard moves to a new domain.":
    "Gardez-la privée dans votre gestionnaire de mots de passe. Elle donne un accès complet. Elle vous servira si vous changez d’appareil ou si ce tableau de bord change de domaine.",
  "Recovery key": "Clé de récupération",
  "Sign in with the devices you trust": "Connectez-vous avec les appareils de confiance",
  "Add a backup passkey on a second device. Your recovery key still works if you remove every passkey.":
    "Ajoutez une passkey de secours sur un second appareil. Votre clé de récupération reste valable si vous supprimez toutes les passkeys.",
  "Add passkey": "Ajouter une passkey",
  "Revoke all passkeys": "Révoquer toutes les passkeys",
  "How passkeys work": "Fonctionnement des passkeys",
  // Rail and editor
  Sites: "Sites",
  "Filter sites": "Filtrer les sites",
  Close: "Fermer",
  "Find a project": "Trouver un projet",
  "Select projects to file together. Stars and folders stay in this browser.":
    "Sélectionnez des projets à classer ensemble. Favoris et dossiers restent dans ce navigateur.",
  "Move selected": "Déplacer la sélection",
  "Optional purposes": "Finalités facultatives",
  "Off until opt-in. Drag or use ↑ to reorder.":
    "Désactivées jusqu’à l’accord. Glissez ou utilisez ↑ pour réordonner.",
  "Appearance & layout": "Apparence et mise en page",
  "Action color, corners, type and logo": "Couleur d’action, angles, typographie et logo",
  Appearance: "Apparence",
  Auto: "Auto",
  Light: "Clair",
  Dark: "Sombre",
  "Language & regions": "Langue et régions",
  "Market rules, local wording and test regions": "Règles par marché, textes locaux et régions de test",
  "Guided setup": "Configuration guidée",
  "Starting design": "Design de départ",
  "Prepare from domain": "Préparer depuis le domaine",
  "Drafts and previous versions": "Brouillons et versions précédentes",
  "Save privately, compare and restore": "Enregistrez en privé, comparez et restaurez",
  "Setup guide": "Guide d’installation",
  Installation: "Installation",
  Monitoring: "Surveillance",
  "Browser checks": "Contrôles navigateur",
  "Set up automated audits": "Configurer des audits automatiques",
  "Run the scanner from your own CI": "Lancez l’analyse depuis votre propre CI",
  "Consent records": "Preuves de consentement",
  "Default notice. All optional services require opt-in.":
    "Bandeau par défaut. Tous les services facultatifs exigent un accord.",
  "Whole market": "Tout le marché",
  "Check the regional rules JSON.": "Vérifiez le JSON des règles régionales.",
  "Coverage by region": "Couverture par région",
  "Fix regional rules to view coverage.": "Corrigez les règles régionales pour voir la couverture.",
  "Regional override": "Règle régionale",
  "Default notice": "Bandeau par défaut",
  "Select purposes first.": "Sélectionnez d’abord des finalités.",
  "Choose a market.": "Choisissez un marché.",
  "Use an HTTPS privacy URL.": "Utilisez une URL de confidentialité en HTTPS.",
  Pass: "Réussi",
  "Choose a darker color for white text": "Choisissez une couleur plus foncée pour le texte blanc",
  "Fix the design warnings first.": "Corrigez d’abord les alertes de design.",
  // Agency
  "Agency name": "Nom de l’agence",
  "All folders": "Tous les dossiers",
  "All scans passed": "Toutes les analyses réussies",
  "All sites in this workspace": "Tous les sites de cet espace",
  "Brand color": "Couleur de marque",
  "Brand kits and templates": "Kits de marque et modèles",
  "Brand name": "Nom de marque",
  "Bulk drafts": "Brouillons en masse",
  "Cancel delivery": "Annuler l’envoi",
  "Choose a template": "Choisir un modèle",
  "Client folders": "Dossiers clients",
  "Client label": "Libellé client",
  "Client moved.": "Client déplacé.",
  "Client name": "Nom du client",
  "Client portal and invitations": "Portail client et invitations",
  "Client site": "Site client",
  "Client workspace": "Espace client",
  "Client workspaces unavailable.": "Espaces clients indisponibles.",
  "Connect a client workspace": "Connecter un espace client",
  Connected: "Connecté",
  "Create and email link": "Créer et envoyer le lien",
  "Create drafts": "Créer les brouillons",
  "Create folder": "Créer le dossier",
  "Create private link": "Créer un lien privé",
  "Create report": "Créer le rapport",
  "Delete template": "Supprimer le modèle",
  "Domain removed.": "Domaine supprimé.",
  "Download HTML report": "Télécharger le rapport HTML",
  "Enter a client and agency name.": "Saisissez un nom de client et d’agence.",
  "Filter by folder": "Filtrer par dossier",
  "Folder created.": "Dossier créé.",
  "Folder removed.": "Dossier supprimé.",
  "Invite client workspace": "Inviter un espace client",
  "Link lifetime": "Durée du lien",
  "Loading client workspaces…": "Chargement des espaces clients…",
  "Manage links and deliveries": "Gérer les liens et les envois",
  "Move client": "Déplacer le client",
  "New folder": "Nouveau dossier",
  "No comments or sign-offs yet.": "Aucun commentaire ni validation pour l’instant.",
  "No links or deliveries yet.": "Aucun lien ni envoi pour l’instant.",
  "No matching clients or sites.": "Aucun client ni site correspondant.",
  "No sites": "Aucun site",
  "Print or save PDF": "Imprimer ou enregistrer en PDF",
  "Private link": "Lien privé",
  "Private report": "Rapport privé",
  "Proposal approval": "Validation de la proposition",
  "Proposal history": "Historique des propositions",
  "Recipient email": "E-mail du destinataire",
  "Refresh and retry.": "Actualisez et réessayez.",
  "Remove domain": "Supprimer le domaine",
  "Remove folder": "Supprimer le dossier",
  "Report scheduled.": "Rapport planifié.",
  "Roll back drafts": "Annuler les brouillons",
  "Save template": "Enregistrer le modèle",
  "Save this private link now. It is shown only once.":
    "Enregistrez ce lien privé maintenant. Il n’est affiché qu’une fois.",
  "Saved template": "Modèle enregistré",
  "Schedule report": "Planifier le rapport",
};

const SKIP = "code, pre, script, style, textarea, option:not([value]), #projects, #findResults, #passkeyList strong, #agency .agency-folder, #agency b, #agency h4, #agency th[scope=row], #overview .link, #overview .seg button:not(:first-child), .site-select option:not([value=all]), #decisions tbody td:nth-child(2), [contenteditable], #gNotice, #chooseSite, [translate='no'], [data-t]";
const ATTRS = ["aria-label", "title", "placeholder"];
const textOrig = new WeakMap();
const attrOrig = new WeakMap();
const norm = (s) => s.replace(/\s+/g, " ").trim();

function swapText(node, lang) {
  const parent = node.parentElement;
  if (!parent || parent.closest(SKIP)) return;
  const prev = textOrig.get(node);
  if (lang === "fr") {
    const key = norm(node.data);
    const value = fr[key];
    if (typeof value !== "string") return;
    textOrig.set(node, { en: node.data, fr: value });
    node.data = node.data.match(/^\s*/)[0] + value + node.data.match(/\s*$/)[0];
  } else if (prev && norm(node.data) === prev.fr) {
    node.data = prev.en;
    textOrig.delete(node);
  }
}

function swapAttrs(el, lang) {
  if (el.closest(SKIP)) return;
  let saved = attrOrig.get(el);
  for (const name of ATTRS) {
    const cur = el.getAttribute(name);
    if (cur == null) continue;
    if (lang === "fr") {
      const value = fr[norm(cur)];
      if (typeof value !== "string") continue;
      if (!saved) attrOrig.set(el, (saved = {}));
      saved[name] = { en: cur, fr: value };
      el.setAttribute(name, value);
    } else if (saved?.[name] && cur === saved[name].fr) {
      el.setAttribute(name, saved[name].en);
      delete saved[name];
    }
  }
}

export function localizeTree(root, lang) {
  if (!root) return;
  if (root.nodeType === 3) return swapText(root, lang);
  if (root.nodeType !== 1) return;
  swapAttrs(root, lang);
  for (const el of root.querySelectorAll("*")) swapAttrs(el, lang);
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) swapText(n, lang);
}

// Keep dynamic renders in the current language. Our own writes are drained
// with takeRecords() so the observer never loops.
export function watchLocale(root, getLang) {
  if (!root || typeof MutationObserver === "undefined") return null;
  const observer = new MutationObserver((records) => {
    const lang = getLang();
    if (lang !== "fr") return;
    for (const r of records) {
      if (r.type === "childList") r.addedNodes.forEach((n) => localizeTree(n, lang));
      else if (r.type === "characterData") swapText(r.target, lang);
      else if (r.type === "attributes") swapAttrs(r.target, lang);
    }
    observer.takeRecords();
  });
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  });
  return observer;
}
