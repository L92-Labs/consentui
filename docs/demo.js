import { mountConsent, purposes, translations } from "./index.js";
const get = (id) => document.getElementById(id);
for (const code of Object.keys(translations)) {
  if (!Array.from(get("lang").options).some((o) => o.value === code))
    get("lang").add(
      new Option(
        new Intl.DisplayNames([code], { type: "language" }).of(code),
        code,
      ),
    );
}
const output = document.querySelector("output");
const controls = [...get("purposes").querySelectorAll("input")];
const disclosures = {
  en: "Local simulation only. No screen recording.",
  fr: "Simulation locale, sans enregistrement.",
  "pt-BR": "Simulação local. Nenhuma gravação de tela.",
  de: "Lokale Simulation ohne Bildschirmaufzeichnung.",
  es: "Simulación local sin grabación de pantalla.",
  "zh-Hant": "僅供本機模擬，不會錄製畫面。",
  ja: "ローカルのデモです。画面録画は行いません。",
  ko: "로컬 시뮬레이션입니다. 화면 녹화는 하지 않습니다.",
};
let consent,
  count = 0;
function snippet() {
  const config = {
    policyVersion: "1",
    locale: get("lang").value,
    purposes: consent.purposes,
    theme: document.documentElement.classList.contains("night")
      ? "dark"
      : "light",
    privacyUrl: get("url").value || "/privacy",
    position: get("position").value,
    messages: get("title").value ? { title: get("title").value } : {},
    vendors: get("vendors").value || "REPLACE WITH YOUR VENDORS AND PURPOSES",
  };
  get("snippet").textContent = `<link rel="stylesheet" href="./consentui.css">
<style>.consentui .cu-actions button:nth-child(-n+2){background:${get("ink").value};color:${contrast()}}</style>
<script type="module">
  import { mountConsent } from "./consentui.js"
  const config = ${JSON.stringify(config, null, 2).replaceAll("<", "\\u003c").replaceAll("\n", "\n  ")}
  const consent = mountConsent({
    ...config,
    onChange(choice) {
      // Start allowed services and stop revoked ones here.
      console.log("Consent", choice)
    }
  })
</script>`;
  get("copy").textContent = "Copy HTML";
}
function mount() {
  consent?.destroy();
  const locale = get("lang").value;
  const selected = controls.filter((c) => c.checked).map((c) => c.value);
  for (const c of controls) c.disabled = selected.length === 1 && c.checked;
  // The embedded dialog must not move focus away from the page or its controls.
  const stage = get("stage");
  stage.inert = true;
  consent = mountConsent(
    {
      locale,
      purposes: selected,
      storageKey: "consentui-playground",
      policyVersion: "2",
      vendors: get("vendors").value || disclosures[locale] || disclosures.en,
      messages: get("title").value ? { title: get("title").value } : {},
      privacyUrl: "#privacy",
      onChange(choice) {
        for (const key of purposes) {
          get(key).textContent = !selected.includes(key)
            ? "Unused"
            : choice[key]
              ? "Allowed"
              : "Blocked";
          get(key).classList.toggle("off", !choice[key]);
          get(key).classList.toggle("unused", !selected.includes(key));
        }
        if (!choice.analytics) count = 0;
        output.textContent = "Ready for a test event.";
      },
    },
    stage,
  );
  stage.inert = false;
  stage.querySelector("a").onclick = () => {
    get("privacy").open = true;
  };
  for (const b of rootButtons()) {
    b.style.background = get("ink").value;
    b.style.color = contrast();
  }
  snippet();
}
get("send").onclick = () => {
  const choice = consent.getChoice();
  output.textContent = consent.purposes
    .map((p) =>
      !choice[p]
        ? p + " blocked"
        : p === "analytics"
          ? "Counted locally · " + ++count
          : p + " simulated",
    )
    .join(" / ");
};
document.documentElement.addEventListener("themechange", snippet);
get("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(get("snippet").textContent);
    get("copy").textContent = "Copied";
  } catch {
    window.getSelection().selectAllChildren(get("snippet"));
    get("copy").textContent = "Press Ctrl/Cmd + C";
  }
};
get("purposes").onchange = get("lang").onchange = mount;
get("reset").onclick = () => consent.reset();
mount();

function rootButtons() {
  return get("stage").querySelectorAll(".cu-actions button:nth-child(-n+2)");
}
function contrast() {
  const linear = get("ink")
    .value.slice(1)
    .match(/../g)
    .map((x) => parseInt(x, 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722 > 0.179
    ? "black"
    : "white";
}
document.querySelector(".builder").onchange = () => {
  const custom = !get("stage").querySelector(".cu-fields").hidden;
  mount();
  if (custom || consent.hasChoice()) consent.open();
};
