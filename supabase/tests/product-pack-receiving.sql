-- Fictional receipt fixtures: disposable databases only, never hosted services.
begin;
set local search_path=public;
set local request.jwt.claim.role='authenticated';
insert into auth.users(id,email,email_confirmed_at) values
 ('dd100000-0000-4000-8000-000000000001','receiver@example.test',now()),
 ('dd100000-0000-4000-8000-000000000002','receipt-viewer@example.test',now());
insert into public.profiles(id,email) select id,email from auth.users where id::text like 'dd100000-%';
insert into public.tenants(id,name,slug,support_email) values
 ('dd200000-0000-4000-8000-000000000001','Receiving owner','receiving-owner','receiver@example.test'),
 ('dd200000-0000-4000-8000-000000000002','Receiving provider','receiving-provider','provider@example.test');
insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by)
 values('dd200000-0000-4000-8000-000000000001','dd100000-0000-4000-8000-000000000001');
insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by) values
 ('dd300000-0000-4000-8000-000000000001','dd200000-0000-4000-8000-000000000001','dd100000-0000-4000-8000-000000000001','client_owner','dd100000-0000-4000-8000-000000000001'),
 ('dd300000-0000-4000-8000-000000000002','dd200000-0000-4000-8000-000000000001','dd100000-0000-4000-8000-000000000002','viewer','dd100000-0000-4000-8000-000000000001');
insert into public.fulfillment_location_addresses(id,name,line1,city,region,postal_code)
 values('dd400000-0000-4000-8000-000000000001','Synthetic receiving','100 Fictional Road','Reno','NV','89501');
insert into public.fulfillment_locations(id,client_tenant_id,kind,code,name,timezone,address_id,created_by)
 select ('dd500000-0000-4000-8000-00000000000'||n)::uuid,'dd200000-0000-4000-8000-000000000001','store','STORE-'||n,'Synthetic store '||n,'America/Chicago',
 'dd400000-0000-4000-8000-000000000001','dd100000-0000-4000-8000-000000000001' from generate_series(1,2) n;
insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by)
 select id,'client','dd300000-0000-4000-8000-000000000001','receiver','dd100000-0000-4000-8000-000000000001' from public.fulfillment_locations where id::text like 'dd500000-%';
insert into public.products(id,tenant_id,name,slug,classification) values
 ('dd600000-0000-4000-8000-000000000001','dd200000-0000-4000-8000-000000000001','Receipt product','receipt-product','cosmetic');
insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)
 values('dd600000-0000-4000-8000-000000000001','dd200000-0000-4000-8000-000000000001','RECEIVE','dd100000-0000-4000-8000-000000000001');
insert into public.product_variants(id,tenant_id,product_id,sku,name,status,public_visible)
 select ('dd700000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'dd200000-0000-4000-8000-000000000001',
 'dd600000-0000-4000-8000-000000000001','RECEIVE-'||case when n=1 then 'S1' else 'K'||n end,'Pack '||n,'hidden',false from unnest(array[1,6,10,12]) n;
insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)
 select id,product_id,right(id::text,12)::integer,sku,'dd100000-0000-4000-8000-000000000001' from public.product_variants where id::text like 'dd700000-%';
