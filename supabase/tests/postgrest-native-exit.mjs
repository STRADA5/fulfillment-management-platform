// One freshly created default-runtime child under an unprivileged Windows
// debugger. Never attaches to existing PIDs; no stack/heap/environment dump.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {mkdtemp,rm,readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {acquirePostgrest,postgrestProcessEnvironment,localProcessEnvironment,redactLocalPostgrestLog} from './helpers/postgrest-local.mjs';
import {postgresProcessSnapshot,ownedPgChildren,gracefulStopOwnedPostgres} from './helpers/owned-postgres-lifecycle.mjs';
import {unusedLocalPort} from './mixed-kit-postgrest-http.mjs';
assert.equal(process.argv.length,2);assert.equal(process.platform,'win32');
// Owner approved this one isolated trace in the already-configured host.
// No execution-policy argument, fallback host or externally selected target.
const approvedTraceHost=String.raw`C:\Users\seatr\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe`;
const baseline=await postgresProcessSnapshot(),ids=baseline.map(r=>r.pid),root=await mkdtemp(join(tmpdir(),'strada-mixed-order-test-'));
const port=await unusedLocalPort(),http=await unusedLocalPort(),password=randomBytes(32).toString('hex'),login=randomBytes(32).toString('hex'),secret=randomBytes(48).toString('hex');
const scrub=s=>redactLocalPostgrestLog(s,password,secret).replaceAll(login,'<local-login-password>');
let pgLog='',parent,exitAt=null,record={cohort:'increment32_approved_native_exit_only',root,baseline,trace_host:approvedTraceHost,approval_scope:'one_isolated_local_trace_no_policy_change_no_existing_process_attach'},complete=false;
const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password,port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1','-c','fsync=off'],onLog:s=>{pgLog=(pgLog+s).slice(-24000);},onError:s=>{pgLog=(pgLog+s).slice(-24000);}});
const query=async sql=>{const c=cluster.getPgClient('postgres','127.0.0.1');try{await c.connect();return await c.query(sql);}finally{await c.end();}};
try{
 await cluster.initialise();await cluster.start();const server=cluster.process;server.once('exit',()=>{exitAt=new Date().toISOString();});
 const owner=(await postgresProcessSnapshot(server.pid)).find(r=>r.pid===server.pid);assert.ok(owner&&owner.command.includes(root));parent={pid:server.pid,created:owner.created,root};record.parent=parent;
 await query(`create role anon nologin;create role authenticated nologin;create role strada_native_authenticator login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls password '${login}';grant anon,authenticated to strada_native_authenticator;`);
 const before=(await query('select pg_postmaster_start_time()::text as started;')).rows[0].started;
 const tool=await acquirePostgrest(root),environment={...postgrestProcessEnvironment(),PGRST_DB_URI:`postgresql://strada_native_authenticator:${login}@127.0.0.1:${port}/postgres`,PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_DB_EXTRA_SEARCH_PATH:'',PGRST_DB_CONFIG:'false',PGRST_DB_POOL:'4',PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(http),PGRST_JWT_SECRET:secret,PGRST_JWT_AUD:'authenticated',PGRST_JWT_ROLE_CLAIM_KEY:'$.role',PGRST_LOG_LEVEL:'info'};
 const debug=spawn(approvedTraceHost,['-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('./helpers/trace-owned-postgrest.ps1',import.meta.url))],{windowsHide:true,env:localProcessEnvironment(),stdio:['pipe','pipe','pipe']});
 let stdout='',stderr='';debug.stdout.on('data',b=>{stdout+=b.toString();});debug.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-10000);});debug.stdin.end(JSON.stringify({root,executable:tool.executable,environment}));
 const code=await new Promise((done,reject)=>{debug.once('error',reject);debug.once('close',done);});
 record.debugger_exit=code;if(code!==0)throw Error('Native debugger failed: '+scrub(stderr));record.trace=JSON.parse(stdout.replace(/^\uFEFF/,''));
 record.rest_log=scrub(await readFile(join(root,'native-postgrest.log'),'utf8'));record.db_healthy=(await query('select pg_postmaster_start_time()::text as started;')).rows[0].started===before;
 complete=record.trace.exited===true;
}catch(e){record.error={code:e.code??null,message:scrub(e.message)};}
finally{
 if(parent){try{record.shutdown=await gracefulStopOwnedPostgres(cluster,root);}catch(e){record.shutdown={error:scrub(e.message)};}
  const rows=await postgresProcessSnapshot();record.remaining_owned_children=ownedPgChildren(rows,parent,ids,exitAt);record.after=rows;record.cleanup_complete=record.shutdown.postmaster_exit===0&&!rows.some(r=>r.pid===parent.pid)&&record.remaining_owned_children.length===0;
 }else{cluster.process=undefined;record.cleanup_complete=false;}
 record.pg_log=scrub(pgLog);if(record.cleanup_complete){await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});record.root_removed=true;}else record.root_retained=true;
 const folder=resolve('coverage/mixed-kit-minimum');await mkdir(folder,{recursive:true});const report=join(folder,Date.now()+'-postgrest-native-exit.json');await writeFile(report,JSON.stringify(record,null,2)+'\n');
 console.log(JSON.stringify({native_exit_report:report,complete,debugger_exit:record.debugger_exit,trace_exit:record.trace?.exit_code,forced_stop:record.trace?.forced_diagnostic_stop,exceptions:record.trace?.events.filter(e=>e.kind==='exception'),cleanup_complete:record.cleanup_complete}));
}
assert.ok(complete&&record.cleanup_complete,'Native trace/cleanup incomplete; this is not startup or application acceptance.');
