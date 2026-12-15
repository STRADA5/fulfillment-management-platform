import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHmac} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {acquirePostgrest,assertLocalRoot,postgrestProcessEnvironment,stopOwnedProcess,expectedLocalRaceResponse,redactLocalPostgrestLog,observeOwnedProcessClosure,localPostgrestArguments} from './helpers/postgrest-local.mjs';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
export const unusedLocalPort=()=>new Promise((resolve,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
export function localJwt(secret,actor,role='authenticated'){
 const text=[{alg:'HS256',typ:'JWT'},{sub:actor,role,aud:'authenticated',iss:'strada-disposable-test',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600}].map(v=>Buffer.from(JSON.stringify(v)).toString('base64url')).join('.');
 return text+'.'+createHmac('sha256',secret).update(text).digest('base64url');
}
export async function runMixedKitPostgrestHttp({adapter,fixture:f,root,postgresPort}){
 assertLocalRoot(root);assert.ok(Number.isInteger(postgresPort)&&postgresPort>0);
 const tool=await acquirePostgrest(root),password=randomBytes(32).toString('hex'),secret=randomBytes(48).toString('hex'),port=await unusedLocalPort(),base=`http://127.0.0.1:${port}`;
 // Fresh disposable database ONLY. This login has no application privileges
 // itself and cannot become service_role, postgres or an internal API owner.
 await adapter.exec(`create role strada_http_authenticator login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls password '${password}';grant authenticated,anon to strada_http_authenticator;`);
 await adapter.exec(await readFile(new URL('./postgrest-auth-shim.sql',import.meta.url),'utf8'));
 let log='',child;const cleanLog=()=>redactLocalPostgrestLog(log,password,secret);
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const token=actor=>localJwt(secret,actor);
 const rpc=async(name,args,actor=f.buyer,bearer=token(actor))=>{
  assert.match(name,/^[a-z][a-z0-9_]{1,79}$/);const response=await fetch(base+'/rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json',...(bearer?{Authorization:'Bearer '+bearer}:{})},body:JSON.stringify(args),signal:AbortSignal.timeout(30000)});
  return{status:response.status,data:await response.json()};
 };
 const success=async(name,args,actor)=>{const r=await rpc(name,args,actor);assert.equal(r.status,200,`${name} HTTP ${r.status}: ${JSON.stringify(r.data)}`);checks++;return r.data;};
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 try{
  child=spawn(tool.executable,localPostgrestArguments(),{cwd:root,windowsHide:true,env:{...postgrestProcessEnvironment(),PGRST_DB_URI:`postgresql://strada_http_authenticator:${password}@127.0.0.1:${postgresPort}/postgres`,PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_DB_EXTRA_SEARCH_PATH:'',PGRST_DB_CONFIG:'false',PGRST_DB_POOL:'4',PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(port),PGRST_JWT_SECRET:secret,PGRST_JWT_AUD:'authenticated',PGRST_JWT_ROLE_CLAIM_KEY:'$.role',PGRST_LOG_LEVEL:'info'},stdio:['ignore','pipe','pipe']});
  const awaitStdioClose=observeOwnedProcessClosure(child);
  for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{log=(log+b.toString()).slice(-6000);});let launchError;child.once('error',e=>{launchError=e;});
  try{
   let ready=false;for(let n=0;n<150;n++){if(launchError||child.exitCode!==null)throw Error(`Local PostgREST startup failed (exit ${child.exitCode}, signal ${child.signalCode}): ${launchError?.message??cleanLog()}`);try{const r=await fetch(base,{signal:AbortSignal.timeout(1000)});if(r.status===200){ready=true;break;}}catch{}await delay(100);}ok(ready,cleanLog());
  }catch(error){
   // Preserve sanitized startup-only evidence before the owned root is removed.
   // No DB URI, JWT, generated secret or credential enters this artifact.
   const stdioClosed=await awaitStdioClose();
   const folder=resolve('coverage/mixed-kit-minimum/postgrest-startup');await mkdir(folder,{recursive:true});
   const file=resolve(folder,Date.now()+'-startup.json'),diagnostic={verified_at:new Date().toISOString(),exit:child.exitCode,signal:child.signalCode,spawn_error:launchError?.code??null,stdio_closed:stdioClosed,log:cleanLog()};
   await writeFile(file,JSON.stringify(diagnostic,null,2)+'\n');console.error(JSON.stringify({local_postgrest_startup_diagnostic:file,exit:diagnostic.exit,signal:diagnostic.signal}));throw error;
  }
  const initial=await f.state(),scope={p_account:f.account,p_request:f.historicalRequest};
  eq((await rpc('read_customer_order_intent',scope,f.buyer,null)).status,401);
  eq((await rpc('read_customer_order_intent',scope,f.buyer,token(f.buyer).slice(0,-2)+'xx')).status,401);
  const service=await rpc('read_customer_order_intent',scope,f.buyer,localJwt(secret,f.buyer,'service_role'));ok(service.status>=400);eq(await f.state(),initial);
  eq(await scalar("select has_schema_privilege('strada_http_authenticator','app_private','USAGE');"),'false');
  const flags=parse(await adapter.exec("select jsonb_build_object('super',rolsuper,'bypass',rolbypassrls,'inherit',rolinherit) from pg_roles where rolname='strada_http_authenticator';"));deep(flags,{super:false,bypass:false,inherit:false});
  const beforePolicy=await f.readPolicyBusinessState(),context=await success('read_fulfillment_mixed_kit_policy_context',{p_owner:f.owner,p_account:f.account},f.seller),reviewRequest=randomUUID(),review={reference:'SYNTHETIC-REAL-HTTP-POLICY',account_source_checked:true,quantity_rule_checked:true,independent_price_terms_required:true};
  const reviewArgs={p_owner:f.owner,p_account:f.account,p_context:context.context,p_review:review,p_request:reviewRequest};
  await success('review_fulfillment_mixed_kit_policy',reviewArgs,f.seller);const receipt=await success('read_fulfillment_mixed_kit_policy_request',{p_owner:f.owner,p_account:f.account,p_request:reviewRequest},f.seller);
  eq(receipt.event.decision,'reviewed');eq(receipt.event.request_id,reviewRequest);eq(await f.readPolicyBusinessState(),beforePolicy);
  const policySaved=await f.state();await success('review_fulfillment_mixed_kit_policy',reviewArgs,f.seller);eq(await f.state(),policySaved);
  eq((await rpc('review_fulfillment_mixed_kit_policy',{...reviewArgs,p_review:{...review,reference:'CHANGED'}},f.seller)).status,409);eq(await f.state(),policySaved);
  const pages=[];let cursor=null;do{const p=await success('read_mixed_kit_cart',{p_account:f.account,p_after:cursor});pages.push(p);cursor=p.next_cursor;}while(cursor);eq(pages.length,2);
  const {MixedKitCartDiscoverySchema}=loadProduction('lib/customer-portal/mixed-kit-cart-contracts.ts');for(const p of pages)ok(MixedKitCartDiscoverySchema.safeParse(p).success);
  const {prepareMixedKitCartDraft,checkedMixedKitCartReview}=loadProduction('lib/customer-portal/mixed-kit-cart-review-contracts.ts');
  const chosen=[...new Map(pages.flatMap(p=>p.catalog).map(it=>[it.variant_id,it])).values()],draft=prepareMixedKitCartDraft({pages,selection:chosen.map(it=>({catalog_id:it.id,quantity:1})),notes:'SYNTHETIC-REAL-HTTP-ORDER'});eq(draft.status,'reviewable');eq(chosen.length,4);
  const empty={...draft.input,lines:[],expected_total:0};eq((await rpc('review_mixed_kit_order',{p_account:f.account,p_input:empty})).status,400);eq(await f.state(),policySaved);
  for(const size of [6,10,12]){
   const item=chosen.find(it=>it.units_per_pack===size),one=prepareMixedKitCartDraft({pages,selection:[{catalog_id:item.id,quantity:1}],notes:'SYNTHETIC-ONE-KIT-HTTP'});
   eq(one.status,'reviewable');const oneQuote=await success('review_mixed_kit_order',{p_account:f.account,p_input:one.input});
   ok(checkedMixedKitCartReview(oneQuote,one));eq(oneQuote.policy_context.evaluation.qualifying_kits,1);eq(oneQuote.policy_context.record.policy.minimum_total_kits,1);eq(await f.state(),policySaved);
  }
  const quote=await success('review_mixed_kit_order',{p_account:f.account,p_input:draft.input});ok(checkedMixedKitCartReview(quote,draft));
  const request=randomUUID(),args={p_account:f.account,p_request:request,p_review:quote},beforeRegister=await f.state();
  const summary=responses=>JSON.stringify(responses.map(r=>({status:r.status,code:r.data?.code,message:r.data?.message})));
  const registered=await Promise.all([rpc('register_mixed_kit_order',args),rpc('register_mixed_kit_order',args)]);ok(registered.some(r=>r.status===200),summary(registered));ok(registered.every(expectedLocalRaceResponse),summary(registered));
  const {MixedKitOrderRequestReadSchema}=loadProduction('lib/customer-portal/mixed-kit-order-contracts.ts');
  const saved=await success('read_mixed_kit_order_request',{p_account:f.account,p_request:request});ok(MixedKitOrderRequestReadSchema.safeParse(saved).success);eq(saved.request.base_intent.state,'prepared');eq(saved.request.confirmation,null);
  const balances=()=>Promise.all(chosen.map(it=>scalar(`select quantity_available from public.batches where id='${it.batch_id}';`)));deep(await balances(),['30','30','30','30']);
  const registeredState=await f.state();await success('register_mixed_kit_order',args);eq(await f.state(),registeredState);ok(registeredState!==beforeRegister);
  const confirmations=await Promise.all([rpc('confirm_mixed_kit_order',{p_account:f.account,p_request:request}),rpc('confirm_mixed_kit_order',{p_account:f.account,p_request:request})]);ok(confirmations.some(r=>r.status===200),summary(confirmations));ok(confirmations.every(expectedLocalRaceResponse),summary(confirmations));
  const submitted=await success('read_mixed_kit_order_request',{p_account:f.account,p_request:request});ok(MixedKitOrderRequestReadSchema.safeParse(submitted).success);eq(submitted.request.base_intent.state,'submitted');eq(submitted.request.confirmation.snapshot.hold_code_at_submission,'payment_review');eq(submitted.request.confirmation.snapshot.payment_status_at_submission,'pending');deep(await balances(),['29','29','29','29']);
  const committed=await f.state();await success('confirm_mixed_kit_order',{p_account:f.account,p_request:request});eq(await f.state(),committed);deep((await success('read_mixed_kit_order_request',{p_account:f.account,p_request:request})).request,submitted.request);
  eq(await scalar(`select count(*) from public.bulk_buyer_orders where account_id='${f.account}' and request_id='${request}';`),'1');
  const cancel=randomUUID(),cancelArgs={p_order:submitted.request.confirmation.order_id,p_request:cancel};await success('cancel_bulk_buyer_order',cancelArgs);deep(await balances(),['30','30','30','30']);const cancelled=await f.state();await success('cancel_bulk_buyer_order',cancelArgs);eq(await f.state(),cancelled);
  eq(await scalar('select count(*) from public.payment_transactions;'),'0');const wrong=await rpc('read_mixed_kit_order_request',{p_account:f.account,p_request:request},f.outsider);ok(wrong.status>=400);eq(await f.state(),cancelled);
  // Actual production actions and original-kind reader over real signed HTTP.
  // Only session acquisition is a synthetic test boundary, not GoTrue acceptance.
  // Faults are injected AFTER a real committed response; no successful result
  // is fabricated, and recovery must independently read the original key.
  let actor=f.buyer,denyRead=false,loseName=null;const calls=[];
  const client={rpc:async(name,a)=>{
   calls.push(name);if(denyRead&&name==='read_mixed_kit_order_request')throw Error('SYNTHETIC_HTTP_PROOF_UNAVAILABLE');
   const r=await rpc(name,a,actor);
   if(r.status===200&&name===loseName){loseName=null;denyRead=true;throw Error('SYNTHETIC_HTTP_COMMITTED_RESPONSE_LOST');}
   return r.status===200?{data:r.data,error:null}:{data:null,error:r.data};
  }};
  const mocks={'./data':{getCustomerPortalSession:async()=>({user:{id:actor},client})},'next/cache':{revalidatePath(){}}};
  const {readCheckoutOriginal}=loadProduction('lib/customer-portal/checkout-original.ts',mocks);
  const orders=loadProduction('lib/customer-portal/mixed-kit-orders.ts',mocks),actions=loadProduction('app/order/mixed-kit-actions.ts',mocks);
  const {mixedKitRequestForm}=loadProduction('lib/customer-portal/mixed-kit-request-contracts.ts');
  const originalScope={account_id:f.account,actor_user_id:f.buyer,request_id:request};
  calls.length=0;eq((await readCheckoutOriginal(originalScope)).kind,'mixed');deep(calls,['read_customer_order_intent','read_mixed_kit_order_request']);eq(await f.state(),cancelled);
  eq((await readCheckoutOriginal({...originalScope,request_id:f.historicalRequest})).kind,'standard');eq(await f.state(),cancelled);
  denyRead=true;await assert.rejects(readCheckoutOriginal({...originalScope,request_id:f.historicalRequest}));checks++;eq(await f.state(),cancelled);denyRead=false;
  const lostScope={...originalScope,request_id:randomUUID()};loseName='register_mixed_kit_order';calls.length=0;
  eq((await orders.registerMixedKitOrder({...lostScope,review:quote})).status,'uncertain');deep(calls,['register_mixed_kit_order','read_mixed_kit_order_request']);deep(await balances(),['30','30','30','30']);
  const durable=await f.state();denyRead=false;calls.length=0;
  const recovered=await orders.recoverMixedKitOrder(lostScope);eq(recovered.status,'verified');eq(recovered.document.request.base_intent.state,'prepared');deep(calls,['read_mixed_kit_order_request']);eq(await f.state(),durable);
  loseName='confirm_mixed_kit_order';calls.length=0;
  eq((await actions.confirmMixedKitRequestAction({},mixedKitRequestForm(lostScope,true))).uncertain,true);deep(calls,['read_mixed_kit_order_request','confirm_mixed_kit_order','read_mixed_kit_order_request']);deep(await balances(),['29','29','29','29']);
  const lostCommit=await f.state();denyRead=false;calls.length=0;
  const recoveredOrder=await actions.inspectMixedKitRequestAction({},mixedKitRequestForm(lostScope));eq(recoveredOrder.document.request.base_intent.state,'submitted');deep(calls,['read_mixed_kit_order_request']);eq(await f.state(),lostCommit);
  calls.length=0;deep(await actions.confirmMixedKitRequestAction({},mixedKitRequestForm(lostScope,true)),recoveredOrder);deep(calls,['read_mixed_kit_order_request']);eq(await f.state(),lostCommit);
  eq(await scalar(`select count(*) from public.bulk_buyer_orders where account_id='${f.account}' and request_id='${lostScope.request_id}';`),'1');
  const lostCancel={p_order:recoveredOrder.document.request.confirmation.order_id,p_request:randomUUID()};await success('cancel_bulk_buyer_order',lostCancel);deep(await balances(),['30','30','30','30']);
  const release=await f.state();await success('cancel_bulk_buyer_order',lostCancel);eq(await f.state(),release);
  actor=f.outsider;calls.length=0;await assert.rejects(readCheckoutOriginal(originalScope));checks++;deep(calls,[]);actor=f.buyer;eq(await f.state(),release);
  const beforeWithdrawal=await f.readPolicyBusinessState(),withdraw={p_owner:f.owner,p_account:f.account,p_expected_policy:receipt.event.id,p_reference:'SYNTHETIC-HTTP-WITHDRAWAL',p_request:randomUUID()};
  await success('revoke_fulfillment_mixed_kit_policy',withdraw,f.seller);const withdrawal=await success('read_fulfillment_mixed_kit_policy_request',{p_owner:f.owner,p_account:f.account,p_request:withdraw.p_request},f.seller);eq(withdrawal.event.decision,'revoked');eq(await f.readPolicyBusinessState(),beforeWithdrawal);
  const withdrawn=await f.state();await success('revoke_fulfillment_mixed_kit_policy',withdraw,f.seller);eq(await f.state(),withdrawn);
  eq((await success('read_mixed_kit_cart',{p_account:f.account,p_after:null})).status,'policy_unavailable');
  eq((await readCheckoutOriginal(originalScope)).kind,'mixed');deep((await orders.recoverMixedKitOrder(lostScope)).document,recoveredOrder.document);eq(await f.state(),withdrawn);
  await success('review_fulfillment_mixed_kit_policy',reviewArgs,f.seller);eq(await f.state(),withdrawn);eq(await scalar('select count(*) from public.payment_transactions;'),'0');
  console.log(`Real PostgREST ${tool.version}: ${checks} signed-JWT/anon/ACL/staff-proof/paging/one-kit-minimum/concurrent-registration/once-only-reservation/replay/cancellation/payment-hold HTTP assertions pass. Disposable loopback database only.`);
  let browser=null,catalogSetup=null;if(process.env.STRADA_POSTGREST_BROWSER==='1'){
   if(process.env.STRADA_ORIGINAL_BROWSER_CHECKS==='1'){const {seedSelectedCapacityCatalog}=await import('./mixed-kit-selected-capacity.mjs');const setup=await seedSelectedCapacityCatalog({adapter,fixture:f,root});const {catalog_pages,items,...metadata}=setup;catalogSetup=metadata;}
   else if(process.env.STRADA_LARGE_BROWSER_CHECKS==='1'){const {seedLargeBrowserCatalog}=await import('./mixed-kit-large-browser-catalog.mjs');catalogSetup=await seedLargeBrowserCatalog({adapter,fixture:f,root});}
   const {runMixedKitPostgrestBrowser}=await import('./mixed-kit-postgrest-browser.mjs');
   browser=await runMixedKitPostgrestBrowser({adapter,fixture:f,root,postgrestBase:base,secret,token,selectedCount:process.env.STRADA_ORIGINAL_BROWSER_CHECKS==='1'?50:process.env.STRADA_SELECTED_BROWSER_CHECKS==='1'?28:process.env.STRADA_LARGE_BROWSER_CHECKS==='1'?4:1});
  }
  return{assertions:checks,browser,catalogSetup,version:tool.version,artifact_sha256:'17f595b0d8dd37473d0231417dea07c5ac9f791282ff5b017fae51ff29e5de2f'};
 }finally{await stopOwnedProcess(child);}
}
