import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';

// Continue the runner-owned reviewed-catalog clone; no external target input.
export async function runBuyerCatalogWithdrawalContracts(adapter){
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',outsider='cb100000-0000-4000-8000-000000000003';
 const identity=(user=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const quote=v=>`'${JSON.stringify(v).replaceAll("'","''")}'::jsonb`,parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},deep=(...v)=>{assert.deepEqual(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;};
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`);
 const pack=async size=>parse(await adapter.exec(`select jsonb_build_object('variant_id',p.variant_id,'batch_id',r.batch_id) from app_private.fulfillment_variant_packs p
  join app_private.fulfillment_product_families f on f.product_id=p.product_id join app_private.fulfillment_package_receipts r on r.variant_id=p.variant_id
  where f.tenant_id='${owner}' and f.family_code='CATREVIEW' and p.units_per_pack=${size} and r.receiving_reference='CATALOG-${size}';`));
 const ten=await pack(10),twelve=await pack(12),six=await pack(6),single=await pack(1);
 const review={reference:'SYNTHETIC-WITHDRAW',notes:'Hide this exact fictional buyer offering; existing orders and stock remain unchanged',offering_checked:true,effect_checked:true};
 const readSql=p=>`select public.read_fulfillment_buyer_catalog_withdrawal_review('${owner}','${account}','${p.variant_id}','${p.batch_id}');`;
 const read=async p=>parse(await adapter.exec(`${identity()}${readSql(p)}`));
 const call=(p,s,key=randomUUID(),r=review)=>`select public.withdraw_fulfillment_buyer_catalog('${owner}','${account}','${p.variant_id}','${p.batch_id}',${quote(s)},${quote(r)},'${key}');`;
 const history=async event=>parse(await adapter.exec(`${identity()}select public.read_fulfillment_buyer_catalog_withdrawal_event('${owner}','${event}');`));
 const terms={unit_price_cents:105,minimum_quantity:2,quantity_increment:2,maximum_quantity:6,price_tiers:[{minimum_quantity:3,unit_price_cents:100},{minimum_quantity:5,unit_price_cents:90}]};
 const confirmReview={reference:'SYNTHETIC-REACTIVATE',notes:'Fresh full sale review, never a withdrawal retry',account_source_checked:true,pack_lot_checked:true,prices_checked:true};
 const activate=p=>`select public.confirm_fulfillment_buyer_catalog('${owner}','${account}','${p.variant_id}','${p.batch_id}',public.read_fulfillment_buyer_catalog_review('${owner}','${account}','${p.variant_id}','${p.batch_id}'),${quote(terms)},${quote(confirmReview)},gen_random_uuid());`;
 const submit=(p,key)=>`select public.submit_bulk_buyer_order('${key}','${account}',${quote([{variant_id:p.variant_id,batch_id:p.batch_id,quantity:2}])},210);`;
 const stock=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select jsonb_agg(to_jsonb(s) order by id) from public.fulfillment_stock_balances s),
  (select count(*) from public.fulfillment_stock_ledger),(select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r),
  (select jsonb_agg(to_jsonb(o) order by id) from public.orders o),(select count(*) from public.payment_transactions),
  (select jsonb_agg(to_jsonb(a) order by id) from public.bulk_buyer_accounts a),(select jsonb_agg(to_jsonb(s) order by tenant_id) from app_private.organization_pricing_settings s));`);
 const writes=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(c) order by id) from public.bulk_buyer_catalog c),
  (select count(*) from public.bulk_buyer_audit),(select count(*) from app_private.fulfillment_buyer_catalog_events),(select count(*) from public.fulfillment_access_request_receipts));`);
 for(const signature of ['read_fulfillment_buyer_catalog_withdrawal_review(uuid,uuid,uuid,uuid)','withdraw_fulfillment_buyer_catalog(uuid,uuid,uuid,uuid,jsonb,jsonb,uuid)','read_fulfillment_buyer_catalog_withdrawal_event(uuid,uuid)']){
  eq(await scalar(`select has_function_privilege('authenticated','public.${signature}','EXECUTE');`),'true');
  for(const role of ['anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','public.${signature}','EXECUTE');`),'false');
 }
 eq(await scalar(`select has_function_privilege('authenticated','app_private.buyer_catalog_row_json(public.bulk_buyer_catalog)','EXECUTE');`),'false');
 const beforeRead=await stock(),s=await read(ten);eq(s.preview_only,true);eq(s.catalog_saved,false);eq(s.pack.units_per_pack,10);eq(s.account.id,account);eq(await stock(),beforeRead);
 const orderKey=randomUUID(),order=parse(await adapter.exec(`${identity(buyer)}${submit(ten,orderKey)}`));
 eq(await scalar(`select hold_code from public.fulfillment_linked_orders where retail_order_id='${order.order_id}';`),'payment_review');
 const before=await stock(),key=randomUUID(),saved=parse(await adapter.exec(`${identity()}${call(ten,s,key)}`));
 eq(saved.status,'buyer_catalog_withdrawn');eq(saved.catalog.active,false);eq(saved.catalog_version,s.existing_catalog.version+1);eq(saved.orders_changed,false);eq(saved.reservations_changed,false);
 deep(saved.catalog,{...s.existing_catalog,active:false,version:s.existing_catalog.version+1});eq(await stock(),before);
 const evidence=await history(saved.catalog_event_id);deep(evidence.result,saved);deep(evidence.review,review);eq(evidence.request_id,key);
 const priorEvent=await scalar(`select id from app_private.fulfillment_buyer_catalog_events where catalog_id='${saved.catalog_id}' and result->>'status'='buyer_catalog_saved' order by catalog_version desc limit 1;`);
 const priorProof=parse(await adapter.exec(`${identity()}select public.read_fulfillment_buyer_catalog_event('${owner}','${priorEvent}');`));
 ok(loadProduction('lib/customer-portal/catalog-confirmation-contracts.ts').BuyerCatalogConfirmationEventSchema.safeParse(priorProof).success);
 const unchanged=await writes(),replay=parse(await adapter.exec(`${identity()}${call(ten,s,key)}`));eq(replay.replayed,true);eq(replay.catalog_event_id,saved.catalog_event_id);eq(await writes(),unchanged);eq(await stock(),before);
 await deny(`${identity()}${call(ten,s,key,{...review,notes:'Different request'})}`,/fulfillment_request_conflict/);
 await deny(`${identity()}${call(ten,s)}`,/withdrawal_changed/);await deny(`${identity()}${call(ten,await read(ten))}`,/already_withdrawn/);
 await deny(`${identity(buyer)}${submit(ten,randomUUID())}`,/bulk_buyer_stock_or_quantity_invalid/);
 eq(parse(await adapter.exec(`${identity(buyer)}${submit(ten,orderKey)}`)).order_id,order.order_id);eq(await stock(),before);
 const portal=parse(await adapter.exec(`${identity(buyer)}select public.read_bulk_buyer_portal('customer-test','${account}');`));
 eq(portal.catalog.some(c=>c.variant_id===ten.variant_id),false);eq(portal.orders.some(o=>o.id===order.order_id),true);
 await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${order.order_id}',gen_random_uuid());`);
 eq(await scalar(`select quantity_available from public.batches where id='${ten.batch_id}';`),'5');eq((await read(ten)).existing_catalog.active,false);
 // Recovery of an old withdrawal after a new fully reviewed activation is NOT
 // a second withdrawal or continuing permission to hide its newer version.
 await adapter.exec(`${identity()}${activate(ten)}`);const afterActivation=await writes(),activationStock=await stock();
 eq(parse(await adapter.exec(`${identity()}${call(ten,s,key)}`)).catalog_event_id,saved.catalog_event_id);eq((await read(ten)).existing_catalog.active,true);eq(await writes(),afterActivation);eq(await stock(),activationStock);
 for(const user of [buyer,outsider]){await deny(`${identity(user)}${readSql(ten)}`,/42501/);await deny(`${identity(user)}${call(ten,await read(ten))}`,/42501/);await deny(`${identity(user)}select public.read_fulfillment_buyer_catalog_withdrawal_event('${owner}','${saved.catalog_event_id}');`,/42501/);}
 for(const operation of [`update app_private.fulfillment_buyer_catalog_events set review='{}' where id='${saved.catalog_event_id}';`,`delete from app_private.fulfillment_buyer_catalog_events where id='${saved.catalog_event_id}';`,
  `update public.bulk_buyer_audit set actor_id='${outsider}' where id='${saved.audit_id}';`,`delete from public.bulk_buyer_audit where id='${saved.audit_id}';`])await deny(operation,/immutable/);
 const current=await read(ten),invalidBefore=await writes();
 for(const patch of [{reference:''},{notes:''},{offering_checked:false},{effect_checked:'true'},{active:true}])await deny(`${identity()}${call(ten,current,randomUUID(),{...review,...patch})}`,/review_required/);
 const spoof=structuredClone(current);spoof.existing_catalog.unit_price_cents++;await deny(`${identity()}${call(ten,spoof)}`,/withdrawal_changed/);eq(await writes(),invalidBefore);
 for(const lock of [`select 1 from public.bulk_buyer_accounts where id='${account}' for share`,`select 1 from public.bulk_buyer_catalog where id='${current.existing_catalog.id}' for share`,
  `select 1 from public.batches where id='${ten.batch_id}' for update`]){await adapter.withHeldSql(lock,()=>deny(`${identity()}${call(ten,current)}`,/withdrawal_busy/));eq(await writes(),invalidBefore);}
 // Unlike sale confirmation, protective withdrawal needs neither source/stock
 // availability nor current pricing. Key-share FK identity still fails NOWAIT
 // when incompatible, but normal quantity/status and balance locks can coexist.
 await adapter.exec(`update public.batches set status='held' where id='${twelve.batch_id}';update public.bulk_buyer_accounts set active=false,fulfillment_location_id=null where id='${account}';`);
 const heldSnapshot=await read(twelve),heldStock=await stock();
 await adapter.withHeldSql(`select 1 from public.batches where id='${twelve.batch_id}' for no key update;select 1 from public.fulfillment_stock_balances where batch_id='${twelve.batch_id}' for update`,async()=>{
  eq(parse(await adapter.exec(`${identity()}${call(twelve,heldSnapshot)}`)).catalog.active,false);
 });eq(await stock(),heldStock);
 await adapter.exec(`update public.batches set status='available' where id='${twelve.batch_id}';update public.bulk_buyer_accounts set active=true,fulfillment_location_id='${current.account.fulfillment_location_id}' where id='${account}';`);
 // Existing organization-price metadata remains unchanged even when the sale
 // setup is now unavailable. No new price event or account tier is invented.
 await adapter.exec(`update public.bulk_buyer_accounts set pricing_tier='tier_3' where id='${account}';`);
 const missingTier=await read(six),missingTierStock=await stock();const tierWithdrawal=parse(await adapter.exec(`${identity()}${call(six,missingTier)}`));
 eq(tierWithdrawal.catalog.pack_price_event_id,missingTier.existing_catalog.pack_price_event_id);eq(tierWithdrawal.catalog.active,false);eq(await stock(),missingTierStock);
 await adapter.exec(`update public.bulk_buyer_accounts set pricing_tier='tier_2' where id='${account}';`);
 // Failure at the last receipt insertion rolls back row/version, event/audit.
 await adapter.exec(`create function public.synthetic_withdraw_failure() returns trigger language plpgsql as $$begin if new.action='withdraw_buyer_catalog' then raise exception 'synthetic_withdraw_failure' using errcode='23514';end if;return new;end$$;
  create trigger synthetic_withdraw_failure before insert on public.fulfillment_access_request_receipts for each row execute function public.synthetic_withdraw_failure();`);
 const rollbackSnapshot=await read(ten),rollbackBefore=await writes();await deny(`${identity()}${call(ten,rollbackSnapshot)}`,/synthetic_withdraw_failure/);eq(await writes(),rollbackBefore);
 await adapter.exec('drop trigger synthetic_withdraw_failure on public.fulfillment_access_request_receipts;drop function public.synthetic_withdraw_failure();');
 // One version stream supports reviewed save -> withdraw -> save atomically.
 const withdrawCurrent=p=>`select public.withdraw_fulfillment_buyer_catalog('${owner}','${account}','${p.variant_id}','${p.batch_id}',public.read_fulfillment_buyer_catalog_withdrawal_review('${owner}','${account}','${p.variant_id}','${p.batch_id}'),${quote(review)},gen_random_uuid());`;
 const chainBefore=await read(ten);await adapter.exec(`begin;${identity()}${activate(ten)}${withdrawCurrent(ten)}${activate(ten)}commit;`);
 const chainAfter=await read(ten);eq(chainAfter.existing_catalog.version,chainBefore.existing_catalog.version+3);eq(chainAfter.existing_catalog.active,true);
 for(const version of ['',',version=version+1']){const before=await writes();await deny(`begin;${identity()}${call(ten,chainAfter)}reset role;update public.bulk_buyer_catalog set active=true${version} where id='${chainAfter.existing_catalog.id}';commit;`,/confirmation_audit_required/);eq(await writes(),before);}
 const raceSnapshot=await read(ten),raceKey=randomUUID(),raceCall=call(ten,raceSnapshot,raceKey),same=await Promise.all([adapter.spawnSql(`${identity()}${raceCall}`).done,adapter.spawnSql(`${identity()}${raceCall}`).done]);
 for(const r of same)eq(r.status,0,r.stderr);eq(parse(same[0].stdout).catalog_event_id,parse(same[1].stdout).catalog_event_id);
 await adapter.exec(`${identity()}${activate(ten)}`);const competingSnapshot=await read(ten),competing=await Promise.all([adapter.spawnSql(`${identity()}${call(ten,competingSnapshot)}`).done,adapter.spawnSql(`${identity()}${call(ten,competingSnapshot)}`).done]);
 eq(competing.filter(r=>r.status===0).length,1);eq(competing.filter(r=>r.status===1&&/40001/.test(r.stderr)).length,1);
 // Actual checkout cannot pass a committed withdrawal. A winning checkout is
 // retained when withdrawal loses NOWAIT; the original review can then retry.
 await adapter.exec(`${identity()}${activate(ten)}`);const winSnapshot=await read(ten),notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.5);`;
 const first=adapter.spawnSql(`begin;${identity()}${call(ten,winSnapshot)}${notice}commit;`);await first.waitLock();const second=adapter.spawnSql(`${identity(buyer)}${submit(ten,randomUUID())}`);const[a,b]=await Promise.all([first.done,second.done]);eq(a.status,0,a.stderr);eq(b.status,1);ok(/stock_or_quantity_invalid/.test(b.stderr));
 await adapter.exec(`${identity()}${activate(ten)}`);const checkoutSnapshot=await read(ten),checkoutKey=randomUUID();
 const checkout=adapter.spawnSql(`begin;${identity(buyer)}${submit(ten,checkoutKey)}${notice}commit;`);await checkout.waitLock();
 await deny(`${identity()}${call(ten,checkoutSnapshot)}`,/withdrawal_busy/);const checkoutResult=await checkout.done;eq(checkoutResult.status,0,checkoutResult.stderr);
 const checkoutStock=await stock();eq(parse(await adapter.exec(`${identity()}${call(ten,checkoutSnapshot)}`)).catalog.active,false);eq(await stock(),checkoutStock);
 await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${parse(checkoutResult.stdout).order_id}',gen_random_uuid());`);
 // Current authority is rechecked after the global retry lock, even replay.
 const revoker=adapter.spawnSql(`begin;select pg_advisory_xact_lock(hashtextextended('${actor}:${key}',0));${notice}update public.fulfillment_client_members set status='disabled' where client_tenant_id='${owner}' and user_id='${actor}';commit;`);await revoker.waitLock();
 const waiting=adapter.spawnSql(`${identity()}${call(ten,s,key)}`),[r,w]=await Promise.all([revoker.done,waiting.done]);eq(r.status,0,r.stderr);eq(w.status,1);ok(/42501/.test(w.stderr));
 await adapter.exec(`update public.fulfillment_client_members set status='active' where client_tenant_id='${owner}' and user_id='${actor}';`);
 const max=await read(single),maxBefore=await writes();await deny(`${identity()}${call(single,max)}`,/version_exhausted/);eq(await writes(),maxBefore);
 // Real application action and typed follow-up: denied post-commit proof must
 // never claim success; original-key retry later recovers exactly one event.
 await adapter.exec(`${identity()}${activate(ten)}`);let denyProof=true;const invalidations=[];
 const session=async()=>({user:{id:actor},client:{rpc:async(name,args)=>{try{
  if(name==='withdraw_fulfillment_buyer_catalog')return {data:parse(await adapter.exec(`${identity()}${call({variant_id:args.p_variant,batch_id:args.p_batch},args.p_snapshot,args.p_request,args.p_review)}`))};
  if(denyProof){denyProof=false;return {error:{code:'42501',message:'Private fictional proof denial'}};}
  return {data:await history(args.p_event)};
 }catch(error){return {error:{code:error.code,message:error.message}};}}}});
 const mocks={'@/lib/customer-portal/data':{getCustomerPortalSession:session},'./data':{getCustomerPortalSession:session},'next/cache':{revalidatePath:p=>invalidations.push(p)}};
 const {withdrawBuyerCatalogAction}=loadProduction('app/(fulfillment)/fulfillment/buyers/catalog/withdrawal-actions.ts',mocks),reader=loadProduction('lib/customer-portal/catalog-withdrawal.ts',mocks);
 const f=new FormData();for(const[k,v]of Object.entries({ownerTenantId:owner,accountId:account,variantId:ten.variant_id,batchId:ten.batch_id,requestId:randomUUID(),snapshot:JSON.stringify(await read(ten)),reference:review.reference,notes:review.notes,offeringChecked:'yes',effectChecked:'yes',reviewed:'yes'}))f.set(k,v);
 const appStock=await stock(),uncertain=await withdrawBuyerCatalogAction({},f);eq(uncertain.uncertain,true);eq(uncertain.saved,undefined);eq(invalidations.length,0);
 const recovered=await withdrawBuyerCatalogAction({},f);ok(recovered.saved,recovered.error);eq(recovered.saved.replayed,true);eq(invalidations.length,4);eq(await stock(),appStock);
 eq((await reader.readBuyerCatalogWithdrawalEvent(owner,recovered.saved.catalog_event_id)).request_id,f.get('requestId'));
 console.log(`Buyer catalog withdrawal: ${checks} real scope/hold/unchanged-stock/order/replay/chain/rollback/concurrency/application assertions passed.`);return checks;
}
