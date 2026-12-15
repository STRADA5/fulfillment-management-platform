// Supplemental single-session PostgreSQL rehearsal. No files, URLs, credentials,
// or hosted connections are accepted. Native PostgreSQL/Docker handles races.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const db = new PGlite({ extensions: { pgcrypto } });
try {
  const version = await db.query('select version()');
  console.log(version.rows[0].version);
  await db.exec(readFileSync(new URL('tests/auth-shim.sql', root), 'utf8'));
  for (const name of readdirSync(new URL('migrations/', root)).filter(name => name.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(new URL(`migrations/${name}`, root), 'utf8'));
    console.log(`Applied ${name}`);
  }
  await db.exec(readFileSync(new URL('tests/assertions.sql', root), 'utf8'));
  let count = 0;
  if(process.argv.length!==2)throw Error('Local disposable database only');
  for (const name of ['product-pack-identity','product-pack-receiving','package-quality']) {
    try {
      const results = await db.exec(readFileSync(new URL(`tests/${name}.sql`, root), 'utf8'));
      const assertions = results.flatMap(result => result.rows).flatMap(row => Object.values(row))
        .filter(value => typeof value === 'string' && value.startsWith('ok: ')).length;
      count += assertions;
      console.log(`${name}: ${assertions} assertions passed`);
    } catch (error) {
      console.error(`${name}: ${error.code}: ${error.message}`);
      if (error.where) console.error(error.where);
      throw new Error(`Embedded PostgreSQL rehearsal failed: ${name}`);
    }
  }
  console.log(`Embedded PostgreSQL: ${count} assertions passed. Use the native runner for product/customer/stock races.`);
} finally {
  await db.close();
}
