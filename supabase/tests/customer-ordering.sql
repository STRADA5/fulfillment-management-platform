-- Real PostgreSQL transactions and permissions, synthetic records only.
begin;
set local search_path=public;
select set_config('request.jwt.claim.role','authenticated',true);
select ok(not has_table_privilege('anon','public.bulk_buyer_access_requests','SELECT'), 'customer request table is private');
select ok(not has_function_privilege('anon','public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)','EXECUTE'), 'anonymous order execution denied');
select ok(not has_function_privilege('service_role','public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)','EXECUTE'), 'service cannot impersonate a customer');
select ok(not has_function_privilege('authenticated','app_private.require_customer_portal_actor()','EXECUTE'), 'customer identity helper is private');

insert into auth.users(id,email,email_confirmed_at) values
 ('cb100000-0000-4000-8000-000000000001','seller@example.test',now()),
 ('cb100000-0000-4000-8000-000000000002','buyer@example.test',now()),
 ('cb100000-0000-4000-8000-000000000003','outsider@example.test',now()),
 ('cb100000-0000-4000-8000-000000000004','unverified@example.test',null);
insert into public.profiles(id,email) select id,email from auth.users where id::text like 'cb100000-%';
insert into public.tenants(id,name,slug,support_email) values
 ('cb200000-0000-4000-8000-000000000001','Customer test business','customer-test','seller@example.test');
insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values
 ('cb200000-0000-4000-8000-000000000001','cb100000-0000-4000-8000-000000000001','owner','active','tenant');
insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) values
 ('cb200000-0000-4000-8000-000000000001','standard','cb100000-0000-4000-8000-000000000001','synthetic test');
insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled) values
 ('cb200000-0000-4000-8000-000000000001','customer-test','Customer test business',true);
-- Explicit synthetic warehouse assignment; ownership alone confers no staff access.
insert into public.bulk_warehouse_members(tenant_id,user_id,active) values
 ('cb200000-0000-4000-8000-000000000001','cb100000-0000-4000-8000-000000000001',true);
insert into public.fulfillment_location_addresses(id,name,line1,city,region,postal_code) values
 ('cb300000-0000-4000-8000-000000000001','Test store','1 Test St','Reno','NV','89501');
insert into public.fulfillment_locations(id,client_tenant_id,kind,code,name,timezone,address_id,created_by) values
 ('cb400000-0000-4000-8000-000000000001','cb200000-0000-4000-8000-000000000001','store','STORE','Test store','America/Los_Angeles','cb300000-0000-4000-8000-000000000001','cb100000-0000-4000-8000-000000000001');
insert into public.products(id,tenant_id,name,slug,classification,status,public_visible) values
 ('cb500000-0000-4000-8000-000000000001','cb200000-0000-4000-8000-000000000001','Test product','test-product','supplement','active',true);
insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status,public_visible) values
 ('cb600000-0000-4000-8000-000000000001','cb200000-0000-4000-8000-000000000001','cb500000-0000-4000-8000-000000000001','WEB-SKU','Default',1000,'active',true);
insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available,expires_at) values
 ('cb700000-0000-4000-8000-000000000001','cb200000-0000-4000-8000-000000000001','cb500000-0000-4000-8000-000000000001','cb600000-0000-4000-8000-000000000001','TEST-LOT','available',100,100,current_date+30);
insert into public.fulfillment_stock_balances(stock_owner_tenant_id,location_id,batch_id,quantity_on_hand) values
 ('cb200000-0000-4000-8000-000000000001','cb400000-0000-4000-8000-000000000001','cb700000-0000-4000-8000-000000000001',100);
