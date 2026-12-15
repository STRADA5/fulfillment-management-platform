-- Synthetic Suite source regression; installation admin fixture adapted.
begin;

set local search_path=public;
select no_plan();

insert into auth.users(id,email,email_confirmed_at) values
 ('fc100000-0000-4000-8000-000000000001','platform2a@example.test',now()),
 ('fc100000-0000-4000-8000-000000000002','provider2a@example.test',now()),
 ('fc100000-0000-4000-8000-000000000003','owner2a@example.test',now()),
 ('fc100000-0000-4000-8000-000000000004','manager2a@example.test',now()),
 ('fc100000-0000-4000-8000-000000000005','outsider2a@example.test',now());
insert into public.profiles(id,email) select id,email from auth.users where id::text like 'fc100000-%';
insert into public.tenants(id,name,slug,support_email,plan_key,subscription_status) values
 ('fc200000-0000-4000-8000-000000000001','Provider 2A','provider-2a','provider2a@example.test','launch','trialing'),
 ('fc200000-0000-4000-8000-000000000002','Client 2A','client-2a','client2a@example.test','launch','trialing');
-- Explicit synthetic pricing approval; no production/bootstrap seed.
insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) select id,case when slug='strada-vitality' then 'organization_tier' else 'standard' end,(select id from auth.users order by id limit 1),'synthetic-test-only' from public.tenants on conflict do nothing;

insert into app_private.installation_administrators(user_id,approval_reference,status) values('fc100000-0000-4000-8000-000000000001','owner','active');
insert into public.tenant_members(tenant_id,user_id,role,status,access_origin)
values('fc200000-0000-4000-8000-000000000002','fc100000-0000-4000-8000-000000000003','owner','active','tenant');
insert into public.products(id,tenant_id,name,slug,classification,status,public_visible) values
 ('fc400000-0000-4000-8000-000000000001','fc200000-0000-4000-8000-000000000001','Provider item','provider-item','supplement','active',false),
 ('fc400000-0000-4000-8000-000000000002','fc200000-0000-4000-8000-000000000002','Client item','client-item','supplement','active',false);
insert into public.product_variants(id,tenant_id,product_id,sku,name,status) values
 ('fc500000-0000-4000-8000-000000000001','fc200000-0000-4000-8000-000000000001','fc400000-0000-4000-8000-000000000001','PROVIDER-SKU','Default','active'),
 ('fc500000-0000-4000-8000-000000000002','fc200000-0000-4000-8000-000000000002','fc400000-0000-4000-8000-000000000002','CLIENT-SKU','Default','active');
insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available) values
 ('fc600000-0000-4000-8000-000000000001','fc200000-0000-4000-8000-000000000001','fc400000-0000-4000-8000-000000000001','fc500000-0000-4000-8000-000000000001','SUPPLIER-LOT','available',8,8),
 ('fc600000-0000-4000-8000-000000000002','fc200000-0000-4000-8000-000000000002','fc400000-0000-4000-8000-000000000002','fc500000-0000-4000-8000-000000000002','CLIENT-LOT','available',10,6),
 ('fc600000-0000-4000-8000-000000000003','fc200000-0000-4000-8000-000000000002','fc400000-0000-4000-8000-000000000002','fc500000-0000-4000-8000-000000000002','RECEIVING-LOT','quarantined',0,0);
insert into public.orders(id,tenant_id,order_number,status,payment_status,currency,subtotal_cents,total_cents) values
 ('fca00000-0000-4000-8000-000000000001','fc200000-0000-4000-8000-000000000002','LOCAL-1','delivered','paid','USD',2000,2000),
 ('fca00000-0000-4000-8000-000000000002','fc200000-0000-4000-8000-000000000002','WAREHOUSE-1','paid','paid','USD',2000,2000),
 ('fca00000-0000-4000-8000-000000000003','fc200000-0000-4000-8000-000000000002','SUPPLIER-RETAIL-1','paid','paid','USD',1000,1000),
 ('fca00000-0000-4000-8000-000000000004','fc200000-0000-4000-8000-000000000001','SUPPLIER-PO-1','awaiting_payment','paid','USD',600,600);
