-- Local candidate. Settings and product codes only; no subscription, registration,
-- provider, membership, tax collection or stock is activated by installation.
begin;
create function app_private.valid_tax_region(p_region text)returns boolean
language sql immutable set search_path='' as $$select coalesce(p_region=any(array['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY']),false)$$;
revoke all on function app_private.valid_tax_region(text) from public,anon,authenticated,service_role;

create table app_private.fulfillment_tax_profile_events(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id) on delete restrict,
 version integer not null check(version between 1 and 2147483646),actor_id uuid not null references auth.users(id) on delete restrict,
 request_id uuid not null,input jsonb not null,result jsonb not null,created_at timestamptz not null default clock_timestamp(),
 unique(tenant_id,version),unique(actor_id,request_id)
);
create table app_private.fulfillment_product_tax_code_events(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id) on delete restrict,
 product_id uuid not null,version integer not null check(version between 1 and 2147483646),tax_code text not null check(tax_code~'^txcd_[0-9]{8}$'),
 label text not null check(length(btrim(label)) between 1 and 200),actor_id uuid not null references auth.users(id) on delete restrict,
 request_id uuid not null,input jsonb not null,created_at timestamptz not null default clock_timestamp(),
 foreign key(product_id,tenant_id) references public.products(id,tenant_id) on delete restrict,
 unique(product_id,version),unique(actor_id,request_id)
);
alter table app_private.fulfillment_tax_profile_events enable row level security;
alter table app_private.fulfillment_product_tax_code_events enable row level security;
revoke all on app_private.fulfillment_tax_profile_events,app_private.fulfillment_product_tax_code_events from public,anon,authenticated,service_role;
create trigger immutable_tax_profile_event before update or delete on app_private.fulfillment_tax_profile_events for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger immutable_product_tax_code_event before update or delete on app_private.fulfillment_product_tax_code_events for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.require_fulfillment_tax_manager(p_tenant uuid)returns uuid
language plpgsql stable security definer set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_actor();begin
 if auth.role()<>'authenticated' or not exists(select 1 from public.tenants where id=p_tenant and status='active' and deleted_at is null) then raise exception 'tax_management_required' using errcode='42501';end if;
 if not(
  exists(select 1 from public.fulfillment_client_members m where m.client_tenant_id=p_tenant and m.user_id=actor and m.status='active'
   and 'client.settings.manage'=any(app_private.fulfillment_role_capabilities(m.role)))
   and app_private.has_fulfillment_client_capability(actor,p_tenant,'client.settings.manage')
  or app_private.is_direct_tenant_owner(actor,p_tenant)
  or exists(select 1 from public.fulfillment_provider_accounts p join public.fulfillment_provider_members m on m.provider_id=p.id
   where p.operator_tenant_id=p_tenant and p.status='active' and m.user_id=actor and m.status='active'
   and 'provider.billing.manage'=any(app_private.fulfillment_role_capabilities(m.role))
   and app_private.has_fulfillment_provider_capability(actor,p.id,'provider.billing.manage'))
 )then raise exception 'tax_management_required' using errcode='42501';end if;
 return actor;
end$$;
revoke all on function app_private.require_fulfillment_tax_manager(uuid) from public,anon,authenticated,service_role;

create function app_private.lock_fulfillment_tax_manager(p_tenant uuid,p_actor uuid)returns void
language plpgsql set search_path='' as $$begin
 perform 1 from auth.users where id=p_actor for share;
 perform 1 from public.tenants where id=p_tenant for share;
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_tenant for share;
 perform 1 from public.fulfillment_client_members where client_tenant_id=p_tenant and user_id=p_actor for share;
 perform 1 from public.tenant_members where tenant_id=p_tenant and user_id=p_actor for share;
 perform 1 from public.fulfillment_provider_accounts where operator_tenant_id=p_tenant order by id for share;
 perform 1 from public.fulfillment_provider_members m join public.fulfillment_provider_accounts p on p.id=m.provider_id where p.operator_tenant_id=p_tenant and m.user_id=p_actor order by m.id for share of m;
 perform 1 from public.fulfillment_provider_software_entitlements e join public.fulfillment_provider_accounts p on p.id=e.provider_id where p.operator_tenant_id=p_tenant for share of e;
 if app_private.require_fulfillment_tax_manager(p_tenant)<>p_actor then raise exception 'tax_actor_changed' using errcode='42501';end if;
