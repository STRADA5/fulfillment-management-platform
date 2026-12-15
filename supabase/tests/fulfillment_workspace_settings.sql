-- Synthetic Suite source regression; installation admin fixture adapted.
begin;

set local search_path=public;
select plan(41);

insert into auth.users(id,email,email_confirmed_at) values
  ('fd100000-0000-4000-8000-000000000001','workspace-platform@example.test',now()),
  ('fd100000-0000-4000-8000-000000000002','workspace-provider@example.test',now()),
  ('fd100000-0000-4000-8000-000000000003','workspace-owner@example.test',now()),
  ('fd100000-0000-4000-8000-000000000004','workspace-outsider@example.test',now());
insert into public.profiles(id,email)
select id,email from auth.users where id::text like 'fd100000-%';

insert into public.tenants(id,name,slug,support_email,plan_key,subscription_status) values
  ('fd200000-0000-4000-8000-000000000001','Strada Fulfillment','strada-fulfillment-test','provider@example.test','launch','trialing'),
  ('fd200000-0000-4000-8000-000000000002','Battleborn Labs','battleborn-test','client@example.test','launch','trialing'),
  ('fd200000-0000-4000-8000-000000000003','Unrelated Suite Tenant','unrelated-test','other@example.test','launch','trialing');
-- Explicit synthetic pricing approval; no production/bootstrap seed.
insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference) select id,case when slug='strada-vitality' then 'organization_tier' else 'standard' end,(select id from auth.users order by id limit 1),'synthetic-test-only' from public.tenants on conflict do nothing;

insert into app_private.installation_administrators(user_id,approval_reference,status) values
  ('fd100000-0000-4000-8000-000000000001','owner','active');
insert into public.tenant_members(tenant_id,user_id,role,status,access_origin) values
  ('fd200000-0000-4000-8000-000000000002','fd100000-0000-4000-8000-000000000003','owner','active','tenant'),
  ('fd200000-0000-4000-8000-000000000003','fd100000-0000-4000-8000-000000000004','owner','active','tenant');

insert into public.fulfillment_provider_accounts(id,operator_tenant_id,account_kind,status,created_by) values
  ('fd300000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000001','internal','active','fd100000-0000-4000-8000-000000000001');
insert into public.fulfillment_provider_services(provider_id,service_key,status) values
  ('fd300000-0000-4000-8000-000000000001','fulfillment','enabled');
insert into public.fulfillment_client_relationships(id,provider_id,client_tenant_id,status,requested_by,accepted_by,accepted_at) values
  ('fd400000-0000-4000-8000-000000000001','fd300000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000002','active','fd100000-0000-4000-8000-000000000002','fd100000-0000-4000-8000-000000000003',now());
insert into public.fulfillment_client_services(relationship_id,service_key,status) values
  ('fd400000-0000-4000-8000-000000000001','fulfillment','enabled');
insert into public.fulfillment_client_entitlements(client_tenant_id,status,activated_by) values
  ('fd200000-0000-4000-8000-000000000002','active','fd100000-0000-4000-8000-000000000003');
insert into public.fulfillment_provider_members(provider_id,user_id,role,status,created_by) values
  ('fd300000-0000-4000-8000-000000000001','fd100000-0000-4000-8000-000000000002','warehouse_staff','active','fd100000-0000-4000-8000-000000000001');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_workspaces()),1,'platform admin sees active client without duplicate membership');
