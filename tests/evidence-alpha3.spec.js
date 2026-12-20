import { test, expect } from "@playwright/test";
import { countryEvidence } from "../public/evidence.js";
import { markets } from "../public/index.js";

const g = (dimension, label, total, granted) => ({ dimension, label, total, granted });

test("country evidence ties suggestions to recorded data and never invents values", () => {
  const report = countryEvidence({
    groups: [
      g("Country", "FR", 40, 8),
      g("Country", "TW", 20, 18),
      g("Country", "ZZ", 3, 3),
      g("Language", "fr", 40, 8),
      g("Language", "zh-Hant", 20, 18),
      g("Language", "en", 3, 3),
    ],
    config: { copy: { fr: { title: "x" } }, rules: [{ regions: ["FR"] }], purposes: ["analytics", "marketing"], expiresInDays: 90 },
    markets,
  });
  const fr = report.rows.find((r) => r.code === "FR"),
    tw = report.rows.find((r) => r.code === "TW"),
    zz = report.rows.find((r) => r.code === "ZZ");
  expect(report.total).toBe(63);
  expect(fr.notes.some((n) => n.includes("Regional overrides"))).toBe(false);
  expect(fr.notes.some((n) => n.startsWith("Any-grant rate 20.0%"))).toBe(true);
  expect(tw.notes.some((n) => n.includes("TW override"))).toBe(true);
  expect(tw.notes.some((n) => n.includes("zh-Hant") && n.includes("reviewed"))).toBe(true);
  expect(zz).toMatchObject({ market: "Not in catalogue", sample: "Below 10 decisions", notes: [] });
  expect(report.untranslated).toEqual([{ locale: "zh-Hant", total: 20 }]);
  expect(report.guidance[0]).toContain("Simulate GPC");
  expect(report.guidance[1]).toContain("90 days");
  expect(report.regional.reduce((n, r) => n + r.total, 0)).toBe(63);
  for (const r of report.rows)
    for (const n of r.notes) expect(n).not.toMatch(/complian|legal|approved|automatic/i);
});

test("empty data yields no suggestions", () => {
  const report = countryEvidence({ groups: [], config: {}, markets });
  expect(report.rows).toEqual([]);
  expect(report.untranslated).toEqual([]);
  expect(report.guidance[0]).toContain("no marketing purpose");
  expect(report.guidance[1]).toContain("180 days");
});