create temporary table buyer_refs(key text primary key,id uuid not null);
grant select,insert on buyer_refs to authenticated;
create temporary table buyer_input(data jsonb);
insert into buyer_input values('{"name":"Buyer organization","email":"buyer@example.test","line1":"2 Test St","line2":"","city":"Reno","region":"NV","postal_code":"89501","shipping_cents":500,"tax_basis_points":750,"pricing_tier":"standard","fulfillment_location_id":"cb400000-0000-4000-8000-000000000001"}');
grant select on buyer_input to authenticated;
create temporary table buyer_lines(data jsonb);
insert into buyer_lines values('[{"variant_id":"cb600000-0000-4000-8000-000000000001","batch_id":"cb700000-0000-4000-8000-000000000001","quantity":10}]');
grant select on buyer_lines to authenticated;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"cb100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select throws_ok($$select public.read_bulk_buyer_portal('customer-test')$$,'42501','bulk_buyer_verified_email_required','unverified identity is refused');
select set_config('request.jwt.claims','{"sub":"cb100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select is(public.read_bulk_buyer_portal('customer-test')->>'status','needs_request','customer starts without business access');
select is(public.request_bulk_buyer_access('customer-test','Buyer')->>'status','pending','customer can request approval');
select is(public.read_bulk_buyer_portal('customer-test')->>'status','pending','pending state is durable');
select ok(public.read_bulk_buyer_portal('customer-test')->'catalog' is null,'pending customer cannot read catalog');
select throws_ok($$select public.register_fulfillment_buyer_setup_intent('cb200000-0000-4000-8000-000000000001',(select data from buyer_input),'{}','{}',gen_random_uuid())$$,
 '42501','bulk_seller_access_denied','customer cannot grant their own buyer account');
reset role;
insert into buyer_refs select 'request',id from public.bulk_buyer_access_requests where user_id='cb100000-0000-4000-8000-000000000002';
select is((select count(*)::integer from public.tenant_members where user_id='cb100000-0000-4000-8000-000000000002'),0,'request grants no tenant membership');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"cb100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$begin perform public.register_fulfillment_buyer_setup_intent('cb200000-0000-4000-8000-000000000001',(select data from buyer_input),
 public.read_fulfillment_buyer_account_setup_context('cb200000-0000-4000-8000-000000000001','cb400000-0000-4000-8000-000000000001'),
 '{"reference":"Fictional approved account setup","address_checked":true,"terms_checked":true,"source_checked":true}','cb800000-0000-4000-8000-000000000001');end$$;
insert into buyer_refs values('account',(public.confirm_fulfillment_buyer_account_setup('cb200000-0000-4000-8000-000000000001',(select data from buyer_input),
 public.read_fulfillment_buyer_account_setup_context('cb200000-0000-4000-8000-000000000001','cb400000-0000-4000-8000-000000000001'),
 '{"reference":"Fictional approved account setup","address_checked":true,"terms_checked":true,"source_checked":true}','cb800000-0000-4000-8000-000000000001')->>'account_id')::uuid);
select is((public.confirm_fulfillment_buyer_account_setup('cb200000-0000-4000-8000-000000000001',(select data from buyer_input),
 public.read_fulfillment_buyer_account_setup_context('cb200000-0000-4000-8000-000000000001','cb400000-0000-4000-8000-000000000001'),
 '{"reference":"Fictional approved account setup","address_checked":true,"terms_checked":true,"source_checked":true}','cb800000-0000-4000-8000-000000000001')->>'account_id')::uuid,(select id from buyer_refs where key='account'),'account setup retry is idempotent');
select is(public.confirm_fulfillment_customer_access('cb200000-0000-4000-8000-000000000001',
 (select id from buyer_refs where key='request'),(select id from buyer_refs where key='account'),
 public.read_fulfillment_customer_access_review('cb200000-0000-4000-8000-000000000001',
  (select id from buyer_refs where key='request'),(select id from buyer_refs where key='account')),
 '{"reference":"Fictional explicit customer approval","identity_checked":true,"account_checked":true,"scope_checked":true}'::jsonb,
 'cb800000-0000-4000-8000-000000000099')->>'status','customer_access_approved','seller explicitly reviews and connects the customer to the account');
