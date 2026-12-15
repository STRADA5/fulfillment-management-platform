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

-- Local whole-source recovery only; all data below are fictional.
create temporary table recovery_previews(key text primary key,data jsonb);
create temporary table recovery_results(key text primary key,data jsonb);
grant select,insert,update on recovery_previews,recovery_results to authenticated;
create function pg_temp.resolve(reference text default 'WHOLE',patch jsonb default '{}',request uuid default gen_random_uuid(),version integer default 2,expected timestamptz default null)
returns jsonb language sql as $$select public.reconcile_fulfillment_repack_work('df200000-0000-4000-8000-000000000001',null,
 'df500000-0000-4000-8000-000000000001',(select (data->>'work_id')::uuid from work_refs where key=reference),version,
 coalesce(expected,(select (data->'source'->>'current_batch_updated_at')::timestamptz from recovery_previews where key=reference)),
 (select (data->'source'->>'balance_version')::integer from recovery_previews where key=reference),
 (select jsonb_build_object('counts',data->'observed_counts','all_contents_counted',true,'identity_checked',true,'lot_identity_checked',true,
 'restrictions_acknowledged',true,'inspection_reference','RECOVERY-COUNT','notes','Synthetic counted recovery; no goods released') from recovery_previews where key=reference)||patch,request)$$;
select ok(not has_function_privilege('anon','public.reconcile_fulfillment_repack_work(uuid,uuid,uuid,uuid,integer,timestamptz,integer,jsonb,uuid)','EXECUTE'),'anonymous recovery denied');
select ok(not has_function_privilege('service_role','public.reconcile_fulfillment_repack_work(uuid,uuid,uuid,uuid,integer,timestamptz,integer,jsonb,uuid)','EXECUTE'),'service key cannot impersonate recovery manager');
select ok(not has_function_privilege('authenticated','app_private.verify_fulfillment_repack_reconciliation()','EXECUTE'),'deferred binding remains private');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into repack_refs select name,pg_temp.repack_receive(name,10,case name when 'TEN' then 1 when 'TWELVE' then 2 else 3 end)
 from unnest(array['TEN','TWELVE','WHOLE','RECALL','EXPIRED','FRESH','FAIL-OUTPUT','FAIL-REQUEST','NEW-HOLD',
 'RACE-SAME','RACE-COMPETE','RACE-HOLD','RACE-REVOKE','RACE-TARGET','RACE-ORDER','RACE-HANDOFF']) name;
select pg_temp.repack_release(key) from repack_refs;
update repack_refs set data=data||(pg_temp.repack_preview(key)->'source');
insert into work_refs select key,pg_temp.stage_work(key,(case when key='TWELVE' then '{"package_count":2,"target_size":12}' else '{}' end)::jsonb) from repack_refs;
select pg_temp.report_work(key) from work_refs where key<>'FRESH';
reset role;
update public.batches set status='recalled' where id=(select (data->>'batch_id')::uuid from repack_refs where key='RECALL');
update public.batches set status='expired' where id=(select (data->>'batch_id')::uuid from repack_refs where key='EXPIRED');
set local role authenticated;
insert into recovery_previews select key,pg_temp.reconcile(key,case key when 'TEN' then '{"1":4,"6":1,"10":0,"12":0}'::jsonb
 when 'TWELVE' then '{"1":8,"6":0,"10":0,"12":1}'::jsonb else '{"1":4,"6":1,"10":2,"12":0}'::jsonb end)
 from work_refs where key<>'FRESH';
