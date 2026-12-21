// Recognized CMPs. Every selector is a vendor-owned id or class, scoped to the
// vendor's own banner or preference-center root, so a lookalike class on an
// unrelated page button cannot match. Reopen launchers live outside the
// banner and must be vendor ids/classes. Missing keys mean "not supported":
// the generic label path or "unobserved" applies instead.
export const CMPS = {
  onetrust: {
    root: "#onetrust-banner-sdk,#onetrust-pc-sdk",
    accept: "#onetrust-accept-btn-handler,#accept-recommended-btn-handler",
    reject: "#onetrust-reject-all-handler,.ot-pc-refuse-all-handler",
    reopen: "#ot-sdk-btn.ot-sdk-show-settings,.ot-sdk-show-settings",
    withdraw: ".ot-pc-refuse-all-handler,#onetrust-reject-all-handler",
  },
  didomi: {
    root: "#didomi-notice,.didomi-popup-container",
    accept: "#didomi-notice-agree-button",
    reject: "#didomi-notice-disagree-button",
    reopen: ".didomi-popup-open",
    withdraw:
      ".didomi-components-button--secondary[data-testid=disagree-button],#didomi-notice-disagree-button",
  },
  cookiebot: {
    root: "#CybotCookiebotDialog",
    accept: "#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll,#CybotCookiebotDialogBodyButtonAccept",
    reject: "#CybotCookiebotDialogBodyButtonDecline",
    reopen: "#CookiebotWidget .CookiebotWidget-logo",
    withdraw: "#CybotCookiebotDialogBodyButtonDecline",
  },
  axeptio: {
    root: "#axeptio_overlay",
    accept: "#axeptio_btn_acceptAll",
    reject: "#axeptio_btn_dismiss",
    reopen: "#axeptio_main_button",
    withdraw: "#axeptio_btn_dismiss",
  },
  // Usercentrics renders inside an open shadow root on these hosts.
  usercentrics: {
    root: "#uc-center-container,[data-testid=uc-default-banner],#uc-main-dialog",
    hosts: ["#usercentrics-root", "#usercentrics-cmp-ui"],
    accept: "[data-testid=uc-accept-all-button]",
    reject: "[data-testid=uc-deny-all-button]",
    withdraw: "[data-testid=uc-deny-all-button]",
    // No stable launcher id: reopen falls back to the generic label path.
  },
  complianz: {
    root: ".cmplz-cookiebanner",
    accept: ".cmplz-accept",
    reject: ".cmplz-deny",
    reopen: ".cmplz-manage-consent",
    withdraw: ".cmplz-deny",
  },
  cookieyes: {
    root: ".cky-consent-container,.cky-preference-center,.cky-modal",
    accept: ".cky-btn-accept",
    reject: ".cky-btn-reject",
    reopen: ".cky-btn-revisit-wrapper .cky-btn-revisit",
    withdraw: ".cky-btn-reject",
  },
  iubenda: {
    root: "#iubenda-cs-banner",
    accept: ".iubenda-cs-accept-btn",
    reject: ".iubenda-cs-reject-btn",
    // The preferences link is an <a>; links are never clicked.
    withdraw: ".iubenda-cs-reject-btn",
  },
};

// Vendor ids (#onetrust-…, #axeptio_…) are unique and stay global, as before.
// Classes and test ids are generic enough to need the vendor root.
const scoped = (root, sel) =>
  sel
    .split(",")
    .map((s) => s.trim())
    .flatMap((s) =>
      /^#[\w-]+$/.test(s) ? [s] : root.split(",").map((r) => `${r.trim()} ${s}`),
    )
    .join(",");

export function cmpControls(key) {
  return Object.values(CMPS)
    .filter((c) => c[key])
    .map((c) => (key === "reopen" ? c.reopen : scoped(c.root, c[key])))
    .join(",");
}

export const cmpRoots = Object.values(CMPS).map((c) => c.root).join(",");
export const shadowHosts = Object.values(CMPS).flatMap((c) => c.hosts ?? []);
