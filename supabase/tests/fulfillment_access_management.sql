-- Synthetic Suite source regression; installation admin fixture adapted.
begin;

set local search_path=public;
select no_plan();

insert into auth.users(id,email,email_confirmed_at) values
  ('fb100000-0000-4000-8000-000000000001','platform@example.test',now()),
  ('fb100000-0000-4000-8000-000000000002','provider@example.test',now()),
  ('fb100000-0000-4000-8000-000000000003','owner@example.test',now()),
  ('fb100000-0000-4000-8000-000000000004','manager@example.test',now()),
  ('fb100000-0000-4000-8000-000000000005','viewer@example.test',now()),
  ('fb100000-0000-4000-8000-000000000006','outsider@example.test',now());
insert into public.profiles(id,email)
select id,email from auth.users where id::text like 'fb100000-%';
insert into public.tenants(id,name,slug,support_email,plan_key,subscription_status) values
  ('fb200000-0000-4000-8000-000000000001','Provider','management-provider','provider@example.test','launch','trialing'),
  ('fb200000-0000-4000-8000-000000000002','Client','management-client','client@example.test','launch','trialing');
-- Explicit synthetic pricing approval; no production/bootstrap seed.
insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) select id,case when slug='strada-vitality' then 'organization_tier' else 'standard' end,(select id from auth.users order by id limit 1),'synthetic-test-only' from public.tenants on conflict do nothing;

insert into app_private.installation_administrators(user_id,approval_reference,status)
values ('fb100000-0000-4000-8000-000000000001','owner','active');
insert into public.tenant_members(tenant_id,user_id,role,status,access_origin)
values ('fb200000-0000-4000-8000-000000000002','fb100000-0000-4000-8000-000000000003','owner','active','tenant');

select ok(not has_function_privilege('anon','public.invite_fulfillment_staff_v2(text,uuid,uuid,text,text,uuid)','EXECUTE'), 'anonymous cannot create durable fulfillment invitations');
select ok(not has_function_privilege('service_role','public.list_fulfillment_admin_overview()','EXECUTE'), 'service role cannot impersonate platform fulfillment administration');
select ok(not has_function_privilege('authenticated','app_private.is_fulfillment_client_manager(uuid,uuid)','EXECUTE'), 'client management guard remains private');
select ok(not has_function_privilege('authenticated','public.is_fulfillment_invitation_email_eligible(uuid)','EXECUTE'), 'invitation delivery eligibility is not exposed to signed-in users');

create temporary table refs(key text primary key, id uuid not null);
grant select,insert,update,delete on refs to authenticated;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into refs values ('provider',(public.register_fulfillment_provider(
  'fb200000-0000-4000-8000-000000000001','external',array['fulfillment','wholesale'],
  'fb300000-0000-4000-8000-000000000001')->>'provider_id')::uuid);
insert into refs values ('provider-invite',(public.invite_fulfillment_staff_v2(
  'provider',(select id from refs where key='provider'),null,'provider@example.test','provider_manager',
  'fb300000-0000-4000-8000-000000000002')->>'invitation_id')::uuid);
reset role;

select is(
  (select round(extract(epoch from (expires_at-created_at))/86400)::integer
    from public.fulfillment_staff_invitations where id=(select id from refs where key='provider-invite')),
  30,
  'v2 invitations expire in exactly thirty days'
);
select is((select email_event_id from public.fulfillment_staff_invitations where id=(select id from refs where key='provider-invite')),null::uuid,'independent invitations require manual delivery and enqueue no Suite emails');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_pending_invitations()),1,'confirmed invitee sees their pending invitation');
select lives_ok(format(
  $$select public.accept_fulfillment_staff_invitation(%L::uuid,1,'fb300000-0000-4000-8000-000000000003')$$,
  (select id from refs where key='provider-invite')
),'provider invitation can be accepted from the signed-in inbox');
insert into refs values ('relationship',(public.request_fulfillment_client_relationship(
  (select id from refs where key='provider'),'fb200000-0000-4000-8000-000000000002',array['fulfillment','wholesale'],
  'fb300000-0000-4000-8000-000000000004')->>'relationship_id')::uuid);
reset role;
select ok(not public.is_fulfillment_invitation_email_eligible(
  (select email_event_id from public.fulfillment_staff_invitations where id=(select id from refs where key='provider-invite'))
), 'accepted invitation is no longer eligible for delivery');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000006","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_pending_invitations()),0,'another identity cannot enumerate invitations');
select is(jsonb_array_length(public.list_fulfillment_pending_relationships()),0,'unrelated identity cannot enumerate relationship requests');
select throws_ok(
  $$select public.read_fulfillment_access_management(null,'fb200000-0000-4000-8000-000000000002')$$,
  '42501','fulfillment_client_staff_manager_required','unrelated identity cannot read client staff management data'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_pending_relationships()),1,'direct owner sees the pending provider relationship');
