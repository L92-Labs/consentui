const form = document.querySelector(".catalog form");
const search = form.querySelector("input");
const category = form.querySelector("select");
const statusLine = document.querySelector(".catalog [role=status]");
const items = [...document.querySelectorAll(".entries article")];
function filter() {
  const words = search.value.trim().toLowerCase().split(/\s+/);
  let count = 0;
  for (const item of items) {
    const text = item.textContent.toLowerCase();
    item.hidden =
      Boolean(category.value && category.value !== item.dataset.group) ||
      !words.every((word) => text.includes(word));
    if (!item.hidden) count++;
  }
  statusLine.textContent = count
    ? count + " of " + items.length + " detection entries"
    : "No matches. Try a different host, storage name or category.";
}
form.hidden = false;
form.oninput = filter;
form.onsubmit = (e) => e.preventDefault();
form.onreset = () => queueMicrotask(filter);
window.addEventListener("hashchange", () => {
  const target = document.getElementById(location.hash.slice(1));
  if (target?.hidden && items.includes(target)) {
    form.reset();
    queueMicrotask(() => target.scrollIntoView());
  }
});
filter();
