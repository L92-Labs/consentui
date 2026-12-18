import { createHash, randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
const token = randomBytes(32).toString("hex");
const hash = createHash("sha256").update(token).digest("hex");
writeFileSync(process.argv[2], token + "\n", { flag: "wx", mode: 0o600 });
console.log(
  `INSERT INTO workspaces(key_hash,id) VALUES ('${hash}','${randomUUID()}');`,
);
