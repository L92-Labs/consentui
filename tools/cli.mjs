#!/usr/bin/env node
import { access, open, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { isAbsolute } from "node:path";
import { audit, scanOptions } from "./audit.mjs";
import { init } from "./init.mjs";
import {
  clientReport,
  suggestConfiguration,
  diffScans,
} from "./scan-evidence.mjs";

const usage = `Usage:
  consentui init --site URL [--path /path] [--discover] [--max-pages N] [--output FILE]
  consentui init --project UUID [--base HTTPS_URL] [--framework NAME|auto] [--output FILE]
  consentui init --wizard
  consentui scan URL [--path /path] [--discover] [--max-pages N] [--inventory]
                    [--compare FILE] [--output FILE] [--suggest]
  consentui mcp
  consentui doctor
  consentui deploy [--yes]
`;

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function projectContext() {
  const pkg = (await exists("package.json"))
    ? JSON.parse(await readFile("package.json", "utf8"))
    : {};
  const deps = {
    ...pkg.dependencies,
    ...pkg.devDependencies,
    ...pkg.peerDependencies,
  };
  const frameworks = [
    [
      "next",
      "Next.js",
      [
        "app/layout.tsx",
        "src/app/layout.tsx",
        "app/layout.jsx",
        "src/app/layout.jsx",
        "app/layout.js",
        "src/app/layout.js",
        "pages/_app.tsx",
        "src/pages/_app.tsx",
        "pages/_app.js",
        "src/pages/_app.js",
      ],
    ],
    ["nuxt", "Nuxt", ["app/app.vue", "app.vue"]],
    [
      "@sveltejs/kit",
      "SvelteKit",
      ["src/app.html", "src/routes/+layout.svelte"],
    ],
    ["astro", "Astro", ["src/layouts/Layout.astro"]],
    ["vite", "Vite", ["index.html"]],
  ];
  let settings = frameworks.find(([dependency]) =>
    Object.hasOwn(deps, dependency),
  );
  if (!settings)
    settings = (await exists("layout/theme.liquid"))
      ? ["", "Shopify", ["layout/theme.liquid"]]
      : ["", "HTML", ["index.html", "public/index.html"]];
  const [, framework, entries] = settings;
  const entry = (await Promise.all(entries.map(exists))).indexOf(true);
  return {
    framework,
    entry: entries[entry] ?? entries[0],
    sdk: Object.hasOwn(deps, "consentui"),
    deploy:
      typeof pkg.scripts?.deploy === "string" &&
      Boolean(pkg.scripts.deploy.trim()),
  };
}

async function containsIntegration(entry) {
  try {
    const file = await open(entry);
    try {
      const buffer = Buffer.alloc(128 * 1024);
      const { bytesRead } = await file.read(buffer);
      return /\bconsentui\b|\bmountConsent\b/.test(
        buffer.toString("utf8", 0, bytesRead),
      );
    } finally {
      await file.close();
    }
  } catch {
    return false;
  }
}

async function scan(url, args, onboarding = false) {
  const { values } = parseArgs({
    args,
    options: {
      path: { type: "string", multiple: true },
      "max-pages": { type: "string" },
      discover: { type: "boolean" },
      inventory: { type: "boolean" },
      compare: { type: "string" },
      output: { type: "string" },
      suggest: { type: "boolean" },
    },
  });
  if (!url || url.startsWith("--"))
    throw Error("Supply the URL of a site you operate");
  if (onboarding && (values.suggest || values.compare))
    throw Error("Use consentui scan for comparisons and model suggestions");
  const previous = values.compare
    ? JSON.parse(await readFile(values.compare, "utf8"))
    : undefined;
  if (previous && previous.origin !== new URL(url).origin)
    throw Error("Compare two scan reports for the same origin");
  const settings = scanOptions(process.env);
  const report = await audit(url, {
    ...settings,
    paths: values.path ?? settings.paths,
    maxPages:
      values["max-pages"] === undefined
        ? settings.maxPages
        : Number(values["max-pages"]),
    discover: values.discover ?? settings.discover,
    inventory: onboarding || (values.inventory ?? settings.inventory),
  });
  if (onboarding) {
    const { framework, entry } = await projectContext();
    report.onboarding = { framework, entry, ...suggestConfiguration(report) };
    report.clientReport = clientReport(report);
  }
  if (previous) report.diff = diffScans(previous, report);
  if (values.suggest) report.modelSuggestion = await modelSuggestion(report);
  const output = JSON.stringify(report, null, 2) + "\n";
  if (values.output) await writeFile(values.output, output, { flag: "wx" });
  else process.stdout.write(output);
  if (report.review) process.exitCode = 1;
}

async function modelSuggestion(report) {
  const program = process.env.CONSENTUI_SUGGEST_PROGRAM;
  if (!program || !isAbsolute(program))
    throw Error("Set CONSENTUI_SUGGEST_PROGRAM to an absolute executable path");
  const child = spawn(program, [], {
    signal: AbortSignal.timeout(20000),
    killSignal: "SIGKILL",
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C.UTF-8" },
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
  });
  return new Promise((resolve, reject) => {
    const fail = () =>
      reject(Error("Suggestion program did not return a usable result"));
    child.on("error", fail);
    child.stdin.on("error", fail);
    const chunks = [];
    let size = 0;
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > 8192) {
        child.kill("SIGKILL");
        fail();
      } else {
        chunks.push(chunk);
      }
    });
    child.on("close", (status) => {
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (status !== 0 || !text) fail();
      else resolve({ text, manualReview: true });
    });
    child.stdin.end(
      JSON.stringify({
        task: "Suggest fixes for the supplied ConsentUI findings. Return plain text for operator review.",
        coverage: report.coverage,
        vendors: report.suggestions.vendors,
        issues: report.remediation.map(({ code, vendor }) => ({
          code,
          vendor,
        })),
      }) + "\n",
    );
  });
}

