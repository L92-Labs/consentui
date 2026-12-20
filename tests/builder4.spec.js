import { test, expect } from "@playwright/test";
import { validBrand, auditBrand, contrastWithWhite, textContrast } from "../public/index.js";
import { looks, looks20, looks4 } from "../public/looks.js";

// Builder 4 alpha.3: 100+ distinct, valid, legible templates.
test("gallery reaches 100+ distinct valid templates with looks4 before Dusk", () => {
  expect(looks.length).toBeGreaterThanOrEqual(100);
  expect(looks.at(-1).name).toBe("Dusk");
  expect(looks.slice(-1 - looks4.length, -1)).toEqual(looks4);
  expect(looks.indexOf(looks20.at(-1)) + 1).toBe(looks.indexOf(looks4[0]));
  expect(new Set(looks.map((l) => l.name)).size).toBe(looks.length);
  const sigs = looks.map((l) => JSON.stringify([l.theme, l.position, l.brand]));
  expect(new Set(sigs).size).toBe(looks.length);
  for (const l of looks4) {
    expect(validBrand(l.brand), l.name).toBeTruthy();
    expect(auditBrand(l.brand, l.theme).filter((f) => f.level === "fail"), l.name).toEqual([]);
    expect(contrastWithWhite(l.brand.accent), l.name).toBeGreaterThanOrEqual(4.5);
    if (l.brand.surface) expect(textContrast(l.brand.surface, l.brand.ink), l.name).toBeGreaterThanOrEqual(7);
  }
  expect(new Set(looks4.map((l) => l.brand.layout)).size).toBe(7);
  expect(new Set(looks4.map((l) => l.theme))).toEqual(new Set(["light", "dark", "auto"]));
});
