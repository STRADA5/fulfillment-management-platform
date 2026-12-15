// Test infrastructure only. Never accepts an external connection/cluster target.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,realpath} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertLocalRoot,localProcessEnvironment} from './postgrest-local.mjs';
const exec=promisify(execFile);
export const nativePostgres=fileURLToPath(new URL('../../../node_modules/@embedded-postgres/windows-x64/native/bin/postgres.exe',import.meta.url));
export const nativePgCtl=join(dirname(nativePostgres),'pg_ctl.exe');
const pathKey=p=>resolve(p).toLowerCase();
export const startupLifecycleCases=Object.freeze([
 Object.freeze({name:'default-first',args:Object.freeze([])}),
 Object.freeze({name:'diagnostic-single-capability',args:Object.freeze(['+RTS','-N1','-RTS'])}),
 Object.freeze({name:'default-last',args:Object.freeze([])}),
]);
export function checkedOwnedStopArguments({root,databaseDir,pid,pidText,spawnargs}){
 assertLocalRoot(root);assert.equal(pathKey(databaseDir),pathKey(join(root,'pgdata')));
 assert.ok(Number.isSafeInteger(pid)&&pid>0);assert.equal(pidText.split(/\r?\n/)[0],String(pid));
 assert.ok(Array.isArray(spawnargs));assert.equal(pathKey(spawnargs[0]),pathKey(nativePostgres));
 assert.equal(spawnargs.filter(v=>v==='-D').length,1);assert.equal(pathKey(spawnargs[spawnargs.indexOf('-D')+1]),pathKey(databaseDir));
 return ['stop','-D',databaseDir,'-m','fast','-w','-t','10'];
}
export function ownedPgChildren(rows,parent,baseline,exitedAt=null){
 assert.ok(Number.isSafeInteger(parent.pid)&&parent.pid>0);assert.ok(Number.isFinite(Date.parse(parent.created)));
 const from=Date.parse(parent.created),until=exitedAt===null?Infinity:Date.parse(exitedAt);assert.ok(until>=from);
 return rows.filter(r=>r.name==='postgres.exe'&&r.parent===parent.pid&&!baseline.includes(r.pid)&&
  Date.parse(r.created)>=from&&Date.parse(r.created)<=until);
}
export function assertLifecycleResults(results){
 assert.deepEqual(results.map(r=>r.name),startupLifecycleCases.map(r=>r.name));
 assert.ok(results.every(r=>r.ready===true&&r.db_healthy===true&&r.cleanup_complete===true),'Startup/lifecycle diagnostic has failures; preserved evidence is not runtime acceptance.');
}
export async function postgresProcessSnapshot(ownedPid=0,{timeoutMs=15000}={}){
 assert.ok(Number.isSafeInteger(ownedPid)&&ownedPid>=0);
 assert.ok(Number.isSafeInteger(timeoutMs)&&timeoutMs>=15000&&timeoutMs<=45000);
 const script=`$ErrorActionPreference='Stop';$rows=@(Get-CimInstance Win32_Process -Filter "Name = 'postgres.exe' OR Name = 'postgrest.exe'" | ForEach-Object {
  [pscustomobject]@{pid=[int]$_.ProcessId;parent=[int]$_.ParentProcessId;created=$_.CreationDate.ToUniversalTime().ToString('o');name=$_.Name;command=$(if($_.ProcessId -eq ${ownedPid}){$_.CommandLine}else{$null})}
 });ConvertTo-Json -InputObject $rows -Compress`;
 const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,timeout:timeoutMs,maxBuffer:128000,env:localProcessEnvironment()});
 const rows=JSON.parse(stdout.replace(/^\uFEFF/,''));assert.ok(Array.isArray(rows));return rows;
}
export async function gracefulStopOwnedPostgres(cluster,root){
 assertLocalRoot(root);assert.equal(pathKey(await realpath(root)),pathKey(root));
 const server=cluster.process;assert.ok(server&&Number.isSafeInteger(server.pid));
 const databaseDir=join(root,'pgdata');assert.equal(pathKey(await realpath(databaseDir)),pathKey(databaseDir));
 const args=checkedOwnedStopArguments({root,databaseDir,pid:server.pid,pidText:await readFile(join(databaseDir,'postmaster.pid'),'utf8'),spawnargs:server.spawnargs});
 // Prevent embedded-postgres's async-exit hook from invoking taskkill /f /t.
 // Retain this exact owned child handle and root if graceful shutdown fails.
 cluster.process=undefined;
 const exited=new Promise(done=>server.exitCode!==null||server.signalCode!==null?done():server.once('exit',done));
 await exec(nativePgCtl,args,{windowsHide:true,timeout:15000,maxBuffer:128000,env:localProcessEnvironment()});
 await Promise.race([exited,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('Owned postmaster did not exit after pg_ctl')),1000);exited.then(()=>clearTimeout(timer));})]);
 assert.equal(server.exitCode,0,'Graceful postmaster exit must be successful.');
 for(const stream of server.stdio??[])stream?.destroy?.();
 return {mode:'pg_ctl_fast_wait',postmaster_exit:server.exitCode};
}
