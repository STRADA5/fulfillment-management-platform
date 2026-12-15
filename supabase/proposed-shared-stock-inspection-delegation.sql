-- Unpromoted. One stock owner may delegate independent assembly inspection
-- to one current provider staff assignment. No receiving or stock authority.
begin;
create table app_private.shared_stock_inspection_delegations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.tenants(id),
  assignment_id uuid not null references public.fulfillment_location_assignments(id),
  relationship_id uuid not null references public.fulfillment_client_relationships(id),
  assignment_version integer not null,
  membership_version integer not null,
  enabled boolean not null,
  version integer not null check (version > 0),
  unique (owner_id, assignment_id)
);
alter table app_private.shared_stock_inspection_delegations enable row level security;
revoke all on app_private.shared_stock_inspection_delegations from public,anon,authenticated,service_role;

create function app_private.lock_shared_stock_inspection_delegation(p_owner uuid,p_custodian uuid,p_location uuid)
returns app_private.shared_stock_inspection_delegations language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor(); delegation app_private.shared_stock_inspection_delegations;
begin
  if auth.role() is distinct from 'authenticated' or p_custodian is null then return null; end if;
  select d.* into delegation from app_private.shared_stock_inspection_delegations d
    join public.fulfillment_location_assignments a on a.id=d.assignment_id and a.version=d.assignment_version
    join public.fulfillment_provider_members m on m.id=a.provider_membership_id and m.version=d.membership_version
    join public.fulfillment_locations l on l.id=a.location_id and l.provider_id=m.provider_id
    join public.fulfillment_provider_accounts p on p.id=l.provider_id
    join public.tenants operator on operator.id=p.operator_tenant_id
    join public.tenants owner on owner.id=d.owner_id
    join public.fulfillment_client_entitlements e on e.client_tenant_id=owner.id
    join public.fulfillment_provider_services ps on ps.provider_id=p.id and ps.service_key='fulfillment'
    join public.fulfillment_client_relationships r on r.id=d.relationship_id and r.provider_id=p.id and r.client_tenant_id=owner.id
    join public.fulfillment_client_services s on s.relationship_id=r.id and s.service_key='fulfillment'
  where d.owner_id=p_owner and d.enabled and l.id=p_location and p.id=p_custodian and p.operator_tenant_id<>owner.id
    and a.membership_scope='provider' and a.status='active' and a.role='viewer'
    and m.user_id=actor and m.role='warehouse_staff' and m.status='active'
    and l.kind='warehouse' and l.status='active' and p.status='active' and ps.status='enabled'
    and operator.status='active' and operator.deleted_at is null and owner.status='active' and owner.deleted_at is null
    and e.status='active' and r.status='active' and s.status='enabled'
  for share of d,a,m,l,p,operator,owner,e,ps,r,s nowait;
  return delegation;
