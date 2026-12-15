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

create temporary table work_refs(key text primary key,data jsonb);
grant select,insert,update on work_refs to authenticated;
create function pg_temp.stage_work(reference text default 'TEN',patch jsonb default '{}',request uuid default gen_random_uuid(),expected timestamptz default null,version integer default null)
returns jsonb language sql as $$select public.stage_fulfillment_repack_work('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'batch_id')::uuid from repack_refs where key=reference),
 coalesce(expected,(select (data->>'batch_updated_at')::timestamptz from repack_refs where key=reference)),
 coalesce(version,(select (data->>'balance_version')::integer from repack_refs where key=reference)),
 jsonb_build_object('package_count',1,'target_size',6,'target_count',1,'operation_reference','WORK-'||reference,'notes','Synthetic hold before physical work','identity_checked',true,'physical_work_not_started',true)||patch,request)$$;
create function pg_temp.cancel_work(reference text default 'TEN',patch jsonb default '{}',request uuid default gen_random_uuid(),version integer default 1)
returns jsonb language sql as $$select public.cancel_untouched_fulfillment_repack_work('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'work_id')::uuid from work_refs where key=reference),version,
 '{"source_packages_counted":3,"goods_untouched":true,"identity_checked":true,"condition_checked":true,"inspection_reference":"WORK-CANCEL-INSPECTION","notes":"Synthetic full original package count, no physical work begun"}'::jsonb||patch,request)$$;
create function pg_temp.read_work(reference text default 'TEN') returns jsonb language sql as $$select public.read_fulfillment_repack_work(
 'df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',(select (data->>'work_id')::uuid from work_refs where key=reference))$$;
select ok(not has_function_privilege('anon','public.stage_fulfillment_repack_work(uuid,uuid,uuid,uuid,timestamptz,integer,jsonb,uuid)','EXECUTE'),'anonymous cannot stage physical work');
select ok(not has_function_privilege('service_role','public.stage_fulfillment_repack_work(uuid,uuid,uuid,uuid,timestamptz,integer,jsonb,uuid)','EXECUTE'),'service key cannot stage as a manager');
select ok(not has_function_privilege('service_role','public.cancel_untouched_fulfillment_repack_work(uuid,uuid,uuid,uuid,integer,jsonb,uuid)','EXECUTE'),'service key cannot clear work hold');
select ok(not has_function_privilege('anon','public.read_fulfillment_repack_work(uuid,uuid,uuid,uuid)','EXECUTE'),'anonymous cannot read work');
select ok(not has_table_privilege('authenticated','app_private.fulfillment_repack_work','SELECT,INSERT,UPDATE,DELETE'),'work projection is private');
select ok(not has_table_privilege('service_role','app_private.fulfillment_repack_work_events','SELECT,INSERT,UPDATE,DELETE'),'work audit is private');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into repack_refs select name,pg_temp.repack_receive(name) from unnest(array[
 'TEN','HELD','RECALL','CHANGED','ROLLBACK','CANCEL-FAIL','RESERVED','MULTISOURCE','TRANSFER',
 'RACE-RETRY','RACE-CHOICE','RACE-ORDER','RACE-REVOKE','RACE-CANCEL','RACE-INSERT','RACE-NEW-HOLD']) name;
