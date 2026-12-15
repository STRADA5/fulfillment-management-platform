-- Fictional records only, temporary native/embedded local databases. No hosted target.
begin;
set local search_path=public;
set local request.jwt.claim.role='authenticated';
select ok((select relrowsecurity from pg_class where oid='app_private.fulfillment_product_specifications'::regclass),'specification records enforce RLS');
select ok(not has_table_privilege('authenticated','app_private.fulfillment_product_specifications','SELECT,INSERT,UPDATE,DELETE'),'actor cannot read or forge source records directly');
select ok(not has_table_privilege('service_role','app_private.fulfillment_product_specifications','SELECT,INSERT,UPDATE,DELETE'),'service has no private specification table shortcut');
select ok(not has_function_privilege('authenticated','app_private.valid_fulfillment_product_specification(jsonb)','EXECUTE'),'specification helper stays private');
select ok(not has_function_privilege('anon','public.read_fulfillment_product_setup(uuid,integer)','EXECUTE'),'anonymous setup read remains denied');
insert into auth.users(id,email,email_confirmed_at) values
 ('fd100000-0000-4000-8000-000000000001','spec-owner@example.invalid',now()),
 ('fd100000-0000-4000-8000-000000000002','spec-viewer@example.invalid',now());
insert into public.profiles(id,email) select id,email from auth.users where id::text like 'fd100000-%';
insert into public.tenants(id,name,slug,support_email) values
 ('fd200000-0000-4000-8000-000000000001','Fictional specification business','fictional-spec-business','spec@example.invalid'),
 ('fd200000-0000-4000-8000-000000000002','Other specification business','other-spec-business','other@example.invalid');
insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values
 ('fd200000-0000-4000-8000-000000000001','fd100000-0000-4000-8000-000000000001','owner','active','tenant'),
 ('fd200000-0000-4000-8000-000000000001','fd100000-0000-4000-8000-000000000002','admin','active','tenant');
insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by)
 values('fd200000-0000-4000-8000-000000000001','fd100000-0000-4000-8000-000000000001');
insert into public.fulfillment_client_members(client_tenant_id,user_id,role,status,created_by) values
 ('fd200000-0000-4000-8000-000000000001','fd100000-0000-4000-8000-000000000001','client_owner','active','fd100000-0000-4000-8000-000000000001'),
 ('fd200000-0000-4000-8000-000000000001','fd100000-0000-4000-8000-000000000002','viewer','active','fd100000-0000-4000-8000-000000000001');
create temporary table spec_input(data jsonb);
insert into spec_input values(jsonb_build_object('name','Fictional source product','slug','fictional-source-product','family_code','FICTIONAL-SPEC',
 'classification','cosmetic','requires_age_gate',false,'compliance_summary','Separate fictional review notes',
 'packs','[{"units_per_pack":1,"inventory_only":true},{"units_per_pack":6,"price_cents":613}]'::jsonb,
 'specification',jsonb_build_object('text',repeat('Fictional formulation, exact strength and supplied physical package. ',5)||E'\n<b>Plain text only</b>\tFinal component retained.',
  'source_reference','Fictional worksheet row 7')));
