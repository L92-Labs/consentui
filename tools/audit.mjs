import { chromium } from "playwright";
import { vendors } from "../dist/index.js";
import { pathToFileURL } from "node:url";
import { analyticsOnly, scenarios, violationsFor } from "../server/monitor.mjs";

export function identify(host) {
  return vendors.find((v) =>
    v.domains.some((d) => host === d || host.endsWith("." + d)),
  );
}

export function requestVendor(u) {
  const vendor = identify(u.hostname)?.name;
  if (vendor === "Google Tag Manager" && u.pathname === "/gtag/js") {
    const id = u.searchParams.get("id") || "";
    if (/^G-[A-Z0-9]+$/.test(id)) return "Google Analytics";
    if (id.startsWith("AW-")) return "Google Ads";
  }
  return vendor;
}

function union(...lists) {
  return [...new Set(lists.flat())];
}

function fromKey(key) {
  return vendors.find((vendor) =>
    vendor.cookies.some((prefix) => key.startsWith(prefix)),
  );
}

async function inspect(page, context, seenHosts, observed) {
  const storage = await page.evaluate(() => [
    ...Object.keys(localStorage),
    ...Object.keys(sessionStorage),
  ]);
  const cookies = (await context.cookies()).map(({ name }) => name);
  const hosts = [...seenHosts];
  const matches = union(
    [...observed],
    [...cookies, ...storage].map((key) => fromKey(key)?.name),
  ).filter(Boolean);
  return { hosts, storage, cookies, matches };
}

export function scanOptions(env) {
  let knownVendors;
  if (env.CONSENTUI_KNOWN_VENDORS) {
    try {
      knownVendors = JSON.parse(env.CONSENTUI_KNOWN_VENDORS);
    } catch {
      throw Error("Known vendors must be a JSON array of catalog vendor names");
    }
  }
  return {
    observationMs: env.CONSENTUI_OBSERVATION_MS
      ? Number(env.CONSENTUI_OBSERVATION_MS)
      : undefined,
    analyticsOnly: env.CONSENTUI_ANALYTICS_ONLY !== "false",
    knownVendors,
  };
}

