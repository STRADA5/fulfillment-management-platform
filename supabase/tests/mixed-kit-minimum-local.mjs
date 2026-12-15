// Disposable loopback-only native PG17 parity. No target/credential arguments.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {randomBytes,createHash} from 'node:crypto';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,resolve,dirname,basename} from 'node:path';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {mixedKitCases,mixedKitInput} from '../../tests/fixtures/mixed-kit-minimum.mjs';
assert.equal(process.argv.length,2,'No connection URL, credentials or target can be supplied.');
const root=await mkdtemp(join(tmpdir(),'strada-mixed-kit-test-'));
assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('strada-mixed-kit-test-'));
const port=await new Promise((done,reject)=>{const socket=createServer();socket.on('error',reject);socket.listen(0,'127.0.0.1',()=>{const p=socket.address().port;socket.close(()=>done(p));});});
const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password:randomBytes(32).toString('hex'),port,
 authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],
 postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
const {evaluateMixedKitMinimum:evaluate}=loadProduction('lib/customer-portal/mixed-kit-minimum.ts');
let client,checks=0;
try{
 const pins=JSON.parse(await readFile('supabase/artifact-hashes.json','utf8'));
 for(const [file,hash]of Object.entries(pins)){assert.equal(createHash('sha256').update(await readFile(join('supabase',file))).digest('hex'),hash);checks++;}
 await cluster.initialise();await cluster.start();client=cluster.getPgClient('postgres','127.0.0.1');await client.connect();
 console.log((await client.query('select version()')).rows[0].version);
 await client.query('create schema app_private;create role anon;create role authenticated;create role service_role;');
 await client.query(await readFile('supabase/proposed-mixed-kit-minimum-evaluator.sql','utf8'));
 for(const row of mixedKitCases()){
  const args=[row.policy,row.context,row.catalog,row.lines].map(v=>JSON.stringify(v));
  const actual=(await client.query('select app_private.evaluate_mixed_kit_minimum($1::jsonb,$2::jsonb,$3::jsonb,$4::jsonb) result',args)).rows[0].result;
  assert.deepEqual(actual,evaluate(row.policy,row.context,row.catalog,row.lines),row.name);checks++;
 }
 const funcs=(await client.query("select p.oid::regprocedure::text signature,p.prosecdef,p.provolatile,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private' order by p.proname")).rows;
 assert.equal(funcs.length,3);checks++;
 for(const func of funcs){assert.equal(func.prosecdef,false);assert.equal(func.provolatile,'i');assert.deepEqual(func.proconfig,['search_path=""']);checks+=3;
  for(const role of ['anon','authenticated','service_role']){assert.equal((await client.query('select has_function_privilege($1,$2,\'EXECUTE\') allowed',[role,func.signature])).rows[0].allowed,false);checks++;}
 }
 for(const role of ['anon','authenticated','service_role']){
  await client.query(`set role ${role}`);await assert.rejects(client.query("select app_private.evaluate_mixed_kit_minimum(null,null,null,null)"),error=>error.code==='42501');checks++;await client.query('reset role');
 }
 const before=(await client.query("select count(*)::integer n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='app_private'")).rows[0].n;
 assert.equal(before,0);checks++;
 await client.query('begin');const input=mixedKitInput();await client.query('select app_private.evaluate_mixed_kit_minimum($1,$2,$3,$4)',[input.policy,input.context,input.catalog,input.lines].map(JSON.stringify));await client.query('rollback');
 assert.equal((await client.query("select count(*)::integer n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='app_private'")).rows[0].n,before);checks++;
 for(const [file,hash]of Object.entries(pins)){assert.equal(createHash('sha256').update(await readFile(join('supabase',file))).digest('hex'),hash);checks++;}
 console.log(`Mixed-kit partial evaluator: ${mixedKitCases().length} TS/native SQL parity cases; ${checks} total parity/ACL/purity/pin assertions passed. No checkout integration or hosted calls.`);
}finally{
 if(client)await client.end();try{await cluster.stop();}finally{await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});}
 console.log('Disposable mixed-kit loopback cluster and owned temporary directory cleaned up.');
}
await new Promise(done=>setImmediate(done));
console.log(JSON.stringify({remaining_test_resources:process.getActiveResourcesInfo(),ipc_channel:!!process.channel}));