insert into public.order_items(id,tenant_id,order_id,product_id,variant_id,batch_id,product_name,sku,quantity,unit_price_cents,total_cents) values
 ('fcb00000-0000-4000-8000-000000000001','fc200000-0000-4000-8000-000000000002','fca00000-0000-4000-8000-000000000001','fc400000-0000-4000-8000-000000000002','fc500000-0000-4000-8000-000000000002','fc600000-0000-4000-8000-000000000002','Client item','CLIENT-SKU',2,1000,2000),
 ('fcb00000-0000-4000-8000-000000000002','fc200000-0000-4000-8000-000000000002','fca00000-0000-4000-8000-000000000002','fc400000-0000-4000-8000-000000000002','fc500000-0000-4000-8000-000000000002','fc600000-0000-4000-8000-000000000002','Client item','CLIENT-SKU',2,1000,2000),
 ('fcb00000-0000-4000-8000-000000000003','fc200000-0000-4000-8000-000000000002','fca00000-0000-4000-8000-000000000003','fc400000-0000-4000-8000-000000000002','fc500000-0000-4000-8000-000000000002',null,'Client item','CLIENT-SKU',1,1000,1000),
 ('fcb00000-0000-4000-8000-000000000004','fc200000-0000-4000-8000-000000000001','fca00000-0000-4000-8000-000000000004','fc400000-0000-4000-8000-000000000001','fc500000-0000-4000-8000-000000000001','fc600000-0000-4000-8000-000000000001','Provider item','PROVIDER-SKU',1,600,600);
insert into public.order_inventory_reservations(tenant_id,order_id,order_item_id,batch_id,quantity,status,expires_at) values
 ('fc200000-0000-4000-8000-000000000002','fca00000-0000-4000-8000-000000000001','fcb00000-0000-4000-8000-000000000001','fc600000-0000-4000-8000-000000000002',2,'allocated','infinity'),
 ('fc200000-0000-4000-8000-000000000002','fca00000-0000-4000-8000-000000000002','fcb00000-0000-4000-8000-000000000002','fc600000-0000-4000-8000-000000000002',2,'allocated','infinity');

