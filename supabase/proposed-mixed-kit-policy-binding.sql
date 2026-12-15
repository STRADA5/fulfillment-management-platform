-- UNPROMOTED LOCAL PROPOSAL. No public RPC, checkout activation or role grant.
-- Quantity policy is separate from price approval and inventory reservation.
begin;
create table app_private.mixed_kit_policy_events (
 id uuid primary key, owner_tenant_id uuid not null references public.tenants(id),
 account_id uuid not null, source_location_id uuid not null references public.fulfillment_locations(id),
 policy_version bigint not null check(policy_version>0), previous_policy_id uuid references app_private.mixed_kit_policy_events(id),
 decision text not null check(decision in('reviewed','revoked')),
 actor_user_id uuid not null references auth.users(id), request_id uuid not null,
 audit_id uuid not null unique references public.bulk_buyer_audit(id),
 binding jsonb not null check(jsonb_typeof(binding)='object'), review jsonb not null check(jsonb_typeof(review)='object'),
 result jsonb not null check(jsonb_typeof(result)='object'), created_at timestamptz not null,
 foreign key(account_id,owner_tenant_id) references public.bulk_buyer_accounts(id,tenant_id),
 unique(account_id,policy_version), unique(actor_user_id,request_id)
);
alter table app_private.mixed_kit_policy_events enable row level security;
revoke all on app_private.mixed_kit_policy_events from public,anon,authenticated,service_role;
create trigger protect_mixed_kit_policy_events before update or delete on app_private.mixed_kit_policy_events
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.check_mixed_kit_policy_event()
returns trigger language plpgsql security invoker set search_path='' as $$
declare previous app_private.mixed_kit_policy_events;
begin
 if not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=new.owner_tenant_id
  and a.actor_id=new.actor_user_id and a.subject_id=new.id and a.created_at=new.created_at
  and a.action='mixed_kit_policy_'||new.decision) or
  new.binding->'context'->>'owner_tenant_id' is distinct from new.owner_tenant_id::text or
  new.binding->'context'->>'account_id' is distinct from new.account_id::text or
  new.binding->'context'->>'source_location_id' is distinct from new.source_location_id::text or
  new.result->>'policy_event_id' is distinct from new.id::text or new.result->>'policy_version' is distinct from new.policy_version::text or
  new.result->'order_ready' is distinct from 'false'::jsonb then
  raise exception 'mixed_kit_policy_event_binding_required' using errcode='23514';end if;
 if new.previous_policy_id is null then
  if new.policy_version<>1 or new.decision<>'reviewed' then raise exception 'mixed_kit_policy_history_required' using errcode='23514';end if;
 else
  select * into previous from app_private.mixed_kit_policy_events where id=new.previous_policy_id;
  if previous.id is null or previous.account_id<>new.account_id or previous.owner_tenant_id<>new.owner_tenant_id or
   previous.policy_version=9223372036854775807 or new.policy_version<>previous.policy_version+1 or
   (new.decision='revoked' and (previous.decision<>'reviewed' or new.binding<>previous.binding or new.source_location_id<>previous.source_location_id)) then
   raise exception 'mixed_kit_policy_history_required' using errcode='23514';end if;
 end if;
 return null;
end $$;
revoke all on function app_private.check_mixed_kit_policy_event() from public,anon,authenticated,service_role;
create constraint trigger mixed_kit_policy_event_binding after insert on app_private.mixed_kit_policy_events
 deferrable initially deferred for each row execute function app_private.check_mixed_kit_policy_event();

