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
import {
  validBrand,
  deviceQueries,
  devices,
  type Brand,
  type Device,
} from "./brand.js";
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
  /** Force device-specific styles (builder previews). Default: viewport. */
  device?: Device;
};
const stacks = {
  system: "system-ui,sans-serif",
  serif: "Georgia,serif",
  mono: "monospace",
};
function sameOrigin(path: string) {
  if (/^\/(?:b3\/[a-z-]+\.svg|schibsted\.woff2)$/.test(path) && /^https?:/.test(import.meta.url))
    return new URL(path, import.meta.url).href;
  const u = new URL(path, location.href);
  return u.origin === location.origin && ["https:", "http:"].includes(u.protocol)
    ? u.href
    : "";
}
function picture(path: string, className: string) {
  const href = sameOrigin(path);
  if (!href) return null;
  const img = document.createElement("img");
  img.src = href;
  img.alt = "";
  img.className = className;
  img.referrerPolicy = "no-referrer";
  return img;
}
/** Detect the device of a container: explicit hint, canvas width, viewport. */
function deviceOf(container: HTMLElement, forced?: Device): Device {
  if (forced) return forced;
  const hint = container.closest<HTMLElement>("[data-device]")?.dataset.device;
  if (hint && (devices as readonly string[]).includes(hint)) return hint as Device;
  const width = Number(
    container.closest<HTMLElement>(".screen[data-width]")?.dataset.width,
  );
  if (width) return width <= 640 ? "mobile" : width < 1024 ? "tablet" : "desktop";
  const view = container.ownerDocument.defaultView ?? window;
  return (devices.find((d) => view.matchMedia(deviceQueries[d]).matches) ??
    "desktop") as Device;
}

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
  let logo: HTMLImageElement | null = null,
    art: HTMLImageElement | null = null;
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
    root.style.fontFamily = stacks[b.font] ?? stacks.system;
    if (b.typeface) {
      const t = b.typeface,
        src = t.src ? sameOrigin(t.src) : "";
      root.style.fontFamily =
        '"' + t.family + '",' + stacks[t.fallback ?? b.font ?? "system"];
      root.dataset.typeface = t.family;
      const Face = (container.ownerDocument.defaultView ?? window).FontFace;
      if (src && typeof Face === "function")
        new Face(t.family, "url(" + JSON.stringify(src) + ")", {
          display: "swap",
        })
          .load()
          .then((face) => container.ownerDocument.fonts.add(face))
          .catch(() => {});
    }
    if (b.logo) {
      logo = picture(b.logo, "cu-logo");
      // 1.8 and earlier always placed the logo first.
      if (logo && !b.order?.includes("logo")) dialog.append(logo);
    }
    if (b.illustration) {
      art = picture(b.illustration, "cu-illustration");
      if (art && !b.order?.includes("illustration")) dialog.append(art);
    }
    if (b.prefs?.control) root.dataset.prefControl = b.prefs.control;
    if (b.prefs?.cards) root.dataset.prefCards = "on";
    if (b.prefs?.columns === 2) root.dataset.prefColumns = "2";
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
      if (root.dataset.layout === "modal" && root.isConnected)
        dialog.showModal();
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
  const acceptAction = actions.children[1] as HTMLElement;
  const rejectAction = actions.children[0] as HTMLElement;
  function orderActions() {
    const grouped = root.dataset.layout === "concierge";
    if (grouped === acceptAction.classList.contains("cu-accept")) return;
    acceptAction.classList.toggle("cu-accept",grouped);
    if (grouped) actions.insertBefore(edit, acceptAction);
    else actions.insertBefore(acceptAction, edit);
  }
  orderActions();
  const launcher = button(copy.settings, () => open());
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      dismiss();
    }
  });
  const blocks: Record<string, HTMLElement | null> = {
    heading,
    message: info,
    policy: link,
    logo,
    illustration: art,
  };
  for (const key of options.brand?.order ??
    (["heading", "message", "policy"] as const)) {
    const block = blocks[key];
    if (block) dialog.append(block);
  }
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
  const brand = options.brand;
  if (brand?.parts) {
    const targets: Record<string, HTMLElement[]> = {
      dialog: [dialog],
      heading: [heading],
      message: [info],
      policy: [link],
      button: [...dialog.querySelectorAll<HTMLElement>("button")].filter(
        (e) => e !== acceptAction && e !== rejectAction,
      ),
      primary: [acceptAction, rejectAction],
      preferences: [fields],
      launcher: [launcher],
    };
    // validBrand() already limited parts to the safe CSS subset; each value is
    // set on one element, so a design can never style the host page.
    for (const [part, decls] of Object.entries(brand.parts))
      for (const el of targets[part] ?? [])
        for (const [prop, value] of Object.entries(decls ?? {}))
          el.style.setProperty(prop, value);
  }
  let media: MediaQueryList[] = [];
  function adapt() {
    if (!brand) return;
    const device = deviceOf(container, options.device);
    root.dataset.device = device;
    const d = brand.devices?.[device] ?? {};
    const wasModal = root.dataset.layout === "modal";
    root.dataset.layout = d.layout ?? brand.layout;
    orderActions();
    const modal = root.dataset.layout === "modal";
    if (dialog.open && root.isConnected && wasModal !== modal) {
      const focused = dialog.ownerDocument.activeElement;
      dialog.close();
      if (modal) dialog.showModal();
      else dialog.show();
      if (focused instanceof HTMLElement && dialog.contains(focused))
        focused.focus({ preventScroll: true });
    }
    root.style.setProperty("--cu-radius", (d.radius ?? brand.radius) + "px");
    const width = d.width ?? brand.width;
    if (width !== undefined) {
      root.dataset.width = "custom";
      root.style.setProperty("--cu-width", width + "px");
    } else {
      delete root.dataset.width;
      root.style.removeProperty("--cu-width");
    }
    const margin = d.margin ?? brand.margin;
    if (margin !== undefined) {
      root.dataset.margin = "custom";
      root.style.setProperty("--cu-margin", margin + "px");
    } else {
      delete root.dataset.margin;
      root.style.removeProperty("--cu-margin");
    }
    const size = d.fontSize ?? brand.fontSize;
    dialog.style.fontSize = size ? size + "px" : "";
    const spacing = d.spacing ?? brand.spacing;
    if (spacing) root.dataset.spacing = spacing;
    else delete root.dataset.spacing;
    if (d.align) root.dataset.align = d.align;
    else delete root.dataset.align;
    if (art) art.hidden = !!d.hideIllustration;
  }
  if (brand?.devices) {
    adapt();
    const view = container.ownerDocument.defaultView;
    if (!options.device && view?.matchMedia) {
      media = devices.map((d) => view.matchMedia(deviceQueries[d]));
      for (const m of media) m.addEventListener("change", adapt);
    }
  }
  container.append(root);
  store.subscribe(render);
  render();
  return {
    ...store,
    open: () => open(),
    destroy() {
      for (const m of media) m.removeEventListener("change", adapt);
      root.remove();
      store.destroy();
    },
  };
}
export * from "./policy.js";
