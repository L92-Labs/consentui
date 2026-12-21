// Only public, read-only entry routes. Never follow arbitrary links or forms.
const templates = {
  contact: ["contact","contact-us","nous-contacter","contactez-nous","devis"],
  product: ["products","product","produits","shop","boutique","services","solutions","rooms","chambres","offres","nos-services","expertises","nos-expertises"],
  booking: ["booking","book","reservation","reservations","reserver","reserver-en-ligne"],
  checkout: ["checkout","panier","cart"],
  landing: ["about","about-us","a-propos","blog","news","faq","actualites","agence","agences","notre-agence","landing","offers","tarifs","pricing"]
};

export async function representativePages(page, home) {
  const links = await page.evaluate(() => Array.from(document.links).slice(0,150)
    .filter(a => a.matches("a[href]:not([download])") && !a.closest("form"))
    .map(a => a.href).filter(s => s.length < 256));
  if (!Array.isArray(links)) return [];
  const candidates = new Map();
  for (const href of links.slice(0,150)) {
    if (typeof href !== "string" || /[?#]/.test(href)) continue;
    let url;
    try { url = new URL(href); } catch { continue; }
    if (url.origin !== home.origin || url.username || url.password ||
        url.pathname.replace(/\/$/,"") === home.pathname.replace(/\/$/,"")) continue;
    const path = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?([a-z-]+)\/?$/i.exec(url.pathname)?.[1]?.toLowerCase();
    const kind = Object.keys(templates).find(k => templates[k].includes(path));
    if (kind && !candidates.has(kind)) candidates.set(kind,{kind,url});
  }
  return Array.from(candidates.values()).slice(0,3);
}

// A failed document or blocked action never creates a clean observation.
export async function comparePages(pages, read, visit, signal) {
  const rows = pages.map(({kind}) => ({kind, observed:false, reason:"budget"}));
  let cursor = 0;
  const run = async () => {
    while (!signal.aborted && cursor < pages.length) {
      const i = cursor++, {kind,url} = pages[i];
      try {
        const doc = await read(url);
        if (doc.status !== 200 || !/^text\/html(?:;|$)/i.test(doc.headers["content-type"])) throw Error("document");
        if (signal.aborted) return;
        const detail = await visit(url,doc,signal);
        if (signal.aborted) return;
        if (!detail?.initial) throw Error("document");
        rows[i] = {kind,observed:true,...detail};
      } catch (error) {
        if(!signal.aborted && error?.message !== "budget") rows[i].reason = "unavailable";
      }
    }
  };
  await Promise.all([run(),run()]);
  return rows;
}
