-- LOCAL ONLY. Reviewed account creation foundation, not a hosted grant.
-- Existing setup entrypoints remain unchanged until the separate UI transition.
begin;
create table app_private.buyer_setup_context_versions(
 kind text not null,subject_key text not null,version bigint not null default 0 check(version>=0),primary key(kind,subject_key)
);
alter table app_private.buyer_setup_context_versions enable row level security;
revoke all on app_private.buyer_setup_context_versions from public,anon,authenticated,service_role;
create function app_private.version_buyer_setup_context()
returns trigger language plpgsql security definer set search_path='' as $$
declare row_value jsonb;old_key text;new_key text;
begin
 if tg_op<>'INSERT' then
  row_value:=to_jsonb(old);old_key:=row_value->>tg_argv[0];
  if tg_nargs=2 then old_key:=old_key||':'||(row_value->>tg_argv[1]);end if;
 end if;
 if tg_op<>'DELETE' then
  row_value:=to_jsonb(new);new_key:=row_value->>tg_argv[0];
  if tg_nargs=2 then new_key:=new_key||':'||(row_value->>tg_argv[1]);end if;
 end if;
 if tg_op='UPDATE' and new_key is distinct from old_key then
  raise exception 'buyer_setup_context_identity_immutable' using errcode='42501';end if;
 insert into app_private.buyer_setup_context_versions(kind,subject_key,version) values(tg_table_name,coalesce(new_key,old_key),1)
 on conflict(kind,subject_key) do update set version=app_private.buyer_setup_context_versions.version+1;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.version_buyer_setup_context() from public,anon,authenticated,service_role;
do $versions$
declare item record;key_expression text;begin
 for item in select * from (values
  ('tenants','id',null::text),('organization_pricing_settings','tenant_id',null),('bulk_buyer_portals','tenant_id',null),
  ('fulfillment_locations','id',null),('fulfillment_provider_accounts','id',null),
  ('fulfillment_provider_services','provider_id','service_key'),('fulfillment_client_relationships','id',null),
  ('fulfillment_client_services','relationship_id','service_key')) v(name,key1,key2) loop
  key_expression:=format('%I::text',item.key1);
  if item.key2 is not null then key_expression:=key_expression||format('||'':''||%I::text',item.key2);end if;
  execute format('insert into app_private.buyer_setup_context_versions(kind,subject_key) select %L,%s from %I.%I',
   item.name,key_expression,case when item.name='organization_pricing_settings' then 'app_private' else 'public' end,item.name);
  execute format('create trigger version_buyer_setup_context after insert or update or delete on %I.%I for each row execute function app_private.version_buyer_setup_context(%L%s)',
   case when item.name='organization_pricing_settings' then 'app_private' else 'public' end,item.name,item.key1,
   case when item.key2 is null then '' else format(',%L',item.key2) end);
 end loop;
end $versions$;
create function app_private.buyer_setup_context_version(p_kind text,p_key text)
returns text language plpgsql security definer set search_path='' as $$
declare value bigint;begin
 select version into value from app_private.buyer_setup_context_versions where kind=p_kind and subject_key=p_key for share nowait;
 if value is null then raise exception 'buyer_setup_context_unavailable' using errcode='23514';end if;
 return value::text;
end $$;
revoke all on function app_private.buyer_setup_context_version(text,text) from public,anon,authenticated,service_role;

