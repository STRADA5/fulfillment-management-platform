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

-- Initial normal completed-work outputs, never real inventory.
create temporary table output_refs(key text primary key,data jsonb);
grant select,insert,update on output_refs to authenticated;
create function pg_temp.make_output(reference text) returns jsonb language plpgsql as $$
declare result jsonb; batch_id uuid;
begin
 insert into repack_refs values(reference,pg_temp.repack_receive(reference));
 perform pg_temp.repack_release(reference);
 update repack_refs set data=data||(pg_temp.repack_preview(reference)->'source') where key=reference;
 insert into work_refs values(reference,pg_temp.stage_work(reference));
 result:=pg_temp.complete_work(reference);
 select (o->>'batch_id')::uuid into batch_id from jsonb_array_elements(result->'conversion'->'outputs') o where (o->>'units_per_pack')::integer=6;
 return public.read_fulfillment_repack_output_quality_v2('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',batch_id)
   ||jsonb_build_object('request',gen_random_uuid());
end $$;
create function pg_temp.review_output(reference text,patch jsonb default '{}',request uuid default null) returns jsonb language sql as $$
 select public.review_fulfillment_repack_output_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (data->'output'->>'batch_id')::uuid,(data->'output'->>'current_updated_at')::timestamptz,(data->>'parent_generation')::bigint,
 '{"decision":"release","package_count":1,"inspection_reference":"OUTPUT-COUNT","review_notes":"Full synthetic repacked goods inspection","identity_checked":true,"condition_checked":true,"expiry_checked":true}'::jsonb||patch,
 coalesce(request,(data->>'request')::uuid)) from output_refs where key=reference $$;
