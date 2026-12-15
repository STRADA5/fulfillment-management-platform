// Closed non-debugger diagnostic. Only output handles vary; no business data,
// production setting, external target, credential file or automatic retry.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {mkdtemp,rm,mkdir,writeFile,open,readFile,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {acquirePostgrest,postgrestProcessEnvironment,stopOwnedProcess,observeOwnedProcessClosure,redactLocalPostgrestLog} from './helpers/postgrest-local.mjs';
import {postgresProcessSnapshot,ownedPgChildren,gracefulStopOwnedPostgres} from './helpers/owned-postgres-lifecycle.mjs';
import {stdioStartupCases,diagnosticStdio,assertStdioDiagnosticResults} from './helpers/postgrest-stdio-scenarios.mjs';
import {unusedLocalPort} from './mixed-kit-postgrest-http.mjs';
assert.equal(process.argv.length,2,'No scenario, connection or credential arguments accepted.');
assert.equal(process.platform,'win32');
const baselineRows=await postgresProcessSnapshot(),baseline=baselineRows.map(r=>r.pid),results=[];
for(const scenario of stdioStartupCases){
 const root=await mkdtemp(join(tmpdir(),'strada-mixed-order-test-'));
 const databasePort=await unusedLocalPort(),port=await unusedLocalPort();assert.notEqual(databasePort,port);
 const password=randomBytes(32).toString('hex'),login=randomBytes(32).toString('hex'),secret=randomBytes(48).toString('hex');
 const scrub=s=>redactLocalPostgrestLog(s,password,secret).replaceAll(login,'<local-login-password>');
 let pgLog='',restLog='',child,file,parent,exitAt=null,spawnError=null,closed,cleanupComplete=false;
 let record={name:scenario.name,mode:scenario.mode,root,ready:false,db_healthy:false};
 const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password,port:databasePort,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off','-c','statement_timeout=10000'],onLog:s=>{pgLog=(pgLog+s).slice(-24000);},onError:s=>{pgLog=(pgLog+s).slice(-24000);}});
 const query=async sql=>{const c=cluster.getPgClient('postgres','127.0.0.1');try{await c.connect();return await c.query(sql);}finally{await c.end();}};
 try{
  await cluster.initialise();await cluster.start();const server=cluster.process;
  server.once('exit',()=>{exitAt=new Date().toISOString();});
  const owner=(await postgresProcessSnapshot(server.pid)).find(r=>r.pid===server.pid);
  assert.ok(owner&&owner.command.includes(root));parent={pid:server.pid,created:owner.created,root};record.parent=parent;
  await query(`create role anon nologin;create role authenticated nologin;create role strada_stdio_authenticator login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls password '${login}';grant anon,authenticated to strada_stdio_authenticator;`);
  const before=(await query('select pg_postmaster_start_time()::text as started;')).rows[0].started;
  const tool=await acquirePostgrest(root);record.tool_version=tool.version;
  if(scenario.mode==='file')file=await open(join(root,'postgrest-stdio.log'),'wx');
  child=spawn(tool.executable,[],{cwd:root,windowsHide:true,stdio:diagnosticStdio(scenario.mode,file?.fd),env:{...postgrestProcessEnvironment(),PGRST_DB_URI:`postgresql://strada_stdio_authenticator:${login}@127.0.0.1:${databasePort}/postgres`,PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_DB_EXTRA_SEARCH_PATH:'',PGRST_DB_CONFIG:'false',PGRST_DB_POOL:'4',PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(port),PGRST_JWT_SECRET:secret,PGRST_JWT_AUD:'authenticated',PGRST_JWT_ROLE_CLAIM_KEY:'$.role',PGRST_LOG_LEVEL:'info'}});
  record.postgrest_pid=child.pid;closed=observeOwnedProcessClosure(child);
  child.once('error',e=>{spawnError=e.code??'unknown';});
  for(const stream of [child.stdout,child.stderr])stream?.on('data',b=>{restLog=(restLog+b.toString()).slice(-16000);});
  let ready=false,status=null;const began=performance.now();
  while(performance.now()-began<15000){
   if(child.exitCode!==null||spawnError)break;
   try{const response=await fetch(`http://127.0.0.1:${port}`,{signal:AbortSignal.timeout(250)});status=response.status;await response.arrayBuffer();if(status===200){ready=true;break;}}catch{}
   await delay(100);
  }
  if(child.exitCode!==null)await closed();
  let after=null,dbError=null;try{after=(await query('select pg_postmaster_start_time()::text as started;')).rows[0].started;}catch(e){dbError={code:e.code??null,message:scrub(e.message)};}
  Object.assign(record,{ready:ready&&child.exitCode===null,http_status:status,rest_exit_before_stop:child.exitCode,rest_signal_before_stop:child.signalCode,spawn_error:spawnError,elapsed_ms:performance.now()-began,db_before:before,db_after:after,db_healthy:after===before,db_error:dbError});
 }catch(e){record.error={code:e.code??null,message:scrub(e.message)};}
 finally{
  try{await stopOwnedProcess(child);record.stdio_closed=closed?await closed():false;}catch(e){record.rest_cleanup_error=scrub(e.message);}
  try{await file?.close();if(scenario.mode==='file'&&file){const logPath=join(root,'postgrest-stdio.log');assert.ok((await stat(logPath)).size<1048576);restLog=(await readFile(logPath,'utf8')).slice(-16000);}}catch(e){record.log_cleanup_error=scrub(e.message);}
  if(parent){
   try{record.shutdown=await gracefulStopOwnedPostgres(cluster,root);}catch(e){record.shutdown={error:scrub(e.message)};}
   const rows=await postgresProcessSnapshot();record.after_stop_processes=rows;
   record.remaining_owned_children=ownedPgChildren(rows,parent,baseline,exitAt);
   record.baseline_preserved=baselineRows.every(b=>rows.some(r=>r.pid===b.pid&&r.created===b.created));
   cleanupComplete=record.shutdown?.postmaster_exit===0&&!rows.some(r=>r.pid===parent.pid)&&record.remaining_owned_children.length===0&&!rows.some(r=>r.pid===child?.pid)&&!record.rest_cleanup_error&&!record.log_cleanup_error;
  }else{cluster.process=undefined;}
  Object.assign(record,{cleanup_complete:cleanupComplete,pg_log:scrub(pgLog),rest_log:scrub(restLog)});
  if(cleanupComplete){await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});record.root_removed=true;}else record.root_retained=true;
  results.push(record);
  console.log(JSON.stringify({stdio_case:{name:record.name,mode:record.mode,ready:record.ready,http_status:record.http_status,rest_exit_before_stop:record.rest_exit_before_stop,db_healthy:record.db_healthy,cleanup_complete:record.cleanup_complete,baseline_preserved:record.baseline_preserved}}));
 }
 if(!cleanupComplete)break;
}
const summary={cohort:'increment33_non_debugger_stdio',baseline:baselineRows,cases:results,automatic_retries:0,debugger_used:false,production_stdio_changed:false,application_acceptance:false};
const folder=resolve('coverage/mixed-kit-minimum');await mkdir(folder,{recursive:true});
const report=join(folder,Date.now()+'-postgrest-stdio.json');await writeFile(report,JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify({stdio_report:report,cases:results.map(r=>({name:r.name,ready:r.ready,cleanup_complete:r.cleanup_complete}))}));
assertStdioDiagnosticResults(results);
