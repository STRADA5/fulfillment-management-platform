import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile,realpath} from 'node:fs/promises';
import {dirname,basename,join,resolve,isAbsolute,delimiter} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
export const postgrestArtifact=Object.freeze({version:'16.5',bytes:15077008,sha256:'17f595b0d8dd37473d0231417dea07c5ac9f791282ff5b017fae51ff29e5de2f',
 url:'https://github.com/PostgREST/postgrest/releases/download/v16.5/postgrest-v16.5-windows-x86-64.zip'});
export function expectedLocalRaceResponse(response){
 // PostgREST maps PostgreSQL 40001 to HTTP 500, not 409. Do not accept a
 // generic server error, conflict, or unrelated constraint/permission failure.
 return response?.status===200||(response?.status===500&&response.data?.code==='40001'&&
  ['customer_intent_busy','mixed_order_busy'].includes(response.data.message));
}
export function redactLocalPostgrestLog(log,password,secret){
 return log.replaceAll(password,'<local-password>').replaceAll(secret,'<local-jwt-secret>')
  .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi,'<local-database-uri>');
}
// Observe close before startup: child exit can precede stdout/stderr drain.
// Diagnostic-only bounded wait; never retries, kills or marks startup ready.
export function observeOwnedProcessClosure(child){
 let closed=false,finish;const done=new Promise(resolve=>{finish=resolve;});
 child.once('close',()=>{closed=true;finish();});
 return async()=>{
  if(!closed)await new Promise(resolve=>{
   const timer=setTimeout(resolve,1000);done.then(()=>{clearTimeout(timer);resolve();});
  });
  return closed;
 };
}
export function assertLocalRoot(root){
 assert.equal(dirname(resolve(root)),resolve(tmpdir()),'Only a freshly owned temporary root is accepted.');
 assert.ok(basename(root).startsWith('strada-mixed-order-test-'));assert.notEqual(resolve(root),resolve(tmpdir()));
}
export function checkedArchiveEntries(listing){
 const names=listing.trim().split(/\r?\n/).filter(Boolean);
 assert.ok(names.length>0&&names.length<1000);
 for(const name of names)assert.ok(!isAbsolute(name)&&!name.includes('..')&&!/^[a-z]:|^[/\\]/i.test(name),'Archive entries must stay relative and owned.');
 const matches=names.filter(n=>/(^|[/\\])postgrest\.exe$/i.test(n));assert.equal(matches.length,1);return matches[0];
}
export async function acquirePostgrest(root){
 assertLocalRoot(root);assert.equal(await realpath(root),join(await realpath(tmpdir()),basename(root)));
 assert.equal(process.platform,'win32','This pinned artifact supports Windows only.');
 const folder=join(root,'postgrest-tool');await mkdir(folder);const archive=join(folder,'postgrest.zip');
 const response=await fetch(postgrestArtifact.url,{signal:AbortSignal.timeout(60000)});assert.equal(response.status,200);
 assert.ok(['github.com','release-assets.githubusercontent.com'].includes(new URL(response.url).hostname));
 const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.length,postgrestArtifact.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),postgrestArtifact.sha256);
 await writeFile(archive,bytes);const {stdout}=await exec('tar.exe',['-tf',archive],{windowsHide:true});const entry=checkedArchiveEntries(stdout);
 await exec('tar.exe',['-xf',archive,'-C',folder],{windowsHide:true});const executable=join(folder,entry);
 assert.ok((await realpath(executable)).startsWith((await realpath(folder))+'\\'));
 const version=await exec(executable,['--version'],{windowsHide:true,env:postgrestProcessEnvironment()});assert.match(version.stdout,/16\.5/);
 return {executable,version:version.stdout.trim()};
}
export function localProcessEnvironment(){
 return Object.fromEntries(Object.entries(process.env).filter(([k])=>['path','pathext','systemroot','windir','temp','tmp','userprofile','appdata','localappdata','comspec','number_of_processors','processor_architecture'].includes(k.toLowerCase())));
}
export function postgrestProcessEnvironment(){
 // Official Windows PostgREST depends on libpq. Reuse only the existing pinned
 // embedded PostgreSQL distribution in this child, never install DLLs globally.
 const env=localProcessEnvironment(),key=Object.keys(env).find(k=>k.toLowerCase()==='path')??'PATH';
 env[key]=fileURLToPath(new URL('../../../node_modules/@embedded-postgres/windows-x64/native/bin',import.meta.url))+delimiter+(env[key]??'');return env;
}
// Local acceptance candidate only. No production/default runtime change.
export function checkedNativeIoCandidate(env,platform=process.platform){
 const value=env.STRADA_NATIVE_IO_CHECKS;
 assert.ok(value===undefined||value==='1','Native I/O candidate flag must be absent or exactly 1.');
 if(value==='1'){
  assert.equal(platform,'win32','Native I/O candidate is Windows-only.');
  assert.equal(env.STRADA_POSTGREST_CHECKS,'1','Native I/O candidate requires the isolated real HTTP cohort.');
  return ['+RTS','--io-manager=native','-RTS'];
 }
 return [];
}
// Local Windows harness mitigation, not an application/provider setting.
// Use the supported native I/O backend already checked by the opt-in cohort.
// Preserve unchanged arguments on other operating systems.
export function localPostgrestArguments(platform=process.platform){
 return platform==='win32'?['+RTS','--io-manager=native','-RTS']:[];
}
export async function stopOwnedProcess(child){
 if(!child)return;
 if(child.pid!==undefined&&child.exitCode===null&&child.signalCode===null){const done=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');const timer=setTimeout(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');},3000);try{await done;}finally{clearTimeout(timer);}}
 for(const stream of child.stdio??[])stream?.destroy?.();
}
