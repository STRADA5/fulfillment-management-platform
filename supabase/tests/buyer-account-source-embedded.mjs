import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync,readdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runBuyerAccountSourceContracts} from './buyer-account-source-contracts.mjs';
assert.equal(process.argv.length,2,'This in-memory rehearsal accepts no connection/target arguments.');
const here=dirname(fileURLToPath(import.meta.url)),db=new PGlite({extensions:{pgcrypto}});
const format=results=>results.flatMap(r=>r.rows).map(row=>Object.values(row).map(v=>typeof v==='object'&&v!==null?JSON.stringify(v):String(v??'')).join('|')).join('\n')+'\n';
try{
 await db.exec(readFileSync(join(here,'auth-shim.sql'),'utf8'));
 for(const name of readdirSync(join(here,'../migrations')).filter(n=>n.endsWith('.sql')).sort())await db.exec(readFileSync(join(here,'../migrations',name),'utf8'));
 const n=await runBuyerAccountSourceContracts({exec:async sql=>format(await db.exec('reset role;reset request.jwt.claim.role;reset request.jwt.claims;'+sql))},here);
 console.log(`In-memory source-change rehearsal: ${n} assertions passed; native multi-session races remain separate.`);
}catch(e){console.error(`${e.code??''} ${e.message}`);if(e.where)console.error(e.where);process.exitCode=1;}finally{await db.close();}