create function app_private.mixed_kit_policy_review_context(p_owner uuid,p_account uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.lock_customer_access_approval_actor(p_owner); account public.bulk_buyer_accounts;
 setup jsonb; source jsonb; previous app_private.mixed_kit_policy_events; binding jsonb;
begin
 select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for update nowait;
 if account.id is null then raise exception 'mixed_kit_policy_account_denied' using errcode='42501';end if;
 setup:=app_private.buyer_account_setup_context(p_owner,account.fulfillment_location_id);source:=setup->'source';
 if not account.active or account.currency<>'USD' or account.pricing_tier not in('tier_2','tier_3') or account.pricing_tier is null or
  setup->'portal'->'enabled' is distinct from 'true'::jsonb or setup->'pricing'->>'mode' is distinct from 'organization_tier' then
  raise exception 'mixed_kit_policy_account_unavailable' using errcode='23514';end if;
 binding:=jsonb_build_object('context',jsonb_build_object('owner_tenant_id',p_owner,'account_id',account.id,'source_location_id',account.fulfillment_location_id,
  'account_version',app_private.buyer_setup_context_version('bulk_buyer_accounts',account.id::text),'source_version',source->'versions'->>'location'),
  'dependencies',jsonb_build_object('owner_version',setup->'owner'->>'version','portal_version',setup->'portal'->>'version',
   'pricing_version',setup->'pricing'->>'version','source_context',source));
 select * into previous from app_private.mixed_kit_policy_events where account_id=account.id order by policy_version desc limit 1 for share nowait;
 perform app_private.lock_customer_access_approval_actor(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'account_id',account.id,'reviewing_actor_id',actor,'binding',binding,
  'previous_policy_id',previous.id,'previous_policy_version',coalesce(previous.policy_version,0)::text);
exception when lock_not_available then raise exception 'mixed_kit_policy_busy' using errcode='40001';
end $$;
revoke all on function app_private.mixed_kit_policy_review_context(uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.confirm_mixed_kit_policy_review(p_owner uuid,p_account uuid,p_context jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.lock_customer_access_approval_actor(p_owner); account public.bulk_buyer_accounts;
 payload jsonb; replay jsonb; current_context jsonb; version bigint; event_id uuid:=gen_random_uuid();
 audit_id uuid; recorded timestamptz; result jsonb;
begin
 if p_request is null or jsonb_typeof(p_context) is distinct from 'object' or jsonb_typeof(p_review) is distinct from 'object' or
  not(p_review ?& array['reference','account_source_checked','quantity_rule_checked','independent_price_terms_required']) or
  p_review-array['reference','account_source_checked','quantity_rule_checked','independent_price_terms_required']<>'{}'::jsonb or
  not app_private.buyer_setup_clean_text(p_review->'reference',1,120) or
  p_review->'account_source_checked' is distinct from 'true'::jsonb or p_review->'quantity_rule_checked' is distinct from 'true'::jsonb or
  p_review->'independent_price_terms_required' is distinct from 'true'::jsonb then
  raise exception 'mixed_kit_policy_explicit_review_required' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then raise exception 'mixed_kit_policy_busy' using errcode='40001';end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'context',p_context,'review',p_review);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'review_mixed_kit_policy',payload);
 select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for update nowait;
 if account.id is null then raise exception 'mixed_kit_policy_account_denied' using errcode='42501';end if;
 if replay is not null then return replay||jsonb_build_object('replayed',true);end if;
 current_context:=app_private.mixed_kit_policy_review_context(p_owner,p_account);
 if current_context is distinct from p_context then raise exception 'mixed_kit_policy_review_changed' using errcode='40001';end if;
 version:=(current_context->>'previous_policy_version')::bigint;
 if version=9223372036854775807 then raise exception 'mixed_kit_policy_version_limit' using errcode='23514';end if;
 version:=version+1;recorded:=clock_timestamp();
 insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'mixed_kit_policy_reviewed',event_id,recorded) returning id into audit_id;
 result:=jsonb_build_object('status','mixed_kit_policy_review_saved','policy_event_id',event_id,'policy_version',version::text,
  'owner_tenant_id',p_owner,'account_id',account.id,'actor_user_id',actor,'request_id',p_request,'audit_id',audit_id,
  'historical',true,'order_ready',false,'inventory_changed',false,'price_terms_changed',false,'payment_changed',false,'replayed',false);
 insert into app_private.mixed_kit_policy_events(id,owner_tenant_id,account_id,source_location_id,policy_version,previous_policy_id,decision,
  actor_user_id,request_id,audit_id,binding,review,result,created_at)
 values(event_id,p_owner,account.id,account.fulfillment_location_id,version,(current_context->>'previous_policy_id')::uuid,'reviewed',
  actor,p_request,audit_id,current_context->'binding',p_review,result,recorded);
 perform app_private.lock_customer_access_approval_actor(p_owner);
 return app_private.finish_fulfillment_access_request(actor,p_request,'review_mixed_kit_policy',payload,result);
