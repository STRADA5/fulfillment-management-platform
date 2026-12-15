-- Local proposal. Requires the unpromoted mixed-kit policy and assembly-hold
-- proposals. No public RPC, package publication, user grant or deployment.
begin;
create table app_private.shared_stock_checkout_offers (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.bulk_buyer_accounts(id),
  variant_id uuid not null references public.product_variants(id),
  policy_id uuid not null references app_private.mixed_kit_policy_events(id),
  actor_id uuid not null references auth.users(id),
  request_id uuid not null,
  approved boolean not null,
  terms jsonb not null,
  reference text not null check(char_length(reference) between 1 and 120),
  created_at timestamptz not null default clock_timestamp(),
  unique(actor_id,request_id)
);
create index shared_stock_checkout_offers_latest on app_private.shared_stock_checkout_offers(account_id,variant_id,created_at desc);
create table app_private.shared_stock_checkout_requests (
  account_id uuid not null references public.bulk_buyer_accounts(id),
  request_id uuid not null,
  actor_id uuid not null references auth.users(id),
  policy_id uuid not null references app_private.mixed_kit_policy_events(id),
  review jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(account_id,request_id)
);
create table app_private.shared_stock_checkout_request_holds (
  account_id uuid not null,
  request_id uuid not null,
  hold_id uuid not null unique references app_private.shared_stock_assembly_holds(id),
  primary key(account_id,request_id,hold_id),
  foreign key(account_id,request_id) references app_private.shared_stock_checkout_requests(account_id,request_id)
);
alter table app_private.shared_stock_checkout_offers enable row level security;
alter table app_private.shared_stock_checkout_requests enable row level security;
alter table app_private.shared_stock_checkout_request_holds enable row level security;
revoke all on app_private.shared_stock_checkout_offers,app_private.shared_stock_checkout_requests,app_private.shared_stock_checkout_request_holds from public,anon,authenticated,service_role;
create trigger shared_stock_checkout_offer_immutable before update or delete on app_private.shared_stock_checkout_offers
  for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_stock_checkout_request_immutable before update or delete on app_private.shared_stock_checkout_requests
  for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_stock_checkout_link_immutable before update or delete on app_private.shared_stock_checkout_request_holds
  for each row execute function app_private.reject_fulfillment_immutable_change();

-- A pending assembly request owns its original key. The installed finished
-- order path may not bind or submit it before an explicit future handoff.
create function app_private.guard_shared_stock_checkout_key()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from app_private.shared_stock_checkout_requests where account_id=new.account_id and request_id=new.request_id) then
    raise exception 'shared_stock_checkout_awaiting_assembly' using errcode='23514'; end if;
  return new;
end $$;
revoke all on function app_private.guard_shared_stock_checkout_key() from public,anon,authenticated,service_role;
create trigger guard_shared_stock_checkout_intent before insert on app_private.customer_order_intents
  for each row execute function app_private.guard_shared_stock_checkout_key();
create trigger guard_shared_stock_checkout_finished before insert on public.bulk_buyer_orders
  for each row execute function app_private.guard_shared_stock_checkout_key();

create function app_private.current_shared_stock_checkout_policy(p_account public.bulk_buyer_accounts)
returns app_private.mixed_kit_policy_events language plpgsql security invoker set search_path='' as $$
declare event app_private.mixed_kit_policy_events; source jsonb; binding jsonb;
begin
  source:=app_private.buyer_source_target_context(p_account.tenant_id,p_account.fulfillment_location_id);
  perform 1 from public.bulk_buyer_portals where tenant_id=p_account.tenant_id and enabled for share nowait;
  if not found then raise exception 'shared_stock_checkout_policy_required' using errcode='23514'; end if;
  perform 1 from app_private.organization_pricing_settings where tenant_id=p_account.tenant_id and mode='organization_tier' for share nowait;
  if not found then raise exception 'shared_stock_checkout_policy_required' using errcode='23514'; end if;
  binding:=jsonb_build_object('context',jsonb_build_object('owner_tenant_id',p_account.tenant_id,'account_id',p_account.id,
    'source_location_id',p_account.fulfillment_location_id,
    'account_version',app_private.buyer_setup_context_version('bulk_buyer_accounts',p_account.id::text),'source_version',source->'versions'->>'location'),
    'dependencies',jsonb_build_object('owner_version',app_private.buyer_setup_context_version('tenants',p_account.tenant_id::text),
    'portal_version',app_private.buyer_setup_context_version('bulk_buyer_portals',p_account.tenant_id::text),
    'pricing_version',app_private.buyer_setup_context_version('organization_pricing_settings',p_account.tenant_id::text),'source_context',source));
  select * into event from app_private.mixed_kit_policy_events where account_id=p_account.id order by policy_version desc limit 1 for share nowait;
  if event.id is null or event.decision<>'reviewed' or event.binding is distinct from binding then
    raise exception 'shared_stock_checkout_policy_required' using errcode='23514'; end if;
  return event;
