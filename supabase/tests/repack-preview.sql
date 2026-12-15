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
select ok(has_function_privilege('authenticated','public.preview_fulfillment_package_repack(uuid,uuid,uuid,uuid,integer,integer,integer)','EXECUTE'),'authenticated may request guarded preview');
select ok(not has_function_privilege('anon','public.preview_fulfillment_package_repack(uuid,uuid,uuid,uuid,integer,integer,integer)','EXECUTE'),'anonymous cannot inspect repacking sources');
select ok(not has_function_privilege('service_role','public.preview_fulfillment_package_repack(uuid,uuid,uuid,uuid,integer,integer,integer)','EXECUTE'),'service key cannot impersonate a repacker');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into repack_refs select name,pg_temp.repack_receive(name) from unnest(array['TEN','SECOND-LOT','RACE-HOLD','RACE-BALANCE','RACE-REVOKE','RACE-TARGET','RESERVED']) name;
insert into repack_refs values('SIX',pg_temp.repack_receive('SIX',6)),('SINGLE',pg_temp.repack_receive('SINGLE',1)),('TWELVE',pg_temp.repack_receive('TWELVE',12)),
 ('LARGE',pg_temp.repack_receive('LARGE',12,2147483647));
select pg_temp.repack_release(key) from repack_refs;
insert into repack_refs values('QUARANTINE',pg_temp.repack_receive('QUARANTINE')),('UNKNOWN',pg_temp.repack_receive('UNKNOWN',10,3,null)),('EXPIRED',pg_temp.repack_receive('EXPIRED',10,3,current_date-1));
reset role;
create temporary table repack_before as select
 (select jsonb_agg(to_jsonb(b) order by id) from public.batches b) batches,
 (select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b) balances,
 (select count(*) from public.fulfillment_stock_ledger) ledger,
 (select count(*) from public.fulfillment_access_request_receipts) requests,
 (select count(*) from app_private.fulfillment_package_quality_events) quality_events;
set local role authenticated;
insert into repack_refs values('PREVIEW',pg_temp.repack_preview());
select is((select data->>'preview_only' from repack_refs where key='PREVIEW'),'true','eligibility result is explicitly preview only');
select is((select data->>'inventory_changed' from repack_refs where key='PREVIEW'),'false','preview never claims stock changed');
select is(pg_temp.repack_preview()->>'input_item_count','10','one kit of ten supplies ten contents');
select is(pg_temp.repack_preview()->'outputs'->0->>'sku','REPACK-K6','target uses existing family six-pack SKU');
select is(pg_temp.repack_preview()->'outputs'->0->>'package_count','1','one six-pack proposed');
select is(pg_temp.repack_preview()->'outputs'->1->>'sku','REPACK-S1','leftovers use distinct registered single SKU');
select is(pg_temp.repack_preview()->'outputs'->1->>'package_count','4','four leftover singles conserved');
select is(pg_temp.repack_preview()->>'remaining_source_packages','2','preview separates unconsumed source packages');
select is(pg_temp.repack_preview('TEN',2,12)->>'input_item_count','20','two kits of ten supply twenty contents');
select is(pg_temp.repack_preview('TEN',2,12)->'outputs'->0->>'package_count','1','one twelve-pack proposed');
select is(pg_temp.repack_preview('TEN',2,12)->'outputs'->1->>'package_count','8','eight singles conserved');
select is(pg_temp.repack_preview('TEN',3,6,2)->'outputs'->1->>'package_count','18','explicit kit quantity preserves all remaining singles');
select is(pg_temp.repack_preview('TEN',1,1)->'outputs'->0->>'package_count','10','full breakdown to ten singles');
select is(jsonb_array_length(pg_temp.repack_preview('TEN',1,1)->'outputs'),1,'single target is not duplicated as leftovers');
select is(jsonb_array_length(pg_temp.repack_preview('SIX',2,12)->'outputs'),1,'exact fit creates no zero-count singles line');
select is(pg_temp.repack_preview('TWELVE',1,10)->'outputs'->1->>'package_count','2','twelve to ten preserves two singles');
select is(pg_temp.repack_preview()->'source'->>'supplier_lot_number','SAME-SUPPLIER-LOT','supplier lot remains explicit, not a merge key');
select is(pg_temp.repack_preview()->'source'->>'manufactured_at','2025-01-01','original manufacture retained');
select is(pg_temp.repack_preview()->'source'->>'expires_at',(current_date+30)::text,'expiry inherited without extension');
select is(pg_temp.repack_preview()->'source'->>'batch_quantity_available','3','canonical availability is shown');
select is(pg_temp.repack_preview()->'source'->>'source_quantity_available','3','exact custody source availability is shown');
select ok((pg_temp.repack_preview()->'source'->>'quality_event_id') is not null,'original quality decision linked');
select is(pg_temp.repack_preview()->'source'->>'balance_version','1','balance version included for later stale check');
select is(pg_temp.repack_preview()->>'output_item_count',pg_temp.repack_preview()->>'input_item_count','contents conservation explicit');
select ok((select sum((part->>'package_count')::bigint*(part->>'units_per_pack')::integer)
 from jsonb_array_elements(pg_temp.repack_preview(source,packages,target)->'outputs') part)=size::bigint*packages,
 'SQL conservation: '||packages||' packages of '||size||' to '||target)
 from (values('SINGLE',1),('SIX',6),('TEN',10),('TWELVE',12)) source(source,size)
 cross join generate_series(1,3) packages cross join unnest(array[1,6,10,12]) target
 where size<>target and size*packages>=target;
