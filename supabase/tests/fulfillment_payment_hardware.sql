-- Synthetic Suite source regression; installation admin fixture adapted.
begin;

set local search_path=public;
select no_plan();

insert into auth.users(id,email,email_confirmed_at) values
 ('fb100000-0000-4000-8000-000000000001','hardware-manager@example.test',now()),
 ('fb100000-0000-4000-8000-000000000002','hardware-operator@example.test',now());
insert into public.profiles(id,email) select id,email from auth.users where id::text like 'fb100000-%';
insert into public.tenants(id,name,slug,support_email,plan_key,subscription_status,sales_tax_enabled,sales_tax_rate_millionths) values('fb200000-0000-4000-8000-000000000001','Hardware Client','hardware-client','hardware-manager@example.test','launch','trialing',true,100000);
-- Explicit synthetic pricing approval; no production/bootstrap seed.
insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) select id,case when slug='strada-vitality' then 'organization_tier' else 'standard' end,(select id from auth.users order by id limit 1),'synthetic-test-only' from public.tenants on conflict do nothing;

insert into public.products(id,tenant_id,name,slug,classification,status,public_visible) values('fb300000-0000-4000-8000-000000000001','fb200000-0000-4000-8000-000000000001','Reader item','reader-item','supplement','active',false);
insert into public.product_variants(id,tenant_id,product_id,sku,name,price_cents,status) values('fb400000-0000-4000-8000-000000000001','fb200000-0000-4000-8000-000000000001','fb300000-0000-4000-8000-000000000001','READER-SKU','Default',1000,'active');
insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available) values('fb500000-0000-4000-8000-000000000001','fb200000-0000-4000-8000-000000000001','fb300000-0000-4000-8000-000000000001','fb400000-0000-4000-8000-000000000001','READER-LOT','available',3,3);
insert into public.fulfillment_client_entitlements(client_tenant_id,status,activated_by) values('fb200000-0000-4000-8000-000000000001','active','fb100000-0000-4000-8000-000000000001');
insert into public.fulfillment_client_members(id,client_tenant_id,user_id,role,status,created_by) values
 ('fb600000-0000-4000-8000-000000000001','fb200000-0000-4000-8000-000000000001','fb100000-0000-4000-8000-000000000001','client_manager','active','fb100000-0000-4000-8000-000000000001'),
 ('fb600000-0000-4000-8000-000000000002','fb200000-0000-4000-8000-000000000001','fb100000-0000-4000-8000-000000000002','pos_employee','active','fb100000-0000-4000-8000-000000000001');
insert into public.payment_providers(id,tenant_id,provider_type,status,display_name,config_public,is_default,onboarding_status,health_status,environment,external_account_id,external_location_id) values('fb700000-0000-4000-8000-000000000001','fb200000-0000-4000-8000-000000000001','square','active','Client Square','{}',true,'connected','healthy','test','merchant-hardware','square-location');
create temporary table hardware_refs(key text primary key,id uuid not null);grant select,insert,update,delete on hardware_refs to authenticated,service_role;

select ok(not has_table_privilege('authenticated','public.pos_reader_registrations','SELECT,INSERT,UPDATE,DELETE'),'reader registrations are private');
select ok(not has_function_privilege('authenticated','public.activate_pos_reader_registration(uuid,uuid,uuid,uuid,uuid,text,text,uuid,jsonb)','EXECUTE'),'browser cannot claim provider reader evidence');
select ok(not has_function_privilege('authenticated','public.reconcile_pos_hardware_attempt(uuid,text,timestamptz,text,jsonb)','EXECUTE'),'browser cannot claim terminal payment evidence');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into hardware_refs values('location',(public.create_fulfillment_location('client',null,'fb200000-0000-4000-8000-000000000001','store','HARDWARE','Hardware Store','America/Chicago','{"name":"Hardware Store","line1":"1 Main","city":"Reno","region":"NV","postal_code":"89501","country_code":"US"}','fb800000-0000-4000-8000-000000000001')->>'location_id')::uuid);
select lives_ok(format($$select public.initialize_fulfillment_batch_stock('fb200000-0000-4000-8000-000000000001',null,%L::uuid,'fb500000-0000-4000-8000-000000000001','fb800000-0000-4000-8000-000000000002')$$,(select id from hardware_refs where key='location')),'manager initializes reader stock');
select lives_ok($$select public.configure_pos_tax_coverage('fb200000-0000-4000-8000-000000000001','NV','active',null,'fb800000-0000-4000-8000-000000000003')$$,'manager configures approved coverage');
insert into hardware_refs values('register',(public.create_pos_register('fb200000-0000-4000-8000-000000000001',(select id from hardware_refs where key='location'),'HARDWARE','Hardware register',false,'fb800000-0000-4000-8000-000000000004')->>'register_id')::uuid);
select lives_ok(format($$select public.assign_pos_register(%L::uuid,'fb600000-0000-4000-8000-000000000002','operator','active',null,'fb800000-0000-4000-8000-000000000005')$$,(select id from hardware_refs where key='register')),'operator receives the bound register');
insert into hardware_refs values('capability',(public.configure_pos_hardware_capability('fb200000-0000-4000-8000-000000000001','fb700000-0000-4000-8000-000000000001','square_terminal','enabled',null,'fb800000-0000-4000-8000-000000000006')->>'capability_id')::uuid);
select throws_ok($$select public.configure_pos_hardware_capability('fb200000-0000-4000-8000-000000000001','fb700000-0000-4000-8000-000000000001','square_tap_to_pay','enabled',null,'fb800000-0000-4000-8000-000000000007')$$,'42501','pos_tap_to_pay_release_required','native Tap to Pay cannot be enabled without release approval');
select throws_ok($$select public.configure_pos_hardware_capability('fb200000-0000-4000-8000-000000000001','fb700000-0000-4000-8000-000000000001','stripe_internet_reader','enabled',null,'fb800000-0000-4000-8000-000000000008')$$,'23514','pos_hardware_provider_mismatch','reader capability must match the tenant provider');
reset role;

