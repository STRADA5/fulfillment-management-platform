import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
export async function runReviewedBuyerSetupContracts(adapter,here){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000003',peer=randomUUID(),store='cb400000-0000-4000-8000-000000000001',warehouse='cb400000-0000-4000-8000-000000000002',provider='cb900000-0000-4000-8000-000000000001';
 await adapter.exec(`update public.tenants set status='active' where id='${owner}' or id=(select operator_tenant_id from public.fulfillment_provider_accounts where id='${provider}');
  update public.fulfillment_provider_accounts set status='active' where id='${provider}';
  update public.fulfillment_provider_services set status='enabled' where provider_id='${provider}' and service_key='fulfillment';
  insert into auth.users(id,email,email_confirmed_at) values('${peer}','peer-setup@example.test',now());insert into public.profiles(id,email) values('${peer}','peer-setup@example.test');
  insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values('${owner}','${peer}','admin','active','tenant');`);
 const identity=(who=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${who}","role":"authenticated"}';`;
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=text=>JSON.parse(text.split('\n').find(v=>v.startsWith('{'))),q=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`;
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;},deny=async(sql,re)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,re);checks++;};
 const input={name:'Fictional reviewed setup',email:'reviewed-setup@example.test',line1:'9 Fictional Street',line2:'',city:'Reno',region:'NV',postal_code:'89501',shipping_cents:1234,tax_basis_points:725,pricing_tier:'tier_2',fulfillment_location_id:store};
 const review={reference:'Fictional address terms source review',address_checked:true,terms_checked:true,source_checked:true};
 const contextSql=location=>`select public.read_fulfillment_buyer_account_setup_context('${owner}','${location}');`,context=async(location=store)=>parse(await adapter.exec(identity()+contextSql(location)));
 const register=(key,snapshot,value=input,attestation=review)=>`select public.register_fulfillment_buyer_setup_intent('${owner}',${q(value)},${q(snapshot)},${q(attestation)},'${key}');`;
 const save=(key,snapshot,value=input,attestation=review)=>`do $setup_register$ begin perform public.register_fulfillment_buyer_setup_intent('${owner}',${q(value)},${q(snapshot)},${q(attestation)},'${key}');end $setup_register$;select public.confirm_fulfillment_buyer_account_setup('${owner}',${q(value)},${q(snapshot)},${q(attestation)},'${key}');`,read=key=>`select public.read_fulfillment_buyer_account_setup('${owner}','${key}');`;
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_accounts x),(select jsonb_agg(to_jsonb(x) order by id) from public.customers x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.customer_addresses x),(select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_audit x),
  (select jsonb_agg(to_jsonb(x) order by actor_user_id,request_id) from public.fulfillment_access_request_receipts x),(select jsonb_agg(to_jsonb(x) order by id) from app_private.buyer_account_setup_events x));`);
 const business=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by id) from public.tenant_members x),(select jsonb_agg(to_jsonb(x) order by account_id,user_id) from public.bulk_buyer_members x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.bulk_buyer_catalog x),(select jsonb_agg(to_jsonb(x) order by tenant_id) from app_private.organization_pricing_settings x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.batches x),(select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_stock_balances x),
  (select count(*) from public.orders),(select count(*) from public.order_inventory_reservations),(select count(*) from public.payment_transactions));`);
 const configuration=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(x) order by tenant_id) from public.bulk_buyer_portals x),
  (select jsonb_agg(to_jsonb(x) order by tenant_id) from app_private.organization_pricing_settings x),(select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_locations x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_provider_accounts x),(select jsonb_agg(to_jsonb(x) order by provider_id,service_key) from public.fulfillment_provider_services x),
  (select jsonb_agg(to_jsonb(x) order by id) from public.fulfillment_client_relationships x),(select jsonb_agg(to_jsonb(x) order by relationship_id,service_key) from public.fulfillment_client_services x),
  (select jsonb_agg(to_jsonb(x) order by kind,subject_key) from app_private.buyer_setup_context_versions x))::text;`);
 const withCreatedAccountGeneration=async(before,accountId)=>{
  const expected=`'${before.replaceAll("'","''")}'::jsonb`;
  ok(await scalar(`select not exists(select 1 from jsonb_array_elements(${expected}->7) v where v->>'kind'='bulk_buyer_accounts' and v->'subject_key'=${q(accountId)});`)==='true','The newly created account has no earlier generation record.');
  // Account creation is one INSERT plus the existing source assignment UPDATE.
  // Keep every prior configuration/generation row exact; do not filter out the
  // new tracked kind or derive its expected value from the observed result.
  // Compose the expected JSON in PostgreSQL, not JSON.parse/Number: the old
  // pricing-generation cases intentionally include values above 2^53.
  return scalar(`select jsonb_set(${expected},'{7}',(select jsonb_agg(v order by v->>'kind',v->>'subject_key') from jsonb_array_elements(
   (${expected}->7)||jsonb_build_array(jsonb_build_object('kind','bulk_buyer_accounts','subject_key',${q(accountId)},'version',2))) v))::text;`);
 };
 const base=await business(),before=await state(),initial=await context();eq(await state(),before);eq(initial.owner_tenant_id,owner);eq(initial.reviewing_actor_id,actor);eq(initial.pricing.mode,'organization_tier');eq(initial.source.id,store);eq(initial.source.provider_id,null);
 const contracts=loadProduction('lib/customer-portal/account-setup-contracts.ts');ok(contracts.BuyerSetupContextSchema.safeParse(initial).success);
 const warehouseContext=await context(warehouse);ok(contracts.BuyerSetupContextSchema.safeParse(warehouseContext).success);eq(warehouseContext.source.provider_id,provider);
 for(const role of ['anon','authenticated','service_role']){
  for(const signature of ['read_fulfillment_buyer_account_setup_context(uuid,uuid)','confirm_fulfillment_buyer_account_setup(uuid,jsonb,jsonb,jsonb,uuid)','read_fulfillment_buyer_account_setup(uuid,uuid)'])eq(await scalar(`select has_function_privilege('${role}','public.${signature}','EXECUTE');`),role==='authenticated'?'true':'false');
  for(const table of ['buyer_setup_context_versions','buyer_account_setup_events'])for(const privilege of ['SELECT','INSERT','UPDATE','DELETE'])eq(await scalar(`select has_table_privilege('${role}','app_private.${table}','${privilege}');`),'false');
 }
 await deny(identity(buyer)+contextSql(store),/42501/);await deny(identity(buyer)+read(randomUUID()),/42501/);
 for(const patch of [{actor_user_id:actor},{id:randomUUID()},{shipping_cents:'1234'},{shipping_cents:1.1},{tax_basis_points:10001},{pricing_tier:null},{email:'UPPER@example.test'},{line1:'bad\naddress'},{name:' extra '}]){await deny(identity()+save(randomUUID(),initial,{...input,...patch}),/22023/);eq(await state(),before);}
 for(const r of [null,{}, {...review,address_checked:false},{...review,terms_checked:'true'},{...review,reference:'  not reviewed '},{...review,grant_staff:true}]){await deny(identity()+save(randomUUID(),initial,input,r),/22023/);eq(await state(),before);}
 for(const snapshot of [{...initial,reviewing_actor_id:buyer},{...initial,extra:true},{...initial,pricing:{...initial.pricing,version:'999'}},{...initial,source:{...initial.source,id:warehouse}}]){await deny(identity()+save(randomUUID(),snapshot),/40001/);eq(await state(),before);}
 await deny(identity()+save(randomUUID(),initial,{...input,pricing_tier:'standard'}),/23514/);eq(await state(),before);
 // Same-value and ABA updates must invalidate an already-reviewed context.
 await adapter.exec(`update public.bulk_buyer_portals set name=name where tenant_id='${owner}';`);const afterAba=await state();await deny(identity()+save(randomUUID(),initial),/40001/);eq(await state(),afterAba);
 const fresh=await context();ok(fresh.portal.version!==initial.portal.version);
 // Every selected custody/pricing dependency has an ABA generation, including
 // service rows whose existing version is not changed by a same-value write.
 for(const update of [`update app_private.organization_pricing_settings set mode=mode where tenant_id='${owner}'`,
  `update public.tenants set name=name where id='${owner}'`,
  `update public.fulfillment_locations set name=name where id='${warehouse}'`,
  `update public.fulfillment_provider_accounts set status=status where id='${provider}'`,
  `update public.fulfillment_provider_services set status=status where provider_id='${provider}' and service_key='fulfillment'`,
  `update public.tenants set name=name where id=(select operator_tenant_id from public.fulfillment_provider_accounts where id='${provider}')`,
  `update public.fulfillment_client_relationships set status=status where provider_id='${provider}' and client_tenant_id='${owner}'`,
  `update public.fulfillment_client_services set status=status where relationship_id=(select id from public.fulfillment_client_relationships where provider_id='${provider}' and client_tenant_id='${owner}') and service_key='fulfillment'`]){
  const old=await context(warehouse),untouched=await state();await adapter.exec(update);const newer=await context(warehouse);ok(JSON.stringify(old)!==JSON.stringify(newer));
  await deny(identity()+save(randomUUID(),old,{...input,fulfillment_location_id:warehouse}),/40001/);eq(await state(),untouched);
 }
 const current=await context();
 for(const held of [`select id from public.fulfillment_locations where id='${store}' for update`,`select tenant_id from app_private.organization_pricing_settings where tenant_id='${owner}' for update`,
  `select tenant_id from public.bulk_buyer_portals where tenant_id='${owner}' for update`,`select version from app_private.buyer_setup_context_versions where kind='fulfillment_locations' and subject_key='${store}' for update`]){
  await adapter.withHeldSql(held,async()=>{await deny(identity()+contextSql(store),/40001/);await deny(identity()+save(randomUUID(),current),/40001/);});eq(await state(),afterAba);
 }
 const failKey=randomUUID();await adapter.exec(`create function public.synthetic_fail_setup_receipt() returns trigger language plpgsql as $$begin if new.request_id='${failKey}'::uuid then raise exception 'synthetic_setup_late_failure';end if;return new;end$$;
  create trigger synthetic_fail_setup_receipt before insert on public.fulfillment_access_request_receipts for each row execute function public.synthetic_fail_setup_receipt();`);
 await deny(identity()+save(failKey,current),/synthetic_setup_late_failure/);eq(await state(),afterAba);await adapter.exec('drop trigger synthetic_fail_setup_receipt on public.fulfillment_access_request_receipts;drop function public.synthetic_fail_setup_receipt();');
 // A database-side address change must not be hidden by an input echo.
 await adapter.exec(`create function public.synthetic_change_setup_address() returns trigger language plpgsql as $$begin new.line1:='Different stored address';return new;end$$;
  create trigger synthetic_change_setup_address before insert on public.customer_addresses for each row execute function public.synthetic_change_setup_address();`);
 await deny(identity()+save(randomUUID(),current),/23514.*buyer_setup_binding_required/);eq(await state(),afterAba);await adapter.exec('drop trigger synthetic_change_setup_address on public.customer_addresses;drop function public.synthetic_change_setup_address();');
 // Actual commit-time binding, not a rollback-only rehearsal.
 await adapter.exec(`create function public.synthetic_corrupt_setup_event() returns trigger language plpgsql as $$begin new.after_image:=jsonb_set(new.after_image,'{name}','"Different unapproved name"');return new;end$$;
  create trigger synthetic_corrupt_setup_event before insert on app_private.buyer_account_setup_events for each row execute function public.synthetic_corrupt_setup_event();`);
 await deny(identity()+save(randomUUID(),current),/23514.*buyer_setup_binding_required/);eq(await state(),afterAba);await adapter.exec('drop trigger synthetic_corrupt_setup_event on app_private.buyer_account_setup_events;drop function public.synthetic_corrupt_setup_event();');
 const key=randomUUID();await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key}',0));`,async()=>{await deny(identity()+read(key),/40001/);});
 const saveConfiguration=await configuration(),pair=await Promise.all([adapter.spawnSql(identity()+save(key,current)).done,adapter.spawnSql(identity()+save(key,current)).done]);for(const r of pair)eq(r.status,0,r.stderr);
 const results=pair.map(r=>parse(r.stdout)),result=results.find(r=>!r.replayed);eq(results.filter(r=>r.replayed).length,1);ok(result);eq(await configuration(),await withCreatedAccountGeneration(saveConfiguration,result.account_id));ok(contracts.BuyerSetupResultSchema.safeParse(result).success);deep(result.input,input);deep(result.context,current);deep(result.review,review);eq(result.after_image.address.line2,null);eq(result.after_image.shipping_cents,1234);eq(result.after_image.tax_basis_points,725);eq(result.after_image.pricing_tier,'tier_2');eq(result.after_image.fulfillment_location_id,store);
 eq(await business(),base);
 const savedState=await state(),proof=parse(await adapter.exec(identity()+read(key)));ok(contracts.BuyerSetupLookupSchema.safeParse(proof).success);deep(proof.event.result,result);eq(await state(),savedState);eq(parse(await adapter.exec(identity(peer)+read(key))).event,null);
 for(const sql of [`update app_private.buyer_account_setup_events set input='{}' where id='${result.setup_event_id}'`,`delete from public.bulk_buyer_audit where id='${result.audit_id}'`,`update public.fulfillment_access_request_receipts set result='{}' where actor_user_id='${actor}' and request_id='${key}'`]){await deny(sql,/42501/);eq(await state(),savedState);}
 await deny(identity()+save(key,current,{...input,shipping_cents:0}),/23505/);eq(await state(),savedState);
 await adapter.exec(`update public.bulk_buyer_accounts set shipping_cents=999 where id='${result.account_id}';update public.bulk_buyer_portals set enabled=false where tenant_id='${owner}';`);
 const changed=await state();deep(parse(await adapter.exec(identity()+save(key,current))),{...result,replayed:true});eq(await state(),changed);deep(parse(await adapter.exec(identity()+read(key))).event.result,result);
 // Revocation after an observed advisory wait protects fresh keys and replay.
 for(const request of [randomUUID(),key]){
  const snap=request===key?current:await context(),marker='reviewed_setup_wait_'+randomUUID().replaceAll('-','');let pending;const untouched=await state();
  await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${request}',0));`,async()=>{
   pending=adapter.spawnSql(`/*${marker}*/`+identity()+save(request,snap));let waiting=false;
   for(let i=0;i<200;i++){if(await scalar(`select exists(select 1 from pg_stat_activity where query like '/*${marker}*/%' and wait_event_type='Lock' and wait_event='advisory');`)==='true'){waiting=true;break;}await delay(10);}ok(waiting);
   await adapter.exec(`update public.tenant_members set status='disabled' where tenant_id='${owner}' and user_id='${actor}';`);
  });
  const out=await pending.done;eq(out.status,1);assert.match(out.stderr,/42501/);checks++;eq(await state(),untouched);await deny(identity()+read(key),/42501/);
  await adapter.exec(`update public.tenant_members set status='active' where tenant_id='${owner}' and user_id='${actor}';`);
 }
 // Standard is an explicit approved business mode, never a tier fallback.
 await adapter.exec(`update app_private.organization_pricing_settings set mode='standard' where tenant_id='${owner}';`);const standard=await context(),standardBefore=await state();
 await deny(identity()+save(randomUUID(),standard),/23514/);eq(await state(),standardBefore);
 const standardConfiguration=await configuration(),standardSaved=parse(await adapter.exec(identity()+save(randomUUID(),standard,{...input,pricing_tier:'standard'})));eq(standardSaved.after_image.pricing_tier,null);ok(contracts.BuyerSetupResultSchema.safeParse(standardSaved).success);eq(await configuration(),await withCreatedAccountGeneration(standardConfiguration,standardSaved.account_id));
 await adapter.exec(`update app_private.organization_pricing_settings set mode='organization_tier' where tenant_id='${owner}';
  update app_private.buyer_setup_context_versions set version=9007199254740993 where kind='organization_pricing_settings' and subject_key='${owner}';`);
 const exact=await context();eq(exact.pricing.version,'9007199254740993');ok(contracts.BuyerSetupContextSchema.safeParse(exact).success);
 const calls=[],invalidations=[],client={rpc:async(name,args)=>{calls.push(name);const sql=name==='confirm_fulfillment_buyer_account_setup'?save(args.p_request,args.p_context,args.p_input,args.p_review):name==='read_fulfillment_buyer_account_setup'?read(args.p_request):null;if(!sql)throw Error('Unexpected setup RPC');return{data:parse(await adapter.exec(identity()+sql)),error:null};}};
 const actions=loadProduction('app/(fulfillment)/fulfillment/buyers/setup/actions.ts',{'@/lib/customer-portal/access-approval':{getCustomerApprovalSession:async()=>({client,user:{id:actor}})},'next/cache':{revalidatePath:p=>invalidations.push(p)}});
 const form=new FormData();for(const[k,v]of Object.entries({ownerTenantId:owner,requestId:randomUUID(),input:JSON.stringify(input),context:JSON.stringify(exact),reference:review.reference,addressChecked:'yes',termsChecked:'yes',sourceChecked:'yes',reviewed:'yes'}))form.set(k,v);
 await adapter.exec(identity()+register(form.get('requestId'),exact));
 const actionConfiguration=await configuration(),outcome=await actions.confirmBuyerAccountSetupAction({},form);ok(outcome.saved,JSON.stringify(outcome));eq(outcome.saved.context.pricing.version,'9007199254740993');deep(calls,['confirm_fulfillment_buyer_account_setup','read_fulfillment_buyer_account_setup']);deep(invalidations,['/fulfillment/buyers','/order']);eq(await configuration(),await withCreatedAccountGeneration(actionConfiguration,outcome.saved.account_id));
 const sourceSnapshot=await context(warehouse),sourceKey=randomUUID(),sourceMarker='reviewed_source_wait_'+randomUUID().replaceAll('-',''),beforeSource=await state();let sourcePending;
 await adapter.withHeldSql(`select pg_advisory_xact_lock(hashtextextended('${actor}:${sourceKey}',0));`,async()=>{
  sourcePending=adapter.spawnSql(`/*${sourceMarker}*/`+identity()+save(sourceKey,sourceSnapshot,{...input,fulfillment_location_id:warehouse}));let waiting=false;
  for(let i=0;i<200;i++){if(await scalar(`select exists(select 1 from pg_stat_activity where query like '/*${sourceMarker}*/%' and wait_event_type='Lock' and wait_event='advisory');`)==='true'){waiting=true;break;}await delay(10);}ok(waiting);
  await adapter.exec(`update public.fulfillment_provider_services set status='disabled' where provider_id='${provider}' and service_key='fulfillment';`);
 });
 const sourceDenied=await sourcePending.done;eq(sourceDenied.status,1);assert.match(sourceDenied.stderr,/23514|42501/);checks++;eq(await state(),beforeSource);
 await adapter.exec(`update public.fulfillment_provider_services set status='enabled' where provider_id='${provider}' and service_key='fulfillment';`);
 const approvedWarehouse=await context(warehouse),warehouseConfiguration=await configuration(),warehouseSaved=parse(await adapter.exec(identity()+save(randomUUID(),approvedWarehouse,{...input,fulfillment_location_id:warehouse})));
 ok(contracts.BuyerSetupResultSchema.safeParse(warehouseSaved).success);eq(warehouseSaved.after_image.fulfillment_location_id,warehouse);eq(warehouseSaved.context.source.provider_id,provider);eq(await configuration(),await withCreatedAccountGeneration(warehouseConfiguration,warehouseSaved.account_id));
 // Pricing mode was explicitly restored above; its approval and every other
 // existing business/stock/membership/money field must remain unchanged.
 eq(await business(),base);
 console.log(`Reviewed buyer account setup: ${checks} actual context/ABA/ACL/explicit-pricing/atomic-after-image/receipt/rollback/replay/authority/application assertions passed.`);return checks;
}
