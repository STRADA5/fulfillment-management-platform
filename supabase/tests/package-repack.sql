-- Synthetic source eligibility only. Never run on hosted services.
begin;
set local search_path=public;
set local request.jwt.claim.role='authenticated';
insert into auth.users(id,email,email_confirmed_at) values
 ('df100000-0000-4000-8000-000000000001','repack-manager@example.test',now()),
 ('df100000-0000-4000-8000-000000000002','repack-receiver@example.test',now());
insert into public.profiles(id,email) select id,email from auth.users where id::text like 'df100000-%';
insert into public.tenants(id,name,slug,support_email) values
 ('df200000-0000-4000-8000-000000000001','Repack owner','repack-owner','repack-manager@example.test');
insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by)
 values('df200000-0000-4000-8000-000000000001','df100000-0000-4000-8000-000000000001');
insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,created_by)
 select ('df300000-0000-4000-8000-00000000000'||n)::uuid,'df200000-0000-4000-8000-000000000001',
 ('df100000-0000-4000-8000-00000000000'||n)::uuid,'client_manager','df100000-0000-4000-8000-000000000001' from generate_series(1,2) n;
insert into public.fulfillment_location_addresses(id,name,line1,city,region,postal_code)
 values('df400000-0000-4000-8000-000000000001','Synthetic repack','100 Fictional Road','Reno','NV','89501');
insert into public.fulfillment_locations(id,client_tenant_id,kind,code,name,timezone,address_id,created_by)
 select ('df500000-0000-4000-8000-00000000000'||n)::uuid,'df200000-0000-4000-8000-000000000001','store','REPACK-'||n,'Synthetic repack '||n,
 'America/Chicago','df400000-0000-4000-8000-000000000001','df100000-0000-4000-8000-000000000001' from generate_series(1,2) n;
insert into public.fulfillment_location_assignments(location_id,membership_scope,client_membership_id,role,created_by)
 select 'df500000-0000-4000-8000-000000000001','client',id,case when user_id='df100000-0000-4000-8000-000000000001' then 'manager' else 'receiver' end,
 'df100000-0000-4000-8000-000000000001' from public.fulfillment_client_members where id::text like 'df300000-%';
insert into public.products(id,tenant_id,name,slug,classification)
 values('df600000-0000-4000-8000-000000000001','df200000-0000-4000-8000-000000000001','Repack product','repack-product','cosmetic');
insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)
 values('df600000-0000-4000-8000-000000000001','df200000-0000-4000-8000-000000000001','REPACK','df100000-0000-4000-8000-000000000001');
insert into public.product_variants(id,tenant_id,product_id,sku,name,status,public_visible)
 select ('df700000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'df200000-0000-4000-8000-000000000001',
 'df600000-0000-4000-8000-000000000001','REPACK-'||case when n=1 then 'S1' else 'K'||n end,'Pack '||n,'hidden',false from unnest(array[1,6,10,12]) n;
insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)
 select id,product_id,right(id::text,12)::integer,sku,'df100000-0000-4000-8000-000000000001' from public.product_variants where id::text like 'df700000-%';
create temporary table repack_refs(key text primary key,data jsonb);
grant select,insert,update on repack_refs to authenticated;
create function pg_temp.repack_receive(reference text,size integer default 10,packages integer default 3,expiry date default current_date+30)
returns jsonb language sql as $$select public.receive_fulfillment_product_packages('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 jsonb_build_object('variant_id','df700000-0000-4000-8000-'||lpad(size::text,12,'0'),'receiving_reference',reference,'supplier_lot_number','SAME-SUPPLIER-LOT',
 'manufactured_at','2025-01-01','expires_at',expiry,'package_count',packages),gen_random_uuid())$$;
