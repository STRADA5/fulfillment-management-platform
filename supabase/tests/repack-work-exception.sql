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

-- Exception reporting preserves the durable staged hold. No reconciliation or
-- accepted physical count is inferred from this incident record.
create function pg_temp.report_work(reference text default 'EXCEPTION',patch jsonb default '{}',request uuid default gen_random_uuid(),version integer default 1)
returns jsonb language sql as $$select public.report_fulfillment_repack_work_exception('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001',
 (select (data->>'work_id')::uuid from work_refs where key=reference),version,
 '{"reason":"interrupted","physical_work_started":true,"incident_reference":"WORK-INCIDENT","notes":"Synthetic work interrupted; source and outputs not yet reconciled"}'::jsonb||patch,request)$$;
select ok(not has_function_privilege('anon','public.report_fulfillment_repack_work_exception(uuid,uuid,uuid,uuid,integer,jsonb,uuid)','EXECUTE'),'anonymous cannot report an exception');
select ok(not has_function_privilege('service_role','public.report_fulfillment_repack_work_exception(uuid,uuid,uuid,uuid,integer,jsonb,uuid)','EXECUTE'),'service key cannot report as manager');
select ok(not has_function_privilege('authenticated','app_private.verify_fulfillment_repack_work_exception()','EXECUTE'),'deferred exception guard private');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into repack_refs select name,pg_temp.repack_receive(name) from unnest(array[
 'EXCEPTION','BEFORE-START','RECALL','ARCHIVE','FAIL-EVENT','FAIL-REQUEST','COMPLETED','CANCELLED','UNBOUND',
 'RACE-RETRY','RACE-COMPLETE-FIRST','RACE-CANCEL-FIRST','RACE-REPORT-COMPLETE','RACE-REPORT-CANCEL','RACE-REVOKE','RACE-READ','RACE-LIST','RACE-ORDER','RACE-RECALL']) name;
select pg_temp.repack_release(key) from repack_refs;
update repack_refs set data=data||(pg_temp.repack_preview(key)->'source');
insert into work_refs select key,pg_temp.stage_work(key) from repack_refs;
select pg_temp.complete_work('COMPLETED');
select pg_temp.cancel_work('CANCELLED');
select is(pg_temp.read_work('EXCEPTION')->>'requires_reconciliation','false','ordinary staged work starts without a reported exception');
select throws_ok($$select pg_temp.report_work('EXCEPTION','{"reason":"auto_release"}')$$,'22023','fulfillment_repack_work_exception_input_invalid','unsupported incident reason rejected');
select throws_ok($$select pg_temp.report_work('EXCEPTION','{"reason":null}')$$,'22023','fulfillment_repack_work_exception_input_invalid','null reason rejected');
select throws_ok($$select pg_temp.report_work('EXCEPTION','{"physical_work_started":"true"}')$$,'22023','fulfillment_repack_work_exception_input_invalid','coerced physical-state flag rejected');
select throws_ok($$select pg_temp.report_work('EXCEPTION','{"incident_reference":" "}')$$,'22023','fulfillment_repack_work_exception_input_invalid','incident evidence reference required');
select throws_ok($$select pg_temp.report_work('EXCEPTION','{"notes":""}')$$,'22023','fulfillment_repack_work_exception_input_invalid','incident notes required');
select throws_ok($$select pg_temp.report_work('EXCEPTION','{"quantity_available":99}')$$,'22023','fulfillment_repack_work_exception_input_invalid','incident is not an inventory adjustment');
select throws_ok($$select pg_temp.report_work('EXCEPTION','{}',null)$$,'22023','fulfillment_request_invalid','incident request identity required');
select throws_ok($$select pg_temp.report_work('EXCEPTION','{}',gen_random_uuid(),9)$$,'40001','fulfillment_repack_work_changed','stale reviewed work version rejected');
select throws_ok($$select pg_temp.report_work('COMPLETED')$$,'23514','fulfillment_repack_work_not_staged','completed work cannot receive a staged incident');
select throws_ok($$select pg_temp.report_work('CANCELLED')$$,'23514','fulfillment_repack_work_not_staged','cancelled work cannot receive a staged incident');
select throws_ok($$select public.report_fulfillment_repack_work_exception('df200000-0000-4000-8000-000000000002',null,'df500000-0000-4000-8000-000000000001',gen_random_uuid(),1,'{}',gen_random_uuid())$$,'23514','fulfillment_stock_scope_invalid','another owner cannot report this source');
select throws_ok($$select public.report_fulfillment_repack_work_exception('df200000-0000-4000-8000-000000000001','df900000-0000-4000-8000-000000000001','df500000-0000-4000-8000-000000000001',gen_random_uuid(),1,'{}',gen_random_uuid())$$,'23514','fulfillment_stock_scope_invalid','custody cannot be substituted');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.report_work()$$,'42501','fulfillment_quality_manager_required','receiver cannot report manager incident');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into completion_refs values('EXCEPTION',pg_temp.report_work('EXCEPTION','{}','df930000-0000-4000-8000-000000000001'));
select is(pg_temp.read_work('EXCEPTION')->>'status','staged','reported work remains staged and protected');
select is(pg_temp.read_work('EXCEPTION')->>'requires_reconciliation','true','reported incident is a durable blocking flag');
select is(pg_temp.read_work('EXCEPTION')->>'version','2','incident advances work version once');
select is(pg_temp.read_work('EXCEPTION')->>'current_batch_status','held','incident does not unhold stock');
select is(pg_temp.read_work('EXCEPTION')->>'current_batch_quantity','3','incident does not deduct original packages');
select is(pg_temp.read_work('EXCEPTION')->>'current_source_quantity','3','incident does not adjust source balance');
select is(pg_temp.read_work('EXCEPTION')->>'current_balance_version','1','incident leaves balance version unchanged');
select is(pg_temp.read_work('EXCEPTION')->>'current_batch_updated_at',(select data->>'held_batch_updated_at' from work_refs where key='EXCEPTION'),'incident preserves held source timestamp');
select is(jsonb_array_length(pg_temp.read_work('EXCEPTION')->'events'),2,'stage and incident are both audited');
select is((select i->>'requires_reconciliation' from jsonb_array_elements(public.list_fulfillment_repack_work('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001')->'items') i
 where i->>'work_id'=(select data->>'work_id' from work_refs where key='EXCEPTION')),'true','recovery listing explicitly marks unresolved work');
