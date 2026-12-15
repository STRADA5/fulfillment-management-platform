import assert from 'node:assert/strict';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
export async function runBuyerCatalogWithdrawalIndexContracts(adapter){
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',outsider='cb100000-0000-4000-8000-000000000003';
 const identity=(user=actor)=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),scalar=async sql=>(await adapter.exec(sql)).trim();let checks=0;
 const eq=(...v)=>{assert.equal(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;},deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);assert.match(r.stderr,pattern);checks++;};
 const call=after=>`select public.list_fulfillment_buyer_catalog_offerings('${owner}',${after?`'${after}'`:'null'});`,read=async after=>parse(await adapter.exec(`${identity()}${call(after)}`));
 for(const role of ['authenticated','anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','public.list_fulfillment_buyer_catalog_offerings(uuid,uuid)','EXECUTE');`),role==='authenticated'?'true':'false');
 const first=await read(),ten=first.items.find(v=>v.units_per_pack===10);ok(ten);eq(first.preview_only,true);eq(first.catalog_saved,false);eq(first.inventory_changed,false);
 // Privileged historical fixture setup for paging, not an application publish
 // or automatic grant. All records are fictional in this disposable clone.
 await adapter.exec(`insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,currency,shipping_cents,tax_basis_points,pricing_tier,fulfillment_location_id)
  select gen_random_uuid(),a.tenant_id,a.customer_id,a.address_id,'SYNTHETIC-WITHDRAW-INDEX-'||n,false,a.currency,a.shipping_cents,a.tax_basis_points,a.pricing_tier,null
  from public.bulk_buyer_accounts a cross join generate_series(1,55)n where a.id='${ten.account_id}';
  insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity,price_tiers,active)
  select a.id,a.tenant_id,c.variant_id,c.batch_id,c.unit_price_cents,c.minimum_quantity,c.quantity_increment,c.maximum_quantity,c.price_tiers,false
  from public.bulk_buyer_accounts a cross join public.bulk_buyer_catalog c where a.name like 'SYNTHETIC-WITHDRAW-INDEX-%' and c.id='${ten.catalog_id}';
  update public.batches set status='held' where id='${ten.batch_id}';
  update public.products set status='archived' where id=(select product_id from public.product_variants where id='${ten.variant_id}');
  update public.customers set status='blocked' where id=(select customer_id from public.bulk_buyer_accounts where id='${ten.account_id}');`);
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(c) order by id) from public.bulk_buyer_catalog c),
  (select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select jsonb_agg(to_jsonb(s) order by id) from public.fulfillment_stock_balances s),
  (select count(*) from public.fulfillment_stock_ledger),(select count(*) from public.bulk_buyer_audit),(select count(*) from public.fulfillment_access_request_receipts),
  (select count(*) from public.orders),(select count(*) from public.order_inventory_reservations),(select count(*) from public.payment_transactions));`);
 const before=await state(),page=await read();eq(page.items.length,50);eq(page.next_cursor,page.items[49].catalog_id);
 const next=await read(page.next_cursor),all=[...page.items,...next.items];eq(next.next_cursor,null);ok(next.items.length>0&&next.items.length<50);
 eq(new Set(all.map(v=>v.catalog_id)).size,all.length);ok(all.every((v,i)=>!i||all[i-1].catalog_id<v.catalog_id));
 eq(all.filter(v=>!v.account_active&&v.account_name.startsWith('SYNTHETIC-WITHDRAW-INDEX-')).length,55);
 ok(all.some(v=>v.variant_id===ten.variant_id&&v.batch_id===ten.batch_id));eq((await read(all.at(-1).catalog_id)).items.length,0);eq(await state(),before);
 await adapter.withHeldSql(`select id from public.batches where id='${ten.batch_id}' for update;select id from public.bulk_buyer_accounts where id='${ten.account_id}' for update`,async()=>{eq((await read()).items.length,50);});eq(await state(),before);
 for(const user of [buyer,outsider])await deny(`${identity(user)}${call()}`,/42501/);
 await deny(`set role anon;${call()}`,/42501/);await deny(`set role service_role;${call()}`,/42501/);eq(await state(),before);
 let calls=0;const {listBuyerCatalogOfferings}=loadProduction('lib/customer-portal/catalog-withdrawal.ts',{'./data':{getCustomerPortalSession:async()=>({client:{rpc:async(name,args)=>{
  calls++;eq(name,'list_fulfillment_buyer_catalog_offerings');eq(args.p_owner,owner);return {data:await read(args.p_after)};
 }}})}});
 eq((await listBuyerCatalogOfferings(owner)).next_cursor,page.next_cursor);eq((await listBuyerCatalogOfferings(owner,page.next_cursor)).items.length,next.items.length);eq(calls,2);eq(await state(),before);
 await adapter.exec(`update public.fulfillment_client_members set status='disabled' where client_tenant_id='${owner}' and user_id='${actor}';`);await deny(`${identity()}${call()}`,/42501/);eq(await state(),before);
 console.log(`Buyer withdrawal discovery: ${checks} real bounded paging/inactive-held-scope/ACL/no-write/application assertions passed.`);return checks;
}
