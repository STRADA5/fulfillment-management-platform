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
import {runMixedKitOrderContracts} from './mixed-kit-order-contracts.mjs';
import {runMixedKitOrderApiContracts} from './mixed-kit-order-api-contracts.mjs';
import {runMixedKitRequestActionContracts} from './mixed-kit-request-action-contracts.mjs';
import {runMixedKitCartDiscoveryContracts} from './mixed-kit-cart-contracts.mjs';
import {runMixedKitCartActionContracts} from './mixed-kit-cart-action-contracts.mjs';
import {runMixedKitCartScreenContracts} from './mixed-kit-cart-screen-contracts.mjs';
import {runMixedKitStaffContracts} from './mixed-kit-staff-contracts.mjs';
import {runMixedKitStaffWriteContracts} from './mixed-kit-staff-write-contracts.mjs';
import {runMixedKitPolicyActionContracts} from './mixed-kit-policy-action-contracts.mjs';
import {assertLargeBrowserCohortFlags} from './mixed-kit-large-browser-catalog.mjs';
import {assertSelectedCapacityFlags,runMixedKitSelectedCapacity} from './mixed-kit-selected-capacity.mjs';
import {assertSelectedBrowserFlags} from './mixed-kit-selected-browser.mjs';
import {assertOriginalBrowserFlags} from './mixed-kit-original-browser.mjs';
import {assertCatalogProfileFlags,runMixedKitCatalogProfile} from './mixed-kit-catalog-profile.mjs';
import {assertSpecificationPrototypeFlags} from './specification-single-evaluation.mjs';
import {assertSpecificationCandidateFlags,verifyAndApplySpecificationCandidate} from './specification-single-evaluation-candidate.mjs';
import {checkedNativeIoCandidate} from './helpers/postgrest-local.mjs';
import {postgresProcessSnapshot,ownedPgChildren,gracefulStopOwnedPostgres} from './helpers/owned-postgres-lifecycle.mjs';
assert.equal(process.argv.length,2,'No connection, credentials or target arguments are accepted.');
const sharedStockPlanOnly=process.env.STRADA_SHARED_STOCK_PLAN_CHECKS==='1';
const sharedStockHoldChecks=process.env.STRADA_SHARED_STOCK_HOLD_CHECKS==='1';
const sharedStockCheckoutChecks=process.env.STRADA_SHARED_STOCK_CHECKOUT_CHECKS==='1';
const sharedStockBrowser=process.env.STRADA_SHARED_STOCK_BROWSER==='1';
const providerInspection=process.env.STRADA_PROVIDER_INSPECTION_CHECKS==='1';
const privatePilotOffers=process.env.STRADA_PRIVATE_PILOT_OFFER_CHECKS==='1';
const stripeSandboxAcceptance=process.env.STRADA_RUN_STRIPE_SANDBOX_ACCEPTANCE==='1';
assert.ok(!stripeSandboxAcceptance||sharedStockCheckoutChecks&&providerInspection&&privatePilotOffers&&!sharedStockBrowser,
 'Stripe sandbox acceptance requires the isolated Panama City checkout fixture and no browser fixture transport.');
