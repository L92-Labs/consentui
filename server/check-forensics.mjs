import { CMPS, shadowHosts } from "./check-cmp.mjs";

// This pass runs before a choice. It never opens settings or inspects hidden
// purpose lists, which could differ from the notice actually presented.
const names = {
  onetrust: "OneTrust", didomi: "Didomi", cookiebot: "Cookiebot", axeptio: "Axeptio",
  usercentrics: "Usercentrics", complianz: "Complianz", cookieyes: "CookieYes", iubenda: "iubenda",
};
const banners = [
  ...Object.entries(CMPS).map(([key, { root, accept, reject }]) => ({ cmp: names[key], root, accept, reject })),
  { cmp: "ConsentUI", root: ".consentui > dialog[open]", accept: ".cu-accept,.cu-actions:not(:has(.cu-accept)) > :nth-child(2)",
    reject: ".cu-actions > :first-child", settings: ".cu-actions > :nth-child(3):not(.cu-accept),.cu-actions:has(.cu-accept) > :nth-child(2)" },
  { cmp: "DataGuard", root: "#dataguardBanner", accept: "#btnBannerAcceptAll",
    reject: "#btnBannerRefuseAll", settings: "#btnBannerCustomize" },
  { cmp: "Woptimo", root: "#ckieBnr_banner", accept: "#btn_accept_banner",
    reject: "#btn_option_deny_banner", settings: "#btn_custom_banner" },
  { cmp: "Piwik PRO", root: "#ppms_cm_consent_popup,.ppms_cm_popup" },
  { cmp: "tarteaucitron", root: "#tarteaucitronAlertBig" },
  { cmp: "Unknown", root: "dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true],#cookie-banner,.cookie-banner,.cc-window,#consent-banner,.consent-banner" },
];
const purposes = ["necessary", "preferences", "analytics", "marketing", "replay"];

export async function bannerSnapshot(page) {
  const raw = await page.evaluate(readBanner, { banners, shadowHosts });
  if (!Number.isInteger(raw?.index) || !banners[raw.index]) return;
  // Rebuild the projection on the trusted side, even if page JS has modified
  // DOM methods or serialization. No text, URLs, IDs or geometry leave here.
  return {
    cmp: banners[raw.index].cmp,
    purposes: purposes.filter(key => raw[key] === true),
    accept: raw.accept === true, reject: raw.reject === true, settings: raw.settings === true,
    rejectSmaller: raw.rejectSmaller === true, clipped: raw.clipped === true,
    preselected: raw.preselected === true,
  };
}

