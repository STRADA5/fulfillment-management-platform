-- Synthetic source fixture adapted to standalone installation administrators.
begin;

set local search_path = public;
select no_plan();

insert into auth.users(id,email,email_confirmed_at) values
  ('fa100000-0000-4000-8000-000000000001','platform@example.test',now()),
  ('fa100000-0000-4000-8000-000000000002','provider-manager@example.test',now()),
  ('fa100000-0000-4000-8000-000000000003','client-owner@example.test',now()),
  ('fa100000-0000-4000-8000-000000000004','other-owner@example.test',now()),
  ('fa100000-0000-4000-8000-000000000005','client-manager@example.test',now()),
  ('fa100000-0000-4000-8000-000000000006','salesperson@example.test',now()),
  ('fa100000-0000-4000-8000-000000000007','outsider@example.test',now());
insert into public.profiles(id,email)
select id,email from auth.users where id::text like 'fa100000-%';

insert into public.tenants(id,name,slug,support_email,plan_key,subscription_status) values
  ('fa200000-0000-4000-8000-000000000001','Provider One','provider-one','p1@example.test','launch','trialing'),
  ('fa200000-0000-4000-8000-000000000002','Provider Two','provider-two','p2@example.test','launch','trialing'),
  ('fa200000-0000-4000-8000-000000000003','Client One','client-one','c1@example.test','launch','trialing'),
  ('fa200000-0000-4000-8000-000000000004','Client Two','client-two','c2@example.test','launch','trialing');
-- Explicit synthetic pricing approval; no production/bootstrap seed.
insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) select id,case when slug='strada-vitality' then 'organization_tier' else 'standard' end,(select id from auth.users order by id limit 1),'synthetic-test-only' from public.tenants on conflict do nothing;

insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values
  ('fa200000-0000-4000-8000-000000000003','fa100000-0000-4000-8000-000000000003','owner','active','tenant'),
  ('fa200000-0000-4000-8000-000000000004','fa100000-0000-4000-8000-000000000004','owner','active','tenant');
insert into app_private.installation_administrators(user_id,status,approval_reference) values ('fa100000-0000-4000-8000-000000000001','active','synthetic-test-only');

select ok((select relrowsecurity from pg_class where oid = 'public.fulfillment_provider_accounts'::regclass), 'provider accounts have RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.fulfillment_client_relationships'::regclass), 'client relationships have RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.fulfillment_client_members'::regclass), 'client product memberships have RLS');
select ok(not has_table_privilege('authenticated','public.fulfillment_provider_accounts','SELECT,INSERT,UPDATE,DELETE'), 'authenticated users have no direct provider-table access');
select ok(not has_table_privilege('service_role','public.fulfillment_client_members','SELECT,INSERT,UPDATE,DELETE'), 'service role has no direct client-membership bypass');
select ok(not has_function_privilege('anon','public.register_fulfillment_provider(uuid,text,text[],uuid)','EXECUTE'), 'anonymous provider registration is unavailable');
select ok(not has_function_privilege('service_role','public.list_fulfillment_access_contexts()','EXECUTE'), 'service role cannot impersonate a fulfillment actor');
select ok(not has_function_privilege('authenticated','app_private.fulfillment_role_capabilities(text)','EXECUTE'), 'capability mapping remains private');

create temporary table test_refs(key text primary key, id uuid not null);
grant select, insert, update, delete on test_refs to authenticated;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into test_refs values ('provider1', (public.register_fulfillment_provider(
  'fa200000-0000-4000-8000-000000000001','external',array['fulfillment','wholesale'],
  'fa300000-0000-4000-8000-000000000001'
)->>'provider_id')::uuid);
insert into test_refs values ('provider2', (public.register_fulfillment_provider(
  'fa200000-0000-4000-8000-000000000002','external',array['fulfillment'],
  'fa300000-0000-4000-8000-000000000002'
)->>'provider_id')::uuid);
select is(
  (public.register_fulfillment_provider('fa200000-0000-4000-8000-000000000001','external',array['fulfillment','wholesale'],'fa300000-0000-4000-8000-000000000001')->>'provider_id')::uuid,
  (select id from test_refs where key='provider1'),
  'provider registration is idempotent for the same actor, request, and payload'
);
reset role;
select is((select count(*)::integer from public.fulfillment_provider_members),0, 'platform registration does not silently create provider staff');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_access_contexts()->'providers'),2, 'platform admin has global provider administration access');
select ok((public.list_fulfillment_access_contexts()->'platform_capabilities') ? 'platform.fulfillment.admin', 'platform context exposes explicit fulfillment admin capability');
select throws_ok(
  $$select public.register_fulfillment_provider('fa200000-0000-4000-8000-000000000001','external',array['fulfillment'],'fa300000-0000-4000-8000-000000000001')$$,
  '23505','fulfillment_request_conflict','idempotency keys cannot be reused with a changed payload'
);

