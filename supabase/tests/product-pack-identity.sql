-- Synthetic records, disposable local databases only. No hosted target.
begin;
set local search_path=public;
set local request.jwt.claim.role='authenticated';
select ok(not has_function_privilege('anon','public.create_fulfillment_product_draft(uuid,jsonb,uuid)','EXECUTE'),'anonymous cannot create product drafts');
select ok(not has_function_privilege('service_role','public.create_fulfillment_product_draft(uuid,jsonb,uuid)','EXECUTE'),'service cannot impersonate a catalog operator');
select ok(not has_function_privilege('anon','public.read_fulfillment_product_setup(uuid,integer)','EXECUTE'),'anonymous cannot enumerate draft products');
select ok(not has_function_privilege('service_role','public.read_fulfillment_product_setup(uuid,integer)','EXECUTE'),'service cannot enumerate operator setup');
select ok(not has_function_privilege('authenticated','app_private.require_fulfillment_catalog_writer(uuid)','EXECUTE'),'catalog guard stays private');
select ok(not has_table_privilege('authenticated','app_private.fulfillment_variant_packs','SELECT,INSERT,UPDATE,DELETE'),'pack identities cannot be read or forged directly');
select ok(not has_table_privilege('service_role','app_private.fulfillment_product_families','INSERT,UPDATE,DELETE'),'service cannot bootstrap product families');
select ok(not has_table_privilege('authenticated','app_private.fulfillment_product_events','INSERT,UPDATE,DELETE'),'operators cannot forge or rewrite product events');
insert into auth.users(id,email,email_confirmed_at) values
 ('dc100000-0000-4000-8000-000000000001','pack-owner@example.test',now()),
 ('dc100000-0000-4000-8000-000000000002','pack-viewer@example.test',now()),
 ('dc100000-0000-4000-8000-000000000003','pack-platform@example.test',now());
insert into public.profiles(id,email) select id,email from auth.users where id::text like 'dc100000-%';
insert into public.tenants(id,name,slug,support_email) values
 ('dc200000-0000-4000-8000-000000000001','Pack test business','pack-test','pack-owner@example.test'),
 ('dc200000-0000-4000-8000-000000000002','Other pack business','pack-other','pack-other@example.test');
insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values
 ('dc200000-0000-4000-8000-000000000001','dc100000-0000-4000-8000-000000000001','owner','active','tenant'),
 ('dc200000-0000-4000-8000-000000000001','dc100000-0000-4000-8000-000000000002','admin','active','tenant');
insert into app_private.installation_administrators(user_id,approval_reference,status)
 values('dc100000-0000-4000-8000-000000000003','synthetic pack test only','active');
insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by)
 values('dc200000-0000-4000-8000-000000000001','dc100000-0000-4000-8000-000000000001');
insert into public.fulfillment_client_members(client_tenant_id,user_id,role,status,created_by) values
 ('dc200000-0000-4000-8000-000000000001','dc100000-0000-4000-8000-000000000001','client_owner','active','dc100000-0000-4000-8000-000000000001'),
 ('dc200000-0000-4000-8000-000000000001','dc100000-0000-4000-8000-000000000002','viewer','active','dc100000-0000-4000-8000-000000000001');
insert into public.products(id,tenant_id,name,slug,classification)
 values('dc300000-0000-4000-8000-000000000001','dc200000-0000-4000-8000-000000000001','Existing untyped product','existing-pack-product','cosmetic');
insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents)
 values('dc400000-0000-4000-8000-000000000001','dc200000-0000-4000-8000-000000000001','dc300000-0000-4000-8000-000000000001','COLLIDE-K6','Existing item',555);
