// Focused native regression before the full suite. Accepts NO target or args.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes,createHash} from 'node:crypto';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {dirname,basename,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inventoryReleasePlan} from '../../scripts/inventory-release-plan.mjs';
import {runPackingSnapshotContracts} from './packing-snapshot-contracts.mjs';
import {runPackingConfirmationContracts} from './packing-confirmation-contracts.mjs';
import {runSkuLabelContracts} from './sku-label-contracts.mjs';
import {runPackingGatewayUpgradeContracts} from './packing-gateway-proposal-contracts.mjs';
import {runPackingGatewayCurrentContracts} from './packing-gateway-current-contracts.mjs';
assert.equal(process.argv.length,2,'This disposable rehearsal accepts no connection, target, credential or arguments.');
const here=dirname(fileURLToPath(import.meta.url)),workspace=resolve(here,'../..'),plan=inventoryReleasePlan(workspace);
const root=await mkdtemp(join(tmpdir(),'strada-packing-intent-'));
assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('strada-packing-intent-'));
const parent=await realpath(tmpdir()),physical=await realpath(root);
assert.equal(physical,join(parent,basename(root)));
const port=await new Promise((done,reject)=>{const socket=createServer();socket.once('error',reject);
 socket.listen(0,'127.0.0.1',()=>{const value=socket.address().port;socket.close(()=>done(value));});});
let logs='';
const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password:randomBytes(32).toString('hex'),port,
 authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],
 postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],
 onLog:value=>{logs=(logs+String(value)).slice(-5000);},onError:value=>{logs=(logs+String(value)).slice(-5000);}});
const format=results=>(Array.isArray(results)?results:[results]).flatMap(result=>result.rows)
 .map(row=>Object.values(row).map(value=>typeof value==='object'&&value!==null?JSON.stringify(value):String(value??'')).join('|')).join('\n')+'\n';
async function query(sql,database='postgres'){const client=cluster.getPgClient(database,'127.0.0.1');try{await client.connect();return await client.query(sql);}finally{await client.end();}}
function databaseAdapter(database='postgres'){return{exec:async sql=>format(await query(sql,database)),
 async withCommittedSql(sql,check){const holder=cluster.getPgClient(database,'127.0.0.1');try{
  await holder.connect();await holder.query('begin');await holder.query(sql);const result=await check();await holder.query('commit');return result;
 }catch(error){await holder.query('rollback');throw error;}finally{await holder.end();}},
 async withHeldSql(sql,check){const holder=cluster.getPgClient(database,'127.0.0.1');try{
  await holder.connect();await holder.query('begin');await holder.query(sql);return await check();
 }finally{try{await holder.query('rollback');}finally{await holder.end();}}},
 spawnSql(sql){const client=cluster.getPgClient(database,'127.0.0.1');let release;
  const locked=new Promise(done=>{release=done;});client.on('notice',notice=>{if(notice.message==='RACE_LOCK_HELD')release();});
  const done=(async()=>{try{await client.connect();return {status:0,stdout:format(await client.query(sql)),stderr:''};}
   catch(error){return {status:1,stdout:'',stderr:`${error.code}: ${error.message}`};}finally{await client.end();}})();
  return {done,waitLock:()=>Promise.race([locked,done.then(result=>{throw Error(`Race ended before synchronization: ${result.stderr}`);})])};
 }
};}
try{
 await cluster.initialise();await cluster.start();console.log(format(await query('select version();')).trim());
 await query(readFileSync(join(here,'auth-shim.sql'),'utf8'));
 const gateway=plan.follow_ups.at(-1);assert.equal(gateway.path,'migrations/20261020113000_packing_registration_gateway.sql');
 for(const step of [...plan.baseline,...plan.follow_ups]){
  const sql=readFileSync(join(here,'..',step.path),'utf8');assert.equal(createHash('sha256').update(sql).digest('hex'),step.sha256);
  if(step.path===gateway.path){
   await query('create database packing_legacy_prefix template postgres');
   await query('create database packing_upgrade_prefix template postgres');
  }
  await query(sql);
 }
 assert.deepEqual(inventoryReleasePlan(workspace),plan,'The candidate changed during native preparation.');
 const assertionSql=readFileSync(join(here,'assertions.sql'),'utf8');
 for(const database of ['postgres','packing_legacy_prefix','packing_upgrade_prefix'])await query(assertionSql,database);
 const legacy=databaseAdapter('packing_legacy_prefix'),upgrade=databaseAdapter('packing_upgrade_prefix'),current=databaseAdapter();
 let prefixChecks=await runPackingSnapshotContracts(legacy,here);
 prefixChecks+=await runPackingConfirmationContracts(legacy);prefixChecks+=await runSkuLabelContracts(legacy);
 console.log(`Pre-gateway regression prefix ONLY: ${prefixChecks} assertions passed; not post-gateway acceptance.`);
 const gatewaySql=readFileSync(join(here,'..',gateway.path),'utf8');
 assert.equal(createHash('sha256').update(gatewaySql).digest('hex'),gateway.sha256);
 let upgradeChecks=await runPackingSnapshotContracts(upgrade,here);
 upgradeChecks+=await runPackingGatewayUpgradeContracts(upgrade,gatewaySql);upgradeChecks+=await runSkuLabelContracts(upgrade);
 let currentChecks=await runPackingSnapshotContracts(current,here);
 currentChecks+=await runPackingGatewayCurrentContracts(current);currentChecks+=await runSkuLabelContracts(current);
 assert.deepEqual(inventoryReleasePlan(workspace),plan,'Candidate changed during the three-phase matrix.');
 console.log(`Packing migration matrix: prefix ${prefixChecks}, actual upgrade ${upgradeChecks}, fresh mandatory candidate ${currentChecks}; total ${prefixChecks+upgradeChecks+currentChecks}. Candidate ${plan.candidate_sha256}. No hosted service used.`);
}catch(error){console.error(logs);throw error;}
finally{
 try{await cluster.stop();}finally{
  assert.equal(await realpath(root),physical);assert.equal(dirname(physical),parent);assert.ok(basename(physical).startsWith('strada-packing-intent-'));
  await rm(physical,{recursive:true,force:true,maxRetries:5,retryDelay:300});
  console.log('Runner-owned PostgreSQL and verified temporary directory cleanup complete.');
  console.log('Remaining resource types only: '+JSON.stringify(process.getActiveResourcesInfo()));
 }
}
