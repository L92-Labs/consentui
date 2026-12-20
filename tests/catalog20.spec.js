import { test, expect } from "@playwright/test";
import { observedRows } from "../public/catalog20.js";
import { vendorInfo } from "../public/catalog19.js";
import {
  identify,
  requestVendor,
  scanVendors,
  fromKey,
} from "../public/signals.js";

test("observed hosts identify the expected entities across all six source categories", () => {
  for (const [host, name, purpose] of [
    ["ping.chartbeat.net", "Chartbeat", "analytics"],
    ["scripts.withcabin.com", "Cabin", "analytics"],
    ["cm.adform.net", "Adform", "marketing"],
    ["cdn.permutive.com", "Permutive", "marketing"],
    ["cdnwidget.judge.me", "Judge.me", "marketing"],
    ["code.jivosite.com", "Jivochat", "review"],
    ["fundingchoicesmessages.google.com", "Google FundingChoices", "review"],
    ["cdn.tagcommander.com", "TagCommander", "review"],
  ]) {
    expect(identify(host)).toMatchObject({ name, purpose });
    expect(requestVendor(new URL(`https://${host}/?sample=1`))).toBe(name);
  }
});

test("observations do not claim sibling hosts, shared infrastructure or storage", () => {
  for (const url of [
    "https://chartbeat.com/",
    "https://www.chartbeat.com/",
    "https://docs.permutive.com/",
    "https://judge.me/",
    "https://www.google.com/",
    "https://unrelated.cloudfront.net/",
    "https://example.org/ping.chartbeat.net?target=https://cm.adform.net",
    "https://ping.chartbeat.net@example.org/",
    "https://notping.chartbeat.net/",
    "https://cm.adform.net.invalid/",
  ])
    expect(requestVendor(new URL(url)), url).toBeUndefined();
  for (const key of ["chartbeat", "permutive", "adform", "user_id"])
    expect(fromKey(key), key).toBeUndefined();
});

test("source links stay pinned and no observed host shadows another detector", () => {
  const seen = new Set();
  const hosts = new Set();
  const source =
    "https://github.com/patrickhulce/third-party-web/blob/a631d7a773c9338a20446ba0d106fabc0f87b732/data/entities.js#L";
  for (const [name, , domains, cookies, url] of observedRows) {
    expect(vendorInfo[name].url).toBe(url);
    expect(url.startsWith(source)).toBe(true);
    expect(url.slice(source.length)).toMatch(/^[1-9]\d*$/);
    expect(seen.has(url)).toBe(false);
    seen.add(url);
    expect(cookies).toEqual([]);
    expect(vendorInfo[name]).not.toHaveProperty("retention");
    for (const host of domains) {
      expect(hosts.has(host), host).toBe(false);
      hosts.add(host);
      const owners = scanVendors.filter((vendor) =>
        vendor.domains.some(
          (d) => d === host || d.endsWith("." + host) || host.endsWith("." + d),
        ),
      );
      expect(
        owners.map((v) => v.name),
        host,
      ).toEqual([name]);
    }
  }
  expect(seen.size).toBe(321);
  expect(hosts.size).toBe(562);
});

test("indexed host lookup preserves catalog precedence and DNS boundaries", () => {
  expect(identify("a.".repeat(2000) + "ping.chartbeat.net")?.name).toBe(
    "Chartbeat",
  );
  expect(identify("a.".repeat(2000) + "xping.chartbeat.net")).toBeUndefined();
  for (const vendor of scanVendors)
    for (const domain of vendor.domains)
      for (const host of [
        domain,
        "a.b." + domain,
        "fake" + domain,
        domain + ".invalid",
      ]) {
        const original = scanVendors.find((v) =>
          v.domains.some((d) => host === d || host.endsWith("." + d)),
        );
        expect(identify(host), host).toBe(original);
      }
});
