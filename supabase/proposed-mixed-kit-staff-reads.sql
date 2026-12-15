-- UNPROMOTED LOCAL PROPOSAL. Read-only staff context/history/own-key evidence.
-- No policy writer/activation, trigger replacement, raw private grants or hosted authority.
begin;
create function app_private.mixed_kit_policy_event_proof(p_owner uuid,p_account uuid,p_event uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare e app_private.mixed_kit_policy_events; previous app_private.mixed_kit_policy_events;
 receipt public.fulfillment_access_request_receipts; payload jsonb; expected jsonb; context jsonb;
begin
 select * into e from app_private.mixed_kit_policy_events where id=p_event and owner_tenant_id=p_owner and account_id=p_account for share nowait;
 if e.id is null then raise exception 'mixed_policy_proof_unavailable' using errcode='40001';end if;
 if e.previous_policy_id is not null then
  select * into previous from app_private.mixed_kit_policy_events where id=e.previous_policy_id for share nowait;
  if previous.id is null or previous.owner_tenant_id<>e.owner_tenant_id or previous.account_id<>e.account_id or
   previous.policy_version=9223372036854775807 or e.policy_version<>previous.policy_version+1 or
   (e.decision='revoked' and (previous.decision<>'reviewed' or e.binding<>previous.binding or e.source_location_id<>previous.source_location_id)) then
   raise exception 'mixed_policy_proof_unavailable' using errcode='40001';end if;
 elsif e.policy_version<>1 or e.decision<>'reviewed' then raise exception 'mixed_policy_proof_unavailable' using errcode='40001';end if;
 context:=jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'reviewing_actor_id',e.actor_user_id,'binding',e.binding,
  'previous_policy_id',e.previous_policy_id,'previous_policy_version',(e.policy_version-1)::text);
 if e.decision='reviewed' then
  if not(e.review ?& array['reference','account_source_checked','quantity_rule_checked','independent_price_terms_required']) or
   e.review-array['reference','account_source_checked','quantity_rule_checked','independent_price_terms_required']<>'{}'::jsonb or
   e.review->'account_source_checked' is distinct from 'true'::jsonb or e.review->'quantity_rule_checked' is distinct from 'true'::jsonb or
   e.review->'independent_price_terms_required' is distinct from 'true'::jsonb then raise exception 'mixed_policy_proof_unavailable' using errcode='40001';end if;
  payload:=jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'context',context,'review',e.review);
 else
  if e.review-array['reference']<>'{}'::jsonb then raise exception 'mixed_policy_proof_unavailable' using errcode='40001';end if;
  payload:=jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'expected_policy_id',e.previous_policy_id,'reference',e.review->>'reference');
 end if;
 expected:=jsonb_build_object('status',case when e.decision='reviewed' then 'mixed_kit_policy_review_saved' else 'mixed_kit_policy_revocation_saved' end,
  'policy_event_id',e.id,'policy_version',e.policy_version::text,'owner_tenant_id',p_owner,'account_id',p_account,'actor_user_id',e.actor_user_id,
  'request_id',e.request_id,'audit_id',e.audit_id,'historical',true,'order_ready',false,'inventory_changed',false,'price_terms_changed',false,'payment_changed',false,'replayed',false);
 select * into receipt from public.fulfillment_access_request_receipts where actor_user_id=e.actor_user_id and request_id=e.request_id for share nowait;
 if not app_private.buyer_setup_clean_text(e.review->'reference',1,120) or
  e.binding->'context'->>'owner_tenant_id' is distinct from p_owner::text or e.binding->'context'->>'account_id' is distinct from p_account::text or
  e.binding->'context'->>'source_location_id' is distinct from e.source_location_id::text or e.result is distinct from expected or
  receipt.request_id is null or receipt.action is distinct from (case when e.decision='reviewed' then 'review_mixed_kit_policy' else 'revoke_mixed_kit_policy' end) or
  receipt.payload is distinct from payload or receipt.result is distinct from expected or
  not exists(select 1 from public.bulk_buyer_audit a where a.id=e.audit_id and a.tenant_id=p_owner and a.actor_id=e.actor_user_id
   and a.subject_id=e.id and a.created_at=e.created_at and a.action='mixed_kit_policy_'||e.decision) then
  raise exception 'mixed_policy_proof_unavailable' using errcode='40001';end if;
 return to_jsonb(e)||jsonb_build_object('policy_version',e.policy_version::text,'created_at',to_char(e.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'request_proof',jsonb_build_object('action',receipt.action,'payload',payload,'result',expected));
exception when lock_not_available then raise exception 'mixed_policy_busy' using errcode='40001';
end $$;

create function app_private.read_staff_mixed_kit_policy_history(p_owner uuid,p_account uuid,p_before text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.lock_customer_access_approval_actor(p_owner); account uuid; latest_id uuid; latest jsonb;
 e record; items jsonb:='[]';counted integer:=0; next_cursor text;
begin
 if p_before is not null then
  if p_before !~ '^[1-9][0-9]{0,18}$' then raise exception 'mixed_policy_cursor_invalid' using errcode='22023';end if;
  if p_before::numeric>9223372036854775807 then raise exception 'mixed_policy_cursor_invalid' using errcode='22023';end if;
 end if;
 select id into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for share nowait;
 if account is null then raise exception 'mixed_policy_account_denied' using errcode='42501';end if;
 select id into latest_id from app_private.mixed_kit_policy_events where owner_tenant_id=p_owner and account_id=p_account order by policy_version desc limit 1 for share nowait;
 if latest_id is not null then latest:=app_private.mixed_kit_policy_event_proof(p_owner,p_account,latest_id);end if;
 for e in select id,policy_version from app_private.mixed_kit_policy_events where owner_tenant_id=p_owner and account_id=p_account
  and (p_before is null or policy_version<p_before::bigint) order by policy_version desc limit 11 for share nowait loop
  counted:=counted+1;
  if counted<=10 then items:=items||jsonb_build_array(app_private.mixed_kit_policy_event_proof(p_owner,p_account,e.id));
  else next_cursor:=items->9->>'policy_version';end if;
 end loop;
 perform app_private.lock_customer_access_approval_actor(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'actor_user_id',actor,'read_only',true,'order_ready',false,
  'before',p_before,'latest',latest,'items',items,'next_cursor',next_cursor);
exception when lock_not_available then raise exception 'mixed_policy_busy' using errcode='40001';
end $$;

create function app_private.read_staff_mixed_kit_policy_request(p_owner uuid,p_account uuid,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.lock_customer_access_approval_actor(p_owner); account uuid; event_id uuid; proof jsonb;
begin
 if p_request is null then raise exception 'mixed_policy_lookup_invalid' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then raise exception 'mixed_policy_busy' using errcode='40001';end if;
 select id into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for share nowait;
 if account is null then raise exception 'mixed_policy_account_denied' using errcode='42501';end if;
 select id into event_id from app_private.mixed_kit_policy_events where owner_tenant_id=p_owner and account_id=p_account and actor_user_id=actor and request_id=p_request for share nowait;
 if event_id is not null then proof:=app_private.mixed_kit_policy_event_proof(p_owner,p_account,event_id);end if;
 perform app_private.lock_customer_access_approval_actor(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'actor_user_id',actor,'request_id',p_request,'read_only',true,'order_ready',false,'event',proof);
exception when lock_not_available then raise exception 'mixed_policy_busy' using errcode='40001';
end $$;
revoke all on function app_private.mixed_kit_policy_event_proof(uuid,uuid,uuid),app_private.read_staff_mixed_kit_policy_history(uuid,uuid,text),
 app_private.read_staff_mixed_kit_policy_request(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create schema app_mixed_kit_staff_api;
revoke all on schema app_mixed_kit_staff_api from public,anon,authenticated,service_role;
grant usage on schema app_mixed_kit_staff_api to authenticated;
-- Only three fixed reads cross the private boundary. Canonical verified seller
-- authority and current owner membership are locked; no caller actor is accepted.
create function app_mixed_kit_staff_api.read_context(p_owner uuid,p_account uuid)
returns jsonb language plpgsql security definer set search_path='' as $$declare actor uuid;context jsonb;begin
 actor:=app_private.lock_customer_access_approval_actor(p_owner);context:=app_private.mixed_kit_policy_review_context(p_owner,p_account);
 return jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'actor_user_id',actor,'read_only',true,'order_ready',false,'context',context);
end $$;
create function app_mixed_kit_staff_api.read_history(p_owner uuid,p_account uuid,p_before text)
returns jsonb language plpgsql security definer set search_path='' as $$begin
 perform app_private.lock_customer_access_approval_actor(p_owner);return app_private.read_staff_mixed_kit_policy_history(p_owner,p_account,p_before);
end $$;
create function app_mixed_kit_staff_api.read_request(p_owner uuid,p_account uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$begin
 perform app_private.lock_customer_access_approval_actor(p_owner);return app_private.read_staff_mixed_kit_policy_request(p_owner,p_account,p_request);
end $$;
revoke all on function app_mixed_kit_staff_api.read_context(uuid,uuid),app_mixed_kit_staff_api.read_history(uuid,uuid,text),app_mixed_kit_staff_api.read_request(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function app_mixed_kit_staff_api.read_context(uuid,uuid),app_mixed_kit_staff_api.read_history(uuid,uuid,text),app_mixed_kit_staff_api.read_request(uuid,uuid,uuid) to authenticated;
create function public.read_fulfillment_mixed_kit_policy_context(p_owner uuid,p_account uuid)
returns jsonb language sql security invoker set search_path='' as $$select app_mixed_kit_staff_api.read_context(p_owner,p_account);$$;
create function public.list_fulfillment_mixed_kit_policy_history(p_owner uuid,p_account uuid,p_before text default null)
returns jsonb language sql security invoker set search_path='' as $$select app_mixed_kit_staff_api.read_history(p_owner,p_account,p_before);$$;
create function public.read_fulfillment_mixed_kit_policy_request(p_owner uuid,p_account uuid,p_request uuid)
returns jsonb language sql security invoker set search_path='' as $$select app_mixed_kit_staff_api.read_request(p_owner,p_account,p_request);$$;
revoke all on function public.read_fulfillment_mixed_kit_policy_context(uuid,uuid),public.list_fulfillment_mixed_kit_policy_history(uuid,uuid,text),public.read_fulfillment_mixed_kit_policy_request(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_mixed_kit_policy_context(uuid,uuid),public.list_fulfillment_mixed_kit_policy_history(uuid,uuid,text),public.read_fulfillment_mixed_kit_policy_request(uuid,uuid,uuid) to authenticated;
commit;