select pg_temp.repack_release(key) from repack_refs;
update repack_refs set data=data||(public.preview_fulfillment_package_repack('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (data->>'batch_id')::uuid,1,6)->'source');
select throws_ok($$select pg_temp.stage_work('TEN','{"package_count":"1"}')$$,'22023','fulfillment_repack_work_input_invalid','text count rejected');
select throws_ok($$select pg_temp.stage_work('TEN','{"target_count":0}')$$,'22023','fulfillment_repack_work_input_invalid','zero target count rejected');
select throws_ok($$select pg_temp.stage_work('TEN','{"package_count":1.5}')$$,'22023','fulfillment_repack_work_input_invalid','fractional count rejected');
select throws_ok($$select pg_temp.stage_work('TEN','{"target_size":8}')$$,'22023','fulfillment_repack_input_invalid','unsupported target size rejected');
select throws_ok($$select pg_temp.stage_work('TEN','{"physical_work_not_started":false}')$$,'23514','fulfillment_repack_work_attestation_required','work must be staged before physical changes');
select throws_ok($$select pg_temp.stage_work('TEN','{"identity_checked":false}')$$,'23514','fulfillment_repack_work_attestation_required','source identity attestation required');
select throws_ok($$select pg_temp.stage_work('TEN','{"identity_checked":"true"}')$$,'22023','fulfillment_repack_work_input_invalid','string attestation rejected');
select throws_ok($$select pg_temp.stage_work('TEN','{"available":true}')$$,'22023','fulfillment_repack_work_input_invalid','caller cannot choose availability');
select throws_ok($$select pg_temp.stage_work('TEN','{"operation_reference":" "}')$$,'22023','fulfillment_repack_work_input_invalid','work reference required');
select throws_ok($$select pg_temp.stage_work('TEN','{}',null)$$,'22023','fulfillment_request_invalid','request identity required');
select throws_ok($$select pg_temp.stage_work('TEN','{}',gen_random_uuid(),'2020-01-01')$$,'40001','fulfillment_repack_source_changed','stale batch preview rejected');
select throws_ok($$select pg_temp.stage_work('TEN','{}',gen_random_uuid(),null,999)$$,'40001','fulfillment_repack_source_changed','stale source balance rejected');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.stage_work()$$,'42501','fulfillment_quality_manager_required','receiver cannot stage work');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into work_refs values('TEN',pg_temp.stage_work('TEN','{"operation_reference":" work-ten "}','df910000-0000-4000-8000-000000000001'));
select is(pg_temp.read_work()->>'status','staged','durable work record staged');
select is(pg_temp.read_work()->>'current_batch_status','held','source batch held before physical handling');
select is(pg_temp.read_work()->>'current_batch_quantity','3','holding does not deduct canonical packages');
select is(pg_temp.read_work()->>'current_source_quantity','3','holding does not deduct source balance');
select is(pg_temp.read_work()->'plan_at_stage'->>'input_item_count','10','planned conversion still ten contents');
select is(pg_temp.read_work()->>'full_batch_packages_held_at_stage','3','whole three-package batch held for one-package work');
select is(pg_temp.read_work()->'plan_at_stage'->'outputs'->1->>'package_count','4','planned leftover singles preserved');
select is(pg_temp.stage_work('TEN','{}','df910000-0000-4000-8000-000000000001')->>'replayed','true','same-key stage retry is historical');
select throws_ok($$select pg_temp.stage_work('TEN','{"target_count":2}','df910000-0000-4000-8000-000000000001')$$,'23505','fulfillment_request_conflict','changed retry cannot change work');
select throws_ok($$select pg_temp.stage_work('TEN')$$,'23505','fulfillment_repack_work_reference_exists','new key cannot reuse work document');
select throws_ok($$select pg_temp.cancel_work('TEN','{"goods_untouched":false}')$$,'23514','fulfillment_repack_work_attestation_required','opened goods cannot use untouched cancellation');
select throws_ok($$select pg_temp.cancel_work('TEN','{"source_packages_counted":1}')$$,'23514','fulfillment_repack_work_untouched_required','must count whole source batch, not only planned package');
select throws_ok($$select pg_temp.cancel_work('TEN','{}',gen_random_uuid(),9)$$,'40001','fulfillment_repack_work_changed','stale work version rejected');
select throws_ok($$select pg_temp.cancel_work('TEN','{"goods_untouched":"true"}')$$,'22023','fulfillment_repack_work_input_invalid','string cancellation attestation rejected');
reset role;
select is((select count(*)::integer from public.fulfillment_stock_ledger where event_type<>'opening_balance'),0,'staging creates no stock delta');
select is((select count(*)::integer from app_private.fulfillment_package_repack_events),0,'staging is not a conversion');
select is((select count(*)::integer from app_private.fulfillment_package_repack_outputs),0,'staging produces no physical output claim');
select is((select count(*)::integer from public.order_inventory_reservations),0,'work hold is not a customer allocation');
select throws_ok($$update public.batches set status='available' where id=(select (data->>'batch_id')::uuid from repack_refs where key='TEN')$$,'23514','fulfillment_repack_work_stock_held','status toggle cannot clear active work');
select throws_ok($$update public.batches set quantity_available=2 where id=(select (data->>'batch_id')::uuid from repack_refs where key='TEN')$$,'23514','fulfillment_repack_work_stock_held','batch deduction blocked during handling');
select throws_ok($$update public.fulfillment_stock_balances set quantity_on_hand=2 where batch_id=(select (data->>'batch_id')::uuid from repack_refs where key='TEN')$$,'23514','fulfillment_repack_work_stock_held','balance deduction blocked');
select throws_ok($$delete from public.fulfillment_stock_balances where batch_id=(select (data->>'batch_id')::uuid from repack_refs where key='TEN')$$,'23514','fulfillment_repack_work_stock_held','source projection cannot be deleted');
select throws_ok($$insert into public.fulfillment_stock_balances(stock_owner_tenant_id,location_id,batch_id,quantity_on_hand)
 values('df200000-0000-4000-8000-000000000001','df500000-0000-4000-8000-000000000002',(select (data->>'batch_id')::uuid from repack_refs where key='TEN'),1)$$,'23514','fulfillment_repack_work_stock_held','new other-location balance blocked');
select throws_ok($$insert into public.fulfillment_stock_ledger(stock_owner_tenant_id,location_id,batch_id,quantity_delta,event_type,source_type,source_id,request_id,actor_user_id)
 values('df200000-0000-4000-8000-000000000001','df500000-0000-4000-8000-000000000001',(select (data->>'batch_id')::uuid from repack_refs where key='TEN'),1,'discrepancy_adjustment','reconciliation',
 gen_random_uuid(),gen_random_uuid(),'df100000-0000-4000-8000-000000000001')$$,'23514','fulfillment_repack_work_stock_held','ledger bypass blocked');
select throws_ok($$delete from app_private.fulfillment_repack_work_events$$,'42501','fulfillment_immutable_record','work audit immutable');
select throws_ok($$update app_private.fulfillment_repack_work set source_quantity=99$$,'42501','fulfillment_repack_work_immutable','frozen work plan cannot be edited');
select throws_ok($$delete from app_private.fulfillment_repack_work$$,'42501','fulfillment_repack_work_immutable','work history cannot be erased');
set local role authenticated;
select is(pg_temp.cancel_work('TEN','{}','df910000-0000-4000-8000-000000000002')->>'status_at_cancel','cancelled','verified untouched work can be cancelled');
select is(pg_temp.cancel_work('TEN','{}','df910000-0000-4000-8000-000000000002')->>'replayed','true','cancel retry is idempotent');
select is(pg_temp.read_work()->>'current_batch_status','available','untouched cancellation restores status');
select is(pg_temp.read_work()->>'current_source_quantity','3','cancellation does not add stock twice');
select is(jsonb_array_length(pg_temp.read_work()->'events'),2,'stage and untouched cancellation both audited');
select is(pg_temp.stage_work('TEN','{}','df910000-0000-4000-8000-000000000001')->>'status_at_stage','staged','stage replay remains historical after cancellation');
select throws_ok($$select pg_temp.cancel_work('TEN')$$,'23514','fulfillment_repack_work_not_staged','new cancel request cannot repeat closed transition');
select throws_ok($$select public.repack_fulfillment_product_packages('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'batch_id')::uuid from repack_refs where key='TEN'),
 (public.read_fulfillment_package_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'receipt_id')::uuid from repack_refs where key='TEN'))->>'batch_updated_at')::timestamptz,1,
 '{"package_count":1,"target_size":6,"target_count":1,"operation_reference":"WORK-TEN","notes":"Unsupported legacy completion","physically_repacked":true,"identity_checked":true,"condition_checked":true,"expiry_checked":true}',gen_random_uuid())$$,
 '23514','fulfillment_repack_work_completion_unavailable','legacy completion cannot reuse cancelled work document');
