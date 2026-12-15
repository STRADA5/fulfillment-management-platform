import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {catalogJson as q} from './reviewed-catalog-helper.mjs';
// Connected screen's actual actions/DAL over genuine authenticated local RPCs.
// This is not an HTTP/browser test or a hosted/successful provider stub.
export async function runMixedKitCartScreenContracts(adapter,f,{onFixture}={}){
 const {account,buyer,outsider,state}=f,scope={account_id:account,actor_user_id:buyer};let actor=buyer,checks=0,failRead=null;
 const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;},calls=[];
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 const claims=()=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 let query=async sql=>parse(await adapter.exec(sql));
 const rpc=async(name,a)=>{
  calls.push(name);let args;
  if(name===failRead)throw Error('SYNTHETIC_UNAVAILABLE_ORIGINAL_READ');
  if(name==='read_mixed_kit_cart')args=`'${a.p_account}',${a.p_after?`'${a.p_after}'`:'null'}`;
  else if(name==='review_mixed_kit_order')args=`'${a.p_account}',${q(a.p_input)}`;
  else if(name==='register_mixed_kit_order')args=`'${a.p_account}','${a.p_request}',${q(a.p_review)}`;
  else if(['read_mixed_kit_order_request','read_customer_order_intent','confirm_mixed_kit_order'].includes(name))args=`'${a.p_account}','${a.p_request}'`;
  else throw Error('Unexpected operation');
  try{return {data:await query(claims()+`select public.${name}(${args});`),error:null};}catch{return {data:null,error:{code:'42501'}};}
 };
 const mocks={'./data':{getCustomerPortalSession:async()=>({user:{id:actor},client:{rpc}})},'next/cache':{revalidatePath(){}}};
 const actions=loadProduction('app/order/mixed-kit-cart-actions.ts',mocks),originalActions=loadProduction('app/order/mixed-kit-actions.ts',mocks);
 const {readCheckoutOriginal}=loadProduction('lib/customer-portal/checkout-original.ts',mocks);
 const readOriginal=async(request,kind,expected)=>{const before=await state();calls.length=0;const r=await readCheckoutOriginal({...scope,request_id:request});eq(r.kind,kind);if(expected)deep(r.document,expected);deep(calls,['read_customer_order_intent','read_mixed_kit_order_request']);eq(await state(),before);return r;};
 const legacy=await readOriginal(f.historicalRequest,'standard');eq(legacy.document.intent.state,'submitted');
 await readOriginal(randomUUID(),'unknown');
 failRead='read_mixed_kit_order_request';const noFallback=await state();let failed=false;try{await readCheckoutOriginal({...scope,request_id:f.historicalRequest});}catch{failed=true;}eq(failed,true);eq(await state(),noFallback);failRead=null;
 actor=outsider;calls.length=0;failed=false;try{await readCheckoutOriginal({...scope,request_id:f.historicalRequest});}catch{failed=true;}eq(failed,true);deep(calls,[]);eq(await state(),noFallback);actor=buyer;
 await adapter.withHeldSql(`select id from public.bulk_buyer_accounts where id='${account}' for update`,async()=>{let failed=false;try{await readCheckoutOriginal({...scope,request_id:f.historicalRequest});}catch{failed=true;}eq(failed,true);});eq(await state(),noFallback);
 const c=loadProduction('lib/customer-portal/mixed-kit-cart-screen-contracts.ts'),reviewContracts=loadProduction('lib/customer-portal/mixed-kit-cart-review-contracts.ts'),requestContracts=loadProduction('lib/customer-portal/mixed-kit-request-contracts.ts');
 const {readMixedKitCartDiscovery:discover}=loadProduction('lib/customer-portal/mixed-kit-cart.ts',mocks);
 const initial=await state(),first=await discover({account_id:account}),pageResult=await actions.loadMixedKitCartPageAction({},c.mixedKitCartPageForm(scope,first.next_cursor));
 ok(pageResult.page);eq(pageResult.page.after,first.next_cursor);const pages=c.coherentMixedKitCartPages([first,pageResult.page],scope);eq(pages.length,2);eq(pages.flatMap(p=>p.catalog).length,14);eq(await state(),initial);
 const unique=[...new Map(pages.flatMap(p=>p.catalog).map(it=>[it.variant_id,it])).values()];eq(unique.length,4);
 const draft={pages,selection:unique.map(it=>({catalog_id:it.id,quantity:1})),notes:'Synthetic connected cart action handoff'},review=await actions.reviewMixedKitCartAction({},reviewContracts.mixedKitCartReviewForm(draft));
 ok(review.review);eq(await state(),initial);const ids=review.review.items.map(i=>i.batch_id);
 const balances=()=>Promise.all(ids.map(id=>scalar(`select quantity_available from public.batches where id='${id}';`)));
 const before=await balances();deep(before,['30','30','30','30']);
 const original={...scope,request_id:randomUUID()},form=reviewContracts.mixedKitRegistrationForm(original,review.review);
 const registered=await actions.registerMixedKitCartAction({},form);eq(registered.document.request.base_intent.state,'prepared');deep(await balances(),before);eq(registered.document.request.confirmation,null);
 await readOriginal(original.request_id,'mixed',registered.document);
 calls.length=0;const submitted=await originalActions.confirmMixedKitRequestAction({},requestContracts.mixedKitRequestForm(original,true));
 eq(submitted.document.request.base_intent.state,'submitted');eq(submitted.document.request.confirmation.snapshot.payment_status_at_submission,'pending');eq(submitted.document.request.confirmation.snapshot.hold_code_at_submission,'payment_review');
 deep(calls,['read_mixed_kit_order_request','confirm_mixed_kit_order','read_mixed_kit_order_request']);deep(await balances(),['29','29','29','29']);
 await readOriginal(original.request_id,'mixed',submitted.document);
 const committed=await state();calls.length=0;deep((await originalActions.confirmMixedKitRequestAction({},requestContracts.mixedKitRequestForm(original,true))).document,submitted.document);
 deep(calls,['read_mixed_kit_order_request']);deep(await balances(),['29','29','29','29']);eq(await state(),committed);
 // Existing completed original registration is independently recovered, without
 // confirmation or a second reservation, even from the fresh registration lane.
 calls.length=0;deep((await actions.registerMixedKitCartAction({},form)).document,submitted.document);deep(calls,['register_mixed_kit_order','read_mixed_kit_order_request']);eq(await state(),committed);
 actor=outsider;ok((await actions.loadMixedKitCartPageAction({},c.mixedKitCartPageForm(scope,first.next_cursor))).error);eq(await state(),committed);actor=buyer;
 await adapter.exec(claims()+`select public.cancel_bulk_buyer_order('${submitted.document.request.confirmation.order_id}',gen_random_uuid());`);
 deep(await balances(),before);eq(await scalar('select count(*) from public.payment_transactions;'),'0');
 const cancelledState=await state();await readOriginal(original.request_id,'mixed',submitted.document);eq(await state(),cancelledState);
 // A policy withdrawal changes fresh ordering, never the immutable original's
 // lane. Keep the synthetic withdrawal entirely inside a rolled-back fixture.
 const originalQuery=query;
 await adapter.withRolledBackSql(`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${f.seller}","role":"authenticated"}';select app_private.revoke_mixed_kit_policy('${f.owner}','${account}','${submitted.document.request.policy_event_id}','SYNTHETIC-HISTORY-WITHDRAWAL',gen_random_uuid());`,async tx=>{
  query=async sql=>{const raw=await tx(sql),result=Array.isArray(raw)?raw.at(-1):raw;return Object.values(result.rows[0])[0];};
  try{const mixed=await readCheckoutOriginal({...scope,request_id:original.request_id}),standard=await readCheckoutOriginal({...scope,request_id:f.historicalRequest});eq(mixed.kind,'mixed');deep(mixed.document,submitted.document);eq(standard.kind,'standard');deep(standard.document.intent,legacy.document.intent);}finally{query=originalQuery;}
 });eq(await state(),cancelledState);
 // No checked writer may attach mixed authority to an existing legacy key.
 const adoption=await adapter.spawnSql(claims()+`select public.register_mixed_kit_order('${account}','${f.historicalRequest}',${q(review.review)});`).done;eq(adoption.status,1);ok(adoption.stderr.includes('23505'));eq(await state(),cancelledState);
 const {readMixedKitOrderReview}=loadProduction('lib/customer-portal/mixed-kit-orders.ts',mocks),freshReview=await readMixedKitOrderReview({...scope,input:review.review.input});
 const closed={...scope,request_id:randomUUID()},closing=await actions.registerMixedKitCartAction({},reviewContracts.mixedKitRegistrationForm(closed,freshReview));eq(closing.document.request.base_intent.state,'prepared');
 await adapter.exec(claims()+`select public.abandon_customer_order_intent('${account}','${closed.request_id}');`);
 const closedRead=await readOriginal(closed.request_id,'mixed');eq(closedRead.document.request.base_intent.state,'abandoned');eq(closedRead.document.request.confirmation,null);deep(await balances(),before);
 console.log(`Mixed-kit connected cart action handoff: ${checks} genuine pagination/review/registration/original-confirmation/replay/once-only-stock/payment-hold assertions passed. No HTTP/browser or hosted transport.`);
 await onFixture?.(f);
 return checks;
}
