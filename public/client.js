import { mountConsent, resolveLocale } from "./index.js";
export async function connect(project, onChange, onError = console.error) {
  if (!/^[a-f0-9-]{36}$/.test(project)) throw Error("Invalid project ID");
  const endpoint = new URL("/api/public/" + project, import.meta.url);
  const send = async (init = {}) => {
    const r = await fetch(endpoint, {
      ...init,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
    });
    if (!r.ok) throw Error("ConsentUI request failed (" + r.status + ")");
    return r.json();
  };
  const config = await send();
  const locale = resolveLocale(config.locale);
  let queue = Promise.resolve();
  return mountConsent({
    ...config,
    locale,
    storageKey: "consentui-" + project,
    onChange,
    onDecision(decision) {
      queue = queue
        .then(() =>
          send({
            method: "POST",
            keepalive: true,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...decision, locale }),
          }),
        )
        .then((receipt) =>
          window.dispatchEvent(
            new CustomEvent("consentui:receipt", { detail: receipt }),
          ),
        )
        .catch(onError);
    },
  });
}