select is(pg_temp.read_work()->>'current_source_quantity','3','rejected legacy completion rolls back source deduction');
insert into work_refs select key,pg_temp.stage_work(key) from repack_refs where key in ('HELD','RECALL','CHANGED','CANCEL-FAIL');
reset role;
update public.batches set status='recalled' where id=(select (data->>'batch_id')::uuid from repack_refs where key='RECALL');
update public.batches set status='held',updated_at=(select (data->>'held_batch_updated_at')::timestamptz from work_refs where key='CHANGED')
 where id=(select (data->>'batch_id')::uuid from repack_refs where key='CHANGED');
set local role authenticated;
select throws_ok($$select pg_temp.cancel_work('RECALL')$$,'40001','fulfillment_repack_work_changed','cancellation cannot clear later recall');
select throws_ok($$select pg_temp.cancel_work('CHANGED')$$,'40001','fulfillment_repack_work_changed','same-status hold update invalidates original cancellation');
select is(pg_temp.read_work('RECALL')->>'current_batch_status','recalled','recall preserved');
select is(pg_temp.read_work('CHANGED')->>'status','staged','changed work remains durable, not auto-released');
reset role;
create function public.synthetic_fail_work_event() returns trigger language plpgsql as $$begin raise exception 'synthetic_work_event_failure' using errcode='23514';end$$;
create trigger synthetic_fail_work_event before insert on app_private.fulfillment_repack_work_events
 for each row when(new.event_type='staged' and new.evidence->'input'->>'operation_reference'='FAIL-WORK') execute function public.synthetic_fail_work_event();