set local role service_role;select set_config('request.jwt.claim.role','service_role',true);
insert into hardware_refs values('reader',(public.activate_pos_reader_registration('fb200000-0000-4000-8000-000000000001','fb700000-0000-4000-8000-000000000001',(select id from hardware_refs where key='capability'),(select id from hardware_refs where key='location'),(select id from hardware_refs where key='register'),'sandbox-terminal-device','square_terminal','fb100000-0000-4000-8000-000000000001','{"provider":"square","verified":true}')->>'reader_registration_id')::uuid);
reset role;

set local role authenticated;select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
insert into hardware_refs values('quote-1',(public.pos_quote_v1('fb200000-0000-4000-8000-000000000001',(select id from hardware_refs where key='register'),(select id from hardware_refs where key='location'),'local_handover','US','NV','[{"variant_id":"fb400000-0000-4000-8000-000000000001","batch_id":"fb500000-0000-4000-8000-000000000001","quantity":1}]',0,'fb800000-0000-4000-8000-000000000009')->>'quote_id')::uuid);
insert into hardware_refs values('attempt-1',(public.begin_pos_hardware_sale((select id from hardware_refs where key='quote-1'),1,(select id from hardware_refs where key='reader'),'fb800000-0000-4000-8000-000000000010')->>'attempt_id')::uuid);
insert into hardware_refs values('quote-2',(public.pos_quote_v1('fb200000-0000-4000-8000-000000000001',(select id from hardware_refs where key='register'),(select id from hardware_refs where key='location'),'local_handover','US','NV','[{"variant_id":"fb400000-0000-4000-8000-000000000001","batch_id":"fb500000-0000-4000-8000-000000000001","quantity":1}]',0,'fb800000-0000-4000-8000-000000000011')->>'quote_id')::uuid);
select throws_ok(format($$select public.begin_pos_hardware_sale(%L::uuid,1,%L::uuid,'fb800000-0000-4000-8000-000000000012')$$,(select id from hardware_refs where key='quote-2'),(select id from hardware_refs where key='reader')),'23505',null,'one unresolved attempt blocks another tender on the reader');
reset role;

set local role service_role;select set_config('request.jwt.claim.role','service_role',true);
select lives_ok(format($$select public.attach_pos_hardware_checkout(%L::uuid,'sandbox-checkout-1','{"provider":"square","status":"PENDING"}')$$,(select id from hardware_refs where key='attempt-1')),'trusted server attaches the exact provider checkout');
select lives_ok(format($$select public.reconcile_pos_hardware_attempt(%L::uuid,'sandbox-event-uncertain',now(),'uncertain','{"source":"timeout","verified":true}')$$,(select id from hardware_refs where key='attempt-1')),'timeout locks the attempt as uncertain');
select lives_ok(format($$select public.reconcile_pos_hardware_attempt(%L::uuid,'sandbox-event-paid',now(),'succeeded','{"source":"provider_retrieval","verified":true,"payment_id":"sandbox-payment"}')$$,(select id from hardware_refs where key='attempt-1')),'later provider evidence settles the same attempt');
select lives_ok(format($$select public.reconcile_pos_hardware_attempt(%L::uuid,'sandbox-event-paid',now(),'succeeded','{"source":"provider_retrieval","verified":true,"payment_id":"sandbox-payment"}')$$,(select id from hardware_refs where key='attempt-1')),'duplicate provider event is idempotent');
reset role;

select is((select status from public.pos_hardware_payment_attempts where id=(select id from hardware_refs where key='attempt-1')),'succeeded','hardware attempt has one provider-evidenced terminal state');
select is((select payment_status from public.orders where id=(select order_id from public.pos_sales where id=(select sale_id from public.pos_hardware_payment_attempts where id=(select id from hardware_refs where key='attempt-1')))),'paid','canonical order becomes paid only from provider evidence');
select is((select quantity_available from public.batches where id='fb500000-0000-4000-8000-000000000001'),2,'hardware sale reserves final stock once');
select is((select count(*)::integer from public.tenant_members where tenant_id='fb200000-0000-4000-8000-000000000001'),0,'hardware access creates no Suite seat');
select * from finish();
rollback;