select lives_ok($$select public.configure_bulk_buyer_catalog('cb200000-0000-4000-8000-000000000001',jsonb_build_object(
 'account_id',(select id from buyer_refs where key='account'),'variant_id','cb600000-0000-4000-8000-000000000001','batch_id','cb700000-0000-4000-8000-000000000001',
 'unit_price_cents',1000,'minimum_quantity',2,'quantity_increment',2,'maximum_quantity',20,'active',true,'price_tiers','[{"minimum_quantity":10,"unit_price_cents":800}]'::jsonb))$$,'seller publishes approved commercial catalog');
select is(jsonb_array_length(public.read_bulk_buyer_management('cb200000-0000-4000-8000-000000000001')->'accounts'),1,'seller sees the approved account');

select set_config('request.jwt.claims','{"sub":"cb100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select is(public.read_bulk_buyer_portal('customer-test')->>'status','ready','approved customer reaches catalog');
select is(jsonb_array_length(public.read_bulk_buyer_portal('customer-test')->'catalog'),1,'catalog contains approved inventory');
select throws_ok($$select public.read_bulk_buyer_management('cb200000-0000-4000-8000-000000000001')$$,'42501','bulk_seller_access_denied','customer cannot read business management');
select throws_ok($$select public.submit_bulk_buyer_order(gen_random_uuid(),(select id from buyer_refs where key='account'),(select data from buyer_lines),1)$$,'40001','bulk_buyer_price_changed','changed or forged total requires review');
insert into buyer_refs values('order',(public.submit_bulk_buyer_order('cb800000-0000-4000-8000-000000000002',(select id from buyer_refs where key='account'),(select data from buyer_lines),9100)->>'order_id')::uuid);
select is((public.submit_bulk_buyer_order('cb800000-0000-4000-8000-000000000002',(select id from buyer_refs where key='account'),(select data from buyer_lines),9100)->>'order_id')::uuid,(select id from buyer_refs where key='order'),'order retry returns the same canonical order');
select throws_ok($$select public.submit_bulk_buyer_order('cb800000-0000-4000-8000-000000000002',(select id from buyer_refs where key='account'),(select data from buyer_lines),9100,'different')$$,'23505','bulk_buyer_request_conflict','idempotency key cannot carry altered notes');
reset role;
select is((select quantity_available from public.batches where id='cb700000-0000-4000-8000-000000000001'),90,'order allocates inventory exactly once');
select is((select quantity_on_hand from public.fulfillment_stock_balances where batch_id='cb700000-0000-4000-8000-000000000001'),90,'stock balance matches batch allocation');
select is((select total_cents from public.orders where id=(select id from buyer_refs where key='order')),9100,'tier price, shipping and tax reach the canonical order');
select is((select count(*)::integer from public.fulfillment_stock_ledger where event_type='bulk_order_reserve'),1,'immutable reservation ledger written once');
select is((select hold_code from public.fulfillment_linked_orders where retail_order_id=(select id from buyer_refs where key='order')),'payment_review','order enters warehouse workflow behind payment hold');
select is((select status from public.order_inventory_reservations where order_id=(select id from buyer_refs where key='order')),'allocated','stock stays allocated until cancellation or fulfillment');
select is((select count(*)::integer from public.payment_transactions),0,'customer submission does not invent successful payment');
select is((select count(*)::integer from public.tenant_members where user_id='cb100000-0000-4000-8000-000000000002'),0,'approved buyer remains outside tenant staff membership');
update auth.users set banned_until=now()+interval '1 day' where id='cb100000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"cb100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select public.read_bulk_buyer_portal('customer-test')$$,'42501','fulfillment_access_denied','stale JWT cannot bypass customer ban');
reset role;
update auth.users set banned_until=null where id='cb100000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"cb100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select throws_ok($$select public.submit_bulk_buyer_order(gen_random_uuid(),(select id from buyer_refs where key='account'),(select data from buyer_lines),9100)$$,'42501','bulk_buyer_access_pending','outsider cannot use another customer account');
select throws_ok($$select public.cancel_bulk_buyer_order((select id from buyer_refs where key='order'),gen_random_uuid())$$,'42501','bulk_buyer_order_denied','outsider cannot cancel another customer order');
select set_config('request.jwt.claims','{"sub":"cb100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select is(public.cancel_bulk_buyer_order((select id from buyer_refs where key='order'),'cb800000-0000-4000-8000-000000000003')->>'status','cancelled','customer can withdraw an unpaid order');
select is(public.cancel_bulk_buyer_order((select id from buyer_refs where key='order'),'cb800000-0000-4000-8000-000000000003')->>'status','cancelled','cancellation retry is idempotent');
reset role;
select is((select quantity_available from public.batches where id='cb700000-0000-4000-8000-000000000001'),100,'cancellation restores batch stock once');
select is((select quantity_on_hand from public.fulfillment_stock_balances where batch_id='cb700000-0000-4000-8000-000000000001'),100,'cancellation restores the exact source balance once');
select is((select sum(quantity_delta)::integer from public.fulfillment_stock_ledger where source_type='bulk_buyer_order'),0,'reservation and release ledger reconcile');
select throws_ok($$update public.fulfillment_stock_ledger set quantity_delta=5 where source_type='bulk_buyer_order'$$,'42501','fulfillment_immutable_record','customer stock ledger remains immutable');
update public.batches set expires_at=current_date-1 where id='cb700000-0000-4000-8000-000000000001';
set local role authenticated;
select is(jsonb_array_length(public.read_bulk_buyer_portal('customer-test')->'catalog'),0,'expired batches disappear from customer catalog');
select throws_ok($$select public.submit_bulk_buyer_order(gen_random_uuid(),(select id from buyer_refs where key='account'),(select data from buyer_lines),9100)$$,'23514','bulk_buyer_stock_or_quantity_invalid','expired inventory cannot be ordered by direct RPC');
reset role;
update public.batches set expires_at=current_date+30 where id='cb700000-0000-4000-8000-000000000001';
-- The same approved account must keep organization pricing instead of falling
-- through to standard catalog prices when the business uses tier contracts.
update app_private.organization_pricing_settings set mode='organization_tier' where tenant_id='cb200000-0000-4000-8000-000000000001';
update public.bulk_buyer_accounts set pricing_tier='tier_2' where id=(select id from buyer_refs where key='account');
insert into public.pos_organization_tier_prices(tenant_id,sku,source_code,tier_2_individual_cents,tier_2_kit_cents,tier_3_individual_cents,tier_3_kit_cents)
values('cb200000-0000-4000-8000-000000000001','WEB-SKU','TEST',100,700,150,1000);
set local role authenticated;
select is((public.read_bulk_buyer_portal('customer-test')->'catalog'->0->>'kit_cents')::integer,700,'customer catalog exposes the assigned organization kit price');
insert into buyer_refs values('tier-order',(public.submit_bulk_buyer_order('cb800000-0000-4000-8000-000000000004',(select id from buyer_refs where key='account'),(select data from buyer_lines),1253)->>'order_id')::uuid);
reset role;
select is((select subtotal_cents from public.orders where id=(select id from buyer_refs where key='tier-order')),700,'canonical order uses one approved ten-unit kit');
select is((select tax_cents from public.orders where id=(select id from buyer_refs where key='tier-order')),53,'organization checkout preserves half-up tax rounding');
set local role authenticated;
select lives_ok($$select public.cancel_bulk_buyer_order((select id from buyer_refs where key='tier-order'),gen_random_uuid())$$,'organization allocation releases through the same unpaid cancellation lane');
reset role;

-- Exercise a provider-held client-owned source, with the active relationship
-- and service checked at checkout. No title transfer or staff grant is implied.
insert into public.tenants(id,name,slug,support_email) values('cb200000-0000-4000-8000-000000000002','Test provider','test-provider','provider@example.test');
insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status,created_by) values
 ('cb900000-0000-4000-8000-000000000001','cb200000-0000-4000-8000-000000000002','internal','active','cb100000-0000-4000-8000-000000000001');
insert into public.fulfillment_provider_services(provider_id,service_key,status) values('cb900000-0000-4000-8000-000000000001','fulfillment','enabled');
insert into public.fulfillment_client_relationships(id,provider_id,client_tenant_id,status,requested_by,accepted_by,accepted_at) values
 ('cb900000-0000-4000-8000-000000000002','cb900000-0000-4000-8000-000000000001','cb200000-0000-4000-8000-000000000001','active','cb100000-0000-4000-8000-000000000001','cb100000-0000-4000-8000-000000000001',now());
insert into public.fulfillment_client_services(relationship_id,service_key,status) values('cb900000-0000-4000-8000-000000000002','fulfillment','enabled');
insert into public.fulfillment_client_entitlements(client_tenant_id,status,activated_by) values
 ('cb200000-0000-4000-8000-000000000001','active','cb100000-0000-4000-8000-000000000001');
insert into public.fulfillment_provider_members(provider_id,user_id,role,status,created_by) values
 ('cb900000-0000-4000-8000-000000000001','cb100000-0000-4000-8000-000000000001','warehouse_staff','active','cb100000-0000-4000-8000-000000000001');
insert into public.fulfillment_locations(id,provider_id,kind,code,name,timezone,address_id,created_by) values
 ('cb400000-0000-4000-8000-000000000002','cb900000-0000-4000-8000-000000000001','warehouse','WAREHOUSE','Test warehouse','America/Los_Angeles','cb300000-0000-4000-8000-000000000001','cb100000-0000-4000-8000-000000000001');
update public.fulfillment_stock_balances set quantity_on_hand=0 where batch_id='cb700000-0000-4000-8000-000000000001';
insert into public.fulfillment_stock_balances(stock_owner_tenant_id,custodian_provider_id,location_id,batch_id,quantity_on_hand) values
 ('cb200000-0000-4000-8000-000000000001','cb900000-0000-4000-8000-000000000001','cb400000-0000-4000-8000-000000000002','cb700000-0000-4000-8000-000000000001',100);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"cb100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select lives_ok($sql$do $source$declare c jsonb;i jsonb;r jsonb:='{"reference":"Fictional warehouse source approval","account_checked":true,"source_checked":true,"existing_orders_checked":true}';begin
 if to_regprocedure('public.register_fulfillment_buyer_account_source_intent(uuid,jsonb,jsonb,jsonb,uuid)') is not null then
  i:=jsonb_build_object('account_id',(select id from buyer_refs where key='account'),'fulfillment_location_id','cb400000-0000-4000-8000-000000000002');
  c:=public.read_fulfillment_buyer_account_source_context('cb200000-0000-4000-8000-000000000001',(i->>'account_id')::uuid,(i->>'fulfillment_location_id')::uuid);
  perform public.register_fulfillment_buyer_account_source_intent('cb200000-0000-4000-8000-000000000001',i,c,r,'cb800000-0000-4000-8000-000000000069');
  perform public.confirm_fulfillment_buyer_account_source('cb200000-0000-4000-8000-000000000001',i,c,r,'cb800000-0000-4000-8000-000000000069');
 else perform public.set_bulk_buyer_account_source((select id from buyer_refs where key='account'),'cb400000-0000-4000-8000-000000000002',1);end if;
end$source$;$sql$,'seller explicitly approves provider-held source');
select throws_ok($sql$do $source$declare c jsonb;i jsonb;r jsonb:='{"reference":"Fictional stale source review","account_checked":true,"source_checked":true,"existing_orders_checked":true}';begin
 if to_regprocedure('public.register_fulfillment_buyer_account_source_intent(uuid,jsonb,jsonb,jsonb,uuid)') is not null then
  i:=jsonb_build_object('account_id',(select id from buyer_refs where key='account'),'fulfillment_location_id','cb400000-0000-4000-8000-000000000001');
  c:=public.read_fulfillment_buyer_account_source_context('cb200000-0000-4000-8000-000000000001',(i->>'account_id')::uuid,(i->>'fulfillment_location_id')::uuid);
  c:=jsonb_set(c,'{account,commercial_version}','1');
  perform public.register_fulfillment_buyer_account_source_intent('cb200000-0000-4000-8000-000000000001',i,c,r,'cb800000-0000-4000-8000-000000000070');
 else perform public.set_bulk_buyer_account_source((select id from buyer_refs where key='account'),'cb400000-0000-4000-8000-000000000001',1);end if;
end$source$;$sql$,'40001',case when to_regprocedure('public.register_fulfillment_buyer_account_source_intent(uuid,jsonb,jsonb,jsonb,uuid)') is not null then 'buyer_account_source_review_changed' else 'bulk_buyer_account_changed' end,'stale account version cannot replace source');
select set_config('request.jwt.claims','{"sub":"cb100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
insert into buyer_refs values('warehouse-order',(public.submit_bulk_buyer_order('cb800000-0000-4000-8000-000000000005',(select id from buyer_refs where key='account'),(select data from buyer_lines),1253)->>'order_id')::uuid);
reset role;
select is((select workflow from public.fulfillment_linked_orders where retail_order_id=(select id from buyer_refs where key='warehouse-order')),'client_warehouse','provider-held order uses client-owned warehouse workflow');
select is((select stock_owner_tenant_id from public.fulfillment_stock_ledger where source_id=(select id from buyer_refs where key='warehouse-order')),'cb200000-0000-4000-8000-000000000001'::uuid,'customer order preserves business stock title');
select is((select custodian_provider_id from public.fulfillment_stock_ledger where source_id=(select id from buyer_refs where key='warehouse-order')),'cb900000-0000-4000-8000-000000000001'::uuid,'customer order preserves provider custody');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"cb100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select ok(exists(select 1 from jsonb_array_elements(public.read_fulfillment_operations_v2('cb200000-0000-4000-8000-000000000001','orders','all',1)->'orders') item
 where (item->>'id')::uuid=(select id from buyer_refs where key='warehouse-order')),'submitted customer order reaches the assigned warehouse queue');
