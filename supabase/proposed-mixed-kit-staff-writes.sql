-- UNPROMOTED LOCAL PROPOSAL. Requires coordinated application/security review.
-- No automatic policy selection, pricing, stock, membership or payment change.
begin;
-- Only these two checked operations cross the existing private write boundary.
-- Never grant app_private usage or change the deferred invoker constraint.
create function app_mixed_kit_staff_api.review_policy(p_owner uuid,p_account uuid,p_context jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid; result jsonb; proof jsonb;
begin
 actor:=app_private.lock_customer_access_approval_actor(p_owner);
 result:=app_private.confirm_mixed_kit_policy_review(p_owner,p_account,p_context,p_review,p_request);
 -- Flush this exact audit/history constraint while still inside the checked
 -- privileged operation. It is neither disabled nor changed to a definer.
 -- Leave it IMMEDIATE for the transaction; never defer or flush ALL constraints.
 set constraints app_private.mixed_kit_policy_event_binding immediate;
 proof:=app_private.read_staff_mixed_kit_policy_request(p_owner,p_account,p_request);
 if proof->>'actor_user_id' is distinct from actor::text or proof->'event'->'request_proof'->>'action' is distinct from 'review_mixed_kit_policy' or
  proof->'event'->'request_proof'->'payload' is distinct from jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'context',p_context,'review',p_review) or
  proof->'event'->'result' is distinct from result||jsonb_build_object('replayed',false) then
  raise exception 'mixed_policy_saved_proof_unavailable' using errcode='40001';
 end if;
 perform app_private.lock_customer_access_approval_actor(p_owner);
 return result;
end $$;
create function app_mixed_kit_staff_api.revoke_policy(p_owner uuid,p_account uuid,p_expected_policy uuid,p_reference text,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid; result jsonb; proof jsonb;
begin
 actor:=app_private.lock_customer_access_approval_actor(p_owner);
 result:=app_private.revoke_mixed_kit_policy(p_owner,p_account,p_expected_policy,p_reference,p_request);
 set constraints app_private.mixed_kit_policy_event_binding immediate;
 proof:=app_private.read_staff_mixed_kit_policy_request(p_owner,p_account,p_request);
 if proof->>'actor_user_id' is distinct from actor::text or proof->'event'->'request_proof'->>'action' is distinct from 'revoke_mixed_kit_policy' or
  proof->'event'->'request_proof'->'payload' is distinct from jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'expected_policy_id',p_expected_policy,'reference',p_reference) or
  proof->'event'->'result' is distinct from result||jsonb_build_object('replayed',false) then
  raise exception 'mixed_policy_saved_proof_unavailable' using errcode='40001';
 end if;
 perform app_private.lock_customer_access_approval_actor(p_owner);
 return result;
end $$;
revoke all on function app_mixed_kit_staff_api.review_policy(uuid,uuid,jsonb,jsonb,uuid),app_mixed_kit_staff_api.revoke_policy(uuid,uuid,uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function app_mixed_kit_staff_api.review_policy(uuid,uuid,jsonb,jsonb,uuid),app_mixed_kit_staff_api.revoke_policy(uuid,uuid,uuid,text,uuid) to authenticated;
create function public.review_fulfillment_mixed_kit_policy(p_owner uuid,p_account uuid,p_context jsonb,p_review jsonb,p_request uuid)
returns jsonb language sql security invoker set search_path='' as $$select app_mixed_kit_staff_api.review_policy(p_owner,p_account,p_context,p_review,p_request);$$;
create function public.revoke_fulfillment_mixed_kit_policy(p_owner uuid,p_account uuid,p_expected_policy uuid,p_reference text,p_request uuid)
returns jsonb language sql security invoker set search_path='' as $$select app_mixed_kit_staff_api.revoke_policy(p_owner,p_account,p_expected_policy,p_reference,p_request);$$;
revoke all on function public.review_fulfillment_mixed_kit_policy(uuid,uuid,jsonb,jsonb,uuid),public.revoke_fulfillment_mixed_kit_policy(uuid,uuid,uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.review_fulfillment_mixed_kit_policy(uuid,uuid,jsonb,jsonb,uuid),public.revoke_fulfillment_mixed_kit_policy(uuid,uuid,uuid,text,uuid) to authenticated;
commit;
