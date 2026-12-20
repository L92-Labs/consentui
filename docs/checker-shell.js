// Checker hero: draws the illustrative request waveform and moves its cursor.
// Static sample only. It reads no scan data and makes no requests.
(() => {
  const svg = document.querySelector(".cs-wave");
  if (!svg) return;
  const NS = "http://www.w3.org/2000/svg";
  const lines = svg.querySelector("#cs-lines");
  const measure = svg.querySelector("#cs-measure");
  const cursor = svg.querySelector("#cs-cursor");
  const pointer = svg.querySelector("#cs-pointer");
  const label = svg.querySelector("#cs-event");
  const time = svg.querySelector("#cs-time");
  const buttons = document.querySelectorAll("[data-cs-event]");
  const events = [
    [128, "Page load"],
    [235, "Google Analytics"],
    [395, "Banner shown"],
  ];

  const bump = (x, m, w) => Math.exp(-(((x - m) / w) ** 2));
  const y = (x, t) =>
    203 +
    39 * t -
    (32 + 15 * t) * bump(x, 98 + 61 * t, 45) -
    (135 - 74 * t) * bump(x, 235 - 76 * t, 54 + 25 * t) -
    (45 + 62 * t) * bump(x, 400 - 92 * t, 53 + 68 * t) -
    20 * bump(x, 484 + 18 * t, 46) +
    9 * Math.sin(x / 37 + t * 5);

  const el = (name, attrs, text) => {
    const node = document.createElementNS(NS, name);
    for (const key in attrs) node.setAttribute(key, attrs[key]);
    if (text) node.textContent = text;
    return node;
  };

  const waves = document.createDocumentFragment();
  for (let i = 0; i <= 52; i++) {
    let d = "";
    for (let x = 0; x <= 560; x += 2)
      d += (x ? "L" : "M") + x + "," + y(x, i / 52).toFixed(2);
    waves.append(el("path", { d, opacity: (0.45 + (0.4 * i) / 52).toFixed(3) }));
  }
  lines.append(waves);

  const ticks = document.createDocumentFragment();
  for (let i = 0; i <= 80; i++) {
    const x = i * 7;
    const major = i % 20 === 0;
    const tick = el("path", {
      class: "cs-tick",
      d: "M" + x + " 267v-" + (major ? 173 : i % 4 ? 4 : 9),
    });
    if (major) tick.setAttribute("stroke-dasharray", "2 5");
    ticks.append(tick);
    if (major)
      ticks.append(
        el(
          "text",
          {
            class: "cs-tlabel",
            x,
            y: 289,
            "text-anchor": i === 0 ? "start" : i === 80 ? "end" : "middle",
          },
          (i / 40).toFixed(1) + " s",
        ),
      );
  }
  measure.append(ticks);

  function move(index) {
    const [x, text] = events[index];
    cursor.style.transform = "translateX(" + x + "px)";
    pointer.setAttribute("cy", y(x, 0).toFixed(2));
    label.textContent = text;
    time.textContent = (x / 280).toFixed(2) + " s";
    buttons.forEach((b) =>
      b.setAttribute("aria-pressed", String(Number(b.dataset.csEvent) === index)),
    );
  }

  buttons.forEach((b) =>
    b.addEventListener("click", () => move(Number(b.dataset.csEvent))),
  );
  move(1);
})();

document.querySelector('a[href="#scan-disclosure"]').addEventListener("click", () => {
  document.getElementById("scan-disclosure").open = true;
});
