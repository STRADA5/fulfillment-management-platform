import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
// Only the runner-owned packing clone, after the registered-review contracts.
export async function runPackingKeyClosureContracts(adapter,{owner,actor,other,location,order}){
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;};
 const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),q=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`,text=v=>v===null?'null':`'${v.replaceAll("'","''")}'`;
 const read=async(sql,user=actor)=>parse(await adapter.exec(identity(user)+sql)),scalar=async sql=>(await adapter.exec(sql)).trim();
 const key=n=>`fa900000-0000-4000-8000-${String(n).padStart(12,'0')}`,scope=`'${owner}',null,'${location}','${order}'`,reason="Operator's unresolved original scan";
 const get=n=>`select public.read_fulfillment_packing_key_closure('${owner}','${order}','${key(n)}');`;
 const close=(n,r=reason)=>`select public.close_unregistered_fulfillment_packing_key('${owner}','${order}','${key(n)}',${text(r)});`;
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);ok(pattern.test(r.stderr),r.stderr);};
 const waitFor=async(n,count=1)=>{for(let attempt=0;attempt<200;attempt++){
  if(Number(await scalar(`select count(*) from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and wait_event='advisory' and query like '%${key(n)}%';`))>=count){checks++;return;}
  await delay(25);
 }assert.fail('Expected contenders did not reach the observed original-key wait.');};
 const {PackingKeyClosureReadSchema}=loadProduction('lib/fulfillment-inventory/packing-key-closure-contracts.ts');
 const snapshot=()=>read(`select public.read_fulfillment_packing_verification(${scope});`),s=await snapshot(),line=s.lines.find(l=>l.units_per_pack===12);
 eq(line.remaining_packages,1);
 const input={reservation_id:line.reservation_id,order_item_id:line.order_item_id,variant_id:line.variant_id,batch_id:line.batch_id,sku:line.sku,
  expected_packed_packages:line.packed_packages,expected_reservation_updated_at:line.reservation_updated_at,expected_item_updated_at:line.item_updated_at,
  expected_batch_updated_at:line.batch_updated_at,expected_balance_version:line.balance_version,expected_link_version:s.linked_order_version,identity_checked:true,lot_checked:true};
 const reg=n=>`select public.register_fulfillment_packing_intent(${scope},${q(input)},'${key(n)}');`;
 const confirm=n=>`select public.confirm_fulfillment_packing_scan(${scope},${q(input)},'${key(n)}');`;
 const counts=()=>scalar(`select jsonb_build_array((select count(*) from app_private.fulfillment_packing_events),(select count(*) from public.fulfillment_access_request_receipts),
  (select count(*) from app_private.fulfillment_packing_intents));`);
 const stock=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r where order_id='${order}'),
  (select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b where batch_id in(select batch_id from public.order_items where order_id='${order}')),
  (select jsonb_agg(to_jsonb(b) order by id) from public.batches b where id in(select batch_id from public.order_items where order_id='${order}')),
  (select jsonb_agg(to_jsonb(l) order by id) from public.fulfillment_stock_ledger l where source_id='${order}'),
  (select jsonb_build_object('payment_status',payment_status,'status',status,'compliance_hold',compliance_hold) from public.orders where id='${order}'));`);
 const before=await stock(),beforeCounts=await counts();
 eq((await read(get(1))).closure,null);
 for(const r of [null,'',' leading','trailing ','line\nbreak','line\u2028break','x'.repeat(121)])await deny(identity(actor)+close(1,r),/22023: fulfillment_packing_closure_review_required/);
 const result=await read(close(1));PackingKeyClosureReadSchema.parse(result);checks++;
 eq(result.closure.request_id,key(1));eq(result.closure.request_closed,true);eq(result.closure.packing_saved,false);eq(result.closure.closed_unregistered,true);
 eq(result.closure.reason,reason);eq(result.closure.actor_user_id,actor);eq(result.closure.location_id,location);eq(result.closure.custodian_provider_id,null);
 eq((await read(close(1))).closure.id,result.closure.id);eq((await read(close(1))).closure.audit_id,result.closure.audit_id);
 await deny(identity(actor)+close(1,'Changed reason'),/23505: fulfillment_packing_closure_conflict/);
 await deny(identity(actor)+reg(1),/23514: fulfillment_packing_request_closed/);
 await deny(identity(actor)+confirm(1),/23514: fulfillment_packing_request_closed/);
 eq((await read(`select public.read_fulfillment_packing_intent('${owner}','${order}','${key(1)}');`)).intent,null);
 eq(await counts(),beforeCounts);eq(await stock(),before);
 eq((await read(get(1),other)).closure,null,'The other approved packer cannot read this login’s closure.');
 const peer=await read(close(1),other);eq(peer.closure.actor_user_id,other);ok(peer.closure.id!==result.closure.id);eq(await counts(),beforeCounts);
 // The staged production boundary must verify actual source and exact reread.
 let rpcCalls=0;
 const api=loadProduction('lib/fulfillment-inventory/packing-key-closures.ts',{'@/lib/fulfillment-inventory/packing-evidence':{
  getPackingEvidenceSession:async()=>({user:{id:actor},client:{rpc:async(name,args)=>{
   rpcCalls++;eq(args.p_owner,owner);eq(args.p_order,order);
   if(name==='read_fulfillment_packing_order_source')return {data:await read(`select public.read_fulfillment_packing_order_source('${owner}','${order}');`)};
   eq(args.p_request,key(1));ok(['read_fulfillment_packing_key_closure','close_unregistered_fulfillment_packing_key'].includes(name));
   return {data:await read(name.startsWith('close_')?close(1,args.p_reason):get(1))};
  }}})}});
 const form=new FormData();for(const[k,v]of Object.entries({client:owner,order,request:key(1),reviewer:actor,reason,originalKeyChecked:'yes',noPackingClaimChecked:'yes'}))form.set(k,v);
 eq((await api.closeUnregisteredPackingKey(form)).closure?.id,result.closure.id);eq(rpcCalls,3);
 eq((await api.readPackingKeyClosure({client:owner,order,request:key(1),reviewer:actor})).closure?.id,result.closure.id);eq(rpcCalls,5);
 const wrongReviewer=new FormData();for(const[k,v]of form)wrongReviewer.set(k,v);wrongReviewer.set('reviewer',other);
 eq((await api.closeUnregisteredPackingKey(wrongReviewer)).error,'uncertain');
 eq((await api.readPackingKeyClosure({client:owner,order,request:key(1),reviewer:other})).error,'unavailable');eq(rpcCalls,5);
 // The connected Server Action must keep a genuinely committed closure
 // uncertain after lost proof, then recover the same certificate/audit.
 let publicCalls=0,loseProof=true;
 const action=user=>loadProduction('lib/fulfillment-inventory/packing-key-closure-actions.ts',{'@/lib/fulfillment-inventory/packing-evidence':{
  getPackingEvidenceSession:async()=>({user:{id:user},client:{rpc:async(name,args)=>{
   publicCalls++;eq(args.p_owner,owner);eq(args.p_order,order);ok(!('p_actor' in args));
   if(name==='read_fulfillment_packing_order_source')return {data:await read(`select public.read_fulfillment_packing_order_source('${owner}','${order}');`)};
   eq(args.p_request,key(7));ok(['close_unregistered_fulfillment_packing_key','read_fulfillment_packing_key_closure'].includes(name));
   const data=await read(name.startsWith('close_')?close(7,args.p_reason):get(7));
   if(name.startsWith('read_')&&loseProof){loseProof=false;return {error:{code:'42501',message:'SYNTHETIC_LOST_CLOSURE_PROOF'}};}
   return {data};
  }}})}});
 const publicForm=new FormData();for(const[k,v]of form)publicForm.set(k,v);publicForm.set('request',key(7));
 eq((await action(other).closePackingRequestAction({},publicForm)).uncertain,true);eq(publicCalls,0);
 const lost=await action(actor).closePackingRequestAction({},publicForm);eq(lost.uncertain,true);eq(lost.closed,undefined);eq(publicCalls,3);
 const actual=(await read(get(7))).closure,afterPublicAudit=await scalar('select count(*) from public.bulk_buyer_audit;');ok(actual);
 const retried=await action(actor).closePackingRequestAction({uncertain:true},publicForm);eq(retried.closed?.id,actual.id);eq(retried.closed?.audit_id,actual.audit_id);eq(publicCalls,6);
 eq(await scalar('select count(*) from public.bulk_buyer_audit;'),afterPublicAudit);eq(await stock(),before);eq(await counts(),beforeCounts);
 eq((await action(actor).closePackingRequestAction({uncertain:true},null)).uncertain,true);eq(publicCalls,6);
 // Registered reviews and genuine prefix receipts require original evidence,
 // never a fabricated unregistered-key closure or deletion of saved history.
 for(const request of ['ef900000-0000-4000-8000-000000000001','ef900000-0000-4000-8000-000000000002'])
  await deny(identity(actor)+`select public.close_unregistered_fulfillment_packing_key('${owner}','${order}','${request}',${text(reason)});`,/23514: fulfillment_packing_registered_review_required/);
 await deny(identity(actor)+`select public.close_unregistered_fulfillment_packing_key('${owner}','${order}','ea800000-0000-4000-8000-000000000001',${text(reason)});`,/23514: fulfillment_packing_original_evidence_required/);
 // A late insert failure must remove its preparation audit as well.
 const auditCount=await scalar(`select count(*) from public.bulk_buyer_audit;`);
 await adapter.exec(`create function public.synthetic_fail_key_closure() returns trigger language plpgsql as $$begin raise exception 'synthetic_key_closure_failure' using errcode='23514';end$$;
  create trigger synthetic_fail_key_closure before insert on app_private.fulfillment_packing_key_closures for each row execute function public.synthetic_fail_key_closure();`);
 await deny(identity(actor)+close(2),/synthetic_key_closure_failure/);eq((await read(get(2))).closure,null);eq(await scalar(`select count(*) from public.bulk_buyer_audit;`),auditCount);
 await adapter.exec('drop trigger synthetic_fail_key_closure on app_private.fulfillment_packing_key_closures;drop function public.synthetic_fail_key_closure();');
 // Closure wins while TWO actual late operations are demonstrably waiting.
 let lateRegister,lateConfirm;
 await adapter.withCommittedSql(identity(actor)+close(3),async()=>{
  lateRegister=adapter.spawnSql(identity(actor)+reg(3));lateConfirm=adapter.spawnSql(identity(actor)+confirm(3));await waitFor(3,2);
  await deny(identity(actor)+get(3),/40001: fulfillment_packing_closure_busy/);
 });
 for(const late of [lateRegister,lateConfirm]){const r=await late.done;eq(r.status,1,r.stdout);ok(/23514: fulfillment_packing_request_closed/.test(r.stderr),r.stderr);}
 eq((await read(get(3))).closure.request_closed,true);eq(await counts(),beforeCounts);eq(await stock(),before);
 // Registration wins: the closer cannot erase or relabel the durable review.
 let closer;
 await adapter.withCommittedSql(identity(actor)+reg(4),async()=>{closer=adapter.spawnSql(identity(actor)+close(4));await waitFor(4);});
 const preparedWins=await closer.done;eq(preparedWins.status,1);ok(/23514: fulfillment_packing_registered_review_required/.test(preparedWins.stderr),preparedWins.stderr);
 eq((await read(get(4))).closure,null);
 await read(`select public.abandon_fulfillment_packing_intent('${owner}','${order}','${key(4)}','Original review deliberately withdrawn');`);
 // Genuine legacy confirmation wins: preserve the exact committed event/receipt.
 await adapter.withCommittedSql(identity(actor)+confirm(5),async()=>{closer=adapter.spawnSql(identity(actor)+close(5));await waitFor(5);});
 const savedWins=await closer.done;eq(savedWins.status,1);ok(/23514: fulfillment_packing_original_evidence_required/.test(savedWins.stderr),savedWins.stderr);
 eq((await read(get(5))).closure,null);const replay=await read(confirm(5));eq(replay.replayed,true);eq(replay.packed_packages_after,2);eq(replay.inventory_changed,false);
 eq(await stock(),before,'Only an immutable package confirmation changed; stock, payment, allocations and ledger stayed unchanged.');
 // Global receipt namespace cannot reuse a closed key through another action.
 await deny(`select app_private.finish_fulfillment_access_request('${actor}','${key(1)}','synthetic_other_action','{}','{}');`,/23514: fulfillment_packing_request_closed/);
 // Known closure history remains historical under a later commerce hold.
 await adapter.exec(`update public.orders set compliance_hold=true where id='${order}';`);
 eq((await read(get(1))).closure.id,result.closure.id);eq((await read(close(1))).closure.id,result.closure.id);
 await adapter.exec(`update public.orders set compliance_hold=false where id='${order}';`);
 // Reauthorization AFTER an observed request-lock wait, for fresh close/replay.
 for(const n of [1,6]){
  let pending;
  await adapter.withCommittedSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(n)}',0));`,async()=>{
   pending=adapter.spawnSql(identity(actor)+close(n));await waitFor(n);
   await adapter.exec(`update public.bulk_warehouse_members set active=false where tenant_id='${owner}' and user_id='${actor}';`);
  });
  const denied=await pending.done;eq(denied.status,1);ok(/42501/.test(denied.stderr),denied.stderr);
  await deny(identity(actor)+get(n),/42501/);
  await adapter.exec(`update public.bulk_warehouse_members set active=true where tenant_id='${owner}' and user_id='${actor}';`);
 }
 eq((await read(get(6))).closure,null);
 await deny(`update app_private.fulfillment_packing_key_closures set reason='rewrite';`,/42501: fulfillment_immutable_record/);
 await deny(`delete from app_private.fulfillment_packing_key_closures;`,/42501: fulfillment_immutable_record/);
 await deny(`update public.bulk_buyer_audit set action='rewrite' where id='${result.closure.audit_id}';`,/42501: fulfillment_immutable_record/);
 for(const role of ['anon','authenticated','service_role']){
  eq(await scalar(`select has_table_privilege('${role}','app_private.fulfillment_packing_key_closures','select,insert,update,delete');`),'false');
  for(const signature of ['register_packing_intent_core(uuid,uuid,uuid,uuid,jsonb,uuid)','confirm_registered_packing_core(uuid,uuid,uuid,uuid,jsonb,uuid)',
   'packing_key_closure_projection(uuid)','guard_closed_packing_request_key()','verify_packing_key_closure()','protect_packing_key_closure_audit()'])
   eq(await scalar(`select has_function_privilege('${role}','app_private.${signature}','execute');`),'false');
 }
 for(const role of ['anon','service_role'])for(const signature of ['read_fulfillment_packing_key_closure(uuid,uuid,uuid)','close_unregistered_fulfillment_packing_key(uuid,uuid,uuid,text)'])
  eq(await scalar(`select has_function_privilege('${role}','public.${signature}','execute');`),'false');
 eq(await stock(),before);
 console.log(`Packing key closure: ${checks} actual fence/race/immutable/replay/rollback/ACL/application assertions passed.`);return checks;
}