reset role;
select is((select jsonb_agg(to_jsonb(b) order by id) from public.batches b),(select batches from repack_before),'repeated preview changes no batch or version');
select is((select jsonb_agg(to_jsonb(b) order by id) from public.fulfillment_stock_balances b),(select balances from repack_before),'preview changes no balance or version');
select is((select count(*) from public.fulfillment_stock_ledger),(select ledger from repack_before),'preview writes no ledger');
select is((select count(*) from public.fulfillment_access_request_receipts),(select requests from repack_before),'preview creates no success request receipt');
select is((select count(*) from app_private.fulfillment_package_quality_events),(select quality_events from repack_before),'preview creates no new quality approval');
select is((select count(*)::integer from public.order_inventory_reservations),0,'preview does not reserve stock');
select is((select count(*)::integer from public.product_variants where public_visible),0,'preview publishes nothing');
select is((select count(*)::integer from app_private.organization_pricing_settings),0,'preview approves no prices');
set local role authenticated;
select throws_ok($$select pg_temp.repack_preview('TEN',0)$$,'22023','fulfillment_repack_input_invalid','zero packages rejected');
select throws_ok($$select pg_temp.repack_preview('TEN',-1)$$,'22023','fulfillment_repack_input_invalid','negative packages rejected');
select throws_ok($$select pg_temp.repack_preview('TEN',null)$$,'22023','fulfillment_repack_input_invalid','null packages rejected');
select throws_ok($$select pg_temp.repack_preview('TEN',1,8)$$,'22023','fulfillment_repack_input_invalid','unsupported pack size rejected');
select throws_ok($$select pg_temp.repack_preview('TEN',1,null)$$,'22023','fulfillment_repack_input_invalid','null pack size rejected');
select throws_ok($$select pg_temp.repack_preview('TEN',1,6,0)$$,'22023','fulfillment_repack_input_invalid','zero output quantity rejected');
select throws_ok($$select pg_temp.repack_preview('TEN',1,6,-1)$$,'22023','fulfillment_repack_input_invalid','negative output quantity rejected');
select throws_ok($$select pg_temp.repack_preview('TEN',4)$$,'23514','fulfillment_repack_insufficient_source','cannot exceed exact available packages');
select throws_ok($$select pg_temp.repack_preview('TEN',1,12)$$,'23514','fulfillment_repack_contents_invalid','ten contents cannot produce twelve');
select throws_ok($$select pg_temp.repack_preview('TEN',1,6,2)$$,'23514','fulfillment_repack_contents_invalid','explicit output cannot create contents');
select throws_ok($$select pg_temp.repack_preview('TEN',1,1,9)$$,'23514','fulfillment_repack_contents_invalid','single breakdown must account for every item');
select throws_ok($$select pg_temp.repack_preview('TEN',1,10)$$,'23514','fulfillment_repack_unchanged_pack','no-op pack relabel rejected');
select throws_ok($$select pg_temp.repack_preview('LARGE',2147483647,6)$$,'22023','fulfillment_repack_too_large','integer-sized conversion limit rejects content overflow');
select throws_ok($$select pg_temp.repack_preview('QUARANTINE')$$,'23514','fulfillment_repack_source_unavailable','quarantine cannot supply repacking');
select throws_ok($$select pg_temp.repack_preview('UNKNOWN')$$,'23514','fulfillment_repack_source_unavailable','unknown expiry not silently accepted');
select throws_ok($$select pg_temp.repack_preview('EXPIRED')$$,'23514','fulfillment_repack_source_unavailable','expired stock not silently accepted');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select pg_temp.repack_preview()$$,'42501','fulfillment_quality_manager_required','receiving authority is not repacking manager authority');
select set_config('request.jwt.claims','{"sub":"df100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($$select public.preview_fulfillment_package_repack('df200000-0000-4000-8000-000000000001',null,'df500000-0000-4000-8000-000000000002',(select (data->>'batch_id')::uuid from repack_refs where key='TEN'),1,6)$$,'42501','fulfillment_receiving_location_required','wrong location assignment denied');
select throws_ok($$select public.preview_fulfillment_package_repack('df200000-0000-4000-8000-000000000001','df800000-0000-4000-8000-000000000001','df500000-0000-4000-8000-000000000001',(select (data->>'batch_id')::uuid from repack_refs where key='TEN'),1,6)$$,'23514','fulfillment_stock_scope_invalid','wrong custody denied');
reset role;
-- Metadata corruption is synthetic privileged setup, never a supported app action.
update public.batches set status='held' where id=(select (data->>'batch_id')::uuid from repack_refs where key='TEN');
set local role authenticated;
select throws_ok($$select pg_temp.repack_preview()$$,'23514','fulfillment_repack_source_unavailable','held source cannot be repacked');
reset role;
update public.batches set status='recalled' where id=(select (data->>'batch_id')::uuid from repack_refs where key='TEN');
set local role authenticated;
select throws_ok($$select pg_temp.repack_preview()$$,'23514','fulfillment_repack_source_unavailable','recall cannot be bypassed by repacking');
reset role;
update public.batches set status='available' where id=(select (data->>'batch_id')::uuid from repack_refs where key='TEN');
update public.batches set status='available' where id=(select (data->>'batch_id')::uuid from repack_refs where key='QUARANTINE');
set local role authenticated;
select throws_ok($$select pg_temp.repack_preview('QUARANTINE')$$,'23514','fulfillment_repack_quality_release_required','available label alone is not original quality evidence');
reset role;
update public.batches set status='quarantined' where id=(select (data->>'batch_id')::uuid from repack_refs where key='QUARANTINE');
update public.fulfillment_stock_balances set quantity_on_hand=0 where batch_id=(select (data->>'batch_id')::uuid from repack_refs where key='TEN');
set local role authenticated;
select throws_ok($$select pg_temp.repack_preview()$$,'23514','fulfillment_repack_insufficient_source','global availability is not proof of exact source stock');
reset role;
update public.fulfillment_stock_balances set quantity_on_hand=3 where batch_id=(select (data->>'batch_id')::uuid from repack_refs where key='TEN');
update public.product_variants set status='archived' where id='df700000-0000-4000-8000-000000000006';
set local role authenticated;
select throws_ok($$select pg_temp.repack_preview()$$,'23514','fulfillment_repack_target_pack_required','missing or archived target pack not silently created');
reset role;
update public.product_variants set status='hidden' where id='df700000-0000-4000-8000-000000000006';
update public.product_variants set status='archived' where id='df700000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.repack_preview()$$,'23514','fulfillment_repack_single_pack_required','leftover singles require existing usable SKU');
select lives_ok($$select pg_temp.repack_preview('SIX',2,12)$$,'no singles SKU required when there are no leftovers');
reset role;
update public.product_variants set status='hidden' where id='df700000-0000-4000-8000-000000000001';
update public.products set status='archived' where id='df600000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.repack_preview()$$,'23514','fulfillment_repack_pack_unavailable','archived product cannot supply a plan');
reset role;
update public.products set status='draft' where id='df600000-0000-4000-8000-000000000001';
insert into public.orders(id,tenant_id,order_number,status,payment_status)
 values('dfa00000-0000-4000-8000-000000000001','df200000-0000-4000-8000-000000000001','REPACK-RESERVED','awaiting_payment','pending');
insert into public.order_items(id,tenant_id,order_id,product_id,variant_id,batch_id,product_name,sku,quantity,unit_price_cents,total_cents)
 values('dfb00000-0000-4000-8000-000000000001','df200000-0000-4000-8000-000000000001','dfa00000-0000-4000-8000-000000000001',
 'df600000-0000-4000-8000-000000000001','df700000-0000-4000-8000-000000000010',(select (data->>'batch_id')::uuid from repack_refs where key='RESERVED'),'Synthetic reserved','REPACK-K10',1,100,100);
insert into public.order_inventory_reservations(tenant_id,order_id,order_item_id,batch_id,quantity,status,expires_at)
 values('df200000-0000-4000-8000-000000000001','dfa00000-0000-4000-8000-000000000001','dfb00000-0000-4000-8000-000000000001',
 (select (data->>'batch_id')::uuid from repack_refs where key='RESERVED'),1,'reserved',now()-interval '1 day');
set local role authenticated;
select throws_ok($$select pg_temp.repack_preview('RESERVED')$$,'23514','fulfillment_repack_reserved_source','expired but unreleased reservation still blocks this conservative scope');
reset role;
update public.order_inventory_reservations set status='allocated' where order_id='dfa00000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.repack_preview('RESERVED')$$,'23514','fulfillment_repack_reserved_source','allocated reservation blocks repacking');
reset role;
update public.order_inventory_reservations set status='released' where order_id='dfa00000-0000-4000-8000-000000000001';
set local role authenticated;
select lives_ok($$select pg_temp.repack_preview('RESERVED')$$,'historical released reservation does not block eligible available stock');
reset role;
update public.fulfillment_locations set status='held' where id='df500000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.repack_preview()$$,'23514','fulfillment_location_unavailable','held location blocks preview');
reset role;
update public.fulfillment_locations set status='active' where id='df500000-0000-4000-8000-000000000001';
update auth.users set banned_until=now()+interval '1 day' where id='df100000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select pg_temp.repack_preview()$$,'42501','fulfillment_access_denied','banned manager cannot inspect repacking stock');
reset role;
update auth.users set banned_until=null where id='df100000-0000-4000-8000-000000000001';
rollback;
