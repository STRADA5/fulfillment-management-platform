-- Prepare the company, owner invitation and supplier price assignment atomically.
-- Pricing never grants membership or approves supplier purchasing access.
begin;
create function public.create_fulfillment_client_with_prices(p_provider uuid,p_details jsonb,p_mode text,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();owner_id uuid;payload jsonb;replay jsonb;workspace jsonb;prices jsonb;result jsonb;
begin
 select operator_tenant_id into owner_id from public.fulfillment_provider_accounts where id=p_provider and status='active';
 perform app_private.require_pricing_cost_manager(owner_id);
 perform app_private.require_client_onboarding_manager(p_provider);
 if p_mode is null or p_mode not in('retail','tier_2','tier_3') or p_request is null then raise exception 'selling_price_assignment_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('provider',p_provider,'details',p_details,'price_mode',p_mode);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'create_client_with_prices',payload);
 perform app_private.require_pricing_cost_manager(owner_id);
 if replay is not null then return replay;end if;
 workspace:=public.create_fulfillment_client_workspace(p_provider,p_details,(md5(p_request::text||':workspace'))::uuid);
 prices:=public.set_client_selling_price(p_provider,(workspace->>'client_tenant_id')::uuid,p_mode,0,(md5(p_request::text||':supplier-prices'))::uuid);
 result:=jsonb_build_object('workspace',workspace,'supplier_pricing',prices,'request_id',p_request,'actor_user_id',actor,'provider_id',p_provider);
 return app_private.finish_fulfillment_access_request(actor,p_request,'create_client_with_prices',payload,result);
end$$;
revoke all on function public.create_fulfillment_client_with_prices(uuid,jsonb,text,uuid) from public,anon,service_role;
grant execute on function public.create_fulfillment_client_with_prices(uuid,jsonb,text,uuid) to authenticated;
commit;