async function main([command, ...args]) {
  if (command === "mcp" && !args.length) {
    await import("./mcp.mjs");
    return;
  }
  if (!command || command === "--help" || args.includes("--help")) {
    process.stdout.write(usage);
    return;
  }
  if (command === "--version") {
    const { version } = JSON.parse(
      await readFile(new URL("../package.json", import.meta.url), "utf8"),
    );
    console.log(version);
    return;
  }
  if (command === "scan") {
    await scan(args[0], args.slice(1));
    return;
  }
  if (command === "init") {
    const site = args.indexOf("--site");
    if (site !== -1) {
      const [, url] = args.splice(site, 2);
      await scan(url, args, true);
      return;
    }
    const { framework, entry } = await projectContext();
    const placement = ["Next.js", "Nuxt"].includes(framework)
      ? "Use the generated URLs and project ID in a client-only component mounted once from " +
        entry +
        "."
      : "Add this snippet to the shared document or layout at " + entry + ".";
    await init(args, framework + ". " + placement, framework);
    return;
  }
  if (command === "doctor" && args.length === 0) {
    const project = await projectContext();
    let chromiumInstalled = false;
    try {
      const { chromium } = await import("playwright");
      const browser = await chromium.launch({
        timeout: 5000,
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          LANG: "C.UTF-8",
        },
      });
      await browser.close();
      chromiumInstalled = true;
    } catch {
      // Chromium is optional for embed setup.
    }
    console.log(
      JSON.stringify(
        {
          ...project,
          integrationDetected: await containsIntegration(project.entry),
          chromiumInstalled,
        },
        null,
        2,
      ),
    );
    return;
  }
  if (
    command === "deploy" &&
    (args.length === 0 || (args.length === 1 && args[0] === "--yes"))
  ) {
    const { deploy } = await projectContext();
    if (!deploy)
      throw Error("Define a deploy script in this project's package.json");
    if (!args.length) {
      console.log(
        "Deployment command: npm run deploy. Pass --yes to execute it in this project.",
      );
      return;
    }
    const child = spawn("npm", ["run", "deploy"], {
      stdio: "inherit",
      windowsHide: true,
    });
    await new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (status) => {
        process.exitCode = status ?? 1;
        resolve();
      });
    });
    return;
  }
  throw Error("Invalid command or options. See consentui --help.");
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
