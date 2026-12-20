// Load once before the WordPress plugin's deferred loader. No cart payloads.
(() => {
  let allowed = false;
  window.addEventListener("consentui:change", ({ detail }) => {
    allowed = detail?.analytics === true;
  });
  document.addEventListener("wc-blocks_added_to_cart", () => {
    if (allowed) window.dispatchEvent(new Event("store:cart-analytics"));
  });
})();
