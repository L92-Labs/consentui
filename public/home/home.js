// ConsentUI homepage: runs the real SDK inside the demo stage and drives the code tabs.
// Same-origin modules only. No network requests, no analytics.
import { mountConsent, validBrand } from "/index.js";

const PURPOSES = ["analytics", "replay", "preferences", "marketing"];
const LABELS = {
  analytics: "Analytics",
  replay: "Session replay",
  preferences: "Preferences",
  marketing: "Marketing",
};
const VENDORS = {
  en: "This demo uses no external services. Choose which test events to allow. They stay in this browser.",
  fr: "Cette démo n’utilise aucun service externe. Choisissez les événements de test à autoriser. Ils restent dans ce navigateur.",
  de: "Diese Demo nutzt keine externen Dienste. Wählen Sie aus, welche Testereignisse Sie zulassen. Sie bleiben in diesem Browser.",
  es: "Esta demo no usa servicios externos. Elige qué eventos de prueba permites. Se quedan en este navegador.",
  "pt-BR": "Esta demonstração não usa serviços externos. Escolha quais eventos de teste permitir. Eles ficam neste navegador.",
  ja: "このデモでは外部サービスを使用しません。許可するテストイベントを選択してください。データはこのブラウザー内にのみ保存されます。",
  ar: "لا يستخدم هذا العرض أي خدمات خارجية. اختر أحداث الاختبار التي تسمح بها. تبقى الأحداث في هذا المتصفح.",
};
const SDK_DEFAULT_ACCENT = "#176349";

const $ = (selector, root = document) => root.querySelector(selector);
const form = $("#controls");
const stage = $("#stage");
const states = $("#states");
const log = $("#log");
let consent;
let events = 0;
const previous = {};

function settings() {
  const data = new FormData(form);
  return {
    purposes: data.getAll("purpose"),
    layout: data.get("layout") || "panel",
    accent: data.get("accent") || "default",
    locale: data.get("locale") || "en",
  };
}

function brandFor({ layout, accent }) {
  if (layout === "panel" && accent === "default") return undefined;
  const brand = {
    layout,
    accent: accent === "default" ? SDK_DEFAULT_ACCENT : accent,
    radius: 12,
    font: "system",
  };
  return validBrand(brand) ? brand : undefined;
}

function say(text) {
  log.textContent = text;
}

function paint() {
  if (!consent) return;
  const enabled = consent.purposes;
  const decided = consent.hasChoice();
  const choice = consent.getChoice();
  for (const purpose of PURPOSES) {
    const row = states.querySelector(`[data-purpose="${purpose}"]`);
    const state = !enabled.includes(purpose)
      ? "unused"
      : !decided
        ? "pending"
        : choice[purpose]
          ? "allowed"
          : "blocked";
    const text = { unused: "Unused", pending: "Off", allowed: "Allowed", blocked: "Blocked" }[state];
    row.dataset.state = state;
    row.querySelector("b").textContent = text;
    if (previous[purpose] && previous[purpose] !== state) {
      row.classList.remove("flip");
      void row.offsetWidth; // restart the wipe
      row.classList.add("flip");
    }
    previous[purpose] = state;
  }
  if (!decided) say("No decision yet. Optional services stay off.");
}

function mount() {
  const config = settings();
  // Keep at least one purpose selected: the SDK needs something to ask about.
  for (const box of form.querySelectorAll('[name="purpose"]'))
    box.disabled = config.purposes.length === 1 && box.checked;
  const wasDecided = consent?.hasChoice();
  consent?.destroy();
  consent = undefined;
  stage.replaceChildren();
  // Mounting must not pull focus away from the controls.
  stage.inert = true;
  try {
    const brand = brandFor(config);
    consent = mountConsent(
      {
        policyVersion: "1",
        purposes: config.purposes,
        locale: config.locale,
        theme: "light",
        storageKey: "consentui-home",
        vendors: VENDORS[config.locale] || VENDORS.en,
        privacyUrl: "#demo",
        ...(brand ? { brand } : {}),
        onChange() {
          queueMicrotask(paint);
        },
      },
      stage,
    );
  } catch (error) {
    const note = document.createElement("p");
    note.className = "stage-fallback";
    note.textContent = "The live banner could not start in this browser. Open the configuration playground instead.";
    stage.append(note);
    say("Banner unavailable: " + (error?.message || "unknown error"));
    return;
  } finally {
    stage.inert = false;
  }
  // Links, switches and focus rings follow the chosen accent as well as the buttons.
  const accent = config.accent === "default" ? "" : config.accent;
  if (accent) stage.querySelector(".consentui")?.style.setProperty("--cu-accent", accent);
  paint();
  if (wasDecided && !consent.hasChoice())
    say("Purposes changed, so the banner asks again. That is how a new policyVersion behaves too.");
}

stage.addEventListener("click", (event) => {
  const link = event.target.closest("a");
  if (!link || !stage.contains(link)) return;
  event.preventDefault();
  say("Your privacy policy link opens here. Set it with privacyUrl.");
});

form.addEventListener("change", mount);

$("#send").addEventListener("click", () => {
  if (!consent) return;
  const choice = consent.getChoice();
  const parts = consent.purposes.map((purpose) => {
    if (!choice[purpose]) return `${LABELS[purpose]}: blocked, event dropped`;
    if (purpose === "analytics") return `Analytics: counted locally (${++events})`;
    return `${LABELS[purpose]}: allowed, simulated`;
  });
  say(parts.join(" · "));
});

$("#reopen").addEventListener("click", () => {
  if (!consent) return;
  consent.open();
  say("Settings reopened. Visitors can change or withdraw a choice at any time.");
});

$("#reset").addEventListener("click", () => {
  if (!consent) return;
  consent.reset();
  events = 0;
  say("Choice removed from this browser. The banner asks again.");
});

// Code tabs with roving focus.
const tabs = [...document.querySelectorAll('.tabs [role="tab"]')];
function select(tab, focus) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
  }
  if (focus) tab.focus();
}
for (const tab of tabs) {
  tab.addEventListener("click", () => select(tab, false));
  tab.addEventListener("keydown", (event) => {
    const i = tabs.indexOf(tab);
    const next = {
      ArrowRight: tabs[(i + 1) % tabs.length],
      ArrowLeft: tabs[(i - 1 + tabs.length) % tabs.length],
      Home: tabs[0],
      End: tabs[tabs.length - 1],
    }[event.key];
    if (!next) return;
    event.preventDefault();
    select(next, true);
  });
}
if (tabs.length) select(tabs[0], false);

mount();
