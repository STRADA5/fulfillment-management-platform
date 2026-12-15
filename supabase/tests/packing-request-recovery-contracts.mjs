import assert from 'node:assert/strict';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
// Only the existing runner-owned cluster/fixtures. No connection or target CLI.
export async function runPackingRequestRecoveryContracts(adapter,{owner,actor,other,location,order}){
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;};
 const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 const read=async(sql,user=actor)=>parse(await adapter.exec(identity(user)+sql));
 const legacy='ea800000-0000-4000-8000-000000000001',registered='ef900000-0000-4000-8000-000000000001',absent='fa910000-0000-4000-8000-000000000099';
 const request=key=>`select public.read_fulfillment_packing_confirmation_request('${owner}','${order}','${key}');`;
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1);ok(pattern.test(r.stderr),r.stderr);};
 const state=()=>scalar(`select jsonb_build_array(
  (select jsonb_agg(to_jsonb(e) order by id) from app_private.fulfillment_packing_events e),
  (select jsonb_agg(to_jsonb(i) order by id) from app_private.fulfillment_packing_intents i),
  (select jsonb_agg(to_jsonb(t) order by intent_id) from app_private.fulfillment_packing_intent_terminals t),
  (select jsonb_agg(to_jsonb(r) order by actor_user_id,request_id) from public.fulfillment_access_request_receipts r),
  (select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r where order_id='${order}'),
  (select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b where batch_id in(select batch_id from public.order_items where order_id='${order}')),
  (select jsonb_agg(to_jsonb(b) order by id) from public.batches b where id in(select batch_id from public.order_items where order_id='${order}')),
  (select jsonb_agg(to_jsonb(l) order by id) from public.fulfillment_stock_ledger l where source_id='${order}'),
  (select jsonb_build_object('payment_status',payment_status,'status',status,'compliance_hold',compliance_hold) from public.orders where id='${order}'));`);
 const before=await state(),{PackingRequestRecoverySchema}=loadProduction('lib/fulfillment-inventory/packing-request-recovery-contracts.ts');
 const proofByKey=new Map();
 for(const key of [legacy,registered]){
  // This must genuinely work in a PostgreSQL READ ONLY transaction.
  const r=parse(await adapter.exec(`begin read only;${identity(actor)}${request(key)}rollback;`));
  PackingRequestRecoverySchema.parse(r);checks++;eq(r.event.request_id,key);eq(r.actor_user_id,actor);eq(r.read_only,true);eq(r.inventory_changed,false);
  const e=await read(`select public.read_fulfillment_packing_confirmation('${owner}',null,'${location}','${order}','${r.event.event_id}');`);
  eq(JSON.stringify(r.event),JSON.stringify(e));proofByKey.set(key,r.event);
 }
 const none=await read(request(absent));PackingRequestRecoverySchema.parse(none);checks++;eq(none.event,null);
 const colleague=await read(request(legacy),other);eq(colleague.actor_user_id,other);eq(colleague.event,null);
 for(const key of [legacy,absent])await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key}',0));`,async()=>{
  await deny(identity(actor)+request(key),/40001: fulfillment_packing_busy/);
 });
 // Historical reads do not rely on present payment/quality release or allow dispatch.
 await adapter.exec(`update public.orders set compliance_hold=true where id='${order}';`);
 try{eq((await read(request(legacy))).event.event_id,proofByKey.get(legacy).event_id);}
 finally{await adapter.exec(`update public.orders set compliance_hold=false where id='${order}';`);}
 await adapter.exec(`update public.bulk_warehouse_members set active=false where tenant_id='${owner}' and user_id='${actor}';`);
 try{for(const key of [legacy,absent])await deny(identity(actor)+request(key),/42501: fulfillment_packing_access_denied/);}
 finally{await adapter.exec(`update public.bulk_warehouse_members set active=true where tenant_id='${owner}' and user_id='${actor}';`);}
 await deny(identity(actor)+`select public.read_fulfillment_packing_confirmation_request('${owner}','${order}',null);`,/22023: fulfillment_packing_request_invalid/);
 for(const role of ['anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','public.read_fulfillment_packing_confirmation_request(uuid,uuid,uuid)','execute');`),'false');
 eq(await scalar("select has_function_privilege('authenticated','public.read_fulfillment_packing_confirmation_request(uuid,uuid,uuid)','execute');"),'true');
 function bridge({first=actor,last=actor,denyProof=false,changeProof=false,missing=false}={}){
  let sessions=0;const calls=[];
  const action=loadProduction('lib/fulfillment-inventory/packing-request-recovery-actions.ts',{'@/lib/supabase/server':{createSupabaseServerClient:async()=>({
   auth:{getUser:async()=>({data:{user:{id:++sessions===1?first:last}},error:null})},rpc:async(name,args)=>{
    calls.push([name,args]);let sql;
    if(name==='read_fulfillment_packing_order_source')sql=`select public.read_fulfillment_packing_order_source('${args.p_owner}','${args.p_order}');`;
    else if(name==='read_fulfillment_packing_confirmation_request'){
     if(missing)return {data:null,error:{code:'42883',message:'PRIVATE_MISSING'}};
     sql=`select public.read_fulfillment_packing_confirmation_request('${args.p_owner}','${args.p_order}','${args.p_request}');`;
    }else if(name==='read_fulfillment_packing_confirmation'){
     if(denyProof)return {data:null,error:{code:'42501',message:'PRIVATE_DENIED'}};
     sql=`select public.read_fulfillment_packing_confirmation('${args.p_owner}',${args.p_custodian?`'${args.p_custodian}'`:'null'},'${args.p_location}','${args.p_order}','${args.p_event}');`;
    }else assert.fail('Recovery cannot mutate.');
    const data=await read(sql,first);if(changeProof&&name==='read_fulfillment_packing_confirmation')data.result.lot_number+='-CHANGED';return {data,error:null};
   }})}});return{...action,calls};
 }
 const form=key=>{const f=new FormData();for(const[k,v]of Object.entries({client:owner,order,request:key,reviewer:actor}))f.set(k,v);return f;};
 for(const key of [legacy,registered]){
  const app=bridge(),r=await app.recoverOriginalPackingRequestAction({uncertain:true},form(key));
  eq(r.recovered?.event_id,proofByKey.get(key).event_id);eq(r.recovered?.request_id,key);eq(r.saved,undefined);eq(app.calls.length,3);
  ok(app.calls.every(([name,args])=>name.startsWith('read_')&&!Object.hasOwn(args,'p_actor')));
 }
 for(const options of [{denyProof:true},{changeProof:true},{last:other},{missing:true}]){
  const r=await bridge(options).recoverOriginalPackingRequestAction({recovered:proofByKey.get(legacy)},form(legacy));
  eq(r.uncertain,true);eq(r.recovered,undefined);ok(!JSON.stringify(r).includes('PRIVATE_'));
 }
 const foreign=bridge({first:other});eq((await foreign.recoverOriginalPackingRequestAction(null,form(legacy))).uncertain,true);eq(foreign.calls.length,0);
 const missing=await bridge().recoverOriginalPackingRequestAction(null,form(absent));eq(missing.uncertain,true);eq(missing.recovered,undefined);
 eq(await state(),before,'Read-only lookup/action preserves all original history, stock/reservations/ledger and order/payment state.');
 console.log(`Packing original-request reads: ${checks} normal-candidate/read-only/authority/busy/evidence/application assertions passed.`);return checks;
}
