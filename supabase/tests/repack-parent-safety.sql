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

-- All records below are synthetic. No hosted target is accepted by runners.
create temporary table safety_results(key text primary key,data jsonb);
grant select,insert,update on safety_results to authenticated;
create function pg_temp.output_quality(reference text default 'NORMAL') returns jsonb language sql as $$
 select public.read_fulfillment_repack_output_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->'conversion'->'outputs'->0->>'batch_id')::uuid from safety_results where key=reference))$$;
select ok(not has_function_privilege('anon','public.read_fulfillment_repack_output_quality(uuid,uuid,uuid,uuid)','EXECUTE'),'anonymous produced quality read denied');
select ok(not has_function_privilege('service_role','public.read_fulfillment_repack_output_quality(uuid,uuid,uuid,uuid)','EXECUTE'),'service key cannot impersonate reviewer');
select ok(not has_table_privilege('authenticated','app_private.fulfillment_repack_parent_safety_events','SELECT'),'browser cannot read private safety history directly');
select ok(not has_function_privilege('authenticated','app_private.capture_fulfillment_repack_parent_anchor()','EXECUTE'),'anchor helper private');
select ok(not has_function_privilege('authenticated','app_private.capture_fulfillment_repack_parent_safety()','EXECUTE'),'safety helper private');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into repack_refs select name,pg_temp.repack_receive(name) from unnest(array['NORMAL','HOLD','RECALL','RENEW','QUANTITY','RECOVERY','TARGET',
 'FAIL-AUDIT','RACE-PARENT','RACE-MANAGER','RACE-OUTPUT','RACE-RENEW']) name;
select pg_temp.repack_release(key) from repack_refs;
update repack_refs set data=data||(pg_temp.repack_preview(key)->'source');
insert into work_refs select key,pg_temp.stage_work(key) from repack_refs;
insert into safety_results select key,pg_temp.complete_work(key) from work_refs where key<>'RECOVERY';
select public.report_fulfillment_repack_work_exception('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'work_id')::uuid from work_refs where key='RECOVERY'),1,
 '{"reason":"interrupted","physical_work_started":true,"incident_reference":"SAFETY-RECOVERY","notes":"Synthetic interrupted count recovery"}',gen_random_uuid());
insert into safety_results select 'RECOVERY',public.reconcile_fulfillment_repack_work('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'work_id')::uuid from work_refs where key='RECOVERY'),2,(pg_temp.read_work('RECOVERY')->>'current_batch_updated_at')::timestamptz,
 (pg_temp.read_work('RECOVERY')->>'current_balance_version')::integer,
 '{"counts":{"1":4,"6":1,"10":2,"12":0},"all_contents_counted":true,"identity_checked":true,"lot_identity_checked":true,"restrictions_acknowledged":true,"inspection_reference":"COUNT","notes":"Synthetic full count; retain all holds"}',gen_random_uuid());
