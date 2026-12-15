import assert from 'node:assert/strict';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
// Called only inside the existing runner-owned packing clone, never a hosted target.
export async function runPackingRecoveryContracts(adapter,{owner,actor,other,location,order}){
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},ok=(...v)=>{assert.ok(...v);checks++;};
 const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{'))),read=async(sql,user=actor)=>parse(await adapter.exec(identity(user)+sql));
 const list=(id=order,cursor='null,null')=>`select public.list_fulfillment_packing_confirmations('${owner}','${id}',${cursor});`;
 const scalar=async sql=>(await adapter.exec(sql)).trim();
 const deny=async(sql,pattern)=>{const r=await adapter.spawnSql(sql).done;eq(r.status,1,r.stdout);ok(pattern.test(r.stderr),r.stderr);};
 const {PackingRecoveryIndexSchema}=loadProduction('lib/fulfillment-inventory/packing-recovery-contracts.ts');
 const first=await read(list());PackingRecoveryIndexSchema.parse(first);checks++;
 eq(first.actor_user_id,actor);eq(first.order_id,order);eq(first.items.length,4);eq(first.read_only,true);eq(first.inventory_changed,false);
 const colleague=await read(list(),other);eq(colleague.items.length,1);ok(!first.items.some(i=>i.event_id===colleague.items[0].event_id));
 for(const i of first.items){
  const e=await read(`select public.read_fulfillment_packing_confirmation('${owner}',null,'${location}','${order}','${i.event_id}');`);
  eq(e.request_id,i.request_id);eq(e.result.sku,i.sku);eq(e.result.packed_packages_after,i.packed_packages_after);
 }
 await deny(identity(actor)+list('00000000-0000-4000-8000-000000000999'),/42501/);
 for(const cursor of [`null,'00000000-0000-4000-8000-000000000001'`,`'infinity',gen_random_uuid()`,`'10000-01-01',gen_random_uuid()`])await deny(identity(actor)+list(order,cursor),/22023/);
 await adapter.exec(`update public.orders set compliance_hold=true where id='${order}';`);eq((await read(list())).items.length,4);
 await adapter.exec(`update public.orders set compliance_hold=false where id='${order}';update public.bulk_warehouse_members set active=false where user_id='${actor}' and tenant_id='${owner}';`);
 await deny(identity(actor)+list(),/42501/);
 await adapter.exec(`update public.bulk_warehouse_members set active=true where user_id='${actor}' and tenant_id='${owner}';`);

 // Actual received/released/reserved fictional stock, not raw fabricated events.
 // Reuse the fixture's existing Single SKU, with a genuinely new received lot.
 // Creating another product here would contaminate the following label group's
 // unchanged four-SKU expectation because this packing clone is shared.
 const pack=parse(await adapter.exec(`select jsonb_build_object('variant_id',v.id) from public.product_variants v
  join app_private.fulfillment_variant_packs p on p.variant_id=v.id join app_private.fulfillment_product_families f on f.product_id=v.product_id
  where f.family_code='PACK' and p.units_per_pack=1 and f.tenant_id='${owner}';`));
 const variant=pack.variant_id;
 const receipt=await read(`select public.receive_fulfillment_product_packages('${owner}',null,'${location}','{"variant_id":"${variant}","receiving_reference":"HISTORY-PAGING","supplier_lot_number":"SYN-HISTORY","package_count":52,"manufactured_at":"2025-01-01","expires_at":"2099-12-31"}',gen_random_uuid());`);
 const stamp=await scalar(`select updated_at::text from public.batches where id='${receipt.batch_id}';`);
 await adapter.exec(identity(actor)+`select public.review_fulfillment_package_quality('${owner}',null,'${location}','${receipt.receipt_id}','${stamp}',
  '{"decision":"release","package_count":52,"inspection_reference":"SYN-HISTORY-RELEASE","review_notes":"Synthetic history batch inspected","identity_checked":true,"condition_checked":true,"expiry_checked":true}',gen_random_uuid());`);
 const account=await scalar(`select id from public.bulk_buyer_accounts where tenant_id='${owner}';`);
 await adapter.exec(`insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity)
   values('${account}','${owner}','${variant}','${receipt.batch_id}',100,1,1,52);`);
 const buyer='cb100000-0000-4000-8000-000000000002';
 const fresh=await read(`select public.submit_bulk_buyer_order(gen_random_uuid(),'${account}','[{"variant_id":"${variant}","batch_id":"${receipt.batch_id}","quantity":52}]',5200);`,buyer),historyOrder=fresh.order_id;
 await adapter.exec(`update public.orders set payment_status='paid',status='paid' where id='${historyOrder}';update public.fulfillment_linked_orders set status='active',hold_code=null,version=version+1 where retail_order_id='${historyOrder}';`);
 const scope=`'${owner}',null,'${location}','${historyOrder}'`;
 const confirmLoop=(from,to)=>`do $$declare s jsonb;l jsonb;d jsonb;i integer;begin for i in ${from}..${to} loop
  s:=public.read_fulfillment_packing_verification(${scope});l:=s->'lines'->0;
  d:=jsonb_build_object('reservation_id',l->'reservation_id','order_item_id',l->'order_item_id','variant_id',l->'variant_id','batch_id',l->'batch_id','sku',l->'sku',
   'expected_packed_packages',l->'packed_packages','expected_reservation_updated_at',l->'reservation_updated_at','expected_item_updated_at',l->'item_updated_at',
   'expected_batch_updated_at',l->'batch_updated_at','expected_balance_version',l->'balance_version','expected_link_version',s->'linked_order_version','identity_checked',true,'lot_checked',true);
  perform public.confirm_fulfillment_packing_scan(${scope},d,('ee900000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid);end loop;end$$;`;
 await adapter.withCommittedSql(identity(actor)+confirmLoop(1,1),async()=>{
  eq((await read(list(historyOrder))).items.length,0,'uncommitted confirmation remains invisible; absence cannot authorize replacement');
 });
 eq((await read(list(historyOrder))).items.length,1,'the original operation becomes discoverable after commit');
 await adapter.exec(identity(actor)+confirmLoop(2,52));
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(e) order by id) from app_private.fulfillment_packing_events e where order_id='${historyOrder}'),
  (select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r where order_id='${historyOrder}'),
  (select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b where batch_id='${receipt.batch_id}'),
  (select count(*) from public.fulfillment_access_request_receipts),(select count(*) from public.fulfillment_stock_ledger));`);
 const before=await state(),page=await read(list(historyOrder));PackingRecoveryIndexSchema.parse(page);checks++;
 eq(page.items.length,50);ok(page.next_cursor);eq(page.items[49].event_id,page.next_cursor.event_id);
 const older=await read(list(historyOrder,`'${page.next_cursor.recorded_at}','${page.next_cursor.event_id}'`));PackingRecoveryIndexSchema.parse(older);checks++;
 eq(older.items.length,2);eq(older.next_cursor,null);eq(new Set([...page.items,...older.items].map(i=>i.event_id)).size,52);
 for(const i of [...page.items,...older.items]){ok(/^\d{4}-.+\.\d{6}Z$/.test(i.recorded_at));eq(i.sku,'PACK-S1');}
 const newest=page.items[0];eq((await read(list(historyOrder,`'${newest.recorded_at}','${newest.event_id}'`))).items[0].event_id,page.items[1].event_id);
 eq((await read(list(historyOrder),other)).items.length,0,'other authorized packer cannot discover this actor’s operations');
 let rpcCalls=0;
 const {readPackingRecovery}=loadProduction('lib/fulfillment-inventory/packing-recovery.ts',{'@/lib/fulfillment-inventory/packing-evidence':{getPackingEvidenceSession:async()=>({user:{id:actor},client:{rpc:async(name,args)=>{
  rpcCalls++;eq(name,'list_fulfillment_packing_confirmations');eq(args.p_order,historyOrder);eq(args.p_owner,owner);
  return {data:await read(list(args.p_order,args.p_before_at?`'${args.p_before_at}','${args.p_before_id}'`:'null,null'))};
 }}})}});
 const actual=await readPackingRecovery({client:owner,order:historyOrder});eq(actual.index?.items.length,50);eq(rpcCalls,1);
 eq(await state(),before,'history reads never mutate packing events, receipts, reservation, stock or ledger');
 for(const role of ['anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','public.list_fulfillment_packing_confirmations(uuid,uuid,timestamptz,uuid)','execute');`),'false');
 eq(await scalar(`select has_function_privilege('authenticated','app_private.packing_confirmation_request_bound(app_private.fulfillment_packing_events)','execute');`),'false');
 console.log(`Packing recovery: ${checks} real committed-history/isolation/paging/no-write assertions passed.`);return checks;
}