function readBanner({ banners, shadowHosts }) {
  const roots = [document];
  for (const host of shadowHosts) {
    const shadow = document.querySelector(host)?.shadowRoot;
    if (shadow) roots.push(shadow);
  }
  // Object methods survive serialization by the worker bundler.
  const inspect = {
    norm(text) {
      return String(text || "").slice(0, 16000).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, " ").trim().toLowerCase();
    },
    visible(el) {
      if (!el.getClientRects().length || getComputedStyle(el).visibility !== "visible") return false;
      for (let p = el; p; p = p.parentElement || p.getRootNode().host)
        if (p.hidden || p.inert || p.getAttribute("aria-hidden") === "true" || getComputedStyle(p).opacity === "0")
          return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.left < innerWidth && r.top < innerHeight;
    },
    clipped(r) {
      return r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
    },
  };
  const keywords = {
    necessary: /\b(essential|necessary|essentiels?|necessaires?|obligatoires?)\b/,
    preferences: /\b(functional|fonctionnels?|preferences?|personnali[sz]ation)\b/,
    analytics: /\b(analytics|analytical|analytiques?|statistics|statistiques?|audience measurement|mesure d['’ ]audience)\b/,
    marketing: /\b(marketing|advertising|ads|targeting|publicite|publicitaires?|ciblage)\b/,
    replay: /\b(session (?:replay|recording)|enregistrement (?:des? |de la )?sessions?)\b/,
  };
  const labels = {
    accept: /^(?:(?:accept|allow)(?: all)?(?: cookies)?|agree|(?:tout )?accepter(?: tout)?|tout autoriser)$/,
    reject: /^(?:(?:reject|deny|refuse|decline)(?: all)?(?: cookies)?|(?:tout )?refuser(?: tout)?|continuer sans accepter|(?:necessary|essential)(?: cookies)? only)$/,
    settings: /^(?:customi[sz]e|(?:cookie )?settings|manage (?:cookies|preferences|options)|preferences|personnaliser|parametrer|gerer (?:mes |les )?(?:choix|cookies|preferences))$/,
  };
  for (const [index, rule] of banners.entries()) {
    for (const root of roots) {
      for (const box of Array.from(root.querySelectorAll(rule.root)).slice(0, 12)) {
        if (!inspect.visible(box)) continue;
        const context = inspect.norm(box.innerText);
        if (rule.cmp === "Unknown" && !/\b(cookies?|consent|consentement|traceurs?)\b/.test(context)) continue;
        if (/\b(age verification|verify your age|date of birth|date de naissance)\b/.test(context)) continue;
        const result = { index, clipped: inspect.clipped(box.getBoundingClientRect()) };
        const area = {};
        const controls = box.querySelectorAll("button,[role=button],a,input,[role=checkbox],[role=switch],#btn_option_deny_banner");
        for (const el of Array.from(controls).slice(0, 64)) {
          if (!inspect.visible(el) || el.disabled || el.getAttribute("aria-disabled") === "true") continue;
          const label = inspect.norm(el.getAttribute("aria-label") || el.labels?.[0]?.innerText || el.innerText);
          if (el.matches("input[type=checkbox],[role=switch],[role=checkbox]")) {
            if ((el.checked || el.getAttribute("aria-checked") === "true") &&
                Object.entries(keywords).some(([key, pattern]) => key !== "necessary" && pattern.test(label)))
              result.preselected = true;
            continue;
          }
          for (const [key, pattern] of Object.entries(labels)) {
            if (!(rule[key] && el.matches(rule[key])) && !pattern.test(label)) continue;
            result[key] = true;
            const r = el.getBoundingClientRect();
            result.clipped ||= inspect.clipped(r);
            area[key] = Math.max(area[key] || 0, r.width * r.height);
          }
        }
        if (rule.cmp === "Unknown" && !result.accept && !result.reject && !result.settings) continue;
        result.rejectSmaller = !!area.reject && !!area.accept && area.reject < area.accept * 0.7;
        // Exclude controls ("necessary only", "manage preferences") from declared purposes.
        const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
        let text = "";
        for (let i = 0; i < 400 && text.length < 16000 && walker.nextNode(); i++) {
          const node = walker.currentNode, el = node.parentElement;
          if (el && !el.closest("button,a,input,[role=button],[role=switch],script,style") && inspect.visible(el))
            text += " " + node.data.slice(0, 16000);
        }
        text = inspect.norm(text);
        for (const [key, pattern] of Object.entries(keywords)) result[key] = pattern.test(text);
        return result;
      }
    }
  }
}

export function identifierKind(key) {
  if (/^(?:cid|client[_-]?id)$/i.test(key)) return "client_id";
  if (/^(?:sid|session[_-]?id)$/i.test(key)) return "session_id";
  if (/^(?:gclid|dclid|gbraid|wbraid|fbclid|msclkid|ttclid|click[_-]?id)$/i.test(key)) return "click_id";
  if (/^(?:fbp|fbc|_fbp|_fbc|idfa|gaid|advertising[_-]?id)$/i.test(key)) return "advertising_id";
  if (/^(?:phone|phone[_-]?number|tel)$/i.test(key)) return "phone";
  if (/^(?:sha256_(?:email_address|phone_number)|hashed_(?:email|phone))$/i.test(key)) return "hashed_contact";
}

export function requestKind(vendor, { path, kind }, measured) {
  if (measured) return "measurement";
  if (vendor === "Meta Pixel" && /^\/signals\/config\//.test(path)) return "configuration";
  if (kind === "script") return "library";
  if (vendor !== "Unknown" && ["fetch", "xhr", "ping", "image", "other"].includes(kind)) {
    if (/\/(?:collect|track|tr|events?|beacon|capture|matomo\.php|piwik\.php|envelope)\/?$/i.test(path))
      return "measurement";
    if (/\/(?:config|configuration|settings|decide)(?:\.json)?\/?$/i.test(path)) return "configuration";
  }
  if (["font", "stylesheet", "image", "media"].includes(kind) ||
      /\.(?:css|svg|png|jpe?g|gif|webp|woff2?|ico)$/i.test(path)) return "asset";
  return "other";
}