assert.ok(!privatePilotOffers||sharedStockCheckoutChecks,'Private pilot offers require the isolated checkout cohort.');
assert.ok(!providerInspection||sharedStockCheckoutChecks,'Provider inspection requires the isolated checkout cohort.');
assert.ok(!sharedStockBrowser||sharedStockCheckoutChecks,'The assembly browser requires the isolated checkout cohort.');
assert.ok(!sharedStockHoldChecks||sharedStockPlanOnly,'The hold proposal is only for the isolated shared-stock cohort.');
assert.ok(!sharedStockCheckoutChecks||sharedStockHoldChecks,'The checkout proposal requires the isolated hold cohort.');
assert.ok(!(process.env.STRADA_CATALOG_SCALE_CHECKS==='1'&&(process.env.STRADA_POSTGREST_CHECKS==='1'||process.env.STRADA_POSTGREST_BROWSER==='1')),'Scale characterization cannot alter the separate fixed-size HTTP/browser fixture.');
assert.ok(!(process.env.STRADA_LONG_SPEC_CHECKS==='1'&&process.env.STRADA_CATALOG_SCALE_CHECKS==='1'),'Long-specification acceptance must not alter the historical scale corpus.');
assertLargeBrowserCohortFlags(process.env);
assertSelectedCapacityFlags(process.env);
assertSelectedBrowserFlags(process.env);
assertOriginalBrowserFlags(process.env);
assertCatalogProfileFlags(process.env);
assertSpecificationPrototypeFlags(process.env);
const specificationCandidate=assertSpecificationCandidateFlags(process.env);
checkedNativeIoCandidate(process.env);
// The narrow stock check can run on a busy workstation. Give Windows a bounded
// longer window for the same process evidence without skipping any guard.
const processSnapshot=pid=>postgresProcessSnapshot(pid,sharedStockPlanOnly?{timeoutMs:45000}:undefined);
const ownedBaseline=process.platform==='win32'?await processSnapshot():[];let ownedParent,ownedExitAt=null;
const here=dirname(fileURLToPath(import.meta.url)),root=await mkdtemp(join(tmpdir(),'strada-mixed-order-test-'));
assert.equal(dirname(resolve(root)),resolve(tmpdir()));assert.ok(basename(root).startsWith('strada-mixed-order-test-'));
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
 await cluster.initialise();await cluster.start();
 if(process.platform==='win32'){
  const ownedHandle=cluster.process;ownedHandle.once('exit',()=>{ownedExitAt=new Date().toISOString();});
  const ownedIdentity=(await processSnapshot(ownedHandle.pid)).find(r=>r.pid===ownedHandle.pid);
  assert.ok(ownedIdentity&&ownedIdentity.command.includes(root),'New postmaster ownership must match this root.');
  ownedParent={pid:ownedHandle.pid,created:ownedIdentity.created,root};
 }
 console.log((await adapter.exec('select version()')).trim());
 await query(await readFile(join(here,'auth-shim.sql'),'utf8'));
 for(const name of migrations)await query(await readFile(join(here,'../migrations',name),'utf8'));
 await query(await readFile(join(here,'assertions.sql'),'utf8'));
 if(sharedStockPlanOnly){
  const {runSharedStockPlanContracts}=await import('./shared-stock-plan-contracts.mjs');
  const checks=await runSharedStockPlanContracts(adapter,here);
  console.log(`Shared-stock planner: ${checks} disposable installed-schema checks passed. Existing hold/replay and row contention only; no new shared checkout writer.`);
  if(sharedStockHoldChecks){
   await query(await readFile(join(here,'../proposed-shared-stock-assembly-hold.sql'),'utf8'));
   const {runSharedStockHoldContracts}=await import('./shared-stock-hold-contracts.mjs');
   const holdChecks=await runSharedStockHoldContracts(adapter);
   console.log(`Shared-stock assembly hold: ${holdChecks} private write, retry and release checks passed.`);
   if(sharedStockCheckoutChecks){
    for(const file of ['proposed-mixed-kit-minimum-evaluator.sql','proposed-mixed-kit-account-context.sql','proposed-mixed-kit-policy-binding.sql','proposed-mixed-kit-order-gateway.sql','proposed-shared-stock-checkout.sql','proposed-shared-stock-assembly-manifest.sql','proposed-shared-stock-inspection-delegation.sql','proposed-shared-stock-assembly-completion.sql','proposed-shared-stock-order-handoff-plan.sql','proposed-shared-stock-order-finalization.sql','proposed-shared-stock-order-api.sql','proposed-shared-stock-staff-api.sql'])await query(await readFile(join(here,'..',file),'utf8'));
    const {runSharedStockCheckoutContracts}=await import('./shared-stock-checkout-contracts.mjs');
    if(privatePilotOffers)await query(await readFile(join(here,'../proposed-private-pilot-offer-approval.sql'),'utf8'));
    const sandboxAcceptance=stripeSandboxAcceptance?(await import('./shared-stock-sandbox-acceptance.mjs')).acceptSharedStockSandbox:undefined;
    const checkoutChecks=await runSharedStockCheckoutContracts(adapter,here,sharedStockBrowser?{root,postgresPort:port}:undefined,{providerInspection,privatePilotOffers,sandboxAcceptance});
    console.log(`Shared-stock checkout: ${checkoutChecks} buyer review, contention, confirmation, packing gate and cancellation checks passed.`);
   }
  }
 }else{
 if(specificationCandidate)await verifyAndApplySpecificationCandidate(query);
 await query(await readFile(join(here,'../proposed-mixed-kit-minimum-evaluator.sql'),'utf8'));
 await query(await readFile(join(here,'../proposed-mixed-kit-account-context.sql'),'utf8'));
 await query(await readFile(join(here,'../proposed-mixed-kit-policy-binding.sql'),'utf8'));
 let policyAssertions=0,orderAssertions=0,apiAssertions=0,actionAssertions=0,cartAssertions=0,cartActionAssertions=0,screenAssertions=0,staffAssertions=0,staffWriteAssertions=0,policyActionAssertions=0,postgrestResult=null;
const assertions=await runMixedKitContextContracts(adapter,here,{longSpecifications:process.env.STRADA_LONG_SPEC_CHECKS==='1',onFixture:async fixture=>{policyAssertions=await runMixedKitPolicyContracts(adapter,fixture,{onFixture:async orderFixture=>{orderAssertions=await runMixedKitOrderContracts(adapter,here,orderFixture,{onFixture:async apiFixture=>{apiAssertions=await runMixedKitOrderApiContracts(adapter,here,apiFixture,{onFixture:async actionFixture=>{actionAssertions=await runMixedKitRequestActionContracts(adapter,actionFixture,{onFixture:async cartFixture=>{cartAssertions=await runMixedKitCartDiscoveryContracts(adapter,here,cartFixture,{onFixture:async registrationFixture=>{cartActionAssertions=await runMixedKitCartActionContracts(adapter,registrationFixture,{onFixture:async screenFixture=>{screenAssertions=await runMixedKitCartScreenContracts(adapter,screenFixture,{onFixture:async staffFixture=>{staffAssertions=await runMixedKitStaffContracts(adapter,here,staffFixture,{onFixture:async writeFixture=>{staffWriteAssertions=await runMixedKitStaffWriteContracts(adapter,here,writeFixture,{onFixture:async policyFixture=>{policyActionAssertions=await runMixedKitPolicyActionContracts(adapter,policyFixture);if(process.env.STRADA_CATALOG_PROFILE_CHECKS==='1')await runMixedKitCatalogProfile({adapter,fixture:policyFixture,root,prototype:process.env.STRADA_SPECIFICATION_PROTOTYPE_CHECKS==='1'});if(process.env.STRADA_SELECTED_CAPACITY_CHECKS==='1')await runMixedKitSelectedCapacity({adapter,fixture:policyFixture,root});if(process.env.STRADA_CATALOG_SCALE_CHECKS==='1'){const {runMixedKitCatalogScale}=await import('./mixed-kit-catalog-scale.mjs');await runMixedKitCatalogScale({adapter,fixture:policyFixture,root});}if(process.env.STRADA_POSTGREST_CHECKS==='1'){const {runMixedKitPostgrestHttp}=await import('./mixed-kit-postgrest-http.mjs');postgrestResult=await runMixedKitPostgrestHttp({adapter,fixture:policyFixture,root,postgresPort:port});}}});}});}});}});}});}});}});}});}});}});
 console.log(`Mixed-kit installed-schema order checks complete: ${assertions} context + ${policyAssertions} policy + ${orderAssertions} gateway + ${apiAssertions} authenticated API + ${actionAssertions} production-action bridge + ${cartAssertions} cart discovery + ${cartActionAssertions} cart registration-action + ${screenAssertions} connected cart action handoff + ${staffAssertions} staff evidence + ${staffWriteAssertions} staff write + ${policyActionAssertions} policy action assertions; ${Object.keys(pins).length} pins unchanged; no hosted services.`);
 if(postgrestResult)console.log(JSON.stringify({local_postgrest:postgrestResult}));
 }
 for(const [file,hash]of Object.entries(pins))assert.equal(createHash('sha256').update(await readFile(join(here,'..',file))).digest('hex'),hash);
}catch(error){
 console.error('Local database checks failed:',error);
 throw error;
}finally{
 // Do not use the dependency's forced taskkill-tree shutdown. Preserve root
 // and exact owned handle on any attribution/shutdown/child-cleanup failure.
 if(process.platform==='win32'){
  if(ownedParent){
   await gracefulStopOwnedPostgres(cluster,root);
   const afterStop=await processSnapshot();
   assert.ok(!afterStop.some(r=>r.pid===ownedParent.pid),'Owned postmaster remains.');
   assert.deepEqual(ownedPgChildren(afterStop,ownedParent,ownedBaseline.map(r=>r.pid),ownedExitAt),[]);
   assert.ok(ownedBaseline.every(b=>afterStop.some(r=>r.pid===b.pid&&r.created===b.created)),'Baseline process identity changed.');
  }else assert.equal(cluster.process,undefined,'Unattributed postmaster/root retained; no forced cleanup.');
 }else{
  // Preserve the dependency's original non-Windows signal-based stop path.
  const ownedHandle=cluster.process;
  await cluster.stop();
  if(ownedHandle&&ownedHandle.exitCode!==null)for(const stream of ownedHandle.stdio??[])stream?.destroy?.();
 }
 await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});
 console.log('Disposable mixed-kit order cluster and owned temporary directory cleaned up.');
}
await new Promise(done=>setImmediate(done));
console.log(JSON.stringify({remaining_test_resources:process.getActiveResourcesInfo(),ipc_channel:!!process.channel}));
