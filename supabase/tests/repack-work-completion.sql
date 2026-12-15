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
select ok(not has_function_privilege('anon','public.complete_fulfillment_repack_work(uuid,uuid,uuid,uuid,integer,jsonb,uuid)','EXECUTE'),'anonymous cannot complete held work');
select ok(not has_function_privilege('service_role','public.complete_fulfillment_repack_work(uuid,uuid,uuid,uuid,integer,jsonb,uuid)','EXECUTE'),'service key cannot impersonate completion manager');
select ok(not has_function_privilege('authenticated','app_private.guard_fulfillment_repack_work_completion_event()','EXECUTE'),'event binding helper stays private');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into repack_refs select name,pg_temp.repack_receive(name) from unnest(array[
 'TEN','TWELVE','FULL','FAIL-EVENT','FAIL-RECEIPT','HOLD','RECALL','ARCHIVE','TARGET','CANCELLED',
 'RACE-SAME','RACE-CANCEL','RACE-CANCEL-FIRST','RACE-COMPETE','RACE-HOLD','RACE-REVOKE','RACE-ORDER','RACE-HANDOFF','RACE-FULL','RACE-TARGET']) name;
select pg_temp.repack_release(key) from repack_refs;
update repack_refs set data=data||(pg_temp.repack_preview(key)->'source');
insert into work_refs select key,pg_temp.stage_work(key,case when key='TWELVE' then '{"package_count":2,"target_size":12}'::jsonb
 when key in ('FULL','RACE-FULL') then '{"package_count":3,"target_size":1,"target_count":30}'::jsonb else '{}'::jsonb end) from repack_refs;
select throws_ok($$select pg_temp.complete_work('TEN','{"physically_repacked":false}')$$,'23514','fulfillment_repack_work_attestation_required','physical completion cannot be assumed');
select throws_ok($$select pg_temp.complete_work('TEN','{"remaining_packages_untouched":false}')$$,'23514','fulfillment_repack_work_attestation_required','changed leftovers require reconciliation');
select throws_ok($$select pg_temp.complete_work('TEN','{"identity_checked":"true"}')$$,'22023','fulfillment_repack_work_input_invalid','string attestation rejected');
select throws_ok($$select pg_temp.complete_work('TEN','{"remaining_source_packages_counted":"2"}')$$,'22023','fulfillment_repack_work_input_invalid','string source count rejected');
select throws_ok($$select pg_temp.complete_work('TEN','{"remaining_source_packages_counted":1}')$$,'23514','fulfillment_repack_work_count_mismatch','all untouched remainder must be counted');
select throws_ok($$select pg_temp.complete_work('TEN','{"remaining_source_packages_counted":-1}')$$,'22023','fulfillment_repack_work_input_invalid','negative remainder rejected');
select throws_ok($$select pg_temp.complete_work('TEN','{"remaining_source_packages_counted":2147483648}')$$,'22023','fulfillment_repack_work_input_invalid','overflow count rejected');
select throws_ok($$select pg_temp.complete_work('TEN','{"outputs_counted":[]}')$$,'23514','fulfillment_repack_work_count_mismatch','missing produced packages rejected');
select throws_ok($$select pg_temp.complete_work('TEN','{"outputs_counted":[{"variant_id":"df700000-0000-4000-8000-000000000006","package_count":2}]}')$$,'23514','fulfillment_repack_work_count_mismatch','outputs cannot create contents');
select throws_ok($$select pg_temp.complete_work('TEN','{"available":true}')$$,'22023','fulfillment_repack_work_input_invalid','caller cannot release produced stock');
select throws_ok($$select pg_temp.complete_work('TEN','{"inspection_reference":" "}')$$,'22023','fulfillment_repack_work_input_invalid','inspection reference required');
select throws_ok($$select pg_temp.complete_work('TEN','{}',gen_random_uuid(),2)$$,'40001','fulfillment_repack_work_changed','reviewed work version is mandatory');
select throws_ok($$select pg_temp.complete_work('TEN','{}',null)$$,'22023','fulfillment_request_invalid','completion request identity required');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.complete_work()$$,'42501','fulfillment_quality_manager_required','receiver cannot complete work');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into completion_refs values('TEN',pg_temp.complete_work('TEN','{}','df920000-0000-4000-8000-000000000001'));
select is(pg_temp.read_work('TEN')->>'status','completed','held work completes durably');
select is(pg_temp.read_work('TEN')->>'version','2','completion advances work version once');
select is(pg_temp.read_work('TEN')->>'current_batch_status','available','counted untouched source packages become available');
select is(pg_temp.read_work('TEN')->>'current_source_quantity','2','one original kit deducted once');
select is(jsonb_array_length(pg_temp.read_work('TEN')->'events'),2,'stage and completion are immutable audit events');
select is(pg_temp.complete_work('TEN','{}','df920000-0000-4000-8000-000000000001')->>'replayed','true','same-key completion retry is historical');
select throws_ok($$select pg_temp.complete_work('TEN','{"notes":"Changed retry"}','df920000-0000-4000-8000-000000000001')$$,'23505','fulfillment_request_conflict','changed completion payload cannot reuse request');
select throws_ok($$select pg_temp.complete_work('TEN')$$,'23514','fulfillment_repack_work_not_staged','another key cannot complete twice');
select throws_ok($$select pg_temp.cancel_work('TEN')$$,'23514','fulfillment_repack_work_not_staged','completed work cannot untouched-cancel');
select ok(not exists(select 1 from jsonb_array_elements(public.list_fulfillment_repack_work('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000001')->'items') i
 where i->>'work_id'=(select data->>'work_id' from work_refs where key='TEN')),'completed work leaves unfinished recovery list');