-- Even a valid reviewer cannot invent loss, surplus, release or inspection.
select throws_ok($$select pg_temp.resolve('WHOLE','{"all_contents_counted":false}')$$,'23514','fulfillment_reconciliation_attestation_required','all contents must be counted');
select throws_ok($$select pg_temp.resolve('WHOLE','{"identity_checked":false}')$$,'23514','fulfillment_reconciliation_attestation_required','identity must be checked');
select throws_ok($$select pg_temp.resolve('WHOLE','{"lot_identity_checked":false}')$$,'23514','fulfillment_reconciliation_attestation_required','lot must be checked');
select throws_ok($$select pg_temp.resolve('WHOLE','{"restrictions_acknowledged":false}')$$,'23514','fulfillment_reconciliation_attestation_required','output restrictions must be acknowledged');
select throws_ok($$select pg_temp.resolve('WHOLE','{"identity_checked":"true"}')$$,'22023','fulfillment_reconciliation_input_invalid','coerced attestation rejected');
select throws_ok($$select pg_temp.resolve('WHOLE','{"inspection_reference":""}')$$,'22023','fulfillment_reconciliation_input_invalid','evidence reference required');
select throws_ok($$select pg_temp.resolve('WHOLE','{"notes":""}')$$,'22023','fulfillment_reconciliation_input_invalid','count review notes required');
select throws_ok($$select pg_temp.resolve('WHOLE','{"release":true}')$$,'22023','fulfillment_reconciliation_input_invalid','caller cannot release goods');
select throws_ok($$select pg_temp.resolve('WHOLE','{"counts":{"1":3,"6":1,"10":2,"12":0}}')$$,'23514','fulfillment_reconciliation_contents_mismatch','no silent shortage write-off');
select throws_ok($$select pg_temp.resolve('WHOLE','{"counts":{"1":5,"6":1,"10":2,"12":0}}')$$,'23514','fulfillment_reconciliation_contents_mismatch','no surplus creation');
select throws_ok($$select pg_temp.resolve('WHOLE','{"counts":{"1":4,"6":1,"10":0,"12":0}}')$$,'23514','fulfillment_reconciliation_contents_mismatch','cannot ignore other held packages');
select throws_ok($$select pg_temp.resolve('WHOLE','{}',gen_random_uuid(),1)$$,'40001','fulfillment_repack_work_changed','incident version required');
select throws_ok($$select pg_temp.resolve('WHOLE','{}',gen_random_uuid(),0)$$,'22023','fulfillment_reconciliation_input_invalid','invalid work version rejected');
select throws_ok($$select pg_temp.resolve('WHOLE','{}',gen_random_uuid(),2,'infinity')$$,'22023','fulfillment_reconciliation_input_invalid','nonfinite timestamp rejected');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.resolve()$$,'42501','fulfillment_quality_manager_required','receiver cannot resolve incident');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into recovery_results values('TEN',pg_temp.resolve('TEN','{}','dff50000-0000-4000-8000-000000000001')),
 ('TWELVE',pg_temp.resolve('TWELVE')),('WHOLE',pg_temp.resolve()),('RECALL',pg_temp.resolve('RECALL')),('EXPIRED',pg_temp.resolve('EXPIRED'));