create temporary table receiving_input(data jsonb);
insert into receiving_input values('{"variant_id":"dd700000-0000-4000-8000-000000000010","receiving_reference":" Invoice-100/line-1 ","supplier_lot_number":"SUPPLIER-LOT-A","package_count":3,"manufactured_at":"2025-01-01","expires_at":"2099-12-31","condition_notes":"Awaiting quality review"}');
create temporary table receiving_refs(key text primary key,data jsonb);
grant select on receiving_input to authenticated;
grant select,insert on receiving_refs to authenticated;
create function pg_temp.receive_test(patch jsonb default '{}',request uuid default gen_random_uuid(),location uuid default 'dd500000-0000-4000-8000-000000000001',custodian uuid default null)
returns jsonb language sql as $$select public.receive_fulfillment_product_packages('dd200000-0000-4000-8000-000000000001',custodian,location,(select data||patch from receiving_input),request)$$;
select ok(not has_function_privilege('anon','public.receive_fulfillment_product_packages(uuid,uuid,uuid,jsonb,uuid)','EXECUTE'),'anonymous cannot receive stock');
select ok(not has_function_privilege('service_role','public.receive_fulfillment_product_packages(uuid,uuid,uuid,jsonb,uuid)','EXECUTE'),'service cannot impersonate a receiving actor');
select ok(not has_function_privilege('anon','public.read_fulfillment_package_receipts(uuid,uuid,uuid,integer)','EXECUTE'),'anonymous cannot list receipt records');
select ok(not has_table_privilege('authenticated','app_private.fulfillment_package_receipts','SELECT,INSERT,UPDATE,DELETE'),'private receipt audit cannot be bypassed by browser');
select ok(not has_table_privilege('service_role','app_private.fulfillment_package_receipts','SELECT,INSERT,UPDATE,DELETE'),'service cannot forge receipt records');
select ok(not has_function_privilege('authenticated','app_private.require_fulfillment_package_receiver(uuid,uuid,uuid)','EXECUTE'),'scope guard stays private');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"dd100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.receive_test()$$,'42501','fulfillment_receiving_access_denied','viewer cannot receive');
select set_config('request.jwt.claims','{"sub":"dd100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($$select pg_temp.receive_test('{"package_count":0}')$$,'22023','fulfillment_receiving_input_invalid','zero packages rejected');
select throws_ok($$select pg_temp.receive_test('{"package_count":-1}')$$,'22023','fulfillment_receiving_input_invalid','negative packages rejected');
select throws_ok($$select pg_temp.receive_test('{"package_count":1.5}')$$,'22023','fulfillment_receiving_input_invalid','fractional packages rejected');
select throws_ok($$select pg_temp.receive_test('{"package_count":"3"}')$$,'22023','fulfillment_receiving_input_invalid','text quantity not coerced');
select throws_ok($$select pg_temp.receive_test('{"package_count":"not-a-number"}')$$,'22023','fulfillment_receiving_input_invalid','invalid text never reaches numeric conversion');
select throws_ok($$select pg_temp.receive_test('{"package_count":2147483648}')$$,'22023','fulfillment_receiving_input_invalid','oversized package count rejected');
select throws_ok($$select pg_temp.receive_test('{"package_count":null}')$$,'22023','fulfillment_receiving_input_invalid','null quantity rejected');
select throws_ok($$select pg_temp.receive_test('{"quantity_available":3}')$$,'22023','fulfillment_receiving_input_invalid','caller cannot release received goods');
select throws_ok($$select pg_temp.receive_test('{"units_per_pack":12}')$$,'22023','fulfillment_receiving_input_invalid','caller cannot relabel pack size');
select throws_ok($$select pg_temp.receive_test('{"receiving_reference":" "}')$$,'22023','fulfillment_receiving_input_invalid','receipt reference required');
select throws_ok($$select pg_temp.receive_test('{"supplier_lot_number":null}')$$,'22023','fulfillment_receiving_input_invalid','supplier lot required');
select throws_ok($$select pg_temp.receive_test('{"variant_id":"bad"}')$$,'22023','fulfillment_receiving_input_invalid','malformed variant rejected');
select throws_ok($$select pg_temp.receive_test('{"variant_id":"dd700000-0000-4000-8000-000000000099"}')$$,'23514','fulfillment_receiving_pack_unavailable','unregistered variant rejected');
select throws_ok($$select pg_temp.receive_test('{"expires_at":"2025-02-30"}')$$,'22023','fulfillment_receiving_input_invalid','impossible date rejected');
select throws_ok($$select pg_temp.receive_test('{"expires_at":"infinity"}')$$,'22023','fulfillment_receiving_input_invalid','infinite expiry rejected');
select throws_ok($$select pg_temp.receive_test('{"expires_at":"0000-01-01"}')$$,'22023','fulfillment_receiving_input_invalid','year zero rejected');
select throws_ok($$select pg_temp.receive_test('{"expires_at":true}')$$,'22023','fulfillment_receiving_input_invalid','boolean date not coerced');
select throws_ok($$select pg_temp.receive_test('{"manufactured_at":"2099-01-01"}')$$,'22023','fulfillment_receiving_input_invalid','future manufacture rejected');
select throws_ok($$select pg_temp.receive_test('{"expires_at":"2024-12-31"}')$$,'22023','fulfillment_receiving_input_invalid','expiry before manufacture rejected');
select throws_ok($$select pg_temp.receive_test('{}',null)$$,'22023','fulfillment_request_invalid','request identity required');
select throws_ok($$select pg_temp.receive_test('{}',gen_random_uuid(),'dd500000-0000-4000-8000-000000000001','dd800000-0000-4000-8000-000000000001')$$,'23514','fulfillment_stock_scope_invalid','wrong custodian rejected');
insert into receiving_refs values('first',pg_temp.receive_test('{}','dd900000-0000-4000-8000-000000000001'));
select is((select data->>'status' from receiving_refs where key='first'),'received_into_quarantine','receipt is not release');
select is((select data->>'units_per_pack' from receiving_refs where key='first'),'10','registered pack identity used');
select is((select data->>'package_count' from receiving_refs where key='first'),'3','three kits remain three packages');
select is((select data->>'item_count' from receiving_refs where key='first'),'30','contents reported without extra single stock');
select is((select data->>'quantity_available_at_receipt' from receiving_refs where key='first'),'0','no sellable stock created');
select is(pg_temp.receive_test('{}','dd900000-0000-4000-8000-000000000001')->>'batch_id',(select data->>'batch_id' from receiving_refs where key='first'),'retry returns original batch');
select is(pg_temp.receive_test('{}','dd900000-0000-4000-8000-000000000001')->>'replayed','true','retry marked explicitly');
select throws_ok($$select pg_temp.receive_test('{"package_count":4}','dd900000-0000-4000-8000-000000000001')$$,'23505','fulfillment_request_conflict','changed retry cannot add packages');
select throws_ok($$select pg_temp.receive_test()$$,'23505','fulfillment_receiving_reference_exists','new request cannot duplicate receipt line');
select throws_ok($$select pg_temp.receive_test('{}',gen_random_uuid(),'dd500000-0000-4000-8000-000000000002')$$,'23505','fulfillment_receiving_reference_exists','new location cannot duplicate a delivery line');
insert into receiving_refs values('six',pg_temp.receive_test('{"variant_id":"dd700000-0000-4000-8000-000000000006","receiving_reference":"INVOICE-100/LINE-2","package_count":1}'));
insert into receiving_refs values('expired',pg_temp.receive_test('{"receiving_reference":"EXPIRED-1","manufactured_at":"2020-01-01","expires_at":"2021-01-01"}'));
select is((select data->>'expired_at_receipt' from receiving_refs where key='expired'),'true','expired incoming goods flagged and quarantined');
insert into receiving_refs values('unknown',pg_temp.receive_test('{"receiving_reference":"UNKNOWN-1","manufactured_at":null,"expires_at":null}'));
select is((select data->'expires_at' from receiving_refs where key='unknown'),'null'::jsonb,'unknown expiry preserved not invented');
select is(jsonb_array_length(public.read_fulfillment_package_receipts('dd200000-0000-4000-8000-000000000001',null,'dd500000-0000-4000-8000-000000000001')->'receipts'),4,'bounded read lists authorized location only');
select is(public.read_fulfillment_package_receipts('dd200000-0000-4000-8000-000000000001',null,'dd500000-0000-4000-8000-000000000002')->'receipts','[]'::jsonb,'another authorized location does not inherit receipts');
select is(public.read_fulfillment_package_receipts('dd200000-0000-4000-8000-000000000001',null,'dd500000-0000-4000-8000-000000000001',2)->'receipts','[]'::jsonb,'next page empty rather than unbounded');
select throws_ok($$select public.read_fulfillment_package_receipts('dd200000-0000-4000-8000-000000000001',null,'dd500000-0000-4000-8000-000000000001',0)$$,'22023','fulfillment_receiving_page_invalid','invalid page rejected');
reset role;
select is((select count(*)::integer from public.batches),4,'failed writes and retries leave only four receipts');
select is((select sum(quantity_received)::integer from public.batches),10,'canonical counts are packages');
select is((select count(*)::integer from public.batches where status='quarantined' and quantity_available=0),4,'all received lots stay quarantined');
select is((select count(distinct lot_number)::integer from public.batches),4,'internal lot identities do not collide across sizes');
select is((select count(*)::integer from app_private.fulfillment_package_receipts where supplier_lot_number='SUPPLIER-LOT-A'),4,'original supplier lot preserved across receipts');
select is((select count(*)::integer from public.fulfillment_stock_ledger),0,'receiving does not modify stock ledger');
select is((select count(*)::integer from public.fulfillment_stock_balances),0,'receiving does not modify sellable projection');
select is((select count(*)::integer from public.order_inventory_reservations),0,'receiving creates or consumes no reservations');
select is((select count(*)::integer from app_private.fulfillment_package_receipts where actor_user_id='dd100000-0000-4000-8000-000000000001'),4,'immutable receipts identify actual actor');
select throws_ok($$update app_private.fulfillment_package_receipts set package_count=999$$,'42501','fulfillment_immutable_record','receipt cannot be rewritten');
select throws_ok($$delete from app_private.fulfillment_package_receipts$$,'42501','fulfillment_immutable_record','receipt cannot be deleted');
select throws_ok($$update public.batches set quantity_received=quantity_received+1$$,'42501','fulfillment_received_batch_immutable','received count cannot silently increase');
select throws_ok($$update public.batches set expires_at='2098-01-01'$$,'42501','fulfillment_received_batch_immutable','receipt expiry immutable');
select throws_ok($$delete from public.batches$$,'42501','fulfillment_received_batch_immutable','receipt lot cannot be removed');
select throws_ok($$update public.batches set deleted_at=now()$$,'42501','fulfillment_received_batch_immutable','receipt lot cannot be silently soft-deleted');
update public.fulfillment_location_assignments set status='disabled' where location_id='dd500000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.receive_test('{}','dd900000-0000-4000-8000-000000000001')$$,'42501','fulfillment_receiving_location_required','retry rechecks disabled assignment');
select throws_ok($$select public.read_fulfillment_package_receipts('dd200000-0000-4000-8000-000000000001',null,'dd500000-0000-4000-8000-000000000001')$$,'42501','fulfillment_receiving_location_required','disabled location assignment denies reads too');
reset role;
update public.fulfillment_location_assignments set status='active';
update public.fulfillment_locations set status='held' where id='dd500000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.receive_test('{}','dd900000-0000-4000-8000-000000000001')$$,'23514','fulfillment_location_unavailable','held location denies replay');
reset role;
update public.fulfillment_locations set status='active';
update public.fulfillment_client_entitlements set status='suspended';
set local role authenticated;
select throws_ok($$select pg_temp.receive_test('{}','dd900000-0000-4000-8000-000000000001')$$,'42501','fulfillment_receiving_access_denied','entitlement suspension denies replay');
reset role;
update public.fulfillment_client_entitlements set status='active';
-- Provider custody requires BOTH the exact active relationship and location authority.
insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status)
 values('dd800000-0000-4000-8000-000000000001','dd200000-0000-4000-8000-000000000002','external','active');