create temporary table pack_input(data jsonb);
insert into pack_input values('{"name":"Synthetic product","slug":"synthetic-pack-product","family_code":" TEST-PRODUCT ","classification":"cosmetic","requires_age_gate":true,"compliance_summary":"Review before publishing","packs":[{"units_per_pack":10,"price_cents":900},{"units_per_pack":1,"price_cents":100},{"units_per_pack":12,"price_cents":1000},{"units_per_pack":6,"price_cents":550}]}');
create temporary table pack_refs(key text primary key,data jsonb not null);
grant select on pack_input to authenticated;
grant select,insert on pack_refs to authenticated;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"dc100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data from pack_input),gen_random_uuid())$$,'42501','fulfillment_client_catalog_required','business admin with viewer fulfillment capability cannot create products');
select set_config('request.jwt.claims','{"sub":"dc100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data from pack_input),gen_random_uuid())$$,'42501','bulk_seller_access_denied','platform authority alone does not grant business catalog ownership');
select set_config('request.jwt.claims','{"sub":"dc100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select throws_ok($$select public.read_fulfillment_product_setup('dc200000-0000-4000-8000-000000000002')$$,'42501','bulk_seller_access_denied','seller cannot enumerate another business');
select throws_ok($$select public.read_fulfillment_product_setup('dc200000-0000-4000-8000-000000000001',0)$$,'22023','fulfillment_product_page_invalid','setup rejects unbounded pagination');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',null,gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','null product input rejected');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data-'classification' from pack_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','classification cannot be silently defaulted');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data||'{"status":"active"}' from pack_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','draft endpoint rejects publication flags');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data||'{"requires_age_gate":"false"}' from pack_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','text cannot override an explicit boolean gate');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data||'{"packs":[]}' from pack_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','at least one explicit pack size required');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data||'{"packs":[{"units_per_pack":5,"price_cents":100}]}' from pack_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','unsupported pack size rejected');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data||'{"packs":[{"units_per_pack":6,"price_cents":100},{"units_per_pack":6,"price_cents":100}]}' from pack_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','duplicate pack identities rejected');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data||'{"packs":[{"units_per_pack":6,"price_cents":1.5}]}' from pack_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','fractional cents rejected');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data||'{"packs":[{"units_per_pack":6,"price_cents":2147483648}]}' from pack_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','oversized prices rejected');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data||'{"packs":[{"units_per_pack":6,"price_cents":"100"}]}' from pack_input),gen_random_uuid())$$,'22023','fulfillment_product_input_invalid','string prices cannot be coerced');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data from pack_input),null)$$,'22023','fulfillment_request_invalid','request key is mandatory');
insert into pack_refs values('created',public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data from pack_input),'dc500000-0000-4000-8000-000000000001'));
select is((select data->>'status' from pack_refs where key='created'),'draft','creation returns draft rather than sellable inventory');
select is((select jsonb_array_length(data->'variants') from pack_refs where key='created'),4,'all four selected pack definitions are created');
select is(public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data from pack_input),'dc500000-0000-4000-8000-000000000001')->>'product_id',(select data->>'product_id' from pack_refs where key='created'),'retry returns the original product');
select is(public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data from pack_input),'dc500000-0000-4000-8000-000000000001')->>'replayed','true','retry is explicitly identified');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data||'{"name":"Changed"}' from pack_input),'dc500000-0000-4000-8000-000000000001')$$,'23505','fulfillment_request_conflict','same request cannot carry a different product');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data from pack_input),gen_random_uuid())$$,'23505','fulfillment_product_family_exists','duplicate family is not silently attached or overwritten');
select is(public.read_fulfillment_product_setup('dc200000-0000-4000-8000-000000000001')->>'unclassified_product_count','1','existing product remains explicitly unclassified');
select is(public.read_fulfillment_product_setup('dc200000-0000-4000-8000-000000000001')->'products'->0->>'family_code','TEST-PRODUCT','setup returns normalized family identifier');
select is(public.read_fulfillment_product_setup('dc200000-0000-4000-8000-000000000001',2)->'products','[]'::jsonb,'setup pagination is bounded');
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data||'{"slug":"collision-product","family_code":"COLLIDE","packs":[{"units_per_pack":1,"price_cents":100},{"units_per_pack":6,"price_cents":550}]}' from pack_input),gen_random_uuid())$$,'23505',null,'collision with an existing SKU aborts the whole draft');
reset role;
select is((select count(*)::integer from app_private.fulfillment_product_families),1,'failed collision leaves no partial family');
select is((select count(*)::integer from public.products where slug='collision-product'),0,'failed collision leaves no partial product');
select is((select count(*)::integer from public.product_variants where sku='COLLIDE-S1'),0,'failed second variant rolls back the first variant');
select is((select array_agg(sku order by units_per_pack) from app_private.fulfillment_variant_packs),array['TEST-PRODUCT-S1','TEST-PRODUCT-K6','TEST-PRODUCT-K10','TEST-PRODUCT-K12'],'pack SKUs match the application contract');
select is((select count(*)::integer from public.products where status='draft' and not public_visible and requires_age_gate),1,'product preserves age-gate choice and remains unpublished');
select is((select count(*)::integer from public.product_variants where id in(select variant_id from app_private.fulfillment_variant_packs) and status='hidden' and not public_visible),4,'all new variants remain hidden');
select is((select price_cents from public.product_variants where sku='TEST-PRODUCT-K6'),550,'explicit pack price stored without assumed unit multiplication');
select is((select count(*)::integer from app_private.fulfillment_product_events),1,'retry appends no second product event');
select is((select actor_user_id from app_private.fulfillment_product_events),'dc100000-0000-4000-8000-000000000001'::uuid,'event records the actual authenticated operator');
select is((select count(*)::integer from app_private.organization_pricing_settings),0,'draft creation grants no pricing approval');
select is((select count(*)::integer from public.batches),0,'draft creation does not fabricate stock');
select is((select count(*)::integer from public.fulfillment_stock_ledger),0,'draft creation makes no stock adjustment');
select throws_ok($$update app_private.fulfillment_variant_packs set units_per_pack=12 where units_per_pack=10$$,'42501','fulfillment_immutable_record','pack size cannot be relabeled over existing identity');
select throws_ok($$delete from app_private.fulfillment_product_events$$,'42501','fulfillment_immutable_record','product events are immutable');
select throws_ok($$update public.product_variants set sku='RENAMED' where sku='TEST-PRODUCT-K6'$$,'42501','fulfillment_pack_identity_immutable','registered scanner identity cannot change');
select throws_ok($$update public.products set tenant_id='dc200000-0000-4000-8000-000000000002' where id=(select product_id from app_private.fulfillment_product_families)$$,'42501','fulfillment_pack_identity_immutable','registered product cannot silently change ownership');
select lives_ok($$update public.product_variants set name='Reviewed display name' where sku='TEST-PRODUCT-K6'$$,'display-name edit does not change pack meaning');
select lives_ok($$update public.product_variants set sku='LEGACY-REVIEWED' where sku='COLLIDE-K6'$$,'unregistered legacy variants are not reinterpreted by the new guard');
update auth.users set banned_until=now()+interval '1 day' where id='dc100000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select public.read_fulfillment_product_setup('dc200000-0000-4000-8000-000000000001')$$,'42501','fulfillment_access_denied','stale JWT does not survive operator ban');
reset role;
update auth.users set banned_until=null where id='dc100000-0000-4000-8000-000000000001';
update public.fulfillment_client_entitlements set status='suspended';
set local role authenticated;
select throws_ok($$select public.create_fulfillment_product_draft('dc200000-0000-4000-8000-000000000001',(select data from pack_input),'dc500000-0000-4000-8000-000000000001')$$,'42501','fulfillment_client_catalog_required','revocation is rechecked even before a successful retry');
reset role;
rollback;
