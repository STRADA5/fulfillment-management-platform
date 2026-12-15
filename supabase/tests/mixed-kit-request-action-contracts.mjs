import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {catalogJson as q} from './reviewed-catalog-helper.mjs';
// Actual production action + DAL + response contracts over actual authenticated
// local PostgreSQL RPCs. Only session/transport and cache boundaries are adapted;
// no mocked successful mutation/proof, HTTP deployment or browser is implied.
export async function runMixedKitRequestActionContracts(adapter,f,{onFixture}={}){
 const {account,buyer,outsider,providerReview,providerLines,historicalRequest,state}=f;
 const contracts=loadProduction('lib/customer-portal/mixed-kit-request-contracts.ts');
 let actor=buyer,loseWrite=false,denyFollowup=false,readDenied=false,checks=0;
 const calls=[],invalidations=[],eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;};
 const claims=()=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 const parse=out=>JSON.parse(out.split('\n').find(line=>line.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 const rpc=async(name,args)=>{
  calls.push({name,args});assert.ok(['read_mixed_kit_order_request','confirm_mixed_kit_order'].includes(name));
  if(readDenied&&name==='read_mixed_kit_order_request'){readDenied=false;return {data:null,error:{code:'40001'}};}
  try{
   const data=parse(await adapter.exec(claims()+`select public.${name}('${args.p_account}','${args.p_request}');`));
   if(name==='confirm_mixed_kit_order'&&loseWrite){loseWrite=false;readDenied=denyFollowup;throw Error('Synthetic lost commit response');}
   return {data,error:null};
  }catch(error){if(error.message==='Synthetic lost commit response')throw error;return {data:null,error:{code:'42501'}};}
 };
 const actions=loadProduction('app/order/mixed-kit-actions.ts',{'./data':{getCustomerPortalSession:async()=>({user:{id:actor},client:{rpc}})},
  'next/cache':{revalidatePath:path=>invalidations.push(path)}});
 const scope=request_id=>({account_id:account,request_id,actor_user_id:buyer});
 const prepare=async()=>{const key=randomUUID();await adapter.exec(claims()+`select public.register_mixed_kit_order('${account}','${key}',${q(providerReview)});`);return scope(key);};
 const available=()=>scalar(`select quantity_available from public.batches where id='${providerLines[0].batch_id}';`);
 const first=await prepare(),initial=await state();
 const invalid=contracts.mixedKitRequestForm(first,true);invalid.append('expectedTotal','1');
 eq((await actions.confirmMixedKitRequestAction({document:{saved:true}},invalid)).uncertain,true);eq(calls.length,0);eq(await state(),initial);
 loseWrite=true;const confirmed=await actions.confirmMixedKitRequestAction({},contracts.mixedKitRequestForm(first,true));
 eq(confirmed.document.request.base_intent.state,'submitted');eq(confirmed.document.request.confirmation.snapshot.hold_code_at_submission,'payment_review');
 eq(confirmed.document.request.confirmation.snapshot.workflow,'client_warehouse');eq(await available(),'22');
 deep(calls.map(v=>v.name),['read_mixed_kit_order_request','confirm_mixed_kit_order','read_mixed_kit_order_request']);
 deep(invalidations,['/order/mixed-request','/order/requests','/order']);
 const committed=await state();calls.length=0;invalidations.length=0;
 deep((await actions.confirmMixedKitRequestAction({},contracts.mixedKitRequestForm(first,true))).document,confirmed.document);
 deep(calls.map(v=>v.name),['read_mixed_kit_order_request']);eq(invalidations.length,0);eq(await state(),committed);
 // Commit succeeds, both response and the one post-write read are unavailable.
 // The actual action stays uncertain until a separate own-key inspect recovers.
 const second=await prepare();calls.length=0;loseWrite=true;denyFollowup=true;
 const uncertain=await actions.confirmMixedKitRequestAction({},contracts.mixedKitRequestForm(second,true));eq(uncertain.uncertain,true);eq(uncertain.document,undefined);eq(await available(),'18');eq(invalidations.length,0);
 const afterLoss=await state();calls.length=0;
 const recovered=await actions.inspectMixedKitRequestAction({document:confirmed.document},contracts.mixedKitRequestForm(second));
 eq(recovered.document.request.base_intent.state,'submitted');deep(calls.map(v=>v.name),['read_mixed_kit_order_request']);eq(await state(),afterLoss);eq(invalidations.length,0);
 const third=await prepare();calls.length=0;const beforePrepared=await state();
 eq((await actions.inspectMixedKitRequestAction({},contracts.mixedKitRequestForm(third))).document.request.base_intent.state,'prepared');
 deep(calls.map(v=>v.name),['read_mixed_kit_order_request']);eq(await state(),beforePrepared);
 actor=outsider;calls.length=0;
 eq((await actions.confirmMixedKitRequestAction({},contracts.mixedKitRequestForm(third,true))).uncertain,true);eq(calls.length,0);eq(await state(),beforePrepared);
 actor=buyer;calls.length=0;
 eq((await actions.confirmMixedKitRequestAction({},contracts.mixedKitRequestForm(scope(historicalRequest),true))).uncertain,true);
 deep(calls.map(v=>v.name),['read_mixed_kit_order_request']);eq(await state(),beforePrepared); // never legacy fallback
 for(const result of [confirmed,recovered])await adapter.exec(claims()+`select public.cancel_bulk_buyer_order('${result.document.request.confirmation.order_id}',gen_random_uuid());`);
 eq(await available(),'26');eq(await scalar('select count(*) from public.payment_transactions;'),'0');
 console.log(`Mixed-kit production-action bridge: ${checks} real authenticated original/pre-read/commit/lost-response/independent-recovery/no-fallback/once-only reservation assertions passed. No hosted transport.`);
 await onFixture?.(f);
 return checks;
}
