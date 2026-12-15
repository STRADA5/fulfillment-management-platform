-- Synthetic Suite source regression; installation admin fixture adapted.
begin;

set local search_path=public;
select plan(63);
insert into auth.users(id,email,email_confirmed_at) values
 ('b1000000-0000-4000-8000-000000000001','bulk-owner@example.test',now()),
 ('b1000000-0000-4000-8000-000000000002','bulk-buyer@example.test',now()),
 ('b1000000-0000-4000-8000-000000000003','other-buyer@example.test',now()),
 ('b1000000-0000-4000-8000-000000000004','bulk-warehouse@example.test',now()),
 ('b1000000-0000-4000-8000-000000000005','other-merchant@example.test',now());
insert into public.profiles(id,email) select id,email from auth.users where id::text like 'b1000000-%';
insert into public.tenants(id,name,slug,support_email,plan_key,subscription_status) values
 ('b2000000-0000-4000-8000-000000000001','Synthetic bulk seller','synthetic-bulk-seller','seller@example.test','scale','active'),
 ('b2000000-0000-4000-8000-000000000002','Other seller','other-bulk-seller','other@example.test','scale','active'),
 ('b2000000-0000-4000-8000-000000000003','Synthetic fulfillment provider','synthetic-fulfillment-provider','provider@example.test','scale','active');
-- Explicit synthetic pricing approval; no production/bootstrap seed.
insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) select id,case when slug='strada-vitality' then 'organization_tier' else 'standard' end,(select id from auth.users order by id limit 1),'synthetic-test-only' from public.tenants on conflict do nothing;

insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values
 ('b2000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','owner','active','tenant'),
 ('b2000000-0000-4000-8000-000000000002','b1000000-0000-4000-8000-000000000005','owner','active','tenant');
insert into public.products(id,tenant_id,name,slug,classification,status,public_visible) values
 ('b3000000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000001','Synthetic box','synthetic-box','research_only','active',false);
insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status,public_visible) values
 ('b4000000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000001','b3000000-0000-4000-8000-000000000001','SYN-BOX','Box',9000,'active',false);
insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available) values
 ('b5000000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000001','b3000000-0000-4000-8000-000000000001','b4000000-0000-4000-8000-000000000001','SYN-LOT','available',100,100);
insert into public.customers(id,tenant_id,email,first_name,status) values
 ('b6000000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000001','bulk-buyer@example.test','Synthetic Buyer','active'),
 ('b6000000-0000-4000-8000-000000000002','b2000000-0000-4000-8000-000000000001','other-buyer@example.test','Other Buyer','active');
insert into public.customer_addresses(id,tenant_id,customer_id,name,line1,city,region,postal_code,country) values
 ('b7000000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000001','b6000000-0000-4000-8000-000000000001','Synthetic Buyer','123 Test St','Test City','FL','00000','US'),
 ('b7000000-0000-4000-8000-000000000002','b2000000-0000-4000-8000-000000000001','b6000000-0000-4000-8000-000000000002','Other Buyer','456 Test St','Test City','FL','00000','US');
insert into public.bulk_buyer_portals values('b2000000-0000-4000-8000-000000000001','synthetic-bulk','Synthetic Bulk',true);
insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active,shipping_cents,tax_basis_points) values
 ('b8000000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000001','b6000000-0000-4000-8000-000000000001','b7000000-0000-4000-8000-000000000001','Synthetic Buyer',true,500,750),
 ('b8000000-0000-4000-8000-000000000002','b2000000-0000-4000-8000-000000000001','b6000000-0000-4000-8000-000000000002','b7000000-0000-4000-8000-000000000002','Other Buyer',true,0,0);
insert into public.bulk_buyer_members(account_id,user_id) values
 ('b8000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000002'),
 ('b8000000-0000-4000-8000-000000000002','b1000000-0000-4000-8000-000000000003');
insert into public.bulk_warehouse_members values('b2000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000004',true);
insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status,created_by) values
 ('b2100000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000003','internal','active','b1000000-0000-4000-8000-000000000001');
insert into public.fulfillment_provider_services(provider_id,service_key,status) values
 ('b2100000-0000-4000-8000-000000000001','fulfillment','enabled');