select ok(not has_table_privilege('authenticated','app_private.fulfillment_repack_output_quality_events','SELECT'),'output quality evidence stays private');
select ok(not has_function_privilege('anon','public.review_fulfillment_repack_output_quality(uuid,uuid,uuid,uuid,timestamptz,bigint,jsonb,uuid)','EXECUTE'),'anonymous cannot release');
select ok(not has_function_privilege('service_role','public.review_fulfillment_repack_output_quality(uuid,uuid,uuid,uuid,timestamptz,bigint,jsonb,uuid)','EXECUTE'),'service role cannot impersonate reviewer');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into output_refs select name,pg_temp.make_output(name) from unnest(array['RELEASE','HOLD','PARENT','STALE','FAIL','RACE-SAME','RACE-COMPETE','RACE-HOLD','RACE-RELEASE-FIRST','RACE-REVOKE','ORDER','SALE-RACE','DISPATCH']) name;
select is((select data->'blockers' from output_refs where key='RELEASE'),'[]'::jsonb,'unchanged completed work is eligible');
select is((select data->>'parent_generation' from output_refs where key='RELEASE'),'1','work-stage safety generation transported as exact decimal text');
select is((public.list_fulfillment_repack_output_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001')->'items')::jsonb @> '[]'::jsonb,true,'manager list is available');
select throws_ok($$select pg_temp.review_output('RELEASE','{"package_count":2}')$$,'23514','fulfillment_output_quality_initial_only','full output package count required');
select throws_ok($$select pg_temp.review_output('RELEASE','{"condition_checked":false}')$$,'23514','fulfillment_output_quality_attestation_required','no release without condition check');
select throws_ok($$select pg_temp.review_output('RELEASE','{"decision":"available"}')$$,'22023','fulfillment_output_quality_input_invalid','caller cannot choose stock status');
select throws_ok($$select pg_temp.review_output('RELEASE','{"package_count":"1"}')$$,'22023','fulfillment_output_quality_input_invalid','numeric string rejected');
select throws_ok($$select pg_temp.review_output('RELEASE','{"inspection_reference":" "}')$$,'22023','fulfillment_output_quality_input_invalid','inspection reference required');
select throws_ok($$select pg_temp.review_output('RELEASE','{"extra":true}')$$,'22023','fulfillment_output_quality_input_invalid','extra input rejected');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.review_output('RELEASE')$$,'42501','fulfillment_quality_manager_required','receiver cannot release output');
select throws_ok($$select public.list_fulfillment_repack_output_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001')$$,'42501','fulfillment_quality_manager_required','receiver cannot list manager quality records');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is(pg_temp.review_output('RELEASE')->>'quantity_available_at_review','1','release creates one kit, not six singles');
select is(pg_temp.review_output('RELEASE')->>'replayed','true','same request replay is historical and does not reopen stock');
select throws_ok($$select pg_temp.review_output('RELEASE','{}',gen_random_uuid())$$,'23505','fulfillment_output_quality_already_reviewed','new request cannot release twice');
select is(pg_temp.review_output('HOLD','{"decision":"hold","condition_checked":false}')->>'quantity_available_at_review','0','hold creates no available stock');
reset role;
select is((select quantity_on_hand from public.fulfillment_stock_balances where batch_id=(select (data->'output'->>'batch_id')::uuid from output_refs where key='RELEASE')),1,'opening source balance matches package count');
select is((select count(*)::integer from public.fulfillment_stock_ledger where batch_id=(select (data->'output'->>'batch_id')::uuid from output_refs where key='RELEASE')),1,'one immutable opening ledger');
select is((select quantity_available from public.batches where id=(select (data->'parent'->>'batch_id')::uuid from output_refs where key='RELEASE')),2,'quality release does not consume parent again');
select is((select count(*)::integer from public.fulfillment_stock_ledger where batch_id=(select (data->'output'->>'batch_id')::uuid from output_refs where key='HOLD')),0,'hold has no opening');
select throws_ok($$insert into public.fulfillment_transfer_lines(transfer_id,batch_id,quantity_sent) select gen_random_uuid(),(data->'output'->>'batch_id')::uuid,1 from output_refs where key='RELEASE'$$,'23514','fulfillment_repack_output_purchase_only','output transfer blocked at line creation before later stock deduction');
select throws_ok($$insert into public.pos_quote_lines(quote_id,variant_id,batch_id,product_name,sku,quantity,unit_price_cents,line_total_cents) select gen_random_uuid(),(data->'output'->>'variant_id')::uuid,(data->'output'->>'batch_id')::uuid,'Synthetic','REPACK-K6',1,100,100 from output_refs where key='RELEASE'$$,'23514','fulfillment_repack_output_purchase_only','output POS quote blocked before any payment attempt');
select throws_ok($$update app_private.fulfillment_repack_output_quality_events set decision='hold' where batch_id=(select (data->'output'->>'batch_id')::uuid from output_refs where key='RELEASE')$$,'42501',null,'quality evidence immutable');
update public.batches set status='recalled' where id=(select (data->'parent'->>'batch_id')::uuid from output_refs where key='PARENT');
update public.batches set status='available' where id=(select (data->'parent'->>'batch_id')::uuid from output_refs where key='PARENT');
update public.batches set updated_at=clock_timestamp() where id=(select (data->'output'->>'batch_id')::uuid from output_refs where key='STALE');
set local role authenticated;
select throws_ok($$select pg_temp.review_output('PARENT')$$,'40001','fulfillment_output_quality_changed','clearing parent status cannot erase recall generation');
select throws_ok($$select pg_temp.review_output('STALE')$$,'40001','fulfillment_output_quality_changed','stale output preview rejected');
select throws_ok($$select pg_temp.review_output('RELEASE','{"decision":"hold"}')$$,'23505','fulfillment_request_conflict','same key different payload rejected');
reset role;
-- Late access-receipt failure proves event, batch and opening stock rollback.
create function pg_temp.fail_output_receipt() returns trigger language plpgsql as $$begin
 if new.action='review_repack_output_quality' then raise exception 'synthetic_output_receipt_failure' using errcode='23514'; end if;return new;end$$;
create trigger synthetic_fail_output_receipt before insert or update on public.fulfillment_access_request_receipts for each row execute function pg_temp.fail_output_receipt();
set local role authenticated;
select throws_ok($$select pg_temp.review_output('FAIL')$$,'23514','synthetic_output_receipt_failure','late finalization aborts complete release');
reset role;
drop trigger synthetic_fail_output_receipt on public.fulfillment_access_request_receipts;
select is((select status||':'||quantity_available from public.batches where id=(select (data->'output'->>'batch_id')::uuid from output_refs where key='FAIL')),'quarantined:0','failed save leaves output in quarantine');
select is((select count(*)::integer from app_private.fulfillment_repack_output_quality_events where batch_id=(select (data->'output'->>'batch_id')::uuid from output_refs where key='FAIL')),0,'failed save leaves no quality marker');
select is((select count(*)::integer from public.fulfillment_stock_ledger where batch_id=(select (data->'output'->>'batch_id')::uuid from output_refs where key='FAIL')),0,'failed save leaves no stock opening');
set local role authenticated;
-- The bounded queue must not lose equal-time UUID ties across page boundaries.
insert into output_refs select 'PAGE-'||n,pg_temp.make_output('PAGE-'||n) from generate_series(1,13) n;
insert into output_refs values('QUEUE',public.list_fulfillment_repack_output_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001'));
select is((select jsonb_array_length(data->'items') from output_refs where key='QUEUE'),50,'queue bounded to fifty rows');
select is((select data->>'has_more' from output_refs where key='QUEUE'),'true','queue reports older rows');
insert into output_refs select 'QUEUE-2',public.list_fulfillment_repack_output_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (data->'items'->49->>'created_at')::timestamptz,(data->'items'->49->>'batch_id')::uuid) from output_refs where key='QUEUE';
select is((select jsonb_array_length(data->'items') from output_refs where key='QUEUE-2'),2,'second page retains every remaining output');
select is((select count(distinct item->>'batch_id')::integer from output_refs cross join lateral jsonb_array_elements(data->'items') item where key in ('QUEUE','QUEUE-2')),52,'pages do not duplicate or omit tied rows');
select throws_ok($$select public.list_fulfillment_repack_output_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',now(),null)$$,'22023','fulfillment_output_quality_cursor_invalid','paired cursor mandatory');
select throws_ok($$select public.list_fulfillment_repack_output_quality('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000002')$$,'42501',null,'unassigned source cannot return an empty success');
-- Standalone conversion remains unsupported for quality release: no physical
-- staging/completion evidence can be inferred from the mathematical conversion.
insert into repack_refs values('STANDALONE',pg_temp.repack_receive('STANDALONE'));
select pg_temp.repack_release('STANDALONE');
update repack_refs set data=data||(pg_temp.repack_preview('STANDALONE')->'source') where key='STANDALONE';
with saved as materialized (select public.repack_fulfillment_product_packages('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (data->>'batch_id')::uuid,(data->>'batch_updated_at')::timestamptz,(data->>'balance_version')::integer,
 '{"package_count":1,"target_size":6,"target_count":1,"operation_reference":"STANDALONE","notes":"Synthetic standalone conversion","physically_repacked":true,"identity_checked":true,"condition_checked":true,"expiry_checked":true}',gen_random_uuid()) result from repack_refs where key='STANDALONE')
insert into output_refs select 'STANDALONE',public.read_fulfillment_repack_output_quality_v2('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',(o->>'batch_id')::uuid)||jsonb_build_object('request',gen_random_uuid())
 from saved cross join lateral jsonb_array_elements(result->'outputs') o where (o->>'units_per_pack')::integer=6;
select ok((select data->'blockers' ? 'completed_staged_work_required' from output_refs where key='STANDALONE'),'standalone output lacks physical completion evidence');
select throws_ok($$select pg_temp.review_output('STANDALONE')$$,'23514','fulfillment_output_quality_blocked','standalone stock cannot be released');
insert into repack_refs values('RECOVERY',pg_temp.repack_receive('RECOVERY'));
select pg_temp.repack_release('RECOVERY');
update repack_refs set data=data||(pg_temp.repack_preview('RECOVERY')->'source') where key='RECOVERY';
insert into work_refs values('RECOVERY',pg_temp.stage_work('RECOVERY'));
select public.report_fulfillment_repack_work_exception('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (data->>'work_id')::uuid,1,'{"reason":"interrupted","physical_work_started":true,"incident_reference":"OUTPUT-RECOVERY","notes":"Synthetic count recovery"}',gen_random_uuid()) from work_refs where key='RECOVERY';
with preview as materialized (select public.preview_fulfillment_repack_reconciliation('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (data->>'work_id')::uuid,2,'{"1":4,"6":1,"10":2,"12":0}') data from work_refs where key='RECOVERY'),
saved as materialized (select public.reconcile_fulfillment_repack_work('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'work_id')::uuid from work_refs where key='RECOVERY'),2,(data->'source'->>'current_batch_updated_at')::timestamptz,(data->'source'->>'balance_version')::integer,
 '{"counts":{"1":4,"6":1,"10":2,"12":0},"all_contents_counted":true,"identity_checked":true,"lot_identity_checked":true,"restrictions_acknowledged":true,"inspection_reference":"OUTPUT-RECOVERY-COUNT","notes":"Synthetic full source recovery, not quality release"}',gen_random_uuid()) result from preview)
insert into output_refs select 'RECOVERY',public.read_fulfillment_repack_output_quality_v2('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',(o->>'batch_id')::uuid)||jsonb_build_object('request',gen_random_uuid())
 from saved cross join lateral jsonb_array_elements(result->'conversion'->'outputs') o where (o->>'units_per_pack')::integer=6;
select ok((select data->'blockers' ? 'recovery_parent_hold_resolution_required' from output_refs where key='RECOVERY'),'count recovery does not resolve quality restrictions');
select throws_ok($$select pg_temp.review_output('RECOVERY')$$,'23514','fulfillment_output_quality_initial_only','recovered held outputs cannot be released or re-reviewed');
reset role;
set constraints all immediate;
rollback;