set local role authenticated;
select throws_ok($$select pg_temp.stage_work('ROLLBACK','{"operation_reference":"FAIL-WORK"}','df910000-0000-4000-8000-000000000009')$$,'23514','synthetic_work_event_failure','failure after holding source rolls back stage');
reset role;
select is((select status from public.batches where id=(select (data->>'batch_id')::uuid from repack_refs where key='ROLLBACK')),'available','failed stage restores original batch status');
select is((select count(*)::integer from app_private.fulfillment_repack_work where operation_reference='FAIL-WORK'),0,'failed stage leaves no work projection');
select is((select count(*)::integer from public.fulfillment_access_request_receipts where request_id='df910000-0000-4000-8000-000000000009'),0,'failed stage leaves no success receipt');
drop trigger synthetic_fail_work_event on app_private.fulfillment_repack_work_events;
drop function public.synthetic_fail_work_event();
create function public.synthetic_fail_work_request() returns trigger language plpgsql as $$begin raise exception 'synthetic_work_request_failure' using errcode='23514';end$$;
create trigger synthetic_fail_work_request before insert on public.fulfillment_access_request_receipts
 for each row when(new.action='cancel_untouched_repack_work' and new.request_id='df910000-0000-4000-8000-000000000010') execute function public.synthetic_fail_work_request();
set local role authenticated;
select throws_ok($$select pg_temp.cancel_work('CANCEL-FAIL','{}','df910000-0000-4000-8000-000000000010')$$,'23514','synthetic_work_request_failure','last success-receipt failure rolls back cancellation');
select is(pg_temp.read_work('CANCEL-FAIL')->>'current_batch_status','held','failed cancellation keeps source held');
select is(pg_temp.read_work('CANCEL-FAIL')->>'status','staged','failed cancellation keeps work staged');
select is(jsonb_array_length(pg_temp.read_work('CANCEL-FAIL')->'events'),1,'failed cancellation leaves only stage event');
reset role;
drop trigger synthetic_fail_work_request on public.fulfillment_access_request_receipts;
drop function public.synthetic_fail_work_request();
insert into public.fulfillment_stock_balances(stock_owner_tenant_id,location_id,batch_id,quantity_on_hand)
 values('df200000-0000-4000-8000-000000000001','df500000-0000-4000-8000-000000000002',(select (data->>'batch_id')::uuid from repack_refs where key='MULTISOURCE'),1);
set local role authenticated;
select throws_ok($$select pg_temp.stage_work('MULTISOURCE')$$,'23514','fulfillment_repack_work_single_source_required','whole-batch hold cannot affect another custody/location balance');
reset role;
insert into public.fulfillment_transfers(id,source_location_id,destination_location_id,stock_owner_tenant_id,destination_owner_tenant_id,title_transfer,requested_by)
 values('dfc00000-0000-4000-8000-000000000001','df500000-0000-4000-8000-000000000001','df500000-0000-4000-8000-000000000002',
 'df200000-0000-4000-8000-000000000001','df200000-0000-4000-8000-000000000001',false,'df100000-0000-4000-8000-000000000001');
insert into public.fulfillment_transfer_lines(transfer_id,batch_id,quantity_sent)
 values('dfc00000-0000-4000-8000-000000000001',(select (data->>'batch_id')::uuid from repack_refs where key='TRANSFER'),1);
set local role authenticated;
select throws_ok($$select pg_temp.stage_work('TRANSFER')$$,'23514','fulfillment_repack_work_transfer_pending','pending physical transfer blocks whole-batch work hold');
reset role;
insert into public.orders(id,tenant_id,order_number,status,payment_status)
 values('dfa00000-0000-4000-8000-000000000001','df200000-0000-4000-8000-000000000001','WORK-RESERVED','awaiting_payment','pending');