select lives_ok(format(
  $$select public.accept_fulfillment_client_relationship(%L::uuid,1,'fb300000-0000-4000-8000-000000000005')$$,
  (select id from refs where key='relationship')
),'direct business owner accepts relationship');
insert into refs values ('manager-invite',(public.invite_fulfillment_staff_v2(
  'client',null,'fb200000-0000-4000-8000-000000000002','manager@example.test','client_manager',
  'fb300000-0000-4000-8000-000000000006')->>'invitation_id')::uuid);
insert into refs values ('viewer-invite',(public.invite_fulfillment_staff_v2(
  'client',null,'fb200000-0000-4000-8000-000000000002','viewer@example.test','viewer',
  'fb300000-0000-4000-8000-000000000007')->>'invitation_id')::uuid);
select is(jsonb_array_length(public.read_fulfillment_access_management(null,'fb200000-0000-4000-8000-000000000002')->'invitations'),2,'client owner can inspect scoped invitation delivery status');
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.accept_fulfillment_staff_invitation(%L::uuid,1,'fb300000-0000-4000-8000-000000000008')$$,
  (select id from refs where key='manager-invite')
),'target manager accepts invitation');
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000005","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.accept_fulfillment_staff_invitation(%L::uuid,1,'fb300000-0000-4000-8000-000000000009')$$,
  (select id from refs where key='viewer-invite')
),'viewer accepts invitation');
select throws_ok(
  $$select public.read_fulfillment_access_management(null,'fb200000-0000-4000-8000-000000000002')$$,
  '42501','fulfillment_client_staff_manager_required','viewer fulfillment access does not grant staff management'
);
reset role;

insert into refs select 'owner-member',id from public.fulfillment_client_members
where client_tenant_id='fb200000-0000-4000-8000-000000000002' and user_id='fb100000-0000-4000-8000-000000000003';
insert into refs select 'manager-member',id from public.fulfillment_client_members
where client_tenant_id='fb200000-0000-4000-8000-000000000002' and user_id='fb100000-0000-4000-8000-000000000004';

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.transfer_fulfillment_client_ownership('fb200000-0000-4000-8000-000000000002',%L::uuid,1,1,'fb300000-0000-4000-8000-000000000010')$$,
  (select id from refs where key='manager-member')
),'client owner atomically transfers ownership to an active manager');
reset role;
select is((select role from public.fulfillment_client_members where id=(select id from refs where key='owner-member')),'client_manager','previous owner is retained as a manager');
select is((select role from public.fulfillment_client_members where id=(select id from refs where key='manager-member')),'client_owner','target becomes the active owner');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_admin_overview()->'providers'),1,'platform admin overview lists provider accounts');
select lives_ok(format(
  $$select public.set_fulfillment_provider_status(%L::uuid,'suspended',1,'fb300000-0000-4000-8000-000000000011')$$,
  (select id from refs where key='provider')
),'platform admin suspends provider operations');
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_access_contexts()->'providers'),0,'suspension immediately freezes provider staff work');
select is(jsonb_array_length(public.list_fulfillment_access_contexts()->'clients'),0,'suspended provider staff cannot retain client relationship visibility');
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_access_contexts()->'clients'),0,'latest Suite context hides suspended provider relationships');
reset role;
select is((select count(*)::integer from public.fulfillment_client_members where user_id='fb100000-0000-4000-8000-000000000004' and status='active'),1,'provider suspension preserves client membership records');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fb100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select lives_ok(format(
  $$select public.set_fulfillment_provider_status(%L::uuid,'active',2,'fb300000-0000-4000-8000-000000000012')$$,
  (select id from refs where key='provider')
),'platform admin restores provider operations');
select lives_ok(format(
  $$select public.revoke_fulfillment_client_relationship(%L::uuid,2,'fb300000-0000-4000-8000-000000000013')$$,
  (select id from refs where key='relationship')
),'relationship can be revoked without deleting its history');
insert into refs values ('replacement-relationship',(public.request_fulfillment_client_relationship(
  (select id from refs where key='provider'),'fb200000-0000-4000-8000-000000000002',array['fulfillment'],
  'fb300000-0000-4000-8000-000000000014')->>'relationship_id')::uuid);
reset role;
select isnt((select id from refs where key='replacement-relationship'),(select id from refs where key='relationship'),'re-onboarding creates a fresh auditable relationship record');
select is((select status from public.fulfillment_client_relationships where id=(select id from refs where key='replacement-relationship')),'pending_client_acceptance','fresh re-onboarding requires client owner acceptance again');
select is((select count(*)::integer from public.tenant_members where tenant_id='fb200000-0000-4000-8000-000000000002'),1,'management lifecycle does not change Suite seats');
select ok(to_regclass('public.tenant_platform_addons') is null,'Suite billing tables deliberately absent');

select * from finish();
rollback;
