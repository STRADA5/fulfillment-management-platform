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

-- Completion fixture uses the same original-lot/manager setup as work holds.
create temporary table completion_refs(key text primary key,data jsonb);
grant select,insert,update on completion_refs to authenticated;
create function pg_temp.complete_work(reference text default 'TEN',patch jsonb default '{}',request uuid default gen_random_uuid(),version integer default 1)
returns jsonb language sql as $$select public.complete_fulfillment_repack_work('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'work_id')::uuid from work_refs where key=reference),version,
 (select jsonb_build_object('remaining_source_packages_counted',(data->>'full_batch_packages_held')::integer-(data->'plan_at_stage'->'source'->>'package_count')::integer,
 'outputs_counted',(select jsonb_agg(jsonb_build_object('variant_id',o->>'variant_id','package_count',o->'package_count') order by n)
 from jsonb_array_elements(data->'plan_at_stage'->'outputs') with ordinality e(o,n)),
 'physically_repacked',true,'remaining_packages_untouched',true,'identity_checked',true,'condition_checked',true,'expiry_checked',true,
 'inspection_reference','COMPLETION-COUNT','notes','Synthetic completed packages and original untouched remainder counted')
 from work_refs where key=reference)||patch,request)$$;

-- Read-only reconciliation fixture; nothing in this suite targets hosted data.
create function pg_temp.report_work(reference text) returns jsonb language sql as $$select public.report_fulfillment_repack_work_exception(
 'df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'work_id')::uuid from work_refs where key=reference),1,
 '{"reason":"interrupted","physical_work_started":true,"incident_reference":"RECONCILIATION-REVIEW","notes":"Synthetic interruption awaiting counted recovery"}',gen_random_uuid())$$;