exception when lock_not_available then raise exception 'mixed_kit_policy_busy' using errcode='40001';
end $$;
revoke all on function app_private.confirm_mixed_kit_policy_review(uuid,uuid,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;

create function app_private.revoke_mixed_kit_policy(p_owner uuid,p_account uuid,p_expected_policy uuid,p_reference text,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.lock_customer_access_approval_actor(p_owner); account public.bulk_buyer_accounts;
 previous app_private.mixed_kit_policy_events; payload jsonb; replay jsonb; result jsonb; event_id uuid:=gen_random_uuid();audit_id uuid; recorded timestamptz;
begin
 if p_request is null or p_expected_policy is null or not app_private.buyer_setup_clean_text(to_jsonb(p_reference),1,120) then
  raise exception 'mixed_kit_policy_revocation_invalid' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then raise exception 'mixed_kit_policy_busy' using errcode='40001';end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'expected_policy_id',p_expected_policy,'reference',p_reference);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'revoke_mixed_kit_policy',payload);
 select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for update nowait;
 if account.id is null then raise exception 'mixed_kit_policy_account_denied' using errcode='42501';end if;
 if replay is not null then return replay||jsonb_build_object('replayed',true);end if;
 select * into previous from app_private.mixed_kit_policy_events where account_id=account.id order by policy_version desc limit 1 for share nowait;
 if previous.id is distinct from p_expected_policy or previous.decision is distinct from 'reviewed' then
  raise exception 'mixed_kit_policy_revocation_changed' using errcode='40001';end if;
 if previous.policy_version=9223372036854775807 then raise exception 'mixed_kit_policy_version_limit' using errcode='23514';end if;
 -- Revocation must work even when commerce, portal, source or stock is held.
 recorded:=clock_timestamp();
 insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'mixed_kit_policy_revoked',event_id,recorded) returning id into audit_id;
 result:=jsonb_build_object('status','mixed_kit_policy_revocation_saved','policy_event_id',event_id,'policy_version',(previous.policy_version+1)::text,
  'owner_tenant_id',p_owner,'account_id',account.id,'actor_user_id',actor,'request_id',p_request,'audit_id',audit_id,
  'historical',true,'order_ready',false,'inventory_changed',false,'price_terms_changed',false,'payment_changed',false,'replayed',false);
 insert into app_private.mixed_kit_policy_events(id,owner_tenant_id,account_id,source_location_id,policy_version,previous_policy_id,decision,
  actor_user_id,request_id,audit_id,binding,review,result,created_at)
 values(event_id,p_owner,account.id,previous.source_location_id,previous.policy_version+1,previous.id,'revoked',actor,p_request,audit_id,
  previous.binding,jsonb_build_object('reference',p_reference),result,recorded);
 perform app_private.lock_customer_access_approval_actor(p_owner);
 return app_private.finish_fulfillment_access_request(actor,p_request,'revoke_mixed_kit_policy',payload,result);
exception when lock_not_available then raise exception 'mixed_kit_policy_busy' using errcode='40001';
end $$;
revoke all on function app_private.revoke_mixed_kit_policy(uuid,uuid,uuid,text,uuid) from public,anon,authenticated,service_role;

create function app_private.read_buyer_mixed_kit_policy_context(p_account uuid,p_lines jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare current_context jsonb; event app_private.mixed_kit_policy_events; policy jsonb; evaluation jsonb;
begin
 current_context:=app_private.read_buyer_mixed_kit_account_context(p_account,p_lines);
 -- Latest event for this account ONLY. No source fallback, older version or
 -- other tenant default after revocation, source changes or stale generations.
 select * into event from app_private.mixed_kit_policy_events where account_id=p_account order by policy_version desc limit 1 for share nowait;
 if event.id is null or event.decision<>'reviewed' or event.binding is distinct from
  jsonb_build_object('context',current_context->'context','dependencies',current_context->'dependencies') then
  raise exception 'mixed_kit_policy_current_review_required' using errcode='23514';end if;
 policy:=(current_context->'context')||jsonb_build_object('policy_id',event.id,'policy_version',event.policy_version::text,
  'kind','mixed_kit_minimum_v1','minimum_total_kits',1,'additional_kit_increment',1,'eligible_pack_sizes',jsonb_build_array(6,10,12));
 evaluation:=app_private.evaluate_mixed_kit_minimum(policy,current_context->'context',current_context->'catalog',current_context->'lines');
 return jsonb_build_object('status','mixed_kit_policy_resolved','read_only',true,'order_ready',false,'current_context',current_context,
  'record',jsonb_build_object('policy',policy,'binding',event.binding),'evaluation',evaluation);
exception when lock_not_available then raise exception 'mixed_kit_policy_busy' using errcode='40001';
end $$;
revoke all on function app_private.read_buyer_mixed_kit_policy_context(uuid,jsonb) from public,anon,authenticated,service_role;
commit;
