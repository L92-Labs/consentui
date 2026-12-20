// Offline audit against extracted, pinned upstream files. See CATALOG19_PROVENANCE.md.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { observedRows } from "../public/catalog20.js";

const root = process.argv[2];
assert(root, "Pass a directory containing entities.js and package/dist/");
function read(path, digest) {
  const bytes = readFileSync(join(root, path));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), digest, path);
  return bytes.toString("utf8");
}

// Read upstream JavaScript as text only.
const lines = read(
  "entities.js",
  "e7208bc20a2a73d4071acdbe863671afe8d53a250971114946b9c717739bda08",
).split("\n");
const entities = JSON.parse(
  read(
    "package/dist/entities.json",
    "1ca06273a900b4bc206310d26d281459b89e367609505f8f69b1ce6e32bf7245",
  ),
);
const mappings = new Set(
  read(
    "package/dist/domain-map.csv",
    "bd7282bd6aecf319a528d16621c87e666711bb78ea48b05913b22fe2b4a6e30a",
  ).split("\n"),
);
const license = read(
  "package/LICENSE",
  "e1f2a92813d0a7160c8bb0e27da66ec2f6599f2832ae5b4d9f95c108e60af5e6",
);
const catalog = readFileSync(
  new URL("../public/catalog20.js", import.meta.url),
  "utf8",
);
assert(
  catalog.replace(/^ \* ?/gm, "").includes(license.trim()),
  "Missing upstream notice",
);

const purposes = {
  ad: "marketing",
  marketing: "marketing",
  analytics: "analytics",
  "customer-success": "review",
  "consent-provider": "review",
  "tag-manager": "review",
};
const hosts = new Set();
for (const [name, purpose, domains, cookies, url] of observedRows) {
  const matches = entities.filter((e) => e.name === name);
  assert.equal(matches.length, 1, name);
  const [entity] = matches;
  const line = Number(new URL(url).hash.slice(2));
  assert.equal(lines[line - 1].trim(), "name: '" + name + "',", url);
  assert(entity.totalOccurrences > 50, name);
  assert.equal(purpose, purposes[entity.category], name);
  assert.deepEqual(cookies, []);
  assert(domains.length > 0, name);
  for (const host of domains) {
    assert(!hosts.has(host), host);
    hosts.add(host);
    assert(
      mappings.has([host, entity.domains[0], entity.category].join(",")),
      host,
    );
    assert(
      entity.domains.some(
        (rule) =>
          rule.startsWith("*.") &&
          (host.endsWith(rule.slice(1)) || host === rule.slice(2)),
      ),
      host,
    );
  }
}
console.log(
  observedRows.length,
  "entities and",
  hosts.size,
  "hosts verified against third-party-web 0.30.0",
);
