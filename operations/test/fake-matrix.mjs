// Stand-in for tools/check-matrix.mjs: same argv contract, no network.
import { readFile, writeFile } from "node:fs/promises";
const [, , input, output] = process.argv;
const spec = JSON.parse(await readFile(input, "utf8"));
if (process.env.DATABASE_URL) { console.error("leaked env"); process.exit(9); }
if (spec.fake === "crash") { console.error("boom"); process.exit(1); }
await writeFile(output, JSON.stringify({ format: "consentui-matrix/1", runner: spec.runner, runs: [{ status: spec.fake === "partial" ? "incomplete" : "observed" }] }), { flag: "wx" });
process.exitCode = spec.fake === "partial" ? 2 : 0;
