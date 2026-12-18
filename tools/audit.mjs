import { chromium } from "playwright";
import { vendors } from "../dist/index.js";
import { pathToFileURL } from "node:url";

export function identify(host) {
  return vendors.find((v) =>
    v.domains.some((d) => host === d || host.endsWith("." + d)),
  );
}

// Local operator supplies the URL. Neither HTTP nor MCP callers can select targets.
export async function audit(target) {
  const url = new URL(target);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw Error("Use a public page URL without credentials");
  const browser = await chromium.launch({
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C.UTF-8" },
  });
  try {
    const results = [];
    for (const scenario of ["initial", "reject", "accept", "withdraw"]) {
      const context = await browser.newContext({ serviceWorkers: "block" });
      const page = await context.newPage();
      const hosts = new Set();
      let complete = true;
      page.on("request", (request) => {
        const u = new URL(request.url());
        if (
          u.protocol.startsWith("http") &&
          (u.origin !== url.origin || identify(u.hostname))
        )
          hosts.add(u.hostname);
      });
      const res = await page.goto(url.href, {
        waitUntil: "domcontentloaded",
        timeout: 20000,
      });
      if (!res?.ok() || new URL(page.url()).origin !== url.origin)
        throw Error("Page failed to load or left configured origin");
      async function press(selector) {
        try {
          await page.locator(".consentui " + selector).click({ timeout: 3000 });
        } catch {
          complete = false;
        }
      }
      try {
        await page
          .locator(".consentui dialog[open]")
          .waitFor({ state: "visible", timeout: 6000 });
      } catch {
        complete = false;
      }
      if (scenario === "withdraw") {
        await press(".cu-actions button:nth-child(2)");
        await page.waitForTimeout(750);
        await press("> button");
        if (!(await page.locator(".consentui input:enabled:checked").count()))
          complete = false;
        hosts.clear();
      }
      if (scenario !== "initial")
        await press(
          ".cu-actions button:nth-child(" +
            (scenario === "accept" ? 2 : 1) +
            ")",
        );
      await page.waitForTimeout(1000);
      if (scenario !== "initial") {
        if (!(await page.locator(".consentui > button").isVisible()))
          complete = false;
        await press("> button");
        const correct = await page
          .locator(".consentui input:enabled")
          .evaluateAll(
            (inputs, accept) =>
              inputs.length > 0 && inputs.every((el) => el.checked === accept),
            scenario === "accept",
          );
        if (!correct) complete = false;
      }
      const storage = await page.evaluate(() => [
        ...Object.keys(localStorage),
        ...Object.keys(sessionStorage),
      ]);
      const cookies = (await context.cookies()).map((c) => c.name);
      const matches = [
        ...new Set(
          [...hosts]
            .map((h) => identify(h)?.name)
            .concat(
              vendors
                .filter((v) =>
                  v.cookies.some((prefix) =>
                    [...cookies, ...storage].some((k) => k.startsWith(prefix)),
                  ),
                )
                .map((v) => v.name),
            )
            .filter(Boolean),
        ),
      ];
      results.push({
        scenario,
        complete,
        hosts: [...hosts],
        cookies,
        storage,
        matches,
      });
      await context.close();
    }
    return {
      origin: url.origin,
      results,
      review: results.some(
        (r) => !r.complete || (r.scenario !== "accept" && r.matches.length > 0),
      ),
    };
  } finally {
    await browser.close();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const report = await audit(process.argv[2]);
  console.log(JSON.stringify(report, null, 2));
  if (report.review) process.exitCode = 1;
}
