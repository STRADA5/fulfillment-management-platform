// Native full installed-schema context checks. Fixed disposable loopback only.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes,createHash} from 'node:crypto';
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runMixedKitContextContracts} from './mixed-kit-context-contracts.mjs';
import {runMixedKitPolicyContracts} from './mixed-kit-policy-contracts.mjs';
assert.equal(process.argv.length,2,'No connection, credentials or target arguments are accepted.');
const here=dirname(fileURLToPath(import.meta.url)),root=await mkdtemp(join(tmpdir(),'strada-mixed-policy-test-'));
assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('strada-mixed-policy-test-'));
const port=await new Promise((done,reject)=>{const s=createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password:randomBytes(32).toString('hex'),port,
 authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],
 postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const query=async sql=>{const client=cluster.getPgClient('postgres','127.0.0.1');try{await client.connect();return await client.query(sql);}finally{await client.end();}};
const format=result=>(Array.isArray(result)?result:[result]).flatMap(r=>r.rows??[]).map(row=>Object.values(row).map(value=>typeof value==='object'&&value!==null?JSON.stringify(value):String(value??'')).join('|')).join('\n')+'\n';
const adapter={exec:async sql=>format(await query(sql)),
 spawnSql(sql){const done=query(sql).then(result=>({status:0,stdout:format(result),stderr:''}),error=>({status:1,stdout:'',stderr:`${error.code}: ${error.message}`}));return {done};},
 async withHeldSql(sql,check){const holder=cluster.getPgClient('postgres','127.0.0.1');try{await holder.connect();await holder.query('begin');await holder.query(sql);return await check();}finally{try{await holder.query('rollback');}finally{await holder.end();}}},
 async withRolledBackSql(sql,check){const holder=cluster.getPgClient('postgres','127.0.0.1');try{await holder.connect();await holder.query('begin');await holder.query(sql);return await check(statement=>holder.query(statement));}finally{try{await holder.query('rollback');}finally{await holder.end();}}}
};
try{
 const pins=JSON.parse(await readFile(join(here,'../artifact-hashes.json'),'utf8'));
 for(const [file,hash]of Object.entries(pins))assert.equal(createHash('sha256').update(await readFile(join(here,'..',file))).digest('hex'),hash);
 const migrations=(await readdir(join(here,'../migrations'))).filter(name=>name.endsWith('.sql')).sort();assert.equal(migrations.length,51);
 await cluster.initialise();await cluster.start();console.log((await adapter.exec('select version()')).trim());
 await query(await readFile(join(here,'auth-shim.sql'),'utf8'));
 for(const name of migrations)await query(await readFile(join(here,'../migrations',name),'utf8'));
 await query(await readFile(join(here,'assertions.sql'),'utf8'));
 await query(await readFile(join(here,'../proposed-mixed-kit-minimum-evaluator.sql'),'utf8'));
 await query(await readFile(join(here,'../proposed-mixed-kit-account-context.sql'),'utf8'));
 await query(await readFile(join(here,'../proposed-mixed-kit-policy-binding.sql'),'utf8'));
 let policyAssertions=0;
 const assertions=await runMixedKitContextContracts(adapter,here,{onFixture:async fixture=>{policyAssertions=await runMixedKitPolicyContracts(adapter,fixture);}});
 for(const [file,hash]of Object.entries(pins))assert.equal(createHash('sha256').update(await readFile(join(here,'..',file))).digest('hex'),hash);
 console.log(`Mixed-kit installed-schema policy checks complete: ${assertions} context + ${policyAssertions} policy assertions; ${Object.keys(pins).length} pins unchanged; no hosted services.`);
}finally{
 // embedded-postgres.stop resolves on process exit, before stdio necessarily
 // closes on Windows. Retain only this runner's own server handle and dispose
 // its streams after stop; never enumerate/destroy unrelated process handles.
 const ownedServer=cluster.process;
 try{await cluster.stop();}finally{
  if(ownedServer&&ownedServer.exitCode!==null)for(const stream of ownedServer.stdio??[])stream?.destroy?.();
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});
 }
 console.log('Disposable mixed-kit policy cluster and owned temporary directory cleaned up.');
}
await new Promise(done=>setImmediate(done));
console.log(JSON.stringify({remaining_test_resources:process.getActiveResourcesInfo(),ipc_channel:!!process.channel}));
