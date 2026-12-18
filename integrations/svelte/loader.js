const DEFAULT_SRC = "https://consentui-beta.loiu92.workers.dev/consent.js";
/** Load once per page. A different project or source on the same page is an error. */
export function loadConsentUI(project, src = DEFAULT_SRC) {
  if (typeof document === "undefined") return Promise.resolve(null);
  if (!project) return Promise.reject(new Error("ConsentUI project is required"));
  const absolute = new URL(src, document.baseURI).href;
  const existing = document.querySelector('script[data-consentui-loader]') || Array.from(document.scripts).find(s => s.dataset.project && new URL(s.src, document.baseURI).href === absolute);
  if (existing && (existing.dataset.project !== project || existing.src !== absolute)) return Promise.reject(new Error("ConsentUI already configured with another project or source"));
  if (window.ConsentUI?.ready) return Promise.resolve(window.ConsentUI.ready);
  const script = existing || document.createElement("script");
  if (!existing) { script.src = absolute; script.defer = true; script.dataset.project = project; script.dataset.consentuiLoader = ""; }
  const ready = new Promise((resolve, reject) => {
    script.addEventListener("load", () => window.ConsentUI?.ready ? Promise.resolve(window.ConsentUI.ready).then(resolve, reject) : reject(new Error("ConsentUI did not expose ready")), { once: true });
    script.addEventListener("error", () => reject(new Error("ConsentUI script failed to load")), { once: true });
  });
  if (!existing) document.head.appendChild(script);
  return ready;
}
