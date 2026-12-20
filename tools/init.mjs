#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export async function init(args = process.argv.slice(2), context = "") {
  const options = {};
  try {
    for (let i = 0; i < args.length; i++) {
      const key = args[i];
      if (key === "--help") {
        console.log(
          "Usage: npm run setup -- [--project UUID] [--base HTTPS_URL] [--output FILE]",
        );
        return;
      }
      if (
        !["--project", "--base", "--output"].includes(key) ||
        !args[i + 1] ||
        args[i + 1].startsWith("--")
      )
        throw Error(`Invalid option: ${key}`);
      options[key.slice(2)] = args[++i];
    }
    if (!options.project && stdin.isTTY) {
      const rl = createInterface({ input: stdin, output: stdout });
      try {
        options.project = await rl.question("Project ID: ");
      } finally {
        rl.close();
      }
    }
    if (!/^[a-f0-9-]{36}$/.test(options.project || ""))
      throw Error("A valid project ID is required (--project)");
    const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
    const channel = version.includes("-alpha.") ? "alpha" : "beta";
    const base = new URL(options.base || `https://consentui-${channel}.loiu92.workers.dev`);
    if (
      base.protocol !== "https:" ||
      base.username ||
      base.password ||
      base.search ||
      base.hash
    )
      throw Error(
        "Base must be an HTTPS URL without credentials, query or fragment",
      );
    const guidance = context ? `<!-- ${context} -->\n` : "";
    const snippet =
      guidance +
      '<script defer src="' +
      base.origin +
      '/consent.js" data-project="' +
      options.project +
      '"></script>\n';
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
