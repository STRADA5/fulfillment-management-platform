-- Requires the client-onboarding candidate. Storage bucket setup uses the Storage API.
begin;
create table app_private.client_brand_profiles (
 tenant_id uuid primary key references public.tenants(id) on delete restrict,
 version integer not null default 0 check(version>=0),
 details jsonb not null default '{}'::jsonb check(jsonb_typeof(details)='object'),
 logo_id uuid,
 last_request_id uuid,
 updated_at timestamptz not null default now()
);
create table app_private.client_logo_uploads (
 id uuid primary key,
 tenant_id uuid not null references public.tenants(id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 expected_version integer not null check(expected_version>=0),
 content_sha256 text not null check(content_sha256 ~ '^[a-f0-9]{64}$'),
 byte_size integer not null check(byte_size between 1 and 2097152),
 object_path text not null unique,
 status text not null default 'reserved' check(status in('reserved','committed')),
 committed_version integer,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '30 minutes',
 unique(tenant_id,id)
);
alter table app_private.client_brand_profiles add foreign key(tenant_id,logo_id) references app_private.client_logo_uploads(tenant_id,id) on delete restrict;
alter table app_private.client_brand_profiles enable row level security;
alter table app_private.client_logo_uploads enable row level security;
revoke all on app_private.client_brand_profiles,app_private.client_logo_uploads from public,anon,authenticated,service_role;

-- Even a pre-existing permissive object policy cannot let a browser bypass image validation.
create policy solseal_logos_server_write_only on storage.objects as restrictive for all to anon,authenticated
 using(bucket_id<>'solseal-client-logos') with check(bucket_id<>'solseal-client-logos');

create function app_private.require_client_brand_manager(p_tenant uuid) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();begin
 if not exists(select 1 from public.tenants t where t.id=p_tenant and t.status='active' and t.deleted_at is null)
 or not (
  app_private.is_fulfillment_platform_admin(actor) or app_private.is_direct_tenant_owner(actor,p_tenant)
  or app_private.has_fulfillment_client_capability(actor,p_tenant,'client.settings.manage')
  or exists(select 1 from app_private.fulfillment_client_onboardings o
   join public.fulfillment_provider_accounts p on p.id=o.provider_id and p.status='active'
   join public.tenants operator on operator.id=p.operator_tenant_id and operator.status='active' and operator.deleted_at is null
   join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
   where o.client_tenant_id=p_tenant and o.status='pending' and app_private.is_fulfillment_provider_manager(actor,p.id))
 ) then raise exception 'client_brand_manager_required' using errcode='42501';end if;
end$$;
revoke all on function app_private.require_client_brand_manager(uuid) from public,anon,authenticated,service_role;

create function public.read_client_branding(p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;begin
 perform app_private.require_client_brand_manager(p_tenant);
 select jsonb_build_object('tenant_id',t.id,'version',coalesce(b.version,0),'logo_id',b.logo_id,'last_request_id',b.last_request_id,'details',
 jsonb_build_object('company_name',t.name,'contact_email',t.support_email,'phone',coalesce(t.branding->>'phone',''),'address',coalesce(t.branding->'address','{}'::jsonb),'accent_color','#22d3ee')||coalesce(b.details,'{}'::jsonb))
 into result from public.tenants t left join app_private.client_brand_profiles b on b.tenant_id=t.id where t.id=p_tenant;
 return result;
end$$;
revoke all on function public.read_client_branding(uuid) from public,anon,service_role;
grant execute on function public.read_client_branding(uuid) to authenticated;

create function public.save_client_branding(p_tenant uuid,p_expected_version integer,p_details jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();payload jsonb;replay jsonb;result jsonb;brand app_private.client_brand_profiles;address jsonb;begin
 perform app_private.require_client_brand_manager(p_tenant);
 if p_details is null or jsonb_typeof(p_details)<>'object' or exists(select 1 from jsonb_object_keys(p_details) k where k not in('company_name','contact_email','phone','address','accent_color'))
 or exists(select 1 from jsonb_each(p_details) e where e.key<>'address' and jsonb_typeof(e.value)<>'string')
 or coalesce(length(btrim(p_details->>'company_name')),0) not between 2 and 160
 or coalesce(p_details->>'company_name','') ~ '[[:cntrl:]]'
 or coalesce(p_details->>'contact_email','') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(p_details->>'contact_email')>254
 or coalesce(length(p_details->>'phone'),41)>40 or coalesce(p_details->>'phone','') ~ '[[:cntrl:]]'
 or coalesce(p_details->>'accent_color','') !~ '^#[0-9a-fA-F]{6}$'
 then raise exception 'client_branding_invalid' using errcode='22023';end if;
 address:=p_details->'address';
 if address is null or jsonb_typeof(address)<>'object' or length(address::text)>2000 or exists(select 1 from jsonb_each(address) e where e.key not in('line1','line2','city','region','postal_code','country') or jsonb_typeof(e.value)<>'string' or length(e.value#>>'{}')>200 or (e.value#>>'{}') ~ '[[:cntrl:]]')
 then raise exception 'client_branding_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('tenant',p_tenant,'version',p_expected_version,'details',p_details);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'save_client_branding',payload);if replay is not null then return replay;end if;
 insert into app_private.client_brand_profiles(tenant_id) values(p_tenant) on conflict do nothing;
 select * into brand from app_private.client_brand_profiles where tenant_id=p_tenant for update;
 if brand.version is distinct from p_expected_version then raise exception 'client_branding_changed' using errcode='40001';end if;
 perform app_private.require_client_brand_manager(p_tenant);
 update app_private.client_brand_profiles set details=p_details,last_request_id=p_request,version=version+1,updated_at=now() where tenant_id=p_tenant returning * into brand;
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id) values(p_tenant,actor,'client_branding_saved',p_request);
 result:=jsonb_build_object('tenant_id',p_tenant,'version',brand.version);
 return app_private.finish_fulfillment_access_request(actor,p_request,'save_client_branding',payload,result);
end$$;
revoke all on function public.save_client_branding(uuid,integer,jsonb,uuid) from public,anon,service_role;
grant execute on function public.save_client_branding(uuid,integer,jsonb,uuid) to authenticated;

create function public.prepare_client_logo(p_tenant uuid,p_expected_version integer,p_sha256 text,p_byte_size integer,p_publish boolean,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();payload jsonb;replay jsonb;result jsonb;brand app_private.client_brand_profiles;begin
 perform app_private.require_client_brand_manager(p_tenant);
 if p_sha256 is null or p_sha256!~'^[a-f0-9]{64}$' or p_byte_size is null or p_byte_size not between 1 and 2097152 or p_publish is distinct from true then raise exception 'client_logo_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('tenant',p_tenant,'version',p_expected_version,'sha256',p_sha256,'byte_size',p_byte_size,'publish',p_publish);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'prepare_client_logo',payload);if replay is not null then return replay;end if;
 insert into app_private.client_brand_profiles(tenant_id) values(p_tenant) on conflict do nothing;
 select * into brand from app_private.client_brand_profiles where tenant_id=p_tenant for update;
 if brand.version is distinct from p_expected_version then raise exception 'client_branding_changed' using errcode='40001';end if;
 insert into app_private.client_logo_uploads(id,tenant_id,actor_id,expected_version,content_sha256,byte_size,object_path)
 values(p_request,p_tenant,actor,p_expected_version,p_sha256,p_byte_size,p_tenant::text||'/'||p_request::text||'.png');
 result:=jsonb_build_object('tenant_id',p_tenant,'request_id',p_request,'object_path',p_tenant::text||'/'||p_request::text||'.png','sha256',p_sha256,'byte_size',p_byte_size);
 return app_private.finish_fulfillment_access_request(actor,p_request,'prepare_client_logo',payload,result);
end$$;
revoke all on function public.prepare_client_logo(uuid,integer,text,integer,boolean,uuid) from public,anon,service_role;
grant execute on function public.prepare_client_logo(uuid,integer,text,integer,boolean,uuid) to authenticated;

create function public.commit_client_logo(p_tenant uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();intent app_private.client_logo_uploads;brand app_private.client_brand_profiles;begin
 perform app_private.require_client_brand_manager(p_tenant);
 select * into intent from app_private.client_logo_uploads where id=p_request and tenant_id=p_tenant and actor_id=actor for update;
 if intent.id is null then raise exception 'client_logo_denied' using errcode='42501';end if;
 if intent.status='committed' then return jsonb_build_object('tenant_id',p_tenant,'logo_id',intent.id,'version',intent.committed_version);end if;
 if intent.expires_at<=now() or not exists(select 1 from storage.objects o join storage.buckets b on b.id=o.bucket_id and not b.public
  where o.bucket_id='solseal-client-logos' and o.name=intent.object_path and o.metadata->>'mimetype'='image/png'
  and o.metadata->>'size'=intent.byte_size::text)
 then raise exception 'client_logo_upload_unconfirmed' using errcode='23514';end if;
 select * into brand from app_private.client_brand_profiles where tenant_id=p_tenant for update;
 if brand.version is distinct from intent.expected_version then raise exception 'client_branding_changed' using errcode='40001';end if;
 perform app_private.require_client_brand_manager(p_tenant);
 update app_private.client_brand_profiles set logo_id=intent.id,last_request_id=p_request,version=version+1,updated_at=now() where tenant_id=p_tenant returning * into brand;
 update app_private.client_logo_uploads set status='committed',committed_version=brand.version where id=intent.id;
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id,metadata) values(p_tenant,actor,'client_logo_published',intent.id,jsonb_build_object('sha256',intent.content_sha256));
 return jsonb_build_object('tenant_id',p_tenant,'logo_id',intent.id,'version',brand.version);
end$$;
revoke all on function public.commit_client_logo(uuid,uuid) from public,anon,service_role;
grant execute on function public.commit_client_logo(uuid,uuid) to authenticated;

create function public.resolve_published_client_logo(p_tenant uuid,p_logo uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$begin
 if auth.role() is distinct from 'service_role' then raise exception 'client_logo_server_required' using errcode='42501';end if;
 return(select jsonb_build_object('object_path',i.object_path,'sha256',i.content_sha256,'byte_size',i.byte_size)
 from app_private.client_logo_uploads i join public.tenants t on t.id=i.tenant_id and t.status='active' and t.deleted_at is null
 where i.id=p_logo and i.tenant_id=p_tenant and i.status='committed');
end$$;
revoke all on function public.resolve_published_client_logo(uuid,uuid) from public,anon,authenticated;
grant execute on function public.resolve_published_client_logo(uuid,uuid) to service_role;
commit;
