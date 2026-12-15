-- Local candidate. Register the exact reviewed pilot scope separately before use.
begin;

create table app_private.private_pilot_offer_scope (
  account_id uuid primary key references public.bulk_buyer_accounts(id),
  owner_id uuid not null references public.tenants(id),
  location_id uuid not null references public.fulfillment_locations(id),
  approver_id uuid not null references auth.users(id),
  buyer_id uuid not null references auth.users(id),
  six_variant_id uuid not null references public.product_variants(id),
  twelve_variant_id uuid not null references public.product_variants(id),
  six_price_cents integer not null check (six_price_cents > 0),
  twelve_price_cents integer not null check (twelve_price_cents > 0),
  shipping_cents integer not null check (shipping_cents >= 0),
  check (six_variant_id <> twelve_variant_id)
);
alter table app_private.private_pilot_offer_scope enable row level security;
revoke all on app_private.private_pilot_offer_scope from public, anon, authenticated, service_role;

create function app_shared_stock_api.private_pilot_offer_approval(
  p_owner uuid, p_account uuid, p_request uuid, p_snapshot jsonb
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := app_private.lock_customer_access_approval_actor(p_owner);
  scope app_private.private_pilot_offer_scope;
  account public.bulk_buyer_accounts;
  policy_context jsonb;
  six jsonb;
  twelve jsonb;
  snapshot jsonb;
  payload jsonb;
  replay jsonb;
  result jsonb;
  six_offer uuid;
  twelve_offer uuid;
  reference text := 'Private unpaid pilot offer approval';
begin
  perform app_private.require_product_publication_authority(p_owner);
  if (p_request is null) <> (p_snapshot is null) then
    raise exception 'private_pilot_offer_input_invalid' using errcode='22023';
  end if;
  select * into scope from app_private.private_pilot_offer_scope
    where account_id=p_account and owner_id=p_owner and approver_id=actor for share nowait;
  if not found then raise exception 'private_pilot_offer_scope_denied' using errcode='42501'; end if;
  select * into account from public.bulk_buyer_accounts
    where id=p_account and tenant_id=p_owner for update nowait;
  if not found or not account.active or account.fulfillment_location_id is distinct from scope.location_id
    or account.pricing_tier is distinct from 'tier_2' or account.currency is distinct from 'USD'
    or account.shipping_cents is distinct from scope.shipping_cents or account.tax_basis_points is distinct from 0 then
    raise exception 'private_pilot_offer_account_changed' using errcode='40001';
  end if;
  perform 1 from public.bulk_buyer_members where account_id=p_account and active for share nowait;
  if not exists (select 1 from public.bulk_buyer_members where account_id=p_account and active and user_id=scope.buyer_id)
    or exists (select 1 from public.bulk_buyer_members where account_id=p_account and active and user_id<>scope.buyer_id) then
    raise exception 'private_pilot_offer_buyer_changed' using errcode='40001';
  end if;

  if p_request is not null then
    payload := jsonb_build_object('owner_id',p_owner,'account_id',p_account,'snapshot',p_snapshot);
    if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then
      raise exception 'private_pilot_offer_busy' using errcode='40001';
    end if;
    replay := app_private.begin_fulfillment_access_request(actor,p_request,'approve_private_pilot_offers',payload);
    if replay is not null then return replay||jsonb_build_object('replayed',true); end if;
  end if;

  policy_context := app_private.mixed_kit_policy_review_context(p_owner,p_account);
  six := app_private.current_shared_stock_checkout_pack(account,scope.six_variant_id);
  twelve := app_private.current_shared_stock_checkout_pack(account,scope.twelve_variant_id);
  if six->>'size' is distinct from '6' or twelve->>'size' is distinct from '12'
    or six->>'product_id' is distinct from twelve->>'product_id'
    or six->>'unit_price_cents' is distinct from scope.six_price_cents::text
    or twelve->>'unit_price_cents' is distinct from scope.twelve_price_cents::text
    or six->>'maximum_quantity' is distinct from '1' or twelve->>'maximum_quantity' is distinct from '1' then
    raise exception 'private_pilot_offer_terms_changed' using errcode='40001';
  end if;
  if exists (select 1 from app_private.shared_stock_checkout_offers where account_id=p_account) then
    raise exception 'private_pilot_offers_already_recorded' using errcode='23505';
  end if;

  snapshot := jsonb_build_object('owner_id',p_owner,'account_id',p_account,'actor_id',actor,
    'location_id',scope.location_id,'policy_context',policy_context,'six',six,'twelve',twelve,
    'shipping_cents',account.shipping_cents,'tax_cents',0,'account_name',account.name);
  if p_request is null then return snapshot; end if;
  if p_snapshot is distinct from snapshot then
    raise exception 'private_pilot_offer_review_changed' using errcode='40001';
  end if;

  if policy_context->>'previous_policy_id' is null then
    perform app_private.confirm_mixed_kit_policy_review(p_owner,p_account,policy_context,
      jsonb_build_object('reference',reference,'account_source_checked',true,'quantity_rule_checked',true,
        'independent_price_terms_required',true),md5(p_request::text||':policy')::uuid);
    -- Check the policy's deferred binding while the trusted writer is active.
    set constraints app_private.mixed_kit_policy_event_binding immediate;
  else
    perform app_private.current_shared_stock_checkout_policy(account);
  end if;
  six_offer := app_private.review_shared_stock_checkout_offer(p_owner,p_account,scope.six_variant_id,true,
    reference,md5(p_request::text||':six')::uuid,six);
  twelve_offer := app_private.review_shared_stock_checkout_offer(p_owner,p_account,scope.twelve_variant_id,true,
    reference,md5(p_request::text||':twelve')::uuid,twelve);
  result := jsonb_build_object('owner_id',p_owner,'account_id',p_account,'actor_id',actor,'request_id',p_request,
    'six_offer_id',six_offer,'twelve_offer_id',twelve_offer,'replayed',false);
  return app_private.finish_fulfillment_access_request(actor,p_request,'approve_private_pilot_offers',payload,result);
exception when lock_not_available then
  raise exception 'private_pilot_offer_busy' using errcode='40001';
end $$;
revoke all on function app_shared_stock_api.private_pilot_offer_approval(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function app_shared_stock_api.private_pilot_offer_approval(uuid,uuid,uuid,jsonb) to authenticated;

create function public.private_pilot_offer_approval(p_owner uuid,p_account uuid,p_request uuid,p_snapshot jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select app_shared_stock_api.private_pilot_offer_approval(p_owner,p_account,p_request,p_snapshot);
$$;
revoke all on function public.private_pilot_offer_approval(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.private_pilot_offer_approval(uuid,uuid,uuid,jsonb) to authenticated;
commit;