insert into test_refs values ('provider-invite', (public.invite_fulfillment_staff(
  'provider',(select id from test_refs where key='provider1'),null,'provider-manager@example.test','provider_manager',
  now()+interval '7 days','fa300000-0000-4000-8000-000000000003'
)->>'invitation_id')::uuid);
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.accept_fulfillment_staff_invitation(%L::uuid,1,'fa300000-0000-4000-8000-000000000004')$$,
  (select id from test_refs where key='provider-invite')
), 'invited verified identity can accept provider-manager access');
select is(jsonb_array_length(public.list_fulfillment_access_contexts()->'providers'),1, 'provider manager sees only the assigned provider');
select ok((public.list_fulfillment_access_contexts()->'providers'->0->'capabilities') ? 'provider.relationships.manage', 'provider-manager capability is explicit');

insert into test_refs values ('relationship1', (public.request_fulfillment_client_relationship(
  (select id from test_refs where key='provider1'),'fa200000-0000-4000-8000-000000000003',array['fulfillment','wholesale'],
  'fa300000-0000-4000-8000-000000000005'
)->>'relationship_id')::uuid);
insert into test_refs values ('relationship3', (public.request_fulfillment_client_relationship(
  (select id from test_refs where key='provider1'),'fa200000-0000-4000-8000-000000000004',array['wholesale'],
  'fa300000-0000-4000-8000-000000000006'
)->>'relationship_id')::uuid);
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into test_refs values ('relationship2', (public.request_fulfillment_client_relationship(
  (select id from test_refs where key='provider2'),'fa200000-0000-4000-8000-000000000003',array['fulfillment'],
  'fa300000-0000-4000-8000-000000000007'
)->>'relationship_id')::uuid);
reset role;
select is((select count(*)::integer from public.fulfillment_client_relationships where client_tenant_id='fa200000-0000-4000-8000-000000000003'),2, 'a client can have multiple provider relationships');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select throws_ok(format(
  $$select public.accept_fulfillment_client_relationship(%L::uuid,1,'fa300000-0000-4000-8000-000000000008')$$,
  (select id from test_refs where key='relationship1')
), '42501','fulfillment_client_owner_required','an owner of another business cannot accept the relationship');
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.accept_fulfillment_client_relationship(%L::uuid,1,'fa300000-0000-4000-8000-000000000009')$$,
  (select id from test_refs where key='relationship1')
), 'direct existing business owner accepts the first relationship');
select lives_ok(format(
  $$select public.accept_fulfillment_client_relationship(%L::uuid,1,'fa300000-0000-4000-8000-000000000010')$$,
  (select id from test_refs where key='relationship2')
), 'the same business owner accepts a second provider relationship');
reset role;
select is((select included_active_staff::integer from public.fulfillment_client_entitlements where client_tenant_id='fa200000-0000-4000-8000-000000000003'),25, 'pilot entitlement is exactly 25 active client staff');
select is((select count(*)::integer from public.fulfillment_client_members where client_tenant_id='fa200000-0000-4000-8000-000000000003'),1, 'accepting multiple providers creates one product-scoped owner membership');
select is((select count(*)::integer from public.tenant_members where tenant_id='fa200000-0000-4000-8000-000000000003'),1, 'fulfillment acceptance does not add Suite memberships or seats');
select ok(to_regclass('public.tenant_platform_billing') is null,'Suite billing tables deliberately absent');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_access_contexts()->'clients'),2, 'client member sees each active provider relationship');
select ok((public.list_fulfillment_access_contexts()->'clients'->0->'capabilities') ? 'client.staff.manage', 'client owner capabilities are product-scoped');
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.accept_fulfillment_client_relationship(%L::uuid,1,'fa300000-0000-4000-8000-000000000011')$$,
  (select id from test_refs where key='relationship3')
), 'purchasing-only client owner can accept a wholesale relationship');
reset role;
select is((select count(*)::integer from public.fulfillment_client_entitlements where client_tenant_id='fa200000-0000-4000-8000-000000000004'),0, 'wholesale-only relationship does not create fulfillment staff entitlement');
select is((select count(*)::integer from public.fulfillment_client_members where client_tenant_id='fa200000-0000-4000-8000-000000000004'),0, 'wholesale-only relationship does not create POS or staff access');

insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled)
values ('fa200000-0000-4000-8000-000000000001','provider-one-bulk','Provider One Bulk',true);
insert into public.customers(id,tenant_id,email,status) values
  ('fa400000-0000-4000-8000-000000000001','fa200000-0000-4000-8000-000000000001','buyer@example.test','active');
insert into public.customer_addresses(id,tenant_id,customer_id,kind,name,line1,city,region,postal_code,country) values
  ('fa500000-0000-4000-8000-000000000001','fa200000-0000-4000-8000-000000000001','fa400000-0000-4000-8000-000000000001','shipping','Client One','1 Test St','Austin','TX','78701','US');
insert into public.bulk_buyer_accounts(id,tenant_id,customer_id,address_id,name,active) values
  ('fa600000-0000-4000-8000-000000000001','fa200000-0000-4000-8000-000000000001','fa400000-0000-4000-8000-000000000001','fa500000-0000-4000-8000-000000000001','Client One Purchasing',true);

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.link_fulfillment_purchasing_account(%L::uuid,'fa600000-0000-4000-8000-000000000001','fa300000-0000-4000-8000-000000000012')$$,
  (select id from test_refs where key='relationship1')
), 'provider manager links the explicit provider-owned purchasing account');
reset role;
select is((select client_tenant_id from public.fulfillment_client_purchasing_links),'fa200000-0000-4000-8000-000000000003'::uuid, 'purchasing account link identifies the client workspace explicitly');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
insert into test_refs values ('manager-invite', (public.invite_fulfillment_staff(
  'client',null,'fa200000-0000-4000-8000-000000000003','client-manager@example.test','client_manager',
  now()+interval '7 days','fa300000-0000-4000-8000-000000000013'
)->>'invitation_id')::uuid);
insert into test_refs values ('sales-invite', (public.invite_fulfillment_staff(
  'client',null,'fa200000-0000-4000-8000-000000000003','salesperson@example.test','salesperson',
  now()+interval '7 days','fa300000-0000-4000-8000-000000000014'
)->>'invitation_id')::uuid);
reset role;
select is((select count(*)::integer from public.fulfillment_client_members where client_tenant_id='fa200000-0000-4000-8000-000000000003'),1, 'pending invitations do not consume the active staff allowance');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.accept_fulfillment_staff_invitation(%L::uuid,1,'fa300000-0000-4000-8000-000000000015')$$,
  (select id from test_refs where key='manager-invite')
), 'client manager invitation can be accepted');
select throws_ok(
  $$select public.invite_fulfillment_staff('client',null,'fa200000-0000-4000-8000-000000000003','outsider@example.test','client_owner',now()+interval '7 days','fa300000-0000-4000-8000-000000000016')$$,
  '42501','fulfillment_client_staff_manager_required','client manager cannot invite an owner'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000006","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.accept_fulfillment_staff_invitation(%L::uuid,1,'fa300000-0000-4000-8000-000000000017')$$,
  (select id from test_refs where key='sales-invite')
), 'salesperson invitation can be accepted');
select ok((public.list_fulfillment_access_contexts()->'clients'->0->'capabilities') ? 'client.sales.read_own', 'salesperson receives own-sales rather than broad merchant access');
select ok(not ((public.list_fulfillment_access_contexts()->'clients'->0->'capabilities') ? 'client.pricing.manage'), 'salesperson does not inherit pricing permission');
reset role;

