import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {loadProduction} from '../../tests/helpers/load-production.mjs';

// Runner-owned fresh loopback clone only; no URL or real customer export.
export async function runBuyerAccountEligibilityContracts(adapter,here){
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',providerTenant='cb200000-0000-4000-8000-000000000002',
  provider='cb900000-0000-4000-8000-000000000001',relationship='cb900000-0000-4000-8000-000000000002',
  location='cb400000-0000-4000-8000-000000000002',buyer='cb100000-0000-4000-8000-000000000002',
  variant='cb600000-0000-4000-8000-000000000001',batch='cb700000-0000-4000-8000-000000000001';
 const identity=`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${buyer}","role":"authenticated"}';`;
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();
 let checks=0;const eq=(...a)=>{assert.equal(...a);checks++;},match=(...a)=>{assert.match(...a);checks++;};
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);match(r.stderr,pattern);};
 await adapter.exec(`update public.tenants set status='active' where id in('${owner}','${providerTenant}');
  update public.fulfillment_provider_accounts set status='active' where id='${provider}';
  update app_private.organization_pricing_settings set mode='standard' where tenant_id='${owner}';
  update public.bulk_buyer_accounts set shipping_cents=0,tax_basis_points=0 where tenant_id='${owner}';
  update public.bulk_buyer_catalog set unit_price_cents=1000,minimum_quantity=1,quantity_increment=1,maximum_quantity=10,price_tiers='[]' where tenant_id='${owner}';`);
 const account=parse(await adapter.exec(`select to_jsonb(a) from public.bulk_buyer_accounts a where tenant_id='${owner}';`)),customer=account.customer_id,address=account.address_id;
 const read=async()=>parse(await adapter.exec(`${identity}select public.read_bulk_buyer_portal('customer-test','${account.id}');`));
 const submit=(key=randomUUID(),quantity=2,total=2000)=>`select public.submit_bulk_buyer_order('${key}','${account.id}','[{"variant_id":"${variant}","batch_id":"${batch}","quantity":${quantity}}]',${total});`;
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(b) order by id) from public.batches b),
  (select jsonb_agg(to_jsonb(s) order by id) from public.fulfillment_stock_balances s),(select count(*) from public.fulfillment_stock_ledger),
  (select count(*) from public.orders),(select count(*) from public.order_items),(select count(*) from public.order_inventory_reservations),
  (select count(*) from public.bulk_buyer_orders),(select count(*) from public.payment_transactions),(select count(*) from public.bulk_buyer_audit),
  (select count(*) from public.fulfillment_access_request_receipts));`);
 eq((await read()).catalog.length,1);
 for(const signature of ['require_buyer_account_access(public.bulk_buyer_accounts)','require_buyer_commerce_account(public.bulk_buyer_accounts)','buyer_commerce_account_visible(public.bulk_buyer_accounts)'])
  for(const role of ['authenticated','anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','app_private.${signature}','EXECUTE');`),'false');
 // All are explicit fictional maintenance states, not real access changes.
 const cases=[
  [`update public.customers set status='blocked' where id='${customer}';`,`update public.customers set status='active' where id='${customer}';`,/bulk_buyer_customer_unavailable/],
  [`update public.customers set status='archived' where id='${customer}';`,`update public.customers set status='active' where id='${customer}';`,/bulk_buyer_customer_unavailable/],
  [`update public.customers set deleted_at=now() where id='${customer}';`,`update public.customers set deleted_at=null where id='${customer}';`,/bulk_buyer_customer_unavailable/],
  [`update public.customer_addresses set deleted_at=now() where id='${address}';`,`update public.customer_addresses set deleted_at=null where id='${address}';`,/bulk_buyer_address_unavailable/],
  [`update public.customer_addresses set country='CA' where id='${address}';`,`update public.customer_addresses set country='US' where id='${address}';`,/bulk_buyer_address_unavailable/],
  [`update public.bulk_buyer_accounts set fulfillment_location_id=null where id='${account.id}';`,`update public.bulk_buyer_accounts set fulfillment_location_id='${location}' where id='${account.id}';`,/bulk_buyer_source_required/],
  [`update public.fulfillment_locations set status='held' where id='${location}';`,`update public.fulfillment_locations set status='active' where id='${location}';`,/bulk_buyer_source_required/],
  [`update public.fulfillment_provider_accounts set status='suspended' where id='${provider}';`,`update public.fulfillment_provider_accounts set status='active' where id='${provider}';`,/fulfillment_provider_unavailable/],
  [`update public.tenants set status='suspended' where id='${providerTenant}';`,`update public.tenants set status='active' where id='${providerTenant}';`,/fulfillment_relationship_required/],
  [`update public.tenants set deleted_at=now() where id='${providerTenant}';`,`update public.tenants set deleted_at=null where id='${providerTenant}';`,/fulfillment_relationship_required/],
  [`update public.fulfillment_client_relationships set status='revoked' where id='${relationship}';`,`update public.fulfillment_client_relationships set status='active' where id='${relationship}';`,/fulfillment_relationship_required/],
  [`update public.fulfillment_client_services set status='disabled' where relationship_id='${relationship}' and service_key='fulfillment';`,`update public.fulfillment_client_services set status='enabled' where relationship_id='${relationship}' and service_key='fulfillment';`,/fulfillment_relationship_required/],
 ];
 for(const[change,restore,error]of cases){
  await adapter.exec(change);const before=await state(),portal=await read();eq(portal.status,'ready');eq(portal.catalog.length,0);eq(portal.account.id,account.id);
  await deny(`${identity}${submit()}`,error);eq(await state(),before,'ineligible new order/read writes no commerce or stock records');
  await adapter.exec(restore);eq((await read()).catalog.length,1);
 }
 // This USD-only portal has no per-order currency field in its existing read
 // contract. Unsupported account currency must not relabel historical USD
 // amounts as another currency or manufacture a successful empty response.
 await adapter.exec(`update public.bulk_buyer_accounts set currency='CAD' where id='${account.id}';`);
 const beforeCurrency=await state();
 await deny(`${identity}select public.read_bulk_buyer_portal('customer-test','${account.id}');`,/23514: bulk_buyer_currency_unavailable/);
 await deny(`${identity}${submit()}`,/23514: bulk_buyer_currency_unavailable/);eq(await state(),beforeCurrency);
 await adapter.exec(`update public.bulk_buyer_accounts set currency='USD' where id='${account.id}';`);eq((await read()).catalog.length,1);
 const locks=[
  `select id from public.customers where id='${customer}' for update`,
  `select id from public.customer_addresses where id='${address}' for update`,
  `select id from public.fulfillment_locations where id='${location}' for update`,
  `select id from public.fulfillment_provider_accounts where id='${provider}' for update`,
  `select id from public.tenants where id='${providerTenant}' for update`,
  `select id from public.fulfillment_client_relationships where id='${relationship}' for update`,
  `select 1 from public.fulfillment_client_services where relationship_id='${relationship}' and service_key='fulfillment' for update`,
 ];
 for(const lock of locks)await adapter.withHeldSql(lock,async()=>{
  const before=await state(),portal=await read();eq(portal.status,'ready');eq(portal.catalog.length,0);
  await deny(`${identity}${submit()}`,/40001: bulk_buyer_eligibility_busy/);eq(await state(),before);
 });
 await adapter.withHeldSql(`select id from public.bulk_buyer_accounts where id='${account.id}' for update`,async()=>{const before=await state();eq((await read()).catalog.length,0);eq(await state(),before);});
 eq((await read()).catalog.length,1);
 // Historical result and cancellation remain available during a commerce hold.
 const key=randomUUID(),placed=parse(await adapter.exec(`${identity}${submit(key)}`));
 eq(await scalar(`select hold_code from public.fulfillment_linked_orders where retail_order_id='${placed.order_id}';`),'payment_review');
 eq(await scalar(`select count(*) from public.payment_transactions where order_id='${placed.order_id}';`),'0');
 await adapter.exec(`update public.customers set status='blocked' where id='${customer}';update public.fulfillment_provider_accounts set status='suspended' where id='${provider}';`);
 const held=await read();eq(held.status,'ready');eq(held.catalog.length,0);eq(held.orders.some(o=>o.id===placed.order_id),true);
 const beforeReplay=await state(),replay=parse(await adapter.exec(`${identity}${submit(key)}`));eq(replay.order_id,placed.order_id);eq(replay.replayed,true);eq(await state(),beforeReplay);
 await deny(`${identity}${submit(key,1,1000)}`,/bulk_buyer_request_conflict/);
 await deny(`${identity}${submit()}`,/bulk_buyer_customer_unavailable/);
 const cancellation=randomUUID(),cancel=`select public.cancel_bulk_buyer_order('${placed.order_id}','${cancellation}');`;
 eq(parse(await adapter.exec(`${identity}${cancel}`)).status,'cancelled');const afterCancel=await state();await adapter.exec(`${identity}${cancel}`);eq(await state(),afterCancel);
 eq(await scalar(`select quantity_available from public.batches where id='${batch}';`),'100');eq((await read()).catalog.length,0);
 const heldAfter=await read();eq(heldAfter.orders.find(o=>o.id===placed.order_id).status,'cancelled');
 const {readCustomerPortal}=loadProduction('lib/customer-portal/data.ts',{'@/lib/supabase/server':{createSupabaseServerClient:async()=>({auth:{getUser:async()=>({data:{user:{id:buyer}}})},rpc:async()=>({data:await read()})})},'next/navigation':{redirect:()=>{throw Error('Unexpected redirect');}}});
 const appRead=await readCustomerPortal('customer-test',account.id);eq(appRead.catalog.length,0);eq(appRead.orders.some(o=>o.id===placed.order_id),true);
 await adapter.exec(`update public.customers set status='active' where id='${customer}';update public.fulfillment_provider_accounts set status='active' where id='${provider}';`);
 // Identity/account revocation is not downgraded into a commerce-only hold.
 for(const[change,restore,status]of [
  [`update public.bulk_buyer_members set active=false where account_id='${account.id}' and user_id='${buyer}';`,`update public.bulk_buyer_members set active=true where account_id='${account.id}' and user_id='${buyer}';`,'needs_request'],
  [`update public.bulk_buyer_accounts set active=false where id='${account.id}';`,`update public.bulk_buyer_accounts set active=true where id='${account.id}';`,'needs_request'],
  [`update public.bulk_buyer_portals set enabled=false where tenant_id='${owner}';`,`update public.bulk_buyer_portals set enabled=true where tenant_id='${owner}';`,'unavailable'],
  [`update public.tenants set status='suspended' where id='${owner}';`,`update public.tenants set status='active' where id='${owner}';`,'unavailable'],
 ]){await adapter.exec(change);const before=await state();eq((await read()).status,status);await deny(`${identity}${submit()}`,/bulk_buyer_access_pending/);eq(await state(),before);await adapter.exec(restore);}
 for(const[mutation,restore,error]of [
  [`update public.bulk_buyer_members set active=false where account_id='${account.id}' and user_id='${buyer}';`,`update public.bulk_buyer_members set active=true where account_id='${account.id}' and user_id='${buyer}';`,/bulk_buyer_access_pending/],
  [`update auth.users set banned_until=now()+interval '1 day' where id='${buyer}';`,`update auth.users set banned_until=null where id='${buyer}';`,/fulfillment_access_denied/],
  [`update public.bulk_buyer_portals set enabled=false where tenant_id='${owner}';`,`update public.bulk_buyer_portals set enabled=true where tenant_id='${owner}';`,/bulk_buyer_portal_unavailable/],
  [`update public.tenants set status='suspended' where id='${owner}';`,`update public.tenants set status='active' where id='${owner}';`,/bulk_buyer_business_unavailable/],
 ])for(const historical of [false,true]){
  const before=await state(),first=adapter.spawnSql(`begin;select id from public.bulk_buyer_accounts where id='${account.id}' for update;do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.6);${mutation}commit;`);
  await first.waitLock();const second=adapter.spawnSql(`${identity}${submit(historical?key:randomUUID())}`);const[a,b]=await Promise.all([first.done,second.done]);eq(a.status,0,a.stderr);eq(b.status,1,b.stdout);match(b.stderr,error);eq(await state(),before);await adapter.exec(restore);
 }
 eq((await read()).catalog.length,1);
 console.log(`Buyer account eligibility: ${checks} real read/new-order/hold/history/replay/cancellation/lock/revocation assertions passed.`);return checks;
}
