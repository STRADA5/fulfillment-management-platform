// Fictional current-schema clone or newly constructed in-memory database only.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
export async function runBuyerAccountSourceContracts(adapter,here){
 if((await adapter.exec("select to_regprocedure('public.ok(boolean,text)') is not null;")).trim()!=='true')await adapter.exec(readFileSync(join(here,'assertions.sql'),'utf8'));
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',store='cb400000-0000-4000-8000-000000000001',warehouse='cb400000-0000-4000-8000-000000000002',provider='cb900000-0000-4000-8000-000000000001',providerTenant='cb200000-0000-4000-8000-000000000002';
 await adapter.exec(`update public.tenants set status='active' where id in('${owner}','${providerTenant}');update public.fulfillment_provider_accounts set status='active' where id='${provider}';`);
 const identity=(who=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${who}","role":"authenticated"}';`;
 const q=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`,parse=t=>JSON.parse(t.split('\n').find(x=>x.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`),schemas=loadProduction('lib/customer-portal/account-source-contracts.ts');
 const review={reference:'Fictional source-only future-order review',account_checked:true,source_checked:true,existing_orders_checked:true},input=location=>({account_id:account,fulfillment_location_id:location});
 const contextSql=(location=store)=>`select public.read_fulfillment_buyer_account_source_context('${owner}','${account}','${location}');`,context=async(location=store)=>parse(await adapter.exec(identity()+contextSql(location)));
 const save=(key,snapshot,value=input(snapshot.target_source.id),attestation=review,business=owner)=>`/*source-operation:${key}*/do $$begin perform public.register_fulfillment_buyer_account_source_intent('${business}',${q(value)},${q(snapshot)},${q(attestation)},'${key}');end$$;select public.confirm_fulfillment_buyer_account_source('${business}',${q(value)},${q(snapshot)},${q(attestation)},'${key}');`;
 const read=(key,acc=account,business=owner)=>`select public.read_fulfillment_buyer_account_source('${business}','${acc}','${key}');`;
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const deny=async(sql,re)=>{if(adapter.spawnSql){const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,re);checks++;}else{await assert.rejects(adapter.exec(sql),e=>{assert.match(e.code??e.message,re);return true;});checks++;}};
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_accounts x),(select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_audit x),
  (select jsonb_agg(to_jsonb(x) order by actor_user_id,request_id) from public.fulfillment_access_request_receipts x),(select jsonb_agg(to_jsonb(x) order by id) from app_private.buyer_account_source_events x),
  (select jsonb_agg(to_jsonb(x) order by kind,subject_key) from app_private.buyer_setup_context_versions x))::text;`);
 const untouched=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by id) from public.customers x),(select jsonb_agg(to_jsonb(x) order by id) from public.customer_addresses x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.tenant_members x),(select jsonb_agg(to_jsonb(x) order by account_id,user_id) from public.bulk_buyer_members x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.batches x),(select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_balances x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_ledger x),(select jsonb_agg(to_jsonb(x) order by id) from public.orders x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.order_inventory_reservations x),(select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_linked_orders x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.payment_transactions x),(select jsonb_agg(to_jsonb(x) order by tenant_id) from public.bulk_buyer_portals x),
  (select jsonb_agg(to_jsonb(x) order by tenant_id) from app_private.organization_pricing_settings x),(select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_catalog x));`);
 for(const role of ['anon','authenticated','service_role']){
  for(const signature of ['read_fulfillment_buyer_account_source_context(uuid,uuid,uuid)','confirm_fulfillment_buyer_account_source(uuid,jsonb,jsonb,jsonb,uuid)','read_fulfillment_buyer_account_source(uuid,uuid,uuid)'])eq(await scalar(`select has_function_privilege('${role}','public.${signature}','EXECUTE');`),role==='authenticated'?'true':'false');
  for(const privilege of ['SELECT','INSERT','UPDATE','DELETE'])eq(await scalar(`select has_table_privilege('${role}','app_private.buyer_account_source_events','${privilege}');`),'false');
  for(const signature of ['buyer_source_account_image(public.bulk_buyer_accounts)','buyer_source_target_context(uuid,uuid)','buyer_account_source_context(uuid,uuid,uuid)','valid_buyer_account_source_input(jsonb)','valid_buyer_account_source_review(jsonb)','check_buyer_account_source_binding()','protect_buyer_account_source_proof()'])eq(await scalar(`select has_function_privilege('${role}','app_private.${signature}','EXECUTE');`),'false');
 }
 eq(await scalar("select has_function_privilege('authenticated','public.set_bulk_buyer_account_source(uuid,uuid,integer)','EXECUTE');"),'false','The connected reviewed source path retires fresh authenticated legacy writes.');
 const initial=await context(),before=await state();ok(schemas.BuyerSourceContextSchema.safeParse(initial).success);eq(initial.current_source.id,warehouse);eq(await state(),before);
 await deny(identity(buyer)+contextSql(),/42501/);await deny(identity(buyer)+save(randomUUID(),initial),/42501/);await deny(identity(buyer)+read(randomUUID()),/42501/);
 for(const patch of [{account_id:buyer},{fulfillment_location_id:null},{fulfillment_location_id:42},{grant_members:true}]){await deny(identity()+save(randomUUID(),initial,{...input(store),...patch}),/22023|40400/);eq(await state(),before);}
 for(const value of [null,{}, {...review,source_checked:false},{...review,existing_orders_checked:'true'},{...review,reference:' bad '},{...review,extra:true}]){await deny(identity()+save(randomUUID(),initial,input(store),value),/22023/);eq(await state(),before);}
 for(const snapshot of [{...initial,extra:true},{...initial,reviewing_actor_id:buyer},{...initial,account_version:'999'},{...initial,target_source:{...initial.target_source,name:'Changed'}}]){await deny(identity()+save(randomUUID(),snapshot),/40001/);eq(await state(),before);}
 const unchangedContext=await context(warehouse);await deny(identity()+save(randomUUID(),unchangedContext),/22023/);eq(await state(),before);
 // Keep a real unpaid warehouse reservation while changing only future source.
 const order=parse(await adapter.exec(identity(buyer)+`select public.submit_bulk_buyer_order('${randomUUID()}','${account}','[{"variant_id":"cb600000-0000-4000-8000-000000000001","batch_id":"cb700000-0000-4000-8000-000000000001","quantity":10}]',1253);`));
 const heldBusiness=await untouched(),key=randomUUID(),snapshot=await context(),saved=parse(await adapter.exec(identity()+save(key,snapshot)));ok(schemas.BuyerSourceResultSchema.safeParse(saved).success);
 deep(saved.after_image,{...snapshot.account,fulfillment_location_id:store,commercial_version:snapshot.account.commercial_version+1});eq(saved.account_version_after,(BigInt(snapshot.account_version)+1n).toString());eq(await untouched(),heldBusiness,'No customer, access, stock, existing order/reservation, pricing or payment changed.');
 const proof=parse(await adapter.exec(identity()+read(key)));ok(schemas.BuyerSourceLookupSchema.safeParse(proof).success);deep(proof.event.result,saved);const committed=await state();eq(parse(await adapter.exec(identity()+save(key,snapshot))).replayed,true);eq(await state(),committed);
 eq(parse(await adapter.exec(identity()+read(key,randomUUID()))).event,null);await deny(identity()+save(key,snapshot,input(warehouse)),/23505/);eq(await state(),committed);
 await adapter.exec(identity(buyer)+`select public.cancel_bulk_buyer_order('${order.order_id}','${randomUUID()}');`);
 eq(await scalar(`select quantity_on_hand from public.fulfillment_stock_balances where location_id='${warehouse}';`),'100');eq(await scalar(`select quantity_on_hand from public.fulfillment_stock_balances where location_id='${store}';`),'0');
 eq(await scalar(`select quantity_available from public.batches where id='cb700000-0000-4000-8000-000000000001';`),'100');
 // Every target policy row is authoritative. Restoring the same visible value
 // still invalidates the frozen review through the private ABA generations.
 for(const[table,where,column,bad,good]of [
  ['public.fulfillment_locations',`id='${warehouse}'`,'status','held','active'],
  ['public.fulfillment_provider_accounts',`id='${provider}'`,'status','suspended','active'],
  ['public.tenants',`id='${providerTenant}'`,'status','suspended','active'],
  ['public.fulfillment_provider_services',`provider_id='${provider}' and service_key='fulfillment'`,'status','disabled','enabled'],
  ['public.fulfillment_client_relationships',`provider_id='${provider}' and client_tenant_id='${owner}'`,'status','revoked','active'],
  ['public.fulfillment_client_services',`relationship_id='cb900000-0000-4000-8000-000000000002' and service_key='fulfillment'`,'status','disabled','enabled'],
 ]){
  const old=await context(warehouse);await adapter.exec(`update ${table} set ${column}='${bad}' where ${where};`);const frozenPolicy=await state();
  await deny(identity()+contextSql(warehouse),/23514|42501/);await deny(identity()+save(randomUUID(),old),/23514|42501/);eq(await state(),frozenPolicy);
  await adapter.exec(`update ${table} set ${column}='${good}' where ${where};`);const restoredPolicy=await state();await deny(identity()+save(randomUUID(),old),/40001/);eq(await state(),restoredPolicy);
 }
 const alternate=randomUUID();await adapter.exec(`insert into public.fulfillment_locations(id,client_tenant_id,kind,code,name,timezone,address_id,created_by)
  select '${alternate}','${owner}','store','SOURCE_ALT','Fictional alternate source',timezone,address_id,'${actor}' from public.fulfillment_locations where id='${store}';`);
 const beforeReinsert=await context(alternate),row=await scalar(`select to_jsonb(l) from public.fulfillment_locations l where id='${alternate}';`);
 await adapter.exec(`delete from public.fulfillment_locations where id='${alternate}';insert into public.fulfillment_locations select * from jsonb_populate_record(null::public.fulfillment_locations,${q(JSON.parse(row))});`);
 const reinserted=await state();await deny(identity()+save(randomUUID(),beforeReinsert),/40001/);eq(await state(),reinserted);
 const foreign=randomUUID();await adapter.exec(`insert into public.fulfillment_locations(id,client_tenant_id,kind,code,name,timezone,address_id,created_by)
  select '${foreign}','${providerTenant}','store','SOURCE_OTHER','Fictional foreign-owned store',timezone,address_id,'${actor}' from public.fulfillment_locations where id='${store}';`);
 await deny(identity()+contextSql(foreign),/23514/);
 const usedKey='cb800000-0000-4000-8000-000000000001',freshBeforeCollision=await state();await deny(identity()+save(usedKey,await context(warehouse)),/23505/);eq(await state(),freshBeforeCollision);
 const next=await context(warehouse),laterKey=randomUUID(),later=parse(await adapter.exec(identity()+save(laterKey,next)));eq(later.after_image.fulfillment_location_id,warehouse);
 const laterState=await state();deep(parse(await adapter.exec(identity()+read(key))).event.result,saved);eq(parse(await adapter.exec(identity()+save(key,snapshot))).replayed,true);eq(await state(),laterState,'Historical replay cannot reset the newer source.');
 for(const sql of [`update app_private.buyer_account_source_events set result=result where id='${saved.source_event_id}'`,`delete from app_private.buyer_account_source_events where id='${saved.source_event_id}'`,
  `update public.bulk_buyer_audit set action=action where id='${saved.audit_id}'`,`delete from public.bulk_buyer_audit where id='${saved.audit_id}'`,
  `update public.fulfillment_access_request_receipts set result=result where actor_user_id='${actor}' and request_id='${key}'`,`delete from public.fulfillment_access_request_receipts where actor_user_id='${actor}' and request_id='${key}'`])await deny(sql,/42501/);
 for(const update of [`update public.bulk_buyer_accounts set name=name where id='${account}'`,`update public.fulfillment_locations set name=name where id='${store}'`]){
  const old=await context();await adapter.exec(update);const frozen=await state();await deny(identity()+save(randomUUID(),old),/40001/);eq(await state(),frozen);
 }
 const peer=randomUUID();await adapter.exec(`insert into auth.users(id,email,email_confirmed_at) values('${peer}','source-peer@example.test',now());insert into public.profiles(id,email) values('${peer}','source-peer@example.test');insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values('${owner}','${peer}','admin','active','tenant');`);eq(parse(await adapter.exec(identity(peer)+read(key))).event,null);
 // Actual after-image corruption and late receipt failure must both roll back
 // the legacy update/audit, private generations and new immutable evidence.
 await adapter.exec(`create function public.synthetic_source_after_change() returns trigger language plpgsql as $$begin new.name:='Unexpected changed account';return new;end$$;
  create trigger synthetic_source_after_change before update on public.bulk_buyer_accounts for each row execute function public.synthetic_source_after_change();`);
 let snap=await context(),frozen=await state();await deny(identity()+save(randomUUID(),snap),/23514/);eq(await state(),frozen);await adapter.exec('drop trigger synthetic_source_after_change on public.bulk_buyer_accounts;drop function public.synthetic_source_after_change();');
 await adapter.exec(`create function public.synthetic_source_receipt_failure() returns trigger language plpgsql as $$begin if new.action='reviewed_buyer_account_source' then raise exception 'synthetic_source_late_failure' using errcode='23514';end if;return new;end$$;
  create trigger synthetic_source_receipt_failure before insert on public.fulfillment_access_request_receipts for each row execute function public.synthetic_source_receipt_failure();`);
 snap=await context();frozen=await state();await deny(identity()+save(randomUUID(),snap),/23514/);eq(await state(),frozen);await adapter.exec('drop trigger synthetic_source_receipt_failure on public.fulfillment_access_request_receipts;drop function public.synthetic_source_receipt_failure();');
 await adapter.exec(`create function public.synthetic_source_event_corruption() returns trigger language plpgsql as $$begin new.result:=jsonb_set(new.result,'{existing_orders_changed}','true');return new;end$$;
  create trigger synthetic_source_event_corruption before insert on app_private.buyer_account_source_events for each row execute function public.synthetic_source_event_corruption();`);
 snap=await context();frozen=await state();await deny(identity()+save(randomUUID(),snap),/23514/);eq(await state(),frozen);await adapter.exec('drop trigger synthetic_source_event_corruption on app_private.buyer_account_source_events;drop function public.synthetic_source_event_corruption();');
 if(adapter.withHeldSql&&adapter.spawnSql){
  for(const held of [`select id from public.bulk_buyer_accounts where id='${account}' for update`,`select id from public.fulfillment_locations where id='${store}' for update`]){
   const snap=await context(),frozen=await state();await adapter.withHeldSql(held,async()=>{await deny(identity()+contextSql(),/40001/);await deny(identity()+save(randomUUID(),snap),/40001/);});eq(await state(),frozen);
  }
  snap=await context();const same=randomUUID(),both=await Promise.all([adapter.spawnSql(identity()+save(same,snap)).done,adapter.spawnSql(identity()+save(same,snap)).done]);for(const r of both)eq(r.status,0,r.stderr);const results=both.map(r=>parse(r.stdout));eq(results[0].source_event_id,results[1].source_event_id);eq(results.filter(r=>r.replayed).length,1);
  const raceSnapshot=await context(warehouse),winner=randomUUID(),loser=randomUUID();await adapter.withCommittedSql(identity()+save(winner,raceSnapshot),async()=>{await deny(identity()+save(loser,raceSnapshot),/40001/);});eq(await scalar(`select count(*) from app_private.buyer_account_source_events where request_id='${loser}';`),'0');
  // Registration now precedes confirmation in the same batch. Put the exact
  // synthetic request marker before its large JSON context: pg_stat_activity
  // truncates query text, so the later confirmation name may not be visible.
  // Observe the exact tagged request genuinely waiting on its advisory lock.
  for(const replayKey of [null,winner]){
   const request=replayKey??randomUUID(),snapshot=replayKey?raceSnapshot:await context(),beforeWait=await state();let pending;
   await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${request}',0))`,async()=>{pending=adapter.spawnSql(identity()+save(request,snapshot));let observed=false;for(let n=0;n<200;n++){observed=await scalar(`select exists(select 1 from pg_stat_activity where query like '%source-operation:${request}%' and query like '%register_fulfillment_buyer_account_source_intent%' and wait_event_type='Lock' and wait_event='advisory');`)==='true';if(observed)break;await delay(20);}ok(observed,'Observe actual request waiting before revocation.');await adapter.exec(`update public.tenant_members set status='disabled' where tenant_id='${owner}' and user_id='${actor}';`);});
   const denied=await pending.done;eq(denied.status,1);assert.match(denied.stderr,/42501/);checks++;await adapter.exec(`update public.tenant_members set status='active' where tenant_id='${owner}' and user_id='${actor}';`);eq(await state(),beforeWait);
  }
  await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key}',0))`,async()=>{await deny(identity()+read(key),/40001/);});
  // Valid provider-target change, not merely a no-op: hold each dependency in
  // another session while the account still points to its owned store.
  await adapter.exec(identity()+save(randomUUID(),await context()));
  for(const held of [`select id from public.fulfillment_provider_accounts where id='${provider}' for update`,
   `select id from public.tenants where id='${providerTenant}' for update`,
   `select provider_id from public.fulfillment_provider_services where provider_id='${provider}' and service_key='fulfillment' for update`,
   `select id from public.fulfillment_client_relationships where provider_id='${provider}' and client_tenant_id='${owner}' for update`,
   `select relationship_id from public.fulfillment_client_services where relationship_id='cb900000-0000-4000-8000-000000000002' and service_key='fulfillment' for update`,
   `select version from app_private.buyer_setup_context_versions where kind='fulfillment_provider_services' and subject_key='${provider}:fulfillment' for update`]){
   const snapshot=await context(warehouse),beforeLock=await state();await adapter.withHeldSql(held,async()=>{await deny(identity()+contextSql(warehouse),/40001/);await deny(identity()+save(randomUUID(),snapshot),/40001/);});eq(await state(),beforeLock);
  }
  const changedKey=randomUUID(),sourceBeforeWait=await context(warehouse);let waitingSource,expectedAfterPolicy;
  await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${changedKey}',0))`,async()=>{waitingSource=adapter.spawnSql(identity()+save(changedKey,sourceBeforeWait));let observed=false;for(let n=0;n<200;n++){observed=await scalar(`select exists(select 1 from pg_stat_activity where query like '%source-operation:${changedKey}%' and query like '%register_fulfillment_buyer_account_source_intent%' and wait_event_type='Lock' and wait_event='advisory');`)==='true';if(observed)break;await delay(20);}ok(observed);await adapter.exec(`update public.fulfillment_provider_accounts set status='suspended' where id='${provider}';`);expectedAfterPolicy=await state();});
  const deniedSource=await waitingSource.done;eq(deniedSource.status,1);assert.match(deniedSource.stderr,/23514/);checks++;eq(await state(),expectedAfterPolicy);
  await adapter.exec(`update public.fulfillment_provider_accounts set status='active' where id='${provider}';`);await adapter.exec(identity()+save(randomUUID(),await context(warehouse)));
 }
 // Provider delete/reinsert and same-value generations are never bypassed.
 if((await context()).account.fulfillment_location_id===store)await adapter.exec(identity()+save(randomUUID(),await context(warehouse)));
 const targetOld=await context();await adapter.exec(`update public.fulfillment_locations set name=name where id='${store}';`);frozen=await state();await deny(identity()+save(randomUUID(),targetOld),/40001/);eq(await state(),frozen);
 // Repair a held old source without business pricing or account reactivation.
 await adapter.exec(`update public.bulk_buyer_accounts set active=false where id='${account}';delete from app_private.organization_pricing_settings where tenant_id='${owner}';update public.bulk_buyer_portals set enabled=false where tenant_id='${owner}';update public.fulfillment_provider_accounts set status='suspended' where id='${provider}';update public.fulfillment_locations set status='held' where id='${warehouse}';`);
 const repairContext=await context(),repairBusiness=await untouched(),repaired=parse(await adapter.exec(identity()+save(randomUUID(),repairContext)));ok(schemas.BuyerSourceResultSchema.safeParse(repaired).success);eq(repaired.after_image.active,false);eq(await untouched(),repairBusiness);eq(await scalar(`select count(*) from app_private.organization_pricing_settings where tenant_id='${owner}';`),'0');
 await adapter.exec(`update public.bulk_buyer_accounts set fulfillment_location_id=null where id='${account}';`);const empty=await context();eq(empty.current_source,null);ok(schemas.BuyerSourceContextSchema.safeParse(empty).success);ok(schemas.BuyerSourceResultSchema.safeParse(parse(await adapter.exec(identity()+save(randomUUID(),empty)))).success);
 // Restore only fictional target eligibility, not pricing or account access.
 await adapter.exec(`update public.fulfillment_provider_accounts set status='active' where id='${provider}';update public.fulfillment_locations set status='active' where id='${warehouse}';`);
 const bridgeContext=await context(warehouse),bridgeKey=randomUUID();let missing=true;const refresh=[],calls=[];
 const api=loadProduction('app/(fulfillment)/fulfillment/buyers/source/actions.ts',{'next/cache':{revalidatePath:p=>refresh.push(p)},'@/lib/customer-portal/access-approval':{getCustomerApprovalSession:async()=>({user:{id:actor},client:{rpc:async(name,args)=>{
  calls.push(name);if(name==='read_fulfillment_buyer_account_source'&&missing)return{data:null,error:null};try{return{data:parse(await adapter.exec(identity()+(name==='confirm_fulfillment_buyer_account_source'?save(args.p_request,args.p_context,args.p_input,args.p_review,args.p_owner):read(args.p_request,args.p_account,args.p_owner)))),error:null};}catch(e){return{data:null,error:{code:e.code??'XX000'}};}
 }}})}});
 const form=new FormData();for(const[k,v]of Object.entries({ownerTenantId:owner,requestId:bridgeKey,input:JSON.stringify(input(warehouse)),context:JSON.stringify(bridgeContext),reference:review.reference,accountChecked:'yes',sourceChecked:'yes',existingOrdersChecked:'yes',reviewed:'yes'}))form.set(k,v);
 const unknown=await api.confirmBuyerAccountSourceAction({},form);eq(unknown.uncertain,true);eq(refresh.length,0);missing=false;const recovered=await api.confirmBuyerAccountSourceAction(unknown,form);eq(recovered.saved?.replayed,true);eq(recovered.saved?.after_image.fulfillment_location_id,warehouse);deep(refresh,['/fulfillment/buyers','/order']);eq(calls.length,4);
 await adapter.exec(`update public.bulk_buyer_accounts set commercial_version=2147483647 where id='${account}';`);snap=await context();frozen=await state();await deny(identity()+save(randomUUID(),snap),/23514/);eq(await state(),frozen);
 await adapter.exec(`update public.bulk_buyer_accounts set commercial_version=20 where id='${account}';update app_private.buyer_setup_context_versions set version=9007199254740993 where kind='bulk_buyer_accounts' and subject_key='${account}';`);snap=await context();const big=parse(await adapter.exec(identity()+save(randomUUID(),snap)));eq(big.account_version_after,'9007199254740994');ok(schemas.BuyerSourceResultSchema.safeParse(big).success);
 await adapter.exec(`update app_private.buyer_setup_context_versions set version=9223372036854775807 where kind='bulk_buyer_accounts' and subject_key='${account}';`);snap=await context(warehouse);frozen=await state();await deny(identity()+save(randomUUID(),snap),/22003/);eq(await state(),frozen);
 console.log(`Reviewed buyer source changes: ${checks} real context/ACL/generation/actual-after-image/no-stock/existing-reservation/rollback/replay/application${adapter.spawnSql?'/concurrency/revocation':''} assertions passed.`);return checks;
}
