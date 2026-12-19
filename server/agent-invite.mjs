import { randomBytes, randomUUID, createHash } from "node:crypto";
import { writeFileSync, unlinkSync } from "node:fs";

const [base, site, recoveryFile, agentFile] = process.argv.slice(2);
for (const value of [base, site]) {
  const url = new URL(value);
  if (
    value !== url.origin ||
    (!/^https:\/\//.test(value) &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      ))
  )
    throw Error("Supply HTTPS origins without paths or trailing slashes");
}
const key = () => randomBytes(32).toString("hex");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const recovery = key(),
  token = key(),
  project = randomUUID();
const options = { flag: "wx", mode: 0o600 };
writeFileSync(recoveryFile, recovery + "\n", options);
try {
  writeFileSync(
    agentFile,
    JSON.stringify({ base, site, project, token }) + "\n",
    options,
  );
} catch (error) {
  unlinkSync(recoveryFile);
  throw error;
}
console.log(`INSERT INTO agent_enrollments(agent_hash,owner_hash,workspace,project,grant_id,site,expires)
VALUES('${hash(token)}','${hash(recovery)}','${randomUUID()}','${project}','${randomUUID()}','${site.replaceAll("'", "''")}',unixepoch()*1000+900000);`);
