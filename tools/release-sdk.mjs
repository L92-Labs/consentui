import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { parseArgs } from "node:util";

// Independent entry points. A site normally needs only index.js and style.css.
export const budgets = {
  "index.js": 22000,
  "visitor.js": 18000,
  "style.css": 4600,
  "core.js": 3000,
  "tags.js": 4000,
  "analytics.js": 1200,
  "partner.js": 12000,
  "tcf.js": 16000,
  "tcf.css": 1300,
  "tcf-stub.js": 1300,
};

export function measure(name, bytes) {
  const gzip = gzipSync(bytes, { level: 9 }).length;
  if (!bytes.length || (budgets[name] && gzip > budgets[name]))
    throw Error(
      name +
        " is empty or exceeds gzip budget: " +
        gzip +
        " / " +
        budgets[name],
    );
  return {
    bytes: bytes.length,
    gzip,
    integrity: "sha384-" + createHash("sha384").update(bytes).digest("base64"),
  };
}

function unpack(directory) {
  const [archive] = JSON.parse(
    execFileSync(
      "npm",
      [
        "pack",
        "--offline",
        "--ignore-scripts",
        "--json",
        "--pack-destination",
        directory,
      ],
      { encoding: "utf8", timeout: 60000 },
    ),
  );
  const pkg = join(directory, "node_modules", "consentui");
  mkdirSync(pkg, { recursive: true });
  execFileSync("tar", [
    "-xzf",
    join(directory, archive.filename),
    "--strip-components=1",
    "-C",
    pkg,
  ]);
  const manifest = JSON.parse(readFileSync(join(pkg, "package.json")));
  if (
    manifest.name !== "consentui" ||
    !/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(manifest.version)
  )
    throw Error("Unexpected package metadata");
  for (const name of [
    ...Object.values(manifest.exports),
    ...Object.values(manifest.bin),
    "dist/index.d.ts",
  ]) {
    if (!readFileSync(join(pkg, name)).length)
      throw Error("Missing package entry " + name);
  }
  const run = (args) =>
    execFileSync(process.execPath, args, {
      cwd: directory,
      timeout: 15000,
      encoding: "utf8",
    });
  run([
    "--input-type=module",
    "-e",
    `
    import { mountConsent, createConsent } from "consentui";
    import { analyticsConsent } from "consentui/analytics";
    import { consentTags } from "consentui/tags";
    import { integrations } from "consentui/core";
    if (![mountConsent,createConsent,analyticsConsent,consentTags,integrations].every(fn=>typeof fn==="function")) throw Error("Missing SDK functions");
  `,
  ]);
  const snippet = run([
    join(pkg, manifest.bin.consentui),
    "init",
    "--project",
    "11111111-1111-4111-8111-111111111111",
  ]);
  if (!snippet.includes("consent.js"))
    throw Error("Packaged CLI did not generate a snippet");
  return { pkg, version: manifest.version };
}

export function prepare(output = ".wrangler/releases") {
  const directory = mkdtempSync(join(tmpdir(), "consentui-package-"));
  try {
    const { pkg, version } = unpack(directory);
    const files = {};
    for (const name of [
      ...Object.keys(budgets),
      "tcf-license.txt",
      "LICENSE",
    ]) {
      const bytes = readFileSync(
        join(pkg, name === "LICENSE" ? "" : "dist", name),
      );
      if (
        [
          "index.js",
          "visitor.js",
          "style.css",
          "tags.js",
          "tcf.js",
          "tcf.css",
          "tcf-stub.js",
          "partner.js",
        ].includes(name) &&
        !bytes.equals(readFileSync(join("public", name)))
      )
        throw Error("Stale public asset: " + name);
      files[name] = bytes;
    }
    const assets = Object.fromEntries(
      Object.entries(files).map(([name, bytes]) => [
        name,
        measure(name, bytes),
      ]),
    );
    const initialGzip = assets["visitor.js"].gzip + assets["style.css"].gzip;
    if (initialGzip > 21500)
      throw Error("Combined SDK and stylesheet exceed 21500 gzip bytes");
    const manifest = { version, initialGzip, initialEntry:"visitor.js", fullGzip:assets["index.js"].gzip + assets["style.css"].gzip, assets };
    files["manifest.json"] = Buffer.from(
      JSON.stringify(manifest, null, 2) + "\n",
    );
    const target = resolve(output, version);
    mkdirSync(output, { recursive: true });
    if (existsSync(target)) {
      if (
        readdirSync(target).length !== Object.keys(files).length ||
        Object.entries(files).some(
          ([name, bytes]) => !readFileSync(join(target, name)).equals(bytes),
        )
      )
        throw Error(
          "Refusing to replace an existing release. Use a new version or staging directory.",
        );
    } else {
      const stage = mkdtempSync(join(output, ".prepare-"));
      try {
        for (const [name, bytes] of Object.entries(files))
          writeFileSync(join(stage, name), bytes);
        renameSync(stage, target);
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }
    }
    return { status: "passed", target, version, initialGzip };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { output: { type: "string" } } });
  console.log(JSON.stringify(prepare(values.output)));
}