select is(pg_temp.output_quality()->>'review_only','true','produced review is read-only');
select is(pg_temp.output_quality()->>'quality_release_supported','false','no quality release path claimed');
select is(pg_temp.output_quality()->>'inventory_changed','false','no stock change claimed');
select is(pg_temp.output_quality()->'parent'->>'current_safety_generation','1','stage hold records first generation');
select is(pg_temp.output_quality()->'parent'->>'generation_at_conversion','1','conversion captures actual parent generation');
select is(pg_temp.output_quality()->'parent'->>'history_complete_at_conversion','true','new original receipt has tracked history');
select is(pg_temp.output_quality()->'parent'->>'status_at_conversion','available','anchor captures post-conversion current state');
select is(pg_temp.output_quality()->'work'->>'status','completed','scoped completed work linked');
select is(pg_temp.output_quality()->'blockers','["quality_release_not_implemented"]'::jsonb,'otherwise normal output still cannot be released');
select is(pg_temp.output_quality()->'output'->>'current_status','quarantined','normal produced lot remains quarantine');
select is(pg_temp.output_quality()->'output'->>'current_quantity_available','0','normal output remains unavailable');
select is(pg_temp.output_quality()->'parent'->>'supplier_lot_number','SAME-SUPPLIER-LOT','original supplier lineage retained');
select is(pg_temp.output_quality()->'output'->>'expires_at',(current_date+30)::text,'output expiry retained');
select is(pg_temp.output_quality('RECOVERY')->'parent'->>'current_safety_generation','1','quantity-only retained hold consumption does not fabricate independent hold');
select ok(pg_temp.output_quality('RECOVERY')->'blockers' ? 'parent_currently_restricted','recovery root hold remains explicit blocker');
select ok(pg_temp.output_quality('RECOVERY')->'blockers' ? 'recovery_parent_hold_resolution_required','recovery needs explicit parent hold policy');
select is(pg_temp.output_quality('RECOVERY')->'work'->>'status','reconciled','recovery history is not ordinary completion');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.output_quality()$$,'42501','fulfillment_quality_manager_required','receiver cannot inspect manager quality evidence');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($$select public.read_fulfillment_repack_output_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',gen_random_uuid())$$,'23514','fulfillment_repack_output_unavailable','unknown output fails closed');
select throws_ok($$select public.read_fulfillment_repack_output_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000002',gen_random_uuid())$$,'42501',null,'unassigned source rejected');
reset role;
create temporary table safety_before as select
 (select count(*) from app_private.fulfillment_repack_parent_safety_events) safety_count,
 (select count(*) from app_private.fulfillment_repack_parent_anchors) anchor_count,
 (select count(*) from public.fulfillment_stock_ledger) ledger_count,
 (select count(*) from public.fulfillment_access_request_receipts) request_count;
set local role authenticated;
select pg_temp.output_quality(),pg_temp.output_quality();
reset role;
select ok((select safety_count=(select count(*) from app_private.fulfillment_repack_parent_safety_events) and
 anchor_count=(select count(*) from app_private.fulfillment_repack_parent_anchors) and ledger_count=(select count(*) from public.fulfillment_stock_ledger) and
 request_count=(select count(*) from public.fulfillment_access_request_receipts) from safety_before),'repeat review writes no history, anchor, stock ledger or success receipt');
select ok((select count(*) from app_private.fulfillment_repack_parent_anchors)=(select count(*) from app_private.fulfillment_package_repack_events),'each new conversion gets exactly one anchor');
update public.batches set status='held' where id=(select (data->>'batch_id')::uuid from repack_refs where key='HOLD');
update public.batches set status='recalled' where id=(select (data->>'batch_id')::uuid from repack_refs where key='RECALL');
update public.batches set status='held' where id=(select (data->>'batch_id')::uuid from repack_refs where key='RENEW');
update public.batches set status='held',updated_at=clock_timestamp() where id=(select (data->>'batch_id')::uuid from repack_refs where key='RENEW');
set local role authenticated;
select ok(pg_temp.output_quality('HOLD')->'blockers' ? 'parent_safety_changed_since_conversion','later hold detected');
select is(pg_temp.output_quality('RECALL')->'parent'->>'current_safety_generation','2','recall advances immutable generation');
select ok(pg_temp.output_quality('RECALL')->'blockers' ? 'parent_currently_restricted','current recall blocks release preparation');
select is(pg_temp.output_quality('RENEW')->'parent'->>'current_safety_generation','3','same-status reaffirmation is a new safety generation');
reset role;
-- Privileged synthetic status clear cannot erase the recorded recall epoch.
update public.batches set status='available' where id=(select (data->>'batch_id')::uuid from repack_refs where key='RECALL');
set local role authenticated;
select is(pg_temp.output_quality('RECALL')->'parent'->>'current_status','available','review reports actual current status separately');
select ok(pg_temp.output_quality('RECALL')->'blockers' ? 'parent_safety_changed_since_conversion','available status cannot hide intervening recall');
reset role;
update public.batches set quantity_available=1,updated_at=clock_timestamp() where id=(select (data->>'batch_id')::uuid from repack_refs where key='QUANTITY');
select app_private.apply_fulfillment_stock_delta('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'batch_id')::uuid from repack_refs where key='QUANTITY'),-1,'discrepancy_adjustment','reconciliation',gen_random_uuid(),gen_random_uuid(),'df100000-0000-4000-8000-000000000001');
set local role authenticated;
select is(pg_temp.output_quality('QUANTITY')->'parent'->>'current_safety_generation','1','ordinary available-source quantity change is not a hold');
select ok(not(pg_temp.output_quality('QUANTITY')->'blockers' ? 'parent_safety_changed_since_conversion'),'quantity timestamp alone does not imply safety resolution or new hold');
reset role;
select throws_ok($$update app_private.fulfillment_repack_parent_safety_events set generation=generation+100$$,'42501',null,'safety history immutable');
select throws_ok($$delete from app_private.fulfillment_repack_parent_anchors$$,'42501',null,'conversion anchors immutable');
select throws_ok($$update app_private.fulfillment_repack_safety_epoch set started_at='2000-01-01'$$,'42501',null,'history start cannot be falsified');
-- Historical import representation only in this disposable fixture. No trigger
-- bypass is used: an old receipt is inserted once, then all operational steps
-- use the real quality/stage/complete functions.
create temporary table historic_ids as select gen_random_uuid() receipt,gen_random_uuid() batch;
insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available,manufactured_at,expires_at)
 select batch,'df200000-0000-4000-8000-000000000001','df600000-0000-4000-8000-000000000001','df700000-0000-4000-8000-000000000010',
 'RECV-'||batch,'quarantined',3,0,'2025-01-01',current_date+30 from historic_ids;
insert into app_private.fulfillment_package_receipts(id,batch_id,owner_tenant_id,custodian_provider_id,location_id,variant_id,receiving_reference,supplier_lot_number,
 sku,units_per_pack,package_count,manufactured_at,expires_at,expired_at_receipt,condition_notes,actor_user_id,request_id,created_at)
 select receipt,batch,'df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001','df700000-0000-4000-8000-000000000010','HISTORY',
 'OLD-SUPPLIER-LOT','REPACK-K10',10,3,'2025-01-01',current_date+30,false,'Synthetic older receipt','df100000-0000-4000-8000-000000000001',gen_random_uuid(),
 clock_timestamp()-interval '1 day' from historic_ids;
insert into repack_refs select 'HISTORY',jsonb_build_object('receipt_id',receipt,'batch_id',batch,'package_count',3) from historic_ids;
set local role authenticated;
select pg_temp.repack_release('HISTORY');
update repack_refs set data=data||(pg_temp.repack_preview('HISTORY')->'source') where key='HISTORY';
insert into work_refs values('HISTORY',pg_temp.stage_work('HISTORY'));
insert into safety_results values('HISTORY',pg_temp.complete_work('HISTORY'));
select is(pg_temp.output_quality('HISTORY')->'parent'->>'history_complete_at_conversion','false','old receipt cannot claim pre-install safety history');
select ok(pg_temp.output_quality('HISTORY')->'blockers' ? 'incomplete_parent_safety_history','historical source needs future reviewed baseline, not assumed safe');
reset role;
create function public.synthetic_fail_parent_safety() returns trigger language plpgsql as $$begin raise exception 'synthetic_safety_audit_failure' using errcode='23514';end$$;
create trigger synthetic_fail_parent_safety before insert on app_private.fulfillment_repack_parent_safety_events for each row execute function public.synthetic_fail_parent_safety();
select throws_ok($$update public.batches set status='held' where id=(select (data->>'batch_id')::uuid from repack_refs where key='FAIL-AUDIT')$$,
 '23514','synthetic_safety_audit_failure','failed safety audit cannot leave an unaudited status change');
drop trigger synthetic_fail_parent_safety on app_private.fulfillment_repack_parent_safety_events;
drop function public.synthetic_fail_parent_safety();
set local role authenticated;
select is(pg_temp.output_quality('FAIL-AUDIT')->'parent'->>'current_status','available','failed audit rolls back original status write');
select is(pg_temp.output_quality('FAIL-AUDIT')->'parent'->>'current_safety_generation','1','failed audit creates no generation gap');
reset role;
do $$begin for i in 1..55 loop update public.batches set status='held' where id=(select (data->>'batch_id')::uuid from repack_refs where key='HOLD');end loop;end$$;
set local role authenticated;
select is(jsonb_array_length(pg_temp.output_quality('HOLD')->'parent_safety_events'),50,'history bounded to fifty newest events');
select is(pg_temp.output_quality('HOLD')->>'has_earlier_safety_events','true','truncated history is explicit');
select is(pg_temp.output_quality('HOLD')->'parent_safety_events'->0->>'generation','57','newest generation first');
reset role;
select is((select count(*)::integer from public.fulfillment_stock_balances b join app_private.fulfillment_package_repack_outputs o on o.batch_id=b.batch_id),0,'review never opens output balances');
select ok((select bool_and(b.quantity_available=0) from app_private.fulfillment_package_repack_outputs o join public.batches b on b.id=o.batch_id),'all outputs remain unavailable');
select is((select count(*)::integer from public.order_inventory_reservations),0,'no allocation from quality preparation');
select is((select count(*)::integer from public.payment_transactions),0,'no payment from quality preparation');
set constraints all immediate;
rollback;

