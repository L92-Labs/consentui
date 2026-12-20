import { mountConsent, googleConsent } from "./index.js";
const get = (id) => document.getElementById(id);
const panel = get("panel");
const content = get("content");
const bag = [];
const events = [];
let replayActions = 0;
const storageKey = "fold-press-demo";
let signals;
window.dataLayer = [];
function gtag() {
  signals = arguments[2];
  window.dataLayer.push(arguments);
}
const updateSignals = googleConsent(gtag);
const consent = mountConsent({
  policyVersion: "1",
  storageKey,
  privacyUrl: "#privacy",
  vendors:
    "This demo counts shop actions locally. Replay is simulated. No data goes to analytics providers.",
  onChange(choice) {
    updateSignals(choice);
    if (!choice.analytics) events.length = 0;
    if (!choice.replay) replayActions = 0;
    if (panel.open && get("change")) inspect();
  },
});
function track(event) {
  const choice = consent.getChoice();
  if (choice.analytics) {
    events.unshift(event);
    events.splice(5);
  }
  if (choice.replay) replayActions++;
}
function show(title, body) {
  content.innerHTML = '<h2 id="panel-title">' + title + "</h2>" + body;
  if (!panel.open) panel.showModal();
}
function inspect() {
  show(
    "Consent inspector",
    `
    <p class="inspector-note">Google Consent Mode v2 runs locally in this demo. No Google or PostHog scripts load.</p>
    <dl class="signals">${Object.entries(signals)
      .map(
        ([name, state]) =>
          `<div><dt>${name}</dt><dd class="${state}">${state}</dd></div>`,
      )
      .join("")}</dl>
    <div class="inspector-activity">
      <h3>Recent analytics events</h3>
      ${
        events.length
          ? "<ol>" +
            events.map((event) => "<li>" + event + "</li>").join("") +
            "</ol>"
          : "<p>" +
            (consent.getChoice().analytics
              ? "Add a print to see the event here."
              : "Blocked") +
            "</p>"
      }
      <h3>Replay simulation</h3>
      <p>${consent.getChoice().replay ? replayActions + " actions · no recordings" : "Blocked"}</p>
    </div>
    <div class="inspector-actions">
      <button class="solid" id="change">Edit choices</button><button id="reset">Reset demo</button>
    </div>`,
  );
  get("change").onclick = () => {
    panel.close();
    consent.open();
  };
  get("reset").onclick = () => {
    try {
      localStorage.removeItem(storageKey);
    } catch {}
    location.reload();
  };
}
get("inspect").onclick = inspect;
document.querySelector(".consentui a").onclick = (e) => {
  e.preventDefault();
  show(
    "Demo privacy",
    "<p>Fold Press is fictional. Your choices stay in local storage for 180 days. The bag and optional event counters live only in this tab until reload.</p><p>There are no recordings, purchases or third-party trackers. Use Privacy settings to withdraw consent, or Inspect consent to reset the demo.</p>",
  );
};
get("about").onclick = () => {
  track("view_studio");
  show(
    "Fold Press",
    '<p>A fictional print studio in Taipei, built to test ConsentUI in a storefront. Explore the editions and fill your bag. No payments or orders are taken.</p><a href="https://consentui-beta.loiu92.workers.dev/docs/">Open the ConsentUI playground ↗</a>',
  );
};
const repeat = (n, draw) =>
  Array.from({ length: n }, (_, i) => draw(i)).join("");
const prints = [
  [
    "Solar Tide",
    48,
    `<circle cx="150" cy="128" r="112" fill="#ed4a20"/>${repeat(12, (i) => `<path d="M0 ${184 + i * 16} q75 -45 150 0t150 0" stroke="#142e43" stroke-width="11" fill="none"/>`)}`,
  ],
  [
    "Blue Hour",
    54,
    `<rect width="300" height="375" fill="#183ec3"/>${repeat(11, (i) => `<ellipse cx="150" cy="187" rx="65" ry="151" fill="none" stroke="#f1eadb" stroke-width="3" transform="rotate(${i * 10 - 50} 150 187)"/>`)}`,
  ],
  [
    "Off Centre",
    42,
    `<rect width="300" height="375" fill="#e9b3ae"/><path d="M20 178A130 155 0 0 1 280 178Z" fill="#bc3922"/><path d="M20 193A130 155 0 0 0 280 193Z" fill="#242725"/><circle cx="198" cy="132" r="44" fill="#ffcf4a"/><path d="M105 193v156" stroke="#e9b3ae" stroke-width="14"/>`,
  ],
];
function update() {
  get("bag").textContent = "Bag (" + bag.length + ")";
}
function viewBag() {
  show(
    "Your bag",
    bag.length
      ? bag
          .map(
            ([name, price], i) =>
              `<div class="item">${name} · $${price}<button data-remove="${i}">Remove</button></div>`,
          )
          .join("") +
          `<p>Total · $${bag.reduce((s, p) => s + p[1], 0)}</p><small>Demo only. Checkout is disabled.</small>`
      : "<p>Your bag is empty.</p>",
  );
  content.querySelectorAll("[data-remove]").forEach(
    (b) =>
      (b.onclick = () => {
        bag.splice(Number(b.dataset.remove), 1);
        track("remove_from_cart");
        update();
        viewBag();
      }),
  );
}
get("bag").onclick = () => {
  track("view_cart");
  viewBag();
};
prints.forEach(([name, price, art], i) => {
  const card = document.createElement("article");
  card.innerHTML = `<button class="art" aria-label="View ${name}"><svg viewBox="0 0 300 375">${art}</svg></button><div class="caption"><div><b>${name}</b><small>40 × 50 cm · $${price}</small></div><button>Add to bag</button></div>`;
  function add() {
    bag.push(prints[i]);
    track("add_to_cart");
    update();
    viewBag();
  }
  card.querySelector(".caption button").onclick = add;
  card.querySelector(".art").onclick = () => {
    track("view_item");
    show(
      name,
      `<div class="art"><svg viewBox="0 0 300 375">${art}</svg></div><button class="solid">Add to bag · $${price}</button>`,
    );
    content.querySelector(".solid").onclick = add;
  };
  get("prints").append(card);
});