// Local operator supplies the URL. Neither HTTP nor MCP callers can select targets.
export async function audit(target, options = {}) {
  const url = new URL(target);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw Error("Use a public page URL without credentials");
  const {
    observationMs = 3000,
    knownVendors,
    analyticsOnly: checkAnalytics = true,
  } = options;
  if (
    !Number.isInteger(observationMs) ||
    observationMs < 250 ||
    observationMs > 15000
  )
    throw Error("Observation must be between 250 and 15000 ms");
  if (
    knownVendors !== undefined &&
    (!Array.isArray(knownVendors) ||
      !knownVendors.every((name) =>
        vendors.some((vendor) => vendor.name === name),
      ))
  )
    throw Error("Known vendors must be a JSON array of catalog vendor names");

  const browser = await chromium.launch({
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C.UTF-8" },
  });
  try {
    const results = [];
    const planned = checkAnalytics ? [...scenarios, analyticsOnly] : scenarios;
    for (const scenario of planned) {
      const context = await browser.newContext({ serviceWorkers: "block" });
      try {
        const page = await context.newPage();
        const hosts = new Set(),
          observed = new Set();
        let complete = true;
        page.on("request", (request) => {
          const u = new URL(request.url());
          if (
            ["https:", "http:"].includes(u.protocol) &&
            (u.origin !== url.origin || identify(u.hostname))
          ) {
            hosts.add(u.hostname);
            const name = requestVendor(u);
            if (name) observed.add(name);
          }
        });
        const res = await page.goto(url.href, {
          waitUntil: "domcontentloaded",
          timeout: 20000,
        });
        if (!res?.ok() || new URL(page.url()).origin !== url.origin)
          throw Error("Page failed to load or left configured origin");

        async function press(selector) {
          try {
            await page
              .locator(".consentui " + selector)
              .click({ timeout: 3000 });
          } catch {
            complete = false;
          }
        }

        const action = (position) =>
          ".cu-actions button:nth-child(" + position + ")";
        const inputs = page.locator(".consentui .cu-fields input:enabled");
        const analytics = page.locator(
          '.consentui .cu-fields input[name="analytics"]:enabled',
        );
        try {
          await page
            .locator(".consentui dialog[open]")
            .waitFor({ state: "visible", timeout: 6000 });
        } catch {
          complete = false;
        }
        if (scenario === analyticsOnly && !(await analytics.count())) continue;
        if (scenario === "withdraw") {
          await press(action(2));
          await page.waitForTimeout(observationMs);
          await press("> button");
          if (!(await page.locator(".consentui input:enabled:checked").count()))
            complete = false;
          hosts.clear();
          observed.clear();
        }
        if (scenario === analyticsOnly) {
          await press(action(3));
          const others = page.locator(
            '.consentui .cu-fields input:enabled:checked:not([name="analytics"])',
          );
          try {
            await analytics.check({ timeout: 3000 });
            for (let count = await others.count(); count > 0; count--)
              await others.first().uncheck({ timeout: 3000 });
            await press(action(4));
          } catch {
            complete = false;
          }
        } else if (scenario !== "initial") {
          await press(action(scenario === "accept" ? 2 : 1));
        }

        const checkpointMs = Math.min(500, Math.floor(observationMs / 2));
        await page.waitForTimeout(checkpointMs);
        const early = await inspect(page, context, hosts, observed);
        await page.waitForTimeout(observationMs - checkpointMs);
        const late = await inspect(page, context, hosts, observed);

        if (new URL(page.url()).origin !== url.origin)
          throw Error("Page left configured origin during observation");

        if (scenario !== "initial") {
          if (!(await page.locator(".consentui > button").isVisible()))
            complete = false;
          await press("> button");
          const correct = await inputs.evaluateAll(
            (fields, choice) =>
              fields.length > 0 &&
              (choice !== "analytics-only" ||
                fields.some((field) => field.name === "analytics")) &&
              fields.every(
                (field) =>
                  field.checked ===
                  (choice === "accept" ||
                    (choice === "analytics-only" &&
                      field.name === "analytics")),
              ),
            scenario,
          );
          if (!correct) complete = false;
        }
        const granted =
          scenario === "accept"
            ? await inputs.evaluateAll((fields) =>
                fields.filter((f) => f.checked).map((f) => f.name),
              )
            : undefined;
        const matches = union(early.matches, late.matches);
        results.push({
          scenario,
          complete,
          hosts: union(early.hosts, late.hosts),
          cookies: union(early.cookies, late.cookies),
          storage: union(early.storage, late.storage),
          matches,
          delayedMatches: late.matches.filter(
            (name) => !early.matches.includes(name),
          ),
          granted,
          violations: violationsFor(scenario, matches, granted),
        });
      } finally {
        await context.close();
      }
    }

    const matches = union(...results.map((result) => result.matches));
    const cookies = union(...results.map((result) => result.cookies));
    const newVendors = knownVendors
      ? matches.filter((name) => !knownVendors.includes(name))
      : [];
    return {
      origin: url.origin,
      results,
      suggestions: {
        vendors: vendors
          .filter(({ name }) => matches.includes(name))
          .map(({ name, purpose }) => ({ name, purpose })),
        cookies: cookies.map((name) => {
          const vendor = fromKey(name);
          return {
            name,
            vendor: vendor?.name ?? null,
            purpose: vendor?.purpose ?? "review",
          };
        }),
      },
      newVendors,
      review:
        newVendors.length > 0 ||
        results.some((r) => !r.complete || r.violations.length > 0),
    };
  } finally {
    await browser.close();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const report = await audit(process.argv[2], scanOptions(process.env));
  console.log(JSON.stringify(report, null, 2));
  if (report.review) process.exitCode = 1;
}