insert into public.fulfillment_client_relationships(id,provider_id,client_tenant_id,status,requested_by,accepted_by,accepted_at) values
 ('b2200000-0000-4000-8000-000000000001','b2100000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000001','active','b1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001',now());
insert into public.fulfillment_client_services(relationship_id,service_key,status) values
 ('b2200000-0000-4000-8000-000000000001','fulfillment','enabled');
insert into public.fulfillment_client_entitlements(client_tenant_id,status,activated_by) values
 ('b2000000-0000-4000-8000-000000000001','active','b1000000-0000-4000-8000-000000000001');
insert into public.fulfillment_provider_members(id,provider_id,user_id,role,status,created_by) values
 ('b2300000-0000-4000-8000-000000000001','b2100000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000004','warehouse_staff','active','b1000000-0000-4000-8000-000000000001');
insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,status,created_by) values
 ('b2400000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','client_owner','active','b1000000-0000-4000-8000-000000000001');
insert into public.bulk_buyer_catalog(id,account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity,price_tiers) values
 ('b9000000-0000-4000-8000-000000000001','b8000000-0000-4000-8000-000000000001','b2000000-0000-4000-8000-000000000001','b4000000-0000-4000-8000-000000000001','b5000000-0000-4000-8000-000000000001',1000,10,5,100,'[{"minimum_quantity":20,"unit_price_cents":800}]');


-- More than one page of synthetic records proves counts and filtering do not
-- depend on the old 100-order / 200-batch dashboard samples.
insert into public.orders(tenant_id,order_number,status,payment_status,compliance_hold,shipping_address,created_at,deleted_at)
select 'b2000000-0000-4000-8000-000000000001','DASH-'||i,
  case when i <= 120 then 'awaiting_payment' when i <= 128 then 'paid' when i=129 then 'refunded' when i=130 then 'cancelled' when i=131 then 'shipped' when i=132 then 'delivered' else 'pending' end,
  case when i between 121 and 128 or i in (131,132) then 'paid' when i=129 then 'refunded' else 'pending' end,
  i between 126 and 128,'{"line1":"Synthetic address"}'::jsonb,now()-i*interval '1 minute',case when i=133 then now() else null end
from generate_series(1,133) i;
insert into public.bulk_buyer_orders(order_id,tenant_id,account_id,requested_by,request_id,request_payload)
select id,tenant_id,'b8000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000002',gen_random_uuid(),'{}'
from public.orders where order_number like 'DASH-%';
insert into public.orders(tenant_id,order_number) values('b2000000-0000-4000-8000-000000000001','RETAIL-EXCLUDED');
insert into public.batches(tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available)
select 'b2000000-0000-4000-8000-000000000001','b3000000-0000-4000-8000-000000000001','b4000000-0000-4000-8000-000000000001','REVIEW-'||lpad(i::text,3,'0'),'held',10,10 from generate_series(1,205) i;
insert into public.batches(tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available) values
 ('b2000000-0000-4000-8000-000000000001','b3000000-0000-4000-8000-000000000001','b4000000-0000-4000-8000-000000000001','ZERO-HELD','held',10,0),
 ('b2000000-0000-4000-8000-000000000001','b3000000-0000-4000-8000-000000000001','b4000000-0000-4000-8000-000000000001','DEPLETED','depleted',10,0);
insert into public.shipments(tenant_id,order_id,status,shipped_at)
select tenant_id,id,'in_transit',case when order_number='DASH-132' then now()-interval '1 day' else now() end
from public.orders where order_number in ('DASH-131','DASH-132','DASH-133','RETAIL-EXCLUDED');
create function pg_temp.dashboard(v text default 'dashboard',f text default 'all',p integer default 1) returns jsonb language sql as $$select public.read_fulfillment_operations_v2('b2000000-0000-4000-8000-000000000001',v,f,p)$$;

