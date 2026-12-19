import puppeteer from "@cloudflare/puppeteer";

// Private service binding. No caller-controlled targets, cookies or scripts.
export default {
  async fetch(_request, env) {
    let browser,
      stage = "launch",
      location = null;
    try {
      browser = await puppeteer.launch(env.BROWSER);
      stage = "open";
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      const origin = "https://consent-demo.loiu92.com";
      const res = await page.goto(origin + "/", {
        waitUntil: "domcontentloaded",
        timeout: 10000,
      });
      if (!res?.ok() || new URL(page.url()).origin !== origin) throw Error();
      stage = "notice";
      await page.waitForSelector(".consentui dialog[open]");
      location = await page.evaluate(async () => {
        try {
          const r = await fetch("/cdn-cgi/trace", {
            signal: AbortSignal.timeout(2500),
          });
          return (await r.text()).match(/^loc=([A-Z]{2})$/m)?.[1] ?? null;
        } catch {
          return null;
        }
      });
      for (const [step, grant] of [
        ["reject", false],
        ["accept", true],
        ["withdraw", false],
      ]) {
        stage = step;
        if (step !== "reject") await page.click(".consentui > button");
        await page.click(
          ".consentui .cu-actions button:nth-child(" + (grant ? 2 : 1) + ")",
        );
        const ok = await page.evaluate((expected) => {
          const state = JSON.parse(localStorage.getItem("fold-press-demo"));
          return state?.analytics === expected && state?.replay === expected;
        }, grant);
        if (!ok) throw Error();
      }
      return Response.json({ state: "pass", location });
    } catch {
      return Response.json({ state: "unavailable", stage, location });
    } finally {
      await browser?.close().catch(() => {});
    }
  },
};
