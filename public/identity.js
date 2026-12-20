// Self-hosted deployments can change these public, instance-wide settings.
// Never put credentials in a static asset.
const identity = { name: "ConsentUI", support: "", hideProductLinks: false };
if (identity.name !== "ConsentUI") {
  document.title = document.title.replace("ConsentUI", () => identity.name);
  const brand = document.querySelector(".brand,.service-brand");
  if (brand) {
    for (const child of [...brand.childNodes])
      if (child.nodeType === Node.TEXT_NODE) child.remove();
    const text = document.createElement("span");
    text.className = "brand-name";
    text.textContent = identity.name;
    text.title = identity.name;
    brand.append(text);
  }
}
const foot = document.querySelector("footer.foot");
if (foot) {
  if (identity.hideProductLinks)
    for (const a of foot.querySelectorAll("a"))
      if (a.origin !== location.origin || a.pathname === "/editions.html")
        a.remove();
  if (/^https:\/\//i.test(identity.support)) {
    const a = document.createElement("a");
    a.href = identity.support;
    a.textContent = "Support";
    foot.append(a);
  }
}