create function app_private.buyer_account_setup_context(p_owner uuid,p_location uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;owner_row public.tenants;location public.fulfillment_locations;portal public.bulk_buyer_portals;
 pricing app_private.organization_pricing_settings;provider public.fulfillment_provider_accounts;operator_row public.tenants;
 relationship public.fulfillment_client_relationships;service public.fulfillment_client_services;provider_service public.fulfillment_provider_services;
begin
 actor:=app_private.lock_customer_access_approval_actor(p_owner);
 select * into owner_row from public.tenants where id=p_owner for share nowait;
 select * into pricing from app_private.organization_pricing_settings where tenant_id=p_owner for share nowait;
 select * into portal from public.bulk_buyer_portals where tenant_id=p_owner for share nowait;
 select * into location from public.fulfillment_locations where id=p_location for share nowait;
 if pricing.tenant_id is null or portal.tenant_id is null or location.id is null then
  raise exception 'buyer_setup_context_unavailable' using errcode='23514';end if;
 perform app_private.validate_fulfillment_stock_location(p_owner,location.provider_id,location.id);
 if location.provider_id is not null then
  select * into provider from public.fulfillment_provider_accounts where id=location.provider_id for share nowait;
  select * into operator_row from public.tenants where id=provider.operator_tenant_id for share nowait;
  select * into provider_service from public.fulfillment_provider_services where provider_id=provider.id and service_key='fulfillment' for share nowait;
  if provider.status is distinct from 'active' or operator_row.status is distinct from 'active' or operator_row.deleted_at is not null
   or provider_service.status is distinct from 'enabled' then raise exception 'buyer_setup_source_unavailable' using errcode='23514';end if;
  if provider.operator_tenant_id<>p_owner then
   select * into relationship from public.fulfillment_client_relationships where provider_id=provider.id and client_tenant_id=p_owner for share nowait;
   select * into service from public.fulfillment_client_services where relationship_id=relationship.id and service_key='fulfillment' for share nowait;
   if relationship.status is distinct from 'active' or service.status is distinct from 'enabled' then
    raise exception 'buyer_setup_source_unavailable' using errcode='23514';end if;
  end if;
 end if;
 perform app_private.require_customer_portal_actor();perform app_private.require_bulk_seller(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'reviewing_actor_id',actor,
  'owner',jsonb_build_object('name',owner_row.name,'version',app_private.buyer_setup_context_version('tenants',p_owner::text)),
  'pricing',jsonb_build_object('mode',pricing.mode,'approved_by',pricing.approved_by,'reference',pricing.approval_reference,
   'created_at',to_char(pricing.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   'version',app_private.buyer_setup_context_version('organization_pricing_settings',p_owner::text)),
  'portal',jsonb_build_object('slug',portal.slug,'name',portal.name,'enabled',portal.enabled,
   'version',app_private.buyer_setup_context_version('bulk_buyer_portals',p_owner::text)),
  'source',jsonb_build_object('id',location.id,'name',location.name,'provider_id',location.provider_id,'operator_tenant_id',provider.operator_tenant_id,
   'relationship_id',relationship.id,
   'versions',jsonb_build_object('location',app_private.buyer_setup_context_version('fulfillment_locations',location.id::text),
    'provider',case when provider.id is not null then app_private.buyer_setup_context_version('fulfillment_provider_accounts',provider.id::text) end,
    'operator',case when provider.id is not null then app_private.buyer_setup_context_version('tenants',provider.operator_tenant_id::text) end,
    'provider_service',case when provider.id is not null then app_private.buyer_setup_context_version('fulfillment_provider_services',provider.id::text||':fulfillment') end,
    'relationship',case when relationship.id is not null then app_private.buyer_setup_context_version('fulfillment_client_relationships',relationship.id::text) end,
    'service',case when relationship.id is not null then app_private.buyer_setup_context_version('fulfillment_client_services',relationship.id::text||':fulfillment') end)));
exception when lock_not_available then raise exception 'buyer_setup_busy' using errcode='40001';
end $$;
revoke all on function app_private.buyer_account_setup_context(uuid,uuid) from public,anon,authenticated,service_role;
create function public.read_fulfillment_buyer_account_setup_context(p_owner uuid,p_location uuid)
returns jsonb language sql security definer set search_path='' as $$select app_private.buyer_account_setup_context(p_owner,p_location)$$;
revoke all on function public.read_fulfillment_buyer_account_setup_context(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_account_setup_context(uuid,uuid) to authenticated;

create function app_private.buyer_setup_clean_text(value jsonb,p_min integer,p_max integer)
returns boolean language sql immutable set search_path='' as $$select coalesce(jsonb_typeof(value)='string' and
 length(value#>>'{}') between p_min and p_max and value#>>'{}'=btrim(value#>>'{}') and
 not(value#>>'{}' ~ '[[:cntrl:]]') and position(chr(8232) in value#>>'{}')=0 and position(chr(8233) in value#>>'{}')=0,false)$$;
revoke all on function app_private.buyer_setup_clean_text(jsonb,integer,integer) from public,anon,authenticated,service_role;
create function app_private.valid_buyer_account_setup_input(value jsonb)
returns boolean language sql immutable set search_path='' as $$select coalesce(jsonb_typeof(value)='object' and
 value ?& array['name','email','line1','line2','city','region','postal_code','shipping_cents','tax_basis_points','pricing_tier','fulfillment_location_id'] and
 value-array['name','email','line1','line2','city','region','postal_code','shipping_cents','tax_basis_points','pricing_tier','fulfillment_location_id']='{}'::jsonb and
 app_private.buyer_setup_clean_text(value->'name',2,120) and app_private.buyer_setup_clean_text(value->'email',3,254) and
 value->>'email'=lower(value->>'email') and value->>'email' ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' and
 app_private.buyer_setup_clean_text(value->'line1',1,200) and app_private.buyer_setup_clean_text(value->'line2',0,200) and
 app_private.buyer_setup_clean_text(value->'city',1,100) and app_private.buyer_setup_clean_text(value->'postal_code',1,20) and
 jsonb_typeof(value->'region')='string' and value->>'region' ~ '^[A-Z]{2}$' and
 jsonb_typeof(value->'shipping_cents')='number' and value->>'shipping_cents' ~ '^(0|[1-9][0-9]{0,5}|1000000)$' and
 jsonb_typeof(value->'tax_basis_points')='number' and value->>'tax_basis_points' ~ '^(0|[1-9][0-9]{0,3}|10000)$' and
 jsonb_typeof(value->'pricing_tier')='string' and value->>'pricing_tier' in('standard','tier_2','tier_3') and
 jsonb_typeof(value->'fulfillment_location_id')='string' and value->>'fulfillment_location_id' ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$',false)$$;
revoke all on function app_private.valid_buyer_account_setup_input(jsonb) from public,anon,authenticated,service_role;
create function app_private.valid_buyer_account_setup_review(value jsonb)
returns boolean language sql immutable set search_path='' as $$select coalesce(jsonb_typeof(value)='object' and
 value ?& array['reference','address_checked','terms_checked','source_checked'] and value-array['reference','address_checked','terms_checked','source_checked']='{}'::jsonb and
 app_private.buyer_setup_clean_text(value->'reference',1,120) and value->'address_checked'='true'::jsonb and
 value->'terms_checked'='true'::jsonb and value->'source_checked'='true'::jsonb,false)$$;
revoke all on function app_private.valid_buyer_account_setup_review(jsonb) from public,anon,authenticated,service_role;

create table app_private.buyer_account_setup_events(
 id uuid primary key,owner_tenant_id uuid not null references public.tenants(id),account_id uuid not null,
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,audit_id uuid not null unique references public.bulk_buyer_audit(id),
 input jsonb not null,context jsonb not null,review jsonb not null,after_image jsonb not null,result jsonb not null,created_at timestamptz not null,
 unique(actor_user_id,request_id),foreign key(account_id,owner_tenant_id) references public.bulk_buyer_accounts(id,tenant_id)
);
alter table app_private.buyer_account_setup_events enable row level security;
revoke all on app_private.buyer_account_setup_events from public,anon,authenticated,service_role;
create trigger protect_buyer_account_setup_events before update or delete on app_private.buyer_account_setup_events
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function public.confirm_fulfillment_buyer_account_setup(p_owner uuid,p_input jsonb,p_context jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();payload jsonb;previous jsonb;current_context jsonb;
 customer_id uuid;address_id uuid;account_id uuid;account public.bulk_buyer_accounts;saved_address public.customer_addresses;saved_email text;
 after_image jsonb;event_id uuid:=gen_random_uuid();
 audit_id uuid;recorded timestamptz;result jsonb;
begin
 perform app_private.require_bulk_seller(p_owner);
 if not app_private.valid_buyer_account_setup_input(p_input) or not app_private.valid_buyer_account_setup_review(p_review)
  or jsonb_typeof(p_context) is distinct from 'object' then raise exception 'buyer_setup_explicit_review_required' using errcode='22023';end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'input',p_input,'context',p_context,'review',p_review);
 previous:=app_private.begin_fulfillment_access_request(actor,p_request,'reviewed_buyer_account_setup',payload);
 perform app_private.lock_customer_access_approval_actor(p_owner);
 if previous is not null then return previous||jsonb_build_object('replayed',true);end if;
 current_context:=app_private.buyer_account_setup_context(p_owner,(p_input->>'fulfillment_location_id')::uuid);
 if current_context is distinct from p_context then raise exception 'buyer_setup_review_changed' using errcode='40001';end if;
 if (current_context->'pricing'->>'mode'='standard' and p_input->>'pricing_tier'<>'standard') or
  (current_context->'pricing'->>'mode'='organization_tier' and p_input->>'pricing_tier' not in('tier_2','tier_3')) then
  raise exception 'buyer_setup_approved_pricing_required' using errcode='23514';end if;
 select id into customer_id from public.customers where tenant_id=p_owner and lower(email)=p_input->>'email' and status='active' and deleted_at is null
  order by created_at,id limit 1 for share nowait;
 if customer_id is null then
  insert into public.customers(tenant_id,email,first_name) values(p_owner,p_input->>'email',p_input->>'name') returning id into customer_id;
 end if;
 insert into public.customer_addresses(tenant_id,customer_id,name,line1,line2,city,region,postal_code,country)
  values(p_owner,customer_id,p_input->>'name',p_input->>'line1',nullif(p_input->>'line2',''),p_input->>'city',p_input->>'region',p_input->>'postal_code','US') returning id into address_id;
 account_id:=public.manage_bulk_buyer(p_owner,'account',p_input||jsonb_build_object('customer_id',customer_id,'address_id',address_id,'active',true,'currency','USD',
  'pricing_tier',case when p_input->>'pricing_tier'='standard' then null else p_input->>'pricing_tier' end));
 update public.bulk_buyer_accounts set fulfillment_location_id=(p_input->>'fulfillment_location_id')::uuid where id=account_id and tenant_id=p_owner returning * into account;
 if account.name is distinct from p_input->>'name' or account.customer_id is distinct from customer_id or account.address_id is distinct from address_id or
  account.pricing_tier is distinct from (case when p_input->>'pricing_tier'='standard' then null else p_input->>'pricing_tier' end) or
  account.shipping_cents is distinct from (p_input->>'shipping_cents')::integer or account.tax_basis_points is distinct from (p_input->>'tax_basis_points')::integer then
  raise exception 'buyer_setup_after_image_mismatch' using errcode='23514';end if;
 select a.* into saved_address from public.customer_addresses a where a.id=address_id and a.tenant_id=p_owner and a.customer_id=account.customer_id;
 select lower(c.email) into saved_email from public.customers c where c.id=account.customer_id and c.tenant_id=p_owner and c.status='active' and c.deleted_at is null;
 after_image:=jsonb_build_object('id',account.id,'customer_id',account.customer_id,'address_id',account.address_id,'name',account.name,'customer_email',saved_email,
  'active',account.active,'currency',account.currency,'commercial_version',account.commercial_version,'shipping_cents',account.shipping_cents,
  'tax_basis_points',account.tax_basis_points,'pricing_tier',account.pricing_tier,'fulfillment_location_id',account.fulfillment_location_id,
  'address',jsonb_build_object('line1',saved_address.line1,'line2',saved_address.line2,'city',saved_address.city,'region',saved_address.region,'postal_code',saved_address.postal_code,'country',saved_address.country));
 recorded:=clock_timestamp();
 insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'account_setup_reviewed',account_id,recorded) returning id into audit_id;
 result:=jsonb_build_object('status','buyer_account_setup_saved','owner_tenant_id',p_owner,'account_id',account_id,'actor_user_id',actor,'request_id',p_request,
  'setup_event_id',event_id,'audit_id',audit_id,'recorded_at',to_char(recorded at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'input',p_input,'context',current_context,'review',p_review,'after_image',after_image,'historical',true,'membership_changed',false,
  'inventory_changed',false,'business_pricing_changed',false,'portal_changed',false,'payment_changed',false,'replayed',false);
 insert into app_private.buyer_account_setup_events(id,owner_tenant_id,account_id,actor_user_id,request_id,audit_id,input,context,review,after_image,result,created_at)
  values(event_id,p_owner,account_id,actor,p_request,audit_id,p_input,current_context,p_review,after_image,result,recorded);
 perform app_private.require_customer_portal_actor();perform app_private.require_bulk_seller(p_owner);
 return app_private.finish_fulfillment_access_request(actor,p_request,'reviewed_buyer_account_setup',payload,result);
exception when lock_not_available then raise exception 'buyer_setup_busy' using errcode='40001';
end $$;
revoke all on function public.confirm_fulfillment_buyer_account_setup(uuid,jsonb,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_buyer_account_setup(uuid,jsonb,jsonb,jsonb,uuid) to authenticated;

create function public.read_fulfillment_buyer_account_setup(p_owner uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();event jsonb;begin
 perform app_private.require_bulk_seller(p_owner);
 if p_request is null then raise exception 'buyer_setup_lookup_invalid' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then raise exception 'buyer_setup_busy' using errcode='40001';end if;
 perform app_private.lock_customer_access_approval_actor(p_owner);
 select to_jsonb(e)||jsonb_build_object('created_at',to_char(e.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) into event
  from app_private.buyer_account_setup_events e where e.owner_tenant_id=p_owner and e.actor_user_id=actor and e.request_id=p_request;
 return jsonb_build_object('owner_tenant_id',p_owner,'actor_user_id',actor,'request_id',p_request,'read_only',true,'event',event);
end $$;
revoke all on function public.read_fulfillment_buyer_account_setup(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_account_setup(uuid,uuid) to authenticated;

create function app_private.check_buyer_account_setup_binding()
returns trigger language plpgsql security definer set search_path='' as $$
declare expected_payload jsonb;expected_result jsonb;expected_after jsonb;begin
 expected_payload:=jsonb_build_object('owner_tenant_id',new.owner_tenant_id,'input',new.input,'context',new.context,'review',new.review);
 expected_after:=jsonb_build_object('id',new.account_id,'customer_id',new.after_image->'customer_id','address_id',new.after_image->'address_id',
  'name',new.input->'name','customer_email',new.input->'email','active',true,'currency','USD','commercial_version',1,
  'shipping_cents',new.input->'shipping_cents','tax_basis_points',new.input->'tax_basis_points',
  'pricing_tier',case when new.input->>'pricing_tier'='standard' then null else new.input->>'pricing_tier' end,
  'fulfillment_location_id',new.input->'fulfillment_location_id','address',jsonb_build_object('line1',new.input->'line1',
   'line2',nullif(new.input->>'line2',''),'city',new.input->'city','region',new.input->'region','postal_code',new.input->'postal_code','country','US'));
 expected_result:=jsonb_build_object('status','buyer_account_setup_saved','owner_tenant_id',new.owner_tenant_id,'account_id',new.account_id,
  'actor_user_id',new.actor_user_id,'request_id',new.request_id,'setup_event_id',new.id,'audit_id',new.audit_id,
  'recorded_at',to_char(new.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'input',new.input,'context',new.context,
  'review',new.review,'after_image',new.after_image,'historical',true,'membership_changed',false,'inventory_changed',false,
  'business_pricing_changed',false,'portal_changed',false,'payment_changed',false,'replayed',false);
 if new.result is distinct from expected_result or new.after_image is distinct from expected_after or
  not app_private.valid_buyer_account_setup_input(new.input) or not app_private.valid_buyer_account_setup_review(new.review) or
  new.context->>'owner_tenant_id' is distinct from new.owner_tenant_id::text or new.context->>'reviewing_actor_id' is distinct from new.actor_user_id::text or
  new.context->'source'->>'id' is distinct from new.input->>'fulfillment_location_id' or
  not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=new.owner_tenant_id and a.actor_id=new.actor_user_id
   and a.action='account_setup_reviewed' and a.subject_id=new.account_id and a.created_at=new.created_at) or
  not exists(select 1 from public.fulfillment_access_request_receipts r where r.actor_user_id=new.actor_user_id and r.request_id=new.request_id
   and r.action='reviewed_buyer_account_setup' and r.payload=expected_payload and r.result=new.result) then
  raise exception 'buyer_setup_binding_required' using errcode='23514';end if;return null;
end $$;
revoke all on function app_private.check_buyer_account_setup_binding() from public,anon,authenticated,service_role;
create constraint trigger buyer_account_setup_binding after insert on app_private.buyer_account_setup_events
 deferrable initially deferred for each row execute function app_private.check_buyer_account_setup_binding();
create function app_private.protect_buyer_account_setup_proof()
returns trigger language plpgsql security definer set search_path='' as $$begin
 if tg_table_name='bulk_buyer_audit' then
  if exists(select 1 from app_private.buyer_account_setup_events where audit_id=old.id) then raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 elsif old.action='reviewed_buyer_account_setup' then raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.protect_buyer_account_setup_proof() from public,anon,authenticated,service_role;
create trigger protect_buyer_account_setup_audit before update or delete on public.bulk_buyer_audit
 for each row execute function app_private.protect_buyer_account_setup_proof();
create trigger protect_buyer_account_setup_receipt before update or delete on public.fulfillment_access_request_receipts
 for each row execute function app_private.protect_buyer_account_setup_proof();
commit;
