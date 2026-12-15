import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
export async function runBuyerPortalSettingsContracts(adapter,here){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',peer=randomUUID();
 await adapter.exec(`update public.tenants set status='active' where id='${owner}';
  insert into auth.users(id,email,email_confirmed_at) values('${peer}','portal-peer@example.test',now());insert into public.profiles(id,email) values('${peer}','portal-peer@example.test');
  insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values('${owner}','${peer}','admin','active','tenant');`);
 const identity=(who=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${who}","role":"authenticated"}';`;
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=t=>JSON.parse(t.split('\n').find(x=>x.startsWith('{'))),q=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`;
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;};
 const deny=async(sql,re)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,re);checks++;};
 const input={slug:'reviewed-portal',name:'Fictional reviewed portal',enabled:false},review={reference:'Fictional portal identity and availability',identity_checked:true,availability_checked:true};
 const contextSql=(business=owner)=>`select public.read_fulfillment_buyer_portal_settings_context('${business}');`,context=async(business=owner)=>parse(await adapter.exec(identity()+contextSql(business)));
 const prepare=(key,snapshot,value=input,attestation=review,business=owner)=>`do $$begin perform public.register_fulfillment_buyer_portal_settings_intent('${business}',${q(value)},${q(snapshot)},${q(attestation)},'${key}');end$$;`;
 const save=(key,snapshot,value=input,attestation=review,business=owner)=>prepare(key,snapshot,value,attestation,business)+`select public.confirm_fulfillment_buyer_portal_settings('${business}',${q(value)},${q(snapshot)},${q(attestation)},'${key}');`;
 const read=(key,business=owner)=>`select public.read_fulfillment_buyer_portal_settings('${business}','${key}');`;
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by tenant_id) from public.bulk_buyer_portals x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_audit x),(select jsonb_agg(to_jsonb(x) order by actor_user_id,request_id) from public.fulfillment_access_request_receipts x),
  (select jsonb_agg(to_jsonb(x) order by id) from app_private.buyer_portal_settings_events x),(select jsonb_agg(to_jsonb(x) order by kind,subject_key) from app_private.buyer_setup_context_versions x));`);
 const business=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by id) from public.tenant_members x),(select jsonb_agg(to_jsonb(x) order by account_id,user_id) from public.bulk_buyer_members x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_accounts x),(select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_catalog x),
  (select jsonb_agg(to_jsonb(x) order by tenant_id) from app_private.organization_pricing_settings x),(select jsonb_agg(to_jsonb(x) order by id) from public.batches x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_balances x),(select count(*) from public.orders),(select count(*) from public.order_inventory_reservations),(select count(*) from public.payment_transactions));`);
 const schemas=loadProduction('lib/customer-portal/portal-settings-contracts.ts'),before=await state(),untouched=await business(),initial=await context();eq(await state(),before);ok(schemas.BuyerPortalSettingsContextSchema.safeParse(initial).success);eq(initial.owner_tenant_id,owner);eq(initial.reviewing_actor_id,actor);
 for(const role of ['anon','authenticated','service_role']){
  for(const signature of ['read_fulfillment_buyer_portal_settings_context(uuid)','confirm_fulfillment_buyer_portal_settings(uuid,jsonb,jsonb,jsonb,uuid)','read_fulfillment_buyer_portal_settings(uuid,uuid)'])eq(await scalar(`select has_function_privilege('${role}','public.${signature}','EXECUTE');`),role==='authenticated'?'true':'false');
  for(const privilege of ['SELECT','INSERT','UPDATE','DELETE'])eq(await scalar(`select has_table_privilege('${role}','app_private.buyer_portal_settings_events','${privilege}');`),'false');
  for(const signature of ['buyer_portal_settings_context(uuid)','valid_buyer_portal_settings_input(jsonb)','valid_buyer_portal_settings_review(jsonb)','check_buyer_portal_settings_binding()','protect_buyer_portal_settings_proof()'])eq(await scalar(`select has_function_privilege('${role}','app_private.${signature}','EXECUTE');`),'false');
 }
 await deny(identity(buyer)+contextSql(),/42501/);await deny(identity(buyer)+save(randomUUID(),initial),/42501/);await deny(identity(buyer)+read(randomUUID()),/42501/);
 for(const patch of [{enabled:'false'},{enabled:null},{slug:'UPPER'},{slug:'bad/url'},{name:' bad '},{name:'bad\nname'},{tenant_id:owner},{grant_members:true}]){await deny(identity()+save(randomUUID(),initial,{...input,...patch}),/22023/);eq(await state(),before);}
 for(const attestation of [null,{}, {...review,identity_checked:false},{...review,availability_checked:'true'},{...review,reference:' bad '},{...review,extra:true}]){await deny(identity()+save(randomUUID(),initial,input,attestation),/22023/);eq(await state(),before);}
 for(const snapshot of [{...initial,extra:true},{...initial,reviewing_actor_id:buyer},{...initial,portal_version:'999'},{...initial,pricing:null}]){await deny(identity()+save(randomUUID(),snapshot),/40001/);eq(await state(),before);}
 await deny(identity()+save(randomUUID(),initial,{slug:initial.portal.slug,name:initial.portal.name,enabled:initial.portal.enabled}),/22023: buyer_portal_no_change/);eq(await state(),before);
 for(const update of [`update public.bulk_buyer_portals set name=name where tenant_id='${owner}'`,`update app_private.organization_pricing_settings set mode=mode where tenant_id='${owner}'`,`update public.tenants set name=name where id='${owner}'`]){
  const old=await context();await adapter.exec(update);const frozen=await state();await deny(identity()+save(randomUUID(),old),/40001/);eq(await state(),frozen);ok(JSON.stringify(await context())!==JSON.stringify(old));
 }
 for(const held of [`select id from public.tenants where id='${owner}' for update`,`select tenant_id from public.bulk_buyer_portals where tenant_id='${owner}' for update`,
  `select tenant_id from app_private.organization_pricing_settings where tenant_id='${owner}' for update`,`select version from app_private.buyer_setup_context_versions where kind='bulk_buyer_portals' and subject_key='${owner}' for update`]){
  const frozen=await state(),snap=await context();await adapter.withHeldSql(held,async()=>{await deny(identity()+contextSql(),/40001/);await deny(identity()+save(randomUUID(),snap),/40001/);});eq(await state(),frozen);
 }
 const current=await context(),key=randomUUID(),saved=parse(await adapter.exec(identity()+save(key,current)));ok(schemas.BuyerPortalSettingsResultSchema.safeParse(saved).success);deep(saved.after_image,{tenant_id:owner,...input});eq(saved.portal_version_after,(BigInt(current.portal_version)+1n).toString());eq(await business(),untouched);
 const proof=parse(await adapter.exec(identity()+read(key)));ok(schemas.BuyerPortalSettingsLookupSchema.safeParse(proof).success);deep(proof.event.result,saved);
 const committed=await state(),replay=parse(await adapter.exec(identity()+save(key,current)));eq(replay.replayed,true);eq(replay.settings_event_id,saved.settings_event_id);eq(await state(),committed);
 await deny(identity()+save(key,current,{...input,name:'Different payload'}),/23505/);eq(await state(),committed);
 await adapter.exec(`update public.bulk_buyer_portals set name='Later current portal',enabled=true where tenant_id='${owner}';`);
 const later=await state();deep(parse(await adapter.exec(identity()+read(key))).event.result,saved);eq(parse(await adapter.exec(identity()+save(key,current))).replayed,true);eq(await state(),later,'Historical replay never reapplies old settings.');eq(parse(await adapter.exec(identity(peer)+read(key))).event,null);
 for(const command of [`update app_private.buyer_portal_settings_events set result=result where id='${saved.settings_event_id}'`,`delete from app_private.buyer_portal_settings_events where id='${saved.settings_event_id}'`,
  `update public.bulk_buyer_audit set action=action where id='${saved.audit_id}'`,`delete from public.bulk_buyer_audit where id='${saved.audit_id}'`,
  `update public.fulfillment_access_request_receipts set result=result where actor_user_id='${actor}' and request_id='${key}'`,`delete from public.fulfillment_access_request_receipts where actor_user_id='${actor}' and request_id='${key}'`])await deny(command,/42501: fulfillment_immutable_record/);
 // Deliberate trigger changes must roll back the actual stored row and history.
 await adapter.exec(`create function public.synthetic_portal_after_change() returns trigger language plpgsql as $$begin new.name:='Unexpected stored name';return new;end$$;
  create trigger synthetic_portal_after_change before update on public.bulk_buyer_portals for each row execute function public.synthetic_portal_after_change();`);
 let snap=await context(),frozen=await state();await deny(identity()+save(randomUUID(),snap),/23514: buyer_portal_after_image_mismatch/);eq(await state(),frozen);
 await adapter.exec('drop trigger synthetic_portal_after_change on public.bulk_buyer_portals;drop function public.synthetic_portal_after_change();');
 await adapter.exec(`create function public.synthetic_portal_receipt_failure() returns trigger language plpgsql as $$begin if new.action='reviewed_buyer_portal_settings' then raise exception 'synthetic_portal_late_failure' using errcode='23514';end if;return new;end$$;
  create trigger synthetic_portal_receipt_failure before insert on public.fulfillment_access_request_receipts for each row execute function public.synthetic_portal_receipt_failure();`);
 snap=await context();frozen=await state();await deny(identity()+save(randomUUID(),snap),/23514: synthetic_portal_late_failure/);eq(await state(),frozen);
 await adapter.exec('drop trigger synthetic_portal_receipt_failure on public.fulfillment_access_request_receipts;drop function public.synthetic_portal_receipt_failure();');
 await adapter.exec(`create function public.synthetic_portal_binding_failure() returns trigger language plpgsql as $$begin new.result:=jsonb_set(new.result,'{payment_changed}','true');return new;end$$;
  create trigger synthetic_portal_binding_failure before insert on app_private.buyer_portal_settings_events for each row execute function public.synthetic_portal_binding_failure();`);
 snap=await context();frozen=await state();await deny(identity()+save(randomUUID(),snap),/23514: buyer_portal_settings_binding_required/);eq(await state(),frozen);
 await adapter.exec('drop trigger synthetic_portal_binding_failure on app_private.buyer_portal_settings_events;drop function public.synthetic_portal_binding_failure();');
 // Real concurrent same-key calls, not a sleep-based assumed overlap.
 snap=await context();const same=randomUUID(),parallel=await Promise.all([adapter.spawnSql(identity()+save(same,snap)).done,adapter.spawnSql(identity()+save(same,snap)).done]);
 for(const r of parallel)eq(r.status,0,r.stderr);const both=parallel.map(r=>parse(r.stdout));eq(both[0].settings_event_id,both[1].settings_event_id);eq(both.filter(r=>r.replayed).length,1);eq(await scalar(`select count(*) from app_private.buyer_portal_settings_events where actor_user_id='${actor}' and request_id='${same}';`),'1');eq(await business(),untouched);
 // A competing fresh key cannot mutate through an uncommitted reviewed save.
 snap=await context();const winning=randomUUID(),competing=randomUUID(),changed={...input,name:'Fictional next reviewed portal'};
 await adapter.withCommittedSql(identity()+save(winning,snap,changed),async()=>{await deny(identity()+save(competing,snap,changed),/40001/);});
 eq(await scalar(`select count(*) from app_private.buyer_portal_settings_events where request_id='${competing}';`),'0');
 // Observe the real advisory waiter, revoke authority, then release the key.
 for(const replayKey of [null,winning]){
  const operation=replayKey??randomUUID(),snapshot=replayKey?snap:await context(),value=replayKey?changed:input,beforeAuthority=await state();let pending;
  await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${operation}',0))`,async()=>{
   pending=adapter.spawnSql(identity()+save(operation,snapshot,value));let waiting=false;for(let n=0;n<200;n++){waiting=await scalar(`select exists(select 1 from pg_locks where locktype='advisory' and not granted and database=(select oid from pg_database where datname=current_database()));`)==='true';if(waiting)break;await delay(20);}ok(waiting,'Observe actual request-key waiting.');
   await adapter.exec(`update public.tenant_members set status='disabled' where tenant_id='${owner}' and user_id='${actor}';`);
  });const denied=await pending.done;eq(denied.status,1,denied.stdout);assert.match(denied.stderr,/42501/);checks++;
  await adapter.exec(`update public.tenant_members set status='active' where tenant_id='${owner}' and user_id='${actor}';`);
  eq(await state(),beforeAuthority,'Committed revocation after key waiting permits no portal or evidence writes.');
 }
 // New disabled portal does not invent pricing; enabling requires an existing approval.
 const freshOwner=randomUUID();await adapter.exec(`insert into public.tenants(id,name,slug,support_email,status) values('${freshOwner}','Fictional new portal business','fresh-${freshOwner}','new-portal@example.test','active');insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values('${freshOwner}','${actor}','admin','active','tenant');`);
 const empty=await context(freshOwner);eq(empty.portal,null);eq(empty.pricing,null);eq(empty.portal_version,'0');ok(schemas.BuyerPortalSettingsContextSchema.safeParse(empty).success);
 const newInput={slug:'fresh-'+randomUUID(),name:'Fictional initially disabled portal',enabled:false};
 await deny(identity()+save(randomUUID(),empty,{...newInput,enabled:true},review,freshOwner),/23514: buyer_portal_approved_pricing_required/);
 const created=parse(await adapter.exec(identity()+save(randomUUID(),empty,newInput,review,freshOwner)));ok(schemas.BuyerPortalSettingsResultSchema.safeParse(created).success);eq(created.portal_version_after,'1');eq(await scalar(`select count(*) from app_private.organization_pricing_settings where tenant_id='${freshOwner}';`),'0');
 await adapter.exec(`update public.bulk_buyer_portals set enabled=true where tenant_id='${freshOwner}';`);const unpricedEnabled=await context(freshOwner);
 const closed=parse(await adapter.exec(identity()+save(randomUUID(),unpricedEnabled,newInput,review,freshOwner)));eq(closed.after_image.enabled,false);eq(await scalar(`select count(*) from app_private.organization_pricing_settings where tenant_id='${freshOwner}';`),'0');
 const old=await context(freshOwner);await adapter.exec(`delete from public.bulk_buyer_portals where tenant_id='${freshOwner}';`);const absent=await context(freshOwner);eq(absent.portal,null);eq(absent.portal_version,(BigInt(old.portal_version)+1n).toString());
 await deny(identity()+save(randomUUID(),old,{...newInput,name:'Changed'},review,freshOwner),/40001/);parse(await adapter.exec(identity()+save(randomUUID(),absent,newInput,review,freshOwner)));
 const beforeCollision=await state(),collisionContext=await context(freshOwner);await deny(identity()+save(randomUUID(),collisionContext,{...newInput,slug:input.slug},review,freshOwner),/23505/);eq(await state(),beforeCollision);eq(parse(await adapter.exec(identity()+read(key,freshOwner))).event,null,'Even the same actor cannot read original evidence through another business.');
 await adapter.exec(`update app_private.buyer_setup_context_versions set version=9007199254740993 where kind='bulk_buyer_portals' and subject_key='${freshOwner}';`);
 const big=await context(freshOwner),bigSaved=parse(await adapter.exec(identity()+save(randomUUID(),big,{...newInput,name:'Exact bigint saved'},review,freshOwner)));eq(bigSaved.portal_version_after,'9007199254740994');ok(schemas.BuyerPortalSettingsResultSchema.safeParse(bigSaved).success);
 await adapter.exec(`update app_private.buyer_setup_context_versions set version=9223372036854775807 where kind='bulk_buyer_portals' and subject_key='${freshOwner}';`);
 const exhausted=await context(freshOwner),beforeExhausted=await state();await deny(identity()+save(randomUUID(),exhausted,newInput,review,freshOwner),/22003/);eq(await state(),beforeExhausted);
 // Actual production action -> real SQL result -> own immutable follow-up.
 const bridgeContext=await context(),bridgeKey=randomUUID(),bridgeInput={...input,name:'Fictional production action bridge'},bridgeBusiness=await business();let proofMissing=true;const refresh=[],calls=[];
 await adapter.exec(identity()+prepare(bridgeKey,bridgeContext,bridgeInput));
 const api=loadProduction('app/(fulfillment)/fulfillment/buyers/portal/actions.ts',{'next/cache':{revalidatePath:p=>refresh.push(p)},'@/lib/customer-portal/access-approval':{getCustomerApprovalSession:async()=>({user:{id:actor},client:{rpc:async(name,args)=>{
  calls.push(name);if(name==='read_fulfillment_buyer_portal_settings'&&proofMissing)return{data:null,error:null};
  try{return{data:parse(await adapter.exec(identity()+(name==='confirm_fulfillment_buyer_portal_settings'?`select public.confirm_fulfillment_buyer_portal_settings('${args.p_owner}',${q(args.p_input)},${q(args.p_context)},${q(args.p_review)},'${args.p_request}');`:read(args.p_request,args.p_owner)))),error:null};}catch{return{data:null,error:{code:'XX000'}};}
 }}})}});
 const form=new FormData();for(const[k,v]of Object.entries({ownerTenantId:owner,requestId:bridgeKey,input:JSON.stringify(bridgeInput),context:JSON.stringify(bridgeContext),reference:review.reference,identityChecked:'yes',availabilityChecked:'yes',reviewed:'yes'}))form.set(k,v);
 const uncertain=await api.confirmBuyerPortalSettingsAction({},form);eq(uncertain.uncertain,true);eq(refresh.length,0);eq(await scalar(`select count(*) from app_private.buyer_portal_settings_events where actor_user_id='${actor}' and request_id='${bridgeKey}';`),'1');
 proofMissing=false;const recovered=await api.confirmBuyerPortalSettingsAction(uncertain,form);eq(recovered.saved?.replayed,true);deep(recovered.saved?.after_image,{tenant_id:owner,...bridgeInput});deep(refresh,['/fulfillment/buyers','/order']);deep(calls,['confirm_fulfillment_buyer_portal_settings','read_fulfillment_buyer_portal_settings','confirm_fulfillment_buyer_portal_settings','read_fulfillment_buyer_portal_settings']);
 eq(await business(),bridgeBusiness,'Real production action and recovery change no access, accounts, prices, stock or payment.');
 console.log(`Reviewed buyer portal settings: ${checks} real context/absent-row/ABA/ACL/atomic-after-image/immutable/rollback/replay/concurrency/revocation/application assertions passed.`);return checks;
}