insert into completion_refs values('TWELVE',pg_temp.complete_work('TWELVE'));
select is((select data->'conversion'->>'input_item_count' from completion_refs where key='TWELVE'),'20','two kits of ten consume twenty contents');
select is((select data->'conversion'->'outputs'->0->>'package_count' from completion_refs where key='TWELVE'),'1','one kit of twelve produced');
select is((select data->'conversion'->'outputs'->1->>'package_count' from completion_refs where key='TWELVE'),'8','eight leftover singles preserved');
insert into completion_refs values('FULL',pg_temp.complete_work('FULL'));
select is(pg_temp.read_work('FULL')->>'current_batch_status','depleted','all consumed source becomes depleted');
select is(pg_temp.read_work('FULL')->>'current_source_quantity','0','full conversion leaves zero source balance');
select is((select data->'conversion'->'outputs'->0->>'package_count' from completion_refs where key='FULL'),'30','three kits of ten become thirty singles');
select pg_temp.cancel_work('CANCELLED');
select throws_ok($$select pg_temp.complete_work('CANCELLED')$$,'23514','fulfillment_repack_work_not_staged','cancelled work cannot complete');
reset role;
select is((select count(*)::integer from public.fulfillment_stock_ledger where event_type='package_repack_consume'),3,'three completions write three source deductions');
select is((select sum(quantity_delta)::integer from public.fulfillment_stock_ledger where event_type='package_repack_consume'),-6,'source deductions count packages not contents');
select is((select sum(item_count)::integer from app_private.fulfillment_package_repack_outputs),60,'all sixty contents retained in output genealogy');
select is((select count(*)::integer from public.batches b join app_private.fulfillment_package_repack_outputs o on o.batch_id=b.id where b.status<>'quarantined' or b.quantity_available<>0),0,'all outputs remain unavailable quarantine lots');
select is((select count(*)::integer from public.fulfillment_stock_balances s join app_private.fulfillment_package_repack_outputs o on o.batch_id=s.batch_id),0,'outputs do not open sellable balances');
select is((select count(*)::integer from public.fulfillment_stock_ledger l join app_private.fulfillment_package_repack_outputs o on o.batch_id=l.batch_id),0,'outputs have no opening ledger');
select ok(not exists(select 1 from public.batches b join app_private.fulfillment_package_repack_outputs o on o.batch_id=b.id
 join app_private.fulfillment_package_repack_events e on e.id=o.event_id join public.batches source on source.id=e.source_batch_id
 where b.expires_at is distinct from source.expires_at or b.manufactured_at is distinct from source.manufactured_at or b.tenant_id<>source.tenant_id),'outputs preserve source ownership and dates');