insert into public.order_items(id,tenant_id,order_id,product_id,variant_id,batch_id,product_name,sku,quantity,unit_price_cents,total_cents)
 select ('dfb00000-0000-4000-8000-00000000000'||n)::uuid,'df200000-0000-4000-8000-000000000001','dfa00000-0000-4000-8000-000000000001',
 'df600000-0000-4000-8000-000000000001','df700000-0000-4000-8000-000000000010',
 (select (data->>'batch_id')::uuid from repack_refs where key=case when n=1 then 'RESERVED' else 'HELD' end),'Synthetic work test','REPACK-K10',1,100,100 from generate_series(1,2) n;
insert into public.order_inventory_reservations(tenant_id,order_id,order_item_id,batch_id,quantity,status,expires_at)
 values('df200000-0000-4000-8000-000000000001','dfa00000-0000-4000-8000-000000000001','dfb00000-0000-4000-8000-000000000001',
 (select (data->>'batch_id')::uuid from repack_refs where key='RESERVED'),1,'allocated','infinity');
select throws_ok($$insert into public.order_inventory_reservations(tenant_id,order_id,order_item_id,batch_id,quantity,status,expires_at)
 values('df200000-0000-4000-8000-000000000001','dfa00000-0000-4000-8000-000000000001','dfb00000-0000-4000-8000-000000000002',
 (select (data->>'batch_id')::uuid from repack_refs where key='HELD'),1,'allocated','infinity')$$,'23514','fulfillment_repack_work_stock_held','new allocation cannot bypass held work');
set local role authenticated;
select throws_ok($$select pg_temp.stage_work('RESERVED')$$,'23514','fulfillment_repack_reserved_source','existing allocated stock cannot be staged');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.read_work('HELD')$$,'42501','fulfillment_quality_manager_required','receiver cannot read work');
select throws_ok($$select pg_temp.cancel_work('HELD')$$,'42501','fulfillment_quality_manager_required','receiver cannot clear work');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
reset role;
update public.products set status='archived' where id='df600000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.cancel_work('HELD')$$,'23514','fulfillment_repack_pack_unavailable','untouched cancellation cannot release archived product');
select is(pg_temp.read_work('HELD')->>'current_batch_status','held','archived-source work remains held');
reset role;
update public.products set status='draft' where id='df600000-0000-4000-8000-000000000001';
-- Recovery listing is a bounded index of durable staged work, not a stock or
-- physical-readiness claim. The same source guard applies even to empty pages.
select ok(not has_function_privilege('anon','public.list_fulfillment_repack_work(uuid,uuid,uuid,timestamptz,uuid)','EXECUTE'),'anonymous cannot list held work');
select ok(not has_function_privilege('service_role','public.list_fulfillment_repack_work(uuid,uuid,uuid,timestamptz,uuid)','EXECUTE'),'service key cannot list as manager');
create function pg_temp.list_work(before_time timestamptz default null,before_id uuid default null) returns jsonb language sql as $$
 select public.list_fulfillment_repack_work('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',before_time,before_id)$$;
