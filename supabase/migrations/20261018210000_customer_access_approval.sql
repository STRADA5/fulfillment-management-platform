-- LOCAL ONLY. New exact hosted installation/backup/ACL approval is required.
-- Explicit buyer-account access only: no tenant/staff, price, stock or payment grant.
begin;
alter table public.bulk_buyer_access_requests add column review_version bigint not null default 0 check(review_version>=0);
create function app_private.version_customer_access_request()
returns trigger language plpgsql set search_path='' as $$begin
 if new.id is distinct from old.id or new.tenant_id is distinct from old.tenant_id or new.user_id is distinct from old.user_id then
  raise exception 'customer_access_identity_immutable' using errcode='42501';end if;
 if new.review_version is distinct from old.review_version then raise exception 'customer_access_version_managed' using errcode='42501';end if;
 if old.review_version=9223372036854775807 then raise exception 'customer_access_version_limit' using errcode='23514';end if;
 new.review_version:=old.review_version+1;return new;
end $$;
revoke all on function app_private.version_customer_access_request() from public,anon,authenticated,service_role;
create trigger version_customer_access_request before update on public.bulk_buyer_access_requests
 for each row execute function app_private.version_customer_access_request();

create table app_private.customer_access_approval_events(
 id uuid primary key,owner_tenant_id uuid not null references public.tenants(id),
 access_request_id uuid not null references public.bulk_buyer_access_requests(id),
 account_id uuid not null,applicant_user_id uuid not null references auth.users(id),actor_user_id uuid not null references auth.users(id),
 request_id uuid not null,review_version_before bigint not null check(review_version_before>=0),
 audit_id uuid not null unique references public.bulk_buyer_audit(id),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),review jsonb not null check(jsonb_typeof(review)='object'),
 result jsonb not null check(jsonb_typeof(result)='object'),created_at timestamptz not null,
 foreign key(account_id,owner_tenant_id) references public.bulk_buyer_accounts(id,tenant_id),
 unique(actor_user_id,request_id),unique(access_request_id,review_version_before)
);
alter table app_private.customer_access_approval_events enable row level security;
revoke all on app_private.customer_access_approval_events from public,anon,authenticated,service_role;
create trigger protect_customer_access_approval_events before update or delete on app_private.customer_access_approval_events
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.lock_customer_access_approval_actor(p_owner uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();begin
 perform app_private.require_bulk_seller(p_owner);
 perform 1 from auth.users where id=actor for share nowait;
 perform 1 from public.tenants where id=p_owner for share nowait;
 perform 1 from public.tenant_members where tenant_id=p_owner and user_id=actor for share nowait;
 perform app_private.require_customer_portal_actor();perform app_private.require_bulk_seller(p_owner);return actor;
exception when lock_not_available then raise exception 'customer_access_approval_busy' using errcode='40001';
end $$;
revoke all on function app_private.lock_customer_access_approval_actor(uuid) from public,anon,authenticated,service_role;

create function app_private.customer_access_approval_snapshot(p_owner uuid,p_access uuid,p_account uuid,p_write boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;access public.bulk_buyer_access_requests;account public.bulk_buyer_accounts;
 customer public.customers;address public.customer_addresses;applicant record;portal public.bulk_buyer_portals;member_active boolean;
begin
 actor:=app_private.lock_customer_access_approval_actor(p_owner);
 if p_write then select * into access from public.bulk_buyer_access_requests where id=p_access and tenant_id=p_owner for update nowait;
 else select * into access from public.bulk_buyer_access_requests where id=p_access and tenant_id=p_owner for share nowait;end if;
 select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for share nowait;
 if access.id is null or account.id is null then raise exception 'customer_access_approval_target_missing' using errcode='40400';end if;
 select id,email,email_confirmed_at,deleted_at,banned_until into applicant from auth.users where id=access.user_id for share nowait;
 select * into customer from public.customers where id=account.customer_id and tenant_id=p_owner for share nowait;
 select * into address from public.customer_addresses where id=account.address_id and customer_id=account.customer_id and tenant_id=p_owner for share nowait;
 select * into portal from public.bulk_buyer_portals where tenant_id=p_owner for share nowait;
 if p_write then select active into member_active from public.bulk_buyer_members where account_id=p_account and user_id=access.user_id for update nowait;
 else select active into member_active from public.bulk_buyer_members where account_id=p_account and user_id=access.user_id for share nowait;end if;
 perform app_private.require_customer_portal_actor();perform app_private.require_bulk_seller(p_owner);
 if access.status<>'pending' or member_active is true then raise exception 'customer_access_pending_review_required' using errcode='23514';end if;
 if access.review_version=9223372036854775807 then raise exception 'customer_access_version_limit' using errcode='23514';end if;
 if applicant.id is null or applicant.email_confirmed_at is null or applicant.deleted_at is not null or applicant.banned_until>now()
  or lower(btrim(applicant.email)) is distinct from lower(btrim(access.email)) then
  raise exception 'customer_access_current_identity_required' using errcode='23514';end if;
 if not account.active or customer.id is null or customer.status<>'active' or customer.deleted_at is not null or
  address.id is null or address.deleted_at is not null or portal.tenant_id is null then
  raise exception 'customer_access_active_account_required' using errcode='23514';end if;
 return jsonb_build_object('owner_tenant_id',p_owner,'access_request_id',p_access,'reviewing_actor_id',actor,
  'applicant_user_id',access.user_id,'email',access.email,'requested_name',access.requested_name,'status',access.status,
  'review_version',access.review_version::text,'member_active_before',member_active,
  'portal',jsonb_build_object('slug',portal.slug,'name',portal.name,'enabled',portal.enabled),
  'account',jsonb_build_object('id',account.id,'name',account.name,'customer_id',account.customer_id,'customer_email',customer.email,
   'address_id',account.address_id,'active',account.active,'currency',account.currency,'commercial_version',account.commercial_version,
   'shipping_cents',account.shipping_cents,'tax_basis_points',account.tax_basis_points,'pricing_tier',account.pricing_tier,
   'fulfillment_location_id',account.fulfillment_location_id,
   'address',jsonb_build_object('line1',address.line1,'line2',address.line2,'city',address.city,'region',address.region,'postal_code',address.postal_code,'country',address.country)));
exception when lock_not_available then raise exception 'customer_access_approval_busy' using errcode='40001';
end $$;
revoke all on function app_private.customer_access_approval_snapshot(uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
create function public.read_fulfillment_customer_access_review(p_owner uuid,p_access uuid,p_account uuid)
returns jsonb language sql security definer set search_path='' as $$select app_private.customer_access_approval_snapshot(p_owner,p_access,p_account,false)$$;
revoke all on function public.read_fulfillment_customer_access_review(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_customer_access_review(uuid,uuid,uuid) to authenticated;

create function app_private.valid_customer_access_approval_review(value jsonb)
returns boolean language sql immutable set search_path='' as $$select coalesce(
 jsonb_typeof(value)='object' and value ?& array['reference','identity_checked','account_checked','scope_checked'] and
 value-array['reference','identity_checked','account_checked','scope_checked']='{}'::jsonb and
 jsonb_typeof(value->'reference')='string' and length(btrim(value->>'reference')) between 1 and 120 and
 value->>'reference'=btrim(value->>'reference') and not(value->>'reference' ~ '[[:cntrl:]]') and
 value->'identity_checked'='true'::jsonb and value->'account_checked'='true'::jsonb and value->'scope_checked'='true'::jsonb,false)$$;
revoke all on function app_private.valid_customer_access_approval_review(jsonb) from public,anon,authenticated,service_role;

create function public.confirm_fulfillment_customer_access(p_owner uuid,p_access uuid,p_account uuid,p_snapshot jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();payload jsonb;previous jsonb;current_snapshot jsonb;
 event_id uuid:=gen_random_uuid();audit_id uuid;recorded timestamptz;result jsonb;applicant uuid;version bigint;
begin
 perform app_private.require_bulk_seller(p_owner);
 if jsonb_typeof(p_snapshot) is distinct from 'object' or not app_private.valid_customer_access_approval_review(p_review) then
  raise exception 'customer_access_explicit_review_required' using errcode='22023';end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'access_request_id',p_access,'account_id',p_account,'snapshot',p_snapshot,'review',p_review);
 previous:=app_private.begin_fulfillment_access_request(actor,p_request,'approve_customer_access',payload);
 perform app_private.lock_customer_access_approval_actor(p_owner);
 if previous is not null then return previous||jsonb_build_object('replayed',true);end if;
 current_snapshot:=app_private.customer_access_approval_snapshot(p_owner,p_access,p_account,true);
 if current_snapshot is distinct from p_snapshot then raise exception 'customer_access_review_changed' using errcode='40001';end if;
 applicant:=(current_snapshot->>'applicant_user_id')::uuid;version:=(current_snapshot->>'review_version')::bigint;
 recorded:=clock_timestamp();
 insert into public.bulk_buyer_members(account_id,user_id,active) values(p_account,applicant,true)
  on conflict(account_id,user_id) do update set active=true;
 update public.bulk_buyer_access_requests set status='approved',reviewed_by=actor,reviewed_at=recorded,updated_at=recorded where id=p_access;
 insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'access_approved',p_access,recorded) returning id into audit_id;
 result:=jsonb_build_object('status','customer_access_approved','owner_tenant_id',p_owner,'access_request_id',p_access,'account_id',p_account,
  'applicant_user_id',applicant,'actor_user_id',actor,'request_id',p_request,'approval_event_id',event_id,'audit_id',audit_id,
  'review_version_before',version::text,'review_version_after',(version+1)::text,
  'recorded_at',to_char(recorded at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'snapshot',current_snapshot,'review',p_review,
  'historical',true,'staff_access_changed',false,'inventory_changed',false,'pricing_changed',false,'payment_changed',false,'replayed',false);
 insert into app_private.customer_access_approval_events(id,owner_tenant_id,access_request_id,account_id,applicant_user_id,actor_user_id,
  request_id,review_version_before,audit_id,snapshot,review,result,created_at)
  values(event_id,p_owner,p_access,p_account,applicant,actor,p_request,version,audit_id,current_snapshot,p_review,result,recorded);
 perform app_private.require_customer_portal_actor();perform app_private.require_bulk_seller(p_owner);
 return app_private.finish_fulfillment_access_request(actor,p_request,'approve_customer_access',payload,result);
end $$;
revoke all on function public.confirm_fulfillment_customer_access(uuid,uuid,uuid,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_customer_access(uuid,uuid,uuid,jsonb,jsonb,uuid) to authenticated;

create function public.read_fulfillment_customer_access_approval(p_owner uuid,p_access uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();event jsonb;begin
 perform app_private.require_bulk_seller(p_owner);
 if p_request is null or p_access is null then raise exception 'customer_access_lookup_invalid' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then
  raise exception 'customer_access_approval_busy' using errcode='40001';end if;
 perform app_private.lock_customer_access_approval_actor(p_owner);
 select to_jsonb(e)||jsonb_build_object('created_at',to_char(e.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) into event
  from app_private.customer_access_approval_events e where e.owner_tenant_id=p_owner and e.access_request_id=p_access and e.actor_user_id=actor and e.request_id=p_request;
 return jsonb_build_object('owner_tenant_id',p_owner,'access_request_id',p_access,'actor_user_id',actor,'request_id',p_request,'read_only',true,'event',event);
end $$;
revoke all on function public.read_fulfillment_customer_access_approval(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_customer_access_approval(uuid,uuid,uuid) to authenticated;

create function app_private.check_customer_access_approval_binding()
returns trigger language plpgsql security definer set search_path='' as $$
declare expected_payload jsonb;expected jsonb;begin
 expected_payload:=jsonb_build_object('owner_tenant_id',new.owner_tenant_id,'access_request_id',new.access_request_id,'account_id',new.account_id,'snapshot',new.snapshot,'review',new.review);
 expected:=jsonb_build_object('status','customer_access_approved','owner_tenant_id',new.owner_tenant_id,'access_request_id',new.access_request_id,'account_id',new.account_id,
  'applicant_user_id',new.applicant_user_id,'actor_user_id',new.actor_user_id,'request_id',new.request_id,'approval_event_id',new.id,'audit_id',new.audit_id,
  'review_version_before',new.review_version_before::text,'review_version_after',(new.review_version_before+1)::text,
  'recorded_at',to_char(new.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'snapshot',new.snapshot,'review',new.review,
  'historical',true,'staff_access_changed',false,'inventory_changed',false,'pricing_changed',false,'payment_changed',false,'replayed',false);
 if new.result is distinct from expected or not app_private.valid_customer_access_approval_review(new.review) or
  new.snapshot->>'owner_tenant_id' is distinct from new.owner_tenant_id::text or new.snapshot->>'access_request_id' is distinct from new.access_request_id::text or
  new.snapshot->>'applicant_user_id' is distinct from new.applicant_user_id::text or new.snapshot->>'reviewing_actor_id' is distinct from new.actor_user_id::text or
  new.snapshot->>'review_version' is distinct from new.review_version_before::text or new.snapshot->'account'->>'id' is distinct from new.account_id::text or
  new.snapshot->>'status' is distinct from 'pending' or new.snapshot->'member_active_before'='true'::jsonb or
  not exists(select 1 from public.bulk_buyer_access_requests r where r.id=new.access_request_id and r.tenant_id=new.owner_tenant_id and r.user_id=new.applicant_user_id) or
  not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=new.owner_tenant_id and a.actor_id=new.actor_user_id
   and a.action='access_approved' and a.subject_id=new.access_request_id and a.created_at=new.created_at) or
  not exists(select 1 from public.fulfillment_access_request_receipts r where r.actor_user_id=new.actor_user_id and r.request_id=new.request_id
   and r.action='approve_customer_access' and r.payload=expected_payload and r.result=new.result) then
  raise exception 'customer_access_approval_binding_required' using errcode='23514';end if;
 return null;
end $$;
revoke all on function app_private.check_customer_access_approval_binding() from public,anon,authenticated,service_role;
create constraint trigger customer_access_approval_binding after insert on app_private.customer_access_approval_events
 deferrable initially deferred for each row execute function app_private.check_customer_access_approval_binding();
create function app_private.protect_customer_access_approval_proof()
returns trigger language plpgsql security definer set search_path='' as $$begin
 if tg_table_name='bulk_buyer_audit' then
  if exists(select 1 from app_private.customer_access_approval_events where audit_id=old.id) then
   raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 else
  if old.action='approve_customer_access' then raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.protect_customer_access_approval_proof() from public,anon,authenticated,service_role;
create trigger protect_customer_access_approval_audit before update or delete on public.bulk_buyer_audit
 for each row execute function app_private.protect_customer_access_approval_proof();
create trigger protect_customer_access_approval_receipt before update or delete on public.fulfillment_access_request_receipts
 for each row execute function app_private.protect_customer_access_approval_proof();

-- All new activations use the reviewed gateway. Preserve explicit revocation,
-- other management actions, function identity and existing capability checks.
revoke execute on function public.approve_bulk_buyer_access_request(uuid,uuid) from authenticated;
do $member_gateway$
declare definition text;needle text:='    if p_action = ''member'' then';begin
 definition:=pg_get_functiondef('public.manage_bulk_buyer(uuid,text,jsonb)'::regprocedure);
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then raise exception 'customer_access_member_gateway_source_changed';end if;
 execute replace(definition,needle,needle||E'\n      perform app_private.require_bulk_seller(p_tenant);\n      if coalesce((p_input->>''active'')::boolean,false) then\n        raise exception ''customer_access_reviewed_approval_required'' using errcode=''23514'';\n      end if;');
end $member_gateway$;
commit;
