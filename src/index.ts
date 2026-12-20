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
  root.dir = /^(ar|he|fa|ur)(-|$)/i.test(lang) ? "rtl" : "ltr";
  root.dataset.position = options.position ?? "left";
  root.dataset.theme = options.theme ?? "auto";
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", copy.title);
  if (options.brand) {
    const b = options.brand;
    root.style.setProperty("--cu-brand", b.accent);
    root.style.setProperty("--cu-brand-text", "#fff");
    root.style.setProperty("--cu-radius", b.radius + "px");
    if (b.surface && b.ink) {
      root.style.setProperty("--cu-bg", b.surface);
      root.style.setProperty("--cu-fg", b.ink);
      root.style.setProperty("--cu-accent", b.ink);
      root.style.setProperty(
        "--cu-line",
        "color-mix(in srgb, var(--cu-fg) 32%, var(--cu-bg))",
      );
    }
    if (b.width !== undefined) {
      root.dataset.width = "custom";
      root.style.setProperty("--cu-width", b.width + "px");
    }
    if (b.margin !== undefined) {
      root.dataset.margin = "custom";
      root.style.setProperty("--cu-margin", b.margin + "px");
    }
    if (b.fontSize) dialog.style.fontSize = b.fontSize + "px";
    if (b.border !== undefined) dialog.style.borderWidth = b.border + "px";
    if (b.launcher) root.dataset.launcher = b.launcher;
    root.dataset.layout = b.layout;
    if (b.spacing) root.dataset.spacing = b.spacing;
    if (b.shadow) root.dataset.shadow = b.shadow;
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
  const controls = document.createElement("div");
  function checkbox(name: string, title: string) {
    const label = document.createElement("label"),
      box = document.createElement("input");
    box.type = "checkbox";
    box.name = name;
    label.append(box, title);
    controls.append(label);
    return box;
  }
  const age = options.minimumAge
    ? checkbox(
        "ageConfirmed",
        "I confirm I am at least " + options.minimumAge + " years old.",
      )
    : null;
  const services = (options.services || [])
    .filter(
      (s) =>
        inputs.has(s.purpose) && (s.id !== "clarity" || inputs.has("replay")),
    )
    .map((s) => ({
      s,
      grant: checkbox(
        "vendor-" + s.id,
        s.id + " · " + copy[s.purpose] + " · " + s.basis,
      ),
      transfer: s.destination
        ? checkbox(
            "transfer-" + s.id,
            "Allow transfer to " + s.destination + " for " + s.id,
          )
        : null,
    }));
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
    fields.hidden = controls.hidden = save.hidden = !show;
    edit.hidden = show;
    cancel.hidden = !show;
  }
  function open(customize = true) {
    const locked = store.isMarketingLocked();
    for (const [p, input] of inputs) {
      input.disabled = p === "marketing" && locked;
      input.checked = !input.disabled && store.getChoice()[p];
    }
    const extra = store.getPermissions();
    if (age) age.checked = !!extra.ageConfirmed;
    for (const { s, grant, transfer } of services) {
      grant.checked = !!extra.permissions?.[s.id];
      grant.disabled = locked && s.purpose === "marketing";
      if (transfer) {
        transfer.checked = !!extra.transfers?.[s.id];
        transfer.disabled = grant.disabled;
      }
    }
    notice.hidden = !locked || !inputs.has("marketing");
    details(customize);
    launcher.hidden = true;
    if (!dialog.open) {
      if (options.brand?.layout === "modal") dialog.showModal();
      else dialog.show();
    }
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
    store.save(
      Object.fromEntries([...inputs].map(([p, i]) => [p, i.checked])),
      {
        ageConfirmed: age?.checked,
        permissions: Object.fromEntries(
          services.map(({ s, grant }) => [s.id, grant.checked]),
        ),
        transfers: Object.fromEntries(
          services.map(({ s, transfer }) => [s.id, !!transfer?.checked]),
        ),
      },
    ),
  );
  const cancel = button(copy.cancel, dismiss);
  cancel.className = "cu-cancel";
  actions.append(
    button(copy.reject, store.rejectAll),
    button(copy.accept, () => {
      if (!age && !services.some((x) => x.transfer)) return store.acceptAll();
      open();
      for (const i of inputs.values()) i.checked = !i.disabled;
      for (const { grant } of services) grant.checked = !grant.disabled;
      (age ?? services.find((x) => x.transfer)?.transfer)?.focus();
    }),
    edit,
    save,
    cancel,
  );
  if (options.brand?.layout === "concierge") {
    // Keep keyboard navigation in the same order as the segmented footer.
    const accept = actions.children[1];
    accept.classList.add("cu-accept");
    actions.insertBefore(edit, accept);
  }
  const launcher = button(copy.settings, () => open());
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      dismiss();
    }
  });
  const blocks = { heading, message: info, policy: link };
  for (const key of options.brand?.order ??
    (["heading", "message", "policy"] as const))
    dialog.append(blocks[key]);
  dialog.append(notice, fields, controls, actions);
  if (options.saleOptOut && inputs.has("marketing")) {
    const optOut = button("Do Not Sell or Share My Personal Information", () =>
      store.save(
        { ...store.getChoice(), marketing: false },
        store.getPermissions(),
      ),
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
