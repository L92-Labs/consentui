import { test, expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { Readable } from "node:stream";
import { restore, REQUIRED_TABLES } from "../tools/selfhost.mjs";

test("restore rejects incompatible columns and leftover SQLite journals before any swap", async ({}, info) => {
  const live = info.outputPath("live.sqlite");
  const input = info.outputPath("input.sqlite");
  const db = new DatabaseSync(input);
  for (const table of REQUIRED_TABLES)
    db.exec("CREATE TABLE " + table + " (dummy TEXT)");
  db.close();
  const load = () =>
    restore(Readable.from([readFileSync(input)]), live, { replace: true });
  writeFileSync(live, "original");
  await expect(load()).rejects.toThrow("Unexpected table structure");
  expect(readFileSync(live, "utf8")).toBe("original");
  const second = new DatabaseSync(input);
  for (const table of REQUIRED_TABLES) second.exec("DROP TABLE " + table);
  for (const name of ["schema", "upgrade-09"])
    second.exec(readFileSync("server/" + name + ".sql", "utf8"));
  second.close();
  writeFileSync(live + "-wal", "checkpoint required");
  await expect(load()).rejects.toThrow("journal present");
  expect(readFileSync(live, "utf8")).toBe("original");
  expect(existsSync(live + "-wal")).toBe(true);
});
