import { vendors } from "../public/index.js";
// The browser is isolated from dashboard cookies and credentials. Never return HTML.
export async function snapshot({ origin, width, path, discover }, launch) {
  if (
    ![375, 768, 1024, 1440].includes(width) ||
    typeof path !== "string" ||
    !/^\/(?!\/)[^?#\\\s]{0,300}$/.test(path)
  )
    return null;
  const target = new URL(path, origin);
  if (
    target.origin !== origin ||
    target.protocol !== "https:" ||
    target.port ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(target.hostname) ||
    /\.(local|internal|localhost|test|invalid|example)$/i.test(target.hostname)
  )
    return null;
  const browser = await launch(target.hostname);
  try {
    const page = await browser.newPage();
    await page.setViewport({
      width,
      height: width === 375 ? 812 : 900,
      isMobile: width === 375,
    });
    await page.setRequestInterception(true);
    const found = new Set();
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (discover && url.protocol === "https:") {
        for (const vendor of vendors)
          if (
            vendor.domains.some(
              (d) => url.hostname === d || url.hostname.endsWith("." + d),
            )
          )
            found.add(vendor.name);
      }
      const ok =
        url.protocol === "https:" &&
        req.method() === "GET" &&
        (req.resourceType() === "document"
          ? url.origin === origin && req.frame() === page.mainFrame()
          : ["stylesheet", "image", "font", "script"].includes(
              req.resourceType(),
            ) && !/\/(consent|gtag|gtm)\.js$/i.test(url.pathname));
      (ok ? req.continue() : req.abort()).catch(() => {});
    });
    const response = await page.goto(target.href, {
      waitUntil: "domcontentloaded",
      timeout: 10000,
    });
    if (!response?.ok() || new URL(page.url()).origin !== origin) return null;
    await page
      .waitForNetworkIdle({ idleTime: 350, timeout: 2500 })
      .catch(() => {});
    if (new URL(page.url()).origin !== origin) return null;
    if (discover) {
      const design = await page.evaluate(() => {
        const family = getComputedStyle(document.body).fontFamily.toLowerCase();
        const font = family.includes("monospace")
          ? "mono"
          : /\b(georgia|times|serif)\b/.test(
                family.replaceAll("sans-serif", ""),
              )
            ? "serif"
            : "system";
        for (const el of document.querySelectorAll(
          "button,a[href],[role=button]",
        )) {
          const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(
            getComputedStyle(el).backgroundColor,
          );
          if (match && el.getClientRects().length)
            return {
              font,
              accent:
                "#" +
                match
                  .slice(1)
                  .map((n) => Number(n).toString(16).padStart(2, "0"))
                  .join(""),
            };
        }
        return { font };
      });
      return {
        origin,
        suggestions: {
          vendors: [...found].map((name) => ({ name })),
          cookies: [],
          font: ["mono", "serif", "system"].includes(design?.font)
            ? design.font
            : "system",
          accent:
            typeof design?.accent === "string" &&
            /^#[0-9a-f]{6}$/.test(design.accent)
              ? design.accent
              : undefined,
        },
      };
    }
    await page.evaluate(() =>
      document
        .querySelectorAll(".consentui, .cu-center")
        .forEach((node) => node.remove()),
    );
    return await page.screenshot({ type: "jpeg", quality: 78 });
  } finally {
    await browser.close();
  }
}
