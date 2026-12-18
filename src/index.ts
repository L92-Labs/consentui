import { createConsent, type ConsentOptions, type Purpose } from "./core.js";
import {
  translations,
  resolveLocale,
  type Locale,
  type Messages,
} from "./messages.js";
export * from "./core.js";
export * from "./messages.js";
export * from "./regions.js";
import { validBrand, type Brand } from "./brand.js";
export * from "./brand.js";
export type Options = ConsentOptions & {
  brand?: Brand;
  saleOptOut?: boolean;
  locale?: Locale | "auto";
  messages?: Partial<Messages>;
  vendors: string;
  privacyUrl: string;
  position?: "left" | "right" | "center";
  theme?: "light" | "dark" | "auto";
};

export function mountConsent(
  options: Options,
  container: HTMLElement = document.body,
) {
  const url = new URL(options.privacyUrl, location.href);
  if (!["https:", "http:"].includes(url.protocol))
    throw new Error("Invalid privacy URL");
  const lang = resolveLocale(options.locale);
  const copy = { ...translations[lang], ...options.messages };
  if (options.brand && !validBrand(options.brand))
    throw Error("Invalid notice design or insufficient contrast");
  const store = createConsent(options);
  const root = document.createElement("div");
  root.className = "consentui";
  root.lang = lang;
  root.dataset.position = options.position ?? "left";
  root.dataset.theme = options.theme ?? "auto";
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", copy.title);
  if (options.brand) {
    const b = options.brand;
    root.style.setProperty("--cu-brand", b.accent);
    root.style.setProperty("--cu-brand-text", "#fff");
    root.style.setProperty("--cu-radius", b.radius + "px");
    root.dataset.layout = b.layout;
    root.style.fontFamily =
      b.font === "serif"
        ? "Georgia,serif"
        : b.font === "mono"
          ? "monospace"
          : "system-ui,sans-serif";
    if (b.logo) {
      const logo = new URL(b.logo, location.href);
      if (
        logo.origin === location.origin &&
        ["https:", "http:"].includes(logo.protocol)
      ) {
        const img = document.createElement("img");
        img.src = logo.href;
        img.alt = "";
        img.referrerPolicy = "no-referrer";
        dialog.append(img);
      }
    }
  }
  const heading = document.createElement("strong");
  heading.textContent = copy.title;
  const info = document.createElement("p");
  info.textContent = copy.intro + " " + options.vendors;
  const link = document.createElement("a");
  link.href = url.href;
  link.textContent = copy.policy;
  const fields = document.createElement("div");
  fields.className = "cu-fields";
  const inputs = new Map<Purpose, HTMLInputElement>();
  for (const purpose of store.purposes) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = purpose;
    label.append(input, copy[purpose]);
    inputs.set(purpose, input);
    fields.append(label);
  }
  const notice = document.createElement("p");
  notice.textContent = copy.locked;
  notice.className = "cu-notice";
  function button(text: string, run: () => void) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = text;
    el.onclick = run;
    return el;
  }
  function details(show: boolean) {
    fields.hidden = save.hidden = !show;
    edit.hidden = show;
    cancel.hidden = !show;
  }
  function open(customize = true) {
    const locked = store.isMarketingLocked();
    for (const [p, input] of inputs) {
      input.disabled = p === "marketing" && locked;
      input.checked = !input.disabled && store.getChoice()[p];
    }
    notice.hidden = !locked || !inputs.has("marketing");
    details(customize);
    launcher.hidden = true;
    if (!dialog.open) dialog.show();
    if (customize)
      (fields.querySelector<HTMLInputElement>("input:enabled") ?? save).focus();
  }
  function close() {
    const returnFocus = dialog.contains(document.activeElement);
    dialog.close();
    launcher.hidden = false;
    if (returnFocus) launcher.focus();
  }
  function dismiss() {
    if (store.hasChoice()) close();
    else if (!fields.hidden) {
      details(false);
      edit.focus();
    } else close();
  }
  function render() {
    if (store.hasChoice()) close();
    else open(false);
  }
  const actions = document.createElement("div");
  actions.className = "cu-actions";
  const edit = button(copy.edit, () => open());
  const save = button(copy.save, () =>
    store.save(Object.fromEntries([...inputs].map(([p, i]) => [p, i.checked]))),
  );
  const cancel = button(copy.cancel, dismiss);
  cancel.className = "cu-cancel";
  actions.append(
    button(copy.reject, store.rejectAll),
    button(copy.accept, store.acceptAll),
    edit,
    save,
    cancel,
  );
  const launcher = button(copy.settings, () => open());
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      dismiss();
    }
  });
  dialog.append(heading, info, link, notice, fields, actions);
  if (options.saleOptOut && inputs.has("marketing")) {
    const optOut = button("Do Not Sell or Share My Personal Information", () =>
      store.save({ ...store.getChoice(), marketing: false }),
    );
    optOut.className = "cu-optout";
    dialog.append(optOut);
  }
  root.append(launcher, dialog);
  container.append(root);
  store.subscribe(render);
  render();
  return {
    ...store,
    open: () => open(),
    destroy() {
      root.remove();
      store.destroy();
    },
  };
}
export * from "./policy.js";