select is(public.list_fulfillment_workspaces()->0->>'access','platform','platform role takes precedence over staff labels');
select is(jsonb_array_length(public.list_fulfillment_access_contexts()->'providers'),1,'platform admin receives provider context');
select is(jsonb_array_length(public.list_fulfillment_access_contexts()->'clients'),1,'platform admin receives client context');
select ok((public.list_fulfillment_access_contexts()->'platform_capabilities') ? 'platform.fulfillment.admin','platform onboarding administration remains explicit');
select ok(((public.list_fulfillment_access_contexts()->'platform_capabilities') ? 'fulfillment.work'),'platform admin has operational capabilities');
create temporary table workspace_refs(key text primary key,id uuid);
insert into workspace_refs values('location',(public.create_fulfillment_location('client',null,'fd200000-0000-4000-8000-000000000002','store','ADMIN-1','Admin store','America/Chicago','{"name":"Admin store","line1":"10 Test St","city":"Reno","region":"NV","postal_code":"89501","country_code":"US"}','fd800000-0000-4000-8000-000000000001')->>'location_id')::uuid);
insert into workspace_refs values('register',(public.create_pos_register('fd200000-0000-4000-8000-000000000002',(select id from workspace_refs where key='location'),'ADMIN-1','Admin register',true,'fd800000-0000-4000-8000-000000000002')->>'register_id')::uuid);
select lives_ok(format($$select public.open_pos_register_session(%L::uuid,0,'fd800000-0000-4000-8000-000000000003')$$,(select id from workspace_refs where key='register')),'platform opens register without a second membership');
reset role;
select ok(app_private.can_work_fulfillment_location('fd100000-0000-4000-8000-000000000001',(select id from workspace_refs where key='location'),array['manager']),'platform can manage an active client location');
select ok(not app_private.can_operate_pos_register('fd100000-0000-4000-8000-000000000004',(select id from workspace_refs where key='register')),'ordinary outsider cannot operate the register');
update public.pos_registers set status='disabled' where id=(select id from workspace_refs where key='register');
select ok(not app_private.can_operate_pos_register('fd100000-0000-4000-8000-000000000001',(select id from workspace_refs where key='register')),'disabled register remains unavailable to platform');
update public.fulfillment_locations set status='held' where id=(select id from workspace_refs where key='location');
select ok(not app_private.can_work_fulfillment_location('fd100000-0000-4000-8000-000000000001',(select id from workspace_refs where key='location'),array['manager']),'disabled location remains unavailable to platform');
set local role authenticated;
select is(public.read_fulfillment_workspace_profile('fd200000-0000-4000-8000-000000000002')->>'name','Battleborn Labs','profile reads selected client, not provider');
select is(public.read_fulfillment_workspace_profile('fd200000-0000-4000-8000-000000000002')->>'can_manage','true','platform can manage client profile');
select throws_ok($$select public.read_fulfillment_workspace_profile('fd200000-0000-4000-8000-000000000003')$$,'42501','fulfillment_access_denied','unrelated merchant is not silently a fulfillment workspace');
select is(public.update_fulfillment_workspace_profile('fd200000-0000-4000-8000-000000000002','Updated client','updated@example.test',(public.read_fulfillment_workspace_profile('fd200000-0000-4000-8000-000000000002')->>'updated_at')::timestamptz)->>'name','Updated client','platform saves exact workspace without staff membership');
select throws_ok($$select public.update_fulfillment_workspace_profile('fd200000-0000-4000-8000-000000000002','Stale','stale@example.test','2020-01-01'::timestamptz)$$,'40001','fulfillment_workspace_profile_changed','stale updates are rejected');
select throws_ok($$select public.update_fulfillment_workspace_profile('fd200000-0000-4000-8000-000000000002','Bad','invalid',now())$$,'22023','fulfillment_workspace_profile_invalid','invalid email rejected server-side');
reset role;
select is((select name from public.tenants where id='fd200000-0000-4000-8000-000000000001'),'Strada Fulfillment','saving client does not rename fulfillment company');
select is((select count(*)::integer from public.audit_logs where tenant_id='fd200000-0000-4000-8000-000000000002' and action='Store profile updated'),1,'profile mutation is audited on correct tenant');
select ok(not app_private.has_fulfillment_client_capability('fd100000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000002','invented.capability'),'admin override is bounded to known capabilities');
select is(app_private.has_fulfillment_provider_capability('fd100000-0000-4000-8000-000000000001','fd300000-0000-4000-8000-000000000001','fulfillment.work'),true,'platform role satisfies provider operational capability');
select is(app_private.has_fulfillment_client_capability('fd100000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000002','fulfillment.read'),true,'platform role satisfies client operational capability');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select is(public.list_fulfillment_workspaces(),'[]'::jsonb,'Suite owner membership alone grants no Tenant Fulfillment workspace');
reset role;