select is((select data->>'status_at_reconciliation' from recovery_results where key='TEN'),'reconciled','work count accounting is terminal');
select is((select data->>'version_at_reconciliation' from recovery_results where key='TEN'),'3','count recovery advances incident version');
select is((select data->>'quality_released' from recovery_results where key='TEN'),'false','counting is not quality release');
select is((select data->'conversion'->>'input_item_count' from recovery_results where key='TEN'),'10','ten-to-six plus four conserves ten');
select is((select data->'conversion'->>'output_item_count' from recovery_results where key='TWELVE'),'20','twenty-to-twelve plus eight conserves twenty');
select is((select data->'conversion'->>'source_package_count' from recovery_results where key='WHOLE'),'3','whole held source consumed, not just originally planned package');
select is((select data->'conversion'->>'output_item_count' from recovery_results where key='WHOLE'),'30','all thirty items retained as held outputs');
select is(pg_temp.read_work('WHOLE')->>'status','reconciled','current scoped read exposes terminal accounting');
select is(pg_temp.read_work('WHOLE')->>'requires_reconciliation','false','only exact saved resolution closes the incident flag');
select is(jsonb_array_length(pg_temp.read_work('WHOLE')->'events'),3,'stage, original incident and counted recovery remain');
select is(pg_temp.read_work('WHOLE')->'events'->1->>'event_type','exception_reported','original incident preserved');
select is(pg_temp.read_work('WHOLE')->'events'->2->>'event_type','reconciled','new count evidence recorded separately');
select is(pg_temp.resolve('TEN','{}','dff50000-0000-4000-8000-000000000001')->>'replayed','true','same request returns historical saved recovery');
select throws_ok($$select pg_temp.resolve('TEN','{"notes":"changed"}','dff50000-0000-4000-8000-000000000001')$$,'23505',null,'changed payload cannot replay');
select throws_ok($$select pg_temp.resolve('TEN')$$,'23514','fulfillment_reconciliation_exception_required','new request cannot consume same source twice');
select throws_ok($$select pg_temp.cancel_work('TEN','{}',gen_random_uuid(),3)$$,'23514','fulfillment_repack_work_not_staged','reconciled work cannot become untouched');
select ok(not exists(select 1 from jsonb_array_elements(public.list_fulfillment_repack_work('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001')->'items') x where x->>'work_id'=(select data->>'work_id' from work_refs where key='TEN')),'terminal recovery removed from unfinished listing');
reset role;
set constraints all immediate;
set constraints all deferred;
select is((select count(*)::integer from app_private.fulfillment_package_repack_events),5,'one immutable conversion per successful recovery');
select is((select count(*)::integer from public.fulfillment_stock_ledger where event_type='package_repack_consume'),5,'one consumption delta per recovery');
select ok((select bool_and(b.quantity_available=0 and s.quantity_on_hand=0) from recovery_results r join public.batches b on b.id=(r.data->'conversion'->>'source_batch_id')::uuid join public.fulfillment_stock_balances s on s.batch_id=b.id),'all resolved sources depleted once in both projections');
select ok((select bool_and(b.quantity_available=0 and b.status in ('held','recalled','expired')) from app_private.fulfillment_package_repack_outputs o join public.batches b on b.id=o.batch_id),'all output goods unavailable under restrictive status');
select is((select b.status from recovery_results r join public.batches b on b.id=(r.data->'conversion'->>'source_batch_id')::uuid where r.key='RECALL'),'recalled','source recall is not cleared');
select is((select b.status from recovery_results r join public.batches b on b.id=(r.data->'conversion'->>'source_batch_id')::uuid where r.key='TEN'),'held','even a consumed original source retains its hold status at zero');
select ok((select bool_and(b.status='recalled') from recovery_results r join app_private.fulfillment_package_repack_outputs o on o.event_id=(r.data->'conversion'->>'repack_event_id')::uuid join public.batches b on b.id=o.batch_id where r.key='RECALL'),'recall copied to all recovery outputs');
select ok((select bool_and(b.status='expired') from recovery_results r join app_private.fulfillment_package_repack_outputs o on o.event_id=(r.data->'conversion'->>'repack_event_id')::uuid join public.batches b on b.id=o.batch_id where r.key='EXPIRED'),'expired restriction copied to all recovery outputs');
select ok((select bool_and(b.manufactured_at='2025-01-01' and b.expires_at=current_date+30 and b.tenant_id='df200000-0000-4000-8000-000000000001') from app_private.fulfillment_package_repack_outputs o join public.batches b on b.id=o.batch_id),'output dates and ownership preserved');
select is((select count(*)::integer from public.fulfillment_stock_balances b join app_private.fulfillment_package_repack_outputs o on o.batch_id=b.batch_id),0,'no output balance opened');
select throws_ok($$update public.batches set status='available' where id=(select batch_id from app_private.fulfillment_package_repack_outputs limit 1)$$,'23514','fulfillment_repack_output_release_unavailable','status toggle cannot release recovery output');
select throws_ok($$update app_private.fulfillment_repack_work set requires_reconciliation=true,version=version+1 where id=(select (data->>'work_id')::uuid from work_refs where key='TEN')$$,'42501','fulfillment_repack_work_immutable','terminal recovery cannot rewrite work');
select throws_ok($$update app_private.fulfillment_repack_work_events set evidence='{}' where event_type='reconciled'$$,'42501',null,'count recovery evidence is immutable');
select throws_ok($$update app_private.fulfillment_package_repack_events set notes='overwrite'$$,'42501',null,'conversion evidence immutable');
create function pg_temp.unbound_recovery_audit() returns void language plpgsql as $$begin
  insert into app_private.fulfillment_repack_work_events(work_id,event_type,to_version,actor_user_id,request_id,evidence)
    values((select (data->>'work_id')::uuid from work_refs where key='FAIL-OUTPUT'),'reconciled',3,
      'df100000-0000-4000-8000-000000000001',gen_random_uuid(),'{"result":{"conversion":{"repack_event_id":"dff50000-0000-4000-8000-000000000099"}}}');
  set constraints all immediate;
