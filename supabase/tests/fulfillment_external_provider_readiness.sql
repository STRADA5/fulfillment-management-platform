-- Synthetic Suite source regression; installation admin fixture adapted.
begin;

set local search_path=public;
select no_plan();

insert into auth.users(id,email,email_confirmed_at) values
 ('fe100000-0000-4000-8000-000000000001','platform-readiness@example.test',now()),
 ('fe100000-0000-4000-8000-000000000002','provider-a@example.test',now()),
 ('fe100000-0000-4000-8000-000000000003','provider-b@example.test',now());
insert into public.profiles(id,email) select id,email from auth.users where id::text like 'fe100000-%';
insert into public.tenants(id,name,slug,support_email,plan_key,subscription_status) values
 ('fe200000-0000-4000-8000-000000000001','External Provider A','external-provider-a','a@example.test','launch','trialing'),
 ('fe200000-0000-4000-8000-000000000002','External Provider B','external-provider-b','b@example.test','launch','trialing');
-- Explicit synthetic pricing approval; no production/bootstrap seed.
insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) select id,case when slug='strada-vitality' then 'organization_tier' else 'standard' end,(select id from auth.users order by id limit 1),'synthetic-test-only' from public.tenants on conflict do nothing;

insert into app_private.installation_administrators(user_id,approval_reference,status) values('fe100000-0000-4000-8000-000000000001','owner','active');
insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status,created_by) values
 ('fe300000-0000-4000-8000-000000000001','fe200000-0000-4000-8000-000000000001','external','active','fe100000-0000-4000-8000-000000000001'),
 ('fe300000-0000-4000-8000-000000000002','fe200000-0000-4000-8000-000000000002','external','active','fe100000-0000-4000-8000-000000000001');
insert into public.fulfillment_provider_members(provider_id,user_id,role,status,created_by) values
 ('fe300000-0000-4000-8000-000000000001','fe100000-0000-4000-8000-000000000002','provider_manager','active','fe100000-0000-4000-8000-000000000001'),
 ('fe300000-0000-4000-8000-000000000002','fe100000-0000-4000-8000-000000000003','provider_manager','active','fe100000-0000-4000-8000-000000000001');

select ok(not has_table_privilege('authenticated','public.fulfillment_provider_software_entitlements','SELECT,INSERT,UPDATE,DELETE'),'commercial entitlement rows are private');
select ok(not has_function_privilege('authenticated','public.complete_fulfillment_provider_export(uuid,text,text,jsonb,timestamptz)','EXECUTE'),'browser cannot claim export completion');

set local role authenticated;select set_config('request.jwt.claims','{"sub":"fe100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select lives_ok($$select public.configure_fulfillment_provider_profile('fe300000-0000-4000-8000-000000000001','Provider A','support-a@example.test',null,'#112233',null,'fe400000-0000-4000-8000-000000000001')$$,'provider manager configures only its branding');
select throws_ok($$select public.configure_fulfillment_provider_profile('fe300000-0000-4000-8000-000000000002','Provider B','support-b@example.test',null,'#112233',null,'fe400000-0000-4000-8000-000000000002')$$,'42501','fulfillment_provider_profile_manage_required','provider A cannot configure provider B');
select lives_ok($$select public.open_fulfillment_provider_support_case('fe300000-0000-4000-8000-000000000001',null,'other','Pilot support','Provider A isolated case','fe400000-0000-4000-8000-000000000003')$$,'provider support case remains provider-scoped');
select lives_ok($$select public.request_fulfillment_provider_export('fe300000-0000-4000-8000-000000000001','complete_portable','jsonl','fe400000-0000-4000-8000-000000000004')$$,'provider manager requests portable export without direct table access');
select throws_ok($$select public.read_fulfillment_provider_readiness('fe300000-0000-4000-8000-000000000002')$$,'42501','fulfillment_provider_readiness_access_required','provider A cannot read provider B readiness');
reset role;

set local role authenticated;select set_config('request.jwt.claims','{"sub":"fe100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select lives_ok($$select public.review_fulfillment_provider_readiness('fe300000-0000-4000-8000-000000000001','pilot_ready','verified','passed','{"identity":"verified","operations":"passed","offboarding_runbook":"recorded"}',true,null,'fe400000-0000-4000-8000-000000000005')$$,'platform records verified readiness evidence');
select lives_ok($$select public.set_fulfillment_provider_software_entitlement('fe300000-0000-4000-8000-000000000001','active',null,'fe400000-0000-4000-8000-000000000006')$$,'platform activates a fulfillment-only manual entitlement');
select lives_ok($$select public.record_fulfillment_provider_recovery_event('fe300000-0000-4000-8000-000000000001','restore_rehearsal','passed','{"snapshot":"synthetic","restored":"verified"}','fe400000-0000-4000-8000-000000000007')$$,'platform records recovery rehearsal evidence');
reset role;

select is((select billing_mode from public.fulfillment_provider_software_entitlements where provider_id='fe300000-0000-4000-8000-000000000001'),'manual','provider software plan is manual only');
select is((select automatic_billing_enabled from public.fulfillment_provider_software_entitlements where provider_id='fe300000-0000-4000-8000-000000000001'),false,'automatic subscription billing stays disabled');
select is((select count(*)::integer from public.tenant_members where tenant_id in('fe200000-0000-4000-8000-000000000001','fe200000-0000-4000-8000-000000000002')),0,'provider readiness creates no Suite seats');
select ok(to_regclass('public.platform_billing_events') is null,'Suite billing tables deliberately absent');
select is((select count(*)::integer from public.fulfillment_provider_support_cases where provider_id='fe300000-0000-4000-8000-000000000002'),0,'support data does not leak into unrelated provider');
select * from finish();
rollback;
