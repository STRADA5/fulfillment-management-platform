-- Fictional operational reviews. Disposable local databases only.
begin;
set local search_path=public;
set local request.jwt.claim.role='authenticated';
insert into auth.users(id,email,email_confirmed_at) values
 ('de100000-0000-4000-8000-000000000001','quality-manager@example.test',now()),
 ('de100000-0000-4000-8000-000000000002','quality-receiver@example.test',now());
insert into public.profiles(id,email) select id,email from auth.users where id::text like 'de100000-%';
insert into public.tenants(id,name,slug,support_email)
 values('de200000-0000-4000-8000-000000000001','Quality test owner','quality-test-owner','quality-manager@example.test');
insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by)
 values('de200000-0000-4000-8000-000000000001','de100000-0000-4000-8000-000000000001');
insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by)
 select ('de300000-0000-4000-8000-00000000000'||n)::uuid,'de200000-0000-4000-8000-000000000001',
 ('de100000-0000-4000-8000-00000000000'||n)::uuid,'client_manager','de100000-0000-4000-8000-000000000001' from generate_series(1,2) n;
insert into public.fulfillment_location_addresses(id,name,line1,city,region,postal_code)
 values('de400000-0000-4000-8000-000000000001','Synthetic quality','100 Fictional Road','Reno','NV','89501');
insert into public.fulfillment_locations(id,client_tenant_id,kind,code,name,timezone,address_id,created_by)
 select ('de500000-0000-4000-8000-00000000000'||n)::uuid,'de200000-0000-4000-8000-000000000001','store','QUALITY-'||n,'Quality test store '||n,
 'America/Chicago','de400000-0000-4000-8000-000000000001','de100000-0000-4000-8000-000000000001' from generate_series(1,2) n;
insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by)
 select 'de500000-0000-4000-8000-000000000001','client',id,case when user_id='de100000-0000-4000-8000-000000000001' then 'manager' else 'receiver' end,
 'de100000-0000-4000-8000-000000000001' from public.fulfillment_client_members where id::text like 'de300000-%';
insert into public.products(id,tenant_id,name,slug,classification)
 values('de600000-0000-4000-8000-000000000001','de200000-0000-4000-8000-000000000001','Quality test product','quality-test-product','cosmetic');
insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)
 values('de600000-0000-4000-8000-000000000001','de200000-0000-4000-8000-000000000001','QUALITY','de100000-0000-4000-8000-000000000001');
insert into public.product_variants(id,tenant_id,product_id,sku,name,status,public_visible)
 select ('de700000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'de200000-0000-4000-8000-000000000001',
 'de600000-0000-4000-8000-000000000001','QUALITY-'||case when n=1 then 'S1' else 'K'||n end,'Pack '||n,'hidden',false from unnest(array[1,6,10,12]) n;
insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)
 select id,product_id,right(id::text,12)::integer,sku,'de100000-0000-4000-8000-000000000001' from public.product_variants where id::text like 'de700000-%';
create temporary table quality_refs(key text primary key,data jsonb);
grant select,insert,update on quality_refs to authenticated;
create function pg_temp.quality_receive(reference text,size integer default 10,expiry date default current_date+30)
returns jsonb language sql as $$select public.receive_fulfillment_product_packages('de200000-0000-4000-8000-000000000001',null,'de500000-0000-4000-8000-000000000001',
 jsonb_build_object('variant_id','de700000-0000-4000-8000-'||lpad(size::text,12,'0'),'receiving_reference',reference,'supplier_lot_number','QUALITY-LOT',
 'manufactured_at',null,'expires_at',expiry,'package_count',3),gen_random_uuid())$$;
create function pg_temp.quality_review(reference text,patch jsonb default '{}',request uuid default gen_random_uuid(),expected timestamptz default null)
returns jsonb language sql as $$select public.review_fulfillment_package_quality('de200000-0000-4000-8000-000000000001',null,'de500000-0000-4000-8000-000000000001',
 (select (data->>'receipt_id')::uuid from quality_refs where key=reference),
 coalesce(expected,(select (data->>'batch_updated_at')::timestamptz from quality_refs where key=reference)),
 '{"decision":"release","inspection_reference":"INSPECT-100","review_notes":"Synthetic physical review only","package_count":3,"identity_checked":true,"condition_checked":true,"expiry_checked":true}'::jsonb||patch,request)$$;