end$$;
revoke all on function app_private.lock_fulfillment_tax_manager(uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.current_fulfillment_tax_profile(p_tenant uuid)returns jsonb
language sql stable set search_path='' as $$select coalesce(
 (select result from app_private.fulfillment_tax_profile_events where tenant_id=p_tenant order by version desc limit 1),
 jsonb_build_object('tenant_id',p_tenant,'version',0,'engine','manual','enabled',false,'manual_rate_millionths',0,'manual_regions','[]'::jsonb,'shipping_taxable',false,'stripe_provider_id',null,'stripe_environment',null))$$;
revoke all on function app_private.current_fulfillment_tax_profile(uuid) from public,anon,authenticated,service_role;

create function public.read_fulfillment_tax_setup(p_tenant uuid)returns jsonb
language plpgsql stable security definer set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_tax_manager(p_tenant);begin
 return jsonb_build_object('tenant_id',p_tenant,'actor_id',actor,'profile',app_private.current_fulfillment_tax_profile(p_tenant),'providers',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',display_name,'environment',environment,'status',status,'onboarding_status',onboarding_status,'health_status',health_status)order by display_name,id)
 from public.payment_providers where tenant_id=p_tenant and provider_type in('stripe_direct','stripe_connect') and deleted_at is null),'[]'::jsonb));
end$$;

create function public.save_fulfillment_tax_profile(p_tenant uuid,p_input jsonb,p_expected_version integer,p_request uuid)returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_tax_manager(p_tenant);prior app_private.fulfillment_tax_profile_events;
 current_profile jsonb;result jsonb;provider public.payment_providers;region text;regions jsonb:='[]';
begin
 if p_request is null or p_expected_version is null or p_expected_version not between 0 and 2147483645 or p_input is null or jsonb_typeof(p_input)<>'object'
 or not(p_input ?& array['engine','enabled','manual_rate_millionths','manual_regions','shipping_taxable','stripe_provider_id'])
 or p_input-array['engine','enabled','manual_rate_millionths','manual_regions','shipping_taxable','stripe_provider_id']<>'{}'::jsonb
 or jsonb_typeof(p_input->'engine')<>'string' or p_input->>'engine' not in('manual','stripe_tax')
 or jsonb_typeof(p_input->'enabled')<>'boolean' or jsonb_typeof(p_input->'shipping_taxable')<>'boolean'
 or jsonb_typeof(p_input->'manual_rate_millionths')<>'number' or p_input->>'manual_rate_millionths'!~'^(0|[1-9][0-9]{0,6})$' or (p_input->>'manual_rate_millionths')::integer>1000000
 or jsonb_typeof(p_input->'manual_regions')<>'array' or jsonb_array_length(p_input->'manual_regions')>51
 or (jsonb_typeof(p_input->'stripe_provider_id') not in('null','string')) then raise exception 'tax_profile_input_invalid' using errcode='22023';end if;
 for region in select jsonb_array_elements_text(p_input->'manual_regions') loop
  if not app_private.valid_tax_region(region) or regions ? region then raise exception 'tax_profile_region_invalid' using errcode='22023';end if;
  regions:=regions||jsonb_build_array(region);
 end loop;
 if exists(select 1 from jsonb_array_elements(p_input->'manual_regions')v where jsonb_typeof(v)<>'string') then raise exception 'tax_profile_region_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('tax-profile-request:'||actor::text||':'||p_request::text,0));
 perform pg_advisory_xact_lock(hashtextextended('tax-profile-tenant:'||p_tenant::text,0));
 perform app_private.lock_fulfillment_tax_manager(p_tenant,actor);
 select * into prior from app_private.fulfillment_tax_profile_events where actor_id=actor and request_id=p_request;
 if prior.id is not null then
  if prior.tenant_id<>p_tenant or prior.version<>p_expected_version+1 or prior.input<>p_input then raise exception 'tax_profile_request_conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 current_profile:=app_private.current_fulfillment_tax_profile(p_tenant);
 if (current_profile->>'version')::integer<>p_expected_version then raise exception 'tax_profile_changed' using errcode='40001';end if;
 if p_input->>'stripe_provider_id' is not null then
  if p_input->>'stripe_provider_id'!~*'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then raise exception 'tax_profile_provider_invalid' using errcode='22023';end if;
  select * into provider from public.payment_providers where id=(p_input->>'stripe_provider_id')::uuid and tenant_id=p_tenant and provider_type in('stripe_direct','stripe_connect') and deleted_at is null for share;
  if provider.id is null then raise exception 'tax_profile_provider_unavailable' using errcode='42501';end if;
 end if;
 if (p_input->>'enabled')::boolean then
  if p_input->>'engine'='manual' and ((p_input->>'manual_rate_millionths')::integer=0 or jsonb_array_length(regions)=0) then raise exception 'tax_manual_settings_required' using errcode='23514';end if;
  if p_input->>'engine'='stripe_tax' and (provider.id is null or provider.status<>'active' or provider.onboarding_status<>'connected' or provider.health_status<>'healthy') then raise exception 'tax_stripe_connection_required' using errcode='23514';end if;
 end if;
 result:=jsonb_build_object('tenant_id',p_tenant,'version',p_expected_version+1,'engine',p_input->'engine','enabled',p_input->'enabled','manual_rate_millionths',p_input->'manual_rate_millionths',
 'manual_regions',regions,'shipping_taxable',p_input->'shipping_taxable','stripe_provider_id',provider.id,'stripe_environment',provider.environment);
 insert into app_private.fulfillment_tax_profile_events(tenant_id,version,actor_id,request_id,input,result)values(p_tenant,p_expected_version+1,actor,p_request,p_input,result);
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id,metadata)values(p_tenant,actor,'tax_profile_saved',p_tenant,result);
 return result;