insert into public.fulfillment_client_members(client_tenant_id,user_id,role,status,created_by) values
  ('fd200000-0000-4000-8000-000000000002','fd100000-0000-4000-8000-000000000003','client_owner','active','fd100000-0000-4000-8000-000000000003');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_workspaces()),1,'accepted client with entitlement and product membership gets one workspace');
select is(public.list_fulfillment_workspaces()->0->>'id','fd200000-0000-4000-8000-000000000002','the client business is the selectable workspace');
select is(public.list_fulfillment_workspaces()->0->>'access','owner','client product role remains distinct from provider staff');
select is(public.list_fulfillment_workspaces()->0->>'can_ship','false','client role does not inherit provider dispatch authority');
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select is(jsonb_array_length(public.list_fulfillment_workspaces()),1,'provider staff sees only actively related fulfillment clients');
select is(public.list_fulfillment_workspaces()->0->>'id','fd200000-0000-4000-8000-000000000002','Strada Fulfillment is not exposed as a selectable client organization');
select is(public.list_fulfillment_workspaces()->0->>'access','staff','provider staff access stays product-scoped');
select is(public.list_fulfillment_workspaces()->0->>'can_ship','true','warehouse staff receives dispatch authority from the provider role');
select is(jsonb_array_length(public.list_fulfillment_access_contexts()->'clients'),1,'provider staff receives the active client context through the relationship');
select is(public.read_fulfillment_workspace_profile('fd200000-0000-4000-8000-000000000002')->>'can_manage','false','warehouse staff sees read-only business details');
select throws_ok($$select public.update_fulfillment_workspace_profile('fd200000-0000-4000-8000-000000000002','Intrusion','staff@example.test',now())$$,'42501','fulfillment_workspace_settings_required','staff cannot promote profile read to write');

reset role;

update public.fulfillment_client_services set status='disabled' where relationship_id='fd400000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select is(public.list_fulfillment_workspaces(),'[]'::jsonb,'disabling the fulfillment service removes provider workspace access immediately');
reset role;

update public.fulfillment_client_services set status='enabled' where relationship_id='fd400000-0000-4000-8000-000000000001';
update public.fulfillment_client_entitlements set status='suspended' where client_tenant_id='fd200000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select is(public.list_fulfillment_workspaces(),'[]'::jsonb,'suspended fulfillment entitlement removes client workspace access immediately');
reset role;

update public.fulfillment_client_entitlements set status='active' where client_tenant_id='fd200000-0000-4000-8000-000000000002';
update public.fulfillment_client_relationships set status='revoked' where id='fd400000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select is(public.list_fulfillment_workspaces(),'[]'::jsonb,'revoked provider-to-client relationship removes operational access immediately');
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select is(public.list_fulfillment_workspaces(),'[]'::jsonb,'unrelated Suite tenant membership grants no fulfillment workspace');
reset role;

update app_private.installation_administrators set status='disabled' where user_id='fd100000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"fd100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is(public.list_fulfillment_workspaces(),'[]'::jsonb,'disabled platform member loses workspace override');
select throws_ok($$select public.read_fulfillment_workspace_profile('fd200000-0000-4000-8000-000000000002')$$,'42501','fulfillment_access_denied','disabled admin profile read denied');
reset role;
update app_private.installation_administrators set role='support',status='active' where user_id='fd100000-0000-4000-8000-000000000001';
select ok(not app_private.has_fulfillment_client_capability('fd100000-0000-4000-8000-000000000001','fd200000-0000-4000-8000-000000000002','client.settings.manage'),'platform support does not acquire owner settings authority');
select * from finish();
rollback;