select ok(not has_table_privilege('authenticated','public.fulfillment_locations','SELECT,INSERT,UPDATE,DELETE'),'location rows are private');
select ok(not has_table_privilege('service_role','public.fulfillment_sku_mappings','SELECT,INSERT,UPDATE,DELETE'),'service role cannot bypass SKU workflow');
select ok(not has_function_privilege('authenticated','app_private.has_fulfillment_client_capability(uuid,uuid,text)','EXECUTE'),'capability helper is private');
create temporary table refs(key text primary key,id uuid not null);
grant select,insert,update,delete on refs to authenticated;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fc100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into refs values('provider',(public.register_fulfillment_provider('fc200000-0000-4000-8000-000000000001','external',array['fulfillment','wholesale'],'fc300000-0000-4000-8000-000000000001')->>'provider_id')::uuid);
insert into refs values('pi',(public.invite_fulfillment_staff('provider',(select id from refs where key='provider'),null,'provider2a@example.test','provider_manager',now()+interval '30 days','fc300000-0000-4000-8000-000000000002')->>'invitation_id')::uuid);
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fc100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
insert into refs values('pm',(public.accept_fulfillment_staff_invitation((select id from refs where key='pi'),1,'fc300000-0000-4000-8000-000000000003')->>'membership_id')::uuid);
insert into refs values('rel',(public.request_fulfillment_client_relationship((select id from refs where key='provider'),'fc200000-0000-4000-8000-000000000002',array['fulfillment','wholesale'],'fc300000-0000-4000-8000-000000000004')->>'relationship_id')::uuid);
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fc100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select public.accept_fulfillment_client_relationship((select id from refs where key='rel'),1,'fc300000-0000-4000-8000-000000000005');
insert into refs values('mi',(public.invite_fulfillment_staff('client',null,'fc200000-0000-4000-8000-000000000002','manager2a@example.test','client_manager',now()+interval '30 days','fc300000-0000-4000-8000-000000000006')->>'invitation_id')::uuid);
insert into refs values('store',(public.create_fulfillment_location('client',null,'fc200000-0000-4000-8000-000000000002','store','STORE-1','Main store','America/Chicago','{"name":"Main store","line1":"100 Main St","city":"Reno","region":"NV","postal_code":"89501","country_code":"US"}','fc300000-0000-4000-8000-000000000007')->>'location_id')::uuid);
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fc100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
insert into refs values('cm',(public.accept_fulfillment_staff_invitation((select id from refs where key='mi'),1,'fc300000-0000-4000-8000-000000000008')->>'membership_id')::uuid);
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fc100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
insert into refs values('warehouse',(public.create_fulfillment_location('provider',(select id from refs where key='provider'),null,'warehouse','WH-1','Main warehouse','America/Chicago','{"name":"Main warehouse","line1":"200 Warehouse Rd","city":"Reno","region":"NV","postal_code":"89502"}','fc300000-0000-4000-8000-000000000009')->>'location_id')::uuid);
insert into refs values('mapping',(public.propose_fulfillment_sku_mapping((select id from refs where key='rel'),'fc500000-0000-4000-8000-000000000001','fc500000-0000-4000-8000-000000000002','fc300000-0000-4000-8000-000000000010')->>'mapping_id')::uuid);
select throws_ok(format($$select public.decide_fulfillment_sku_mapping(%L::uuid,'active',1,'fc300000-0000-4000-8000-000000000011')$$,(select id from refs where key='mapping')),'42501','fulfillment_client_catalog_required','provider cannot activate SKU mapping');
select throws_ok($$select public.create_fulfillment_location('client',null,'fc200000-0000-4000-8000-000000000002','store','BAD','Bad store','America/Chicago','{"name":"Bad","line1":"1 Bad St","city":"Reno","region":"NV","postal_code":"89501"}','fc300000-0000-4000-8000-000000000012')$$,'42501','fulfillment_client_settings_required','provider cannot create client location');
insert into refs values('wa',(public.set_fulfillment_location_assignment((select id from refs where key='warehouse'),'provider',(select id from refs where key='pm'),'manager','active',null,'fc300000-0000-4000-8000-000000000013')->>'assignment_id')::uuid);
select throws_ok(format($$select public.set_fulfillment_location_assignment(%L::uuid,'provider',%L::uuid,'viewer','active',99,'fc300000-0000-4000-8000-000000000014')$$,(select id from refs where key='warehouse'),(select id from refs where key='pm')),'40001','fulfillment_location_assignment_changed','stale assignment fails closed');
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fc100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select lives_ok(format($$select public.decide_fulfillment_sku_mapping(%L::uuid,'active',1,'fc300000-0000-4000-8000-000000000015')$$,(select id from refs where key='mapping')),'client manager activates SKU mapping');
select lives_ok(format($$select public.set_fulfillment_location_assignment(%L::uuid,'client',%L::uuid,'manager','active',null,'fc300000-0000-4000-8000-000000000016')$$,(select id from refs where key='store'),(select id from refs where key='cm')),'client manager assigns client member');
select is(jsonb_array_length(public.read_fulfillment_inventory_configuration(null,'fc200000-0000-4000-8000-000000000002')->'locations'),1,'client lists only client locations');
select is(public.read_fulfillment_inventory_configuration(null,'fc200000-0000-4000-8000-000000000002')->'mappings'->0->>'status','active','client sees confirmed mapping');
select lives_ok(format($$select public.initialize_fulfillment_batch_stock('fc200000-0000-4000-8000-000000000002',null,%L::uuid,'fc600000-0000-4000-8000-000000000002','fc300000-0000-4000-8000-000000000017')$$,(select id from refs where key='store')),'client initializes existing available batch stock');
insert into refs values('custody',(public.request_fulfillment_transfer((select id from refs where key='store'),(select id from refs where key='warehouse'),false,'[{"batch_id":"fc600000-0000-4000-8000-000000000002","quantity":4}]','fc300000-0000-4000-8000-000000000018')->>'transfer_id')::uuid);
select lives_ok(format($$select public.dispatch_fulfillment_transfer(%L::uuid,1,'fc300000-0000-4000-8000-000000000019')$$,(select id from refs where key='custody')),'assigned source manager dispatches custody transfer');
reset role;
insert into refs select 'custody-line',id from public.fulfillment_transfer_lines where transfer_id=(select id from refs where key='custody');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fc100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select lives_ok(format($$select public.receive_fulfillment_transfer(%L::uuid,2,jsonb_build_array(jsonb_build_object('line_id',%L::uuid,'quantity_received',4)),'fc300000-0000-4000-8000-000000000020')$$,(select id from refs where key='custody'),(select id from refs where key='custody-line')),'assigned warehouse manager receives custody transfer');
select lives_ok(format($$select public.initialize_fulfillment_batch_stock('fc200000-0000-4000-8000-000000000001',%L::uuid,%L::uuid,'fc600000-0000-4000-8000-000000000001','fc300000-0000-4000-8000-000000000021')$$,(select id from refs where key='provider'),(select id from refs where key='warehouse')),'provider initializes supplier-owned stock');
insert into refs values('title',(public.request_fulfillment_transfer((select id from refs where key='warehouse'),(select id from refs where key='store'),true,
 jsonb_build_array(jsonb_build_object('batch_id','fc600000-0000-4000-8000-000000000001','destination_batch_id','fc600000-0000-4000-8000-000000000003','quantity',3)),
 'fc300000-0000-4000-8000-000000000022')->>'transfer_id')::uuid);