insert into public.fulfillment_locations(id,provider_id,kind,code,name,timezone,address_id,created_by)
 values('dd500000-0000-4000-8000-000000000003','dd800000-0000-4000-8000-000000000001','warehouse','WH-1','Synthetic warehouse','America/Chicago','dd400000-0000-4000-8000-000000000001','dd100000-0000-4000-8000-000000000001');
set local role authenticated;
select throws_ok($$select pg_temp.receive_test('{"receiving_reference":"WAREHOUSE-1"}',gen_random_uuid(),'dd500000-0000-4000-8000-000000000003','dd800000-0000-4000-8000-000000000001')$$,'42501','fulfillment_relationship_required','missing provider relationship denied');
reset role;
insert into public.fulfillment_client_relationships(id,provider_id,client_tenant_id,status,requested_by,accepted_by,accepted_at)
 values('dda00000-0000-4000-8000-000000000001','dd800000-0000-4000-8000-000000000001','dd200000-0000-4000-8000-000000000001','active','dd100000-0000-4000-8000-000000000001','dd100000-0000-4000-8000-000000000001',now());
insert into public.fulfillment_client_services(relationship_id,service_key,status)
 values('dda00000-0000-4000-8000-000000000001','fulfillment','enabled');
set local role authenticated;
select throws_ok($$select pg_temp.receive_test('{"receiving_reference":"WAREHOUSE-1"}',gen_random_uuid(),'dd500000-0000-4000-8000-000000000003','dd800000-0000-4000-8000-000000000001')$$,'42501','fulfillment_receiving_location_required','client ownership alone does not grant warehouse access');
reset role;
insert into public.fulfillment_provider_members(id,provider_id,user_id,role,created_by)
 values('ddb00000-0000-4000-8000-000000000001','dd800000-0000-4000-8000-000000000001','dd100000-0000-4000-8000-000000000001','warehouse_staff','dd100000-0000-4000-8000-000000000001');
