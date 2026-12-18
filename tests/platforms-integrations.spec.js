import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import proxy from "../integrations/proxy/worker.js";

test("Google consent bridge defaults denied and maps direct choice", async ({
  page,
}) => {
  const html = await readFile("integrations/gtm/consent-bridge.html", "utf8");
  await page.setContent(html);
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("consentui:change", {
        detail: {
          analytics: true,
          marketing: false,
          replay: true,
          preferences: true,
        },
      }),
    ),
  );
  const calls = await page.evaluate(() =>
    window.dataLayer.map((x) => Array.from(x.length !== undefined ? x : [x])),
  );
  expect(calls[0][2].analytics_storage).toBe("denied");
  expect(calls[1][2]).toMatchObject({
    analytics_storage: "granted",
    ad_storage: "denied",
    functionality_storage: "granted",
  });
  expect(calls[2][0]).toMatchObject({
    event: "consentui_change",
    consentui_replay: true,
  });
});

test("framework loader shares script and resolves the instance", async ({
  page,
}) => {
  const loader = await readFile("integrations/vue/loader.js", "utf8");
  await page.goto("about:blank");
  await page.route("https://example.test/consent.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: "window.ConsentUI={ready:Promise.resolve({open(){window.opened=true}})}",
    }),
  );
  const result = await page.evaluate(async (source) => {
    const module = await import(
      URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
    );
    const [a, b] = await Promise.all([
      module.loadConsentUI("id", "https://example.test/consent.js"),
      module.loadConsentUI("id", "https://example.test/consent.js"),
    ]);
    a.open();
    let rejected = false;
    try {
      await module.loadConsentUI("other", "https://example.test/consent.js");
    } catch {
      rejected = true;
    }
    return [
      a === b,
      window.opened,
      document.querySelectorAll("script[data-consentui-loader]").length,
      rejected,
    ];
  }, loader);
  expect(result).toEqual([true, true, 1, true]);
});

test("proxy forwards public API and rejects unrelated routes", async () => {
  const original = globalThis.fetch;
  let forwarded;
  globalThis.fetch = async (request) => {
    forwarded = request;
    return new Response("ok");
  };
  try {
    const response = await proxy.fetch(
      new Request(
        "https://consent.example.com/api/public/aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa",
        {
          method: "POST",
          headers: { origin: "https://example.com" },
          body: "hello",
        },
      ),
    );
    expect(response.status).toBe(200);
    expect(forwarded.url).toBe(
      "https://consentui-beta.loiu92.workers.dev/api/public/aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa",
    );
    expect(forwarded.headers.get("origin")).toBe("https://example.com");
    expect(await forwarded.text()).toBe("hello");
    expect(
      (
        await proxy.fetch(
          new Request("https://consent.example.com/api/projects"),
        )
      ).status,
    ).toBe(404);
  } finally {
    globalThis.fetch = original;
  }
});