select lives_ok(format($$select public.dispatch_fulfillment_transfer(%L::uuid,1,'fc300000-0000-4000-8000-000000000023')$$,(select id from refs where key='title')),'provider dispatches explicitly approved title transfer');
reset role;
insert into refs select 'title-line',id from public.fulfillment_transfer_lines where transfer_id=(select id from refs where key='title');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fc100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select lives_ok(format($$select public.receive_fulfillment_transfer(%L::uuid,2,jsonb_build_array(jsonb_build_object('line_id',%L::uuid,'quantity_received',3)),'fc300000-0000-4000-8000-000000000024')$$,(select id from refs where key='title'),(select id from refs where key='title-line')),'client receives title into mapped quarantine batch');
reset role;
select is((select quantity_received from public.batches where id='fc600000-0000-4000-8000-000000000003'),3,'title receipt increases quarantined client batch received quantity');
select is((select quantity_available from public.batches where id='fc600000-0000-4000-8000-000000000003'),0,'title receipt does not make quarantined stock sellable');
select is((select sum(quantity_on_hand)::integer from public.fulfillment_stock_balances where batch_id='fc600000-0000-4000-8000-000000000002'),10,'custody move preserves total client on-hand stock');
select is((select status from public.fulfillment_transfers where id=(select id from refs where key='title')),'received','full title receipt reaches received state');
select throws_ok($$update public.fulfillment_stock_ledger set quantity_delta=999$$,'42501','fulfillment_immutable_record','stock ledger cannot be rewritten');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fc100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
insert into refs values('split',(public.register_fulfillment_order_split(
 'fc200000-0000-4000-8000-000000000002',
 jsonb_build_array(
  jsonb_build_object('order_id','fca00000-0000-4000-8000-000000000001','stock_source_location_id',(select id from refs where key='store'),'fulfillment_method','local_handover'),
  jsonb_build_object('order_id','fca00000-0000-4000-8000-000000000002','stock_source_location_id',(select id from refs where key='warehouse'),'fulfillment_method','shipment')
 ),'fc300000-0000-4000-8000-000000000025')->>'split_group_id')::uuid);
insert into refs values('local-link',(public.link_fulfillment_order_workflow(
 'fc200000-0000-4000-8000-000000000002','fca00000-0000-4000-8000-000000000001','local',null,null,null,null,
 (select id from refs where key='split'),(select id from refs where key='store'),'local_handover','fc300000-0000-4000-8000-000000000026')->>'linked_order_id')::uuid);
