import { createHash } from "node:crypto";
import { lstat, readFile, writeFile } from "node:fs/promises";
import { resolve, basename } from "node:path";

const devices = new Map([
  ["desktop", [1440, 900]],
  ["tablet", [820, 1180]],
  ["mobile", [390, 844]],
]);

function rows(raw, max, label) {
  if (!raw) return [];
  let value;
  try {
    value = JSON.parse(raw);
  } catch {}
  if (!Array.isArray(value) || !value.length || value.length > max)
    throw Error("Invalid monitor " + label);
  return value;
}

export function profiles(env) {
  const labels = new Set();
  return rows(env.CONSENTUI_PROFILES, 6, "profiles").map((entry) => {
    const { locale, device, timeZone } = entry ?? {};
    if (
      !devices.has(device) ||
      typeof locale !== "string" ||
      !/^[a-z]{2}-[A-Z]{2}$/.test(locale) ||
      typeof timeZone !== "string" ||
      !/^([A-Za-z_]+\/){1,2}[A-Za-z_+-]+$|^UTC$/.test(timeZone) ||
      Object.keys(entry).some(
        (k) => !["device", "locale", "timeZone"].includes(k),
      )
    )
      throw Error("Invalid monitor profile");
    try {
      new Intl.DateTimeFormat(locale, { timeZone });
    } catch {
      throw Error("Invalid monitor time zone");
    }
    const runner = [env.CONSENTUI_RUNNER || "local", locale, device].join("-");
    if (runner.length > 32 || labels.has(runner))
      throw Error("Use distinct short runner labels");
    labels.add(runner);
    const [width, height] = devices.get(device);
    return {
      runner,
      browserContext: {
        locale,
        timezoneId: timeZone,
        viewport: { width, height },
        hasTouch: device !== "desktop",
        isMobile: device !== "desktop",
      },
    };
  });
}

// Read-only transitions. Verify an actual, explicitly marked link before
// navigating with GET. Never run click handlers, form actions or arbitrary JS.
export function journey(env, options) {
  const steps = rows(env.CONSENTUI_JOURNEY, 4, "journey");
  if (!steps.length) return;
  if (options.discover || options.paths?.length)
    throw Error("Use a single start page for a journey");
  for (const step of steps) {
    if (
      !step ||
      typeof step.path !== "string" ||
      !/^\/(?!\/)[a-zA-Z0-9/_-]{1,150}$/.test(step.path) ||
      typeof step.marker !== "string" ||
      !/^[-a-zA-Z0-9_]{1,40}$/.test(step.marker) ||
      Object.keys(step).some((k) => !["path", "marker"].includes(k))
    )
      throw Error("Invalid journey step");
  }
  return async (page, url) => {
    for (const { path, marker } of steps) {
      const target = new URL(path, url.origin);
      if (new URL(page.url()).origin !== url.origin)
        throw Error("Journey left approved origin");
      const link = page.locator('a[data-consentui-next="' + marker + '"]');
      await link.waitFor({ state: "visible", timeout: 3000 });
      if (
        !(await link.evaluate(
          (a, href) =>
            a.href === href &&
            !a.hasAttribute("download") &&
            (!a.target || a.target === "_self"),
          target.href,
        ))
      )
        throw Error("Journey link mismatch");
      const response = await page.goto(target.href, {
        waitUntil: "domcontentloaded",
        timeout: 10000,
      });
      if (!response?.ok() || page.url() !== target.href)
        throw Error("Wrong journey destination");
      await page
        .locator('[data-consentui-step="' + marker + '"]')
        .waitFor({ state: "visible", timeout: 3000 });
    }
  };
}

async function png(path) {
  const file = await lstat(path);
  if (!file.isFile() || file.mode & 0o077 || file.size > 8000000)
    throw Error("Invalid private PNG");
  const bytes = await readFile(path);
  if (
    bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
    bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 4000000
  )
    throw Error("Invalid image");
  return bytes.toString("base64");
}

export async function compareEvidence(env, files, paths) {
  const dir = resolve(env.CONSENTUI_BASELINE_DIR);
  const folder = await lstat(dir);
  if (!folder.isDirectory() || folder.mode & 0o077)
    throw Error("Use a private baseline directory");
  const threshold = Number(env.CONSENTUI_DIFF_PERCENT || 1);
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100)
    throw Error("Invalid diff threshold");
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C.UTF-8" },
  });
  const counts = { compared: 0, changed: 0, missing: 0 },
    details = [];
  try {
    const page = await browser.newPage({ offline: true });
    for (const [i, path] of paths.entries()) {
      const key = createHash("sha256")
        .update(
          JSON.stringify([
            env.CONSENTUI_SITE,
            env.CONSENTUI_PROJECT,
            env.CONSENTUI_RUNNER,
            env.CONSENTUI_JOURNEY,
            path,
          ]),
        )
        .digest("hex")
        .slice(0, 24);
      const baseline = key + ".png";
      const row = { page: i + 1, baseline, capture: basename(files[i]) };
      details.push(row);
      try {
        const images = await Promise.all([
          png(resolve(dir, baseline)),
          png(files[i]),
        ]);
        const result = await page.evaluate(async (images) => {
          const [a, b] = await Promise.all(
            images.map(async (data) => {
              const img = new Image();
              img.src = "data:image/png;base64," + data;
              await img.decode();
              return img;
            }),
          );
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(a.width, b.width);
          canvas.height = Math.max(a.height, b.height);
          if (canvas.width * canvas.height > 4000000) throw Error();
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          function pixels(img) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0);
            return ctx.getImageData(0, 0, canvas.width, canvas.height);
          }
          const before = pixels(a).data,
            after = pixels(b);
          let count = 0;
          for (let i = 0; i < before.length; i += 4) {
            let changed = false;
            for (let j = 0; j < 4; j++)
              if (Math.abs(before[i + j] - after.data[i + j]) > 12)
                changed = true;
            if (changed) {
              count++;
              after.data.set([220, 24, 85, 255], i);
            } else after.data[i + 3] = Math.round(after.data[i + 3] * 0.25);
          }
          ctx.putImageData(after, 0, 0);
          return {
            percent: (count * 400) / before.length,
            resized: a.width !== b.width || a.height !== b.height,
            png: canvas.toDataURL().split(",")[1],
          };
        }, images);
        const diff = files[i].replace(/\.png$/, "-diff.png");
        await writeFile(diff, Buffer.from(result.png, "base64"), {
          mode: 0o600,
          flag: "wx",
        });
        row.diff = basename(diff);
        row.percent = Number(result.percent.toFixed(4));
        row.changed = result.resized || result.percent > threshold;
        counts.compared++;
        if (row.changed) counts.changed++;
      } catch {
        counts.missing++;
        row.missing = true;
      }
    }
  } finally {
    await browser.close();
  }
  return { counts, details };
}
