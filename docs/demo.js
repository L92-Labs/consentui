import { mountConsent } from "./index.js";

const get = (id) => document.getElementById(id);
const output = document.querySelector("output");
const storageKey = "consentui-playground";
let consent,
  count = 0;

function mount() {
  consent?.destroy();
  const fr = get("lang").value === "fr";
  consent = mountConsent(
    {
      locale: fr ? "fr" : "en",
      storageKey,
      policyVersion: "1",
      vendors: fr
        ? "Simulation locale, sans enregistrement."
        : "Local simulation only. No screen recording.",
      privacyUrl: "#privacy",
      onChange(choice) {
        for (const key of ["analytics", "replay"]) {
          get(key).textContent = choice[key] ? "Allowed" : "Blocked";
          get(key).classList.toggle("off", !choice[key]);
        }
        output.textContent = "Ready for a test event.";
      },
    },
    get("stage"),
  );
  const root = document.querySelector(".consentui");
  root.querySelector("a").onclick = () => {
    get("privacy").open = true;
  };
}
get("send").onclick = () => {
  const { analytics, replay } = consent.getChoice();
  output.textContent =
    (analytics ? "Counted locally · " + ++count : "Analytics blocked") +
    (replay ? " / Replay simulated" : " / Replay blocked");
};
get("theme").onclick = (e) => {
  const dark = get("stage").classList.toggle("dark");
  e.target.textContent = dark ? "Light mode" : "Dark mode";
};
get("lang").onchange = mount;
get("reset").onclick = () => {
  try {
    localStorage.removeItem(storageKey);
  } catch {}
  count = 0;
  mount();
};
mount();