create function pg_temp.reconcile(reference text default 'WHOLE',counts jsonb default '{"1":4,"6":1,"10":2,"12":0}',version integer default 2)
returns jsonb language sql as $$select public.preview_fulfillment_repack_reconciliation(
 'df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'work_id')::uuid from work_refs where key=reference),version,counts)$$;
select ok(not has_function_privilege('anon','public.preview_fulfillment_repack_reconciliation(uuid,uuid,uuid,uuid,integer,jsonb)','EXECUTE'),'anonymous cannot review recovery counts');
select ok(not has_function_privilege('service_role','public.preview_fulfillment_repack_reconciliation(uuid,uuid,uuid,uuid,integer,jsonb)','EXECUTE'),'service key cannot impersonate recovery manager');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into repack_refs select name,pg_temp.repack_receive(name,10,case name when 'TEN' then 1 when 'TWELVE' then 2 when 'BIG' then 300000000 else 3 end)
 from unnest(array['TEN','TWELVE','WHOLE','FRESH','CANCELLED','COMPLETED','RECALL','EXPIRED','ARCHIVE','TARGET','BIG',
 'RACE-RECALL','RACE-MANAGER','RACE-TARGET','RACE-READ','RACE-WORK','RACE-VARIANT','RACE-BALANCE']) name;
select pg_temp.repack_release(key) from repack_refs;
update repack_refs set data=data||(pg_temp.repack_preview(key)->'source');
insert into work_refs select key,pg_temp.stage_work(key,(case when key='TWELVE' then '{"package_count":2,"target_size":12}' else '{}' end)::jsonb) from repack_refs;
select pg_temp.cancel_work('CANCELLED');
select pg_temp.complete_work('COMPLETED');
select pg_temp.report_work(key) from work_refs where key not in ('FRESH','CANCELLED','COMPLETED');
reset role;
update public.batches set status='recalled' where id=(select (data->>'batch_id')::uuid from repack_refs where key='RECALL');
update public.batches set status='expired' where id=(select (data->>'batch_id')::uuid from repack_refs where key='EXPIRED');
create function pg_temp.recovery_snapshot() returns jsonb language sql as $$select jsonb_build_object(
 'work',(select jsonb_agg(to_jsonb(w) order by id) from app_private.fulfillment_repack_work w),
 'batches',(select jsonb_agg(to_jsonb(b) order by id) from public.batches b),
 'balances',(select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b),
 'events',(select count(*) from app_private.fulfillment_repack_work_events),
 'ledger',(select count(*) from public.fulfillment_stock_ledger),
 'receipts',(select count(*) from public.fulfillment_access_request_receipts),
 'outputs',(select count(*) from app_private.fulfillment_package_repack_outputs),
 'conversions',(select count(*) from app_private.fulfillment_package_repack_events),
 'reservations',(select count(*) from public.order_inventory_reservations),
 'payments',(select count(*) from public.payment_transactions))$$;
create temporary table before_recovery as select pg_temp.recovery_snapshot() data;
grant select on before_recovery to authenticated;
set local role authenticated;
insert into completion_refs values('TEN',pg_temp.reconcile('TEN','{"1":4,"6":1,"10":0,"12":0}')),
 ('TWELVE',pg_temp.reconcile('TWELVE','{"1":8,"6":0,"10":0,"12":1}')),('WHOLE',pg_temp.reconcile());
select is((select data->>'counted_item_count' from completion_refs where key='TEN'),'10','one kit ten becomes one kit six and four singles');
select is((select data->>'counted_item_count' from completion_refs where key='TWELVE'),'20','two kits ten become one kit twelve and eight singles');
select is((select data->>'counted_item_count' from completion_refs where key='WHOLE'),'30','counts include every held source package, not only planned conversion');
select is((select data->'source'->>'package_count' from completion_refs where key='WHOLE'),'3','whole held source remains three original packages');
select is((select data->'source'->>'units_per_pack' from completion_refs where key='WHOLE'),'10','source identity remains kit ten');
select is((select data->>'family_code' from completion_refs where key='WHOLE'),'REPACK','registered product family preserved');
select is((select data->'source'->>'supplier_lot_number' from completion_refs where key='WHOLE'),'SAME-SUPPLIER-LOT','original supplier lot retained without merging');
select is((select data->'source'->>'manufactured_at' from completion_refs where key='WHOLE'),'2025-01-01','original manufacture retained');
select is((select data->'source'->>'expires_at' from completion_refs where key='WHOLE'),(current_date+30)::text,'original expiry retained');
select is((select data->>'work_version' from completion_refs where key='WHOLE'),'2','incident version is explicit');
select is((select data->>'reason' from completion_refs where key='WHOLE'),'interrupted','immutable incident reason included');
select ok((select data->>'exception_event_id' is not null from completion_refs where key='WHOLE'),'immutable incident identity included');
select is((select data->>'preview_only' from completion_refs where key='WHOLE'),'true','review is only a preview');
select is((select data->>'inventory_changed' from completion_refs where key='WHOLE'),'false','no inventory mutation claimed');
select is((select data->>'reconciliation_saved' from completion_refs where key='WHOLE'),'false','no saved reconciliation claimed');
select is((select data->>'resolution_supported' from completion_refs where key='WHOLE'),'false','unfinished resolution remains explicit');
select is((select data->>'quality_release_supported' from completion_refs where key='WHOLE'),'false','no new quality release claimed');
select is((select data->>'requires_reconciliation' from completion_refs where key='WHOLE'),'true','incident stays blocking');
select is((select jsonb_array_length(data->'proposed_outputs') from completion_refs where key='WHOLE'),3,'positive output pack sizes only');
select is((select data->'proposed_outputs'->0->>'sku' from completion_refs where key='TEN'),'REPACK-S1','existing scanner-ready singles identifier used');
select is((select data->'proposed_outputs'->1->>'sku' from completion_refs where key='TEN'),'REPACK-K6','existing kit-six identifier used');
select is((select data->'proposed_outputs'->1->>'sku' from completion_refs where key='TWELVE'),'REPACK-K12','existing kit-twelve identifier used');
select ok((select bool_and(o->>'required_hold_status'='held' and o->>'quantity_available'='0') from completion_refs r cross join lateral jsonb_array_elements(r.data->'proposed_outputs') o),'every normal proposal remains held with zero availability');
select is(pg_temp.reconcile('WHOLE','{"1":0,"6":0,"10":3,"12":0}')->>'counted_item_count','30','unchanged package counts may be reviewed but not cancelled or released');
select is(pg_temp.reconcile('WHOLE','{"1":30,"6":0,"10":0,"12":0}')->>'counted_item_count','30','complete breakdown into singles conserves contents');
select is(pg_temp.reconcile('RECALL')->>'required_hold_status','recalled','later recall propagates to proposed output restriction');
select is(pg_temp.reconcile('RECALL')->'source'->>'current_status','recalled','current recall shown without clearing it');
select is(pg_temp.reconcile('EXPIRED')->>'required_hold_status','expired','expired root cannot produce usable proposal');
select ok(pg_temp.reconcile('RECALL')->'source'->'current_batch_updated_at' is distinct from pg_temp.reconcile('RECALL')->'source'->'held_batch_updated_at_at_stage','later hold timestamp explicitly distinguished from staging snapshot');
select throws_ok($$select pg_temp.reconcile('WHOLE','{"1":4,"6":1,"10":0,"12":0}')$$,'23514','fulfillment_reconciliation_contents_mismatch','counting only planned repack ignores held leftovers and fails');
select throws_ok($$select pg_temp.reconcile('WHOLE','{"1":3,"6":1,"10":2,"12":0}')$$,'23514','fulfillment_reconciliation_contents_mismatch','shortage cannot silently write off stock');
select throws_ok($$select pg_temp.reconcile('WHOLE','{"1":5,"6":1,"10":2,"12":0}')$$,'23514','fulfillment_reconciliation_contents_mismatch','surplus cannot silently create stock');
select throws_ok($$select pg_temp.reconcile('WHOLE','{"1":0,"6":0,"10":0,"12":0}')$$,'23514','fulfillment_reconciliation_contents_mismatch','empty physical count cannot release source');
select throws_ok($$select pg_temp.reconcile('BIG')$$,'22023','fulfillment_reconciliation_too_large','oversized whole-source contents rejected before integer overflow');
select throws_ok(format('select pg_temp.reconcile(%L,%L::jsonb)', 'WHOLE',value),'22023','fulfillment_reconciliation_counts_invalid',label)
 from (values ('null','null count object rejected'),('[]','array rejected'),('{}','all sizes must be explicit'),
 ('{"1":4,"6":1,"10":2}','missing size rejected'),('{"1":4,"6":1,"10":2,"12":0,"price":0}','extra field rejected'),
 ('{"1":"4","6":1,"10":2,"12":0}','text number rejected'),('{"1":4.5,"6":1,"10":2,"12":0}','fraction rejected'),
 ('{"1":-1,"6":1,"10":2,"12":0}','negative rejected'),('{"1":null,"6":1,"10":2,"12":0}','null count rejected'),
 ('{"1":true,"6":1,"10":2,"12":0}','boolean rejected'),('{"1":2147483648,"6":1,"10":2,"12":0}','oversized count rejected')) cases(value,label);
select throws_ok($$select pg_temp.reconcile('WHOLE','{"1":4,"6":1,"10":2,"12":0}',1)$$,'40001','fulfillment_repack_work_changed','stale pre-incident version rejected');
select throws_ok($$select pg_temp.reconcile('WHOLE','{"1":4,"6":1,"10":2,"12":0}',0)$$,'22023','fulfillment_reconciliation_counts_invalid','zero version rejected');
select throws_ok($$select pg_temp.reconcile('WHOLE','{"1":4,"6":1,"10":2,"12":0}',null)$$,'22023','fulfillment_reconciliation_counts_invalid','null version rejected');
select throws_ok($$select pg_temp.reconcile('FRESH')$$,'23514','fulfillment_reconciliation_exception_required','ordinary held work is not falsely treated as reported incident');
select throws_ok($$select pg_temp.reconcile('COMPLETED')$$,'23514','fulfillment_reconciliation_exception_required','terminal completion excluded');
select throws_ok($$select pg_temp.reconcile('CANCELLED')$$,'23514','fulfillment_reconciliation_exception_required','terminal cancellation excluded');
select throws_ok($$select pg_temp.reconcile('MISSING')$$,'22023','fulfillment_reconciliation_counts_invalid','null work rejected');
select throws_ok($$select public.preview_fulfillment_repack_reconciliation('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',gen_random_uuid(),2,'{"1":30,"6":0,"10":0,"12":0}')$$,
 '23514','fulfillment_repack_work_unavailable','unknown work rejected without exposing another scope');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.reconcile()$$,'42501','fulfillment_quality_manager_required','receiver cannot review reconciliation');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($$select public.preview_fulfillment_repack_reconciliation('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000002',gen_random_uuid(),2,'{"1":30,"6":0,"10":0,"12":0}')$$,
 '42501',null,'unassigned sibling location rejected');
