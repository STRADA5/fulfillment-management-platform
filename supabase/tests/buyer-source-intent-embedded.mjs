// No target/connection arguments: genuine increment68 upgrade and current local schema.
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readFileSync,readdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {seedPriorAccountSource,verifyPriorAccountSource,runBuyerSourceIntentContracts} from './buyer-source-intent-contracts.mjs';
assert.equal(process.argv.length,2,'This synthetic runner accepts no connection or target arguments.');
const here=dirname(fileURLToPath(import.meta.url)),latest='20261019010000_buyer_account_source_intents.sql';
const format=results=>results.flatMap(r=>r.rows).map(row=>Object.values(row).map(v=>typeof v==='object'&&v!==null?JSON.stringify(v):String(v??'')).join('|')).join('\n')+'\n';
let count=0;
for(const prefix of [true,false]){
 const db=new PGlite({extensions:{pgcrypto}}),adapter={exec:async sql=>format(await db.exec('reset role;reset request.jwt.claim.role;reset request.jwt.claims;'+sql))};
 try{
  await db.exec(readFileSync(join(here,'auth-shim.sql'),'utf8'));
  for(const name of readdirSync(join(here,'../migrations')).filter(n=>n.endsWith('.sql')).sort())if(!prefix||name<latest)await db.exec(readFileSync(join(here,'../migrations',name),'utf8'));
  if(prefix){const prior=await seedPriorAccountSource(adapter,here);count+=await verifyPriorAccountSource(adapter,prior,readFileSync(join(here,'../migrations',latest),'utf8'));}
  else count+=await runBuyerSourceIntentContracts(adapter,here);
 }catch(error){console.error(`Source intent ${prefix?'prefix':'current'} rehearsal: ${error.code??''} ${error.message}`);if(error.where)console.error(error.where);process.exitCode=1;break;}finally{await db.close();}
}
if(process.exitCode!==1)console.log(`Source intent in-memory verification: ${count} assertions passed. Multi-session races remain native-only.`);