create temporary table generated_staff(sequence integer primary key, id uuid not null, email text not null);
insert into generated_staff
select sequence, gen_random_uuid(), 'generated-' || sequence || '@example.test' from generate_series(1,30) sequence;
insert into auth.users(id,email,email_confirmed_at) select id,email,now() from generated_staff;
insert into public.fulfillment_client_members(client_tenant_id,user_id,role,status,created_by)
select 'fa200000-0000-4000-8000-000000000003',id,'viewer','active','fa100000-0000-4000-8000-000000000003'
from generated_staff where sequence <= 22;
select is((select count(*)::integer from public.fulfillment_client_members where client_tenant_id='fa200000-0000-4000-8000-000000000003' and status='active'),25, 'all active client roles including owner count toward 25');
select throws_ok(
  $$insert into public.fulfillment_client_members(client_tenant_id,user_id,role,status,created_by)
    select 'fa200000-0000-4000-8000-000000000003',id,'viewer','active','fa100000-0000-4000-8000-000000000003'
    from generated_staff where sequence=23$$,
  '23514','fulfillment_staff_limit_exceeded','the twenty-sixth active client membership is rejected'
);
insert into public.fulfillment_provider_members(provider_id,user_id,role,status,created_by)
select (select id from test_refs where key='provider1'),id,'warehouse_staff','active','fa100000-0000-4000-8000-000000000001'
from generated_staff;
select is((select count(*)::integer from public.fulfillment_provider_members where provider_id=(select id from test_refs where key='provider1')),31, 'provider staff are tracked separately and do not consume client allowance');
insert into test_refs select 'manager-member',id from public.fulfillment_client_members where user_id='fa100000-0000-4000-8000-000000000005';
insert into test_refs select 'owner-member',id from public.fulfillment_client_members where user_id='fa100000-0000-4000-8000-000000000003';

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.set_fulfillment_staff_status(%L::uuid,'client','disabled',1,'fa300000-0000-4000-8000-000000000018')$$,
  (select id from test_refs where key='manager-member')
), 'client owner can revoke a client manager immediately');
select lives_ok(format(
  $$select public.set_fulfillment_staff_status(%L::uuid,'client','active',2,'fa300000-0000-4000-8000-000000000019')$$,
  (select id from test_refs where key='manager-member')
), 'a disabled client member can be reactivated when capacity is available');
select throws_ok(format(
  $$select public.set_fulfillment_staff_status(%L::uuid,'client','disabled',2,'fa300000-0000-4000-8000-000000000020')$$,
  (select id from test_refs where key='owner-member')
), '23514','fulfillment_owner_self_revoke_denied','last active owner cannot revoke their own access through a stale session');

insert into test_refs values ('revoke-invite', (public.invite_fulfillment_staff(
  'client',null,'fa200000-0000-4000-8000-000000000003','outsider@example.test','viewer',
  now()+interval '7 days','fa300000-0000-4000-8000-000000000021'
)->>'invitation_id')::uuid);
select lives_ok(format(
  $$select public.revoke_fulfillment_staff_invitation(%L::uuid,1,'fa300000-0000-4000-8000-000000000022')$$,
  (select id from test_refs where key='revoke-invite')
), 'client owner can revoke a pending product invitation');
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_access_contexts()->'clients'),2, 'reactivated client manager regains only client fulfillment contexts');
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.revoke_fulfillment_client_relationship(%L::uuid,2,'fa300000-0000-4000-8000-000000000023')$$,
  (select id from test_refs where key='relationship2')
), 'platform admin can revoke one provider relationship');
reset role;
select is((select status from public.fulfillment_client_entitlements where client_tenant_id='fa200000-0000-4000-8000-000000000003'),'active', 'another active fulfillment provider keeps the client entitlement active');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.revoke_fulfillment_client_relationship(%L::uuid,2,'fa300000-0000-4000-8000-000000000024')$$,
  (select id from test_refs where key='relationship1')
), 'platform admin can revoke the final fulfillment relationship');
reset role;
select is((select status from public.fulfillment_client_entitlements where client_tenant_id='fa200000-0000-4000-8000-000000000003'),'disabled', 'final relationship revocation disables client fulfillment entitlement');
select is((select count(*)::integer from public.fulfillment_access_audit where client_tenant_id='fa200000-0000-4000-8000-000000000003' and action='client_relationship_revoked'),2, 'relationship revocations are audited');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fa100000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_access_contexts()->'clients'),0, 'revoked relationships remove access immediately even with an existing membership row');
reset role;

select is((select count(*)::integer from public.tenant_members where tenant_id in ('fa200000-0000-4000-8000-000000000003','fa200000-0000-4000-8000-000000000004')),2, 'fulfillment lifecycle never changes Suite tenant memberships');
select ok(to_regclass('public.tenant_platform_addons') is null,'Suite billing tables deliberately absent');

select * from finish();
rollback;