create function pg_temp.quality_read(reference text) returns jsonb language sql as $$select public.read_fulfillment_package_quality(
 'de200000-0000-4000-8000-000000000001',null,'de500000-0000-4000-8000-000000000001',
 (select (data->>'receipt_id')::uuid from quality_refs where key=reference))$$;
select ok(not has_function_privilege('anon','public.review_fulfillment_package_quality(uuid,uuid,uuid,uuid,timestamptz,jsonb,uuid)','EXECUTE'),'anonymous cannot release quarantined stock');
select ok(not has_function_privilege('service_role','public.review_fulfillment_package_quality(uuid,uuid,uuid,uuid,timestamptz,jsonb,uuid)','EXECUTE'),'service cannot impersonate quality reviewer');
select ok(not has_function_privilege('anon','public.read_fulfillment_package_quality(uuid,uuid,uuid,uuid)','EXECUTE'),'anonymous cannot read quality review');
select ok(not has_function_privilege('authenticated','app_private.require_fulfillment_package_reviewer(uuid,uuid,uuid)','EXECUTE'),'review scope helper private');
select ok(not has_table_privilege('authenticated','app_private.fulfillment_package_quality_events','SELECT,INSERT,UPDATE,DELETE'),'quality evidence cannot be read or forged directly');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"de100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into quality_refs(key,data) select reference,pg_temp.quality_receive(reference) from unnest(array['RELEASE','HOLD','USED','ROLLBACK','RACE-RETRY','RACE-CHOICE','RACE-INIT','RACE-REVOKED']) reference;
insert into quality_refs values('RESERVED',pg_temp.quality_receive('RESERVED')),('RETIRED-PRODUCT',pg_temp.quality_receive('RETIRED-PRODUCT'));
insert into quality_refs values('EXPIRED',pg_temp.quality_receive('EXPIRED',10,current_date-1)),('TODAY',pg_temp.quality_receive('TODAY',10,current_date)),('UNKNOWN',pg_temp.quality_receive('UNKNOWN',10,null));
insert into quality_refs values('SINGLE',pg_temp.quality_receive('SINGLE',1)),('SIX',pg_temp.quality_receive('SIX',6)),('TWELVE',pg_temp.quality_receive('TWELVE',12));
update quality_refs set data=data||pg_temp.quality_read(key);
select is(pg_temp.quality_read('RELEASE')->>'current_source_quantity','0','preview distinguishes uninitialized receipt from sellable stock');
select is(pg_temp.quality_read('RELEASE')->'review','null'::jsonb,'no fake quality approval on receipt');
select set_config('request.jwt.claims','{"sub":"de100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.quality_review('RELEASE')$$,'42501','fulfillment_quality_manager_required','receiver permission is not manager quality authority');
select throws_ok($$select pg_temp.quality_read('RELEASE')$$,'42501','fulfillment_quality_manager_required','receiver cannot access manager review endpoint');
select set_config('request.jwt.claims','{"sub":"de100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($$select pg_temp.quality_review('RELEASE','{"package_count":2}')$$,'23514','fulfillment_quality_initial_receipt_required','partial release not silently implemented');
select throws_ok($$select pg_temp.quality_review('RELEASE','{"identity_checked":false}')$$,'23514','fulfillment_quality_attestation_required','identity attestation required');
select throws_ok($$select pg_temp.quality_review('RELEASE','{"condition_checked":false}')$$,'23514','fulfillment_quality_attestation_required','condition attestation required');
select throws_ok($$select pg_temp.quality_review('RELEASE','{"expiry_checked":false}')$$,'23514','fulfillment_quality_attestation_required','expiry attestation required');
select throws_ok($$select pg_temp.quality_review('RELEASE','{"expiry_checked":"true"}')$$,'22023','fulfillment_quality_input_invalid','text attestation not coerced');
select throws_ok($$select pg_temp.quality_review('RELEASE','{"inspection_reference":" "}')$$,'22023','fulfillment_quality_input_invalid','inspection reference mandatory');
select throws_ok($$select pg_temp.quality_review('RELEASE','{"review_notes":""}')$$,'22023','fulfillment_quality_input_invalid','review evidence notes mandatory');
select throws_ok($$select pg_temp.quality_review('RELEASE','{"package_count":1.5}')$$,'22023','fulfillment_quality_input_invalid','fractional packages rejected');
select throws_ok($$select pg_temp.quality_review('RELEASE','{"package_count":null}')$$,'22023','fulfillment_quality_input_invalid','null package count rejected');
select throws_ok($$select pg_temp.quality_review('RELEASE',null)$$,'22023','fulfillment_quality_input_invalid','null review rejected');
select throws_ok($$select pg_temp.quality_review('RELEASE','{"package_count":2147483648}')$$,'22023','fulfillment_quality_input_invalid','oversized packages rejected');
select throws_ok($$select pg_temp.quality_review('RELEASE','{"quantity_available":999}')$$,'22023','fulfillment_quality_input_invalid','caller cannot supply stock result');
select throws_ok($$select pg_temp.quality_review('RELEASE','{}',gen_random_uuid(),now()-interval '1 day')$$,'40001','fulfillment_quality_batch_changed','stale preview cannot release');
select throws_ok($$select pg_temp.quality_review('RELEASE','{}',null)$$,'22023','fulfillment_request_invalid','quality request identity mandatory');
select throws_ok($$select pg_temp.quality_review('RELEASE','{}',gen_random_uuid(),'infinity')$$,'22023','fulfillment_quality_input_invalid','infinite preview timestamp rejected');
select throws_ok($$select pg_temp.quality_review('EXPIRED')$$,'23514','fulfillment_quality_expiry_required','expired lot cannot be released');
select throws_ok($$select pg_temp.quality_review('TODAY')$$,'23514','fulfillment_quality_expiry_required','expiry today cannot be released under purchasing rule');
select throws_ok($$select pg_temp.quality_review('UNKNOWN')$$,'23514','fulfillment_quality_expiry_required','unknown expiry is not non-expiring approval');
insert into quality_refs values('release_result',pg_temp.quality_review('RELEASE','{}','de900000-0000-4000-8000-000000000001'));
select is((select data->>'package_count' from quality_refs where key='release_result'),'3','release counts three packages');
select is((select data->>'item_count' from quality_refs where key='release_result'),'30','ten-unit contents not separate single stock');
select is((select data->>'quantity_available_at_review' from quality_refs where key='release_result'),'3','full reviewed package quantity available');
select is(pg_temp.quality_review('RELEASE','{}','de900000-0000-4000-8000-000000000001')->>'replayed','true','same key replays event');
select throws_ok($$select pg_temp.quality_review('RELEASE','{"review_notes":"Changed"}','de900000-0000-4000-8000-000000000001')$$,'23505','fulfillment_request_conflict','changed retry not accepted');
select throws_ok($$select pg_temp.quality_review('RELEASE')$$,'23505','fulfillment_quality_already_reviewed','new request cannot release a second time');
select is(pg_temp.quality_read('RELEASE')->>'current_batch_status','available','canonical batch released');
select is(pg_temp.quality_read('RELEASE')->>'current_source_quantity','3','exact source projection initialized');
select is(pg_temp.quality_read('RELEASE')->'review'->>'decision','release','read exposes saved decision not inferred approval');
select throws_ok($$select public.initialize_fulfillment_batch_stock('de200000-0000-4000-8000-000000000001',null,'de500000-0000-4000-8000-000000000001',(select (data->>'batch_id')::uuid from quality_refs where key='RELEASE'),gen_random_uuid())$$,'23514','fulfillment_batch_stock_initialized_or_empty','old initializer cannot duplicate opening stock');
select is(pg_temp.quality_review('HOLD','{"decision":"hold","condition_checked":false}')->>'batch_status_at_review','held','failed condition can be recorded as hold');
select is(pg_temp.quality_read('HOLD')->>'current_source_quantity','0','quality hold creates no stock balance');
select throws_ok($$select pg_temp.quality_review('HOLD')$$,'23505','fulfillment_quality_already_reviewed','initial review cannot clear saved hold');
select is(pg_temp.quality_review('SINGLE')->>'item_count','3','single receipt releases three items');
select is(pg_temp.quality_review('SIX')->>'item_count','18','six-pack receipt releases eighteen contents');
select is(pg_temp.quality_review('TWELVE')->>'item_count','36','twelve-pack receipt releases thirty-six contents');
reset role;
select is((select count(*)::integer from public.fulfillment_stock_ledger),4,'one opening entry per released receipt only');
select is((select sum(quantity_on_hand)::integer from public.fulfillment_stock_balances),12,'package counts remain canonical across sizes');
select is((select count(*)::integer from app_private.fulfillment_package_quality_events),5,'each initial decision has one immutable event');
select is((select count(*)::integer from public.products where public_visible),0,'release does not publish products');
select is((select count(*)::integer from app_private.organization_pricing_settings),0,'release grants no pricing approval');
select is((select count(*)::integer from public.order_inventory_reservations),0,'release creates or consumes no reservation');
select is((select actor_user_id from app_private.fulfillment_package_quality_events where receipt_id=(select (data->>'receipt_id')::uuid from quality_refs where key='RELEASE')),'de100000-0000-4000-8000-000000000001'::uuid,'review records actual authenticated manager');
select throws_ok($$delete from app_private.fulfillment_package_quality_events$$,'42501','fulfillment_immutable_record','quality audit cannot be deleted');
select throws_ok($$update app_private.fulfillment_package_quality_events set review_notes='Changed'$$,'42501','fulfillment_immutable_record','quality evidence cannot be rewritten');
-- Existing hold/recall and any prior projection must not be overwritten.
update public.batches set status='recalled' where id=(select (data->>'batch_id')::uuid from quality_refs where key='USED');
set local role authenticated;
select throws_ok($$select pg_temp.quality_review('USED')$$,'23514','fulfillment_quality_initial_receipt_required','recall cannot be cleared by initial release');
reset role;
update public.batches set status='quarantined' where id=(select (data->>'batch_id')::uuid from quality_refs where key='USED');
insert into public.fulfillment_stock_balances(stock_owner_tenant_id,location_id,batch_id,quantity_on_hand)
 values('de200000-0000-4000-8000-000000000001','de500000-0000-4000-8000-000000000001',(select (data->>'batch_id')::uuid from quality_refs where key='USED'),0);
set local role authenticated;
select throws_ok($$select pg_temp.quality_review('USED')$$,'23514','fulfillment_quality_stock_already_used','even preexisting zero projection blocks opening replacement');
select throws_ok($$select public.read_fulfillment_package_quality('de200000-0000-4000-8000-000000000001',null,'de500000-0000-4000-8000-000000000002',(select (data->>'receipt_id')::uuid from quality_refs where key='RELEASE'))$$,'42501','fulfillment_receiving_location_required','wrong location assignment denies quality read');
reset role;
insert into public.orders(id,tenant_id,order_number,status,payment_status)
 values('dea00000-0000-4000-8000-000000000001','de200000-0000-4000-8000-000000000001','QUALITY-RESERVED','awaiting_payment','pending');
insert into public.order_items(id,tenant_id,order_id,product_id,variant_id,batch_id,product_name,sku,quantity,unit_price_cents,total_cents)
 values('deb00000-0000-4000-8000-000000000001','de200000-0000-4000-8000-000000000001','dea00000-0000-4000-8000-000000000001',
 'de600000-0000-4000-8000-000000000001','de700000-0000-4000-8000-000000000010',(select (data->>'batch_id')::uuid from quality_refs where key='RESERVED'),'Reserved product','QUALITY-K10',1,100,100);
insert into public.order_inventory_reservations(tenant_id,order_id,order_item_id,batch_id,quantity,status,expires_at)
 values('de200000-0000-4000-8000-000000000001','dea00000-0000-4000-8000-000000000001','deb00000-0000-4000-8000-000000000001',
 (select (data->>'batch_id')::uuid from quality_refs where key='RESERVED'),1,'reserved',now()+interval '1 day');
set local role authenticated;
select throws_ok($$select pg_temp.quality_review('RESERVED')$$,'23514','fulfillment_quality_stock_already_used','reserved stock cannot be reintroduced by review');
reset role;
select is((select quantity from public.order_inventory_reservations where order_id='dea00000-0000-4000-8000-000000000001'),1,'blocked review leaves existing reservation unchanged');
update public.products set status='archived' where id='de600000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.quality_review('RETIRED-PRODUCT')$$,'23514','fulfillment_quality_pack_unavailable','archived product cannot be released');
reset role;
update public.products set status='draft' where id='de600000-0000-4000-8000-000000000001';
-- A post-ledger audit failure must roll back batch, balance, ledger and request.
create function public.synthetic_reject_quality_event() returns trigger language plpgsql as $$begin raise exception 'synthetic_quality_failure' using errcode='23514';end$$;
create trigger synthetic_reject_quality_event before insert on app_private.fulfillment_package_quality_events
 for each row when(new.inspection_reference='FAIL-AUDIT') execute function public.synthetic_reject_quality_event();
set local role authenticated;
select throws_ok($$select pg_temp.quality_review('ROLLBACK','{"inspection_reference":"FAIL-AUDIT"}','de900000-0000-4000-8000-000000000009')$$,'23514','synthetic_quality_failure','failure after stock writes aborts release');
reset role;
select is((select status from public.batches where id=(select (data->>'batch_id')::uuid from quality_refs where key='ROLLBACK')),'quarantined','failed release restores quarantine');
select is((select count(*)::integer from public.fulfillment_stock_ledger where batch_id=(select (data->>'batch_id')::uuid from quality_refs where key='ROLLBACK')),0,'failed release leaves no ledger');
select is((select count(*)::integer from public.fulfillment_stock_balances where batch_id=(select (data->>'batch_id')::uuid from quality_refs where key='ROLLBACK')),0,'failed release leaves no projection');
select is((select count(*)::integer from public.fulfillment_access_request_receipts where request_id='de900000-0000-4000-8000-000000000009'),0,'failed release leaves no success receipt');
drop trigger synthetic_reject_quality_event on app_private.fulfillment_package_quality_events;
drop function public.synthetic_reject_quality_event();
-- Replay must remain an original event after stock changes, not a second opening.
update public.batches set quantity_available=2,status='held',updated_at=clock_timestamp() where id=(select (data->>'batch_id')::uuid from quality_refs where key='RELEASE');
set local role authenticated;
select is(pg_temp.quality_review('RELEASE','{}','de900000-0000-4000-8000-000000000001')->>'quantity_available_at_review','3','replay explicitly reports historical reviewed quantity');
select is(pg_temp.quality_read('RELEASE')->>'current_batch_status','held','current hold remains visible separately');
reset role;
update public.fulfillment_location_assignments set role='receiver' where client_membership_id='de300000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.quality_review('RELEASE','{}','de900000-0000-4000-8000-000000000001')$$,'42501','fulfillment_quality_manager_required','replay rechecks manager demotion');
reset role;
update public.fulfillment_location_assignments set role='manager' where client_membership_id='de300000-0000-4000-8000-000000000001';
update public.fulfillment_locations set status='held' where id='de500000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.quality_review('RELEASE','{}','de900000-0000-4000-8000-000000000001')$$,'23514','fulfillment_location_unavailable','held location denies historical replay');
reset role;
update public.fulfillment_locations set status='active';
update auth.users set banned_until=now()+interval '1 day' where id='de100000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.quality_read('RELEASE')$$,'42501','fulfillment_access_denied','banned actor cannot read quality evidence via stale JWT');
reset role;
update auth.users set banned_until=null where id='de100000-0000-4000-8000-000000000001';
rollback;