select ok(not has_function_privilege('anon','public.read_fulfillment_operations_v2(uuid,text,text,integer)','EXECUTE'),'anonymous dashboard denied');
select ok(not has_function_privilege('service_role','public.read_fulfillment_operations_v2(uuid,text,text,integer)','EXECUTE'),'service role cannot impersonate operations staff');
select ok(not has_function_privilege('anon','public.read_pos_seller_workspace_v2(uuid)','EXECUTE'),'anonymous setup denied');
select ok(not has_function_privilege('service_role','public.read_pos_seller_workspace_v2(uuid)','EXECUTE'),'setup does not grant service-role impersonation');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"b1000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.dashboard()$$,'42501','fulfillment_access_denied','buyer cannot read operations');
select set_config('request.jwt.claims','{"sub":"b1000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select throws_ok($$select public.read_fulfillment_operations_v2('b2000000-0000-4000-8000-000000000002')$$,'42501','fulfillment_access_denied','cross-tenant URL denied');
select throws_ok($$select pg_temp.dashboard('orders','invented')$$,'22023','fulfillment_invalid_filter','invalid filter denied');
select throws_ok($$select pg_temp.dashboard('orders','all',0)$$,'22023','fulfillment_invalid_page','invalid page denied');
select is((pg_temp.dashboard()->'metrics'->>'open_orders')::integer,128,'open totals exclude retail, deleted and terminal orders');
select is((pg_temp.dashboard()->'metrics'->>'awaiting_payment')::integer,120,'payment count covers every page');
select is((pg_temp.dashboard()->'metrics'->>'awaiting_fulfillment')::integer,5,'ready count excludes holds');
select is((pg_temp.dashboard()->'metrics'->>'held_orders')::integer,3,'hold queue is separate from payment queue');
select is((pg_temp.dashboard()->'metrics'->>'inventory_batches')::integer,208,'inventory is workspace-wide beyond sample');
select is((pg_temp.dashboard()->'metrics'->>'inventory_review')::integer,205,'only stocked exception batches need review');
select is((pg_temp.dashboard()->'metrics'->>'shipments_today')::integer,1,'today excludes yesterday, retail, and deleted orders');
select is((pg_temp.dashboard('orders','payment')->'totals'->>'orders')::integer,120,'filtered total matches metric');
select is(jsonb_array_length(pg_temp.dashboard('orders','payment')->'orders'),100,'order page bounded');
select is(jsonb_array_length(pg_temp.dashboard('orders','payment',2)->'orders'),20,'second order page reachable');
select is(pg_temp.dashboard('orders','payment')->'orders'->0->'shipping_address','null'::jsonb,'unpaid address stays private');
select is(pg_temp.dashboard('orders','held')->'orders'->0->'shipping_address','null'::jsonb,'held address stays private even if paid');
select is(jsonb_array_length(pg_temp.dashboard('shipments','ready')->'orders'),5,'older ready orders found before limit');
select is(pg_temp.dashboard('shipments','ready')->'orders'->0->'shipping_address'->>'line1','Synthetic address','released address available for packing');
select is(jsonb_array_length(pg_temp.dashboard('inventory','review',2)->'inventory'),5,'inventory second page reachable');
select is(jsonb_array_length(pg_temp.dashboard('shipments','today')->'shipments'),1,'today link has matching records');
select ok(not ((pg_temp.dashboard()->'orders'->0) ?| array['total_cents','email','phone','payment_provider']),'financial and contact fields remain omitted');
reset role;
insert into app_private.installation_administrators(user_id,approval_reference,status) values('b1000000-0000-4000-8000-000000000001','owner','active');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"b1000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is((public.read_pos_seller_workspace_v2('b2000000-0000-4000-8000-000000000001')->'order_setup'->>'active_location_count')::integer,0,'missing location is explicit');
create temporary table dashboard_refs(key text primary key,id uuid);
insert into dashboard_refs values('location',(public.create_fulfillment_location('client',null,'b2000000-0000-4000-8000-000000000001','store','DASH-1','Dashboard test store','America/Chicago','{"name":"Test","line1":"10 Test St","city":"Reno","region":"NV","postal_code":"89501","country_code":"US"}',gen_random_uuid())->>'location_id')::uuid);
insert into dashboard_refs values('register',(public.create_pos_register('b2000000-0000-4000-8000-000000000001',(select id from dashboard_refs where key='location'),'DASH-1','Dashboard register',true,gen_random_uuid())->>'register_id')::uuid);
select is(jsonb_array_length(public.read_pos_seller_workspace_v2('b2000000-0000-4000-8000-000000000001')->'order_setup'->'operable_register_ids'),1,'platform register usable without duplicate assignment');
reset role;
update app_private.installation_administrators set status='disabled' where user_id='b1000000-0000-4000-8000-000000000001';
set local role authenticated;
select is(jsonb_array_length(public.read_pos_seller_workspace_v2('b2000000-0000-4000-8000-000000000001')->'registers'),1,'manager still sees register');
select is(jsonb_array_length(public.read_pos_seller_workspace_v2('b2000000-0000-4000-8000-000000000001')->'order_setup'->'operable_register_ids'),0,'management visibility is not checkout assignment');
reset role;
update app_private.installation_administrators set status='active' where user_id='b1000000-0000-4000-8000-000000000001';
update public.pos_registers set status='disabled' where id=(select id from dashboard_refs where key='register');
set local role authenticated;
select is(jsonb_array_length(public.read_pos_seller_workspace_v2('b2000000-0000-4000-8000-000000000001')->'order_setup'->'operable_register_ids'),0,'disabled register never looks ready');
reset role;
update public.pos_registers set status='active' where id=(select id from dashboard_refs where key='register');
update public.fulfillment_locations set status='held' where id=(select id from dashboard_refs where key='location');
set local role authenticated;
select is((public.read_pos_seller_workspace_v2('b2000000-0000-4000-8000-000000000001')->'order_setup'->>'active_location_count')::integer,0,'held location is not setup-ready');
select is(jsonb_array_length(public.read_pos_seller_workspace_v2('b2000000-0000-4000-8000-000000000001')->'order_setup'->'operable_register_ids'),0,'held location blocks readiness');
select set_config('request.jwt.claims','{"sub":"b1000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select throws_ok($$select public.read_pos_seller_workspace_v2('b2000000-0000-4000-8000-000000000001')$$,'42501',null,'warehouse staff does not gain POS access');
reset role;
-- Date-aware stock workflow boundaries, independent of manually maintained status.
insert into public.batches(tenant_id,product_id,lot_number,status,quantity_received,quantity_available,expires_at)
select 'b2000000-0000-4000-8000-000000000001','b3000000-0000-4000-8000-000000000001',lot,status,10,qty,(now() at time zone 'UTC')::date+days
from (values ('DATE-PAST','available',10,-1),('DATE-TODAY','available',10,0),('DATE-30','available',10,30),('DATE-31','available',10,31),('DATE-ZERO','available',0,1),('DATE-HELD','held',10,1)) v(lot,status,qty,days);
set local role authenticated;
select is((pg_temp.dashboard()->'metrics'->>'inventory_expiring')::integer,2,'expiry window includes today and day 30 only, excludes held and empty stock');
select is((pg_temp.dashboard()->'metrics'->>'inventory_review')::integer,207,'review includes past-date available stock and held stock');
select is((pg_temp.dashboard('inventory','expiring')->'totals'->>'inventory')::integer,2,'expiry filter total matches dashboard');
select is(pg_temp.dashboard('inventory','expiring')->'inventory'->0->>'lot_number','DATE-TODAY','queue prioritizes earliest expiry');
select is(pg_temp.dashboard('inventory','expiring')->'inventory'->1->>'expires_at',((now() at time zone 'UTC')::date+30)::text,'expiry date is exposed for operational decisions');
select ok(exists(select 1 from jsonb_array_elements(pg_temp.dashboard('inventory','review')->'inventory') b where b->>'lot_number'='DATE-PAST' and (b->>'needs_review')::boolean),'expired available batch appears in review');
select is(jsonb_array_length(pg_temp.dashboard('inventory','expiring',2)->'inventory'),0,'expiry queue pagination has no duplicates');
reset role;
-- Product thresholds reuse inventory automation policy, never expose supplier/cost metadata.
update public.products set metadata='{"inventoryThreshold":130,"privateCost":999}' where id='b3000000-0000-4000-8000-000000000001';
set local role authenticated;
select is((pg_temp.dashboard()->'metrics'->>'low_stock_products')::integer,1,'per-product threshold drives live low-stock count');
select is((pg_temp.dashboard('inventory','low-stock')->'stock'->0->>'available_quantity')::integer,130,'stock includes eligible lots and excludes held, expired and depleted quantities');
select ok(not (pg_temp.dashboard('inventory','low-stock')->'stock'->0 ? 'metadata'),'stock projection keeps private metadata confidential');
reset role;
update public.products set metadata='{"inventoryThreshold":"invalid"}' where id='b3000000-0000-4000-8000-000000000001';
set local role authenticated;
select is((pg_temp.dashboard()->'metrics'->>'low_stock_products')::integer,0,'invalid metadata safely falls back to default threshold');
reset role;
insert into public.inventory_automation_settings(tenant_id,low_stock_threshold,reorder_target) values ('b2000000-0000-4000-8000-000000000001',140,150);
set local role authenticated;
select is((pg_temp.dashboard('inventory','low-stock')->'stock'->0->>'threshold')::integer,140,'tenant threshold is used when product override is invalid');
select is((pg_temp.dashboard('inventory','low-stock')->'totals'->>'stock')::integer,1,'low-stock total counts products rather than individual lots');
reset role;
-- Existing profile-only platform seeds remain valid without minting an Auth identity.
insert into public.profiles(id,email) values('b1000000-0000-4000-8000-000000000099','profile-only@example.test');
select lives_ok($$insert into public.platform_members(user_id,role,status) values('b1000000-0000-4000-8000-000000000099','admin','active')$$,'profile-only platform membership remains compatible');
select is(app_private.ensure_fulfillment_user_code('b1000000-0000-4000-8000-000000000099'),null,'profile-only identity gets no authenticated user code');
select is((select count(*)::integer from auth.users where id='b1000000-0000-4000-8000-000000000099'),0,'code issuance never fabricates Auth identities');
-- Identity issuance is permanent across memberships and cannot be enumerated through API tables.
select ok(not has_table_privilege('authenticated','public.fulfillment_user_codes','SELECT'),'user-code directory is not exposed');
select ok(not has_function_privilege('anon','public.read_my_fulfillment_user_code()','EXECUTE'),'anonymous code lookup denied');
select ok(not has_function_privilege('authenticated','app_private.ensure_fulfillment_user_code(uuid)','EXECUTE'),'callers cannot issue codes for other users');
select throws_ok($$update public.fulfillment_user_codes set user_id='b1000000-0000-4000-8000-000000000005' where user_id='b1000000-0000-4000-8000-000000000004'$$,'42501','fulfillment_immutable_record','issued identity cannot be reassigned');
set local role authenticated;
select matches(public.read_my_fulfillment_user_code(),'^SV-[0-9]{6,}$','operator has an individual SV code');
select is(public.read_my_fulfillment_user_code(),public.read_my_fulfillment_user_code(),'repeated reads return the same code');
select matches(pg_temp.dashboard('orders','payment')->'orders'->0->>'submitted_by_code','^SV-[0-9]{6,}$','order records show individual submitter code');
select throws_ok($$select public.read_fulfillment_packing_sheet('b2000000-0000-4000-8000-000000000002',gen_random_uuid())$$,'42501','fulfillment_access_denied','cross-workspace packing sheet denied');
select throws_ok($$select public.read_fulfillment_packing_sheet('b2000000-0000-4000-8000-000000000001',null)$$,'42501',null,'packing sheet fails closed on unavailable order');
reset role;
create function pg_temp.packing(n text) returns jsonb language sql security definer as $$select public.read_fulfillment_packing_sheet('b2000000-0000-4000-8000-000000000001',(select id from public.orders where order_number=n))$$;
set local role authenticated;
select throws_ok($$select pg_temp.packing('DASH-1')$$,'23514','fulfillment_order_not_released','unpaid address cannot be printed');
select throws_ok($$select pg_temp.packing('DASH-126')$$,'23514','fulfillment_order_not_released','held address cannot be printed');
select is(pg_temp.packing('DASH-121')->>'order_number','DASH-121','paid released order supports packing sheet');
select set_config('request.jwt.claims','{"sub":"b1000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select is(public.read_my_fulfillment_user_code(),null,'unissued caller does not see another person code');
select set_config('request.jwt.claims','{"sub":"b1000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
reset role;
update public.fulfillment_provider_members set status='disabled' where user_id='b1000000-0000-4000-8000-000000000004';
set local role authenticated;
select throws_ok($$select pg_temp.dashboard()$$,'42501','fulfillment_access_denied','revoked membership closes new RPC immediately');
select * from finish();
rollback;