select ok(not exists(select 1 from app_private.fulfillment_repack_work w join app_private.fulfillment_package_repack_events e on e.id=w.completed_event_id
 where e.operation_reference<>w.operation_reference or e.source_batch_id<>w.source_batch_id or e.source_receipt_id<>w.source_receipt_id),'terminal work binds exact conserved event');
select throws_ok($$update app_private.fulfillment_repack_work set status='staged',version=3 where operation_reference='WORK-TEN'$$,'42501','fulfillment_repack_work_immutable','terminal work cannot be reopened');
select throws_ok($$update app_private.fulfillment_repack_work set completed_event_id=gen_random_uuid() where operation_reference='WORK-TEN'$$,'42501','fulfillment_repack_work_immutable','completed event binding immutable');
select throws_ok($$update public.batches set status='available',quantity_available=quantity_received
 where id in (select batch_id from app_private.fulfillment_package_repack_outputs)$$,'23514','fulfillment_repack_output_release_unavailable','held-work outputs cannot bypass quality release');
select throws_ok($$insert into public.fulfillment_stock_balances(stock_owner_tenant_id,location_id,batch_id,quantity_on_hand)
 select 'df200000-0000-4000-8000-000000000001','df500000-0000-4000-8000-000000000001',batch_id,1
 from app_private.fulfillment_package_repack_outputs limit 1$$,'23514','fulfillment_repack_output_release_unavailable','positive output balance bypass blocked');
select throws_ok($$delete from app_private.fulfillment_repack_work_events where event_type='completed'$$,'42501','fulfillment_immutable_record','completion audit immutable');
select throws_ok($$do $body$begin
 update app_private.fulfillment_repack_work set status='completed',version=2,completed_event_id=gen_random_uuid() where operation_reference='WORK-HOLD';
 set constraints app_private.fulfillment_repack_work_completed_event_id_fkey immediate;
 end$body$;$$,'23503',null,'unbound completed state cannot survive deferred FK validation');
select is((select status from app_private.fulfillment_repack_work where operation_reference='WORK-HOLD'),'staged','unbound terminal-state attempt rolls back');
select throws_ok($$do $body$begin
 update app_private.fulfillment_repack_work set status='completed',version=2,
 completed_event_id=(select completed_event_id from app_private.fulfillment_repack_work where operation_reference='WORK-TEN')
 where operation_reference='WORK-HOLD';
 end$body$;$$,'23505',null,'one conversion cannot complete another work record');
select throws_ok($$do $body$declare unrelated uuid:=gen_random_uuid();begin
 insert into app_private.fulfillment_package_repack_events(id,owner_tenant_id,location_id,source_receipt_id,source_batch_id,
 actor_user_id,request_id,operation_reference,notes,source_package_count,item_count,evidence)
 select unrelated,owner_tenant_id,location_id,source_receipt_id,source_batch_id,
 created_by,gen_random_uuid(),'UNRELATED-SYNTHETIC-EVENT','Synthetic reverse binding rejection',1,10,'{}'
 from app_private.fulfillment_repack_work where operation_reference='WORK-HOLD';
 update app_private.fulfillment_repack_work set status='completed',version=2,completed_event_id=unrelated where operation_reference='WORK-HOLD';
 set constraints app_private.verify_fulfillment_repack_work_completion immediate;
 end$body$;$$,'23514','fulfillment_repack_work_completion_unbound','a preexisting event without exact completion audit cannot close held work');
