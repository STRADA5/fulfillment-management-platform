-- LOCAL ONLY. Reviewed source-change foundation. Legacy UI transition follows
-- separately; this migration creates no users, source grants, stock or prices.
begin;
insert into app_private.buyer_setup_context_versions(kind,subject_key)
 select 'bulk_buyer_accounts',id::text from public.bulk_buyer_accounts;
create trigger version_buyer_source_account after insert or update or delete on public.bulk_buyer_accounts
 for each row execute function app_private.version_buyer_setup_context('id');

create function app_private.buyer_source_account_image(value public.bulk_buyer_accounts)
returns jsonb language sql immutable set search_path='' as $$select jsonb_build_object(
 'id',value.id,'tenant_id',value.tenant_id,'customer_id',value.customer_id,'address_id',value.address_id,'name',value.name,
 'active',value.active,'currency',value.currency,'commercial_version',value.commercial_version,'shipping_cents',value.shipping_cents,
 'tax_basis_points',value.tax_basis_points,'pricing_tier',value.pricing_tier,'fulfillment_location_id',value.fulfillment_location_id)$$;
revoke all on function app_private.buyer_source_account_image(public.bulk_buyer_accounts) from public,anon,authenticated,service_role;

create function app_private.buyer_source_target_context(p_owner uuid,p_location uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare location public.fulfillment_locations;provider public.fulfillment_provider_accounts;operator_row public.tenants;
 relationship public.fulfillment_client_relationships;service public.fulfillment_client_services;provider_service public.fulfillment_provider_services;
begin
 select * into location from public.fulfillment_locations where id=p_location for share nowait;
 if location.id is null then raise exception 'buyer_source_target_unavailable' using errcode='23514';end if;
 if location.provider_id is not null then
  select * into provider from public.fulfillment_provider_accounts where id=location.provider_id for share nowait;
  select * into operator_row from public.tenants where id=provider.operator_tenant_id for share nowait;
  select * into provider_service from public.fulfillment_provider_services where provider_id=provider.id and service_key='fulfillment' for share nowait;
  if provider.status is distinct from 'active' or operator_row.status is distinct from 'active' or operator_row.deleted_at is not null
   or provider_service.status is distinct from 'enabled' then raise exception 'buyer_source_target_unavailable' using errcode='23514';end if;
  if provider.operator_tenant_id<>p_owner then
   select * into relationship from public.fulfillment_client_relationships where provider_id=provider.id and client_tenant_id=p_owner for share nowait;
   select * into service from public.fulfillment_client_services where relationship_id=relationship.id and service_key='fulfillment' for share nowait;
   if relationship.status is distinct from 'active' or service.status is distinct from 'enabled' then
    raise exception 'buyer_source_target_unavailable' using errcode='23514';end if;
  end if;
 end if;
 -- Reuse canonical stock title/custody/location policy, after authoritative
 -- rows are locked. No account source implies a stock ownership transfer.
 perform app_private.validate_fulfillment_stock_location(p_owner,location.provider_id,location.id);
 return jsonb_build_object('id',location.id,'name',location.name,'provider_id',location.provider_id,'operator_tenant_id',provider.operator_tenant_id,
  'relationship_id',relationship.id,'versions',jsonb_build_object(
   'location',app_private.buyer_setup_context_version('fulfillment_locations',location.id::text),
   'provider',case when provider.id is not null then app_private.buyer_setup_context_version('fulfillment_provider_accounts',provider.id::text) end,
   'operator',case when provider.id is not null then app_private.buyer_setup_context_version('tenants',provider.operator_tenant_id::text) end,
   'provider_service',case when provider.id is not null then app_private.buyer_setup_context_version('fulfillment_provider_services',provider.id::text||':fulfillment') end,
   'relationship',case when relationship.id is not null then app_private.buyer_setup_context_version('fulfillment_client_relationships',relationship.id::text) end,
   'service',case when relationship.id is not null then app_private.buyer_setup_context_version('fulfillment_client_services',relationship.id::text||':fulfillment') end));
exception when lock_not_available then raise exception 'buyer_source_busy' using errcode='40001';end $$;
revoke all on function app_private.buyer_source_target_context(uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.buyer_account_source_context(p_owner uuid,p_account uuid,p_location uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;owner_row public.tenants;account public.bulk_buyer_accounts;old_source public.fulfillment_locations;target jsonb;
begin
 actor:=app_private.lock_customer_access_approval_actor(p_owner);
 select * into owner_row from public.tenants where id=p_owner for share nowait;
 select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for share nowait;
 if account.id is null then raise exception 'buyer_source_account_unavailable' using errcode='40400';end if;
 if account.fulfillment_location_id is not null then
  select * into old_source from public.fulfillment_locations where id=account.fulfillment_location_id for share nowait;
  if old_source.id is null then raise exception 'buyer_source_current_unavailable' using errcode='23514';end if;
  if old_source.client_tenant_id is not null and old_source.client_tenant_id<>p_owner then
   raise exception 'buyer_source_current_scope_invalid' using errcode='23514';end if;
 end if;
 -- The old source may be held/inactive: an explicit repair must not require
 -- its continued commerce eligibility or silently reactivate the account.
 target:=app_private.buyer_source_target_context(p_owner,p_location);
 perform app_private.require_customer_portal_actor();perform app_private.require_bulk_seller(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'reviewing_actor_id',actor,
  'owner',jsonb_build_object('name',owner_row.name,'version',app_private.buyer_setup_context_version('tenants',p_owner::text)),
  'account',app_private.buyer_source_account_image(account),'account_version',app_private.buyer_setup_context_version('bulk_buyer_accounts',account.id::text),
  'current_source',case when old_source.id is not null then jsonb_build_object('id',old_source.id,'name',old_source.name,'status',old_source.status,
   'provider_id',old_source.provider_id,'client_tenant_id',old_source.client_tenant_id,'version',app_private.buyer_setup_context_version('fulfillment_locations',old_source.id::text)) end,
  'target_source',target);
exception when lock_not_available then raise exception 'buyer_source_busy' using errcode='40001';end $$;
revoke all on function app_private.buyer_account_source_context(uuid,uuid,uuid) from public,anon,authenticated,service_role;
create function public.read_fulfillment_buyer_account_source_context(p_owner uuid,p_account uuid,p_location uuid)
returns jsonb language sql security definer set search_path='' as $$select app_private.buyer_account_source_context(p_owner,p_account,p_location)$$;
revoke all on function public.read_fulfillment_buyer_account_source_context(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_account_source_context(uuid,uuid,uuid) to authenticated;

create function app_private.valid_buyer_account_source_input(value jsonb)
returns boolean language sql immutable set search_path='' as $$select coalesce(jsonb_typeof(value)='object' and
 value ?& array['account_id','fulfillment_location_id'] and value-array['account_id','fulfillment_location_id']='{}'::jsonb and
 jsonb_typeof(value->'account_id')='string' and value->>'account_id' ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' and
 jsonb_typeof(value->'fulfillment_location_id')='string' and value->>'fulfillment_location_id' ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$',false)$$;
revoke all on function app_private.valid_buyer_account_source_input(jsonb) from public,anon,authenticated,service_role;
create function app_private.valid_buyer_account_source_review(value jsonb)
returns boolean language sql immutable set search_path='' as $$select coalesce(jsonb_typeof(value)='object' and
 value ?& array['reference','account_checked','source_checked','existing_orders_checked'] and
 value-array['reference','account_checked','source_checked','existing_orders_checked']='{}'::jsonb and
 app_private.buyer_setup_clean_text(value->'reference',1,120) and value->'account_checked'='true'::jsonb and
 value->'source_checked'='true'::jsonb and value->'existing_orders_checked'='true'::jsonb,false)$$;
revoke all on function app_private.valid_buyer_account_source_review(jsonb) from public,anon,authenticated,service_role;

create table app_private.buyer_account_source_events(
 id uuid primary key,owner_tenant_id uuid not null references public.tenants(id),account_id uuid not null,
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,audit_id uuid not null unique references public.bulk_buyer_audit(id),
 account_version_after bigint not null check(account_version_after>0),input jsonb not null,context jsonb not null,review jsonb not null,
 after_image jsonb not null,result jsonb not null,created_at timestamptz not null,unique(actor_user_id,request_id),unique(account_id,account_version_after),
 foreign key(account_id,owner_tenant_id) references public.bulk_buyer_accounts(id,tenant_id)
);
alter table app_private.buyer_account_source_events enable row level security;
revoke all on app_private.buyer_account_source_events from public,anon,authenticated,service_role;
create trigger protect_buyer_account_source_events before update or delete on app_private.buyer_account_source_events
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function public.confirm_fulfillment_buyer_account_source(p_owner uuid,p_input jsonb,p_context jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();payload jsonb;previous jsonb;current_context jsonb;account public.bulk_buyer_accounts;
 before_row jsonb;after_image jsonb;after_version bigint;event_id uuid:=gen_random_uuid();audit_id uuid;recorded timestamptz;result jsonb;
begin
 perform app_private.require_bulk_seller(p_owner);
 if not app_private.valid_buyer_account_source_input(p_input) or not app_private.valid_buyer_account_source_review(p_review)
  or jsonb_typeof(p_context) is distinct from 'object' then raise exception 'buyer_source_explicit_review_required' using errcode='22023';end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'input',p_input,'context',p_context,'review',p_review);
 previous:=app_private.begin_fulfillment_access_request(actor,p_request,'reviewed_buyer_account_source',payload);
 perform app_private.lock_customer_access_approval_actor(p_owner);
 if previous is not null then return previous||jsonb_build_object('replayed',true);end if;
 select * into account from public.bulk_buyer_accounts where id=(p_input->>'account_id')::uuid and tenant_id=p_owner for update nowait;
 if account.id is null then raise exception 'buyer_source_account_unavailable' using errcode='40400';end if;
 before_row:=to_jsonb(account);
 current_context:=app_private.buyer_account_source_context(p_owner,account.id,(p_input->>'fulfillment_location_id')::uuid);
 if current_context is distinct from p_context then raise exception 'buyer_source_review_changed' using errcode='40001';end if;
 if account.fulfillment_location_id is not distinct from (p_input->>'fulfillment_location_id')::uuid then
  raise exception 'buyer_source_no_change' using errcode='22023';end if;
 if account.commercial_version<1 or account.commercial_version=2147483647 then raise exception 'buyer_source_version_limit' using errcode='23514';end if;
 -- Preserve the existing source-only update and fulfillment_source_approved
 -- audit. All relevant rows are already locked by the reviewed context.
 perform public.set_bulk_buyer_account_source(account.id,(p_input->>'fulfillment_location_id')::uuid,account.commercial_version);
 select * into account from public.bulk_buyer_accounts where id=account.id and tenant_id=p_owner;
 after_image:=app_private.buyer_source_account_image(account);
 after_version:=app_private.buyer_setup_context_version('bulk_buyer_accounts',account.id::text)::bigint;
 if to_jsonb(account) is distinct from (before_row||jsonb_build_object('fulfillment_location_id',p_input->'fulfillment_location_id',
   'commercial_version',(before_row->>'commercial_version')::integer+1)) or
  after_version is distinct from (current_context->>'account_version')::bigint+1 then
  raise exception 'buyer_source_after_image_mismatch' using errcode='23514';end if;
 recorded:=clock_timestamp();insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'account_source_reviewed',account.id,recorded) returning id into audit_id;
 result:=jsonb_build_object('status','buyer_account_source_saved','owner_tenant_id',p_owner,'account_id',account.id,'actor_user_id',actor,'request_id',p_request,
  'source_event_id',event_id,'audit_id',audit_id,'recorded_at',to_char(recorded at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'input',p_input,'context',current_context,'review',p_review,'after_image',after_image,'account_version_after',after_version::text,
  'historical',true,'membership_changed',false,'inventory_changed',false,'existing_orders_changed',false,'business_pricing_changed',false,'portal_changed',false,'payment_changed',false,'replayed',false);
 insert into app_private.buyer_account_source_events(id,owner_tenant_id,account_id,actor_user_id,request_id,audit_id,account_version_after,input,context,review,after_image,result,created_at)
  values(event_id,p_owner,account.id,actor,p_request,audit_id,after_version,p_input,current_context,p_review,after_image,result,recorded);
 perform app_private.require_customer_portal_actor();perform app_private.require_bulk_seller(p_owner);
 return app_private.finish_fulfillment_access_request(actor,p_request,'reviewed_buyer_account_source',payload,result);
exception when lock_not_available then raise exception 'buyer_source_busy' using errcode='40001';end $$;
revoke all on function public.confirm_fulfillment_buyer_account_source(uuid,jsonb,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_buyer_account_source(uuid,jsonb,jsonb,jsonb,uuid) to authenticated;

create function public.read_fulfillment_buyer_account_source(p_owner uuid,p_account uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();event jsonb;begin
 perform app_private.require_bulk_seller(p_owner);
 if p_account is null or p_request is null then raise exception 'buyer_source_lookup_invalid' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then raise exception 'buyer_source_busy' using errcode='40001';end if;
 perform app_private.lock_customer_access_approval_actor(p_owner);
 select to_jsonb(e)||jsonb_build_object('created_at',to_char(e.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'account_version_after',e.account_version_after::text) into event from app_private.buyer_account_source_events e
  where e.owner_tenant_id=p_owner and e.account_id=p_account and e.actor_user_id=actor and e.request_id=p_request;
 return jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'actor_user_id',actor,'request_id',p_request,'read_only',true,'event',event);
end $$;
revoke all on function public.read_fulfillment_buyer_account_source(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_account_source(uuid,uuid,uuid) to authenticated;

create function app_private.check_buyer_account_source_binding()
returns trigger language plpgsql security definer set search_path='' as $$
declare expected_payload jsonb;expected jsonb;expected_after jsonb;begin
 expected_payload:=jsonb_build_object('owner_tenant_id',new.owner_tenant_id,'input',new.input,'context',new.context,'review',new.review);
 expected_after:=(new.context->'account')||jsonb_build_object('fulfillment_location_id',new.input->'fulfillment_location_id',
  'commercial_version',(new.context->'account'->>'commercial_version')::integer+1);
 expected:=jsonb_build_object('status','buyer_account_source_saved','owner_tenant_id',new.owner_tenant_id,'account_id',new.account_id,
  'actor_user_id',new.actor_user_id,'request_id',new.request_id,'source_event_id',new.id,'audit_id',new.audit_id,
  'recorded_at',to_char(new.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'input',new.input,'context',new.context,'review',new.review,
  'after_image',new.after_image,'account_version_after',new.account_version_after::text,'historical',true,'membership_changed',false,
  'inventory_changed',false,'existing_orders_changed',false,'business_pricing_changed',false,'portal_changed',false,'payment_changed',false,'replayed',false);
 if new.result is distinct from expected or new.after_image is distinct from expected_after or
  not app_private.valid_buyer_account_source_input(new.input) or not app_private.valid_buyer_account_source_review(new.review) or
  new.input->>'account_id' is distinct from new.account_id::text or new.context->'account'->>'id' is distinct from new.account_id::text or
  new.context->'account'->>'tenant_id' is distinct from new.owner_tenant_id::text or
  new.context->>'owner_tenant_id' is distinct from new.owner_tenant_id::text or new.context->>'reviewing_actor_id' is distinct from new.actor_user_id::text or
  new.context->'target_source'->>'id' is distinct from new.input->>'fulfillment_location_id' or
  new.account_version_after is distinct from (new.context->>'account_version')::bigint+1 or
  not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=new.owner_tenant_id and a.actor_id=new.actor_user_id
   and a.subject_id=new.account_id and a.action='account_source_reviewed' and a.created_at=new.created_at) or
  not exists(select 1 from public.fulfillment_access_request_receipts r where r.actor_user_id=new.actor_user_id and r.request_id=new.request_id
   and r.action='reviewed_buyer_account_source' and r.payload=expected_payload and r.result=new.result) then
  raise exception 'buyer_source_binding_required' using errcode='23514';end if;return null;
end $$;
revoke all on function app_private.check_buyer_account_source_binding() from public,anon,authenticated,service_role;
create constraint trigger buyer_account_source_binding after insert on app_private.buyer_account_source_events deferrable initially deferred
 for each row execute function app_private.check_buyer_account_source_binding();
create function app_private.protect_buyer_account_source_proof()
returns trigger language plpgsql security definer set search_path='' as $$begin
 if tg_table_name='bulk_buyer_audit' then
  if exists(select 1 from app_private.buyer_account_source_events where audit_id=old.id) then raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 elsif old.action='reviewed_buyer_account_source' then raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.protect_buyer_account_source_proof() from public,anon,authenticated,service_role;
create trigger protect_buyer_account_source_audit before update or delete on public.bulk_buyer_audit
 for each row execute function app_private.protect_buyer_account_source_proof();
create trigger protect_buyer_account_source_receipt before update or delete on public.fulfillment_access_request_receipts
 for each row execute function app_private.protect_buyer_account_source_proof();
commit;
