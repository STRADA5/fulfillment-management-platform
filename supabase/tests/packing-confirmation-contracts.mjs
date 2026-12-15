import assert from 'node:assert/strict';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {runPackingRecoveryContracts} from './packing-recovery-contracts.mjs';
import {runPackingIntentContracts} from './packing-intent-contracts.mjs';
import {runPackingRequestRecoveryContracts} from './packing-request-recovery-contracts.mjs';
// Continues only the runner-owned packing snapshot clone. No target accepted.
export async function runPackingConfirmationContracts(adapter) {
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',other='ea100000-0000-4000-8000-000000000004',
 location='cb400000-0000-4000-8000-000000000001';
 const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{')));
 const quote=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`,key=n=>`ea800000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 let checks=0;const eq=(...args)=>{assert.equal(...args);checks++;},match=(...args)=>{assert.match(...args);checks++;};
 await adapter.exec(`update public.bulk_warehouse_members set active=true where tenant_id='${owner}' and user_id='${actor}';
  insert into auth.users(id,email,email_confirmed_at) values('${other}','second-packer@example.test',now());insert into public.profiles(id,email) values('${other}','second-packer@example.test');
  insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values('ea300000-0000-4000-8000-000000000004','${owner}','${other}','client_manager','${actor}');
  insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by) values('${location}','client','ea300000-0000-4000-8000-000000000004','operator','${actor}');
  insert into public.bulk_warehouse_members(tenant_id,user_id,active) values('${owner}','${other}',true);`);
 const order=await scalar(`select distinct i.order_id from public.order_items i join app_private.fulfillment_product_families f on f.product_id=i.product_id where f.family_code='PACK';`);
 const scope=`'${owner}',null,'${location}','${order}'`,read=async()=>parse(await adapter.exec(`${identity(actor)}select public.read_fulfillment_packing_verification(${scope});`));
 const initial=await read(),line=initial.lines.find(l=>l.units_per_pack===10);
 const data=l=>({reservation_id:l.reservation_id,order_item_id:l.order_item_id,variant_id:l.variant_id,batch_id:l.batch_id,sku:l.sku,
  expected_packed_packages:l.packed_packages,expected_reservation_updated_at:l.reservation_updated_at,expected_item_updated_at:l.item_updated_at,
  expected_batch_updated_at:l.batch_updated_at,expected_balance_version:l.balance_version,expected_link_version:initial.linked_order_version,identity_checked:true,lot_checked:true});
 const input=data(line),call=(d=input,n=1)=>`select public.confirm_fulfillment_packing_scan(${scope},${quote(d)},'${key(n)}');`;
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);match(r.stderr,pattern);};
 const stock=()=>scalar(`select jsonb_build_array((select jsonb_agg(jsonb_build_object('id',b.id,'quantity_available',b.quantity_available,'quantity_received',b.quantity_received) order by b.id) from public.batches b join app_private.fulfillment_product_families f on f.product_id=b.product_id where f.family_code='PACK'),
  (select jsonb_agg(to_jsonb(l) order by l.id) from public.fulfillment_stock_ledger l where source_id='${order}'),
  (select jsonb_agg(to_jsonb(b) order by b.id) from public.fulfillment_stock_balances b where batch_id in(select batch_id from public.order_items where order_id='${order}')),
  (select jsonb_agg(to_jsonb(r) order by r.id) from public.order_inventory_reservations r where order_id='${order}'));`);
 const before=await stock();eq(initial.confirmation_supported,true);eq(line.packed_packages,0);eq(line.remaining_packages,2);
 const source=parse(await adapter.exec(`${identity(actor)}select public.read_fulfillment_packing_order_source('${owner}','${order}');`));eq(source.location_id,location);eq(source.custodian_provider_id,null);
 for(const patch of [{sku:'PACK-S1'},{batch_id:initial.lines.find(l=>l.units_per_pack===6).batch_id}])await deny(`${identity(actor)}${call({...input,...patch},10)}`,/23514: fulfillment_packing_scan_mismatch/);
 for(const patch of [{expected_packed_packages:'0'},{inventory_changed:true},{identity_checked:false},{lot_checked:null},{expected_reservation_updated_at:'infinity'}])
  await deny(`${identity(actor)}${call({...input,...patch},10)}`,/22023: fulfillment_packing_input_invalid/);
 let first,concurrent;
 // Keep the actual first confirmation uncommitted until the contender returns.
 // A timed sleep can end before a loaded Windows host opens that connection.
 const barrier="hashtextextended('synthetic-packing-confirmation-race-barrier',0)";
 await adapter.withHeldSql(`select pg_advisory_xact_lock(${barrier})`,async()=>{
  first=adapter.spawnSql(`begin;${identity(actor)}${call()}do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_advisory_xact_lock(${barrier});commit;`);
  await first.waitLock();concurrent=await adapter.spawnSql(`${identity(other)}${call(input,2)}`).done;
 });
 const saved=await first.done;
 eq(saved.status,0,saved.stderr);eq(concurrent.status,1);match(concurrent.stderr,/40001: fulfillment_packing_busy/);
 const result=parse(saved.stdout);eq(result.package_count,1);eq(result.packed_packages_after,1);eq(result.remaining_packages_after,1);eq(result.inventory_changed,false);eq(result.packing_saved,true);
 const audit=parse(await adapter.exec(`${identity(actor)}select public.read_fulfillment_packing_confirmation(${scope},'${result.packing_event_id}');`));
 eq(audit.actor_user_id,actor);eq(audit.request_id,key(1));assert.deepEqual(audit.input,input);checks++;assert.deepEqual(audit.result,result);checks++;eq(audit.historical,true);
 const replay=parse(await adapter.exec(`${identity(actor)}${call()}`));eq(replay.replayed,true);eq(replay.packing_event_id,result.packing_event_id);
 await deny(`${identity(actor)}${call({...input,expected_packed_packages:1})}`,/23505: fulfillment_request_conflict/);
 await deny(`${identity(other)}${call(input,2)}`,/40001: fulfillment_packing_changed/);
 const next=(await read()).lines.find(l=>l.reservation_id===line.reservation_id),second=parse(await adapter.exec(`${identity(other)}${call(data(next),2)}`));
 eq(second.packed_packages_after,2);eq(second.remaining_packages_after,0);eq(second.actor_user_id,other);
 const full=(await read()).lines.find(l=>l.reservation_id===line.reservation_id);await deny(`${identity(actor)}${call(data(full),3)}`,/23514: fulfillment_packing_already_counted/);
 eq(await scalar(`select count(*) from app_private.fulfillment_packing_events where reservation_id='${line.reservation_id}';`),'2');
 // A late request-receipt failure must remove the new immutable event too.
 const six=initial.lines.find(l=>l.units_per_pack===6);
 await adapter.exec(`create function public.synthetic_fail_pack_receipt() returns trigger language plpgsql as $$begin if new.action='confirm_packing_scan' and new.payload->'data'->>'sku'='PACK-K6' then raise exception 'synthetic_pack_receipt_failure' using errcode='23514';end if;return new;end$$;
  create trigger synthetic_fail_pack_receipt before insert on public.fulfillment_access_request_receipts for each row execute function public.synthetic_fail_pack_receipt();`);
 await deny(`${identity(actor)}${call(data(six),4)}`,/synthetic_pack_receipt_failure/);
 eq(await scalar(`select count(*) from app_private.fulfillment_packing_events where reservation_id='${six.reservation_id}';`),'0');
 await adapter.exec('drop trigger synthetic_fail_pack_receipt on public.fulfillment_access_request_receipts;drop function public.synthetic_fail_pack_receipt();');
 const single=initial.lines.find(l=>l.units_per_pack===1);
 for(const [change,undo,pattern] of [
  [`update public.orders set compliance_hold=true where id='${order}'`,`update public.orders set compliance_hold=false where id='${order}'`,/order_not_released/],
  [`update public.orders set payment_status='pending' where id='${order}'`,`update public.orders set payment_status='paid' where id='${order}'`,/order_not_released/],
  [`update public.orders set status='cancelled' where id='${order}'`,`update public.orders set status='paid' where id='${order}'`,/order_not_released/],
  [`update public.batches set status='recalled' where id='${single.batch_id}'`,`update public.batches set status='available' where id='${single.batch_id}'`,/pack_or_safety_invalid/]
 ]){await adapter.exec(change);await deny(`${identity(actor)}${call(data(single),5)}`,pattern);await adapter.exec(undo);}
 await adapter.exec(`update public.bulk_warehouse_members set active=false where user_id='${actor}' and tenant_id='${owner}';`);
 await deny(`${identity(actor)}${call()}`,/42501: fulfillment_packing_access_denied/);
 await deny(`${identity(actor)}select public.read_fulfillment_packing_confirmation(${scope},'${result.packing_event_id}');`,/42501/);
 await adapter.exec(`update public.bulk_warehouse_members set active=true where user_id='${actor}' and tenant_id='${owner}';`);
 // Simulate an old-tab operation committed before this app revision. The
 // compatibility action may recover it, but cannot submit a fresh packing write.
 const verified=await read(),chosen=verified.lines.find(l=>l.units_per_pack===6),form=new FormData();
 for(const[k,v]of Object.entries({snapshot:JSON.stringify(verified),reservationId:chosen.reservation_id,rawSku:chosen.sku,requestId:key(20),identityChecked:'yes',lotChecked:'yes'}))form.set(k,v);
 const legacySaved=parse(await adapter.exec(`${identity(actor)}${call(data(chosen),20)}`));
 const receiptCount=()=>scalar('select jsonb_build_array((select count(*) from app_private.fulfillment_packing_events),(select count(*) from public.fulfillment_access_request_receipts));');
 const legacyBefore=await receiptCount(),legacyCalls=[];
 const {confirmPackingAction}=loadProduction('app/(fulfillment)/fulfillment/packing/actions.ts',{'next/cache':{revalidatePath(){assert.fail('Historical recovery cannot refresh caches.');}},
  '@/lib/fulfillment-operations/data':{getFulfillmentSession:async()=>({user:{id:actor}})},
  '@/lib/supabase/server':{createSupabaseServerClient:async()=>({auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},rpc:async(name,args)=>{
   legacyCalls.push(name);eq(args.p_owner,owner);eq(args.p_order,order);
   let sql;
   if(name==='read_fulfillment_packing_order_source')sql=`select public.read_fulfillment_packing_order_source('${owner}','${order}');`;
   else if(name==='read_fulfillment_packing_confirmation_request')sql=`select public.read_fulfillment_packing_confirmation_request('${owner}','${order}','${args.p_request}');`;
   else{assert.equal(name,'read_fulfillment_packing_confirmation','Old action cannot call a mutation.');eq(args.p_location,location);eq(args.p_custodian,null);sql=`select public.read_fulfillment_packing_confirmation(${scope},'${args.p_event}');`;}
   return {data:parse(await adapter.exec(identity(actor)+sql))};
  }})}});
 const actual=await confirmPackingAction({},form);eq(actual.saved?.sku,'PACK-K6');eq(actual.saved?.packed_packages_after,1);eq(actual.saved?.inventory_changed,false);
 eq(actual.saved?.replayed,true);eq(actual.saved?.packing_event_id,legacySaved.packing_event_id);eq(await receiptCount(),legacyBefore);
 form.set('requestId',key(21));const missingLegacy=await confirmPackingAction({uncertain:true},form);eq(missingLegacy.uncertain,true);eq(missingLegacy.saved,undefined);eq(await receiptCount(),legacyBefore);
 form.set('requestId',key(20));const changedLegacy=JSON.parse(form.get('snapshot'));changedLegacy.lines.find(l=>l.reservation_id===chosen.reservation_id).supplier_lot_number+='-CHANGED';form.set('snapshot',JSON.stringify(changedLegacy));
 eq((await confirmPackingAction({},form)).uncertain,true);eq(await receiptCount(),legacyBefore);eq(legacyCalls.filter(n=>!n.startsWith('read_')).length,0);
 for(const size of [1,12]) {
  const current=(await read()).lines.find(l=>l.units_per_pack===size),savedPack=parse(await adapter.exec(`${identity(actor)}${call(data(current),30+size)}`));
  eq(savedPack.units_per_pack,size);eq(savedPack.package_count,1);eq(savedPack.packed_packages_after,1);eq(savedPack.inventory_changed,false);
 }
 // Historical GET recovery uses the real guarded reads, not a current packing
 // snapshot (which must fail after a new hold) or a replacement confirmation.
 const {SavedPackingEvidenceSchema}=loadProduction('lib/fulfillment-inventory/packing-evidence-contracts.ts');SavedPackingEvidenceSchema.parse(audit);checks++;
 let evidenceActor=actor;
 const {readSavedPackingEvidence}=loadProduction('lib/fulfillment-inventory/packing-evidence.ts',{'@/lib/supabase/server':{createSupabaseServerClient:async()=>({auth:{getUser:async()=>({data:{user:{id:evidenceActor}},error:null})},rpc:async(name,args)=>{
  assert.ok(['read_fulfillment_packing_order_source','read_fulfillment_packing_confirmation'].includes(name),'Historical lookup cannot mutate or require a newly released snapshot.');
  eq(args.p_owner,owner);eq(args.p_order,order);
  if(name==='read_fulfillment_packing_confirmation'){eq(args.p_location,location);eq(args.p_custodian,null);}
  const sql=name.endsWith('order_source')?`select public.read_fulfillment_packing_order_source('${owner}','${order}');`:
   `select public.read_fulfillment_packing_confirmation(${scope},'${args.p_event}');`;
  return {data:parse(await adapter.exec(identity(evidenceActor)+sql))};
 }})}});
 const original={client:owner,order,event:result.packing_event_id,request:key(1)};
 eq((await readSavedPackingEvidence(original)).event?.request_id,key(1));
 evidenceActor=other;eq((await readSavedPackingEvidence(original)).event?.actor_user_id,actor,'Authorized colleague sees actual historical operator, not fabricated authorship.');evidenceActor=actor;
 eq((await readSavedPackingEvidence({...original,request:key(999)})).error,'unavailable');
 await adapter.exec(`update public.orders set compliance_hold=true where id='${order}';`);
 eq((await readSavedPackingEvidence(original)).event?.event_id,result.packing_event_id,'A later hold does not rewrite historical packing evidence or permit shipment.');
 await adapter.exec(`update public.orders set compliance_hold=false where id='${order}';update public.bulk_warehouse_members set active=false where user_id='${actor}' and tenant_id='${owner}';`);
 eq((await readSavedPackingEvidence(original)).error,'unavailable');
 await adapter.exec(`update public.bulk_warehouse_members set active=true where user_id='${actor}' and tenant_id='${owner}';`);
 await deny(`update app_private.fulfillment_packing_events set packed_packages_after=1;`,/42501: fulfillment_immutable_record/);
 eq(await stock(),before,'packing evidence never changes allocation, stock or reservation ledger');
 eq(await scalar(`select has_table_privilege('authenticated','app_private.fulfillment_packing_events','select');`),'false');
 eq(await scalar(`select has_function_privilege('anon','public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid)','execute');`),'false');
 eq(await scalar(`select has_function_privilege('service_role','public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid)','execute');`),'false');
 console.log(`Packing confirmations: ${checks} real transaction/immutable evidence/retry/concurrency assertions passed.`);
 return checks+await runPackingRecoveryContracts(adapter,{owner,actor,other,location,order})+await runPackingIntentContracts(adapter,{owner,actor,other,location,order})+
  await runPackingRequestRecoveryContracts(adapter,{owner,actor,other,location,order});
}
