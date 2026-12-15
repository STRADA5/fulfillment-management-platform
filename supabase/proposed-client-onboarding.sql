-- Standalone client onboarding candidate; tested locally, not applied to Main.
begin;

create table app_private.fulfillment_client_onboardings (
 id uuid primary key default gen_random_uuid(),
 client_tenant_id uuid not null unique references public.tenants(id) on delete restrict,
 provider_id uuid not null references public.fulfillment_provider_accounts(id) on delete restrict,
 relationship_id uuid not null unique references public.fulfillment_client_relationships(id) on delete restrict,
 owner_email text not null check(owner_email=lower(btrim(owner_email)) and length(owner_email) between 3 and 254),
 status text not null default 'pending' check(status in('pending','active','cancelled')),
 version integer not null default 1 check(version>0),
 created_by uuid not null references auth.users(id) on delete restrict,
 accepted_by uuid references auth.users(id) on delete restrict,
 accepted_at timestamptz,
 expires_at timestamptz not null default now()+interval '30 days',
 created_at timestamptz not null default now()
);
create index fulfillment_client_onboarding_provider_order on app_private.fulfillment_client_onboardings(provider_id,created_at desc,id);
alter table app_private.fulfillment_client_onboardings enable row level security;
revoke all on app_private.fulfillment_client_onboardings from public,anon,authenticated,service_role;

create function app_private.require_client_onboarding_manager(p_provider uuid) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();begin
 if not app_private.is_fulfillment_provider_manager(actor,p_provider) or not exists(
  select 1 from public.fulfillment_provider_accounts p join public.tenants t on t.id=p.operator_tenant_id
  join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
  where p.id=p_provider and p.status='active' and t.status='active' and t.deleted_at is null
 ) then raise exception 'client_onboarding_manager_required' using errcode='42501';end if;
end$$;
revoke all on function app_private.require_client_onboarding_manager(uuid) from public,anon,authenticated,service_role;