select is(pg_temp.report_work('EXCEPTION','{}','df930000-0000-4000-8000-000000000001')->>'replayed','true','same-key incident retries replay historical record');
select is(pg_temp.report_work('EXCEPTION','{}','df930000-0000-4000-8000-000000000001')->>'exception_event_id',(select data->>'exception_event_id' from completion_refs where key='EXCEPTION'),'retry preserves incident identity');
select throws_ok($$select pg_temp.report_work('EXCEPTION','{"physical_work_started":false}','df930000-0000-4000-8000-000000000001')$$,'23505','fulfillment_request_conflict','changed report cannot reuse key');
select throws_ok($$select pg_temp.report_work('EXCEPTION')$$,'23505','fulfillment_repack_work_exception_exists','new request cannot overwrite incident');
select throws_ok($$select pg_temp.cancel_work('EXCEPTION','{}',gen_random_uuid(),2)$$,'23514','fulfillment_repack_work_reconciliation_required','fresh-version untouched attestation cannot clear known exception');
select throws_ok($$select pg_temp.complete_work('EXCEPTION','{}',gen_random_uuid(),2)$$,'23514','fulfillment_repack_work_reconciliation_required','fresh counts cannot use ordinary completion after exception');
select is(pg_temp.read_work('EXCEPTION')->>'current_source_quantity','3','rejected completion leaves source unchanged');
select pg_temp.report_work('BEFORE-START','{"reason":"count_discrepancy","physical_work_started":false}');
select is(pg_temp.read_work('BEFORE-START')->>'requires_reconciliation','true','uncertain count before opening also requires explicit reconciliation');
reset role;
select throws_ok($$update app_private.fulfillment_repack_work set requires_reconciliation=false,version=3 where operation_reference='WORK-EXCEPTION'$$,'23514','fulfillment_repack_work_reconciliation_required','flag cannot be cleared directly');
select throws_ok($$update app_private.fulfillment_repack_work set status='cancelled',version=3 where operation_reference='WORK-EXCEPTION'$$,'23514','fulfillment_repack_work_reconciliation_required','terminal projection bypass blocked');
select throws_ok($$delete from app_private.fulfillment_repack_work_events where event_type='exception_reported'$$,'42501','fulfillment_immutable_record','incident audit cannot be erased');
select throws_ok($$update app_private.fulfillment_repack_work_events set evidence='{}' where event_type='exception_reported'$$,'42501','fulfillment_immutable_record','incident evidence cannot be overwritten');
select throws_ok($$update app_private.fulfillment_repack_work set requires_reconciliation=true,version=2 where operation_reference='WORK-UNBOUND'$$,'42501','fulfillment_repack_work_immutable','an unaudited blocking flag cannot be created');
select throws_ok($$do $body$begin
 insert into app_private.fulfillment_repack_work_events(work_id,event_type,to_version,actor_user_id,request_id,evidence)
 select id,'exception_reported',2,created_by,gen_random_uuid(),'{}' from app_private.fulfillment_repack_work where operation_reference='WORK-UNBOUND';
 set constraints app_private.verify_fulfillment_repack_exception_audit immediate;
 end$body$;$$,'23514','fulfillment_repack_work_exception_unbound','audit without durable blocking projection cannot commit');