set local role authenticated;
select is(jsonb_array_length(pg_temp.list_work()->'items'),4,'listing finds all four unfinished holds including recalled and changed work');
select is(pg_temp.list_work()->>'has_more','false','small listing has no next page');
select is(pg_temp.list_work()->>'next_cursor',null::text,'last page has no cursor');
select ok(not exists(select 1 from jsonb_array_elements(pg_temp.list_work()->'items') i where i->>'operation_reference'='WORK-TEN'),'cancelled work is excluded');
select ok(not exists(select 1 from jsonb_array_elements(pg_temp.list_work()->'items') i where i ? 'current_source_quantity' or i ? 'current_batch_status'),'listing makes no current stock or release claim');
select throws_ok($$select pg_temp.list_work(now(),null)$$,'22023','fulfillment_repack_work_cursor_invalid','timestamp-only cursor rejected');
select throws_ok($$select pg_temp.list_work(null,gen_random_uuid())$$,'22023','fulfillment_repack_work_cursor_invalid','id-only cursor rejected');
select throws_ok($$select pg_temp.list_work('infinity',gen_random_uuid())$$,'22023','fulfillment_repack_work_cursor_invalid','nonfinite cursor rejected');
select throws_ok($$select public.list_fulfillment_repack_work('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000002')$$,'42501','fulfillment_receiving_location_required','unassigned location cannot be listed even if empty');
select throws_ok($$select public.list_fulfillment_repack_work('df200000-0000-4000-8000-000000000002',null,'df500000-0000-4000-8000-000000000001')$$,'23514','fulfillment_stock_scope_invalid','changing owner cannot discover another business work');
select throws_ok($$select public.list_fulfillment_repack_work('df200000-0000-4000-8000-000000000001','df900000-0000-4000-8000-000000000001','df500000-0000-4000-8000-000000000001')$$,'23514','fulfillment_stock_scope_invalid','custody argument must match the authorized source');
select is(jsonb_array_length(pg_temp.list_work('2000-01-01','00000000-0000-4000-8000-000000000001')->'items'),0,'valid cursor beyond all work returns a verified empty page');
select is(pg_temp.list_work('2000-01-01','00000000-0000-4000-8000-000000000001')->>'next_cursor',null::text,'empty page does not invent a continuation');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.list_work()$$,'42501','fulfillment_quality_manager_required','receiver cannot discover held work');
select throws_ok($$select pg_temp.list_work('2000-01-01','00000000-0000-4000-8000-000000000001')$$,'42501','fulfillment_quality_manager_required','empty cursor cannot bypass manager authority');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
reset role;
-- A disposable fixture trigger supplies equal creation times to exercise the
-- UUID tie-breaker, without updating protected history after insertion.
select set_config('strada.synthetic_work_created_at',clock_timestamp()::text,true);
create function pg_temp.same_work_time() returns trigger language plpgsql as $$begin
 new.created_at:=current_setting('strada.synthetic_work_created_at')::timestamptz;return new;end$$;
create trigger synthetic_same_work_time before insert on app_private.fulfillment_repack_work for each row execute function pg_temp.same_work_time();
set local role authenticated;
insert into repack_refs select 'PAGE-'||n,pg_temp.repack_receive('PAGE-'||n) from generate_series(1,52) n;
select pg_temp.repack_release(key) from repack_refs where key like 'PAGE-%';
update repack_refs set data=data||(pg_temp.repack_preview(key)->'source') where key like 'PAGE-%';
insert into work_refs select key,pg_temp.stage_work(key) from repack_refs where key like 'PAGE-%';
insert into work_refs values('PAGE-FIRST',pg_temp.list_work());
insert into work_refs select 'PAGE-SECOND',pg_temp.list_work((data->'next_cursor'->>'before_created_at')::timestamptz,(data->'next_cursor'->>'before_id')::uuid) from work_refs where key='PAGE-FIRST';
select is((select jsonb_array_length(data->'items') from work_refs where key='PAGE-FIRST'),50,'first recovery page is bounded to fifty');
select is((select data->>'has_more' from work_refs where key='PAGE-FIRST'),'true','lookahead reports more held work');
select is((select jsonb_array_length(data->'items') from work_refs where key='PAGE-SECOND'),6,'second page includes tied timestamps and earlier holds');
select is((select data->>'has_more' from work_refs where key='PAGE-SECOND'),'false','last recovery page reports no more');
select is((select count(distinct i->>'work_id')::integer from work_refs r cross join lateral jsonb_array_elements(r.data->'items') i where r.key in ('PAGE-FIRST','PAGE-SECOND')),56,'keyset pages have no repeated or missing work ids');
select is((select count(distinct i->>'created_at')::integer from work_refs r cross join lateral jsonb_array_elements(r.data->'items') i where r.key='PAGE-FIRST'),1,'first page exercises equal timestamp UUID ordering');
select ok(not exists(select 1 from work_refs r cross join lateral jsonb_array_elements(r.data->'items') i where r.key='PAGE-FIRST' and (i->>'version'<>'1' or i->>'full_batch_packages_held_at_stage'<>'3' or i->'plan_at_stage'->>'input_item_count'<>'10')),'recovery rows retain frozen review identity and package plan');
reset role;
drop trigger synthetic_same_work_time on app_private.fulfillment_repack_work;
select is((select count(*)::integer from app_private.fulfillment_package_repack_outputs),0,'listing and fixture staging create no output stock');
select is((select count(*)::integer from public.fulfillment_stock_ledger where event_type<>'opening_balance'),0,'listing creates no stock deduction');
rollback;

