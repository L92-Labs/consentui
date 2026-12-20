const grid = document.querySelector("#grid");
const compare = document.querySelector("#compare");
const choices = new Set();
let comparing = false;
const credits = ["Independent","Impeccable","Taste","Emil","Independent","Impeccable","High-end visual design","Minimalist UI"];
for (const [i, id] of [..."abcdefgh"].entries()) {
  const letter = id.toUpperCase();
  const card = document.createElement("article");
  card.dataset.id = id;
  card.innerHTML = `<a href="./${id}.html" target="_blank" rel="noopener"><div class="shot"><img loading="lazy" alt="Design ${letter}" src="${id}-wide.jpg"></div><strong>${letter} <small>${i < 4 ? "Opus 5.5" : "Astra 6.3"} · ${credits[i]}</small></strong><span>Open ↗</span></a><button type="button" aria-label="Select design ${letter}" aria-pressed="false">Select</button>`;
  card.querySelector("button").onclick = () => {
    if (choices.has(id)) choices.delete(id);
    else if (choices.size < 2) choices.add(id);
    update();
  };
  grid.append(card);
}
function update() {
  for (const card of grid.children) {
    const chosen = choices.has(card.dataset.id);
    const button = card.querySelector("button");
    card.hidden = comparing && !chosen;
    button.hidden = comparing;
    button.disabled = !chosen && choices.size === 2;
    button.setAttribute("aria-pressed", String(chosen));
    button.textContent = chosen ? "Selected" : "Select";
  }
  compare.textContent = comparing ? "Show all" : "Compare (" + choices.size + "/2)";
  compare.disabled = choices.size < 2;
  grid.classList.toggle("pair", comparing);
}
compare.onclick = () => {
  comparing = !comparing;
  update();
  grid.scrollIntoView({block:"start"});
};
document.querySelector("#reveal").onchange = e => grid.classList.toggle("credits",e.target.checked);
for (const b of document.querySelectorAll("[data-size]")) b.onclick = () => {
  for (const peer of document.querySelectorAll("[data-size]")) peer.setAttribute("aria-pressed",String(peer===b));
  grid.dataset.viewport = b.dataset.size;
  for (const card of grid.children) card.querySelector("img").src = card.dataset.id + "-" + b.dataset.size + ".jpg";
};