create function public.create_fulfillment_client_workspace(p_provider uuid,p_details jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor(); payload jsonb;replay jsonb;result jsonb;
 tenant_id uuid;relationship_id uuid;invitation app_private.fulfillment_client_onboardings;
 company text;slug_value text;owner_email text;contact_email text;zone text;parent_name text;phone text;address jsonb;
begin
 perform app_private.require_client_onboarding_manager(p_provider);
 if p_request is null or p_details is null or jsonb_typeof(p_details)<>'object' or exists(
  select 1 from jsonb_object_keys(p_details) k where k not in('company_name','slug','owner_email','contact_email','timezone','parent_company','phone','address')
 ) or exists(select 1 from jsonb_each(p_details) item where item.key<>'address' and jsonb_typeof(item.value)<>'string') then raise exception 'client_onboarding_invalid' using errcode='22023';end if;
 company:=btrim(p_details->>'company_name');slug_value:=p_details->>'slug';owner_email:=lower(btrim(p_details->>'owner_email'));
 contact_email:=lower(btrim(p_details->>'contact_email'));zone:=p_details->>'timezone';parent_name:=btrim(coalesce(p_details->>'parent_company',''));phone:=btrim(coalesce(p_details->>'phone',''));address:=coalesce(p_details->'address','{}'::jsonb);
 if company is null or length(company) not between 2 and 160 or company ~ '[[:cntrl:]]'
 or slug_value is null or length(slug_value) not between 3 and 63 or slug_value !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
 or owner_email is null or length(owner_email)>254 or owner_email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 or contact_email is null or length(contact_email)>254 or contact_email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 or not coalesce(app_private.is_valid_timezone_name(zone),false) or length(parent_name)>160 or parent_name ~ '[[:cntrl:]]'
 or length(phone)>40 or phone ~ '[[:cntrl:]]' or jsonb_typeof(address)<>'object' or length(address::text)>2000
 or exists(select 1 from jsonb_each(address) item where item.key not in('line1','line2','city','region','postal_code','country') or jsonb_typeof(item.value)<>'string' or length(item.value#>>'{}')>200 or (item.value#>>'{}') ~ '[[:cntrl:]]')
 then raise exception 'client_onboarding_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('provider_id',p_provider,'details',p_details);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'create_client_workspace',payload);
 if replay is not null then return replay;end if;
 -- This transaction creates a new business only. It never reuses an existing tenant by name.
 insert into public.tenants(name,slug,support_email,public_contact_email,branding)
 values(company,slug_value,contact_email,contact_email,jsonb_build_object('parent_company_name',parent_name,'phone',phone,'address',address,'timezone',zone)) returning id into tenant_id;
 insert into public.fulfillment_client_relationships(provider_id,client_tenant_id,requested_by)
 values(p_provider,tenant_id,actor) returning id into relationship_id;
 insert into public.fulfillment_client_services(relationship_id,service_key,status) values(relationship_id,'fulfillment','requested');
 -- A workspace is prepared without members or an active fulfillment entitlement.
 insert into app_private.organization_pricing_settings(tenant_id,mode,approved_by,approval_reference)
 values(tenant_id,'standard',actor,'Explicit client onboarding '||p_request::text);
 insert into app_private.fulfillment_client_onboardings(client_tenant_id,provider_id,relationship_id,owner_email,created_by)
 values(tenant_id,p_provider,relationship_id,owner_email,actor) returning * into invitation;
 insert into public.fulfillment_access_audit(provider_id,client_tenant_id,actor_user_id,action,subject_id,metadata)
 values(p_provider,tenant_id,actor,'client_workspace_prepared',invitation.id,jsonb_build_object('relationship_id',relationship_id));
 result:=jsonb_build_object('invitation_id',invitation.id,'client_tenant_id',tenant_id,'status','pending','version',1,'company_name',company,'owner_email',owner_email);
 return app_private.finish_fulfillment_access_request(actor,p_request,'create_client_workspace',payload,result);
end$$;
revoke all on function public.create_fulfillment_client_workspace(uuid,jsonb,uuid) from public,anon,service_role;
grant execute on function public.create_fulfillment_client_workspace(uuid,jsonb,uuid) to authenticated;

create function public.list_fulfillment_client_onboardings(p_provider uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$begin
 perform app_private.require_client_onboarding_manager(p_provider);
 return coalesce((select jsonb_agg(to_jsonb(item) order by item.created_at desc,item.id) from(
 select o.id,o.client_tenant_id,o.owner_email,o.status,o.version,o.expires_at,o.created_at,t.name company_name
 from app_private.fulfillment_client_onboardings o join public.tenants t on t.id=o.client_tenant_id
 where o.provider_id=p_provider order by o.created_at desc,o.id limit 100
 ) item),'[]'::jsonb);
end$$;
revoke all on function public.list_fulfillment_client_onboardings(uuid) from public,anon,service_role;
grant execute on function public.list_fulfillment_client_onboardings(uuid) to authenticated;

create function public.client_workspace_invitation_eligible(p_invitation uuid,p_email text) returns boolean
language sql stable security definer set search_path='' as $$
 -- An unpredictable invitation ID plus the exact email is required. No PII is returned.
 select exists(select 1 from app_private.fulfillment_client_onboardings o
 join public.tenants t on t.id=o.client_tenant_id and t.status='active' and t.deleted_at is null
 join public.fulfillment_provider_accounts p on p.id=o.provider_id and p.status='active'
 join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
 join public.tenants operator on operator.id=p.operator_tenant_id and operator.status='active' and operator.deleted_at is null
 join public.fulfillment_client_relationships r on r.id=o.relationship_id and r.status='pending_client_acceptance'
 where o.id=p_invitation and o.status='pending' and o.expires_at>now() and o.owner_email=lower(btrim(p_email)))
$$;
revoke all on function public.client_workspace_invitation_eligible(uuid,text) from public,service_role;
grant execute on function public.client_workspace_invitation_eligible(uuid,text) to anon,authenticated;

create function public.read_client_workspace_invitation(p_invitation uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();result jsonb;begin
 select jsonb_build_object('id',o.id,'client_tenant_id',o.client_tenant_id,'company_name',t.name,'provider_name',operator.name,'status',o.status,'version',o.version,'expires_at',o.expires_at)
 into result from app_private.fulfillment_client_onboardings o
 join auth.users u on u.id=actor and u.email_confirmed_at is not null and lower(u.email)=o.owner_email
 join public.tenants t on t.id=o.client_tenant_id and t.status='active' and t.deleted_at is null
 join public.fulfillment_provider_accounts p on p.id=o.provider_id and p.status='active'
 join public.tenants operator on operator.id=p.operator_tenant_id and operator.status='active' and operator.deleted_at is null
 join public.fulfillment_client_relationships relationship on relationship.id=o.relationship_id
 where o.id=p_invitation
 and (o.status<>'active' or (relationship.status='active' and exists(
  select 1 from public.fulfillment_client_members m join public.fulfillment_client_entitlements e on e.client_tenant_id=m.client_tenant_id and e.status='active'
  where m.client_tenant_id=o.client_tenant_id and m.user_id=actor and m.role='client_owner' and m.status='active'
 )));
 if result is null then raise exception 'client_workspace_invitation_denied' using errcode='42501';end if;
 return result;
end$$;
revoke all on function public.read_client_workspace_invitation(uuid) from public,anon,service_role;
grant execute on function public.read_client_workspace_invitation(uuid) to authenticated;

create function public.accept_client_workspace_invitation(p_invitation uuid,p_expected_version integer,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();invitation app_private.fulfillment_client_onboardings;
 payload jsonb;replay jsonb;result jsonb;
begin
 -- Authorization precedes request recovery and survives old JWTs or changed company status.
 perform public.read_client_workspace_invitation(p_invitation);
 payload:=jsonb_build_object('invitation_id',p_invitation,'expected_version',p_expected_version);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'accept_client_workspace',payload);
 if replay is not null then return replay;end if;
 select * into invitation from app_private.fulfillment_client_onboardings where id=p_invitation for update;
 if invitation.status<>'pending' or invitation.expires_at<=now() or invitation.version is distinct from p_expected_version
 then raise exception 'client_workspace_invitation_changed' using errcode='40001';end if;
 if not public.client_workspace_invitation_eligible(p_invitation,(select email from auth.users where id=actor)) then
 raise exception 'client_workspace_invitation_denied' using errcode='42501';end if;
 perform 1 from public.fulfillment_provider_accounts p
 join public.tenants operator on operator.id=p.operator_tenant_id and operator.status='active' and operator.deleted_at is null
 join public.tenants client on client.id=invitation.client_tenant_id and client.status='active' and client.deleted_at is null
 join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
 where p.id=invitation.provider_id and p.status='active' for share of p,operator,client,s;
 if not found then raise exception 'client_workspace_invitation_denied' using errcode='42501';end if;
 -- Lock active scope before activating access. Revocation uses the relationship row too.
 perform 1 from public.fulfillment_client_relationships where id=invitation.relationship_id and status='pending_client_acceptance' for update;
 if not found then raise exception 'client_workspace_invitation_changed' using errcode='40001';end if;
 insert into public.fulfillment_client_entitlements(client_tenant_id,activated_by) values(invitation.client_tenant_id,actor);
 insert into public.fulfillment_client_members(client_tenant_id,user_id,role,created_by) values(invitation.client_tenant_id,actor,'client_owner',invitation.created_by);
 update public.fulfillment_client_relationships set status='active',accepted_by=actor,accepted_at=now(),version=version+1,updated_at=now() where id=invitation.relationship_id;
 update public.fulfillment_client_services set status='enabled',version=version+1,updated_at=now() where relationship_id=invitation.relationship_id and service_key='fulfillment' and status='requested';
 update app_private.fulfillment_client_onboardings set status='active',version=version+1,accepted_by=actor,accepted_at=now() where id=p_invitation;
 insert into public.fulfillment_access_audit(provider_id,client_tenant_id,actor_user_id,action,subject_id,metadata)
 values(invitation.provider_id,invitation.client_tenant_id,actor,'client_workspace_accepted',p_invitation,jsonb_build_object('relationship_id',invitation.relationship_id));
 result:=jsonb_build_object('client_tenant_id',invitation.client_tenant_id,'status','active');
 return app_private.finish_fulfillment_access_request(actor,p_request,'accept_client_workspace',payload,result);
end$$;
revoke all on function public.accept_client_workspace_invitation(uuid,integer,uuid) from public,anon,service_role;
grant execute on function public.accept_client_workspace_invitation(uuid,integer,uuid) to authenticated;

create function public.cancel_client_workspace_invitation(p_invitation uuid,p_expected_version integer,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();item app_private.fulfillment_client_onboardings;payload jsonb;replay jsonb;result jsonb;begin
 select * into item from app_private.fulfillment_client_onboardings where id=p_invitation;
 if item.id is null then raise exception 'client_workspace_invitation_denied' using errcode='42501';end if;
 perform app_private.require_client_onboarding_manager(item.provider_id);
 payload:=jsonb_build_object('invitation_id',p_invitation,'expected_version',p_expected_version);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'cancel_client_workspace',payload);
 if replay is not null then return replay;end if;
 -- Request lock precedes the entity lock, matching acceptance and every retry.
 select * into item from app_private.fulfillment_client_onboardings where id=p_invitation for update;
 perform app_private.require_client_onboarding_manager(item.provider_id);
 if item.status<>'pending' or item.version is distinct from p_expected_version then raise exception 'client_workspace_invitation_changed' using errcode='40001';end if;
 update public.fulfillment_client_relationships set status='revoked',revoked_by=actor,revoked_at=now(),version=version+1,updated_at=now() where id=item.relationship_id and status='pending_client_acceptance';
 if not found then raise exception 'client_workspace_invitation_changed' using errcode='40001';end if;
 update public.fulfillment_client_services set status='disabled',version=version+1,updated_at=now() where relationship_id=item.relationship_id;
 update app_private.fulfillment_client_onboardings set status='cancelled',version=version+1 where id=p_invitation;
 insert into public.fulfillment_access_audit(provider_id,client_tenant_id,actor_user_id,action,subject_id) values(item.provider_id,item.client_tenant_id,actor,'client_workspace_invitation_cancelled',p_invitation);
 result:=jsonb_build_object('invitation_id',p_invitation,'status','cancelled');
 return app_private.finish_fulfillment_access_request(actor,p_request,'cancel_client_workspace',payload,result);
end$$;
revoke all on function public.cancel_client_workspace_invitation(uuid,integer,uuid) from public,anon,service_role;
grant execute on function public.cancel_client_workspace_invitation(uuid,integer,uuid) to authenticated;

commit;