insert into public.fulfillment_location_assignments(location_id,membership_scope,provider_membership_id,role,created_by)
 values('dd500000-0000-4000-8000-000000000003','provider','ddb00000-0000-4000-8000-000000000001','receiver','dd100000-0000-4000-8000-000000000001');
set local role authenticated;
insert into receiving_refs values('warehouse',pg_temp.receive_test('{"receiving_reference":"WAREHOUSE-1"}','dd900000-0000-4000-8000-000000000005','dd500000-0000-4000-8000-000000000003','dd800000-0000-4000-8000-000000000001'));
select is((select data->>'custodian_provider_id' from receiving_refs where key='warehouse'),'dd800000-0000-4000-8000-000000000001','explicit warehouse custody preserved without title transfer');
reset role;
update public.fulfillment_client_services set status='disabled';
set local role authenticated;
select throws_ok($$select pg_temp.receive_test('{"receiving_reference":"WAREHOUSE-1"}','dd900000-0000-4000-8000-000000000005','dd500000-0000-4000-8000-000000000003','dd800000-0000-4000-8000-000000000001')$$,'42501','fulfillment_relationship_required','disabled fulfillment service denies warehouse replay');
reset role;
-- Other supported sizes keep their own package count; content multiplication
-- is bigint, while each canonical quantity remains an int32 package count.
set local role authenticated;
select is(pg_temp.receive_test('{"variant_id":"dd700000-0000-4000-8000-000000000001","receiving_reference":"SINGLE-1","package_count":4}')->>'item_count','4','four singles contain four items');
select is(pg_temp.receive_test('{"variant_id":"dd700000-0000-4000-8000-000000000012","receiving_reference":"LARGE-12","package_count":2147483647}')->>'item_count','25769803764','contents do not overflow int32 for large package counts');
reset role;
update public.products set status='archived' where id='dd600000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.receive_test('{"receiving_reference":"ARCHIVED-1"}')$$,'23514','fulfillment_receiving_pack_unavailable','archived product cannot receive new stock');
reset role;
update public.products set status='draft' where id='dd600000-0000-4000-8000-000000000001';
update public.batches set status='held' where id=(select (data->>'batch_id')::uuid from receiving_refs where key='first');
set local role authenticated;
select is(pg_temp.receive_test('{}','dd900000-0000-4000-8000-000000000001')->>'batch_status_at_receipt','quarantined','retry reports original receipt event not current release state');
select is((select item->>'current_batch_status' from jsonb_array_elements(public.read_fulfillment_package_receipts('dd200000-0000-4000-8000-000000000001',null,'dd500000-0000-4000-8000-000000000001')->'receipts') item where item->>'receiving_reference'='INVOICE-100/LINE-1'),'held','read reports current hold separately');
reset role;
update auth.users set banned_until=now()+interval '1 day' where id='dd100000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.receive_test('{}','dd900000-0000-4000-8000-000000000001')$$,'42501','fulfillment_access_denied','banned actor cannot recover receipt via stale JWT');
reset role;
update auth.users set banned_until=null where id='dd100000-0000-4000-8000-000000000001';
insert into public.products(id,tenant_id,name,slug,classification)
 values('dd600000-0000-4000-8000-000000000002','dd200000-0000-4000-8000-000000000002','Operator stock','operator-stock','cosmetic');
