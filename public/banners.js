import { cards, looks } from "./looks.js";
import { mountConsent } from "./index.js";
const $ = (id) => document.getElementById(id);
const stage = $("stage"),
  frame = stage.querySelector("iframe"),
  doc = frame.contentDocument;
for (const file of ["hotel", "style"]) {
  const link = doc.createElement("link");
  link.rel = "stylesheet";
  link.href = new URL("/" + file + ".css", location.href);
  doc.head.append(link);
}
let look = looks[0],
  demo;
if (innerWidth < 920) $("size").value = innerWidth < 600 ? "375" : "768";
function resize() {
  const w = Number($("size").value),
    h = w === 375 ? 812 : w === 768 ? 960 : 700;
  const scale = Math.min(stage.clientWidth / w, stage.clientHeight / h, 1);
  frame.width = w;
  frame.height = h;
  frame.style.transform = "scale(" + scale + ")";
}
function draw() {
  demo?.destroy();
  const locale = $("language").value,
    fr = locale === "fr";
  doc.documentElement.lang = locale;
  doc.body.innerHTML =
    "<header>VILLA ORSELLE <small>ANTIBES · FR</small></header><section><small>CÔTE D’AZUR</small><h1>" +
    (fr ? "La douceur<br><i>du Sud.</i>" : "The quiet<br><i>Riviera.</i>") +
    "</h1></section>";
  $("name").textContent = look.name;
  $("result").textContent = "Preview only · No choice yet";
  for (const el of document.querySelectorAll("[data-look]"))
    el.setAttribute("aria-pressed", String(el.dataset.look === look.name));
  demo = mountConsent(
    {
      ...look,
      locale,
      volatile: true,
      policyVersion: "demo",
      storageKey: "gallery",
      privacyUrl: location.origin + location.pathname + "#privacy",
      vendors: fr
        ? "Mesure d’audience et préférences de séjour."
        : "Audience analytics and stay preferences.",
      purposes: ["analytics", "preferences"],
      messages: fr
        ? {
            title: "Vos préférences de cookies",
            intro: "Avec votre accord, nous utilisons des cookies facultatifs.",
          }
        : undefined,
      onChange() {},
      onDecision({ choice }) {
        const n = Object.values(choice).filter(Boolean).length;
        $("result").textContent =
          "Preview only · " + n + " of 2 purposes allowed";
      },
    },
    doc.body,
  );
  resize();
}
cards(document.querySelector(".look-list"), (item) => {
  look = item;
  draw();
  if(matchMedia("(max-width: 599px)").matches) stage.scrollIntoView({block:"nearest"});
});
$("language").onchange = draw;
$("size").onchange = resize;
$("reset").onclick = draw;
$("download").onclick = () => {
  const a = document.createElement("a");
  a.download = look.name + ".json";
  a.href = URL.createObjectURL(
    new Blob(
      [
        JSON.stringify(
          { brand: look.brand, theme: look.theme, position: look.position },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    ),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
new ResizeObserver(resize).observe(stage);
draw();
if (location.hash === "#privacy") {
  $("privacy").open = true;
  $("privacy").scrollIntoView();
}
