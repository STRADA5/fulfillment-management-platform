import assert from 'node:assert/strict';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {runPackingLocalRestoreContracts} from './packing-local-restore-contracts.mjs';
// Fresh post-gateway candidate only, after the normal snapshot fixture.
export async function runPackingGatewayCurrentContracts(adapter){
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;};
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',other='cb100000-0000-4000-8000-000000000002',location='cb400000-0000-4000-8000-000000000001';
 const claims=`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${actor}","role":"authenticated"}';`,identity='set role authenticated;'+claims;
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),q=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`;
 const order=await scalar(`select distinct i.order_id from public.order_items i join app_private.fulfillment_product_families f on f.product_id=i.product_id where f.family_code='PACK';`),scope=`'${owner}',null,'${location}','${order}'`;
 await adapter.exec(`update public.bulk_warehouse_members set active=true where tenant_id='${owner}' and user_id='${actor}';`);
 const read=async sql=>parse(await adapter.exec(identity+sql)),snapshot=()=>read(`select public.read_fulfillment_packing_verification(${scope});`);
 const key=n=>`fc910000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const input=(s,size)=>{const l=s.lines.find(l=>l.units_per_pack===size);return{reservation_id:l.reservation_id,order_item_id:l.order_item_id,variant_id:l.variant_id,batch_id:l.batch_id,sku:l.sku,
  expected_packed_packages:l.packed_packages,expected_reservation_updated_at:l.reservation_updated_at,expected_item_updated_at:l.item_updated_at,expected_batch_updated_at:l.batch_updated_at,
  expected_balance_version:l.balance_version,expected_link_version:s.linked_order_version,identity_checked:true,lot_checked:true};};
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1);ok(pattern.test(r.stderr),r.stderr);};
 const stock=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r where order_id='${order}'),
  (select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b where batch_id in(select batch_id from public.order_items where order_id='${order}')),
  (select jsonb_agg(to_jsonb(b) order by id) from public.batches b where id in(select batch_id from public.order_items where order_id='${order}')),
  (select jsonb_agg(to_jsonb(l) order by id) from public.fulfillment_stock_ledger l where source_id='${order}'),
  (select jsonb_build_object('payment_status',payment_status,'status',status,'compliance_hold',compliance_hold) from public.orders where id='${order}'));`);
 const counts=()=>scalar('select jsonb_build_array((select count(*) from app_private.fulfillment_packing_events),(select count(*) from app_private.fulfillment_packing_intent_terminals),(select count(*) from public.fulfillment_access_request_receipts));');
 eq(await scalar('select count(*) from app_private.fulfillment_packing_legacy_replays;'),'0','Fresh candidates do not invent legacy enrollments.');
 const initial=await snapshot(),before=await stock(),empty=await counts();
 for(const size of [1,6,10,12])await deny(identity+`select public.confirm_fulfillment_packing_scan(${scope},${q(input(initial,size))},'${key(100+size)}');`,/23514: fulfillment_packing_registered_review_required/);
 await deny(claims+`select app_private.confirm_registered_packing_core(${scope},${q(input(initial,1))},'${key(200)}');`,/23514: fulfillment_packing_registered_review_required/);
 eq(await counts(),empty);eq(await stock(),before);
 let sdkActor=actor,loseProof=false;const calls=[];
 const mocks={'@/lib/supabase/server':{createSupabaseServerClient:async()=>({auth:{getUser:async()=>({data:{user:{id:sdkActor}},error:null})},rpc:async(name,args)=>{
  calls.push([name,args]);eq(args.p_owner,owner);eq(args.p_order,order);ok(!Object.hasOwn(args,'p_actor'));
  let sql;
  if(name==='register_fulfillment_packing_intent')sql=`select public.register_fulfillment_packing_intent(${scope},${q(args.p_data)},'${args.p_request}');`;
  else if(name==='read_fulfillment_packing_intent')sql=`select public.read_fulfillment_packing_intent('${owner}','${order}','${args.p_request}');`;
  else if(name==='confirm_fulfillment_packing_scan')sql=`select public.confirm_fulfillment_packing_scan(${scope},${q(args.p_data)},'${args.p_request}');`;
  else if(name==='read_fulfillment_packing_confirmation'){
   if(loseProof){loseProof=false;return{data:null,error:{code:'42501',message:'PRIVATE_POST_COMMIT_PROOF'}};}
   sql=`select public.read_fulfillment_packing_confirmation(${scope},'${args.p_event}');`;
  }else assert.fail('Unexpected RPC in registered candidate pipeline.');
  return{data:await read(sql),error:null};
 }})}};
 const {registerPackingReviewAction}=loadProduction('lib/fulfillment-inventory/packing-registration-actions.ts',mocks);
 const {confirmRegisteredPackingAction}=loadProduction('lib/fulfillment-inventory/packing-registered-confirmation.ts',mocks);
 for(const size of [1,6,10,12]){
  const s=await snapshot(),d=input(s,size),form=new FormData();
  for(const[k,v]of Object.entries({client:owner,order,reviewer:actor,snapshot:JSON.stringify(s),reservationId:d.reservation_id,rawSku:d.sku,requestId:key(size),identityChecked:'yes',lotChecked:'yes'}))form.set(k,v);
  sdkActor=other;const attempts=calls.length;eq((await registerPackingReviewAction({},form)).uncertain,true);eq(calls.length,attempts);sdkActor=actor;
  const registered=await registerPackingReviewAction({},form);eq(registered.intent?.request_id,key(size));eq(registered.intent?.terminal,null);eq(registered.saved,undefined);
  const confirm=new FormData();for(const[k,v]of Object.entries({originalReview:JSON.stringify(registered.intent),rawSku:d.sku,originalReviewed:'yes',identityChecked:'yes',lotChecked:'yes'}))confirm.set(k,v);
  loseProof=true;const unknown=await confirmRegisteredPackingAction({},confirm);eq(unknown.uncertain,true);eq(unknown.confirmed,undefined);
  const once=await counts(),retried=await confirmRegisteredPackingAction(unknown,confirm),terminal=retried.confirmed?.terminal;
  eq(terminal?.status,'saved');eq(terminal?.result.units_per_pack,size);eq(terminal?.result.package_count,1);eq(terminal?.result.packed_packages_after,1);eq(terminal?.result.inventory_changed,false);
  eq(await counts(),once);eq(calls.filter(([name,args])=>name==='confirm_fulfillment_packing_scan'&&args.p_request===key(size)).length,1,'Lost proof recovery must only read, never pack twice.');
  eq((await read(`select public.read_fulfillment_packing_confirmation_request('${owner}','${order}','${key(size)}');`)).event.event_id,terminal.packing_event_id);
  await deny(identity+`select public.confirm_fulfillment_packing_scan(${scope},${q({...d,sku:'WRONG-S1'})},'${key(size)}');`,/23505: fulfillment_packing_intent_conflict/);
 }
 eq(await scalar('select count(*) from app_private.fulfillment_packing_events;'),'4');eq(await scalar('select count(*) from app_private.fulfillment_packing_intent_terminals;'),'4');
 eq(await scalar('select count(*) from app_private.fulfillment_packing_legacy_replays;'),'0');eq(await stock(),before);
 console.log(`Fresh mandatory packing gateway: ${checks} registered-all-pack/old-body/no-review/lost-proof/exact-once/application assertions passed.`);
 return checks+await runPackingLocalRestoreContracts(adapter,{owner,actor,other,location,order,key});
}