select is((select status from app_private.fulfillment_repack_work where operation_reference='WORK-HOLD'),'staged','reverse-binding failure preserves held work');
update public.batches set status='held' where id=(select (data->>'batch_id')::uuid from repack_refs where key='HOLD');
update public.batches set status='recalled' where id=(select (data->>'batch_id')::uuid from repack_refs where key='RECALL');
set local role authenticated;
select throws_ok($$select pg_temp.complete_work('HOLD')$$,'40001','fulfillment_repack_work_changed','a later same-status hold cannot be cleared by completion');
select throws_ok($$select pg_temp.complete_work('RECALL')$$,'40001','fulfillment_repack_work_changed','recall prevents completion');
reset role;
update public.products set status='archived' where id='df600000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.complete_work('ARCHIVE')$$,'23514','fulfillment_repack_pack_unavailable','archived product prevents source release');
reset role;
update public.products set status='draft' where id='df600000-0000-4000-8000-000000000001';
update public.product_variants set status='archived' where id='df700000-0000-4000-8000-000000000006';
set local role authenticated;
select throws_ok($$select pg_temp.complete_work('TARGET')$$,'23514','fulfillment_repack_target_pack_required','archived output identity prevents completion');
reset role;
update public.product_variants set status='hidden' where id='df700000-0000-4000-8000-000000000006';
create function public.synthetic_fail_completed_event() returns trigger language plpgsql as $$begin raise exception 'synthetic_completed_event_failure' using errcode='23514';end$$;
create trigger synthetic_fail_completed_event before insert on app_private.fulfillment_package_repack_events
 for each row when(new.operation_reference='WORK-FAIL-EVENT') execute function public.synthetic_fail_completed_event();
set local role authenticated;
select throws_ok($$select pg_temp.complete_work('FAIL-EVENT','{}','df920000-0000-4000-8000-000000000009')$$,'23514','synthetic_completed_event_failure','failure after outputs rolls back completion');
select is(pg_temp.read_work('FAIL-EVENT')->>'status','staged','failed conversion retains durable staged work');
select is(pg_temp.read_work('FAIL-EVENT')->>'current_batch_status','held','failed conversion retains original hold');
select is(pg_temp.read_work('FAIL-EVENT')->>'current_source_quantity','3','failed conversion restores source balance');
select is(jsonb_array_length(pg_temp.read_work('FAIL-EVENT')->'events'),1,'failed conversion removes completion work audit');
reset role;
drop trigger synthetic_fail_completed_event on app_private.fulfillment_package_repack_events;
drop function public.synthetic_fail_completed_event();
create function public.synthetic_fail_completed_request() returns trigger language plpgsql as $$begin raise exception 'synthetic_completed_request_failure' using errcode='23514';end$$;
create trigger synthetic_fail_completed_request before insert on public.fulfillment_access_request_receipts
 for each row when(new.action='complete_repack_work' and new.request_id='df920000-0000-4000-8000-000000000010') execute function public.synthetic_fail_completed_request();
set local role authenticated;
select throws_ok($$select pg_temp.complete_work('FAIL-RECEIPT','{}','df920000-0000-4000-8000-000000000010')$$,'23514','synthetic_completed_request_failure','last request write rolls back event outputs and source');
select is(pg_temp.read_work('FAIL-RECEIPT')->>'status','staged','failed receipt leaves work staged');
select is(pg_temp.read_work('FAIL-RECEIPT')->>'current_batch_status','held','failed receipt leaves original stock held');
select is(pg_temp.read_work('FAIL-RECEIPT')->>'current_source_quantity','3','failed receipt restores packages');
select is(jsonb_array_length(pg_temp.read_work('FAIL-RECEIPT')->'events'),1,'failed receipt leaves no completion audit');
reset role;
drop trigger synthetic_fail_completed_request on public.fulfillment_access_request_receipts;
drop function public.synthetic_fail_completed_request();
select is((select count(*)::integer from app_private.fulfillment_package_repack_events),3,'failures create no extra conversion events');
select is((select count(*)::integer from app_private.fulfillment_package_repack_outputs),5,'failures leave only five successful output lots');
select is((select count(*)::integer from public.batches),(select count(*)::integer+5 from app_private.fulfillment_package_receipts),'failed output batches are rolled back');
select is((select count(*)::integer from public.fulfillment_access_request_receipts where request_id in ('df920000-0000-4000-8000-000000000009','df920000-0000-4000-8000-000000000010')),0,'failed completion writes no success receipts');
select is((select count(*)::integer from public.payment_transactions),0,'completion creates no payment');
rollback;