insert into public.product_variants(id,tenant_id,product_id,sku,name,status,public_visible)
 values('dd700000-0000-4000-8000-000000000002','dd200000-0000-4000-8000-000000000002','dd600000-0000-4000-8000-000000000002','OPERATOR-K10','Kit ten','hidden',false);
insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)
 values('dd600000-0000-4000-8000-000000000002','dd200000-0000-4000-8000-000000000002','OPERATOR','dd100000-0000-4000-8000-000000000001');
insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)
 values('dd700000-0000-4000-8000-000000000002','dd600000-0000-4000-8000-000000000002',10,'OPERATOR-K10','dd100000-0000-4000-8000-000000000001');
set local role authenticated;
select throws_ok($$select pg_temp.receive_test('{"variant_id":"dd700000-0000-4000-8000-000000000002","receiving_reference":"WRONG-OWNER"}')$$,'23514','fulfillment_receiving_pack_unavailable','another owner pack cannot be received as client stock');
select throws_ok($$select public.receive_fulfillment_product_packages('dd200000-0000-4000-8000-000000000002','dd800000-0000-4000-8000-000000000001','dd500000-0000-4000-8000-000000000003',(select data||'{"variant_id":"dd700000-0000-4000-8000-000000000002","receiving_reference":"OPERATOR-1"}'::jsonb from receiving_input),gen_random_uuid())$$,'42501','fulfillment_receiving_access_denied','warehouse receiver is not automatically operator stock manager');
reset role;
update public.fulfillment_provider_members set role='provider_manager' where id='ddb00000-0000-4000-8000-000000000001';
set local role authenticated;
select is(public.receive_fulfillment_product_packages('dd200000-0000-4000-8000-000000000002','dd800000-0000-4000-8000-000000000001','dd500000-0000-4000-8000-000000000003',(select data||'{"variant_id":"dd700000-0000-4000-8000-000000000002","receiving_reference":"OPERATOR-1"}'::jsonb from receiving_input),'dd900000-0000-4000-8000-000000000006')->>'owner_tenant_id','dd200000-0000-4000-8000-000000000002','assigned provider manager can receive operator-owned packages');
reset role;
update public.tenants set status='suspended' where id='dd200000-0000-4000-8000-000000000002';
set local role authenticated;
select throws_ok($$select public.receive_fulfillment_product_packages('dd200000-0000-4000-8000-000000000002','dd800000-0000-4000-8000-000000000001','dd500000-0000-4000-8000-000000000003',(select data||'{"variant_id":"dd700000-0000-4000-8000-000000000002","receiving_reference":"OPERATOR-1"}'::jsonb from receiving_input),'dd900000-0000-4000-8000-000000000006')$$,'42501','fulfillment_receiving_access_denied','inactive operator owner cannot replay receipt');
reset role;
update public.tenants set status='active' where id='dd200000-0000-4000-8000-000000000002';
-- Force a failure AFTER canonical batch insertion, before audit/receipt finish.
-- This proves the RPC cannot leave un-audited physical stock on partial failure.
create function public.synthetic_reject_package_receipt() returns trigger language plpgsql as $$
begin raise exception 'synthetic_receipt_write_failure' using errcode='23514'; end $$;
create trigger synthetic_reject_package_receipt before insert on app_private.fulfillment_package_receipts
 for each row when(new.receiving_reference='FAIL-AFTER-BATCH') execute function public.synthetic_reject_package_receipt();
