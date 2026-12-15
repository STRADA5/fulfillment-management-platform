// Sequential installed-schema check; deliberately cannot prove contention.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { runSharedStockPlanContracts } from "./shared-stock-plan-contracts.mjs";

assert.equal(process.argv.length, 2, "No connection arguments accepted");
const here = dirname(fileURLToPath(import.meta.url));
const db = new PGlite({ extensions: { pgcrypto } });
try {
  const pins = Object.entries(JSON.parse(await readFile(join(here, "../artifact-hashes.json"), "utf8")));
  const checkPins = async () => {
    for (const [path, hash] of pins) {
      assert.equal(createHash("sha256").update(await readFile(join(here, "..", path))).digest("hex"), hash);
    }
  };
  await checkPins();
  const migrations = (await readdir(join(here, "../migrations"))).filter(name => name.endsWith(".sql")).sort();
  assert.equal(migrations.length, 51);
  for (const name of ["tests/auth-shim.sql", ...migrations.map(m => `migrations/${m}`), "tests/assertions.sql"]) {
    await db.exec(await readFile(join(here, "..", name), "utf8"));
  }
  const checks = await runSharedStockPlanContracts({
    async exec(sql) {
      return (await db.exec(sql)).flatMap(result => result.rows.flatMap(row => Object.values(row).map(value => JSON.stringify(value)))).join("\n");
    },
    async withRolledBackSql(sql, check) {
      await db.exec("begin");
      try {
        if (sql) await db.exec(sql);
        return await check(async statement => (await db.exec(statement)).at(-1));
      } finally {
        await db.exec("rollback");
      }
    },
  }, here);
  await checkPins();
  console.log(`Shared-stock planner: ${checks} sequential in-memory installed-schema checks passed; ${pins.length} pins unchanged. No concurrency test or hosted connection.`);
} finally {
  await db.close();
}
