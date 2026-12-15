import assert from 'node:assert/strict';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {runPackingKeyClosureContracts} from './packing-key-closure-contracts.mjs';
// Continues the runner-owned packing clone AFTER the original/history suites.
export async function runPackingIntentContracts(adapter,{owner,actor,other,location,order}){
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;};
 const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),q=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`;
 const read=async sql=>parse(await adapter.exec(identity(actor)+sql)),scalar=async sql=>(await adapter.exec(sql)).trim();
 const key=n=>`ef900000-0000-4000-8000-${String(n).padStart(12,'0')}`,scope=`'${owner}',null,'${location}','${order}'`;
 const snapshot=()=>read(`select public.read_fulfillment_packing_verification(${scope});`);
 const data=(s,l)=>({reservation_id:l.reservation_id,order_item_id:l.order_item_id,variant_id:l.variant_id,batch_id:l.batch_id,sku:l.sku,
  expected_packed_packages:l.packed_packages,expected_reservation_updated_at:l.reservation_updated_at,expected_item_updated_at:l.item_updated_at,
  expected_batch_updated_at:l.batch_updated_at,expected_balance_version:l.balance_version,expected_link_version:s.linked_order_version,identity_checked:true,lot_checked:true});
 const get=n=>`select public.read_fulfillment_packing_intent('${owner}','${order}','${key(n)}');`;
 const list=after=>`select public.list_fulfillment_packing_intents('${owner}','${order}',${after?`'${after}'`:'null'});`;
 const reg=(d,n)=>`select public.register_fulfillment_packing_intent(${scope},${q(d)},'${key(n)}');`;
 const confirm=(d,n)=>`select public.confirm_fulfillment_packing_scan(${scope},${q(d)},'${key(n)}');`;
 const abandon=(n,reason='Physical review withdrawn')=>`select public.abandon_fulfillment_packing_intent('${owner}','${order}','${key(n)}','${reason}');`;
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);ok(pattern.test(r.stderr),r.stderr);};
 const observeWait=async n=>{for(let attempt=0;attempt<200;attempt++){
  const waiting=await scalar(`select exists(select 1 from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and wait_event='advisory' and query like '%${key(n)}%');`);
  if(waiting==='true'){checks++;return;}await delay(25);
 }assert.fail('The original-key contender never reached the observed advisory wait.');};
 const {PackingIntentReadSchema,PackingIntentIndexSchema}=loadProduction('lib/fulfillment-inventory/packing-intent-contracts.ts');
 const stock=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r where order_id='${order}'),
  (select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b where batch_id in(select batch_id from public.order_items where order_id='${order}')),
  (select jsonb_agg(to_jsonb(b) order by id) from public.batches b where id in(select batch_id from public.order_items where order_id='${order}')),
  (select jsonb_agg(to_jsonb(l) order by id) from public.fulfillment_stock_ledger l where source_id='${order}'));`);
 const initial=await snapshot(),single=initial.lines.find(l=>l.units_per_pack===1),input=data(initial,single),before=await stock();
 const counts=()=>scalar(`select jsonb_build_array((select count(*) from app_private.fulfillment_packing_events),(select count(*) from public.fulfillment_access_request_receipts));`);
 const beforeCounts=await counts();
 eq((await read(get(1))).intent,null);eq((await read(list())).items.length,0);
 const registrationForm=new FormData();for(const[k,v]of Object.entries({client:owner,order,reviewer:actor,snapshot:JSON.stringify(initial),reservationId:single.reservation_id,rawSku:single.sku,requestId:key(1),identityChecked:'yes',lotChecked:'yes'}))registrationForm.set(k,v);
 let registrationCalls=0;
 const registrationAction=user=>loadProduction('lib/fulfillment-inventory/packing-registration-actions.ts',{'@/lib/fulfillment-inventory/packing-evidence':{
  getPackingEvidenceSession:async()=>({user:{id:user},client:{rpc:async(name,args)=>{
   registrationCalls++;eq(args.p_request,key(1));eq(args.p_owner,owner);eq(args.p_order,order);
   ok(['register_fulfillment_packing_intent','read_fulfillment_packing_intent'].includes(name));
   return {data:await read(name.startsWith('register_')?reg(args.p_data,1):get(1))};
  }}})}});
 const freshRegistration=await registrationAction(actor).registerPackingReviewAction({},registrationForm);
 eq(registrationCalls,2);eq(freshRegistration.intent?.terminal,null);eq(freshRegistration.saved,undefined);
 const changedReviewer=await registrationAction(other).registerPackingReviewAction({},registrationForm);
 eq(changedReviewer.uncertain,true);eq(registrationCalls,2,'a changed SDK actor must stop before any registration RPC');
 const prepared=await read(get(1));PackingIntentReadSchema.parse(prepared);checks++;
 eq(freshRegistration.intent.id,prepared.intent.id);eq(freshRegistration.intent.audit_id,prepared.intent.audit_id);
 eq(prepared.intent.terminal,null);eq(prepared.intent.input.sku,'PACK-S1');eq(prepared.intent.request_id,key(1));eq(prepared.inventory_changed,false);
 let productionCalls=0;
 const {preparePackingReview}=loadProduction('lib/fulfillment-inventory/packing-intents.ts',{'@/lib/fulfillment-inventory/packing-evidence':{
  getPackingEvidenceSession:async()=>({user:{id:actor},client:{rpc:async(name,args)=>{
   productionCalls++;eq(args.p_request,key(1));eq(args.p_owner,owner);eq(args.p_order,order);
   ok(['register_fulfillment_packing_intent','read_fulfillment_packing_intent'].includes(name));
   return {data:await read(name.startsWith('register_')?reg(args.p_data,1):get(1))};
  }}})}});
 const form=new FormData();for(const[k,v]of Object.entries({snapshot:JSON.stringify(initial),reservationId:single.reservation_id,rawSku:single.sku,requestId:key(1),identityChecked:'yes',lotChecked:'yes'}))form.set(k,v);
 eq((await preparePackingReview(form)).intent?.id,prepared.intent.id);eq(productionCalls,2);
 eq((await read(reg(input,1))).intent.id,prepared.intent.id);eq(await counts(),beforeCounts,'registration creates neither packing event nor request receipt');eq(await stock(),before);
 for(const patch of [{sku:'PACK-K6'},{quantity:2},{expected_packed_packages:99},{identity_checked:false},{lot_checked:null}])
  await deny(identity(actor)+reg({...input,...patch},1),/23505: fulfillment_packing_intent_conflict/);
 await deny(identity(actor)+reg({...input,quantity:2},2),/40001: fulfillment_packing_intent_review_changed/);
 eq((await read(get(2))).intent,null);
 const index=await read(list());PackingIntentIndexSchema.parse(index);checks++;eq(index.items[0].status,'prepared');
 eq(parse(await adapter.exec(identity(other)+get(1))).intent,null);eq(parse(await adapter.exec(identity(other)+list())).items.length,0);
 await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(1)}',0))`,async()=>{
  await deny(identity(actor)+get(1),/40001: fulfillment_packing_intent_busy/);
 });
 // A failed terminal insert rolls back the event AND original receipt atomically.
 await adapter.exec(`create function public.synthetic_fail_pack_terminal() returns trigger language plpgsql as $$begin raise exception 'synthetic_terminal_failure' using errcode='23514';end$$;
  create trigger synthetic_fail_pack_terminal before insert on app_private.fulfillment_packing_intent_terminals for each row execute function public.synthetic_fail_pack_terminal();`);
 await deny(identity(actor)+confirm(input,1),/synthetic_terminal_failure/);eq(await counts(),beforeCounts);eq((await read(get(1))).intent.terminal,null);
 await adapter.exec('drop trigger synthetic_fail_pack_terminal on app_private.fulfillment_packing_intent_terminals;drop function public.synthetic_fail_pack_terminal();');
 // Exercise the actual registered-confirmation action against runner-owned PG.
 // Lose the final event read AFTER commit, then recover by reads under the same
 // original form/key. A changed SDK actor cannot reach any RPC.
 const confirmationForm=new FormData();for(const[k,v]of Object.entries({originalReview:JSON.stringify(prepared.intent),rawSku:input.sku,originalReviewed:'yes',identityChecked:'yes',lotChecked:'yes'}))confirmationForm.set(k,v);
 const confirmationCalls=[];let loseProof=true;
 const registeredAction=user=>loadProduction('lib/fulfillment-inventory/packing-registered-confirmation.ts',{'@/lib/fulfillment-inventory/packing-evidence':{
  getPackingEvidenceSession:async()=>({user:{id:user},client:{rpc:async(name,args)=>{
   confirmationCalls.push(name);eq(args.p_owner,owner);eq(args.p_order,order);ok(!('p_actor' in args));
   if(name==='read_fulfillment_packing_intent'){eq(args.p_request,key(1));return {data:await read(get(1))};}
   if(name==='confirm_fulfillment_packing_scan'){eq(args.p_request,key(1));eq(JSON.stringify(args.p_data),JSON.stringify(input));return {data:await read(confirm(args.p_data,1))};}
   eq(name,'read_fulfillment_packing_confirmation');eq(args.p_location,location);eq(args.p_custodian,null);
   const data=await read(`select public.read_fulfillment_packing_confirmation(${scope},'${args.p_event}');`);
   if(loseProof){loseProof=false;return {error:{code:'42501',message:'SYNTHETIC_LOST_PROOF'}};}
   return {data};
  }}})}});
 const changedConfirmation=await registeredAction(other).confirmRegisteredPackingAction({},confirmationForm);
 eq(changedConfirmation.uncertain,true);eq(confirmationCalls.length,0);
 const lostConfirmation=await registeredAction(actor).confirmRegisteredPackingAction({},confirmationForm);
 eq(lostConfirmation.uncertain,true);eq(lostConfirmation.confirmed,undefined);eq(confirmationCalls.length,4);
 eq((await read(get(1))).intent.terminal.status,'saved');eq(await stock(),before);
 const onceCounts=await counts(),recoveredConfirmation=await registeredAction(actor).confirmRegisteredPackingAction({uncertain:true},confirmationForm);
 eq(recoveredConfirmation.confirmed?.terminal?.status,'saved');eq(confirmationCalls.length,7);
 eq(confirmationCalls.filter(n=>n==='confirm_fulfillment_packing_scan').length,1);eq(await counts(),onceCounts);eq(await stock(),before);
 // Real in-flight confirmation: a concurrent own-operation lookup returns busy,
 // not a prepared/absent conclusion. Once committed it exposes the same proof.
 await adapter.withCommittedSql(identity(actor)+confirm(input,1),async()=>{await deny(identity(actor)+get(1),/40001: fulfillment_packing_intent_busy/);});
 const saved=await read(get(1));PackingIntentReadSchema.parse(saved);checks++;eq(saved.intent.terminal.status,'saved');
 eq(saved.intent.terminal.result.package_count,1);eq(saved.intent.terminal.result.inventory_changed,false);
 const replay=await read(confirm(input,1));eq(replay.replayed,true);eq(replay.packing_event_id,saved.intent.terminal.packing_event_id);
 const savedCounts=await counts();eq((await read(reg(input,1))).intent.terminal.status,'saved');eq(await counts(),savedCounts);
 await deny(identity(actor)+abandon(1),/23514: fulfillment_packing_already_saved/);
 // A key already used by the prefix lane cannot fabricate a prepared review.
 const old=JSON.parse(await scalar(`select evidence->'input' from app_private.fulfillment_packing_events where request_id='ea800000-0000-4000-8000-000000000001';`));
 await deny(identity(actor)+`select public.register_fulfillment_packing_intent(${scope},${q(old)},'ea800000-0000-4000-8000-000000000001');`,/23505: fulfillment_packing_intent_key_used/);
 const now=await snapshot(),six=data(now,now.lines.find(l=>l.units_per_pack===6));
 const reviewToAbandon=await read(reg(six,2)),auditBefore=Number(await scalar('select count(*) from public.bulk_buyer_audit;'));
 // Exercise the actual staged server action against this disposable database,
 // not a synthetic successful terminal or an in-memory substitute.
 let abandonmentCalls=0;
 const {abandonPackingReviewAction}=loadProduction('lib/fulfillment-inventory/packing-abandonment.ts',{'@/lib/fulfillment-inventory/packing-evidence':{
  getPackingEvidenceSession:async()=>({user:{id:actor},client:{rpc:async(name,args)=>{
   abandonmentCalls++;eq(args.p_owner,owner);eq(args.p_order,order);eq(args.p_request,key(2));
   ok(['read_fulfillment_packing_intent','abandon_fulfillment_packing_intent'].includes(name));
   return {data:await read(name.startsWith('abandon_')?abandon(2,args.p_reason):get(2))};
  }}})}});
 const abandonmentForm=new FormData();for(const[k,v]of Object.entries({originalReview:JSON.stringify(reviewToAbandon.intent),reason:'Physical review withdrawn',originalReviewed:'yes',notStockRelease:'yes'}))abandonmentForm.set(k,v);
 const abandonmentResult=await abandonPackingReviewAction({},abandonmentForm);
 eq(abandonmentResult.abandoned?.terminal?.status,'abandoned');eq(abandonmentCalls,3);
 eq(Number(await scalar('select count(*) from public.bulk_buyer_audit;')),auditBefore+1);
 const abandoned=await read(get(2));PackingIntentReadSchema.parse(abandoned);checks++;eq(abandoned.intent.terminal.status,'abandoned');
 eq(abandonmentResult.abandoned.id,reviewToAbandon.intent.id);eq(abandonmentResult.abandoned.terminal.audit_id,abandoned.intent.terminal.audit_id);
 const recoveredAbandonment=await abandonPackingReviewAction({uncertain:true},abandonmentForm);
 eq(recoveredAbandonment.abandoned.terminal.audit_id,abandoned.intent.terminal.audit_id);eq(abandonmentCalls,6);
 eq(Number(await scalar('select count(*) from public.bulk_buyer_audit;')),auditBefore+1);
 eq((await read(abandon(2))).intent.terminal.audit_id,abandoned.intent.terminal.audit_id);
 await deny(identity(actor)+abandon(2,'Different reason'),/23505: fulfillment_packing_abandon_conflict/);
 await deny(identity(actor)+confirm(six,2),/23514: fulfillment_packing_intent_abandoned/);eq(await counts(),savedCounts);
 // Closing another prepared operation with abandonment fences a late direct
 // confirmation under the same key, including callers of the legacy RPC name.
 await read(reg(six,3));let late;
 await adapter.withCommittedSql(identity(actor)+abandon(3),async()=>{late=adapter.spawnSql(identity(actor)+confirm(six,3));await observeWait(3);});
 const lost=await late.done;eq(lost.status,1,lost.stdout);ok(/23514: fulfillment_packing_intent_abandoned/.test(lost.stderr),lost.stderr);
 eq(await counts(),savedCounts);eq(await stock(),before,'packing preparation/confirmation/abandonment never deduct stock again');
 await adapter.exec(`update public.orders set compliance_hold=true where id='${order}';`);
 eq((await read(get(1))).intent.terminal.status,'saved');eq((await read(get(2))).intent.terminal.status,'abandoned');
 await deny(identity(actor)+reg(six,4),/order_not_released/);
 await adapter.exec(`update public.orders set compliance_hold=false where id='${order}';update public.bulk_warehouse_members set active=false where tenant_id='${owner}' and user_id='${actor}';`);
 for(const sql of [get(1),list(),reg(input,1),confirm(input,1),abandon(2)])await deny(identity(actor)+sql,/42501/);
 await adapter.exec(`update public.bulk_warehouse_members set active=true where tenant_id='${owner}' and user_id='${actor}';`);
 // Reauthorization must run after an OBSERVED blocking wait, not just before it.
 await read(reg(six,4));
 for(const contender of [confirm(six,4),reg(six,4),abandon(4)]){
  let waiting;
  await adapter.withCommittedSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(4)}',0));`,async()=>{
   waiting=adapter.spawnSql(identity(actor)+contender);await observeWait(4);
   await adapter.exec(`update public.bulk_warehouse_members set active=false where tenant_id='${owner}' and user_id='${actor}';`);
  });
  const rejected=await waiting.done;eq(rejected.status,1,rejected.stdout);ok(/42501/.test(rejected.stderr),rejected.stderr);
  await adapter.exec(`update public.bulk_warehouse_members set active=true where tenant_id='${owner}' and user_id='${actor}';`);
  eq((await read(get(4))).intent.terminal,null);
 }
 await read(abandon(4));eq(await counts(),savedCounts);
 for(const table of ['fulfillment_packing_intents','fulfillment_packing_intent_terminals']){
  await deny(`update app_private.${table} set created_at=now();`,/42501: fulfillment_immutable_record/);
  for(const role of ['authenticated','anon','service_role'])eq(await scalar(`select has_table_privilege('${role}','app_private.${table}','select,insert,update,delete');`),'false');
 }
 await deny(`update public.bulk_buyer_audit set action='changed' where id='${prepared.intent.audit_id}';`,/42501: fulfillment_immutable_record/);
 for(const role of ['authenticated','anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','app_private.apply_packing_scan_core(uuid,uuid,uuid,uuid,jsonb,uuid)','execute');`),'false');
 for(const signature of ['read_fulfillment_packing_intent(uuid,uuid,uuid)','register_fulfillment_packing_intent(uuid,uuid,uuid,uuid,jsonb,uuid)',
  'list_fulfillment_packing_intents(uuid,uuid,uuid)','abandon_fulfillment_packing_intent(uuid,uuid,uuid,text)']){
  for(const role of ['anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','public.${signature}','execute');`),'false');
 }
 eq((await read(list())).items.length,4);eq(await stock(),before);
 // Page actual immutable registrations; no fabricated history or extra SKU.
 await adapter.exec(identity(actor)+`do $$declare n integer;begin for n in 5..56 loop
  perform public.register_fulfillment_packing_intent(${scope},${q(six)},('ef900000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid);
 end loop;end$$;`);
 const firstPage=await read(list());PackingIntentIndexSchema.parse(firstPage);checks++;
 eq(firstPage.items.length,50);eq(firstPage.next_cursor,firstPage.items[49].id);
 const lastPage=await read(list(firstPage.next_cursor));PackingIntentIndexSchema.parse(lastPage);checks++;
 eq(lastPage.items.length,6);eq(lastPage.next_cursor,null);eq(new Set([...firstPage.items,...lastPage.items].map(i=>i.request_id)).size,56);
 eq([...firstPage.items,...lastPage.items].filter(i=>i.status==='saved').length,1);
 eq([...firstPage.items,...lastPage.items].filter(i=>i.status==='abandoned').length,3);
 eq(await counts(),savedCounts);eq(await stock(),before);
 console.log(`Packing intents: ${checks} real preparation/recovery/terminal/rollback/ACL assertions passed.`);
 return checks+await runPackingKeyClosureContracts(adapter,{owner,actor,other,location,order});
}