insert into receiving_refs values('before_failure',jsonb_build_object('batches',(select count(*) from public.batches),
 'audit',(select count(*) from app_private.fulfillment_package_receipts),'requests',(select count(*) from public.fulfillment_access_request_receipts)));
set local role authenticated;
select throws_ok($$select pg_temp.receive_test('{"receiving_reference":"FAIL-AFTER-BATCH"}','dd900000-0000-4000-8000-000000000009')$$,'23514','synthetic_receipt_write_failure','failed audit insert aborts receipt');
reset role;
select is((select count(*)::text from public.batches),(select data->>'batches' from receiving_refs where key='before_failure'),'post-batch failure rolls back the new batch');
select is((select count(*)::text from app_private.fulfillment_package_receipts),(select data->>'audit' from receiving_refs where key='before_failure'),'post-batch failure leaves no partial audit');
select is((select count(*)::text from public.fulfillment_access_request_receipts),(select data->>'requests' from receiving_refs where key='before_failure'),'post-batch failure leaves no false request receipt');
drop trigger synthetic_reject_package_receipt on app_private.fulfillment_package_receipts;
drop function public.synthetic_reject_package_receipt();
select ok(not has_function_privilege('anon','public.read_fulfillment_receiving_setup(uuid,integer)','EXECUTE'),'anonymous cannot enumerate receipt choices');
select ok(not has_function_privilege('service_role','public.read_fulfillment_receiving_setup(uuid,integer)','EXECUTE'),'service cannot enumerate receiving setup');
set local role authenticated;
select is(public.read_fulfillment_receiving_setup('dd200000-0000-4000-8000-000000000001')->>'total','4','only registered owner packs listed');
select is(jsonb_array_length(public.read_fulfillment_receiving_setup('dd200000-0000-4000-8000-000000000001')->'sources'),2,'disabled warehouse service excludes that receiving choice');
select is(public.read_fulfillment_receiving_setup('dd200000-0000-4000-8000-000000000002')->'sources'->0->>'location_id','dd500000-0000-4000-8000-000000000003','operator manager sees authorized own warehouse');
select is(public.read_fulfillment_receiving_setup('dd200000-0000-4000-8000-000000000001',2)->'packs','[]'::jsonb,'pack choices are paginated');
select throws_ok($$select public.read_fulfillment_receiving_setup('dd200000-0000-4000-8000-000000000001',0)$$,'22023','fulfillment_receiving_page_invalid','setup bounds its page');
select set_config('request.jwt.claims','{"sub":"dd100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select public.read_fulfillment_receiving_setup('dd200000-0000-4000-8000-000000000001')$$,'42501','fulfillment_receiving_access_denied','viewer cannot list receiving choices');
reset role;
select set_config('request.jwt.claims','{"sub":"dd100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
update public.fulfillment_location_assignments set status='disabled' where membership_scope='client';
set local role authenticated;
select is(public.read_fulfillment_receiving_setup('dd200000-0000-4000-8000-000000000001')->'sources','[]'::jsonb,'missing assignments do not invent locations');
reset role;
update public.fulfillment_location_assignments set status='active';
savepoint source_limit_test;
insert into public.fulfillment_locations(id,client_tenant_id,kind,code,name,timezone,address_id,created_by)
 select ('dd5f0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'dd200000-0000-4000-8000-000000000001','store','LIMIT-'||n,'Synthetic limit store '||n,'America/Chicago',
 'dd400000-0000-4000-8000-000000000001','dd100000-0000-4000-8000-000000000001' from generate_series(1,101) n;
insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by)
 select id,'client','dd300000-0000-4000-8000-000000000001','receiver','dd100000-0000-4000-8000-000000000001' from public.fulfillment_locations where id::text like 'dd5f0000-%';
set local role authenticated;
select throws_ok($$select public.read_fulfillment_receiving_setup('dd200000-0000-4000-8000-000000000001')$$,'22023','fulfillment_receiving_source_limit','more than 100 sources fails explicitly instead of truncating choices');
reset role;
rollback to source_limit_test;
rollback;
