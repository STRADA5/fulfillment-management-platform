import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
// Runner-owned temporary loopback database only; never accepts a URL.
export async function runRepackOutputQualityRaces(adapter,here) {
 await adapter.exec(readFileSync(join(here,'repack-output-quality.sql'),'utf8').replace(/rollback;\s*$/i,'commit;'));
 const actor='df100000-0000-4000-8000-000000000001',buyer='df100000-0000-4000-8000-000000000003';
 const owner='df200000-0000-4000-8000-000000000001',location='df500000-0000-4000-8000-000000000001',account='dfe00000-0000-4000-8000-000000000001';
 const scalar=async sql=>(await adapter.exec(sql)).trim(),parse=out=>JSON.parse(out.split('\n').find(l=>l.startsWith('{')));
 const refs=JSON.parse(await scalar(`select jsonb_object_agg(r.receiving_reference,jsonb_build_object('batch',o.batch_id,'parent',r.batch_id,'time',b.updated_at))
  from app_private.fulfillment_package_repack_outputs o join app_private.fulfillment_package_repack_events e on e.id=o.event_id
  join app_private.fulfillment_package_receipts r on r.id=e.source_receipt_id join public.batches b on b.id=o.batch_id where o.units_per_pack=6;`));
 const identity=user=>`set role authenticated;set request.jwt.claim.role='authenticated';set request.jwt.claims='{"sub":"${user}","role":"authenticated"}';`;
 const key=n=>`dfa80000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const notice=`do $$begin raise notice 'RACE_LOCK_HELD';end$$;select pg_sleep(0.6);`;
 const data=JSON.stringify({decision:'release',package_count:1,inspection_reference:'RACE-OUTPUT-INSPECTION',review_notes:'Synthetic full output inspected',identity_checked:true,condition_checked:true,expiry_checked:true});
 const release=(name,n)=>`select public.review_fulfillment_repack_output_quality('${owner}',null,'${location}','${refs[name].batch}','${refs[name].time}',1,'${data}','${key(n)}');`;
 const race=async(firstSql,secondSql)=>{const first=adapter.spawnSql(`begin;${firstSql}commit;`);await first.waitLock();const second=adapter.spawnSql(`begin;${secondSql}commit;`);return Promise.all([first.done,second.done]);};
 let checks=0;const eq=(...v)=>{assert.equal(...v);checks++;},ne=(...v)=>{assert.notEqual(...v);checks++;},match=(...v)=>{assert.match(...v);checks++;};
 const [a,b]=await race(`${identity(actor)}select pg_advisory_xact_lock(hashtextextended('${actor}:${key(1)}',0));${notice}${release('RACE-SAME',1)}`,`${identity(actor)}${release('RACE-SAME',1)}`);
 eq(a.status,0,a.stderr);eq(b.status,0,b.stderr);eq(parse(a.stdout).quality_event_id,parse(b.stdout).quality_event_id);eq(parse(b.stdout).replayed,true);
 eq(await scalar(`select count(*) from public.fulfillment_stock_ledger where batch_id='${refs['RACE-SAME'].batch}';`),'1');
 const [c,d]=await race(`${identity(actor)}${release('RACE-COMPETE',2)}${notice}`,`${identity(actor)}${release('RACE-COMPETE',3)}`);
 eq(c.status,0,c.stderr);ne(d.status,0);match(d.stderr,/fulfillment_output_quality_already_reviewed/);
 const [e,f]=await race(`select 1 from public.batches where id='${refs['RACE-HOLD'].parent}' for update;${notice}update public.batches set status='recalled' where id='${refs['RACE-HOLD'].parent}';`,`${identity(actor)}${release('RACE-HOLD',4)}`);
 eq(e.status,0,e.stderr);ne(f.status,0);match(f.stderr,/fulfillment_output_quality_changed/);
 eq(await scalar(`select status||':'||quantity_available from public.batches where id='${refs['RACE-HOLD'].batch}';`),'quarantined:0');
 const [g,h]=await race(`${identity(actor)}${release('RACE-RELEASE-FIRST',5)}${notice}`,`update public.batches set status='recalled' where id='${refs['RACE-RELEASE-FIRST'].parent}';`);
 eq(g.status,0,g.stderr);eq(h.status,0,h.stderr);
 const blocked=await adapter.spawnSql(`select app_private.require_repack_output_sale_safe('${refs['RACE-RELEASE-FIRST'].batch}');`).done;
 ne(blocked.status,0);match(blocked.stderr,/fulfillment_output_parent_or_quality_hold/);
 const [i,j]=await race(`select pg_advisory_xact_lock(hashtextextended('${actor}:${key(6)}',0));${notice}update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';`,`${identity(actor)}${release('RACE-REVOKE',6)}`);
 eq(i.status,0,i.stderr);ne(j.status,0);match(j.stderr,/fulfillment_quality_manager_required/);
 const deniedReplay=await adapter.spawnSql(`${identity(actor)}${release('RACE-SAME',1)}`).done;ne(deniedReplay.status,0);match(deniedReplay.stderr,/fulfillment_quality_manager_required/);
 await adapter.exec(`update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';`);
 // Actual fictional customer checkout/cancellation; no production catalog.
 await adapter.exec(`insert into auth.users(id,email,email_confirmed_at) values('${buyer}','output-buyer@example.test',now());
 insert into public.profiles(id,email) values('${buyer}','output-buyer@example.test');
 insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) values('${owner}','standard','${actor}','Synthetic output checks');
 insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled) values('${owner}','output-races','Synthetic portal',true);
 insert into public.customers(id,tenant_id,email) values('dfc00000-0000-4000-8000-000000000002','${owner}','output-buyer@example.test');
 insert into public.customer_addresses(id,tenant_id,customer_id,line1,city,region,postal_code,country) values('dfd00000-0000-4000-8000-000000000001','${owner}','dfc00000-0000-4000-8000-000000000002','100 Fictional Road','Reno','NV','89501','US');
 insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,currency,shipping_cents,tax_basis_points,fulfillment_location_id)
 values('${account}','${owner}','dfc00000-0000-4000-8000-000000000002','dfd00000-0000-4000-8000-000000000001','Synthetic buyer',true,'USD',0,0,'${location}');
 insert into public.bulk_buyer_members(account_id,user_id) values('${account}','${buyer}');
 update public.products set status='active',public_visible=true where id='df600000-0000-4000-8000-000000000001';
 update public.product_variants set status='active',public_visible=true where product_id='df600000-0000-4000-8000-000000000001';`);
 for(const [n,name] of ['ORDER','SALE-RACE','DISPATCH'].entries()) {
  await adapter.exec(`${identity(actor)}${release(name,10+n)}`);
  await adapter.exec(`insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity)
   values('${account}','${owner}','df700000-0000-4000-8000-000000000006','${refs[name].batch}',100,1,1,1);`);
 }
 // Historical privileged fixture rows are not an application gateway bypass.
 // The child is still released/available after its parent was recalled above.
 await adapter.exec(`insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity)
   values('${account}','${owner}','df700000-0000-4000-8000-000000000006','${refs['RACE-RELEASE-FIRST'].batch}',100,1,1,1);`);
 const readCatalog=async()=>parse(await adapter.exec(`${identity(buyer)}select public.read_bulk_buyer_portal('output-races','${account}');`));
 const listed=(portal,name)=>portal.catalog.some(item=>item.batch_id===refs[name].batch);
 const state=()=>scalar(`select jsonb_build_array((select jsonb_agg(to_jsonb(b) order by id) from public.batches b),
  (select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b),(select count(*) from public.fulfillment_stock_ledger),
  (select count(*) from public.order_inventory_reservations),(select count(*) from public.orders),(select count(*) from public.payment_transactions),
  (select count(*) from public.bulk_buyer_audit),(select count(*) from public.fulfillment_access_request_receipts),
  (select count(*) from app_private.fulfillment_repack_parent_safety_events),(select count(*) from app_private.fulfillment_repack_output_quality_events));`);
 const beforeRead=await state(),initialCatalog=await readCatalog();eq(initialCatalog.status,'ready');
 for(const name of ['ORDER','SALE-RACE','DISPATCH'])eq(listed(initialCatalog,name),true);
 eq(listed(initialCatalog,'RACE-RELEASE-FIRST'),false);eq(await state(),beforeRead,'buyer listing creates no stock, safety, audit, request, order or payment writes');
 for(const role of ['authenticated','anon','service_role'])eq(await scalar(`select has_function_privilege('${role}','app_private.buyer_catalog_repack_lot_visible(uuid)','EXECUTE');`),'false');
 eq(await scalar(`select has_function_privilege('authenticated','public.read_bulk_buyer_portal(text,uuid)','EXECUTE');`),'true');
 for(const lock of [refs['SALE-RACE'].parent,refs['SALE-RACE'].batch])await adapter.withHeldSql(`select id from public.batches where id='${lock}' for update`,async()=>{
  const before=await state(),busy=await readCatalog();eq(busy.status,'ready');eq(listed(busy,'SALE-RACE'),false);eq(listed(busy,'DISPATCH'),true);eq(await state(),before);
 });
 eq(listed(await readCatalog(),'SALE-RACE'),true,'an unchanged lot can be listed again once contention ends');
 // Actual app reader consumes the real SQL response with no new/private fields.
 const {readCustomerPortal}=loadProduction('lib/customer-portal/data.ts',{'@/lib/supabase/server':{createSupabaseServerClient:async()=>({auth:{getUser:async()=>({data:{user:{id:buyer}}})},rpc:async(name,args)=>{
  eq(name,'read_bulk_buyer_portal');eq(args.p_portal_slug,'output-races');eq(args.p_account,account);return {data:await readCatalog()};
 }})},'next/navigation':{redirect:()=>{throw Error('Unexpected synthetic redirect');}}});
 const appCatalog=await readCustomerPortal('output-races',account);eq(listed(appCatalog,'RACE-RELEASE-FIRST'),false);eq(listed(appCatalog,'DISPATCH'),true);
 const order=(name,n)=>`select public.submit_bulk_buyer_order('${key(n)}','${account}','[{"variant_id":"df700000-0000-4000-8000-000000000006","batch_id":"${refs[name].batch}","quantity":1}]',100);`;
 const placed=parse(await adapter.exec(`${identity(buyer)}${order('ORDER',20)}`));
 eq(await scalar(`select quantity_available from public.batches where id='${refs.ORDER.batch}';`),'0');
 await adapter.exec(`update public.batches set status='recalled' where id='${refs.ORDER.parent}';`);
 const cancelled=parse(await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${placed.order_id}','${key(24)}');`));
 eq(cancelled.status,'cancelled');eq(await scalar(`select quantity_available from public.batches where id='${refs.ORDER.batch}';`),'1');
 eq(listed(await readCatalog(),'ORDER'),false,'restored child quantity cannot hide the parent recall');
 await adapter.exec(`${identity(buyer)}select public.cancel_bulk_buyer_order('${placed.order_id}','${key(24)}');`);
 eq(await scalar(`select count(*) from public.fulfillment_stock_ledger where batch_id='${refs.ORDER.batch}';`),'3');
 await adapter.exec(`update public.batches set status='available' where id='${refs.ORDER.parent}';`);
 eq(listed(await readCatalog(),'ORDER'),false,'clearing the status cannot reset the saved safety generation');
 const afterClear=await adapter.spawnSql(`${identity(buyer)}${order('ORDER',21)}`).done;ne(afterClear.status,0);match(afterClear.stderr,/fulfillment_output_parent_or_quality_hold/);
 const [k,l]=await race(`select 1 from public.batches where id='${refs['SALE-RACE'].parent}' for update;${notice}update public.batches set status='recalled' where id='${refs['SALE-RACE'].parent}';`,`${identity(buyer)}${order('SALE-RACE',22)}`);
 eq(k.status,0,k.stderr);ne(l.status,0);match(l.stderr,/40001: fulfillment_output_safety_busy/);
 eq(await scalar(`select quantity_available from public.batches where id='${refs['SALE-RACE'].batch}';`),'1');
 eq(await scalar(`select count(*) from public.order_inventory_reservations where batch_id='${refs['SALE-RACE'].batch}';`),'0');
 const [m,n]=await race(`${identity(buyer)}${order('DISPATCH',23)}${notice}`,`update public.batches set status='recalled' where id='${refs.DISPATCH.parent}';`);
 eq(m.status,0,m.stderr);eq(n.status,0,n.stderr);const dispatchOrder=parse(m.stdout).order_id;
 const dispatch=await adapter.spawnSql(`insert into public.shipments(tenant_id,order_id,status,carrier,tracking_number) values('${owner}','${dispatchOrder}','in_transit','Synthetic','SYN-1');`).done;
 ne(dispatch.status,0);match(dispatch.stderr,/fulfillment_output_parent_or_quality_hold/);
 eq(await scalar(`select count(*) from public.shipments where order_id='${dispatchOrder}';`),'0');
 eq(await scalar(`select quantity_available from public.batches where id='${refs.DISPATCH.batch}';`),'0','dispatch failure never deducts stock again');
 // Paid state is an explicit disposable fixture, not a payment-provider test.
 await adapter.exec(`insert into public.bulk_warehouse_members(tenant_id,user_id) values('${owner}','${actor}');
  -- Warehouse order reads additionally require an active provider/client
  -- workspace; receiving authority by itself is intentionally insufficient.
  insert into public.tenants(id,name,slug,support_email) values('df200000-0000-4000-8000-000000000002','Synthetic output provider','output-provider','provider@example.test');
  insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status,created_by)
   values('df800000-0000-4000-8000-000000000001','df200000-0000-4000-8000-000000000002','internal','active','${actor}');
  insert into public.fulfillment_provider_services(provider_id,service_key,status) values('df800000-0000-4000-8000-000000000001','fulfillment','enabled');
  insert into public.fulfillment_client_relationships(id,provider_id,client_tenant_id,status,requested_by,accepted_by,accepted_at)
   values('df900000-0000-4000-8000-000000000001','df800000-0000-4000-8000-000000000001','${owner}','active','${actor}','${actor}',now());
  insert into public.fulfillment_client_services(relationship_id,service_key,status) values('df900000-0000-4000-8000-000000000001','fulfillment','enabled');
  insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity)
  values('${account}','${owner}','df700000-0000-4000-8000-000000000006','${refs['RACE-SAME'].batch}',100,1,1,1);`);
 const goodOrder=parse(await adapter.exec(`${identity(buyer)}${order('RACE-SAME',30)}`)).order_id;
 await adapter.exec(`update public.orders set payment_status='paid',status='paid',compliance_hold=false where id in ('${goodOrder}','${dispatchOrder}');`);
 const packingBefore=await adapter.spawnSql(`${identity(actor)}select public.read_fulfillment_packing_sheet('${owner}','${goodOrder}');`).done;
 eq(packingBefore.status,0,packingBefore.stderr);
 // New packing preparation additionally needs the exact source and explicit
 // linked-workflow release. These are synthetic paid states, not payments.
 await adapter.exec(`update public.fulfillment_linked_orders set status='active',hold_code=null,version=version+1 where retail_order_id='${goodOrder}';`);
 const snapshotCall=`select public.read_fulfillment_packing_snapshot('${owner}',null,'${location}','${goodOrder}');`;
 const packingSnapshot=await adapter.spawnSql(`${identity(actor)}${snapshotCall}`).done;
 eq(packingSnapshot.status,0,packingSnapshot.stderr);
 const packingData=parse(packingSnapshot.stdout);
 eq(packingData.lines[0].sku,'REPACK-K6');eq(packingData.lines[0].allocated_packages,1);
 eq(packingData.lines[0].source_available_packages,0);eq(packingData.lines[0].batch_available_packages,0);
 eq(packingData.inventory_changed,false);eq(packingData.packing_saved,false);eq(packingData.confirmation_supported,false);
 const busyRead=await adapter.withHeldSql(`select 1 from public.batches where id='${refs['RACE-SAME'].parent}' for update`,
  async()=>await adapter.spawnSql(`${identity(actor)}${snapshotCall}`).done);
 ne(busyRead.status,0);match(busyRead.stderr,/40001: fulfillment_output_safety_busy/);
 eq(await scalar(`select count(*) from app_private.fulfillment_packing_events where order_id='${goodOrder}';`),'0');
 // A later recall must deny the new exact-reservation read too. The disposable
 // transaction rolls this scenario back before the existing dispatch checks.
 const recallRead=await adapter.spawnSql(`begin;update public.batches set status='recalled' where id='${refs['RACE-SAME'].parent}';${identity(actor)}${snapshotCall}rollback;`).done;
 ne(recallRead.status,0);match(recallRead.stderr,/fulfillment_output_parent_or_quality_hold/);
 const packLine=packingData.lines[0],packInput={reservation_id:packLine.reservation_id,order_item_id:packLine.order_item_id,variant_id:packLine.variant_id,batch_id:packLine.batch_id,sku:packLine.sku,
  expected_packed_packages:0,expected_reservation_updated_at:packLine.reservation_updated_at,expected_item_updated_at:packLine.item_updated_at,
  expected_batch_updated_at:packLine.batch_updated_at,expected_balance_version:packLine.balance_version,expected_link_version:packingData.linked_order_version,identity_checked:true,lot_checked:true};
 // Exercise current quality locks AFTER the mandatory original registration,
 // not an obsolete unregistered packing call that is correctly refused first.
 const packingStock=()=>scalar(`select jsonb_build_array((select to_jsonb(b) from public.batches b where id='${refs['RACE-SAME'].batch}'),
  (select jsonb_agg(to_jsonb(r) order by id) from public.order_inventory_reservations r where order_id='${goodOrder}'),
  (select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b where batch_id='${refs['RACE-SAME'].batch}'),
  (select jsonb_agg(to_jsonb(l) order by id) from public.fulfillment_stock_ledger l where batch_id='${refs['RACE-SAME'].batch}'));`);
 const stockBeforeRegistration=await packingStock();
 const registered=parse(await adapter.exec(`${identity(actor)}select public.register_fulfillment_packing_intent('${owner}',null,'${location}','${goodOrder}','${JSON.stringify(packInput)}','${key(50)}');`));
 eq(registered.intent.request_id,key(50));eq(registered.intent.actor_user_id,actor);eq(registered.intent.terminal,null);eq(registered.inventory_changed,false);
 eq(await packingStock(),stockBeforeRegistration,'registration cannot consume reserved packages or change stock');
 const packCall=`select public.confirm_fulfillment_packing_scan('${owner}',null,'${location}','${goodOrder}','${JSON.stringify(packInput)}','${key(50)}');`;
 const blockedPack=await adapter.withHeldSql(`select 1 from public.batches where id='${refs['RACE-SAME'].parent}' for update`,
  async()=>await adapter.spawnSql(`${identity(actor)}${packCall}`).done);
 ne(blockedPack.status,0);match(blockedPack.stderr,/40001: fulfillment_output_safety_busy/);
 eq(await scalar(`select count(*) from app_private.fulfillment_packing_events where order_id='${goodOrder}';`),'0');
 const recalledPack=await adapter.spawnSql(`begin;update public.batches set status='recalled' where id='${refs['RACE-SAME'].parent}';${identity(actor)}${packCall}rollback;`).done;
 ne(recalledPack.status,0);match(recalledPack.stderr,/fulfillment_output_parent_or_quality_hold/);
 eq(await scalar(`select count(*) from app_private.fulfillment_packing_intent_terminals where intent_id='${registered.intent.id}';`),'0','busy and recalled scans leave the original review prepared');
 const packed=await adapter.spawnSql(`${identity(actor)}${packCall}`).done;eq(packed.status,0,packed.stderr);
 eq(parse(packed.stdout).packed_packages_after,1);eq(parse(packed.stdout).inventory_changed,false);
 const packedReplay=await adapter.spawnSql(`${identity(actor)}${packCall}`).done;eq(packedReplay.status,0,packedReplay.stderr);
 eq(parse(packedReplay.stdout).replayed,true);eq(parse(packedReplay.stdout).packing_event_id,parse(packed.stdout).packing_event_id);
 eq(await scalar(`select count(*) from app_private.fulfillment_packing_intent_terminals where intent_id='${registered.intent.id}' and status='saved';`),'1');
 eq(await scalar(`select count(*) from app_private.fulfillment_packing_events where order_id='${goodOrder}';`),'1','registered replay cannot pack the output twice');
 eq(await packingStock(),stockBeforeRegistration,'packing and its exact replay do not deduct stock again');
 const shipment=await adapter.spawnSql(`${identity(actor)}select public.record_bulk_warehouse_shipment('${goodOrder}','${key(31)}','Synthetic','SYN-TRACK-1');`).done;
 eq(shipment.status,0,shipment.stderr);
 eq(await scalar(`select quantity_available from public.batches where id='${refs['RACE-SAME'].batch}';`),'0','tracking consumes no second package');
 eq(await scalar(`select count(*) from public.fulfillment_stock_ledger where batch_id='${refs['RACE-SAME'].batch}';`),'2','only opening and order reservation deducted stock');
 const shipmentReplay=await adapter.spawnSql(`${identity(actor)}select public.record_bulk_warehouse_shipment('${goodOrder}','${key(31)}','Synthetic','SYN-TRACK-1');`).done;
 eq(shipmentReplay.status,0,shipmentReplay.stderr);eq(await scalar(`select count(*) from public.shipments where order_id='${goodOrder}';`),'1');
 const deniedTracking=await adapter.spawnSql(`${identity(actor)}select public.record_bulk_warehouse_shipment('${dispatchOrder}','${key(32)}','Synthetic','SYN-TRACK-2');`).done;
 ne(deniedTracking.status,0);match(deniedTracking.stderr,/fulfillment_output_parent_or_quality_hold/);
 const deniedPacking=await adapter.spawnSql(`${identity(actor)}select public.read_fulfillment_packing_sheet('${owner}','${dispatchOrder}');`).done;
 ne(deniedPacking.status,0);match(deniedPacking.stderr,/fulfillment_output_parent_or_quality_hold/);
 await adapter.exec(`update public.batches set status='recalled' where id='${refs['RACE-SAME'].parent}';`);
 const amendShipment=await adapter.spawnSql(`update public.shipments set tracking_number='SYN-REPLACEMENT' where id='${key(31)}';`).done;
 ne(amendShipment.status,0);match(amendShipment.stderr,/fulfillment_output_parent_or_quality_hold/);
 await adapter.exec(`update public.shipments set status='delivered',delivered_at=now() where id='${key(31)}';`);
 eq(await scalar(`select status from public.shipments where id='${key(31)}';`),'delivered','later recall cannot prevent recording a real historical delivery');
 await adapter.exec(`update public.batches set status='held' where id='${refs.ORDER.batch}';`);
 const clearChild=await adapter.spawnSql(`update public.batches set status='depleted' where id='${refs.ORDER.batch}';`).done;
 ne(clearChild.status,0);match(clearChild.stderr,/fulfillment_repack_output_release_unavailable/);
 const otherChannel=await adapter.spawnSql(`select app_private.apply_fulfillment_stock_delta('${owner}',null,'${location}','${refs.ORDER.batch}',-1,'pos_sale','pos_sale',gen_random_uuid(),gen_random_uuid(),'${actor}');`).done;
 ne(otherChannel.status,0);match(otherChannel.stderr,/fulfillment_repack_output_purchase_only/);
 const transfer=await adapter.spawnSql(`${identity(actor)}select public.request_fulfillment_transfer('${location}','df500000-0000-4000-8000-000000000002',false,
  '[{"batch_id":"${refs['RACE-COMPETE'].batch}","quantity":1}]','${key(40)}');`).done;
 ne(transfer.status,0);match(transfer.stderr,/fulfillment_repack_output_purchase_only/);
 eq(await scalar(`select count(*) from public.fulfillment_transfers;`),'0','unsupported transfer rolls back its header as well');
 console.log(`Output quality races and actual checkout: same/competing keys, recall/release winners, revoked replay, purchase/cancellation/dispatch safety (${checks} assertions).`);return checks;
}
