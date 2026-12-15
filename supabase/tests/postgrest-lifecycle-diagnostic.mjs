// Closed, bounded Windows diagnostic. No business fixtures/SQL proposals,
// remote target, credential file, retry loop or accepted application fallback.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {acquirePostgrest,postgrestProcessEnvironment,stopOwnedProcess,observeOwnedProcessClosure,redactLocalPostgrestLog} from './helpers/postgrest-local.mjs';
import {unusedLocalPort} from './mixed-kit-postgrest-http.mjs';
import {startupLifecycleCases,postgresProcessSnapshot,ownedPgChildren,gracefulStopOwnedPostgres,assertLifecycleResults} from './helpers/owned-postgres-lifecycle.mjs';
const exec=promisify(execFile);
assert.equal(process.argv.length,2,'No target, credentials or scenario arguments accepted.');assert.equal(process.platform,'win32');
const baselineRows=await postgresProcessSnapshot(),baseline=baselineRows.map(r=>r.pid),results=[];
console.log(JSON.stringify({lifecycle_baseline:baselineRows}));
for(const scenario of startupLifecycleCases){
 const root=await mkdtemp(join(tmpdir(),'strada-mixed-order-test-'));
 const databasePort=await unusedLocalPort(),port=await unusedLocalPort();assert.notEqual(databasePort,port);
 const password=randomBytes(32).toString('hex'),loginPassword=randomBytes(32).toString('hex'),secret=randomBytes(48).toString('hex');
 let pgLog='',restLog='',child,parent,exitAt=null,cleanupComplete=false,shutdown=null,preStop=[],afterStop=[],record,spawnError=null;
 const scrub=s=>redactLocalPostgrestLog(s,password,secret).replaceAll(loginPassword,'<local-login-password>');
 const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password,port:databasePort,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=10000'],onLog:s=>{pgLog=(pgLog+s).slice(-24000);},onError:s=>{pgLog=(pgLog+s).slice(-24000);}});
 const query=async sql=>{const c=cluster.getPgClient('postgres','127.0.0.1');try{await c.connect();return await c.query(sql);}finally{await c.end();}};
 try{
  await cluster.initialise();await cluster.start();const server=cluster.process;server.once('exit',()=>{exitAt=new Date().toISOString();});
  const rows=await postgresProcessSnapshot(server.pid),owner=rows.find(r=>r.pid===server.pid);assert.ok(owner&&owner.command.includes(root));
  parent={pid:server.pid,created:owner.created,root};
  await query(`create role anon nologin;create role authenticated nologin;create role strada_lifecycle_authenticator login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls password '${loginPassword}';grant anon,authenticated to strada_lifecycle_authenticator;`);
  const before=(await query('select pg_postmaster_start_time()::text as started,pg_backend_pid() as backend;')).rows[0];
  const tool=await acquirePostgrest(root);
  const rtsInfo=await exec(tool.executable,['+RTS','--info','-RTS'],{windowsHide:true,timeout:10000,env:postgrestProcessEnvironment()});
  child=spawn(tool.executable,[...scenario.args],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...postgrestProcessEnvironment(),PGRST_DB_URI:`postgresql://strada_lifecycle_authenticator:${loginPassword}@127.0.0.1:${databasePort}/postgres`,PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_DB_EXTRA_SEARCH_PATH:'',PGRST_DB_CONFIG:'false',PGRST_DB_POOL:'4',PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(port),PGRST_JWT_SECRET:secret,PGRST_JWT_AUD:'authenticated',PGRST_JWT_ROLE_CLAIM_KEY:'$.role',PGRST_LOG_LEVEL:'info'}});
  const closed=observeOwnedProcessClosure(child);child.once('error',e=>{spawnError=e.code??'unknown';});for(const s of [child.stdout,child.stderr])s.on('data',b=>{restLog=(restLog+b.toString()).slice(-16000);});
  let ready=false,httpStatus=null;const began=performance.now();
  for(let i=0;i<150;i++){if(child.exitCode!==null||spawnError)break;try{const r=await fetch(`http://127.0.0.1:${port}`,{signal:AbortSignal.timeout(1000)});httpStatus=r.status;await r.arrayBuffer();if(r.status===200){ready=true;break;}}catch{}await delay(100);}
  if(child.exitCode!==null)await closed();
  let after=null,dbError=null;try{after=(await query('select pg_postmaster_start_time()::text as started,pg_backend_pid() as backend;')).rows[0];}catch(e){dbError={code:e.code,message:scrub(e.message)};}
  record={name:scenario.name,root,parent,postgrest_pid:child.pid,args:[...scenario.args],ready:ready&&child.exitCode===null,elapsed_ms:performance.now()-began,http_status:httpStatus,rest_exit_before_stop:child.exitCode,rest_signal_before_stop:child.signalCode,spawn_error:spawnError,db_before:before,db_after:after,db_healthy:!!after&&after.started===before.started,db_error:dbError,rts_info:rtsInfo.stdout.trim()};
 }catch(e){record??={name:scenario.name,root,parent,ready:false,db_healthy:false};record.error={code:e.code??null,message:scrub(e.message)};}
 finally{
  await stopOwnedProcess(child);
  if(parent){
   preStop=await postgresProcessSnapshot(parent.pid);
   try{shutdown=await gracefulStopOwnedPostgres(cluster,root);}catch(e){shutdown={error:scrub(e.message)};}
   afterStop=await postgresProcessSnapshot();
   const remaining=ownedPgChildren(afterStop,parent,baseline,exitAt);
   cleanupComplete=shutdown?.postmaster_exit===0&&!afterStop.some(r=>r.pid===parent.pid)&&remaining.length===0;
   record={...record,pre_stop_owned_children:ownedPgChildren(preStop,parent,baseline,exitAt),remaining_owned_children:remaining,shutdown,parent_exit_at:exitAt};
  }else{cluster.process=undefined;}
  record={...record,cleanup_complete:cleanupComplete,pg_log:scrub(pgLog),rest_log:scrub(restLog),baseline_preserved:baseline.every(pid=>afterStop.some(r=>r.pid===pid)),after_stop_processes:afterStop};
  if(cleanupComplete){await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});record.root_removed=true;}else record.root_retained=true;
  results.push(record);console.log(JSON.stringify({postgrest_lifecycle_case:{name:record.name,parent:record.parent,postgrest_pid:record.postgrest_pid,ready:record.ready,rest_exit_before_stop:record.rest_exit_before_stop,db_healthy:record.db_healthy,cleanup_complete:record.cleanup_complete,remaining_owned_children:record.remaining_owned_children,baseline_preserved:record.baseline_preserved}}));
 }
 if(!cleanupComplete)break; // Never create another cluster after failed cleanup.
}
const summary={cases:results,baseline,automatic_retries:0,application_or_sql_changes:false,diagnostic_rts_setting_not_adopted:true};
await mkdir(resolve('coverage/mixed-kit-minimum'),{recursive:true});
const report=resolve('coverage/mixed-kit-minimum',Date.now()+'-postgrest-lifecycle.json');await writeFile(report,JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify({postgrest_lifecycle_report:report,cases:results.map(r=>({name:r.name,ready:r.ready,db_healthy:r.db_healthy,cleanup_complete:r.cleanup_complete}))}));
assertLifecycleResults(results);