create temporary table spec_refs(key text primary key,data jsonb not null);
grant select on spec_input to authenticated;
grant select,insert on spec_refs to authenticated;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data from spec_input),gen_random_uuid())$$,'42501','fulfillment_client_catalog_required','full specification grants no catalog capability');
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($$select public.read_fulfillment_product_setup('fd200000-0000-4000-8000-000000000002')$$,'42501','bulk_seller_access_denied','full specification cannot enumerate another business');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data||'{"specification":null}' from spec_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','null specification is not omitted data');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data||'{"specification":{"source_reference":"orphan"}}' from spec_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','source reference cannot replace specification text');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data||'{"specification":{"text":42}}' from spec_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','specification numbers are not coerced');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data||jsonb_build_object('specification',jsonb_build_object('text',E' \n\t\r ')) from spec_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','whitespace-only specification is rejected');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data||jsonb_build_object('specification',jsonb_build_object('text','Two'||chr(1)||'components')) from spec_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','nonformatting controls are rejected');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data||jsonb_build_object('specification',jsonb_build_object('text',repeat('X',4001))) from spec_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','specification is bounded without truncation');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data||'{"specification":{"text":"Valid text","approved":true}}' from spec_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','browser cannot attach approval flags');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data||'{"specification":{"text":"Valid text","source_reference":null}}' from spec_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','null reference is rejected');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data||'{"specification":{"text":"Valid text","source_reference":" padded "}}' from spec_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','reference is canonical without silent trim');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data||jsonb_build_object('name',repeat('X',121)) from spec_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','full specification does not bypass concise-name limit');
insert into spec_refs values('created',public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data from spec_input),'fd500000-0000-4000-8000-000000000001'));
select is((select data->'specification' from spec_refs where key='created'),(select data->'specification' from spec_input),'result preserves complete source text and reference');
select is(public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data from spec_input),'fd500000-0000-4000-8000-000000000001')->'specification',(select data->'specification' from spec_input),'same-key replay preserves original complete source');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data||'{"specification":{"text":"Changed formulation"}}' from spec_input),'fd500000-0000-4000-8000-000000000001')$$,'23505','fulfillment_request_conflict','changed specification cannot reuse original request');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data-'specification' from spec_input),'fd500000-0000-4000-8000-000000000001')$$,'23505','fulfillment_request_conflict','specification cannot be stripped on retry');
select is(public.read_fulfillment_product_setup('fd200000-0000-4000-8000-000000000001')->'products'->0->'specification',(select data->'specification' from spec_input),'authorized setup list returns original plain text');
select is(public.read_fulfillment_product_setup('fd200000-0000-4000-8000-000000000001',2)->'products','[]'::jsonb,'source records do not escape existing pagination');
insert into spec_refs values('legacy',public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select (data-'specification')||'{"family_code":"FICTIONAL-LEGACY","slug":"fictional-legacy"}' from spec_input),gen_random_uuid()));
select ok(not((select data from spec_refs where key='legacy')?'specification'),'legacy request/result shape remains without a fabricated specification');
reset role;
select is((select count(*)::integer from app_private.fulfillment_product_specifications),1,'replay and legacy call create no duplicate or invented source record');
select is((select specification from app_private.fulfillment_product_specifications),(select data->'specification' from spec_input),'stored text exactly matches source without trimming or rendering');
select is((select actor_user_id from app_private.fulfillment_product_specifications),'fd100000-0000-4000-8000-000000000001'::uuid,'source record identifies real authenticated operator');
select is((select details->'input'->'specification' from app_private.fulfillment_product_events where request_id='fd500000-0000-4000-8000-000000000001'),(select data->'specification' from spec_input),'immutable creation event binds full input');
select is((select details->'result'->'specification' from app_private.fulfillment_product_events where request_id='fd500000-0000-4000-8000-000000000001'),(select data->'specification' from spec_input),'immutable creation event binds full result');
select is((select count(*)::integer from public.batches),0,'specification cannot create counted stock');
select is((select count(*)::integer from public.fulfillment_stock_ledger),0,'specification makes no inventory adjustment');
select is((select count(*)::integer from app_private.organization_pricing_settings),0,'source reference is not pricing approval');
select is((select count(*)::integer from public.products where status='active' or public_visible),0,'source specification does not publish products');
select throws_ok($$update app_private.fulfillment_product_specifications set specification='{"text":"Replacement text"}'$$,'42501','fulfillment_immutable_record','source records cannot be rewritten');
select throws_ok($$delete from app_private.fulfillment_product_specifications$$,'42501','fulfillment_immutable_record','source records cannot be deleted');
-- Force a late failure after the source insert; all source/product/pack/receipt
-- work must roll back together, not leave a successful-looking source record.
create function pg_temp.reject_spec_event() returns trigger language plpgsql as $fn$begin if new.details->'input'->>'family_code'='FICTIONAL-FAIL' then raise exception 'synthetic_late_spec_failure';end if;return new;end $fn$;
create trigger synthetic_reject_spec_event before insert on app_private.fulfillment_product_events for each row execute function pg_temp.reject_spec_event();
set local role authenticated;
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data||'{"family_code":"FICTIONAL-FAIL","slug":"fictional-fail"}' from spec_input),'fd500000-0000-4000-8000-000000000099')$$,'P0001','synthetic_late_spec_failure','late audit failure rolls back full draft');
reset role;
select is((select count(*)::integer from public.products where slug='fictional-fail'),0,'late failure leaves no product');
select is((select count(*)::integer from public.product_variants where sku like 'FICTIONAL-FAIL-%'),0,'late failure leaves no SKU');
select is((select count(*)::integer from app_private.fulfillment_product_specifications where request_id='fd500000-0000-4000-8000-000000000099'),0,'late failure leaves no source record');
update public.fulfillment_client_entitlements set status='suspended' where client_tenant_id='fd200000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select public.read_fulfillment_product_setup('fd200000-0000-4000-8000-000000000001')$$,'42501','fulfillment_client_catalog_required','revoked capability cannot read full specifications');
select throws_ok($$select public.create_fulfillment_product_draft('fd200000-0000-4000-8000-000000000001',(select data from spec_input),'fd500000-0000-4000-8000-000000000001')$$,'42501','fulfillment_client_catalog_required','historical retry rechecks current capability');
reset role;
rollback;
