import { test, expect } from "@playwright/test";
test("managed tags stay off until granted and reload after withdrawal", async ({
  page,
}) => {
  const requested = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/tags.js")
      return route.fulfill({ path: "public/tags.js" });
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><body><script type="text/plain" data-consent="analytics marketing" data-src="/combo.js"></script><script type="text/plain" data-consent="unknown">window.bad=true</script>',
      });
    requested.push(url.hostname + url.pathname);
    return route.fulfill({
      contentType: "application/javascript",
      body: "/* intercepted */",
    });
  });
  await page.goto("https://test.example/");
  await page.evaluate(async () => {
    const { consentTags } = await import("/tags.js");
    window.reloaded = false;
    window.change = consentTags(
      {
        ga4: "G-123456",
        posthog: "phc_12345678901234",
        posthogRegion: "eu",
        posthogReplay: true,
        meta: "123456789",
        gtm: "GTM-ABCDE",
        gtmAnalyticsOnly: true,
        plausible: "pa-1234",
        clarity: "abcdef",
      },
      () => (window.reloaded = true),
    );
    window.change({
      analytics: false,
      replay: false,
      marketing: false,
      preferences: false,
    });
  });
  expect(requested).toEqual([]);
  await page.evaluate(() =>
    window.change({ analytics: true, marketing: false, replay: false }),
  );
  await expect.poll(() => requested.length).toBe(4);
  expect(requested).toContain("eu-assets.i.posthog.com/static/array.js");
  expect(requested.some((s) => /facebook|clarity|combo/.test(s))).toBe(false);
  await page.evaluate(() => {
    for (let i = 0; i < 2; i++)
      window.change({ analytics: true, marketing: true, replay: true });
  });
  await expect.poll(() => requested.length).toBe(7);
  expect(requested).toContain("test.example/combo.js");
  expect(await page.evaluate(() => window.bad)).toBeUndefined();
  await page.evaluate(() =>
    window.change({ analytics: false, replay: false, marketing: false }),
  );
  await expect.poll(() => page.evaluate(() => window.reloaded)).toBe(true);
  expect(await page.evaluate(() => window["ga-disable-G-123456"])).toBe(true);
  expect(await page.evaluate(() => window.posthog.at(-1)[0])).toBe(
    "opt_out_capturing",
  );
});
test("GTM needs full permission unless the container is explicitly scoped", async ({
  page,
}) => {
  await page.route("**/*", (r) =>
    r.request().url().endsWith("/tags.js")
      ? r.fulfill({ path: "public/tags.js" })
      : r.fulfill({ body: "<html></html>", contentType: "text/html" }),
  );
  await page.goto("https://test.example/");
  expect(
    await page.evaluate(async () => {
      const { consentTags } = await import("/tags.js");
      consentTags({ gtm: "GTM-ABCDE" })({
        analytics: true,
        marketing: false,
        replay: true,
        preferences: true,
      });
      return document.scripts.length;
    }),
  ).toBe(0);
});
test("Google tag loader classification uses destination IDs without reporting query parameters", async () => {
  const { requestVendor } = await import("../tools/audit.mjs");
  for (const [path, vendor] of [
    ["gtag/js?id=G-ABC", "Google Analytics"],
    ["gtag/js?id=AW-123", "Google Ads"],
    ["gtm.js?id=GTM-ABC", "Google Tag Manager"],
  ])
    expect(
      requestVendor(new URL("https://www.googletagmanager.com/" + path)),
    ).toBe(vendor);
});
test("each new PostHog grant opts back in before replay", async ({ page }) => {
  await page.route("**/*", (r) =>
    r.request().url().endsWith("/tags.js")
      ? r.fulfill({ path: "public/tags.js" })
      : r.fulfill({
          body: "",
          contentType:
            r.request().resourceType() === "script"
              ? "text/javascript"
              : "text/html",
        }),
  );
  await page.goto("https://test.example/");
  for (let pass = 0; pass < 2; pass++) {
    const calls = await page.evaluate(async () => {
      const { consentTags } = await import("/tags.js");
      const apply = consentTags(
        { posthog: "phc_1234567890123", posthogReplay: true },
        () => {},
      );
      apply({ analytics: true, replay: true });
      const granted = window.posthog.map((entry) => entry[0]);
      apply({ analytics: false, replay: false });
      return [granted, window.posthog.map((entry) => entry[0])];
    });
    expect(calls).toEqual([
      ["opt_in_capturing", "startSessionRecording"],
      ["stopSessionRecording", "opt_out_capturing"],
    ]);
    await page.reload();
  }
});

test("malformed script URLs do not lose withdrawal tracking for valid scripts", async ({
  page,
}) => {
  await page.route("**/*", (r) =>
    r.request().url().endsWith("/tags.js")
      ? r.fulfill({ path: "public/tags.js" })
      : r.fulfill({
          contentType: "text/html",
          body: '<body><script type="text/plain" data-consent="analytics">window.didRun=true</script><script type="text/plain" data-consent="analytics" data-src="https://["></script>',
        }),
  );
  await page.goto("https://test.example/");
  await page.evaluate(async () => {
    const { consentTags } = await import("/tags.js");
    const apply = consentTags({}, () => (window.didReload = true));
    apply({ analytics: true });
    apply({ analytics: false });
  });
  await expect
    .poll(() => page.evaluate(() => window.didRun && window.didReload))
    .toBe(true);
});