end$$;

create function app_private.current_product_tax_code(p_tenant uuid,p_product uuid)returns jsonb
language sql stable set search_path='' as $$select coalesce((select jsonb_build_object('tenant_id',tenant_id,'product_id',product_id,'version',version,'tax_code',tax_code,'label',label)
 from app_private.fulfillment_product_tax_code_events where tenant_id=p_tenant and product_id=p_product order by version desc limit 1),jsonb_build_object('tenant_id',p_tenant,'product_id',p_product,'version',0,'tax_code',null,'label',null))$$;
revoke all on function app_private.current_product_tax_code(uuid,uuid) from public,anon,authenticated,service_role;
create function public.read_fulfillment_product_tax_code(p_tenant uuid,p_product uuid)returns jsonb
language plpgsql stable security definer set search_path='' as $$begin
 perform app_private.require_fulfillment_catalog_writer(p_tenant);
 if not exists(select 1 from public.products where id=p_product and tenant_id=p_tenant and deleted_at is null)then raise exception 'tax_product_unavailable' using errcode='42501';end if;
 return app_private.current_product_tax_code(p_tenant,p_product);
end$$;
create function public.save_fulfillment_product_tax_code(p_tenant uuid,p_product uuid,p_code text,p_label text,p_expected_version integer,p_request uuid)returns jsonb
language plpgsql security definer set search_path='' as $$declare actor uuid:=app_private.require_fulfillment_catalog_writer(p_tenant);prior app_private.fulfillment_product_tax_code_events;payload jsonb;v integer;begin
 if p_request is null or p_expected_version is null or p_expected_version not between 0 and 2147483645 or p_code is null or p_code!~'^txcd_[0-9]{8}$' or p_label is null or length(btrim(p_label)) not between 1 and 200 or p_label~'[[:cntrl:]]' then raise exception 'tax_product_code_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('tenant_id',p_tenant,'product_id',p_product,'tax_code',p_code,'label',btrim(p_label),'version',p_expected_version);
 perform pg_advisory_xact_lock(hashtextextended('product-tax-code-request:'||actor::text||':'||p_request::text,0));
 perform app_private.lock_inventory_catalog_writer(p_tenant,actor);
 perform 1 from public.products where id=p_product and tenant_id=p_tenant and deleted_at is null and status<>'archived' for update;
 if not found then raise exception 'tax_product_unavailable' using errcode='42501';end if;
 select * into prior from app_private.fulfillment_product_tax_code_events where actor_id=actor and request_id=p_request;
 if prior.id is not null then
  if prior.input<>payload then raise exception 'tax_product_code_request_conflict' using errcode='23505';end if;
 else
  select coalesce(max(version),0)into v from app_private.fulfillment_product_tax_code_events where product_id=p_product;
  if v<>p_expected_version then raise exception 'tax_product_code_changed' using errcode='40001';end if;
  insert into app_private.fulfillment_product_tax_code_events(tenant_id,product_id,version,tax_code,label,actor_id,request_id,input)values(p_tenant,p_product,v+1,p_code,btrim(p_label),actor,p_request,payload)returning * into prior;
  insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id,metadata)values(p_tenant,actor,'product_tax_code_saved',p_product,jsonb_build_object('tax_code',p_code,'label',btrim(p_label),'version',prior.version));
 end if;
 return jsonb_build_object('tenant_id',p_tenant,'product_id',p_product,'version',prior.version,'tax_code',prior.tax_code,'label',prior.label,'request_id',p_request);
end$$;
revoke all on function public.read_fulfillment_tax_setup(uuid),public.save_fulfillment_tax_profile(uuid,jsonb,integer,uuid),public.read_fulfillment_product_tax_code(uuid,uuid),public.save_fulfillment_product_tax_code(uuid,uuid,text,text,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_tax_setup(uuid),public.save_fulfillment_tax_profile(uuid,jsonb,integer,uuid),public.read_fulfillment_product_tax_code(uuid,uuid),public.save_fulfillment_product_tax_code(uuid,uuid,text,text,integer,uuid) to authenticated;
commit;
