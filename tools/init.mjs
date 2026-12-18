#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { writeFile } from "node:fs/promises";

const args = process.argv.slice(2);
const options = {};
try {
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (key === "--help") {
      console.log(
        "Usage: npm run setup -- [--project UUID] [--base HTTPS_URL] [--output FILE]",
      );
      process.exit(0);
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
  const base = new URL(
    options.base || "https://consentui-beta.loiu92.workers.dev",
  );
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
  const client = new URL("/client.js", base).href;
  const css = new URL("/style.css", base).href;
  const literal = (s) =>
    JSON.stringify(s)
      .replace(/</g, "\\u003c")
      .replace(/\u2028/g, "\\u2028")
      .replace(/\u2029/g, "\\u2029");
  const snippet = `<link rel="stylesheet" href="${css.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}">\n<script type="module">\n  import { connect } from ${literal(client)};\n  const consent = await connect(${literal(options.project)}, choice => {\n    // Start or stop optional integrations based on choice.\n  });\n  // Call consent.destroy() when this page or component is disposed.\n</script>\n`;
  if (options.output) {
    await writeFile(options.output, snippet, { flag: "wx" });
    console.log(`Created ${options.output}`);
  } else stdout.write(snippet);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