end $$;
revoke all on function app_private.current_shared_stock_checkout_policy(public.bulk_buyer_accounts) from public,anon,authenticated,service_role;

create function app_private.current_shared_stock_checkout_pack(p_account public.bulk_buyer_accounts,p_variant uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare terms jsonb; pack app_private.fulfillment_variant_packs; publication uuid;
begin
  terms:=app_private.registered_pack_tier_price(p_account.tenant_id,p_variant,p_account.pricing_tier,true);
  select * into pack from app_private.fulfillment_variant_packs where variant_id=p_variant for share nowait;
  select e.id into publication from app_private.fulfillment_product_publication_events e
    join public.products p on p.id=e.product_id and p.tenant_id=e.owner_tenant_id
    join public.product_variants v on v.id=p_variant and v.product_id=p.id and v.tenant_id=p.tenant_id
    where e.product_id=pack.product_id and e.owner_tenant_id=p_account.tenant_id and p.status='active'
      and v.status='active' and v.public_visible and v.sku=pack.sku;
  if pack.units_per_pack not in (6,10,12) or pack.inventory_only or publication is null or terms is null or
    (terms->>'unit_price_cents')::integer<=0 or terms->>'minimum_quantity' is distinct from '1' or terms->>'quantity_increment' is distinct from '1' then
    raise exception 'shared_stock_checkout_pack_unavailable' using errcode='23514'; end if;
  return terms||jsonb_build_object('variant_id',p_variant,'product_id',pack.product_id,'size',pack.units_per_pack,'sku',pack.sku,'publication_id',publication)
    ||app_private.customer_product_specification_fields(p_account.tenant_id,p_variant);
end $$;
revoke all on function app_private.current_shared_stock_checkout_pack(public.bulk_buyer_accounts,uuid) from public,anon,authenticated,service_role;

create function app_private.review_shared_stock_checkout_offer(p_owner uuid,p_account uuid,p_variant uuid,p_approved boolean,p_reference text,p_request uuid,p_expected_terms jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.lock_customer_access_approval_actor(p_owner); account public.bulk_buyer_accounts;
  policy app_private.mixed_kit_policy_events; terms jsonb; saved app_private.shared_stock_checkout_offers; id uuid;
begin
  if p_request is null or p_variant is null or p_approved is null or p_reference is null or char_length(p_reference) not between 1 and 120 or
    btrim(p_reference)='' or p_reference ~ '[[:cntrl:]]' or jsonb_typeof(p_expected_terms) is distinct from 'object' then
    raise exception 'shared_stock_checkout_review_invalid' using errcode='22023'; end if;
  select * into account from public.bulk_buyer_accounts where bulk_buyer_accounts.id=p_account and tenant_id=p_owner for update nowait;
  if account.id is null then raise exception 'shared_stock_checkout_account_denied' using errcode='42501'; end if;
  select * into saved from app_private.shared_stock_checkout_offers o where o.actor_id=actor and o.request_id=p_request;
  if found then
    if (saved.account_id,saved.variant_id,saved.approved,saved.reference,saved.terms) is distinct from (p_account,p_variant,p_approved,p_reference,p_expected_terms) then
      raise exception 'shared_stock_checkout_request_conflict' using errcode='23505'; end if;
    return saved.id;
  end if;
  policy:=app_private.current_shared_stock_checkout_policy(account);
  terms:=app_private.current_shared_stock_checkout_pack(account,p_variant);
  if terms is distinct from p_expected_terms then raise exception 'shared_stock_checkout_review_changed' using errcode='40001'; end if;
  perform app_private.lock_customer_access_approval_actor(p_owner);
  insert into app_private.shared_stock_checkout_offers(account_id,variant_id,policy_id,actor_id,request_id,approved,terms,reference)
    values(p_account,p_variant,policy.id,actor,p_request,p_approved,terms,p_reference) returning shared_stock_checkout_offers.id into id;
  return id;
exception when lock_not_available then raise exception 'shared_stock_checkout_busy' using errcode='40001';
end $$;
revoke all on function app_private.review_shared_stock_checkout_offer(uuid,uuid,uuid,boolean,text,uuid,jsonb) from public,anon,authenticated,service_role;

create function app_private.read_shared_stock_checkout_review(p_account uuid,p_selection jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare account public.bulk_buyer_accounts:=app_private.lock_customer_order_intent_account(p_account);
  policy app_private.mixed_kit_policy_events; offer app_private.shared_stock_checkout_offers; line record;
  variant uuid; terms jsonb; qty numeric; subtotal numeric:=0; tax numeric; lines jsonb:='[]';
begin
  perform app_private.require_buyer_commerce_account(account);
  if jsonb_typeof(p_selection) is distinct from 'object' or p_selection='{}' or (select count(*) from jsonb_object_keys(p_selection))>50 then
    raise exception 'shared_stock_checkout_selection_invalid' using errcode='22023'; end if;
  policy:=app_private.current_shared_stock_checkout_policy(account);
  for line in select * from jsonb_each(p_selection) order by key loop
    if line.key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' or
      jsonb_typeof(line.value)<>'number' or line.value::text !~ '^[1-9][0-9]{0,5}$' or line.value::text::numeric>100000 then
      raise exception 'shared_stock_checkout_selection_invalid' using errcode='22023'; end if;
    variant:=line.key::uuid;qty:=line.value::text::numeric;
    terms:=app_private.current_shared_stock_checkout_pack(account,variant);
    select * into offer from app_private.shared_stock_checkout_offers where account_id=p_account and variant_id=variant order by created_at desc,id desc limit 1 for share nowait;
    if offer.id is null or not offer.approved or offer.policy_id<>policy.id or offer.terms is distinct from terms or
      qty>(terms->>'maximum_quantity')::numeric then raise exception 'shared_stock_checkout_offer_required' using errcode='23514'; end if;
    subtotal:=subtotal+qty*(terms->>'unit_price_cents')::numeric;
    lines:=lines||jsonb_build_array(terms||jsonb_build_object('quantity',qty,'offer_id',offer.id));
  end loop;
  tax:=round(subtotal*account.tax_basis_points/10000);
  if subtotal+account.shipping_cents+tax>2000000000 then raise exception 'shared_stock_checkout_total_out_of_range' using errcode='22003'; end if;
  perform app_private.require_buyer_commerce_account(account);
  return jsonb_build_object('account_id',p_account,'policy_id',policy.id,'selection',p_selection,'lines',lines,'currency',account.currency,
    'subtotal_cents',subtotal,'shipping_cents',account.shipping_cents,'tax_cents',tax,'total_cents',subtotal+account.shipping_cents+tax);
exception when lock_not_available then raise exception 'shared_stock_checkout_busy' using errcode='40001';
end $$;
revoke all on function app_private.read_shared_stock_checkout_review(uuid,jsonb) from public,anon,authenticated,service_role;

create function app_private.read_shared_stock_checkout_request(p_account uuid,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare account public.bulk_buyer_accounts:=app_private.lock_customer_order_intent_account(p_account);
  actor uuid:=app_private.require_customer_portal_actor(); saved app_private.shared_stock_checkout_requests; status text;
begin
  select * into saved from app_private.shared_stock_checkout_requests where account_id=p_account and request_id=p_request and actor_id=actor;
  if saved.request_id is null then return null; end if;
  status:=case when exists(select 1 from app_private.shared_stock_checkout_request_holds h
    join app_private.shared_stock_assembly_sources s on s.hold_id=h.hold_id join public.batches b on b.id=s.batch_id
    left join app_private.shared_stock_assembly_completions c on c.hold_id=h.hold_id
    where h.account_id=p_account and h.request_id=p_request and (b.status in ('recalled','expired') or b.expires_at<=current_date or
      (c.hold_id is not null and (c.result->'source_safety_generations'->>s.batch_id::text)::bigint is distinct from
        coalesce((select max(e.generation) from app_private.fulfillment_repack_parent_safety_events e where e.batch_id=s.batch_id),0)) or
      (not exists(select 1 from app_private.shared_stock_assembly_completions c where c.hold_id=h.hold_id) and
       (b.status<>'held' or b.updated_at<>s.held_at)))) or exists(
    select 1 from app_private.shared_stock_checkout_request_holds h
    join app_private.shared_stock_assembly_completions c on c.hold_id=h.hold_id
    cross join lateral jsonb_array_elements(c.result->'outputs') o
    join public.batches b on b.id=(o.value->>'batch_id')::uuid
    where h.account_id=p_account and h.request_id=p_request and (b.status<>'quarantined' or b.expires_at<=current_date)) then 'assembly_hold_changed'
    when not exists(select 1 from app_private.shared_stock_checkout_request_holds h where h.account_id=p_account and h.request_id=p_request
      and not exists(select 1 from app_private.shared_stock_assembly_completions c where c.hold_id=h.hold_id))
    then 'awaiting_quality_review' else 'awaiting_assembly' end;
  perform app_private.require_buyer_account_access(account);
  return jsonb_build_object('request_id',p_request,'status',status,'review',saved.review);
end $$;
revoke all on function app_private.read_shared_stock_checkout_request(uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.hold_shared_stock_checkout(p_account uuid,p_request uuid,p_review jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare account public.bulk_buyer_accounts:=app_private.lock_customer_order_intent_account(p_account);
  actor uuid:=app_private.require_customer_portal_actor(); saved app_private.shared_stock_checkout_requests;
  review jsonb; source jsonb; line_group record; stock_hold jsonb;
begin
  if p_request is null or jsonb_typeof(p_review) is distinct from 'object' then raise exception 'shared_stock_checkout_review_invalid' using errcode='22023'; end if;
  select * into saved from app_private.shared_stock_checkout_requests where account_id=p_account and request_id=p_request;
  if found then
    if (saved.actor_id,saved.review) is distinct from (actor,p_review) then raise exception 'shared_stock_checkout_request_conflict' using errcode='23505'; end if;
    return app_private.read_shared_stock_checkout_request(p_account,p_request)||jsonb_build_object('replayed',true);
  end if;
  if exists(select 1 from app_private.customer_order_intents where account_id=p_account and request_id=p_request) or
    exists(select 1 from public.bulk_buyer_orders where account_id=p_account and request_id=p_request) then
    raise exception 'shared_stock_checkout_request_conflict' using errcode='23505'; end if;
  review:=app_private.read_shared_stock_checkout_review(p_account,p_review->'selection');
  if review is distinct from p_review then raise exception 'shared_stock_checkout_review_changed' using errcode='40001'; end if;
  source:=app_private.buyer_source_target_context(account.tenant_id,account.fulfillment_location_id);
  insert into app_private.shared_stock_checkout_requests(account_id,request_id,actor_id,policy_id,review)
    values(p_account,p_request,actor,(review->>'policy_id')::uuid,review);
  for line_group in select (value->>'product_id')::uuid as product_id,jsonb_object_agg(value->>'size',value->'quantity') as targets
      from jsonb_array_elements(review->'lines') group by (value->>'product_id')::uuid order by (value->>'product_id')::uuid loop
    stock_hold:=app_private.stage_shared_stock_assembly_hold(account.tenant_id,(source->>'provider_id')::uuid,account.fulfillment_location_id,
      line_group.product_id,line_group.targets,gen_random_uuid(),p_account);
    insert into app_private.shared_stock_checkout_request_holds values(p_account,p_request,(stock_hold->>'hold_id')::uuid);
  end loop;
  perform app_private.require_buyer_commerce_account(account);
  return jsonb_build_object('request_id',p_request,'status','awaiting_assembly','replayed',false,'review',review);
end $$;
revoke all on function app_private.hold_shared_stock_checkout(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
commit;