select throws_ok($$select public.record_fulfillment_tracking('cb200000-0000-4000-8000-000000000001',(select id from buyer_refs where key='warehouse-order'),gen_random_uuid(),'Test carrier','TEST-TRACKING')$$,
 '23514','bulk_shipment_not_ready','unpaid customer order cannot be shipped');
reset role;
update public.fulfillment_provider_accounts set status='suspended' where id='cb900000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"cb100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select public.submit_bulk_buyer_order(gen_random_uuid(),(select id from buyer_refs where key='account'),(select data from buyer_lines),1253)$$,'23514','fulfillment_provider_unavailable','suspended provider blocks new checkout');
select lives_ok($$select public.cancel_bulk_buyer_order((select id from buyer_refs where key='warehouse-order'),gen_random_uuid())$$,'unpaid cancellation still restores the actual custodian after suspension');
reset role;
select is((select quantity_on_hand from public.fulfillment_stock_balances where location_id='cb400000-0000-4000-8000-000000000002'),100,'warehouse cancellation returns stock to the original provider location');
update public.tenants set status='suspended' where id='cb200000-0000-4000-8000-000000000001';
set local role authenticated;
select is(public.read_bulk_buyer_portal('customer-test')->>'status','unavailable','suspended business is unavailable');
reset role;
rollback;
