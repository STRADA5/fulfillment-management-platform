import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';

// Continues only the native runner's disposable buyer-review clone after its
// real source/quality/parent/pricing checks. No external target is accepted.
export async function runBuyerCatalogConfirmationContracts(adapter){
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',outsider='cb100000-0000-4000-8000-000000000003';
 const identity=(user=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const quote=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`,parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},ok=(...a)=>{assert.ok(...a);checks++;},deep=(...a)=>{assert.deepEqual(...a);checks++;};
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`);
 const pack=async size=>parse(await adapter.exec(`select jsonb_build_object('variant_id',p.variant_id,'batch_id',r.batch_id) from app_private.fulfillment_variant_packs p
  join app_private.fulfillment_product_families f on f.product_id=p.product_id join app_private.fulfillment_package_receipts r on r.variant_id=p.variant_id
  where f.tenant_id='${owner}' and f.family_code='CATREVIEW' and p.units_per_pack=${size} and r.receiving_reference='CATALOG-${size}';`));
 const six=await pack(6),single=await pack(1),ten=await pack(10),twelve=await pack(12);
 const read=async p=>parse(await adapter.exec(`${identity()}select public.read_fulfillment_buyer_catalog_review('${owner}','${account}','${p.variant_id}','${p.batch_id}');`));
 const review={reference:'SYNTHETIC-CONFIRMATION',notes:'Exact fictional account, source, pack, lot and supplied package terms',account_source_checked:true,pack_lot_checked:true,prices_checked:true};
 const tierTerms={unit_price_cents:613,minimum_quantity:5,quantity_increment:5,maximum_quantity:25,price_tiers:[]};
 const terms={unit_price_cents:105,minimum_quantity:2,quantity_increment:2,maximum_quantity:6,price_tiers:[{minimum_quantity:3,unit_price_cents:100},{minimum_quantity:5,unit_price_cents:90}]};
 const call=(p,s,t,key=randomUUID(),r=review)=>`select public.confirm_fulfillment_buyer_catalog('${owner}','${account}','${p.variant_id}','${p.batch_id}',${quote(s)},${quote(t)},${quote(r)},'${key}');`;
 const history=async event=>parse(await adapter.exec(`${identity()}select public.read_fulfillment_buyer_catalog_event('${owner}','${event}');`));
 const stock=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select jsonb_agg(to_jsonb(s) order by id) from public.fulfillment_stock_balances s),
  (select count(*) from public.fulfillment_stock_ledger),(select count(*) from public.order_inventory_reservations),(select count(*) from public.orders),
  (select count(*) from public.payment_transactions),(select jsonb_agg(to_jsonb(a) order by id) from public.bulk_buyer_accounts a),
  (select jsonb_agg(to_jsonb(p) order by tenant_id) from app_private.organization_pricing_settings p));`);
 const writes=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(c) order by id) from public.bulk_buyer_catalog c),
  (select count(*) from public.bulk_buyer_audit),(select count(*) from app_private.fulfillment_buyer_catalog_events),(select count(*) from public.fulfillment_access_request_receipts));`);
 for(const signature of ['confirm_fulfillment_buyer_catalog(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,uuid)','read_fulfillment_buyer_catalog_event(uuid,uuid)']){
  eq(await scalar(`select has_function_privilege('authenticated','public.${signature}','EXECUTE');`),'true');
  for(const role of ['anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','public.${signature}','EXECUTE');`),'false');
 }
 eq(await scalar(`select has_table_privilege('authenticated','app_private.fulfillment_buyer_catalog_events','SELECT,INSERT,UPDATE,DELETE');`),'false');
 eq(await scalar(`select has_function_privilege('authenticated','app_private.valid_reviewed_buyer_catalog_terms(jsonb)','EXECUTE');`),'false');
 const tierSnapshot=await read(six),before=await stock(),key=randomUUID();
 for(const bad of [{...tierTerms,unit_price_cents:614},{...tierTerms,minimum_quantity:1},{...tierTerms,price_tiers:[{minimum_quantity:5,unit_price_cents:600}]}])
  await deny(`${identity()}${call(six,tierSnapshot,bad)}`,/pack_price_required/);
 const saved=parse(await adapter.exec(`${identity()}${call(six,tierSnapshot,tierTerms,key)}`));
 eq(saved.operation,'updated');eq(saved.catalog_version,2);eq(saved.catalog_saved,true);eq(saved.inventory_changed,false);eq(saved.payment_changed,false);
 eq(saved.catalog.unit_price_cents,613);eq(saved.catalog.pack_price_event_id,tierSnapshot.pricing.approved_pack_terms.price_event_id);eq(await stock(),before);
 const replay=parse(await adapter.exec(`${identity()}${call(six,tierSnapshot,tierTerms,key)}`));eq(replay.catalog_event_id,saved.catalog_event_id);eq(replay.replayed,true);
 const evidence=await history(saved.catalog_event_id);deep(evidence.result,saved);deep(evidence.snapshot,tierSnapshot);deep(evidence.terms,tierTerms);deep(evidence.review,review);
 eq(evidence.request_id,key);eq(evidence.audit_id,saved.audit_id);eq(await scalar(`select count(*) from public.bulk_buyer_audit where id='${saved.audit_id}' and action='catalog' and subject_id='${saved.catalog_id}';`),'1');
 await deny(`${identity()}${call(six,tierSnapshot,tierTerms,key,{...review,notes:'A different review'})}`,/fulfillment_request_conflict/);
 await deny(`${identity()}${call(six,tierSnapshot,tierTerms)}`,/confirmation_changed/);
 for(const user of [buyer,outsider]){await deny(`${identity(user)}${call(six,tierSnapshot,tierTerms)}`,/42501/);await deny(`${identity(user)}select public.read_fulfillment_buyer_catalog_event('${owner}','${saved.catalog_event_id}');`,/42501/);}
 for(const operation of [`update app_private.fulfillment_buyer_catalog_events set terms='{}' where id='${saved.catalog_event_id}';`,
  `delete from app_private.fulfillment_buyer_catalog_events where id='${saved.catalog_event_id}';`,
  `update public.bulk_buyer_audit set actor_id='${outsider}' where id='${saved.audit_id}';`,
  `delete from public.bulk_buyer_audit where id='${saved.audit_id}';`])await deny(operation,/immutable/);
 // Replay is historical even after a later hold; it cannot release or rewrite stock.
 await adapter.exec(`update public.batches set status='held' where id='${six.batch_id}';`);
 const held=await stock();eq(parse(await adapter.exec(`${identity()}${call(six,tierSnapshot,tierTerms,key)}`)).catalog_event_id,saved.catalog_event_id);eq(await stock(),held);
 await adapter.exec(`update public.batches set status='available' where id='${six.batch_id}';update app_private.organization_pricing_settings set mode='standard' where tenant_id='${owner}';`);
 // Standard terms are explicitly supplied, not guessed from the base amount.
 const initial=await read(single),initialKey=randomUUID(),first=parse(await adapter.exec(`${identity()}${call(single,initial,terms,initialKey)}`));
 eq(first.operation,'created');eq(first.catalog_version,1);eq(first.catalog.unit_price_cents,105);eq(initial.pack.base_price_cents,100);
 const updatedSnapshot=await read(single),newTerms={...terms,unit_price_cents:106},second=parse(await adapter.exec(`${identity()}${call(single,updatedSnapshot,newTerms)}`));
 eq(second.operation,'updated');eq(second.catalog_id,first.catalog_id);eq(second.catalog_version,2);eq((await history(first.catalog_event_id)).result.catalog.unit_price_cents,105);
 const badTerms=[{...terms,unit_price_cents:'105'},{...terms,unit_price_cents:null},{...terms,unit_price_cents:1.5},{...terms,quantity_increment:0},{...terms,maximum_quantity:1},
  {...terms,active:true},{...terms,price_tiers:null},{...terms,price_tiers:[{minimum_quantity:3,unit_price_cents:106}]},
  {...terms,price_tiers:[{minimum_quantity:3,unit_price_cents:100},{minimum_quantity:3,unit_price_cents:90}]},
  {...terms,price_tiers:[{minimum_quantity:5,unit_price_cents:90},{minimum_quantity:3,unit_price_cents:80}]},
  {...terms,price_tiers:[{minimum_quantity:3,unit_price_cents:90},{minimum_quantity:5,unit_price_cents:100}]},
  {...terms,price_tiers:[{minimum_quantity:3,unit_price_cents:100,approved:true}]},
  {...terms,minimum_quantity:2,quantity_increment:4,maximum_quantity:5,price_tiers:[{minimum_quantity:3,unit_price_cents:90}]}];
 const current=await read(single),unchanged=await writes();
 for(const bad of badTerms)await deny(`${identity()}${call(single,current,bad)}`,/input_invalid/);
 for(const patch of [{account_source_checked:false},{pack_lot_checked:null},{prices_checked:'true'},{reference:''},{notes:''},{inventory_changed:true}])
  await deny(`${identity()}${call(single,current,terms,randomUUID(),{...review,...patch})}`,/review_required/);
 const spoof=structuredClone(current);spoof.source.location_id=randomUUID();await deny(`${identity()}${call(single,spoof,terms)}`,/confirmation_changed/);eq(await writes(),unchanged);
 // No observation timeout substitutes for held-row contention proof.
 for(const lock of [`select 1 from public.bulk_buyer_accounts where id='${account}' for share`,
  `select 1 from public.bulk_buyer_catalog where id='${first.catalog_id}' for share`,
  `select 1 from public.batches where id='${single.batch_id}' for update`,
  `select 1 from public.fulfillment_stock_balances where batch_id='${single.batch_id}' for update`]){
  await adapter.withHeldSql(lock,()=>deny(`${identity()}${call(single,current,terms)}`,/confirmation_busy|catalog_review_busy/));eq(await writes(),unchanged);
 }
 const stale=await read(single);await adapter.exec(`update public.bulk_buyer_accounts set commercial_version=commercial_version+1 where id='${account}';`);
 await deny(`${identity()}${call(single,stale,terms)}`,/confirmation_changed/);
 const priceStale=await read(single);await adapter.exec(`update public.product_variants set price_cents=price_cents+1 where id='${single.variant_id}';`);
 await deny(`${identity()}${call(single,priceStale,terms)}`,/confirmation_changed/);
 // Real unpaid orders reserve once. A stale review cannot ignore that change.
 const stockStale=await read(single),order=parse(await adapter.exec(`${identity(buyer)}select public.submit_bulk_buyer_order(gen_random_uuid(),'${account}',${quote([{variant_id:single.variant_id,batch_id:single.batch_id,quantity:2}])},212);`));
 eq(await scalar(`select hold_code from public.fulfillment_linked_orders where retail_order_id='${order.order_id}';`),'payment_review');
 await deny(`${identity()}${call(single,stockStale,terms)}`,/confirmation_changed/);
 await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${order.order_id}',gen_random_uuid());`);
 await deny(`${identity()}${call(single,stockStale,terms)}`,/confirmation_changed/);
 // A failure at the last receipt insert rolls back row/version, audit and event.
 const rollbackSnapshot=await read(single),rollbackBefore=await writes(),rollbackStock=await stock();
 await adapter.exec(`create function public.synthetic_catalog_receipt_failure() returns trigger language plpgsql as $$begin
  if new.action='confirm_buyer_catalog' then raise exception 'synthetic_catalog_receipt_failure' using errcode='23514';end if;return new;end$$;
  create trigger synthetic_catalog_receipt_failure before insert on public.fulfillment_access_request_receipts for each row execute function public.synthetic_catalog_receipt_failure();`);
 await deny(`${identity()}${call(single,rollbackSnapshot,terms)}`,/synthetic_catalog_receipt_failure/);eq(await writes(),rollbackBefore);eq(await stock(),rollbackStock);
 await adapter.exec('drop trigger synthetic_catalog_receipt_failure on public.fulfillment_access_request_receipts;drop function public.synthetic_catalog_receipt_failure();');
 // Same-key contenders recover one event/version/audit. Different keys compete
 // on the account/write snapshot and cannot both consume the reviewed version.
 const raceSnapshot=await read(ten),raceKey=randomUUID(),raceCall=call(ten,raceSnapshot,terms,raceKey);
 const results=await Promise.all([adapter.spawnSql(`${identity()}${raceCall}`).done,adapter.spawnSql(`${identity()}${raceCall}`).done]);
 for(const r of results)eq(r.status,0,r.stderr);eq(parse(results[0].stdout).catalog_event_id,parse(results[1].stdout).catalog_event_id);
 const competingSnapshot=await read(twelve),competing=await Promise.all([adapter.spawnSql(`${identity()}${call(twelve,competingSnapshot,terms)}`).done,adapter.spawnSql(`${identity()}${call(twelve,competingSnapshot,terms)}`).done]);
 eq(competing.filter(r=>r.status===0).length,1);eq(competing.filter(r=>r.status===1&&/40001/.test(r.stderr)).length,1);
 // Permission is rechecked after the global request-lock wait, including replay.
 const lock=`select pg_advisory_xact_lock(hashtextextended('${actor}:${raceKey}',0));`,notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.5);`;
 const revoker=adapter.spawnSql(`begin;${lock}${notice}update public.fulfillment_client_members set status='disabled' where client_tenant_id='${owner}' and user_id='${actor}';commit;`);await revoker.waitLock();
 const waiting=adapter.spawnSql(`${identity()}${raceCall}`),[rr,wr]=await Promise.all([revoker.done,waiting.done]);eq(rr.status,0,rr.stderr);eq(wr.status,1,wr.stdout);assert.match(wr.stderr,/42501/);checks++;
 await deny(`${identity()}select public.read_fulfillment_buyer_catalog_event('${owner}','${saved.catalog_event_id}');`,/42501/);
 await adapter.exec(`update public.fulfillment_client_members set status='active' where client_tenant_id='${owner}' and user_id='${actor}';`);
 // Actual production action, typed read/proof and denied-after-commit recovery.
 let denyProof=false,corrupt=false;const invalidations=[];
 const session=async()=>({user:{id:actor},client:{rpc:async(name,args)=>{
  try{if(name==='confirm_fulfillment_buyer_catalog'){
   eq(args.p_owner,owner);eq(args.p_account,account);const data=parse(await adapter.exec(`${identity()}${call({variant_id:args.p_variant,batch_id:args.p_batch},args.p_snapshot,args.p_terms,args.p_request,args.p_review)}`));
   if(corrupt){corrupt=false;return {data:null};}return {data};
  }
  eq(name,'read_fulfillment_buyer_catalog_event');if(denyProof){denyProof=false;await adapter.exec(`update public.fulfillment_client_members set status='disabled' where client_tenant_id='${owner}' and user_id='${actor}';`);}
  return {data:await history(args.p_event)};
  }catch(error){return {error:{code:error.code,message:error.message}};}
 }}});
 const mocks={'@/lib/customer-portal/data':{getCustomerPortalSession:session},'./data':{getCustomerPortalSession:session},'next/cache':{revalidatePath:p=>invalidations.push(p)}};
 const {confirmBuyerCatalogAction}=loadProduction('app/(fulfillment)/fulfillment/buyers/catalog/actions.ts',mocks),{retainCatalogConfirmationUncertainty}=loadProduction('lib/customer-portal/catalog-confirmation-contracts.ts');
 const form=async p=>{const f=new FormData();for(const[k,v]of Object.entries({ownerTenantId:owner,accountId:account,variantId:p.variant_id,batchId:p.batch_id,requestId:randomUUID(),snapshot:JSON.stringify(await read(p)),terms:JSON.stringify(terms),reference:review.reference,notes:review.notes,accountSourceChecked:'yes',packLotChecked:'yes',pricesChecked:'yes',reviewed:'yes'}))f.set(k,v);return f;};
 const appForm=await form(single),appStock=await stock();denyProof=true;
 const uncertain=await confirmBuyerCatalogAction({},appForm);eq(uncertain.uncertain,true);eq(uncertain.saved,undefined);eq(invalidations.length,0);
 const denied=retainCatalogConfirmationUncertainty(uncertain,await confirmBuyerCatalogAction({},appForm));eq(denied.uncertain,true);eq(denied.saved,undefined);eq(invalidations.length,0);
 await adapter.exec(`update public.fulfillment_client_members set status='active' where client_tenant_id='${owner}' and user_id='${actor}';`);
 const recovered=await confirmBuyerCatalogAction({},appForm);ok(recovered.saved,recovered.error);eq(recovered.saved.replayed,true);eq(invalidations.length,3);eq(await stock(),appStock);
 const reader=loadProduction('lib/customer-portal/catalog-confirmation.ts',mocks);eq((await reader.readBuyerCatalogConfirmationEvent(owner,recovered.saved.catalog_event_id)).request_id,appForm.get('requestId'));
 const corruptForm=await form(single);corrupt=true;const beforeInvalidations=invalidations.length;
 eq((await confirmBuyerCatalogAction({},corruptForm)).uncertain,true);eq(invalidations.length,beforeInvalidations);
 const afterCorrupt=await confirmBuyerCatalogAction({},corruptForm);ok(afterCorrupt.saved,afterCorrupt.error);eq(afterCorrupt.saved.replayed,true);
 eq(await scalar(`select count(*) from app_private.fulfillment_buyer_catalog_events where request_id='${corruptForm.get('requestId')}';`),'1');
 // Multiple reviewed changes in one transaction form an exact before-image
 // chain. A trailing unreviewed rewrite (with or without a version bump) fails.
 const chainBefore=await read(ten),chainCount=await scalar(`select count(*) from app_private.fulfillment_buyer_catalog_events where catalog_id='${chainBefore.existing_catalog.id}';`);
 const chainCall=p=>`select public.confirm_fulfillment_buyer_catalog('${owner}','${account}','${p.variant_id}','${p.batch_id}',public.read_fulfillment_buyer_catalog_review('${owner}','${account}','${p.variant_id}','${p.batch_id}'),${quote(terms)},${quote(review)},gen_random_uuid());`;
 await adapter.exec(`begin;${identity()}${chainCall(ten)}${chainCall(ten)}commit;`);
 const chainAfter=await read(ten);eq(chainAfter.existing_catalog.version,chainBefore.existing_catalog.version+2);
 eq(await scalar(`select count(*) from app_private.fulfillment_buyer_catalog_events where catalog_id='${chainBefore.existing_catalog.id}';`),String(Number(chainCount)+2));
 for(const versionChange of ['',',version=version+1']){
  const trailingBefore=await writes();await deny(`begin;${identity()}${call(ten,chainAfter,terms)}reset role;
   update public.bulk_buyer_catalog set unit_price_cents=unit_price_cents+1${versionChange} where id='${chainAfter.existing_catalog.id}';commit;`,/confirmation_audit_required/);
  eq(await writes(),trailingBefore);
 }
 // Integer version exhaustion rejects a new mutation without losing the last
 // valid version or historical recovery. Deferred chain checks use bigint.
 await adapter.exec(`update public.bulk_buyer_catalog set version=2147483646 where id='${first.catalog_id}';`);
 const high=await read(single),highKey=randomUUID(),maximum=parse(await adapter.exec(`${identity()}${call(single,high,terms,highKey)}`));
 eq(maximum.catalog_version,2147483647);eq(parse(await adapter.exec(`${identity()}${call(single,high,terms,highKey)}`)).catalog_event_id,maximum.catalog_event_id);
 const exhausted=await read(single),exhaustedBefore=await writes();await deny(`${identity()}${call(single,exhausted,terms)}`,/version_exhausted/);eq(await writes(),exhaustedBefore);
 console.log(`Buyer catalog confirmation: ${checks} atomic exact-terms/version/audit/retry/rollback/concurrency/application assertions passed.`);return checks;
}
