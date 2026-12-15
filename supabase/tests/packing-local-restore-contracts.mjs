import assert from 'node:assert/strict';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
// Continues the fresh mandatory-gateway fixture, not the older prefix.
export async function runPackingLocalRestoreContracts(adapter,{owner,actor,other,location,order,key}){
 let checks=0;const eq=(...v)=>{assert.deepEqual(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;};
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=s=>JSON.parse(s.split('\n').find(l=>l.startsWith('{')));
 const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`;
 await adapter.exec(identity+`select public.close_unregistered_fulfillment_packing_key('${owner}','${order}','${key(501)}','Synthetic original-key closure');`);
 const before=await scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r),
  (select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b),
  (select count(*) from public.fulfillment_stock_ledger),(select count(*) from app_private.fulfillment_packing_events),
  (select count(*) from app_private.fulfillment_packing_intents),(select count(*) from app_private.fulfillment_packing_intent_terminals),
  (select count(*) from app_private.fulfillment_packing_key_closures),(select count(*) from public.fulfillment_access_request_receipts));`);
 let sdkActor=actor,revokeFinal=false,sourceReads=0;const calls=[];
 const {readPackingLocalDraftContextAction:readPackingLocalRestoreContext}=loadProduction('lib/fulfillment-inventory/packing-local-draft-actions.ts',{'./packing-evidence':{getPackingEvidenceSession:async()=>({user:{id:sdkActor},client:{rpc:async(name,args)=>{
  calls.push(name);eq(args.p_owner,owner);eq(args.p_order,order);ok(!('p_actor'in args)&&!('p_reviewer'in args));
  let sql;
  if(name==='read_fulfillment_packing_order_source'){
   if(++sourceReads===2&&revokeFinal)await adapter.exec(`update public.bulk_warehouse_members set active=false where tenant_id='${owner}' and user_id='${actor}';`);
   sql=`select public.read_fulfillment_packing_order_source('${owner}','${order}');`;
  }else if(name==='read_fulfillment_packing_verification'){
   eq(args.p_location,location);eq(args.p_custodian,null);sql=`select public.read_fulfillment_packing_verification('${owner}',null,'${location}','${order}');`;
  }else if(['read_fulfillment_packing_intent','read_fulfillment_packing_key_closure','read_fulfillment_packing_confirmation_request'].includes(name)){
   sql=`select public.${name}('${owner}','${order}','${args.p_request}');`;
  }else if(name==='read_fulfillment_packing_confirmation')sql=`select public.read_fulfillment_packing_confirmation('${owner}',null,'${location}','${order}','${args.p_event}');`;
  else assert.fail('Only the explicit read-only packing RPCs may run.');
  return {data:parse(await adapter.exec(identity+sql)),error:null};
 }}})}});
 const q=n=>({client:owner,order,reviewer:actor,request:key(n)});
 const fresh=await readPackingLocalRestoreContext(q(500));eq(fresh.context?.mode,'inspect-text-only');eq(fresh.context?.may_submit,false);
 const {changePackingLocalRecord}=loadProduction('lib/fulfillment-inventory/packing-local-journal.ts');
 const {inspectPackingLocalText}=loadProduction('lib/fulfillment-inventory/packing-local-restore-contracts.ts');
 const now=1_800_000_000_000,l=fresh.context.snapshot.lines[0];
 const local=changePackingLocalRecord(undefined,{client:owner,order,reviewer:actor,custodian:null,location},key(500),null,now,{kind:'edit',consent:true,text:{reservationId:l.reservation_id,rawSku:l.sku.slice(0,-1)}});
 const text=inspectPackingLocalText(fresh.context,local.record,now);eq(text.mode,'text-only');eq(text.identityChecked,false);eq(text.lotChecked,false);eq(text.may_submit,false);eq(text.scope.request,key(500));
 for(const n of [1,501]){
  sourceReads=0;const result=await readPackingLocalRestoreContext(q(n));eq(result.context?.mode,'original-record-only');eq(result.context?.may_submit,false);eq('snapshot'in result.context,false);
 }
 const attempts=calls.length;sdkActor=other;eq(await readPackingLocalRestoreContext(q(500)),{error:'unavailable'});eq(calls.length,attempts);sdkActor=actor;
 sourceReads=0;revokeFinal=true;
 try{eq(await readPackingLocalRestoreContext(q(500)),{error:'unavailable'});}
 finally{await adapter.exec(`update public.bulk_warehouse_members set active=true where tenant_id='${owner}' and user_id='${actor}';`);revokeFinal=false;}
 eq(await scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r),
  (select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b),
  (select count(*) from public.fulfillment_stock_ledger),(select count(*) from app_private.fulfillment_packing_events),
  (select count(*) from app_private.fulfillment_packing_intents),(select count(*) from app_private.fulfillment_packing_intent_terminals),
  (select count(*) from app_private.fulfillment_packing_key_closures),(select count(*) from public.fulfillment_access_request_receipts));`),before);
 console.log(`Local draft context: ${checks} actual read-only SDK/source/final-revocation/original-proof/text-inspection/no-stock assertions passed.`);return checks;
}