create function pg_temp.repack_release(reference text) returns jsonb language sql as $$
 select public.review_fulfillment_package_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'receipt_id')::uuid from repack_refs where key=reference),
 (public.read_fulfillment_package_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'receipt_id')::uuid from repack_refs where key=reference))->>'batch_updated_at')::timestamptz,
 jsonb_build_object('decision','release','inspection_reference','REPACK-SOURCE-INSPECTION','review_notes','Synthetic original goods review',
 'package_count',(select (data->>'package_count')::integer from repack_refs where key=reference),
 'identity_checked',true,'condition_checked',true,'expiry_checked',true),gen_random_uuid())$$;
create function pg_temp.repack_preview(reference text default 'TEN',packages integer default 1,size integer default 6,targets integer default null)
returns jsonb language sql as $$select public.preview_fulfillment_package_repack('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'batch_id')::uuid from repack_refs where key=reference),packages,size,targets)$$;

-- The same synthetic product/receipt fixture is repeated here in a separate
-- rollback-only transaction, not installed or imported from any hosted project.
create function pg_temp.repack_save(reference text default 'TEN',patch jsonb default '{}',request uuid default gen_random_uuid(),
 expected timestamptz default null,version integer default null) returns jsonb language sql as $$
 select public.repack_fulfillment_product_packages('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'batch_id')::uuid from repack_refs where key=reference),
 coalesce(expected,(select (data->>'batch_updated_at')::timestamptz from repack_refs where key=reference)),
 coalesce(version,(select (data->>'balance_version')::integer from repack_refs where key=reference)),
 jsonb_build_object('package_count',1,'target_size',6,'target_count',1,'operation_reference','REPACK-'||reference,
 'notes','Synthetic physical repack; outputs await quality review','physically_repacked',true,'identity_checked',true,'condition_checked',true,'expiry_checked',true)||patch,request)$$;
create temporary table repack_results(key text primary key,data jsonb);
grant select,insert on repack_results to authenticated;
select ok(not has_function_privilege('anon','public.repack_fulfillment_product_packages(uuid,uuid,uuid,uuid,timestamptz,integer,jsonb,uuid)','EXECUTE'),'anonymous cannot repack');
select ok(not has_function_privilege('service_role','public.repack_fulfillment_product_packages(uuid,uuid,uuid,uuid,timestamptz,integer,jsonb,uuid)','EXECUTE'),'service key cannot repack as an actor');
select ok(not has_table_privilege('authenticated','app_private.fulfillment_package_repack_events','SELECT,INSERT,UPDATE,DELETE'),'repack audit private');
select ok(not has_table_privilege('service_role','app_private.fulfillment_package_repack_outputs','SELECT,INSERT,UPDATE,DELETE'),'output genealogy private');
select ok(not has_function_privilege('anon','public.read_fulfillment_package_repack(uuid,uuid,uuid,uuid)','EXECUTE'),'anonymous cannot read repack history');
select ok(not has_function_privilege('service_role','public.read_fulfillment_package_repack(uuid,uuid,uuid,uuid)','EXECUTE'),'service cannot read manager history');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into repack_refs select name,pg_temp.repack_receive(name) from unnest(array[
 'TEN','TWENTY','RETRY','ROLLBACK','STALE','RESERVED','RACE-RETRY','RACE-CHOICE','RACE-RESERVE','RACE-REVOKE','RACE-REF1','RACE-REF2','RACE-OUTPUT']) name;
insert into repack_refs values('SIX',pg_temp.repack_receive('SIX',6)),('SINGLE',pg_temp.repack_receive('SINGLE',1,12)),('TWELVE',pg_temp.repack_receive('TWELVE',12));
select pg_temp.repack_release(key) from repack_refs;
update repack_refs r set data=data||(public.preview_fulfillment_package_repack('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (data->>'batch_id')::uuid,case when key='SINGLE' then 6 else 1 end,case when key='SIX' then 1 else 6 end)->'source');
select throws_ok($$select pg_temp.repack_save('TEN','{"package_count":0}')$$,'22023','fulfillment_repack_input_invalid','zero count rejected');
select throws_ok($$select pg_temp.repack_save('TEN','{"package_count":1.5}')$$,'22023','fulfillment_repack_input_invalid','fractional count rejected');
select throws_ok($$select pg_temp.repack_save('TEN','{"package_count":"1"}')$$,'22023','fulfillment_repack_input_invalid','text count not coerced');
select throws_ok($$select pg_temp.repack_save('TEN','{"package_count":2147483648}')$$,'22023','fulfillment_repack_input_invalid','count overflow rejected');
select throws_ok($$select pg_temp.repack_save('TEN','{"target_count":null}')$$,'22023','fulfillment_repack_input_invalid','explicit reviewed target quantity required');
select throws_ok($$select pg_temp.repack_save('TEN','{"target_size":8}')$$,'22023','fulfillment_repack_input_invalid','unsupported size rejected by fresh eligibility');
select throws_ok($$select pg_temp.repack_save('TEN','{"physically_repacked":false}')$$,'23514','fulfillment_repack_attestation_required','physical repacking must be confirmed');
select throws_ok($$select pg_temp.repack_save('TEN','{"identity_checked":false}')$$,'23514','fulfillment_repack_attestation_required','identity attestation required');
select throws_ok($$select pg_temp.repack_save('TEN','{"condition_checked":false}')$$,'23514','fulfillment_repack_attestation_required','condition attestation required');
select throws_ok($$select pg_temp.repack_save('TEN','{"expiry_checked":false}')$$,'23514','fulfillment_repack_attestation_required','expiry attestation required');
select throws_ok($$select pg_temp.repack_save('TEN','{"expiry_checked":"true"}')$$,'22023','fulfillment_repack_input_invalid','text flags not coerced');
select throws_ok($$select pg_temp.repack_save('TEN','{"quantity_available":10}')$$,'22023','fulfillment_repack_input_invalid','caller cannot release outputs');
select throws_ok($$select pg_temp.repack_save('TEN','{"notes":""}')$$,'22023','fulfillment_repack_input_invalid','review notes required');
select throws_ok($$select pg_temp.repack_save('TEN','{"operation_reference":" "}')$$,'22023','fulfillment_repack_input_invalid','work reference required');
select throws_ok($$select pg_temp.repack_save('TEN','{}',null)$$,'22023','fulfillment_request_invalid','request identity required');
select throws_ok($$select pg_temp.repack_save('TEN','{}',gen_random_uuid(),'2020-01-01')$$,'40001','fulfillment_repack_source_changed','stale batch version rejected');
select throws_ok($$select pg_temp.repack_save('TEN','{}',gen_random_uuid(),null,999)$$,'40001','fulfillment_repack_source_changed','stale exact-source version rejected');
select throws_ok($$select pg_temp.repack_save('TEN','{"package_count":4}')$$,'23514','fulfillment_repack_insufficient_source','cannot consume unavailable packages');
select throws_ok($$select pg_temp.repack_save('TEN','{"target_size":12}')$$,'23514','fulfillment_repack_contents_invalid','cannot make twelve from ten');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.repack_save()$$,'42501','fulfillment_quality_manager_required','receiver is not a repacking manager');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into repack_results values('TEN',pg_temp.repack_save('TEN','{"operation_reference":" repack-ten "}','df900000-0000-4000-8000-000000000001'));
select is((select data->>'input_item_count' from repack_results where key='TEN'),'10','one ten-pack consumed as ten contents');
select is((select data->>'output_item_count' from repack_results where key='TEN'),'10','all ten contents recorded');
select is((select data->'outputs'->0->>'package_count' from repack_results where key='TEN'),'1','one six-pack produced');
select is((select data->'outputs'->1->>'package_count' from repack_results where key='TEN'),'4','four singles produced');
select is((select data->'outputs'->0->>'sku' from repack_results where key='TEN'),'REPACK-K6','kit uses exact registered SKU');
select is((select data->'outputs'->1->>'sku' from repack_results where key='TEN'),'REPACK-S1','singles use distinct registered SKU');
select is((select data->>'operation_reference' from repack_results where key='TEN'),'REPACK-TEN','reference normalized');
select is((select data->>'source_batch_quantity_available_at_repack' from repack_results where key='TEN'),'2','canonical source decremented once');
select is((select data->>'source_quantity_available_at_repack' from repack_results where key='TEN'),'2','exact source decremented once');
select is(pg_temp.repack_save('TEN','{}','df900000-0000-4000-8000-000000000001')->>'replayed','true','same normalized payload retry returns prior event');
select throws_ok($$select pg_temp.repack_save('TEN','{"target_count":2}','df900000-0000-4000-8000-000000000001')$$,'23505','fulfillment_request_conflict','changed retry cannot consume again');
select throws_ok($$select pg_temp.repack_save('TEN')$$,'23505','fulfillment_repack_reference_exists','new key cannot repeat work reference');
insert into repack_results values('TWENTY',pg_temp.repack_save('TWENTY','{"package_count":2,"target_size":12}'));
select is((select data->>'input_item_count' from repack_results where key='TWENTY'),'20','two ten-packs consumed');
select is((select data->'outputs'->0->>'package_count' from repack_results where key='TWENTY'),'1','one twelve-pack produced');
select is((select data->'outputs'->1->>'package_count' from repack_results where key='TWENTY'),'8','eight singles produced');
insert into repack_results values('SIX',pg_temp.repack_save('SIX','{"package_count":2,"target_size":12}'));
select is(jsonb_array_length((select data->'outputs' from repack_results where key='SIX')),1,'exact fit produces no extra singles batch');
insert into repack_results values('SINGLE',pg_temp.repack_save('SINGLE','{"package_count":6}'));
select is((select data->'outputs'->0->>'package_count' from repack_results where key='SINGLE'),'1','six singles make one six-pack');
insert into repack_results values('TWELVE',pg_temp.repack_save('TWELVE','{"target_size":1,"target_count":12}'));
select is((select data->'outputs'->0->>'package_count' from repack_results where key='TWELVE'),'12','twelve-pack splits into twelve singles');
reset role;
select is((select count(*)::integer from app_private.fulfillment_package_repack_events),5,'one immutable event per conversion');
select is((select count(*)::integer from public.fulfillment_stock_ledger where event_type='package_repack_consume'),5,'one consumption ledger per conversion');
select is((select sum(o.item_count)::integer from app_private.fulfillment_package_repack_outputs o),60,'all converted contents conserved in outputs');
select is((select count(*)::integer from app_private.fulfillment_package_receipts),16,'repacking is not another delivery receipt');
select is((select count(*)::integer from public.fulfillment_stock_balances b join app_private.fulfillment_package_repack_outputs o on o.batch_id=b.batch_id),0,'outputs have no sellable balance');
select is((select sum(b.quantity_available)::integer from public.batches b join app_private.fulfillment_package_repack_outputs o on o.batch_id=b.id),0,'outputs remain unavailable');
select ok(not exists(select 1 from public.batches b join app_private.fulfillment_package_repack_outputs o on o.batch_id=b.id where b.status<>'quarantined'),'every produced lot quarantined');
select ok(not exists(select 1 from public.batches b join app_private.fulfillment_package_repack_outputs o on o.batch_id=b.id
 join app_private.fulfillment_package_repack_events e on e.id=o.event_id join public.batches source on source.id=e.source_batch_id
 where b.tenant_id<>e.owner_tenant_id or b.product_id<>source.product_id or b.manufactured_at is distinct from source.manufactured_at or b.expires_at is distinct from source.expires_at),'ownership product and manufacture/expiry inherited exactly');
select is((select actor_user_id from app_private.fulfillment_package_repack_events where operation_reference='REPACK-TEN'),'df100000-0000-4000-8000-000000000001'::uuid,'actual manager audited');
select is((select sum(b.quantity_available*10)::integer from public.batches b join app_private.fulfillment_package_receipts r on r.batch_id=b.id
 where r.receiving_reference='TEN')+(select sum(o.item_count)::integer from app_private.fulfillment_package_repack_outputs o join app_private.fulfillment_package_repack_events e on e.id=o.event_id where e.operation_reference='REPACK-TEN'),30,'source remainder plus outputs retains original thirty contents');
select is((select count(*)::integer from public.product_variants where public_visible),0,'no catalog publication');
select is((select count(*)::integer from public.order_inventory_reservations),0,'repacking creates no customer reservation');
select throws_ok($$update app_private.fulfillment_package_repack_events set notes='changed'$$,'42501','fulfillment_immutable_record','repack evidence immutable');
select throws_ok($$delete from app_private.fulfillment_package_repack_outputs$$,'42501','fulfillment_immutable_record','output genealogy cannot be erased');
select throws_ok($$update public.batches set expires_at=expires_at+1 where id=(select (data->'outputs'->0->>'batch_id')::uuid from repack_results where key='TEN')$$,'42501','fulfillment_repack_output_immutable','output expiry cannot be extended');
select throws_ok($$update public.batches set quantity_received=99 where id=(select (data->'outputs'->0->>'batch_id')::uuid from repack_results where key='TEN')$$,'42501','fulfillment_repack_output_immutable','produced quantity immutable');
select throws_ok($$update public.batches set status='available' where id=(select (data->'outputs'->0->>'batch_id')::uuid from repack_results where key='TEN')$$,'23514','fulfillment_repack_output_release_unavailable','status toggle cannot bypass output quality');
select throws_ok($$insert into public.fulfillment_stock_balances(stock_owner_tenant_id,location_id,batch_id,quantity_on_hand)
 values('df200000-0000-4000-8000-000000000001','df500000-0000-4000-8000-000000000001',(select (data->'outputs'->0->>'batch_id')::uuid from repack_results where key='TEN'),1)$$,
 '23514','fulfillment_repack_output_release_unavailable','positive projection cannot bypass output quarantine');
select throws_ok($$insert into public.fulfillment_stock_ledger(stock_owner_tenant_id,location_id,batch_id,quantity_delta,event_type,source_type,source_id,request_id,actor_user_id)
 values('df200000-0000-4000-8000-000000000001','df500000-0000-4000-8000-000000000001',(select (data->'outputs'->0->>'batch_id')::uuid from repack_results where key='TEN'),1,
 'opening_balance','batch',(select (data->'outputs'->0->>'batch_id')::uuid from repack_results where key='TEN'),gen_random_uuid(),'df100000-0000-4000-8000-000000000001')$$,
 '23514','fulfillment_repack_output_release_unavailable','ledger opening cannot bypass output quarantine');
insert into public.orders(id,tenant_id,order_number,status,payment_status)
 values('dfa00000-0000-4000-8000-000000000001','df200000-0000-4000-8000-000000000001','REPACK-RESERVED','awaiting_payment','pending');
insert into public.order_items(id,tenant_id,order_id,product_id,variant_id,batch_id,product_name,sku,quantity,unit_price_cents,total_cents)
 values('dfb00000-0000-4000-8000-000000000001','df200000-0000-4000-8000-000000000001','dfa00000-0000-4000-8000-000000000001',
 'df600000-0000-4000-8000-000000000001','df700000-0000-4000-8000-000000000010',(select (data->>'batch_id')::uuid from repack_refs where key='RESERVED'),'Synthetic reserved','REPACK-K10',1,100,100),
 ('dfb00000-0000-4000-8000-000000000002','df200000-0000-4000-8000-000000000001','dfa00000-0000-4000-8000-000000000001',
 'df600000-0000-4000-8000-000000000001','df700000-0000-4000-8000-000000000006',(select (data->'outputs'->0->>'batch_id')::uuid from repack_results where key='TEN'),'Quarantined output','REPACK-K6',1,100,100);
insert into public.order_inventory_reservations(tenant_id,order_id,order_item_id,batch_id,quantity,status,expires_at)
 values('df200000-0000-4000-8000-000000000001','dfa00000-0000-4000-8000-000000000001','dfb00000-0000-4000-8000-000000000001',
 (select (data->>'batch_id')::uuid from repack_refs where key='RESERVED'),1,'allocated',now()+interval '1 day');
select throws_ok($$insert into public.order_inventory_reservations(tenant_id,order_id,order_item_id,batch_id,quantity,status,expires_at)
 values('df200000-0000-4000-8000-000000000001','dfa00000-0000-4000-8000-000000000001','dfb00000-0000-4000-8000-000000000002',
 (select (data->'outputs'->0->>'batch_id')::uuid from repack_results where key='TEN'),1,'reserved',now()+interval '1 day')$$,
 '23514','fulfillment_repack_output_release_unavailable','direct reservation cannot bypass output quarantine');
set local role authenticated;
select throws_ok($$select pg_temp.repack_save('RESERVED')$$,'23514','fulfillment_repack_reserved_source','allocated source remains protected even when some packages are free');
select throws_ok($$select public.read_fulfillment_package_repack('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000002',
 (select (data->>'repack_event_id')::uuid from repack_results where key='TEN'))$$,'42501','fulfillment_receiving_location_required','wrong source assignment cannot read event');
select throws_ok($$select public.initialize_fulfillment_batch_stock('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',(select (data->'outputs'->0->>'batch_id')::uuid from repack_results where key='TEN'),gen_random_uuid())$$,
 '23514','fulfillment_batch_stock_initialized_or_empty','legacy initializer cannot open produced stock');
select throws_ok($$select public.preview_fulfillment_package_repack('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',(select (data->'outputs'->0->>'batch_id')::uuid from repack_results where key='TEN'),1,1)$$,
 '23514','fulfillment_repack_original_receipt_required','derivative lots not treated as original deliveries');
select is(public.read_fulfillment_package_repack('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'repack_event_id')::uuid from repack_results where key='TEN'))->'result_at_repack'->>'source_quantity_available_at_repack','2','history explicitly reports original result');
reset role;
create function public.synthetic_reject_repack_event() returns trigger language plpgsql as $$begin raise exception 'synthetic_repack_failure' using errcode='23514';end$$;
create trigger synthetic_reject_repack_event before insert on app_private.fulfillment_package_repack_events
 for each row when(new.operation_reference='FAIL-REPACK-AUDIT') execute function public.synthetic_reject_repack_event();
create temporary table rollback_before as select (select count(*)::integer from public.batches) batches,
 (select count(*)::integer from app_private.fulfillment_package_repack_events) events,
 (select count(*)::integer from app_private.fulfillment_package_repack_outputs) outputs,
 (select count(*)::integer from public.fulfillment_stock_ledger) ledger;
set local role authenticated;
select throws_ok($$select pg_temp.repack_save('ROLLBACK','{"operation_reference":"FAIL-REPACK-AUDIT"}','df900000-0000-4000-8000-000000000009')$$,'23514','synthetic_repack_failure','post-output audit failure aborts whole conversion');
reset role;
select is((select count(*)::integer from public.batches),(select batches from rollback_before),'failed repack leaves no output batch');
select is((select quantity_available from public.batches where id=(select (data->>'batch_id')::uuid from repack_refs where key='ROLLBACK')),3,'failed repack restores source batch');
select is((select quantity_on_hand from public.fulfillment_stock_balances where batch_id=(select (data->>'batch_id')::uuid from repack_refs where key='ROLLBACK')),3,'failed repack restores exact source');
select is((select count(*)::integer from public.fulfillment_stock_ledger where event_type='package_repack_consume' and batch_id=(select (data->>'batch_id')::uuid from repack_refs where key='ROLLBACK')),0,'failed repack leaves no consumption ledger');
select is((select count(*)::integer from public.fulfillment_access_request_receipts where request_id='df900000-0000-4000-8000-000000000009'),0,'failed repack has no success receipt');
drop trigger synthetic_reject_repack_event on app_private.fulfillment_package_repack_events;
drop function public.synthetic_reject_repack_event();
-- Fail after both private genealogy tables have been inserted, at the very last
-- success-receipt boundary. All stock, genealogy and audit must still roll back.
create function public.synthetic_reject_repack_request() returns trigger language plpgsql as $$begin raise exception 'synthetic_repack_request_failure' using errcode='23514';end$$;
create trigger synthetic_reject_repack_request before insert on public.fulfillment_access_request_receipts
 for each row when(new.action='repack_product_packages' and new.payload->'repack'->>'operation_reference'='FAIL-REPACK-REQUEST') execute function public.synthetic_reject_repack_request();
set local role authenticated;
select throws_ok($$select pg_temp.repack_save('ROLLBACK','{"operation_reference":"FAIL-REPACK-REQUEST"}','df900000-0000-4000-8000-000000000010')$$,'23514','synthetic_repack_request_failure','final success receipt failure rolls back persisted genealogy too');
reset role;
select is((select count(*)::integer from public.batches),(select batches from rollback_before),'late failure removes produced batches');
select is((select count(*)::integer from app_private.fulfillment_package_repack_events),(select events from rollback_before),'late failure removes event');
select is((select count(*)::integer from app_private.fulfillment_package_repack_outputs),(select outputs from rollback_before),'late failure removes genealogy');
select is((select count(*)::integer from public.fulfillment_stock_ledger),(select ledger from rollback_before),'late failure removes consumption entry');
select is((select quantity_available from public.batches where id=(select (data->>'batch_id')::uuid from repack_refs where key='ROLLBACK')),3,'late failure restores canonical source');
select is((select quantity_on_hand from public.fulfillment_stock_balances where batch_id=(select (data->>'batch_id')::uuid from repack_refs where key='ROLLBACK')),3,'late failure restores source projection');
select is((select count(*)::integer from public.fulfillment_access_request_receipts where request_id='df900000-0000-4000-8000-000000000010'),0,'late failure leaves no successful request');
drop trigger synthetic_reject_repack_request on public.fulfillment_access_request_receipts;
drop function public.synthetic_reject_repack_request();
update public.batches set status='held' where id=(select (data->>'batch_id')::uuid from repack_refs where key='TEN');
set local role authenticated;
select is(pg_temp.repack_save('TEN','{}','df900000-0000-4000-8000-000000000001')->>'source_quantity_available_at_repack','2','retry remains historical after later source hold');
reset role;
update public.fulfillment_location_assignments set role='receiver' where client_membership_id='df300000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.repack_save('TEN','{}','df900000-0000-4000-8000-000000000001')$$,'42501','fulfillment_quality_manager_required','retry requires current manager authority');
select throws_ok($$select public.read_fulfillment_package_repack('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'repack_event_id')::uuid from repack_results where key='TEN'))$$,'42501','fulfillment_quality_manager_required','history requires current manager authority');
reset role;
update public.fulfillment_location_assignments set role='manager' where client_membership_id='df300000-0000-4000-8000-000000000001';
update public.batches set status='held' where id=(select (data->>'batch_id')::uuid from repack_refs where key='STALE');
set local role authenticated;
select throws_ok($$select pg_temp.repack_save('STALE')$$,'23514','fulfillment_repack_source_unavailable','fresh eligibility rejects newly held source even without timestamp change');
reset role;
update public.batches set status='available',updated_at=clock_timestamp() where id=(select (data->>'batch_id')::uuid from repack_refs where key='STALE');
set local role authenticated;
select throws_ok($$select pg_temp.repack_save('STALE')$$,'40001','fulfillment_repack_source_changed','stale review cannot consume changed source');
reset role;
rollback;