select is(pg_temp.read_work('WHOLE')->>'requires_reconciliation','true','preview never clears incident');
select throws_ok($$select pg_temp.cancel_work('WHOLE','{}',gen_random_uuid(),2)$$,'23514','fulfillment_repack_work_reconciliation_required','review does not turn handled goods into untouched cancellation');
select throws_ok($$select pg_temp.complete_work('WHOLE','{}',gen_random_uuid(),2)$$,'23514','fulfillment_repack_work_reconciliation_required','review does not bypass held completion safeguards');
reset role;
select is(pg_temp.recovery_snapshot(),(select data from before_recovery),'successful repeated and denied reviews leave all work/stock/audit/ledger/receipt/output/reservation/payment state unchanged');
update public.product_variants set status='archived' where id='df700000-0000-4000-8000-000000000006';
set local role authenticated;
select throws_ok($$select pg_temp.reconcile('TARGET')$$,'23514','fulfillment_reconciliation_output_pack_required','archived output pack cannot be proposed');
reset role;
update public.product_variants set status='hidden' where id='df700000-0000-4000-8000-000000000006';
update public.product_variants set status='archived' where id='df700000-0000-4000-8000-000000000010';
set local role authenticated;
select throws_ok($$select pg_temp.reconcile('ARCHIVE')$$,'23514','fulfillment_reconciliation_pack_unavailable','archived source needs separate resolution and remains held');
reset role;
update public.product_variants set status='hidden' where id='df700000-0000-4000-8000-000000000010';
select is((select count(*)::integer from public.fulfillment_stock_ledger where event_type='package_repack_consume'),1,'only original fixture completion deducted stock');
select is((select count(*)::integer from app_private.fulfillment_package_repack_outputs),2,'review created no output genealogy');
rollback;

