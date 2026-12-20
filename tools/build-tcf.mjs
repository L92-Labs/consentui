import { build } from "esbuild";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
// A released beta build never borrows a CMP ID. Only an operator build can opt in.
const id = Number(process.env.CONSENTUI_IAB_CMP_ID || 0);
if ((id && (!Number.isInteger(id) || id < 2 || id > 4095)) || Number.isNaN(id))
  throw Error("Invalid assigned CMP ID");
await build({
  entryPoints: ["tcf/browser.js"],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile: "dist/tcf.js",
  define: { __ASSIGNED_CMP_ID__: String(id) },
  banner: {
    js: "/*! Includes @iabtcf/core and @iabtcf/cmpapi, Apache-2.0. See tcf-license.txt */",
  },
});
copyFileSync("node_modules/@iabtcf/stub/lib/stub.js", "dist/tcf-stub.js");
copyFileSync("tcf/style.css", "dist/tcf.css");
writeFileSync(
  "dist/tcf-license.txt",
  "@iabtcf/core, @iabtcf/cmpapi, @iabtcf/stub · IAB Tech Lab\n" +
    readFileSync("node_modules/@iabtcf/core/LICENSE", "utf8"),
);
for (const file of ["tcf.js", "tcf-stub.js", "tcf.css", "tcf-license.txt"])
  copyFileSync("dist/" + file, "public/" + file);
await build({
  entryPoints: ["tcf/partner.js"],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile: "dist/partner.js",
  banner: {
    js: "/*! Includes @iabtcf/core, Apache-2.0. See tcf-license.txt */",
  },
});
copyFileSync("dist/partner.js", "public/partner.js");
