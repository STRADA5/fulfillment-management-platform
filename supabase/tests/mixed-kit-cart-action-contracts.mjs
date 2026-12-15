import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {catalogJson as q} from './reviewed-catalog-helper.mjs';
// Production draft parser/actions/DAL/contracts, real authenticated PostgreSQL
// RPCs. Only SDK session/transport and cache are adapted. No successful HTTP or
// browser stub, no real data and no hosted transport is introduced.
export async function runMixedKitCartActionContracts(adapter,f,{onFixture}={}){
 const {account,buyer,outsider,state,refreshPolicy}=f;
 const c=loadProduction('lib/customer-portal/mixed-kit-cart-review-contracts.ts');
 const scope=request_id=>({account_id:account,actor_user_id:buyer,request_id});
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{')));
 let actor=buyer,loseWrite=false,loseProof=false,denyRead=false,checks=0;const calls=[],invalidations=[];
 const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const claims=()=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const rpc=async(name,args)=>{
  calls.push({name,args});assert.ok(['read_mixed_kit_cart','review_mixed_kit_order','register_mixed_kit_order','read_mixed_kit_order_request'].includes(name));
  if(name==='read_mixed_kit_order_request'&&denyRead){denyRead=false;return {data:null,error:{code:'40001'}};}
  let sql;
  if(name==='read_mixed_kit_cart')sql=`select public.read_mixed_kit_cart('${args.p_account}',${args.p_after?`'${args.p_after}'`:'null'});`;
  if(name==='review_mixed_kit_order')sql=`select public.review_mixed_kit_order('${args.p_account}',${q(args.p_input)});`;
  if(name==='register_mixed_kit_order')sql=`select public.register_mixed_kit_order('${args.p_account}','${args.p_request}',${q(args.p_review)});`;
  if(name==='read_mixed_kit_order_request')sql=`select public.read_mixed_kit_order_request('${args.p_account}','${args.p_request}');`;
  try{
   const data=parse(await adapter.exec(claims()+sql));
   if(name==='register_mixed_kit_order'&&loseWrite){loseWrite=false;denyRead=loseProof;throw Error('Synthetic lost registration response');}
   return {data,error:null};
  }catch(error){if(error.message==='Synthetic lost registration response')throw error;return {data:null,error:{code:'42501'}};}
 };
 const mocks={'./data':{getCustomerPortalSession:async()=>({user:{id:actor},client:{rpc}})},'next/cache':{revalidatePath:path=>invalidations.push(path)}};
 const actions=loadProduction('app/order/mixed-kit-cart-actions.ts',mocks);
 const recovery=loadProduction('app/order/mixed-kit-actions.ts',mocks),requestContracts=loadProduction('lib/customer-portal/mixed-kit-request-contracts.ts');
 const {readMixedKitCartDiscovery:discover}=loadProduction('lib/customer-portal/mixed-kit-cart.ts',mocks);
 const first=await discover({account_id:account}),second=await discover({account_id:account,after:first.next_cursor});
 const offerings=[...first.catalog,...second.catalog],unique=[...new Map(offerings.map(it=>[it.variant_id,it])).values()];eq(unique.length,4);
 const draft={pages:[first,second],selection:unique.map(it=>({catalog_id:it.id,quantity:1})),notes:'Synthetic cart registration only'};
 const compact=JSON.parse(c.mixedKitCartReviewForm(draft).get('draft'));
 eq(compact.transport,'selected_packages_v1');eq(compact.items.length,4);eq(compact.pages,undefined);eq(compact.context.catalog,undefined);
 const initial=await state(),noStockChange=await scalar(`select md5(jsonb_build_object(
  'batches',(select jsonb_agg(to_jsonb(b) order by id) from public.batches b),
  'balances',(select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b),
  'orders',(select jsonb_agg(to_jsonb(b) order by id) from public.orders b),
  'payments',(select jsonb_agg(to_jsonb(b) order by id) from public.payment_transactions b))::text);`);
 calls.length=0;const below=structuredClone(draft);below.selection=[];
 ok((await actions.reviewMixedKitCartAction({review:{fake:true}},c.mixedKitCartReviewForm(below))).error);eq(calls.length,0);eq(await state(),initial);
 const reviewed=await actions.reviewMixedKitCartAction({},c.mixedKitCartReviewForm(draft));ok(reviewed.review);eq(reviewed.review.items.length,4);
 deep(reviewed.review.items.map(it=>it.quantity),[1,1,1,1]);deep(calls.map(v=>v.name),['review_mixed_kit_order']);eq(await state(),initial);eq(invalidations.length,0);
 // Transport readiness is checked before a key exists; genuine current SQL
 // evidence must still serialize byte-for-byte into the unchanged writer form.
 const ready=c.preflightMixedKitRegistration({account_id:account,actor_user_id:buyer},reviewed.review);
 eq(ready.status,'ready');eq(ready.serialized_review,JSON.stringify(reviewed.review));
 const readyForm=c.mixedKitRegistrationForm(scope(randomUUID()),reviewed.review);
 eq(readyForm.get('review'),ready.serialized_review);ok(c.parseMixedKitRegistrationForm(readyForm));
 eq(await state(),initial);eq(invalidations.length,0);
 const legacy=new FormData();legacy.set('draft',JSON.stringify(draft));deep((await actions.reviewMixedKitCartAction({},legacy)).review,reviewed.review);eq(await state(),initial);
 const beforeInvalid=calls.length,invalidCompact=new FormData();invalidCompact.set('draft',JSON.stringify({...compact,approved:true}));
 ok((await actions.reviewMixedKitCartAction({},invalidCompact)).error);eq(calls.length,beforeInvalid);eq(await state(),initial);
 // A same-total displayed price swap must not silently become another review.
 const forged=structuredClone(draft),chosen=forged.selection.map(l=>forged.pages.flatMap(p=>p.catalog).find(i=>i.id===l.catalog_id));chosen[0].unit_price_cents++;chosen[1].unit_price_cents--;
 const refused=await actions.reviewMixedKitCartAction({},c.mixedKitCartReviewForm(forged));ok(refused.error);eq(refused.review,undefined);eq(await state(),initial);
 const key=scope(randomUUID()),form=c.mixedKitRegistrationForm(key,reviewed.review);calls.length=0;loseWrite=true;
 const saved=await actions.registerMixedKitCartAction({document:{fake:true}},form);eq(saved.document.request.base_intent.state,'prepared');eq(saved.document.request.confirmation,null);
 deep(calls.map(v=>v.name),['register_mixed_kit_order','read_mixed_kit_order_request']);deep(invalidations,['/order/requests','/order/mixed-request']);
 const committed=await state();calls.length=0;invalidations.length=0;
 deep((await actions.registerMixedKitCartAction({},form)).document,saved.document);eq(await state(),committed);
 deep(calls.map(v=>v.name),['register_mixed_kit_order','read_mixed_kit_order_request']);
 const count=()=>scalar(`select count(*) from app_private.mixed_kit_order_intents where account_id='${account}' and request_id='${key.request_id}';`);eq(await count(),'1');
 const invalid=c.mixedKitRegistrationForm(key,reviewed.review);invalid.delete('originalReviewed');calls.length=0;invalidations.length=0;
 eq((await actions.registerMixedKitCartAction({document:saved.document},invalid)).uncertain,true);eq(calls.length,0);eq(await state(),committed);
 const changed=structuredClone(reviewed.review);changed.input.notes='Different original';calls.length=0;
 eq((await actions.registerMixedKitCartAction({},c.mixedKitRegistrationForm(key,changed))).uncertain,true);eq(await state(),committed);eq(invalidations.length,0);
 actor=outsider;calls.length=0;eq((await actions.registerMixedKitCartAction({},form)).uncertain,true);eq(calls.length,0);eq(await state(),committed);actor=buyer;
 // Actual commit with both write response and post-write proof lost. Recovery
 // is the existing read-only original-key action, never a replacement request.
 const lostKey=scope(randomUUID());loseWrite=true;loseProof=true;calls.length=0;
 const lost=await actions.registerMixedKitCartAction({},c.mixedKitRegistrationForm(lostKey,reviewed.review));eq(lost.uncertain,true);eq(lost.document,undefined);eq(invalidations.length,0);
 const afterLost=await state();calls.length=0;
 const recovered=await recovery.inspectMixedKitRequestAction({},requestContracts.mixedKitRequestForm(lostKey));eq(recovered.document.request.base_intent.state,'prepared');eq(await state(),afterLost);
 deep(calls.map(v=>v.name),['read_mixed_kit_order_request']);eq(invalidations.length,0);
 // Original historical replay remains available after actual context drift;
 // fresh review/registration against the stale snapshot are not permitted.
 await adapter.exec(`update public.bulk_buyer_accounts set fulfillment_location_id=fulfillment_location_id where id='${account}';`);
 const drifted=await state();calls.length=0;
 ok((await actions.reviewMixedKitCartAction({},c.mixedKitCartReviewForm(draft))).error);eq(await state(),drifted);
 deep((await actions.registerMixedKitCartAction({},form)).document,saved.document);eq(await state(),drifted);
 invalidations.length=0;const freshRefusal=await actions.registerMixedKitCartAction({},c.mixedKitRegistrationForm(scope(randomUUID()),reviewed.review));
 eq(freshRefusal.uncertain,true);eq(freshRefusal.document,undefined);eq(await state(),drifted);eq(invalidations.length,0);
 await refreshPolicy();
 eq(await scalar(`select md5(jsonb_build_object(
  'batches',(select jsonb_agg(to_jsonb(b) order by id) from public.batches b),
  'balances',(select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b),
  'orders',(select jsonb_agg(to_jsonb(b) order by id) from public.orders b),
  'payments',(select jsonb_agg(to_jsonb(b) order by id) from public.payment_transactions b))::text);`),noStockChange);
 eq(await scalar('select count(*) from public.payment_transactions;'),'0');eq(await count(),'1');
 console.log(`Mixed-kit cart production-action bridge: ${checks} real discovery/pagination/one-kit-minimum/review/exact-registration/lost-response/original-replay/no-reservation assertions passed. No connected UI or hosted transport.`);
 await onFixture?.(f);
 return checks;
}
