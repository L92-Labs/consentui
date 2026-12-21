import { test, expect } from "@playwright/test";
import { gzipSync, deflateSync, brotliCompressSync } from "node:zlib";
import { decodedBody } from "../server/check-node.mjs";
import { isBannerAsset, inspectSite } from "../server/check-browser.mjs";
import { chromium } from "playwright";

test("CDNs returning compressed assets to the portable runner retain decoded bytes", async () => {
  const body = Buffer.from("const test = 'Confidentialité';".repeat(3000));
  for (const [type, compress] of [
    ["gzip", gzipSync],
    ["deflate", deflateSync],
    ["br", brotliCompressSync],
  ]) {
    const encoded = compress(body);
    const headers = new Headers({
      "content-encoding": type,
      "content-length": String(encoded.length),
    });
    const decoded = decodedBody(new Response(encoded).body, headers);
    expect(headers.has("content-length")).toBe(false);
    expect(headers.has("content-encoding")).toBe(false);
    expect(
      Buffer.from(await new Response(decoded).arrayBuffer()).equals(body),
    ).toBe(true);
  }
  expect(() =>
    decodedBody(
      new Response(body).body,
      new Headers({ "content-encoding": "unknown" }),
    ),
  ).toThrow("encoding");
});

test("only the two static DataGuard routes are replayed across origins", async () => {
  const cdn = "https://cdn.assets-dataguard.api-and-you.com";
  const allowed = [
    cdn + "/default/languages/dataguard.fr.json",
    cdn + "/default/templates/model.html",
  ];
  const blocked = [
    allowed[0] + "?visitor=private",
    allowed[1] + "/extra",
    cdn + "/default/languages/other.json",
    allowed[1].replace(".com/", ".com.example/"),
    "https://elsewhere.example/file.json",
  ];
  for (const url of allowed) expect(isBannerAsset(new URL(url))).toBe(true);
  for (const url of blocked) expect(isBannerAsset(new URL(url))).toBe(false);
  const origin = "https://fixture.example/";
  const visited = new Set();
  const read = async (u) => {
    visited.add(u.href);
    if (u.href === origin)
      return new Response(
        `<script>for (const path of ${JSON.stringify([...blocked, ...allowed])}) fetch(path).catch(()=>{});fetch("${allowed[0]}",{method:"POST"}).catch(()=>{});</script>`,
        { headers: { "content-type": "text/html" } },
      );
    return new Response("{}", {
      headers: {
        "access-control-allow-origin": "*",
        "content-type": "application/json",
      },
    });
  };
  const result = await inspectSite(new URL(origin), {
    launch: () => chromium.launch(),
    read,
    signal: AbortSignal.timeout(30000),
  });
  expect([...visited].sort()).toEqual([origin, ...allowed].sort());
  expect(result.skipped).toBeGreaterThanOrEqual((blocked.length + 1) * 3);
});
