import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
// Called only with the runner's fresh loopback clone; no target URL accepted.
export async function runPackingSnapshotContracts(adapter,here) {
 await adapter.exec(readFileSync(join(here,'customer-ordering.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const owner='cb200000-0000-4000-8000-000000000001',actor='cb100000-0000-4000-8000-000000000001',buyer='cb100000-0000-4000-8000-000000000002',
  location='cb400000-0000-4000-8000-000000000001',provider='cb900000-0000-4000-8000-000000000001';
 const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{')));
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},match=(...v)=>{assert.match(...v);checks++;};
 await adapter.exec(`update public.tenants set status='active' where id='${owner}';update public.fulfillment_provider_accounts set status='active' where id='${provider}';
  update app_private.organization_pricing_settings set mode='standard' where tenant_id='${owner}';
  update public.bulk_buyer_accounts set fulfillment_location_id='${location}',shipping_cents=0,tax_basis_points=0 where tenant_id='${owner}';
  insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values('ea300000-0000-4000-8000-000000000001','${owner}','${actor}','client_manager','${actor}');
  insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by)
  values('${location}','client','ea300000-0000-4000-8000-000000000001','manager','${actor}');`);
 const draft=parse(await adapter.exec(`${identity(actor)}select public.create_fulfillment_product_draft('${owner}',
  '{"name":"Synthetic packing product","slug":"synthetic-packing","family_code":"PACK","classification":"cosmetic","requires_age_gate":false,
  "packs":[{"units_per_pack":1,"price_cents":100},{"units_per_pack":6,"price_cents":100},{"units_per_pack":10,"price_cents":100},{"units_per_pack":12,"price_cents":100}]}',gen_random_uuid());`));
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`),lines=[];
 for(const pack of draft.variants){
  const receipt=parse(await adapter.exec(`${identity(actor)}select public.receive_fulfillment_product_packages('${owner}',null,'${location}',
   '${JSON.stringify({variant_id:pack.variant_id,receiving_reference:`PACK-${pack.units_per_pack}`,supplier_lot_number:`PACK-SUPPLIER-${pack.units_per_pack}`,package_count:2,manufactured_at:'2025-01-01',expires_at:'2099-12-31'})}',gen_random_uuid());`));
  // Preserve PostgreSQL microseconds; node-postgres Date parsing rounds them.
  const stamp=await scalar(`select updated_at::text from public.batches where id='${receipt.batch_id}';`);
  await adapter.exec(`${identity(actor)}select public.review_fulfillment_package_quality('${owner}',null,'${location}','${receipt.receipt_id}','${stamp}',
   '{"decision":"release","package_count":2,"inspection_reference":"SYN-PACK-RELEASE","review_notes":"Synthetic full receipt inspected","identity_checked":true,"condition_checked":true,"expiry_checked":true}',gen_random_uuid());`);
  await adapter.exec(`update public.product_variants set status='active',public_visible=true where id='${pack.variant_id}';
   insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity)
    values('${account}','${owner}','${pack.variant_id}','${receipt.batch_id}',100,1,1,2);`);
  lines.push({variant_id:pack.variant_id,batch_id:receipt.batch_id,quantity:2});
 }
 await adapter.exec(`update public.products set status='active',public_visible=true where id='${draft.product_id}';`);
 const order=parse(await adapter.exec(`${identity(buyer)}select public.submit_bulk_buyer_order(gen_random_uuid(),'${account}','${JSON.stringify(lines)}',800);`)).order_id;
 const call=`select public.read_fulfillment_packing_snapshot('${owner}',null,'${location}','${order}');`;
 const deny=async(sql,pattern)=>{const result=await adapter.spawnSql(sql).done;eq(result.status,1,result.stdout);match(result.stderr,pattern);};
 await deny(`${identity(actor)}${call}`,/23514: fulfillment_packing_order_not_released/);
 // Paid/released states are disposable fixtures, not real payment acceptance.
 await adapter.exec(`update public.orders set payment_status='paid',status='paid' where id='${order}';`);
 await deny(`${identity(actor)}${call}`,/23514: fulfillment_packing_source_or_hold/);
 await adapter.exec(`update public.fulfillment_linked_orders set status='active',hold_code=null,version=version+1 where retail_order_id='${order}';`);
 const before=await scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(b) order by b.id) from public.batches b where product_id='${draft.product_id}'),
  (select jsonb_agg(to_jsonb(r) order by r.id) from public.order_inventory_reservations r where order_id='${order}'),
  (select jsonb_agg(to_jsonb(l) order by l.id) from public.fulfillment_stock_ledger l where source_id='${order}'),
  (select count(*) from public.fulfillment_access_request_receipts));`);
 const rawSnapshot=parse(await adapter.exec(`${identity(actor)}${call}`));
 const {PackingSnapshotSchema}=loadProduction('lib/fulfillment-inventory/packing-snapshot.ts');PackingSnapshotSchema.parse(rawSnapshot);checks++;
 const {readPackingSnapshot}=loadProduction('lib/fulfillment-inventory/packing.ts',{'@/lib/fulfillment-operations/data':{getFulfillmentSession:async()=>({client:{rpc:async(name,args)=>{
  assert.equal(name,'read_fulfillment_packing_snapshot');assert.deepEqual(args,{p_owner:owner,p_custodian:null,p_location:location,p_order:order});
  return {data:parse(await adapter.exec(`${identity(actor)}${call}`)),error:null};}}})}});
 const read=await readPackingSnapshot({ownerTenantId:owner,custodianProviderId:null,locationId:location,orderId:order});
 eq(read.error,undefined);eq(read.snapshot.lines.length,4);eq(read.snapshot.confirmation_supported,false);eq(read.snapshot.packing_saved,false);
 for(const l of read.snapshot.lines){eq(l.allocated_packages,2);eq(l.allocated_contents,l.units_per_pack*2);eq(l.source_available_packages,0);eq(l.batch_available_packages,0);eq(l.supplier_lot_number,`PACK-SUPPLIER-${l.units_per_pack}`);}
 await adapter.exec(`${identity(actor)}${call}`);
 const after=await scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(b) order by b.id) from public.batches b where product_id='${draft.product_id}'),
  (select jsonb_agg(to_jsonb(r) order by r.id) from public.order_inventory_reservations r where order_id='${order}'),
  (select jsonb_agg(to_jsonb(l) order by l.id) from public.fulfillment_stock_ledger l where source_id='${order}'),
  (select count(*) from public.fulfillment_access_request_receipts));`);eq(after,before,'repeated snapshots change no stock, allocation, ledger or request');
 await deny(`${identity(buyer)}${call}`,/42501/);
 await deny(`${identity(actor)}select public.read_fulfillment_packing_snapshot('${owner}','${provider}','${location}','${order}');`,/23514: fulfillment_stock_scope_invalid/);
 await adapter.exec(`update public.orders set compliance_hold=true where id='${order}';`);await deny(`${identity(actor)}${call}`,/order_not_released/);
 await adapter.exec(`update public.orders set compliance_hold=false where id='${order}';update public.batches set status='recalled' where id='${lines[0].batch_id}';`);
 await deny(`${identity(actor)}${call}`,/pack_or_safety_invalid/);
 await adapter.exec(`update public.batches set status='available' where id='${lines[0].batch_id}';`);
 await adapter.exec(`update public.orders set status='cancelled' where id='${order}';`);await deny(`${identity(actor)}${call}`,/order_not_released/);
 await adapter.exec(`update public.orders set status='paid' where id='${order}';update public.fulfillment_locations set status='held' where id='${location}';`);
 await deny(`${identity(actor)}${call}`,/42501: fulfillment_packing_access_denied/);
 await adapter.exec(`update public.fulfillment_locations set status='active' where id='${location}';`);
 const race=async(sql,relation)=>adapter.withHeldSql(sql,async()=>{
  eq(await scalar(`select exists(select 1 from pg_locks where database=(select oid from pg_database where datname=current_database())
   and relation='${relation}'::regclass and mode='RowShareLock' and granted and pid<>pg_backend_pid());`),'true','Observe the holder before starting the contender.');
  const second=await adapter.spawnSql(`${identity(actor)}${call}`).done;eq(second.status,1,second.stdout);match(second.stderr,/40001: fulfillment_packing_snapshot_busy/);
 });
 await race(`select 1 from public.orders where id='${order}' for update`,'public.orders');
 await race(`select 1 from public.batches where id='${lines[0].batch_id}' for update`,'public.batches');
 await race(`select 1 from public.order_inventory_reservations where order_id='${order}' for update`,'public.order_inventory_reservations');
 await adapter.exec(`update public.fulfillment_location_assignments set status='disabled' where client_membership_id='ea300000-0000-4000-8000-000000000001';`);
 await deny(`${identity(actor)}${call}`,/42501: fulfillment_packing_access_denied/);
 await adapter.exec(`update public.fulfillment_location_assignments set status='active' where client_membership_id='ea300000-0000-4000-8000-000000000001';
  update public.bulk_warehouse_members set active=false where user_id='${actor}' and tenant_id='${owner}';`);
 await deny(`${identity(actor)}${call}`,/42501: fulfillment_packing_access_denied/);
 eq(await scalar(`select has_function_privilege('anon','public.read_fulfillment_packing_snapshot(uuid,uuid,uuid,uuid)','execute');`),'false');
 eq(await scalar(`select has_function_privilege('service_role','public.read_fulfillment_packing_snapshot(uuid,uuid,uuid,uuid)','execute');`),'false');
 eq(await scalar(`select has_function_privilege('authenticated','app_private.require_fulfillment_packing_source(uuid,uuid,uuid)','execute');`),'false');
 console.log(`Packing snapshot: ${checks} real-RPC/read-only/concurrency assertions passed.`);return checks;
}
