-- LOCAL ONLY. Reviewed portal settings foundation; legacy UI transition is separate.
begin;
create function app_private.buyer_portal_settings_context(p_owner uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;owner_row public.tenants;portal public.bulk_buyer_portals;pricing app_private.organization_pricing_settings;
 portal_version bigint;pricing_version bigint;
begin
 actor:=app_private.lock_customer_access_approval_actor(p_owner);
 select * into owner_row from public.tenants where id=p_owner for share nowait;
 select * into portal from public.bulk_buyer_portals where tenant_id=p_owner for share nowait;
 select * into pricing from app_private.organization_pricing_settings where tenant_id=p_owner for share nowait;
 select version into portal_version from app_private.buyer_setup_context_versions where kind='bulk_buyer_portals' and subject_key=p_owner::text for share nowait;
 select version into pricing_version from app_private.buyer_setup_context_versions where kind='organization_pricing_settings' and subject_key=p_owner::text for share nowait;
 return jsonb_build_object('owner_tenant_id',p_owner,'reviewing_actor_id',actor,
  'owner',jsonb_build_object('name',owner_row.name,'version',app_private.buyer_setup_context_version('tenants',p_owner::text)),
  'portal',case when portal.tenant_id is not null then to_jsonb(portal) end,'portal_version',coalesce(portal_version,0)::text,
  'pricing',case when pricing.tenant_id is not null then jsonb_build_object('mode',pricing.mode,'approved_by',pricing.approved_by,
   'reference',pricing.approval_reference,'created_at',to_char(pricing.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) end,
  'pricing_version',coalesce(pricing_version,0)::text);
exception when lock_not_available then raise exception 'buyer_portal_settings_busy' using errcode='40001';
end $$;
revoke all on function app_private.buyer_portal_settings_context(uuid) from public,anon,authenticated,service_role;
create function public.read_fulfillment_buyer_portal_settings_context(p_owner uuid)
returns jsonb language sql security definer set search_path='' as $$select app_private.buyer_portal_settings_context(p_owner)$$;
revoke all on function public.read_fulfillment_buyer_portal_settings_context(uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_portal_settings_context(uuid) to authenticated;

create function app_private.valid_buyer_portal_settings_input(value jsonb)
returns boolean language sql immutable set search_path='' as $$select coalesce(jsonb_typeof(value)='object' and
 value ?& array['slug','name','enabled'] and value-array['slug','name','enabled']='{}'::jsonb and
 app_private.buyer_setup_clean_text(value->'slug',3,63) and value->>'slug' ~ '^[a-z0-9][a-z0-9-]{2,62}$' and
 app_private.buyer_setup_clean_text(value->'name',2,120) and jsonb_typeof(value->'enabled')='boolean',false)$$;
revoke all on function app_private.valid_buyer_portal_settings_input(jsonb) from public,anon,authenticated,service_role;
create function app_private.valid_buyer_portal_settings_review(value jsonb)
returns boolean language sql immutable set search_path='' as $$select coalesce(jsonb_typeof(value)='object' and
 value ?& array['reference','identity_checked','availability_checked'] and value-array['reference','identity_checked','availability_checked']='{}'::jsonb and
 app_private.buyer_setup_clean_text(value->'reference',1,120) and value->'identity_checked'='true'::jsonb and value->'availability_checked'='true'::jsonb,false)$$;
revoke all on function app_private.valid_buyer_portal_settings_review(jsonb) from public,anon,authenticated,service_role;

create table app_private.buyer_portal_settings_events(
 id uuid primary key,owner_tenant_id uuid not null references public.tenants(id),actor_user_id uuid not null references auth.users(id),
 request_id uuid not null,audit_id uuid not null unique references public.bulk_buyer_audit(id),portal_version_after bigint not null check(portal_version_after>0),
 input jsonb not null,context jsonb not null,review jsonb not null,after_image jsonb not null,result jsonb not null,created_at timestamptz not null,
 unique(actor_user_id,request_id),unique(owner_tenant_id,portal_version_after)
);
alter table app_private.buyer_portal_settings_events enable row level security;
revoke all on app_private.buyer_portal_settings_events from public,anon,authenticated,service_role;
create trigger protect_buyer_portal_settings_events before update or delete on app_private.buyer_portal_settings_events
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function public.confirm_fulfillment_buyer_portal_settings(p_owner uuid,p_input jsonb,p_context jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();payload jsonb;previous jsonb;current_context jsonb;portal public.bulk_buyer_portals;
 after_image jsonb;after_version bigint;event_id uuid:=gen_random_uuid();audit_id uuid;recorded timestamptz;result jsonb;
begin
 perform app_private.require_bulk_seller(p_owner);
 if not app_private.valid_buyer_portal_settings_input(p_input) or not app_private.valid_buyer_portal_settings_review(p_review)
  or jsonb_typeof(p_context) is distinct from 'object' then raise exception 'buyer_portal_explicit_review_required' using errcode='22023';end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'input',p_input,'context',p_context,'review',p_review);
 previous:=app_private.begin_fulfillment_access_request(actor,p_request,'reviewed_buyer_portal_settings',payload);
 perform app_private.lock_customer_access_approval_actor(p_owner);
 if previous is not null then return previous||jsonb_build_object('replayed',true);end if;
 -- Serialize the absent-row case too; legacy insertion's tenant FK must wait.
 perform 1 from public.tenants where id=p_owner for update nowait;
 perform 1 from public.bulk_buyer_portals where tenant_id=p_owner for update nowait;
 current_context:=app_private.buyer_portal_settings_context(p_owner);
 if current_context is distinct from p_context then raise exception 'buyer_portal_review_changed' using errcode='40001';end if;
 if jsonb_typeof(current_context->'portal')='object' then
  if p_input=(current_context->'portal')-'tenant_id' then raise exception 'buyer_portal_no_change' using errcode='22023';end if;
 end if;
 if p_input->'enabled'='true'::jsonb and current_context->'pricing'='null'::jsonb then
  raise exception 'buyer_portal_approved_pricing_required' using errcode='23514';end if;
 -- Reuse the existing portal-only upsert/audit contract without the general
 -- manager's unrelated pricing prerequisite. Missing pricing must not block
 -- an explicit disable or silently create a default pricing approval.
 insert into public.bulk_buyer_portals(tenant_id,slug,name,enabled)
  values(p_owner,p_input->>'slug',p_input->>'name',(p_input->>'enabled')::boolean)
 on conflict(tenant_id) do update set slug=excluded.slug,name=excluded.name,enabled=excluded.enabled;
 insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id) values(p_owner,actor,'portal',p_owner);
 -- Read after all immediate triggers, never echo input.
 select * into portal from public.bulk_buyer_portals where tenant_id=p_owner;
 after_image:=to_jsonb(portal);after_version:=app_private.buyer_setup_context_version('bulk_buyer_portals',p_owner::text)::bigint;
 if after_image is distinct from (p_input||jsonb_build_object('tenant_id',p_owner)) or
  after_version is distinct from (current_context->>'portal_version')::bigint+1 then
  raise exception 'buyer_portal_after_image_mismatch' using errcode='23514';end if;
 recorded:=clock_timestamp();insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'portal_settings_reviewed',p_owner,recorded) returning id into audit_id;
 result:=jsonb_build_object('status','buyer_portal_settings_saved','owner_tenant_id',p_owner,'actor_user_id',actor,'request_id',p_request,
  'settings_event_id',event_id,'audit_id',audit_id,'recorded_at',to_char(recorded at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'input',p_input,'context',current_context,'review',p_review,'after_image',after_image,'portal_version_after',after_version::text,
  'historical',true,'membership_changed',false,'accounts_changed',false,'inventory_changed',false,'business_pricing_changed',false,'payment_changed',false,'replayed',false);
 insert into app_private.buyer_portal_settings_events(id,owner_tenant_id,actor_user_id,request_id,audit_id,portal_version_after,input,context,review,after_image,result,created_at)
  values(event_id,p_owner,actor,p_request,audit_id,after_version,p_input,current_context,p_review,after_image,result,recorded);
 perform app_private.require_customer_portal_actor();perform app_private.require_bulk_seller(p_owner);
 return app_private.finish_fulfillment_access_request(actor,p_request,'reviewed_buyer_portal_settings',payload,result);
exception when lock_not_available then raise exception 'buyer_portal_settings_busy' using errcode='40001';
end $$;
revoke all on function public.confirm_fulfillment_buyer_portal_settings(uuid,jsonb,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_buyer_portal_settings(uuid,jsonb,jsonb,jsonb,uuid) to authenticated;

create function public.read_fulfillment_buyer_portal_settings(p_owner uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();event jsonb;begin
 perform app_private.require_bulk_seller(p_owner);
 if p_request is null then raise exception 'buyer_portal_lookup_invalid' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then raise exception 'buyer_portal_settings_busy' using errcode='40001';end if;
 perform app_private.lock_customer_access_approval_actor(p_owner);
 select to_jsonb(e)||jsonb_build_object('created_at',to_char(e.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'portal_version_after',e.portal_version_after::text) into event from app_private.buyer_portal_settings_events e
  where e.owner_tenant_id=p_owner and e.actor_user_id=actor and e.request_id=p_request;
 return jsonb_build_object('owner_tenant_id',p_owner,'actor_user_id',actor,'request_id',p_request,'read_only',true,'event',event);
end $$;
revoke all on function public.read_fulfillment_buyer_portal_settings(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_portal_settings(uuid,uuid) to authenticated;

create function app_private.check_buyer_portal_settings_binding()
returns trigger language plpgsql security definer set search_path='' as $$
declare expected_payload jsonb;expected jsonb;begin
 expected_payload:=jsonb_build_object('owner_tenant_id',new.owner_tenant_id,'input',new.input,'context',new.context,'review',new.review);
 expected:=jsonb_build_object('status','buyer_portal_settings_saved','owner_tenant_id',new.owner_tenant_id,'actor_user_id',new.actor_user_id,
  'request_id',new.request_id,'settings_event_id',new.id,'audit_id',new.audit_id,'recorded_at',to_char(new.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'input',new.input,'context',new.context,'review',new.review,'after_image',new.after_image,'portal_version_after',new.portal_version_after::text,
  'historical',true,'membership_changed',false,'accounts_changed',false,'inventory_changed',false,'business_pricing_changed',false,'payment_changed',false,'replayed',false);
 if new.result is distinct from expected or new.after_image is distinct from (new.input||jsonb_build_object('tenant_id',new.owner_tenant_id)) or
  not app_private.valid_buyer_portal_settings_input(new.input) or not app_private.valid_buyer_portal_settings_review(new.review) or
  new.context->>'owner_tenant_id' is distinct from new.owner_tenant_id::text or new.context->>'reviewing_actor_id' is distinct from new.actor_user_id::text or
  new.portal_version_after is distinct from (new.context->>'portal_version')::bigint+1 or
  not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=new.owner_tenant_id and a.actor_id=new.actor_user_id
   and a.subject_id=new.owner_tenant_id and a.action='portal_settings_reviewed' and a.created_at=new.created_at) or
  not exists(select 1 from public.fulfillment_access_request_receipts r where r.actor_user_id=new.actor_user_id and r.request_id=new.request_id
   and r.action='reviewed_buyer_portal_settings' and r.payload=expected_payload and r.result=new.result) then
  raise exception 'buyer_portal_settings_binding_required' using errcode='23514';end if;return null;
end $$;
revoke all on function app_private.check_buyer_portal_settings_binding() from public,anon,authenticated,service_role;
create constraint trigger buyer_portal_settings_binding after insert on app_private.buyer_portal_settings_events deferrable initially deferred
 for each row execute function app_private.check_buyer_portal_settings_binding();
create function app_private.protect_buyer_portal_settings_proof()
returns trigger language plpgsql security definer set search_path='' as $$begin
 if tg_table_name='bulk_buyer_audit' then
  if exists(select 1 from app_private.buyer_portal_settings_events where audit_id=old.id) then raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 elsif old.action='reviewed_buyer_portal_settings' then raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.protect_buyer_portal_settings_proof() from public,anon,authenticated,service_role;
create trigger protect_buyer_portal_settings_audit before update or delete on public.bulk_buyer_audit for each row execute function app_private.protect_buyer_portal_settings_proof();
create trigger protect_buyer_portal_settings_receipt before update or delete on public.fulfillment_access_request_receipts for each row execute function app_private.protect_buyer_portal_settings_proof();
commit;
