// Minimal full-schema startup diagnostic; no business fixtures, hosted target,
// application RPC mutation, account setup, credentials file or retry loop.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {mkdtemp,rm,readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {randomBytes,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {acquirePostgrest,assertLocalRoot,postgrestProcessEnvironment,stopOwnedProcess,observeOwnedProcessClosure,redactLocalPostgrestLog} from './helpers/postgrest-local.mjs';
import {unusedLocalPort} from './mixed-kit-postgrest-http.mjs';
import {startupProposalFiles,startupScenarios,localStartupSettings,assertStartupResults} from './helpers/postgrest-startup-scenarios.mjs';
assert.equal(process.argv.length,2,'No target, connection, credential or profile arguments are accepted.');
const here=dirname(fileURLToPath(import.meta.url)),pins=JSON.parse(await readFile(join(here,'../artifact-hashes.json'),'utf8'));
const verifyPins=async()=>{for(const[file,hash]of Object.entries(pins))assert.equal(createHash('sha256').update(await readFile(join(here,'..',file))).digest('hex'),hash);};
await verifyPins();const migrations=(await readdir(join(here,'../migrations'))).filter(n=>n.endsWith('.sql')).sort();assert.equal(migrations.length,51);assert.equal(Object.keys(pins).length,60);
const results=[],roots=[];let finished=false;
try{
 for(const scenario of startupScenarios){
  const root=await mkdtemp(join(tmpdir(),'strada-mixed-order-test-'));roots.push(root);assertLocalRoot(root);
  const databasePort=await unusedLocalPort(),clusterPassword=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex'),secret=randomBytes(48).toString('hex');
  const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password:clusterPassword,port:databasePort,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=30000'],onLog:()=>{},onError:()=>{}});
  const query=async sql=>{const c=cluster.getPgClient('postgres','127.0.0.1');try{await c.connect();return await c.query(sql);}finally{await c.end();}};
  let child;
  try{
   await cluster.initialise();await cluster.start();
   await query(await readFile(join(here,'auth-shim.sql'),'utf8'));await query(await readFile(join(here,'postgrest-auth-shim.sql'),'utf8'));
   await query(`create role strada_startup_authenticator login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls password '${password}';grant authenticated,anon to strada_startup_authenticator;`);
   const tool=await acquirePostgrest(root);let level=0;
   for(const stage of scenario.stages){
    const wanted=stage==='empty'?0:stage==='installed'?1:2;
    if(level<1&&wanted>=1){for(const name of migrations)await query(await readFile(join(here,'../migrations',name),'utf8'));level=1;}
    if(level<2&&wanted>=2){for(const name of startupProposalFiles)await query(await readFile(join(here,'..',name),'utf8'));level=2;}
    const metadata=(await query(`select jsonb_build_object('public_relations',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in('r','p','v','m')),
     'public_functions',(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'),
     'function_signature',(select md5(coalesce(string_agg(pg_get_functiondef(p.oid),'' order by p.oid::regprocedure::text),'')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind in('f','p')));`)).rows[0].jsonb_build_object;
    if(level){const counts=(await query(`select jsonb_build_object('products',(select count(*) from public.products),'stock',(select count(*) from public.batches),'orders',(select count(*) from public.orders),'payments',(select count(*) from public.payment_transactions));`)).rows[0].jsonb_build_object;assert.deepEqual(counts,{products:0,stock:0,orders:0,payments:0});metadata.business_counts=counts;}
    const port=await unusedLocalPort();let log='',launchError=null;
    child=spawn(tool.executable,[],{cwd:root,windowsHide:true,env:{...postgrestProcessEnvironment(),...localStartupSettings(databasePort,port,password,secret)},stdio:['ignore','pipe','pipe']});
    const awaitClose=observeOwnedProcessClosure(child);child.once('error',e=>{launchError=e.code??'unknown';});for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{log=(log+b.toString()).slice(-12000);});
    const started=performance.now();let ready=false,httpStatus=null;
    for(let n=0;n<150;n++){
     if(launchError||child.exitCode!==null)break;
     try{const response=await fetch(`http://127.0.0.1:${port}`,{signal:AbortSignal.timeout(1000)});httpStatus=response.status;await response.arrayBuffer();if(httpStatus===200){ready=true;break;}}catch{}
     await delay(100);
    }
    if(ready)await delay(200);const exitBeforeStop=child.exitCode,signalBeforeStop=child.signalCode;
    if(exitBeforeStop!==null||launchError)await awaitClose();
    const aliveAtReady=ready&&exitBeforeStop===null&&!launchError;await stopOwnedProcess(child);const closed=await awaitClose();child=null;
    const result={scenario:scenario.name,stage,ready:aliveAtReady,http_status:httpStatus,exit_before_stop:exitBeforeStop,signal_before_stop:signalBeforeStop,spawn_error:launchError,stdio_closed:closed,elapsed_ms:performance.now()-started,metadata,
     log:redactLocalPostgrestLog(log,password,secret).replaceAll(clusterPassword,'<local-cluster-password>')};
    results.push(result);console.log(JSON.stringify({schema_startup_probe:result}));
   }
  }finally{
   await stopOwnedProcess(child);const owned=cluster.process;try{await cluster.stop();}finally{if(owned&&owned.exitCode!==null)for(const stream of owned.stdio??[])stream?.destroy?.();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});}
   console.log(`Owned ${scenario.name} startup diagnostic database and tool root cleaned up.`);
  }
 }
 await verifyPins();finished=true;
}finally{
 const folder=resolve('coverage/mixed-kit-minimum');await mkdir(folder,{recursive:true});
 const result={cohort:'increment23_minimal_schema_startup',verified_at:new Date().toISOString(),finished,probes:results,all_ready:finished&&results.length===4&&results.every(r=>r.ready),pins:60,migrations:51,proposals:8,roots_created:roots.length,
  limits:'No business fixtures or workflow churn; staged and fresh-full-schema first process in separate owned clusters, not cold OS cache or fixture/concurrency/hosted acceptance. Different cases continue after failure; none is retried.'};
 const file=resolve(folder,Date.now()+'-schema-startup-diagnostic.json');await writeFile(file,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({schema_startup_summary:result,diagnostic_file:file}));
}
await new Promise(done=>setImmediate(done));console.log(JSON.stringify({remaining_test_resources:process.getActiveResourcesInfo(),ipc_channel:!!process.channel}));
assert.ok(finished,'Schema diagnostic did not finish.');assertStartupResults(results);
