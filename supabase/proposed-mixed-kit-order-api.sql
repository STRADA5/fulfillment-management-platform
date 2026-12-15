-- UNPROMOTED LOCAL PROPOSAL. Install only with the coordinated application
-- transition/security review; this file does not activate any real policy.
begin;
-- Dedicated, non-exposed schema: do not grant usage on all of app_private.
create schema app_mixed_kit_api;
revoke all on schema app_mixed_kit_api from public,anon,authenticated,service_role;
grant usage on schema app_mixed_kit_api to authenticated;

-- Privilege escalation is limited to these four fixed operations. Each checks
-- the verified current actor and current account membership before delegation.
-- No actor, tenant, policy selector, source or arbitrary SQL is accepted.
create function app_mixed_kit_api.review_order(p_account uuid,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$begin
 perform app_private.require_customer_portal_actor();
 perform app_private.lock_customer_order_intent_account(p_account);
 return app_private.read_mixed_kit_order_review(p_account,p_input);
end $$;
create function app_mixed_kit_api.register_order(p_account uuid,p_request uuid,p_review jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$begin
 perform app_private.require_customer_portal_actor();
 perform app_private.lock_customer_order_intent_account(p_account);
 return app_private.register_mixed_kit_order_intent(p_account,p_request,p_review);
end $$;
create function app_mixed_kit_api.confirm_order(p_account uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$begin
 perform app_private.require_customer_portal_actor();
 perform app_private.lock_customer_order_intent_account(p_account);
 return app_private.confirm_mixed_kit_order(p_account,p_request);
end $$;
create function app_mixed_kit_api.read_request(p_account uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$begin
 perform app_private.require_customer_portal_actor();
 perform app_private.lock_customer_order_intent_account(p_account);
 return app_private.read_mixed_kit_order_request(p_account,p_request);
end $$;
revoke all on function app_mixed_kit_api.review_order(uuid,jsonb),app_mixed_kit_api.register_order(uuid,uuid,jsonb),
 app_mixed_kit_api.confirm_order(uuid,uuid),app_mixed_kit_api.read_request(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function app_mixed_kit_api.review_order(uuid,jsonb),app_mixed_kit_api.register_order(uuid,uuid,jsonb),
 app_mixed_kit_api.confirm_order(uuid,uuid),app_mixed_kit_api.read_request(uuid,uuid) to authenticated;

-- Thin invoker-only Data API wrappers. Private helpers/tables stay inaccessible.
create function public.review_mixed_kit_order(p_account uuid,p_input jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select app_mixed_kit_api.review_order(p_account,p_input);
$$;
create function public.register_mixed_kit_order(p_account uuid,p_request uuid,p_review jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select app_mixed_kit_api.register_order(p_account,p_request,p_review);
$$;
create function public.confirm_mixed_kit_order(p_account uuid,p_request uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select app_mixed_kit_api.confirm_order(p_account,p_request);
$$;
create function public.read_mixed_kit_order_request(p_account uuid,p_request uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select app_mixed_kit_api.read_request(p_account,p_request);
$$;
revoke all on function public.review_mixed_kit_order(uuid,jsonb),public.register_mixed_kit_order(uuid,uuid,jsonb),
 public.confirm_mixed_kit_order(uuid,uuid),public.read_mixed_kit_order_request(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.review_mixed_kit_order(uuid,jsonb),public.register_mixed_kit_order(uuid,uuid,jsonb),
 public.confirm_mixed_kit_order(uuid,uuid),public.read_mixed_kit_order_request(uuid,uuid) to authenticated;
commit;
