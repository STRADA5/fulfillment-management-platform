import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
// Called only by the existing guarded runner, after its fresh snapshot fixture.
// Public prefix transactions below create real pre-upgrade history, not backfill.
export async function runPackingGatewayUpgradeContracts(adapter,gateway){
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;};
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',other='eb100000-0000-4000-8000-000000000004',location='cb400000-0000-4000-8000-000000000001';
 const claims=user=>`set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`,identity=user=>'set role authenticated;'+claims(user);
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),q=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`;
 const key=n=>`fb900000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 await adapter.exec(`update public.bulk_warehouse_members set active=true where tenant_id='${owner}' and user_id='${actor}';
  insert into auth.users(id,email,email_confirmed_at) values('${other}','gateway-packer@example.test',now());insert into public.profiles(id,email) values('${other}','gateway-packer@example.test');
  insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values('eb300000-0000-4000-8000-000000000004','${owner}','${other}','client_manager','${actor}');
  insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by) values('${location}','client','eb300000-0000-4000-8000-000000000004','operator','${actor}');
  insert into public.bulk_warehouse_members(tenant_id,user_id,active) values('${owner}','${other}',true);`);
 const order=await scalar(`select distinct i.order_id from public.order_items i join app_private.fulfillment_product_families f on f.product_id=i.product_id where f.family_code='PACK';`),scope=`'${owner}',null,'${location}','${order}'`;
 const read=async(sql,user=actor)=>parse(await adapter.exec(identity(user)+sql)),snapshot=()=>read(`select public.read_fulfillment_packing_verification(${scope});`);
 const input=(s,size)=>{const l=s.lines.find(l=>l.units_per_pack===size);return {reservation_id:l.reservation_id,order_item_id:l.order_item_id,variant_id:l.variant_id,batch_id:l.batch_id,sku:l.sku,
  expected_packed_packages:l.packed_packages,expected_reservation_updated_at:l.reservation_updated_at,expected_item_updated_at:l.item_updated_at,
  expected_batch_updated_at:l.batch_updated_at,expected_balance_version:l.balance_version,expected_link_version:s.linked_order_version,identity_checked:true,lot_checked:true};};
 const confirm=(d,n)=>`select public.confirm_fulfillment_packing_scan(${scope},${q(d)},'${key(n)}');`,reg=(d,n)=>`select public.register_fulfillment_packing_intent(${scope},${q(d)},'${key(n)}');`;
 const get=n=>`select public.read_fulfillment_packing_intent('${owner}','${order}','${key(n)}');`;
 const request=n=>`select public.read_fulfillment_packing_confirmation_request('${owner}','${order}','${key(n)}');`;
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);ok(pattern.test(r.stderr),r.stderr);};
 const wait=async(n,event='advisory')=>{for(let a=0;a<200;a++){
  if(await scalar(`select exists(select 1 from pg_stat_activity where pid<>pg_backend_pid() and datname=current_database() and wait_event='${event}' and query like '%${n}%');`)==='true'){checks++;return;}await delay(25);
 }assert.fail('Expected observed upgrade/key lock wait did not occur.');};
 const stock=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r where order_id='${order}'),
  (select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b where batch_id in(select batch_id from public.order_items where order_id='${order}')),
  (select jsonb_agg(to_jsonb(b) order by id) from public.batches b where id in(select batch_id from public.order_items where order_id='${order}')),
  (select jsonb_agg(to_jsonb(l) order by id) from public.fulfillment_stock_ledger l where source_id='${order}'),
  (select jsonb_build_object('payment_status',payment_status,'status',status,'compliance_hold',compliance_hold) from public.orders where id='${order}'));`);
 const counts=()=>scalar(`select jsonb_build_array((select count(*) from app_private.fulfillment_packing_events),(select count(*) from public.fulfillment_access_request_receipts),(select count(*) from app_private.fulfillment_packing_intent_terminals));`);
 const initial=await snapshot(),single=input(initial,1),six=input(initial,6),ten=input(initial,10),before=await stock();
 const legacy=await read(confirm(single,1));eq(legacy.packing_saved,true);eq(legacy.inventory_changed,false);
 const original=await scalar(`select to_jsonb(e) from app_private.fulfillment_packing_events e where id='${legacy.packing_event_id}';`);
 await read(reg(six,2));
 // An orphan receipt is deliberately NOT a genuine pre-upgrade packing event.
 await adapter.exec(`insert into public.fulfillment_access_request_receipts(actor_user_id,request_id,action,payload,result) values('${actor}','${key(80)}','confirm_packing_scan',
  ${q({owner_tenant_id:owner,custodian_provider_id:null,location_id:location,order_id:order,data:single})},${q(legacy)});`);
 let delayed,upgrade;
 await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(90)}',0));`,async()=>{
  delayed=adapter.spawnSql(identity(actor)+confirm(input(initial,12),90));await wait(key(90));
  // A real old event writer commits while the upgrade is waiting to drain it.
  await adapter.withCommittedSql(identity(actor)+confirm(ten,81),async()=>{
   upgrade=adapter.spawnSql(gateway);await wait('PACKING REGISTRATION GATEWAY','relation');
  });
  const applied=await upgrade.done;eq(applied.status,0,applied.stderr);
 });
 const late=await delayed.done;eq(late.status,1,late.stdout);ok(/23514: fulfillment_packing_registered_review_required/.test(late.stderr),late.stderr);
 eq(await stock(),before);eq(await scalar('select count(*) from app_private.fulfillment_packing_legacy_replays;'),'2');
 eq(await scalar('select count(*) from app_private.fulfillment_packing_intents;'),'1','Only the real prepared review exists; upgrade fabricated none.');
 eq(await scalar(`select to_jsonb(e) from app_private.fulfillment_packing_events e where id='${legacy.packing_event_id}';`),original);
 const prefixCounts=await counts();
 const drainedReplay=await read(confirm(ten,81));eq(drainedReplay.replayed,true);eq(drainedReplay.units_per_pack,10);eq(await counts(),prefixCounts);
 for(let n=0;n<2;n++){const r=await read(confirm(single,1));eq(r.replayed,true);eq(r.packing_event_id,legacy.packing_event_id);eq(r.inventory_changed,false);}
 eq(await counts(),prefixCounts);eq(await scalar(`select to_jsonb(e) from app_private.fulfillment_packing_events e where id='${legacy.packing_event_id}';`),original);
 await deny(identity(actor)+confirm({...single,expected_packed_packages:1},1),/23505: fulfillment_packing_original_request_conflict/);
 await deny(identity(other)+confirm(single,1),/23514: fulfillment_packing_registered_review_required/);
 await deny(identity(actor)+confirm(single,80),/23514: fulfillment_packing_registered_review_required/);
 await deny(identity(actor)+confirm(input(initial,12),91),/23514: fulfillment_packing_registered_review_required/);
 eq(await counts(),prefixCounts);
 // Original historical evidence remains readable after a new hold, never a release.
 await adapter.exec(`update public.orders set compliance_hold=true where id='${order}';`);
 eq((await read(confirm(single,1))).packing_event_id,legacy.packing_event_id);
 eq((await read(`select public.read_fulfillment_packing_confirmation(${scope},'${legacy.packing_event_id}');`)).historical,true);
 eq((await read(request(1))).event.event_id,legacy.packing_event_id,'Exact-key lookup remains historical under a later hold.');
 await adapter.exec(`update public.orders set compliance_hold=false where id='${order}';`);eq(await stock(),before);
 // An already prepared original survives the transition and receives one terminal.
 const saved=await read(confirm(six,2));eq(saved.package_count,1);eq(saved.inventory_changed,false);eq(saved.packed_packages_after,1);eq((await read(get(2))).intent.terminal.status,'saved');
 const once=await counts();eq((await read(confirm(six,2))).replayed,true);eq(await counts(),once);
 await deny(identity(actor)+confirm({...six,sku:'PACK-S1'},2),/23505: fulfillment_packing_intent_conflict/);
 eq(await scalar(`select count(*) from app_private.fulfillment_packing_legacy_replays where request_id='${key(2)}';`),'0','New saved records cannot enroll as legacy.');
 // Two separately prepared keys still serialize on the canonical order.
 const nextSix=input(await snapshot(),6);await read(reg(nextSix,3));await read(reg(nextSix,4));
 const barrier="hashtextextended('gateway-proposal-packing-barrier',0)";let winner,contender;
 await adapter.withHeldSql(`select pg_advisory_xact_lock(${barrier});`,async()=>{
  winner=adapter.spawnSql(`begin;${identity(actor)}${confirm(nextSix,3)}do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_advisory_xact_lock(${barrier});commit;`);
  await winner.waitLock();contender=await adapter.spawnSql(identity(actor)+confirm(nextSix,4)).done;
 });
 eq((await winner.done).status,0);eq(contender.status,1);ok(/40001: fulfillment_packing_busy/.test(contender.stderr),contender.stderr);
 await deny(identity(actor)+confirm(nextSix,4),/40001: fulfillment_packing_changed/);
 const twelve=input(await snapshot(),12);let pending;
 // Successful registration commit is observed after the same original-key wait.
 await adapter.withCommittedSql(identity(actor)+reg(twelve,6),async()=>{pending=adapter.spawnSql(identity(actor)+confirm(twelve,6));await wait(key(6));});
 eq((await pending.done).status,0);eq((await read(get(6))).intent.terminal.status,'saved');
 const remaining=input(await snapshot(),12);
 await adapter.withHeldSql(identity(actor)+reg(remaining,7),async()=>{pending=adapter.spawnSql(identity(actor)+confirm(remaining,7));await wait(key(7));});
 eq((await pending.done).status,1);eq((await read(get(7))).intent,null);
 // Revocation while waiting must be rechecked, even for legacy replay.
 for(const [d,n,prepared]of [[remaining,5,true],[single,1,false]]){
  if(prepared)await read(reg(d,n));
  await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(n)}',0));`,async()=>{
   pending=adapter.spawnSql(identity(actor)+confirm(d,n));await wait(key(n));
   await adapter.exec(`update public.bulk_warehouse_members set active=false where tenant_id='${owner}' and user_id='${actor}';`);
  });
  const denied=await pending.done;eq(denied.status,1);ok(/42501: fulfillment_packing_access_denied/.test(denied.stderr),denied.stderr);
  await adapter.exec(`update public.bulk_warehouse_members set active=true where tenant_id='${owner}' and user_id='${actor}';`);
 }
 // Closure wins atomically; even a delayed confirmation cannot consume it.
 await adapter.withCommittedSql(identity(actor)+`select public.close_unregistered_fulfillment_packing_key('${owner}','${order}','${key(8)}','Unregistered test withdrawn');`,async()=>{
  pending=adapter.spawnSql(identity(actor)+confirm(remaining,8));await wait(key(8));
 });
 const closed=await pending.done;eq(closed.status,1);ok(/23514: fulfillment_packing_request_closed/.test(closed.stderr),closed.stderr);
 await read(reg(remaining,9));await read(`select public.abandon_fulfillment_packing_intent('${owner}','${order}','${key(9)}','Physical review withdrawn');`);
 await deny(identity(actor)+confirm(remaining,9),/23514: fulfillment_packing_intent_abandoned/);
 await read(reg(remaining,10));const preHold=await counts();
 for(const [change,undo]of [[`update public.orders set payment_status='pending' where id='${order}'`,`update public.orders set payment_status='paid' where id='${order}'`],
  [`update public.batches set status='recalled' where id='${remaining.batch_id}'`,`update public.batches set status='available' where id='${remaining.batch_id}'`]]){
  await adapter.exec(change);await deny(identity(actor)+confirm(remaining,10),/23514: fulfillment_packing_(order_not_released|pack_or_safety_invalid)/);await adapter.exec(undo);eq(await counts(),preHold);
 }
 await adapter.exec(`create function public.synthetic_gateway_receipt_failure() returns trigger language plpgsql as $$begin if new.request_id='${key(10)}' then raise exception 'synthetic_gateway_receipt_failure' using errcode='23514';end if;return new;end$$;
  create trigger synthetic_gateway_receipt_failure before insert on public.fulfillment_access_request_receipts for each row execute function public.synthetic_gateway_receipt_failure();`);
 await deny(identity(actor)+confirm(remaining,10),/23514: synthetic_gateway_receipt_failure/);eq(await counts(),preHold);eq((await read(get(10))).intent.terminal,null);
 await adapter.exec('drop trigger synthetic_gateway_receipt_failure on public.fulfillment_access_request_receipts;drop function public.synthetic_gateway_receipt_failure();');
 const final=await read(confirm(remaining,10));eq(final.packing_saved,true);eq(final.inventory_changed,false);eq((await read(get(10))).intent.terminal.status,'saved');
 // Privileged fixture probe models the old private body, not app access.
 const tenNow=input(await snapshot(),10),protectedCounts=await counts();
 await deny(claims(actor)+`select app_private.confirm_registered_packing_core(${scope},${q(tenNow)},'${key(99)}');`,/23514: fulfillment_packing_registered_review_required/);eq(await counts(),protectedCounts);
 for(const command of [`insert into app_private.fulfillment_packing_legacy_replays select event_id,actor_user_id,'${key(99)}' from app_private.fulfillment_packing_legacy_replays limit 1`,
  'update app_private.fulfillment_packing_legacy_replays set request_id=gen_random_uuid()','delete from app_private.fulfillment_packing_legacy_replays'])await deny(command,/42501: fulfillment_immutable_record/);
 for(const role of ['anon','authenticated','service_role']){
  for(const privilege of ['select','insert','update','delete','truncate'])eq(await scalar(`select has_table_privilege('${role}','app_private.fulfillment_packing_legacy_replays','${privilege}');`),'false');
  for(const signature of ['require_registered_packing_event()','confirm_registered_packing_core(uuid,uuid,uuid,uuid,jsonb,uuid)','apply_packing_scan_core(uuid,uuid,uuid,uuid,jsonb,uuid)'])
   eq(await scalar(`select has_function_privilege('${role}','app_private.${signature}','execute');`),'false');
 }
 for(const role of ['anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid)','execute');`),'false');
 eq(await scalar("select has_function_privilege('authenticated','public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid)','execute');"),'true');
 // Proof-only exact own-key reads, through SQL and the actual staged TS reader/
 // action. These do not invoke replay, registration or a packing mutation.
 const evidenceState=()=>scalar(`select jsonb_build_array(
  (select jsonb_agg(to_jsonb(e) order by id) from app_private.fulfillment_packing_events e),
  (select jsonb_agg(to_jsonb(i) order by id) from app_private.fulfillment_packing_intents i),
  (select jsonb_agg(to_jsonb(t) order by intent_id) from app_private.fulfillment_packing_intent_terminals t),
  (select jsonb_agg(to_jsonb(r) order by actor_user_id,request_id) from public.fulfillment_access_request_receipts r));`);
 const readOnlyBefore=await evidenceState(),own=await read(request(1));
 eq(own.read_only,true);eq(own.inventory_changed,false);eq(own.actor_user_id,actor);eq(own.request_id,key(1));eq(own.event.event_id,legacy.packing_event_id);
 eq(JSON.stringify(own.event),JSON.stringify(await read(`select public.read_fulfillment_packing_confirmation(${scope},'${legacy.packing_event_id}');`)));
 eq((await read(request(2))).event.event_id,saved.packing_event_id);
 for(const n of [98,80,8,9])eq((await read(request(n))).event,null,'Absent, orphan receipt, closure and abandonment are not saved packing evidence.');
 const colleague=await read(request(1),other);eq(colleague.actor_user_id,other);eq(colleague.event,null,'Another actor cannot claim the original own-key event.');
 await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(98)}',0));`,async()=>{
  await deny(identity(actor)+request(98),/40001: fulfillment_packing_busy/);
 });
 for(const n of [1,98]){
  await adapter.exec(`update public.bulk_warehouse_members set active=false where tenant_id='${owner}' and user_id='${actor}';`);
  await deny(identity(actor)+request(n),/42501: fulfillment_packing_access_denied/);
  await adapter.exec(`update public.bulk_warehouse_members set active=true where tenant_id='${owner}' and user_id='${actor}';`);
 }
 await deny(identity(actor)+`select public.read_fulfillment_packing_confirmation_request('${owner}','${order}',null);`,/22023: fulfillment_packing_request_invalid/);
 for(const role of ['anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','public.read_fulfillment_packing_confirmation_request(uuid,uuid,uuid)','execute');`),'false');
 eq(await scalar("select has_function_privilege('authenticated','public.read_fulfillment_packing_confirmation_request(uuid,uuid,uuid)','execute');"),'true');
 function bridge({first=actor,last=actor,denyProof=false,changeProof=false,missing=false}={}){
  const calls=[];let sessions=0;
  const mod=loadProduction('lib/fulfillment-inventory/packing-request-recovery-actions.ts',{'@/lib/supabase/server':{createSupabaseServerClient:async()=>({
   auth:{getUser:async()=>({data:{user:{id:++sessions===1?first:last}},error:null})},rpc:async(name,args)=>{
    calls.push([name,args]);let sql;
    if(name==='read_fulfillment_packing_order_source')sql=`select public.read_fulfillment_packing_order_source('${args.p_owner}','${args.p_order}');`;
    else if(name==='read_fulfillment_packing_confirmation_request'){
     if(missing)return {data:null,error:{code:'42883',message:'PRIVATE_MISSING'}};
     sql=`select public.read_fulfillment_packing_confirmation_request('${args.p_owner}','${args.p_order}','${args.p_request}');`;
    }else if(name==='read_fulfillment_packing_confirmation'){
     if(denyProof)return {data:null,error:{code:'42501',message:'PRIVATE_DENIED'}};
     sql=`select public.read_fulfillment_packing_confirmation('${args.p_owner}',${args.p_custodian?`'${args.p_custodian}'`:'null'},'${args.p_location}','${args.p_order}','${args.p_event}');`;
    }else assert.fail('Read-only recovery attempted a mutation.');
    const data=await read(sql,first);if(changeProof&&name==='read_fulfillment_packing_confirmation')data.result.lot_number+='-CHANGED';return {data,error:null};
   }})}});return{...mod,calls};
 }
 const recoveryForm=n=>{const f=new FormData();for(const[k,v]of Object.entries({client:owner,order,request:key(n),reviewer:actor}))f.set(k,v);return f;};
 for(const[n,id]of [[1,legacy.packing_event_id],[2,saved.packing_event_id]]){
  const app=bridge(),r=await app.recoverOriginalPackingRequestAction({uncertain:true},recoveryForm(n));
  eq(r.recovered?.event_id,id);eq(r.recovered?.request_id,key(n));eq(r.saved,undefined);eq(app.calls.length,3);
  ok(app.calls.every(([name,args])=>name.startsWith('read_')&&!Object.hasOwn(args,'p_actor')));
 }
 for(const options of [{denyProof:true},{changeProof:true},{last:other},{missing:true}]){
  const r=await bridge(options).recoverOriginalPackingRequestAction({recovered:own.event},recoveryForm(1));eq(r.uncertain,true);eq(r.recovered,undefined);ok(!JSON.stringify(r).includes('PRIVATE_'));
 }
 const foreign=bridge({first:other});eq((await foreign.recoverOriginalPackingRequestAction(null,recoveryForm(1))).uncertain,true);eq(foreign.calls.length,0);
 const missing=await bridge().recoverOriginalPackingRequestAction(null,recoveryForm(98));eq(missing.uncertain,true);eq(missing.recovered,undefined);
 eq(await evidenceState(),readOnlyBefore,'Lookup/action cannot insert or rewrite packing history, registration, terminal or receipt.');
 eq(await scalar('select count(*) from app_private.fulfillment_packing_legacy_replays;'),'2');eq(await stock(),before);
 eq(await scalar(`select to_jsonb(e) from app_private.fulfillment_packing_events e where id='${legacy.packing_event_id}';`),original);
 console.log(`Pinned packing gateway upgrade: ${checks} actual upgrade/replay/late-body/registration/race/rollback/hold/ACL assertions passed.`);return checks;
}