select throws_ok($$do $body$begin
 insert into app_private.fulfillment_repack_work_events(work_id,event_type,to_version,actor_user_id,request_id,evidence)
 select id,'exception_reported',2,created_by,gen_random_uuid(),'{}' from app_private.fulfillment_repack_work where operation_reference='WORK-UNBOUND';
 update app_private.fulfillment_repack_work set requires_reconciliation=true,version=2 where operation_reference='WORK-UNBOUND';
 set constraints app_private.verify_fulfillment_repack_work_exception immediate;
 end$body$;$$,'23514','fulfillment_repack_work_exception_unbound','malformed audit cannot bind an incident flag');
update public.batches set status='recalled' where id=(select (data->>'batch_id')::uuid from repack_refs where key='RECALL');
set local role authenticated;
select pg_temp.report_work('RECALL','{"reason":"identity_uncertain"}');
select is(pg_temp.read_work('RECALL')->>'current_batch_status','recalled','changed source can be reported without clearing recall');
select is(pg_temp.read_work('RECALL')->>'requires_reconciliation','true','recalled work remains visible as unresolved');
reset role;
update public.products set status='archived' where id='df600000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.report_work('ARCHIVE','{"reason":"expiry_uncertain"}');
select is(pg_temp.read_work('ARCHIVE')->>'current_batch_status','held','reporting archived goods does not release them');
reset role;
update public.products set status='draft' where id='df600000-0000-4000-8000-000000000001';
create function public.synthetic_fail_exception_event() returns trigger language plpgsql as $$begin raise exception 'synthetic_exception_event_failure' using errcode='23514';end$$;
create trigger synthetic_fail_exception_event before insert on app_private.fulfillment_repack_work_events
 for each row when(new.event_type='exception_reported' and new.evidence->'report'->>'incident_reference'='FAIL-EVENT') execute function public.synthetic_fail_exception_event();
set local role authenticated;
select throws_ok($$select pg_temp.report_work('FAIL-EVENT','{"incident_reference":"FAIL-EVENT"}','df930000-0000-4000-8000-000000000009')$$,'23514','synthetic_exception_event_failure','audit failure rolls back report');
select is(pg_temp.read_work('FAIL-EVENT')->>'version','1','failed audit leaves original work version');
select is(pg_temp.read_work('FAIL-EVENT')->>'requires_reconciliation','false','failed audit does not invent a saved incident');
select is(pg_temp.read_work('FAIL-EVENT')->>'current_batch_status','held','failed report never releases stock');
reset role;
drop trigger synthetic_fail_exception_event on app_private.fulfillment_repack_work_events;
drop function public.synthetic_fail_exception_event();
create function public.synthetic_fail_exception_request() returns trigger language plpgsql as $$begin raise exception 'synthetic_exception_request_failure' using errcode='23514';end$$;
create trigger synthetic_fail_exception_request before insert on public.fulfillment_access_request_receipts
 for each row when(new.action='report_repack_work_exception' and new.request_id='df930000-0000-4000-8000-000000000010') execute function public.synthetic_fail_exception_request();
set local role authenticated;
select throws_ok($$select pg_temp.report_work('FAIL-REQUEST','{}','df930000-0000-4000-8000-000000000010')$$,'23514','synthetic_exception_request_failure','last success-receipt failure rolls back incident and flag');
select is(pg_temp.read_work('FAIL-REQUEST')->>'version','1','failed receipt restores original work version');
select is(pg_temp.read_work('FAIL-REQUEST')->>'requires_reconciliation','false','failed receipt restores original projection');
select is(jsonb_array_length(pg_temp.read_work('FAIL-REQUEST')->'events'),1,'failed receipt leaves only stage audit');
select is(pg_temp.read_work('FAIL-REQUEST')->>'current_source_quantity','3','failed receipt leaves source counts unchanged');
reset role;
drop trigger synthetic_fail_exception_request on public.fulfillment_access_request_receipts;
drop function public.synthetic_fail_exception_request();
select is((select count(*)::integer from app_private.fulfillment_repack_work_events where event_type='exception_reported'),4,'only four successful reports persist');
select is((select count(*)::integer from app_private.fulfillment_package_repack_events),1,'reports create no conversion event');
select is((select count(*)::integer from app_private.fulfillment_package_repack_outputs),2,'reports create no output batch genealogy');
select is((select count(*)::integer from public.fulfillment_stock_ledger where event_type='package_repack_consume'),1,'reports create no source deduction');
select is((select count(*)::integer from public.fulfillment_access_request_receipts where request_id in ('df930000-0000-4000-8000-000000000009','df930000-0000-4000-8000-000000000010')),0,'failed reports create no success receipts');
select is((select count(*)::integer from public.payment_transactions),0,'reports create no payment');
rollback;

