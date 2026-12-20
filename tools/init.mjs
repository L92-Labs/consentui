#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export const frameworks = ["html", "next", "nuxt", "sveltekit", "astro", "vite", "react", "vue", "shopify"];
const aliases = { "next.js": "next", nuxt: "nuxt", sveltekit: "sveltekit", astro: "astro", vite: "vite", shopify: "shopify", html: "html" };
export const frameworkKey = (name = "html") => aliases[String(name).toLowerCase()] ?? String(name).toLowerCase();

export async function defaultBase() {
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  return `https://consentui-${version.includes("-alpha.") ? "alpha" : "beta"}.loiu92.workers.dev`;
}

export function checkInputs(project, baseUrl) {
  if (!/^[a-f0-9-]{36}$/.test(project || "")) throw Error("A valid project ID is required (--project)");
  const base = new URL(baseUrl);
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash)
    throw Error("Base must be an HTTPS URL without credentials, query or fragment");
  return base.origin;
}

// Framework-aware snippet. Inputs are validated first, so interpolation is safe.
export function snippetFor(framework, project, baseUrl) {
  const origin = checkInputs(project, baseUrl);
  const key = frameworkKey(framework);
  if (!frameworks.includes(key)) throw Error(`Unsupported framework: ${framework}. Use one of ${frameworks.join(", ")}`);
  const tag = `<script defer src="${origin}/consent.js" data-project="${project}"></script>\n`;
  const effect = `useEffect(() => {
    let disposed = false, consent;
    import(/* webpackIgnore: true */ "${origin}/client.js")
      .then(({ connect }) => connect("${project}", (choice) => {
        if (!disposed) { /* start or stop integrations from choice */ }
      }))
      .then((instance) => { if (disposed) instance.destroy(); else consent = instance; })
      .catch(console.error);
    return () => { disposed = true; consent?.destroy(); };
  }, []);`;
  if (key === "html" || key === "vite" || key === "shopify")
    return `<!-- Place once in the shared ${key === "shopify" ? "layout/theme.liquid" : "document"} <head>, before trackers. -->\n${tag}`;
  if (key === "next")
    return `// components/Consent.tsx — render once from the root layout.\n"use client";\nimport { useEffect } from "react";\nexport function Consent() {\n  ${effect}\n  return null;\n}\n`;
  if (key === "react")
    return `import { useEffect } from "react";\nexport function Consent() {\n  ${effect}\n  return null;\n}\n`;
  if (key === "nuxt" || key === "vue")
    return `<!-- ${key === "nuxt" ? "components/Consent.client.vue" : "Consent.vue"} — mount once in the app shell. -->\n<script setup>\nimport { onMounted, onBeforeUnmount } from "vue";\nlet consent, disposed = false;\nonMounted(async () => {\n  const { connect } = await import(/* @vite-ignore */ "${origin}/client.js");\n  const instance = await connect("${project}", (choice) => { /* start or stop integrations */ });\n  if (disposed) instance.destroy(); else consent = instance;\n});\nonBeforeUnmount(() => { disposed = true; consent?.destroy(); });\n</script>\n`;
  if (key === "sveltekit")
    return `<!-- src/routes/+layout.svelte -->\n<script>\n  import { onMount } from "svelte";\n  onMount(() => {\n    let consent, disposed = false;\n    import(/* @vite-ignore */ "${origin}/client.js")\n      .then(({ connect }) => connect("${project}", (choice) => { /* start or stop integrations */ }))\n      .then((instance) => { if (disposed) instance.destroy(); else consent = instance; });\n    return () => { disposed = true; consent?.destroy(); };\n  });\n</script>\n<slot />\n`;
  return `<!-- src/layouts/Layout.astro -->\n<script>\n  let consent;\n  let disposed = false;\n  document.addEventListener("astro:before-swap", () => { disposed = true; consent?.destroy(); }, { once: true });\n  const { connect } = await import("${origin}/client.js");\n  const instance = await connect("${project}", (choice) => { if (!disposed) { /* start or stop integrations */ } });\n  if (disposed) instance.destroy(); else consent = instance;\n</script>\n`;
}

// Interactive wizard. `ask(question)` resolves to the typed answer; blank keeps the default.
export async function wizard(ask, defaults = {}) {
  const pick = async (question, fallback) => (await ask(fallback ? `${question} [${fallback}]: ` : `${question}: `)).trim() || fallback || "";
  const project = await pick("Project ID", defaults.project);
  const base = await pick("Service origin", defaults.base);
  checkInputs(project, base);
  let framework = frameworkKey(await pick(`Framework (${frameworks.join("/")})`, frameworkKey(defaults.framework)));
  if (!frameworks.includes(framework)) throw Error(`Unsupported framework: ${framework}`);
  const output = await pick("Write to file (blank prints)", defaults.output);
  return { project, base, framework, output: output || undefined };
}

export async function init(args = process.argv.slice(2), context = "", detected = "") {
  const options = {};
  try {
    for (let i = 0; i < args.length; i++) {
      const key = args[i];
      if (key === "--help") {
        console.log(
          "Usage: npm run setup -- [--project UUID] [--base HTTPS_URL] [--framework NAME|auto] [--output FILE] [--wizard]",
        );
        return;
      }
      if (key === "--wizard") {
        options.wizard = true;
        continue;
      }
      if (
        !["--project", "--base", "--output", "--framework"].includes(key) ||
        !args[i + 1] ||
        args[i + 1].startsWith("--")
      )
        throw Error(`Invalid option: ${key}`);
      options[key.slice(2)] = args[++i];
    }
    if (options.framework === "auto") options.framework = frameworkKey(detected || "html");
    const fallbackBase = options.base || (await defaultBase());
    if ((options.wizard || !options.project) && stdin.isTTY) {
      const rl = createInterface({ input: stdin, output: stdout });
      try {
        if (options.wizard)
          Object.assign(options, await wizard((q) => rl.question(q), {
            ...options,
            base: fallbackBase,
            framework: options.framework || detected || "html",
          }));
        else options.project = await rl.question("Project ID: ");
      } finally {
        rl.close();
      }
    } else if (options.wizard) throw Error("--wizard needs an interactive terminal");
    const base = options.base || fallbackBase;
    const snippet = options.framework
      ? snippetFor(options.framework, options.project, base)
      : (context ? `<!-- ${context} -->\n` : "") +
        `<script defer src="${checkInputs(options.project, base)}/consent.js" data-project="${options.project}"></script>\n`;
    if (options.output) {
      await writeFile(options.output, snippet, { flag: "wx" });
      console.log(`Created ${options.output}`);
    } else stdout.write(snippet);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await init();