end$$;
select throws_ok($$select pg_temp.unbound_recovery_audit()$$,'23514','fulfillment_repack_reconciliation_unbound','recovery audit without terminal binding cannot commit');
select throws_ok($$update app_private.fulfillment_repack_work set requires_reconciliation=false,version=version+1 where id=(select (data->>'work_id')::uuid from work_refs where key='FAIL-OUTPUT')$$,
 '23514','fulfillment_repack_work_reconciliation_required','a direct flag clear is still prohibited');
select throws_ok($$update app_private.fulfillment_repack_work set status='reconciled',version=version+1,reconciled_event_id=gen_random_uuid() where id=(select (data->>'work_id')::uuid from work_refs where key='FRESH')$$,
 '42501','fulfillment_repack_work_immutable','ordinary staged work cannot manufacture a recovery pointer');
-- A new independent hold after preview must require a fresh reviewed timestamp.
update public.batches set status='held' where id=(select (data->>'batch_id')::uuid from repack_refs where key='NEW-HOLD');
set local role authenticated;
select throws_ok($$select pg_temp.resolve('NEW-HOLD')$$,'40001','fulfillment_repack_work_changed','new same-status hold cannot be cleared by stale recovery');
select is(pg_temp.read_work('NEW-HOLD')->>'status','staged','stale recovery leaves work held');
reset role;
-- Force failures after source deduction and output creation, then at final receipt.
create function public.synthetic_fail_recovery_output() returns trigger language plpgsql as $$begin raise exception 'synthetic_recovery_output_failure' using errcode='23514';end$$;
create trigger synthetic_fail_recovery_output before insert on app_private.fulfillment_package_repack_outputs
 for each row when(new.event_id is not null) execute function public.synthetic_fail_recovery_output();
set local role authenticated;
select throws_ok($$select pg_temp.resolve('FAIL-OUTPUT')$$,'23514','synthetic_recovery_output_failure','late output failure rolls back whole conversion');
select is(pg_temp.read_work('FAIL-OUTPUT')->>'version','2','failed conversion restores incident version');
select is(pg_temp.read_work('FAIL-OUTPUT')->>'requires_reconciliation','true','failed conversion retains blocking incident');
select is(pg_temp.read_work('FAIL-OUTPUT')->>'current_source_quantity','3','failed conversion restores all source packages');
reset role;
drop trigger synthetic_fail_recovery_output on app_private.fulfillment_package_repack_outputs;
drop function public.synthetic_fail_recovery_output();
create function public.synthetic_fail_recovery_request() returns trigger language plpgsql as $$begin raise exception 'synthetic_recovery_receipt_failure' using errcode='23514';end$$;
create trigger synthetic_fail_recovery_request before insert on public.fulfillment_access_request_receipts
 for each row when(new.action='reconcile_repack_work') execute function public.synthetic_fail_recovery_request();
set local role authenticated;
select throws_ok($$select pg_temp.resolve('FAIL-REQUEST')$$,'23514','synthetic_recovery_receipt_failure','last success receipt failure rolls back whole conversion');
select is(pg_temp.read_work('FAIL-REQUEST')->>'version','2','failed receipt restores incident version');
select is(pg_temp.read_work('FAIL-REQUEST')->>'current_batch_status','held','failed receipt never frees source');
select is(jsonb_array_length(pg_temp.read_work('FAIL-REQUEST')->'events'),2,'failed receipt leaves no recovery audit');
reset role;
drop trigger synthetic_fail_recovery_request on public.fulfillment_access_request_receipts;
drop function public.synthetic_fail_recovery_request();
select is((select count(*)::integer from app_private.fulfillment_package_repack_events),5,'failed saves add no conversion event');
select is((select count(*)::integer from public.fulfillment_stock_ledger where event_type='package_repack_consume'),5,'failed saves add no source delta');
select is((select count(*)::integer from public.fulfillment_access_request_receipts where action='reconcile_repack_work'),5,'only successful recoveries have receipts');
select is((select count(*)::integer from public.payment_transactions),0,'no payment fabricated');
set constraints all immediate;
rollback;