end $$;
revoke all on function app_private.lock_shared_stock_inspection_delegation(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.set_shared_stock_inspection_delegation(
  p_owner uuid,p_assignment uuid,p_enabled boolean,p_expected_version integer,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();
  target record; delegation app_private.shared_stock_inspection_delegations;
  binding uuid; payload jsonb; replay jsonb; result jsonb;
begin
  if auth.role() is distinct from 'authenticated' or not exists (
    select 1 from public.fulfillment_client_members m
      join public.fulfillment_client_entitlements e on e.client_tenant_id=m.client_tenant_id
      join public.tenants t on t.id=m.client_tenant_id
    where m.user_id=actor and m.client_tenant_id=p_owner and m.role='client_owner' and m.status='active'
      and e.status='active' and t.status='active' and t.deleted_at is null
    for share of m,e,t nowait
  ) then raise exception 'shared_stock_inspection_owner_required' using errcode='42501'; end if;
  if p_assignment is null or p_enabled is null then
    raise exception 'shared_stock_inspection_delegation_invalid' using errcode='22023'; end if;

  payload:=jsonb_build_object('owner_id',p_owner,'assignment_id',p_assignment,'enabled',p_enabled,'expected_version',p_expected_version);
  replay:=app_private.begin_fulfillment_access_request(actor,p_request,'set_shared_stock_inspector',payload);
  if replay is not null then return replay; end if;
  select * into delegation from app_private.shared_stock_inspection_delegations
    where owner_id=p_owner and assignment_id=p_assignment for update nowait;
  if delegation.version is distinct from p_expected_version or (delegation.id is null and not p_enabled) then
    raise exception 'shared_stock_inspection_delegation_changed' using errcode='40001'; end if;

  select a.version as assignment_version,a.status as assignment_status,a.role as assignment_role,
    m.id as membership_id,m.version as membership_version,m.role as member_role,m.status as member_status,
    l.id as location_id,l.kind,l.status as location_status,p.id as provider_id,p.operator_tenant_id
    into target from public.fulfillment_location_assignments a
    join public.fulfillment_provider_members m on m.id=a.provider_membership_id
    join public.fulfillment_locations l on l.id=a.location_id and l.provider_id=m.provider_id
    join public.fulfillment_provider_accounts p on p.id=l.provider_id
    where a.id=p_assignment and a.membership_scope='provider' for share of a,m,l,p nowait;
  if not found then raise exception 'shared_stock_inspection_delegation_invalid' using errcode='22023'; end if;
  if p_enabled then
    if target.assignment_status<>'active' or target.assignment_role<>'viewer' or target.member_role<>'warehouse_staff'
      or target.member_status<>'active' or target.kind<>'warehouse' or target.location_status<>'active'
      or target.operator_tenant_id=p_owner then
      raise exception 'shared_stock_inspection_delegation_invalid' using errcode='22023'; end if;
    select r.id into binding from public.fulfillment_client_relationships r
      join public.fulfillment_client_services s on s.relationship_id=r.id and s.service_key='fulfillment'
      join public.fulfillment_provider_services ps on ps.provider_id=r.provider_id and ps.service_key='fulfillment'
      join public.fulfillment_provider_accounts p on p.id=r.provider_id
      join public.tenants t on t.id=p.operator_tenant_id
    where r.provider_id=target.provider_id and r.client_tenant_id=p_owner and r.status='active' and s.status='enabled'
      and p.status='active' and ps.status='enabled' and t.status='active' and t.deleted_at is null
    for share of r,s,ps,p,t nowait;
    if binding is null then raise exception 'fulfillment_relationship_required' using errcode='42501'; end if;
  end if;

  if delegation.id is null then
    insert into app_private.shared_stock_inspection_delegations(owner_id,assignment_id,relationship_id,
      assignment_version,membership_version,enabled,version)
    values(p_owner,p_assignment,binding,target.assignment_version,target.membership_version,true,1)
    returning * into delegation;
  else
    update app_private.shared_stock_inspection_delegations set enabled=p_enabled,version=version+1,
      relationship_id=case when p_enabled then binding else relationship_id end,
      assignment_version=case when p_enabled then target.assignment_version else assignment_version end,
      membership_version=case when p_enabled then target.membership_version else membership_version end
    where id=delegation.id returning * into delegation;
  end if;
  result:=jsonb_build_object('delegation_id',delegation.id,'owner_id',p_owner,'provider_id',target.provider_id,
    'location_id',target.location_id,'membership_id',target.membership_id,'assignment_id',p_assignment,
    'enabled',p_enabled,'version',delegation.version);
  insert into public.fulfillment_access_audit(client_tenant_id,provider_id,actor_user_id,action,subject_id,metadata)
  values(p_owner,target.provider_id,actor,'shared_stock_inspection_delegation_changed',delegation.id,
    result||jsonb_build_object('relationship_id',delegation.relationship_id,'assignment_version',delegation.assignment_version,
      'membership_version',delegation.membership_version,'request_id',p_request));
  return app_private.finish_fulfillment_access_request(actor,p_request,'set_shared_stock_inspector',payload,result);
exception when lock_not_available or unique_violation then
  if sqlstate='23505' and sqlerrm='fulfillment_request_conflict' then raise; end if;
  raise exception 'shared_stock_inspection_delegation_busy' using errcode='40001';
end $$;
revoke all on function app_private.set_shared_stock_inspection_delegation(uuid,uuid,boolean,integer,uuid) from public,anon,authenticated,service_role;
commit;