insert into refs values('warehouse-link',(public.link_fulfillment_order_workflow(
 'fc200000-0000-4000-8000-000000000002','fca00000-0000-4000-8000-000000000002','client_warehouse',(select id from refs where key='provider'),
 (select id from refs where key='rel'),null,null,(select id from refs where key='split'),(select id from refs where key='warehouse'),'shipment',
 'fc300000-0000-4000-8000-000000000027')->>'linked_order_id')::uuid);
insert into refs values('supplier-link',(public.link_fulfillment_order_workflow(
 'fc200000-0000-4000-8000-000000000002','fca00000-0000-4000-8000-000000000003','supplier_owned',(select id from refs where key='provider'),
 (select id from refs where key='rel'),'fca00000-0000-4000-8000-000000000004',null,null,(select id from refs where key='warehouse'),'shipment',
 'fc300000-0000-4000-8000-000000000028')->>'linked_order_id')::uuid);
select is(jsonb_array_length(public.read_fulfillment_linked_orders('fc200000-0000-4000-8000-000000000002')),3,'client reads all three explicit fulfillment workflows');
select lives_ok(format($$select public.receive_fulfillment_return(%L::uuid,%L::uuid,
 jsonb_build_array(jsonb_build_object('order_item_id','fcb00000-0000-4000-8000-000000000001','destination_batch_id','fc600000-0000-4000-8000-000000000003','quantity',1)),
 'fc300000-0000-4000-8000-000000000029')$$,(select id from refs where key='local-link'),(select id from refs where key='store')),
 'client return receiver quarantines returned stock without a payment mutation');
reset role;

select is((select status from public.fulfillment_linked_orders where id=(select id from refs where key='local-link')),'review_required','return places linked workflow into review');
select is((select hold_code from public.fulfillment_linked_orders where id=(select id from refs where key='local-link')),'return_review','return records the explicit review reason');
select is((select quantity_received from public.batches where id='fc600000-0000-4000-8000-000000000003'),4,'return increments quarantined received quantity');
select is((select quantity_available from public.batches where id='fc600000-0000-4000-8000-000000000003'),0,'returned quarantine stock remains unavailable');
select is((select count(*)::integer from public.fulfillment_order_obligations where linked_order_id=(select id from refs where key='supplier-link')),3,'supplier-owned workflow records retail procurement and unpriced fee obligations separately');
select is((select hold_code from public.fulfillment_linked_orders where id=(select id from refs where key='supplier-link')),'stock_mismatch','supplier-owned workflow fails closed when retail stock is not reserved at source');
update public.orders set status='cancelled' where id='fca00000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fc100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select lives_ok(format($$select public.record_fulfillment_link_cancellation(%L::uuid,1,'fc300000-0000-4000-8000-000000000030')$$,
 (select id from refs where key='supplier-link')),'retail cancellation updates the link without cancelling procurement');
reset role;
select is((select status from public.fulfillment_order_obligations where linked_order_id=(select id from refs where key='supplier-link') and obligation_kind='procurement'),
 'provider_observed','retail cancellation leaves procurement obligation unchanged');
select throws_ok($$update public.fulfillment_linked_order_events set evidence='{}'::jsonb$$,'42501','fulfillment_immutable_record','linked-order events cannot be rewritten');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fc100000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select throws_ok($$select public.read_fulfillment_inventory_configuration(null,'fc200000-0000-4000-8000-000000000002')$$,'42501','fulfillment_client_settings_required','outsider cannot read configuration');
reset role;

select is((select count(*)::integer from public.order_inventory_reservations where tenant_id::text like 'fc200000-%'),2,'Phase 2 preserves existing retail reservations without creating procurement reservations');
select is((select count(*)::integer from public.payment_transactions where tenant_id::text like 'fc200000-%'),0,'Phase 2 creates no payment transactions');
select is((select count(*)::integer from public.tenant_members where tenant_id='fc200000-0000-4000-8000-000000000002'),1,'Phase 2 creates no Suite seats');
select * from finish();
rollback;
