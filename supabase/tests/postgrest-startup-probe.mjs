// Diagnostic only: own empty loopback cluster, no application or hosted data.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {acquirePostgrest,assertLocalRoot,postgrestProcessEnvironment,stopOwnedProcess} from './helpers/postgrest-local.mjs';
import {unusedLocalPort} from './mixed-kit-postgrest-http.mjs';
assert.equal(process.argv.length,2);
const root=await mkdtemp(join(tmpdir(),'strada-mixed-order-test-'));assertLocalRoot(root);
const port=await unusedLocalPort(),password=randomBytes(32).toString('hex');
const cluster=new EmbeddedPostgres({databaseDir:join(root,'pgdata'),user:'postgres',password,port,authMethod:'scram-sha-256',persistent:true,createPostgresUser:false,initdbFlags:['--encoding=UTF8','--no-locale'],postgresFlags:['-h','127.0.0.1'],onLog:()=>{},onError:()=>{}});
let child;
try{
 await cluster.initialise();await cluster.start();const c=cluster.getPgClient('postgres','127.0.0.1');try{await c.connect();await c.query(`create role anon nologin;create role authenticated nologin;create role startup_authenticator login noinherit password '${password}';grant anon,authenticated to startup_authenticator;`);}finally{await c.end();}
 const tool=await acquirePostgrest(root);
 for(let n=0;n<2;n++){
  const http=await unusedLocalPort();let logs='';
  child=spawn(tool.executable,[],{cwd:root,windowsHide:true,env:{...postgrestProcessEnvironment(),PGRST_DB_URI:`postgresql://startup_authenticator:${password}@127.0.0.1:${port}/postgres`,PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_DB_CONFIG:'false',PGRST_DB_POOL:'4',PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(http),PGRST_JWT_SECRET:randomBytes(48).toString('hex'),PGRST_LOG_LEVEL:'info'},stdio:['ignore','pipe','pipe']});
  for(const s of [child.stdout,child.stderr])s.on('data',b=>{logs=(logs+b.toString()).slice(-5000);});
  let ready=false;for(let i=0;i<100;i++){if(child.exitCode!==null)break;try{if((await fetch(`http://127.0.0.1:${http}`)).status===200){ready=true;break;}}catch{}await delay(100);}
  console.log(JSON.stringify({startup_probe:n+1,ready,exit:child.exitCode,signal:child.signalCode,log:logs.replaceAll(password,'<local-password>')}));await stopOwnedProcess(child);
  assert.ok(ready,'Disposable PostgREST startup probe must become ready.');
 }
}finally{await stopOwnedProcess(child);const owned=cluster.process;try{await cluster.stop();}finally{if(owned&&owned.exitCode!==null)for(const stream of owned.stdio??[])stream?.destroy?.();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});}console.log('Owned startup-probe database and tool root cleaned up.');}
